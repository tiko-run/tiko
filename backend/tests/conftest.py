import os
import time
import uuid
from functools import partial
from urllib.parse import urlsplit, urlunsplit

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql

from app.adapters.storage import postgres
from app.api.workspace import kind_of
from app.config import Settings
from app.domain.accounts import hash_password
from app.domain.places import places
from app.main import create_app
from tests.jira_fake import FakeJira

PASSWORD = "test-password"
# How people sign in on a server with no settings for it.
PLAIN_WAYS = {
    "password": True,
    "mail": False,
    "services": [],
    "sign_up": "invite",
    "terms_url": "",
    "privacy_url": "",
    "url": "",
}
# A Postgres server to run the suite on, as a role that may create databases.
PG_SERVER = os.environ.get("TIKO_TEST_DATABASE_URL")


def pytest_configure(config):
    config.addinivalue_line("markers", "not_a_tracker: the fake server here is no tracker's")
    config.addinivalue_line("markers", "shared_rows: the module's tests share one app and its rows")
    if not PG_SERVER:
        raise pytest.UsageError(
            "the backend tests run on Postgres: `make test`, or set TIKO_TEST_DATABASE_URL"
        )


@pytest.fixture(scope="session")
def pg_url():
    """A database of this test run on PG_SERVER, migrated once, dropped at the end."""
    name = f"tiko_test_{os.getpid()}"
    with psycopg.connect(PG_SERVER, autocommit=True) as conn:
        conn.execute(f"DROP DATABASE IF EXISTS {name}")
        conn.execute(f"CREATE DATABASE {name}")
    url = urlunsplit(urlsplit(PG_SERVER)._replace(path=f"/{name}"))
    postgres.shared(url)
    # For the whole run: apps of module fixtures and processes the tests start use it too.
    os.environ["DATABASE_URL"] = url
    yield url
    postgres.shared(url).close()
    postgres.shared.cache_clear()
    with psycopg.connect(PG_SERVER, autocommit=True) as conn:
        conn.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


def empty_tables(pg_url: str) -> None:
    with psycopg.connect(pg_url, autocommit=True) as conn:
        workspace = conn.execute("SELECT id FROM workspaces WHERE kind = 'default'").fetchone()[0]
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                " AND tablename != 'schema_migrations'"
            )
        ]
        # A live room of the last test may still be saving; its app is never shut down.
        for attempt in range(5):
            try:
                conn.execute(f"TRUNCATE {', '.join(tables)} CASCADE")
                break
            except psycopg.errors.DeadlockDetected:
                if attempt == 4:
                    raise
                time.sleep(0.1)
        conn.execute(
            "INSERT INTO workspaces (id, name, kind, created_at)"
            " VALUES (%s, 'Default', 'default', now())",
            (workspace,),
        )
    postgres.shared(pg_url).seed(workspace)


@pytest.fixture(scope="module", autouse=True)
def pg_clean_module(pg_url, request):
    """A module whose apps live across its tests starts on empty tables once."""
    if request.node.get_closest_marker("shared_rows"):
        empty_tables(pg_url)


@pytest.fixture(autouse=True)
def pg_clean(pg_url, request):
    """Every other test starts on empty tables."""
    if not request.node.get_closest_marker("shared_rows"):
        empty_tables(pg_url)


@pytest.fixture(autouse=True)
def instance_password(monkeypatch):
    monkeypatch.setenv("TIKO_PASSWORD", PASSWORD)
    # No test reaches the real collector.
    monkeypatch.setenv("TIKO_STATS_URL", "http://127.0.0.1:9/")
    monkeypatch.setenv("TIKO_ERROR_REPORTS", "false")
    monkeypatch.setenv("TIKO_ERROR_REPORTS_DSN", "https://public@127.0.0.1:9/1")


@pytest.fixture(autouse=True)
def every_question_has_a_place(request, monkeypatch):
    """Whatever asks a tracker takes a place, as `asks` does for a method, and gives it back."""
    without: list[str] = []
    answer = httpx.MockTransport.handle_request

    def counted(self, asked):
        if not places.held():
            without.append(f"{asked.method} {asked.url}")
        return answer(self, asked)

    monkeypatch.setattr(httpx.MockTransport, "handle_request", counted)
    yield
    if not request.node.get_closest_marker("not_a_tracker"):
        assert not without, f"asked without a place, see app/domain/places.py: {without}"
    assert places.busy == 0


def all_rows(app) -> str:
    """Everything the app's database holds, as text."""
    db = app.state.boards._db
    with db.jobs() as conn:
        tables = [
            r["tablename"]
            for r in conn.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                " AND tablename != 'schema_migrations'"
            )
        ]
        found = [conn.execute(f"SELECT * FROM {t}").fetchall() for t in tables]
    return repr([tuple(row.values()) for table in found for row in table])


@pytest.fixture
def store(pg_url):
    """The storage module and the database of this test run."""
    return postgres, postgres.shared(pg_url)


@pytest.fixture
def in_default(pg_url):
    """For a test that calls the storage itself: its calls work in the default workspace, as a
    request would. Requests to an app name theirs as always."""
    from app.domain.workspaces import in_workspace

    with in_workspace(postgres.shared(pg_url).default_workspace):
        yield


def add_person(store, user_id: str) -> str:
    """An account to own rows: the reference is checked."""
    from app.domain.accounts import Person

    mod, db = store
    mod.UserRepo(db).add(Person(id=user_id, username=user_id, name=user_id, role="member"), "x")
    return user_id


def add_workspace(app, name: str) -> str:
    """An ordinary workspace: nothing in tiko makes a second one yet."""
    db, workspace = app.state.boards._db, uuid.uuid4().hex
    with db.transaction(workspace) as conn:
        conn.execute(
            "INSERT INTO workspaces (id, name, kind, created_at) VALUES (%s, %s, 'regular', now())",
            (workspace, name),
        )
    db.seed(workspace)
    return workspace


def add_account(app, username: str, places: dict[str, str]) -> TestClient:
    """Someone with a role in each of the workspaces, signed in."""
    db, user_id = app.state.boards._db, uuid.uuid4().hex
    with db.transaction(None) as conn:
        conn.execute(
            "INSERT INTO users (id, username, name, password_hash, created_at, welcomed_at)"
            " VALUES (%s, %s, %s, %s, now(), now())",
            (user_id, username, f"{username.title()} Example", hash_password(PASSWORD)),
        )
        for workspace, role in places.items():
            conn.execute(
                "INSERT INTO memberships (workspace_id, user_id, role) VALUES (%s, %s, %s)",
                (workspace, user_id, role),
            )
    app.state.accounts._users.settle_owners()
    return signed_in(app, username)


class Inside:
    """A client whose requests name one workspace where the contract wants one, as the web
    app's do."""

    def __init__(self, client: TestClient, workspace: str) -> None:
        self.client, self.app, self.workspace = client, client.app, workspace

    def request(self, method: str, url: str, **kwargs):
        if kind_of(method, url.partition("?")[0]) == "workspace":
            url = f"/api/w/{self.workspace}{url.removeprefix('/api')}"
        return self.client.request(method, url, **kwargs)

    def __getattr__(self, method: str):
        assert method in ("get", "post", "put", "patch", "delete"), method
        return partial(self.request, method.upper())


def run_sql(app, statement: str, params: tuple = ()) -> None:
    """Changes rows behind the app's back, in its workspace; `?` marks parameters."""
    run_sql_on(app.state.boards._db, statement, params)


def query_on(db, statement: str, params: tuple = ()) -> list[tuple]:
    """Rows of a query in the default workspace."""
    with db.transaction(db.default_workspace) as conn:
        return [tuple(row.values()) for row in conn.execute(statement.replace("?", "%s"), params)]


def run_sql_on(db, statement: str, params: tuple = ()) -> None:
    """Changes rows in the default workspace."""
    with db.transaction(db.default_workspace) as conn:
        conn.execute(statement.replace("?", "%s"), params)


def signed_in(app, username: str = "admin", password: str = PASSWORD) -> TestClient:
    """A client with a session; by default the admin made from TIKO_PASSWORD, let past the
    new password screen. Tests of that screen sign in by hand."""
    run_sql(app, "UPDATE users SET must_change_password = false WHERE username = ?", (username,))
    client = TestClient(app)
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 204
    return client


@pytest.fixture
def client() -> TestClient:
    return signed_in(create_app(Settings(db_path=":memory:")))


@pytest.fixture
def fake_jira() -> FakeJira:
    return FakeJira()


@pytest.fixture
def jira_client(fake_jira) -> TestClient:
    """App with a secret key and a fake Jira DC behind the HTTP transport."""
    settings = Settings(db_path=":memory:", tiko_secret_key="test-secret-key")
    return signed_in(create_app(settings, jira_transport=httpx.MockTransport(fake_jira)))


def run(conn, statement: str, **names: str):
    return conn.execute(
        sql.SQL(statement).format(**{key: sql.Identifier(name) for key, name in names.items()})
    )


@pytest.fixture
def pg_admin():
    with psycopg.connect(PG_SERVER, autocommit=True) as conn:
        yield conn


@pytest.fixture
def ext_role(pg_admin, monkeypatch) -> str:
    """A role no other test has made: roles belong to the whole Postgres server."""
    role = f"tiko_ext_{uuid.uuid4().hex[:8]}"
    monkeypatch.setattr(postgres, "EXT_ROLE", role)
    yield role
    run(pg_admin, "DROP ROLE IF EXISTS {role}", role=role)


@pytest.fixture
def owned(pg_admin, pg_url, ext_role):
    """Makes databases whose owner is no superuser, like tiko_owner in docker-compose.yml."""
    made, opened = [], []

    def make(rights: str) -> tuple[postgres.Database, str]:
        name = f"tiko_own_{uuid.uuid4().hex[:8]}"
        made.append(name)
        run(pg_admin, f"CREATE ROLE {{name}} LOGIN {rights} PASSWORD 'own'", name=name)
        # Here the other two roles are older than this owner; in compose the owner makes them.
        run(pg_admin, "GRANT tiko_app, tiko_jobs TO {name} WITH ADMIN TRUE", name=name)
        run(pg_admin, "CREATE DATABASE {name} OWNER {name}", name=name)
        server = urlsplit(PG_SERVER)
        place = f"{name}:own@{server.hostname}:{server.port or 5432}"
        db = postgres.Database(urlunsplit(server._replace(netloc=place, path=f"/{name}")))
        opened.append(db)
        return db, name

    yield make
    for db in opened:
        db.close()
    for name in made:
        run(pg_admin, "DROP DATABASE IF EXISTS {name} WITH (FORCE)", name=name)
        run(pg_admin, "DROP ROLE {name}", name=name)
