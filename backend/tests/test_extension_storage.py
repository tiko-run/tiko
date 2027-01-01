"""Spec 077: the role extensions work as (SC-002), who may make it, and their migrations."""

import re
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from threading import Barrier

import psycopg
import pytest
from psycopg.errors import InsufficientPrivilege
from psycopg.rows import dict_row

from app.adapters.storage import postgres as pg
from tests.conftest import PG_SERVER, run
from tests.extensions.notes import extension as notes

CHANGES = (
    "SELECT 1 FROM {table}",
    "INSERT INTO {table} DEFAULT VALUES",
    "UPDATE {table} SET {column} = DEFAULT",
    "DELETE FROM {table}",
    "TRUNCATE {table} CASCADE",
)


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


def test_an_owner_who_may_not_make_roles_is_told_what_to_run(owned, pg_admin, ext_role):
    db, _ = owned("NOCREATEROLE")
    with pytest.raises(RuntimeError, match="As a superuser run: ") as refused:
        db.allow_extensions()
    pg_admin.execute(str(refused.value).split("As a superuser run: ")[1])
    db.allow_extensions()


def test_a_role_that_bypasses_policies_is_refused(pg_url, pg_admin, ext_role):
    run(pg_admin, "CREATE ROLE {role} BYPASSRLS", role=ext_role)
    db = pg.shared(pg_url)
    try:
        with pytest.raises(RuntimeError, match=f"{ext_role} must exist, not be a superuser"):
            db.allow_extensions()
    finally:
        with psycopg.connect(pg_url, autocommit=True) as conn:
            run(conn, "DROP OWNED BY {role}", role=ext_role)


def test_without_extensions_the_role_is_not_made(owned, pg_admin, ext_role):
    owned("CREATEROLE")
    found = pg_admin.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (ext_role,)).fetchone()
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


@pytest.mark.parametrize("column", ["w text NOT NULL", "w text PRIMARY KEY"])
def test_a_column_that_must_have_a_value_cannot_be_set_to_null(db, folder, column):
    table = "CREATE TABLE a ({} REFERENCES public.workspaces (id) ON DELETE {})"
    with pytest.raises(RuntimeError, match=r"001_init\.sql: a_w_fkey of a needs ON DELETE CASCADE"):
        db.migrate_extension("lines", folder(m001_init=table.format(column, "SET NULL")))
    db.migrate_extension("lines", folder(m001_init=table.format(column, "CASCADE")))
    assert applied(db, "lines") == [1]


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


def test_a_failed_update_takes_the_schemas_of_extensions_away_before_the_dump(db):
    """What updater.py runs before it loads the dump; a schema left behind would stop it."""
    source = (Path(__file__).parents[2] / "updater/updater.py").read_text()
    empty = re.search(r'EMPTY_DATABASE = """(.+?)"""', source, re.DOTALL)[1]
    db.migrate_extension("notes", notes.migrations)
    with psycopg.connect(PG_SERVER, dbname=db._url.rsplit("/", 1)[1]) as conn:
        # Here the owner is made by the test; the updater names the one of compose.
        conn.execute(empty.replace("AUTHORIZATION tiko_owner", ""))
        left = conn.execute(
            "SELECT nspname FROM pg_namespace WHERE nspname = 'public' OR nspname LIKE 'ext%'"
        ).fetchall()
        assert left == [("public",)]
