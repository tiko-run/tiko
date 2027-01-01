"""SC-002 of spec 077: the role extensions work as, and who may make it."""

import uuid
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest
from psycopg import sql
from psycopg.errors import InsufficientPrivilege

from app.adapters.storage import postgres as pg
from tests.conftest import PG_SERVER

CHANGES = (
    "SELECT 1 FROM {table}",
    "INSERT INTO {table} DEFAULT VALUES",
    "UPDATE {table} SET {column} = DEFAULT",
    "DELETE FROM {table}",
    "TRUNCATE {table} CASCADE",
)


def run(conn, statement: str, **names: str):
    return conn.execute(
        sql.SQL(statement).format(**{key: sql.Identifier(name) for key, name in names.items()})
    )


@pytest.fixture
def admin():
    with psycopg.connect(PG_SERVER, autocommit=True) as conn:
        yield conn


@pytest.fixture
def ext_role(admin, monkeypatch) -> str:
    """A role no other test has made: roles belong to the whole Postgres server."""
    role = f"tiko_ext_{uuid.uuid4().hex[:8]}"
    monkeypatch.setattr(pg, "EXT_ROLE", role)
    yield role
    run(admin, "DROP ROLE IF EXISTS {role}", role=role)


@pytest.fixture
def owned(admin, pg_url, ext_role):
    """Makes databases whose owner is no superuser, like tiko_owner in docker-compose.yml."""
    made, opened = [], []

    def make(rights: str) -> tuple[pg.Database, str]:
        name = f"tiko_own_{uuid.uuid4().hex[:8]}"
        made.append(name)
        run(admin, f"CREATE ROLE {{name}} LOGIN {rights} PASSWORD 'own'", name=name)
        # Here the other two roles are older than this owner; in compose the owner makes them.
        run(admin, "GRANT tiko_app, tiko_jobs TO {name} WITH ADMIN TRUE", name=name)
        run(admin, "CREATE DATABASE {name} OWNER {name}", name=name)
        server = urlsplit(PG_SERVER)
        place = f"{name}:own@{server.hostname}:{server.port or 5432}"
        db = pg.Database(urlunsplit(server._replace(netloc=place, path=f"/{name}")))
        opened.append(db)
        return db, name

    yield make
    for db in opened:
        db.close()
    for name in made:
        run(admin, "DROP DATABASE IF EXISTS {name} WITH (FORCE)", name=name)
        run(admin, "DROP ROLE {name}", name=name)


def test_an_extension_reaches_no_table_of_tiko(pg_url):
    pg.shared(pg_url).allow_extensions()
    reached = []
    with psycopg.connect(pg_url, autocommit=True) as conn:
        tables = conn.execute(
            "SELECT c.relname, min(a.attname) FROM pg_class c"
            " JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped"
            " WHERE c.relkind IN ('r', 'p', 'v', 'm') AND c.relnamespace = 'public'::regnamespace"
            " GROUP BY c.relname"
        ).fetchall()
        run(conn, "SET ROLE {role}", role=pg.EXT_ROLE)
        for table, column in tables:
            for change in CHANGES:
                try:
                    with conn.transaction(force_rollback=True):
                        run(conn, change, table=table, column=column)
                    reached.append((table, change))
                except InsufficientPrivilege:
                    pass
        with pytest.raises(InsufficientPrivilege):
            conn.execute("CREATE TABLE public.mine (id text)")
    assert len(tables) > 20
    assert reached == []


def test_an_owner_like_the_one_in_compose_makes_the_role(owned, ext_role):
    db, _ = owned("CREATEROLE")
    db.allow_extensions()
    db.allow_extensions()
    workspace = db.default_workspace
    with psycopg.connect(db._url, autocommit=True) as conn:
        run(conn, "CREATE SCHEMA ext_notes AUTHORIZATION {role}", role=ext_role)
        run(conn, "SET ROLE {role}", role=ext_role)
        conn.execute(
            "CREATE TABLE ext_notes.notes (workspace_id text"
            " REFERENCES public.workspaces (id) ON DELETE CASCADE)"
        )
        conn.execute("INSERT INTO ext_notes.notes VALUES (%s)", (workspace,))
        with pytest.raises(InsufficientPrivilege):
            conn.execute("CREATE TABLE ext_notes.b (id text REFERENCES public.boards (id))")
    with db.transaction(None) as conn:
        conn.execute("DELETE FROM workspaces WHERE id = %s", (workspace,))
    with psycopg.connect(db._url) as conn:
        run(conn, "SET ROLE {role}", role=ext_role)
        assert conn.execute("SELECT count(*) FROM ext_notes.notes").fetchone() == (0,)


def test_an_owner_who_may_not_make_roles_is_told_what_to_run(owned, admin, ext_role):
    db, _ = owned("NOCREATEROLE")
    with pytest.raises(RuntimeError, match="As a superuser run: ") as refused:
        db.allow_extensions()
    admin.execute(str(refused.value).split("As a superuser run: ")[1])
    db.allow_extensions()


def test_a_role_that_bypasses_policies_is_refused(pg_url, admin, ext_role):
    run(admin, "CREATE ROLE {role} BYPASSRLS", role=ext_role)
    db = pg.shared(pg_url)
    try:
        with pytest.raises(RuntimeError, match=f"{ext_role} must exist, not be a superuser"):
            db.allow_extensions()
    finally:
        with psycopg.connect(pg_url, autocommit=True) as conn:
            run(conn, "DROP OWNED BY {role}", role=ext_role)


def test_without_extensions_the_role_is_not_made(owned, admin, ext_role):
    owned("CREATEROLE")
    found = admin.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (ext_role,)).fetchone()
    assert found is None
