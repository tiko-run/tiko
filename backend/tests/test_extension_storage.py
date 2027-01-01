"""Spec 077: the role extensions work as (SC-002), who may make it, and their migrations."""

import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from threading import Barrier
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest
from psycopg import sql
from psycopg.errors import InsufficientPrivilege
from psycopg.rows import dict_row

from app.adapters.storage import postgres as pg
from tests.conftest import PG_SERVER
from tests.extensions.notes import extension as notes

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


@pytest.fixture
def db(owned) -> pg.Database:
    """A database whose owner is like the one in compose, ready for extensions."""
    made, _ = owned("CREATEROLE")
    made.allow_extensions()
    return made


@pytest.fixture
def folder(tmp_path):
    def write(**files: str) -> Path:
        for name, text in files.items():
            (tmp_path / f"{name.removeprefix('m')}.sql").write_text(text)
        return tmp_path

    return write


@contextmanager
def as_extension(db: pg.Database):
    with psycopg.connect(db._url, row_factory=dict_row) as conn:
        run(conn, "SET ROLE {role}", role=pg.EXT_ROLE)
        yield conn


def applied(db: pg.Database, name: str) -> list[int]:
    with as_extension(db) as conn:
        rows = run(conn, "SELECT number FROM {s}.schema_migrations", s=f"ext_{name}")
        return sorted(row["number"] for row in rows)


def tables(db: pg.Database, schema: str) -> set[str]:
    with psycopg.connect(db._url) as conn:
        found = conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = %s", (schema,))
        return {row[0] for row in found}


def test_migrations_make_the_tables_in_a_schema_of_their_own(db):
    before = tables(db, "public")
    db.migrate_extension("notes", notes.migrations)
    db.migrate_extension("notes", notes.migrations)
    assert tables(db, "ext_notes") == {"notes", "schema_migrations"}
    assert tables(db, "public") == before
    assert applied(db, "notes") == [1]


def test_a_newer_version_goes_on_from_the_last_file_and_keeps_rows(db, folder):
    db.migrate_extension("lines", folder(m001_init="CREATE TABLE lines (text text)"))
    with as_extension(db) as conn:
        conn.execute("INSERT INTO ext_lines.lines VALUES ('kept')")
    more = folder(m002_more="ALTER TABLE lines ADD COLUMN size int DEFAULT 1", m010_last="SELECT 1")
    db.migrate_extension("lines", more)
    with as_extension(db) as conn:
        rows = conn.execute("SELECT text, size FROM ext_lines.lines").fetchall()
    assert rows == [{"text": "kept", "size": 1}]
    assert applied(db, "lines") == [1, 2, 10]


def test_processes_that_start_together_apply_each_file_once(owned):
    db, _ = owned("CREATEROLE")
    together = Barrier(4)

    def start(_: int) -> None:
        together.wait()
        db.allow_extensions()
        db.migrate_extension("notes", notes.migrations)

    with ThreadPoolExecutor(4) as processes:
        list(processes.map(start, range(4)))
    assert applied(db, "notes") == [1]


def test_a_failed_file_leaves_nothing_and_is_tried_again(db, folder):
    broken = folder(m001_init="CREATE TABLE a (id int)", m002_bad="CREATE TABLE b (id int); nope")
    with pytest.raises(RuntimeError, match=r"migration 002_bad\.sql failed: .*nope"):
        db.migrate_extension("lines", broken)
    assert (tables(db, "ext_lines"), applied(db, "lines")) == ({"a", "schema_migrations"}, [1])
    db.migrate_extension("lines", folder(m002_bad="CREATE TABLE b (id int)"))
    assert applied(db, "lines") == [1, 2]


@pytest.mark.parametrize("rule", ["", "ON DELETE RESTRICT", "ON DELETE SET DEFAULT"])
def test_a_key_that_would_block_a_deletion_is_not_applied(db, folder, rule):
    key = f"CREATE TABLE a (w text REFERENCES public.workspaces (id) {rule})"
    with pytest.raises(RuntimeError, match=r"001_init\.sql: a_w_fkey of a needs ON DELETE CASCADE"):
        db.migrate_extension("lines", folder(m001_init=key))
    assert (tables(db, "ext_lines"), applied(db, "lines")) == ({"schema_migrations"}, [])


def test_a_key_between_its_own_tables_is_free(db, folder):
    own = "CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (a int REFERENCES a (id))"
    db.migrate_extension("lines", folder(m001_init=own))
    assert applied(db, "lines") == [1]


def test_a_migration_cannot_touch_the_tables_of_tiko(db, folder):
    with pytest.raises(RuntimeError, match="must be owner of table boards"):
        db.migrate_extension("lines", folder(m001_init="DROP TABLE public.boards"))


@pytest.mark.parametrize(
    ("files", "why"),
    [
        ({"init": ""}, "init.sql has no number"),
        ({"m001_a": "", "m1_b": ""}, "share a number"),
    ],
)
def test_file_names_are_checked_before_the_schema_is_made(db, folder, files, why):
    with pytest.raises(RuntimeError, match=why):
        db.migrate_extension("lines", folder(**files))
    assert tables(db, "ext_lines") == set()
