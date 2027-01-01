"""Spec 077: an extension from its package to an answer, and what refuses the start."""

import json
import threading

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.extending import Found
from app.extensions import Extension, Job, Started
from app.main import create_app
from tests.conftest import add_account, add_workspace, signed_in
from tests.extensions.limits import Limits
from tests.extensions.notes import NOTES
from tests.extensions.notes import extension as notes


class Waits(Limits):
    async def quota(self, user_id: str): ...


NOWHERE = "postgresql://nobody@127.0.0.1:9/none"


def app_with(*found: Found, **settings) -> FastAPI:
    return create_app(Settings(db_path=":memory:", **settings), extensions=found)


def made(**fields) -> Found:
    fields = {"contract": 1, "start": lambda host: Started()} | fields
    return Found("made", Extension(**fields), "1.0")


def logged(capsys) -> list[dict]:
    out, err = capsys.readouterr()
    return [json.loads(line) for line in (out + err).splitlines()]


def test_without_extensions_nothing_is_there(owned, pg_admin):
    db, _ = owned("CREATEROLE")
    app = create_app(Settings(db_path=":memory:", database_url=db._url))
    assert TestClient(app).get("/api/ext/notes/any").status_code == 401
    assert signed_in(app).get("/api/ext/notes/any").status_code == 404
    with db.jobs() as conn:
        schemas = conn.execute("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'ext%%'")
        assert schemas.fetchall() == []
    assert db._extensions is None


def test_a_note_is_kept_by_its_workspace():
    app = app_with(NOTES)
    signed_in(app)
    acme, birch = add_workspace(app, "Acme"), add_workspace(app, "Birch")
    mira = add_account(app, "mira", {acme: "admin", birch: "member"})
    ann = add_account(app, "ann", {acme: "member"})
    assert mira.put(f"/api/ext/notes/{acme}", json={"text": "hello"}).status_code == 200
    assert ann.get(f"/api/ext/notes/{acme}").json() == {"text": "hello"}
    assert mira.get(f"/api/ext/notes/{birch}").json() == {"text": ""}
    refused = ann.get(f"/api/ext/notes/{birch}")
    assert (refused.status_code, refused.json()) == (
        404,
        {"error": {"code": "workspace_not_found", "message": "There is no such workspace."}},
    )
    assert ann.put(f"/api/ext/notes/{acme}", json={}).json()["error"]["code"] == "invalid_request"


def test_only_a_signed_in_person_gets_through():
    app = app_with(NOTES)
    client = TestClient(app)
    for headers in ({}, {"authorization": "Bearer tiko_made_up"}):
        answer = client.get("/api/ext/notes/any", headers=headers)
        assert (answer.status_code, answer.json()["error"]["code"]) == (401, "auth_required")


def test_the_address_takes_no_workspace():
    app = app_with(NOTES)
    admin = signed_in(app)
    workspace = app.state.boards._db.default_workspace
    assert admin.get(f"/api/ext/notes/{workspace}").status_code == 200
    assert admin.get(f"/api/w/{workspace}/ext/notes/{workspace}").status_code == 404


def test_an_installed_package_is_found(tmp_path, monkeypatch, capsys):
    info = tmp_path / "notes-2.5.dist-info"
    info.mkdir()
    (info / "METADATA").write_text("Metadata-Version: 2.1\nName: notes\nVersion: 2.5\n")
    (info / "entry_points.txt").write_text(
        "[tiko.extensions]\nnotes = tests.extensions.notes:extension\n"
    )
    monkeypatch.syspath_prepend(tmp_path)
    app = create_app(Settings(db_path=":memory:"))
    workspace = app.state.boards._db.default_workspace
    assert signed_in(app).get(f"/api/ext/notes/{workspace}").status_code == 200
    assert "extension notes 2.5 started" in [line["msg"] for line in logged(capsys)]


def refusal(capsys, start) -> str:
    """The one error a refused start leaves in the log."""
    capsys.readouterr()
    with pytest.raises(SystemExit) as ended:
        start()
    assert ended.value.code == 1
    [line] = [line["msg"] for line in logged(capsys) if line["level"] == "error"]
    return line


def test_a_package_that_cannot_be_imported(tmp_path, monkeypatch, capsys):
    info = tmp_path / "broken-1.0.dist-info"
    info.mkdir()
    (info / "METADATA").write_text("Metadata-Version: 2.1\nName: broken\nVersion: 1.0\n")
    (info / "entry_points.txt").write_text("[tiko.extensions]\nbroken = no_such_module:x\n")
    monkeypatch.syspath_prepend(tmp_path)
    settings = Settings(db_path=":memory:", database_url=NOWHERE)
    line = refusal(capsys, lambda: create_app(settings))
    assert line.startswith("extension broken: cannot be imported: ModuleNotFoundError")


@pytest.mark.parametrize(
    ("found", "why"),
    [
        ([NOTES._replace(name="Notes-2")], "extension Notes-2: a name is up to 31"),
        ([NOTES, NOTES], "extension notes: two installed packages have this name"),
        ([NOTES._replace(extension=object())], "extension notes: its entry point is not"),
        ([made(contract=2)], "extension made: made for contract 2, this server knows 1"),
    ],
)
def test_what_is_wrong_from_the_outside_is_refused_before_the_database(capsys, found, why):
    # Nothing listens there: reaching for the database would be another error.
    assert refusal(capsys, lambda: app_with(*found, database_url=NOWHERE)).startswith(why)


@pytest.mark.parametrize(
    ("found", "why"),
    [
        (
            [Limits().found("one"), Limits().found("two")],
            "extension two: one already brings rules for workspaces",
        ),
        (
            [made(start=lambda host: Started(workspaces=object()))],
            "extension made: its rules for workspaces have no quota",
        ),
        (
            [made(start=lambda host: Started(workspaces=Waits()))],
            "extension made: quota is async def",
        ),
    ],
)
def test_rules_that_cannot_work_are_refused(capsys, found, why):
    assert refusal(capsys, lambda: app_with(*found)).startswith(why)


def router(add) -> APIRouter:
    made_up = APIRouter()
    add(made_up)
    return made_up


async def later() -> None: ...


class Later:
    async def __call__(self) -> None: ...


@pytest.mark.parametrize(
    ("add", "why"),
    [
        (lambda r: r.add_api_route("/later", later), "/later is async def"),
        (lambda r: r.add_api_route("/object", Later()), "/object is async def"),
        (lambda r: r.add_api_websocket_route("/socket", later), "/socket is not an ordinary"),
        (lambda r: r.mount("/app", FastAPI()), "/app is not an ordinary"),
        (
            lambda r: r.include_router(router(lambda n: n.add_api_route("/in", later))),
            "/in is async def",
        ),
    ],
)
def test_routes_that_would_stall_the_server_are_refused(capsys, add, why):
    found = made(start=lambda host: Started(router=router(add)))
    assert refusal(capsys, lambda: app_with(found)).startswith(f"extension made: {why}")


def test_a_router_may_hold_others():
    inner = router(lambda r: r.add_api_route("/in", lambda: "yes"))
    outer = router(lambda r: r.include_router(inner, prefix="/deep"))
    app = app_with(made(start=lambda host: Started(router=outer)))
    assert signed_in(app).get("/api/ext/made/deep/in").json() == "yes"


@pytest.mark.parametrize(
    ("job", "why"),
    [
        (Job(name="busy", every_s=0, run=print), "job busy needs a pause"),
        (Job(name="later", every_s=1, run=later), "job later is async def"),
        (Job(name="object", every_s=1, run=Later()), "job object is async def"),
    ],
)
def test_jobs_that_cannot_run_are_refused(capsys, job, why):
    found = made(start=lambda host: Started(jobs=[job]))
    assert refusal(capsys, lambda: app_with(found)).startswith(f"extension made: {why}")


def test_a_failed_migration_or_start_is_refused(capsys, tmp_path):
    (tmp_path / "001_init.sql").write_text("nope")
    line = refusal(capsys, lambda: app_with(made(migrations=tmp_path)))
    assert line.startswith("extension made: migration 001_init.sql failed")

    def fail(host):
        raise ValueError("no address set")

    assert "extension made: no address set" in refusal(capsys, lambda: app_with(made(start=fail)))
    nothing = made(start=lambda host: None)
    assert "start did not return" in refusal(capsys, lambda: app_with(nothing))


def test_an_owner_who_may_not_make_the_role_is_refused(capsys, owned):
    db, _ = owned("NOCREATEROLE")
    line = refusal(capsys, lambda: app_with(NOTES, database_url=db._url))
    assert line.startswith("extension notes: extensions need the database role")
    assert "CREATE ROLE" in line


def test_a_job_runs_again_and_outlives_an_error(capsys):
    counted, runs = threading.Event(), []

    def start(host):
        def run():
            runs.append(threading.current_thread())
            if len(runs) == 1:
                raise ValueError("made-up")
            with host.transaction() as conn:
                assert conn.execute("SELECT count(*) AS n FROM notes").fetchone() == {"n": 0}
            if len(runs) == 3:
                counted.set()

        return Started(jobs=[Job(name="count", every_s=0.01, run=run)])

    with TestClient(app_with(made(migrations=notes.migrations, start=start))) as client:
        assert counted.wait(5)
        assert client.get("/health").status_code == 200
    assert threading.main_thread() not in runs
    errors = [line for line in logged(capsys) if line["level"] == "error"]
    assert [line["msg"] for line in errors] == ["extension made: job count failed"]
    after = len(runs)
    assert not threading.Event().wait(0.1) and len(runs) == after


def test_only_the_first_process_runs_jobs():
    ran = {}
    for worker in (1, 0):
        ran[worker] = threading.Event()
        job = Job(name="once", every_s=60, run=ran[worker].set)
        with TestClient(
            app_with(made(start=lambda host, job=job: Started(jobs=[job])), tiko_worker=worker)
        ):
            ran[worker].wait(0.3 if worker else 5)
    assert (ran[0].is_set(), ran[1].is_set()) == (True, False)


def test_an_error_in_a_route_ends_that_request_only():
    def fail():
        raise ValueError("made-up")

    routes = router(lambda r: r.add_api_route("/fail", fail))
    routes.add_api_route("/fine", lambda: "yes")
    app = app_with(made(start=lambda host: Started(router=routes)))
    client = TestClient(app, raise_server_exceptions=False, cookies=signed_in(app).cookies)
    failed = client.get("/api/ext/made/fail")
    assert (failed.status_code, failed.json()) == (
        500,
        {"error": {"code": "internal", "message": "internal server error"}},
    )
    assert client.get("/api/ext/made/fine").json() == "yes"
