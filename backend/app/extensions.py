"""All an extension may import from tiko. Routes, tables and jobs:
specs/077-extension-point/contracts/extension.md; rules for workspaces: app/domain/ownership.py."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from importlib.resources.abc import Traversable
from typing import TYPE_CHECKING, Any, Protocol

from app.domain.errors import DomainError
from app.domain.ownership import Action, Quota, WorkspaceEvent, WorkspaceRules
from app.domain.workspaces import Place

if TYPE_CHECKING:
    import psycopg
    from fastapi import APIRouter, Request

__all__ = [
    "CONTRACTS",
    "Action",
    "Extension",
    "Host",
    "Job",
    "Place",
    "Quota",
    "Refused",
    "Started",
    "Who",
    "WorkspaceEvent",
    "WorkspaceRules",
]

# The contracts this server keeps.
CONTRACTS = frozenset({1})


@dataclass(frozen=True, kw_only=True)
class Who:
    """The person who asks."""

    id: str
    name: str
    server_admin: bool
    # A demo visitor who has not signed up.
    visitor: bool


class Host(Protocol):
    """What tiko does for an extension."""

    def person(self, request: Request) -> Who: ...

    def places(self, user_id: str) -> list[Place]:
        """The workspaces the person is in, by name; read anew on each call."""
        ...

    def transaction(self) -> AbstractContextManager[psycopg.Connection[dict[str, Any]]]:
        """One transaction on the extension's own tables."""
        ...


@dataclass(frozen=True, kw_only=True)
class Job:
    """Runs again `every_s` seconds after its last run ended, in one process of the server."""

    name: str
    every_s: float
    run: Callable[[], object]


@dataclass(frozen=True, kw_only=True)
class Started:
    router: APIRouter | None = None
    jobs: Sequence[Job] = ()
    # From one extension of a server at most.
    workspaces: WorkspaceRules | None = None


@dataclass(frozen=True, kw_only=True)
class Extension:
    contract: int
    start: Callable[[Host], Started]
    # A folder of numbered *.sql files.
    migrations: Traversable | None = None


class Refused(DomainError):
    """An error an extension answers with."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
