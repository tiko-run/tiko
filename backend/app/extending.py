"""Finds the installed extensions and starts them (spec 077)."""

import asyncio
import inspect
import logging
import re
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from importlib.metadata import entry_points
from typing import Any, NamedTuple, NoReturn

import anyio.to_thread
import psycopg
from fastapi import APIRouter, FastAPI, Request
from fastapi.routing import APIRoute, iter_route_contexts

from app.adapters.storage.postgres import Database
from app.domain.workspaces import WorkspaceLookup
from app.extensions import CONTRACTS, Extension, Job, Place, Room, Started, Who, WorkspaceRules

log = logging.getLogger(__name__)

GROUP = "tiko.extensions"
_NAME = re.compile(r"[a-z][a-z0-9_]{0,30}")


class Found(NamedTuple):
    name: str
    extension: Extension
    version: str


def _refuse(name: str, why: str, error: Exception | None = None) -> NoReturn:
    """Ends the process with one line in the log: running on without a part of itself, the
    server would hide that the part is missing."""
    log.error("extension %s: %s; tiko does not start", name, why, exc_info=error)
    raise SystemExit(1)


def find() -> list[Found]:
    found = []
    for point in entry_points(group=GROUP):
        try:
            extension = point.load()
        except Exception as error:
            _refuse(point.name, f"cannot be imported: {error!r}", error)
        found.append(Found(point.name, extension, point.dist.version if point.dist else "?"))
    return found


def checked(found: Sequence[Found]) -> Sequence[Found]:
    names = set()
    for name, extension, _ in found:
        if not _NAME.fullmatch(name):
            _refuse(name, "a name is up to 31 of a-z, 0-9 and _, starting with a letter")
        if name in names:
            _refuse(name, "two installed packages have this name")
        names.add(name)
        if not isinstance(extension, Extension):
            _refuse(name, "its entry point is not an app.extensions.Extension")
        if extension.contract not in CONTRACTS:
            known = ", ".join(map(str, sorted(CONTRACTS)))
            _refuse(name, f"made for contract {extension.contract}, this server knows {known}")
    return found


class _Host:
    """`app.extensions.Host` for one extension."""

    def __init__(self, name: str, db: Database, lookup: WorkspaceLookup) -> None:
        self._name = name
        self._db = db
        self._lookup = lookup

    def person(self, request: Request) -> Who:
        person = request.state.person
        return Who(
            id=person.id,
            name=person.name,
            server_admin=person.server_admin,
            visitor=person.demo_expires_at is not None,
        )

    def places(self, user_id: str) -> list[Place]:
        return self._lookup.of_person(user_id)

    def transaction(self) -> AbstractContextManager[psycopg.Connection[dict[str, Any]]]:
        return self._db.extension(self._name)


def _is_async(call: object) -> bool:
    """Also an object whose `__call__` is async def."""
    return inspect.iscoroutinefunction(call) or inspect.iscoroutinefunction(
        getattr(call, "__call__", None)  # noqa: B004
    )


def _check_routes(router: APIRouter) -> None:
    # Goes into the routers inside this one too.
    for context in iter_route_contexts(router.routes):
        route = context.original_route
        path = context.path or getattr(route, "path", "?")
        if not isinstance(route, APIRoute):
            raise RuntimeError(f"{path} is not an ordinary HTTP route")
        if _is_async(route.endpoint):
            raise RuntimeError(f"{path} is async def; the host needs def")


def _check_jobs(jobs: Sequence[Job]) -> None:
    for job in jobs:
        if job.every_s <= 0:
            raise RuntimeError(f"job {job.name} needs a pause between its runs")
        if _is_async(job.run):
            raise RuntimeError(f"job {job.name} is async def; it runs in a thread and needs def")


def _check_rules(rules: WorkspaceRules) -> None:
    for name in ("quota", "happened"):
        call = getattr(rules, name, None)
        if not callable(call):
            raise RuntimeError(f"its rules for workspaces have no {name}")
        if _is_async(call):
            raise RuntimeError(f"{name} is async def; it runs in a thread and needs def")


async def repeat(name: str, job: Job) -> None:
    """Runs a job of an extension for as long as the server runs."""
    while True:
        try:
            await anyio.to_thread.run_sync(job.run)
        except Exception:
            log.exception("extension %s: job %s failed", name, job.name)
        await asyncio.sleep(job.every_s)


def start(
    app: FastAPI, db: Database, lookup: WorkspaceLookup, found: Sequence[Found]
) -> tuple[list[tuple[str, Job]], WorkspaceRules | None, Callable[[str], Room] | None]:
    """Adds the routes of each extension; returns its name with each of its jobs, and from the
    one that brings them the rules for workspaces and how much fits in one."""
    jobs = []
    rules: WorkspaceRules | None = None
    ruled_by = ""
    room: Callable[[str], Room] | None = None
    room_by = ""
    for name, extension, version in found:
        try:
            db.allow_extensions()
            if extension.migrations is not None:
                db.migrate_extension(name, extension.migrations)
            started = extension.start(_Host(name, db, lookup))
            if not isinstance(started, Started):
                raise RuntimeError("start did not return an app.extensions.Started")
            _check_jobs(started.jobs)
            if started.workspaces is not None:
                _check_rules(started.workspaces)
                if rules is not None:
                    raise RuntimeError(f"{ruled_by} already brings rules for workspaces")
                rules, ruled_by = started.workspaces, name
            if started.room is not None:
                if _is_async(started.room):
                    raise RuntimeError("room is async def; it runs in a thread and needs def")
                if room is not None:
                    raise RuntimeError(f"{room_by} already says how much fits in a workspace")
                room, room_by = started.room, name
            if started.router is not None:
                _check_routes(started.router)
                app.include_router(started.router, prefix=f"/api/ext/{name}", tags=[name])
        except Exception as error:
            _refuse(name, str(error) or repr(error), error)
        jobs += [(name, job) for job in started.jobs]
        log.info("extension %s %s started", name, version)
    return jobs, rules, room
