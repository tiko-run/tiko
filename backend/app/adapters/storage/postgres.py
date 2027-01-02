import json
import logging
import re
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from functools import cache
from importlib.resources.abc import Traversable
from pathlib import Path
from typing import Any, Literal

import psycopg
from psycopg import sql
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row
from psycopg.types.datetime import TimestamptzBinaryLoader, TimestamptzLoader
from psycopg.types.string import TextBinaryLoader, TextLoader
from psycopg_pool import ConnectionPool

from app.domain import copies
from app.domain.accounts import NO_PASSWORD, Account, PassesOn, Person, PersonRecord, Role
from app.domain.api_keys import ApiKey, EndReason, StoredKey
from app.domain.attempts import BROWSERS_PER_PERSON
from app.domain.boards import (
    BoardDoc,
    BoardRecord,
    BoardRow,
    TimerWatch,
    TrashRow,
    image_files,
    planned_stages,
)
from app.domain.copies import Copy, CopyInfo, Latest, Written
from app.domain.day import Widgets
from app.domain.errors import (
    AccountDisabled,
    EmailTaken,
    Forbidden,
    IdentityTaken,
    LastWay,
    NotFound,
    OwnerMustStay,
    TaskLimit,
    TaskNotFound,
    UsernameTaken,
    ValidationFailed,
    VersionConflict,
    VoteClosed,
    WorkspaceGone,
    WorkspaceLimit,
    WorkspacesClosing,
)
from app.domain.files import Picture, Served, StoredFile
from app.domain.folders import Folder
from app.domain.invites import Invite
from app.domain.members import BoardRole, Member, MemberUser, ShareRole
from app.domain.onboarding import Onboarding, merged
from app.domain.own_tasks import PREFIX, Found, Line, Mine, OwnTask
from app.domain.people_sync import PeoplePlan
from app.domain.planning import (
    IndexedStage,
    PlanningField,
    PlanningPerson,
    SavedView,
    StageType,
    TimeOff,
)
from app.domain.ports import Asked, NewIdentity, Tried
from app.domain.relations import MAX_CALL
from app.domain.reminders import MyReminder, MyReminders, WaitingReminder, board_reminders
from app.domain.room import Kind, Limit, Rooms
from app.domain.services import MyIdentity
from app.domain.sign_in import Flow
from app.domain.stickers import PackSticker
from app.domain.task_changes import ParentTask, TaskChange
from app.domain.tasks import Task, now_iso
from app.domain.voting import Ballot, Participant, Round
from app.domain.webhooks import Deliveries, Delivery, StoredHook, Webhook
from app.domain.workspaces import (
    KEEP_CLOSED_H,
    MAX_CLOSED,
    ClosedWorkspace,
    Closing,
    Leaving,
    Place,
    WorkspaceMissing,
    current_workspace,
)
from app.observability import DB_HELD, DB_HELD_BY_KIND, DB_WAIT

log = logging.getLogger(__name__)

MIGRATIONS = sorted(
    (int(path.name.split("_", 1)[0]), path)
    for path in (Path(__file__).parent / "pg_migrations").glob("*.sql")
)
APP_ROLE, JOBS_ROLE = "tiko_app", "tiko_jobs"
# Extensions work as it: no rights on the tables here, only to refer to two of them (spec 077).
EXT_ROLE = "tiko_ext"
# Any constant works; it only has to be the same in every process of this app.
_MIGRATION_LOCK = 0x7469_6B6F


class _IsoLoader(TimestamptzLoader):
    # The domain keeps times as ISO strings, as SQLite stored them.
    def load(self, data):
        return super().load(data).astimezone(UTC).isoformat(timespec="seconds")


class _IsoBinaryLoader(TimestamptzBinaryLoader):
    def load(self, data):
        return super().load(data).astimezone(UTC).isoformat(timespec="seconds")


def _setup(conn: psycopg.Connection, role: str | None) -> None:
    conn.adapters.register_loader("timestamptz", _IsoLoader)
    conn.adapters.register_loader("timestamptz", _IsoBinaryLoader)
    # JSON comes back as its text: the domain validates it with pydantic.
    conn.adapters.register_loader("jsonb", TextLoader)
    conn.adapters.register_loader("jsonb", TextBinaryLoader)
    conn.execute("SET TIME ZONE 'UTC'")
    if role:
        conn.execute(sql.SQL("SET ROLE {}").format(sql.Identifier(role)))


def _connect(url: str) -> psycopg.Connection:
    conn = psycopg.connect(url, autocommit=True, row_factory=dict_row)
    _setup(conn, None)
    return conn


class Database:
    """Two pools over one login: requests run as tiko_app inside one workspace, jobs that cross
    workspaces as tiko_jobs. The owner the URL names only migrates."""

    def __init__(self, url: str, *, pool_size: int = 4) -> None:
        self._url = url
        with _connect(url) as conn:
            self._migrate(conn)
            _refuse_bypass(conn, APP_ROLE, JOBS_ROLE)
            self.default_workspace = _default_workspace(conn)
        self._app = self._pool(APP_ROLE, pool_size)
        self._jobs = self._pool(JOBS_ROLE, 2)
        # Apart from the requests, so an extension neither takes their connections nor leaves
        # anything behind on them.
        self._extensions: ConnectionPool | None = None
        self.seed(self.default_workspace)

    def seed(self, workspace: str) -> None:
        """What a new workspace starts with; safe to run again."""
        with self.jobs() as conn:
            _seed(conn, workspace)
            # The random id of the usage stats, made here so processes that start together
            # share it.
            conn.execute(
                "INSERT INTO server_settings (key, value)"
                " VALUES ('instance_id', gen_random_uuid()::text) ON CONFLICT DO NOTHING"
            )

    def _pool(self, role: str, size: int) -> ConnectionPool:
        return ConnectionPool(
            self._url,
            min_size=1,
            max_size=size,
            kwargs={"autocommit": True, "row_factory": dict_row},
            configure=lambda conn: _setup(conn, role),
            name=role,
            open=True,
        )

    def allow_extensions(self) -> None:
        """Makes the role extensions work as and their pool. Called only when one is loaded, so
        a server without them stays as it is."""
        with _connect(self._url) as conn, _migrating(conn):
            _extension_role(conn)
            _refuse_bypass(conn, EXT_ROLE)
        if self._extensions is None:
            self._extensions = self._pool(EXT_ROLE, 2)

    def migrate_extension(self, name: str, folder: Traversable) -> None:
        """Applies an extension's new files to its schema, each in a transaction of its own."""
        steps = _extension_steps(folder)
        schema = f"ext_{name}"
        with _connect(self._url) as conn, _migrating(conn):
            conn.execute(
                sql.SQL("CREATE SCHEMA IF NOT EXISTS {} AUTHORIZATION {}").format(
                    sql.Identifier(schema), sql.Identifier(EXT_ROLE)
                )
            )
            with conn.transaction():
                _work_in(conn, schema)
                conn.execute(
                    "CREATE TABLE IF NOT EXISTS schema_migrations"
                    " (number integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
                )
                done = {r["number"] for r in conn.execute("SELECT number FROM schema_migrations")}
            for number, step in steps:
                if number in done:
                    continue
                try:
                    with conn.transaction():
                        _work_in(conn, schema)
                        conn.execute(step.read_text(encoding="utf-8"))
                        _refuse_blocking_keys(conn, schema, step.name)
                        conn.execute(
                            "INSERT INTO schema_migrations (number) VALUES (%s)", (number,)
                        )
                except psycopg.Error as error:
                    raise RuntimeError(f"migration {step.name} failed: {error}") from error
                log.info("extension %s migrated to %s", name, number)

    @staticmethod
    def _migrate(conn: psycopg.Connection) -> None:
        # The table too: IF NOT EXISTS does not make two creations at once safe.
        with _migrating(conn):
            conn.execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations"
                " (number integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
            )
            done = {r["number"] for r in conn.execute("SELECT number FROM schema_migrations")}
            for number, path in MIGRATIONS:
                if number in done:
                    continue
                with conn.transaction():
                    conn.execute(path.read_text())
                    conn.execute("INSERT INTO schema_migrations (number) VALUES (%s)", (number,))
                log.info("database migrated to %s", number)

    def close(self) -> None:
        self._app.close()
        self._jobs.close()
        if self._extensions:
            self._extensions.close()

    def lock(self, name: str) -> "Lock":
        """One holder at a time across the processes on this database, for work that takes
        several transactions."""
        return Lock(self._url, name)

    def transaction(self, workspace: str | None, kind: str | None = None):
        """One transaction as tiko_app, seeing only `workspace`; None sees global tables only."""
        return self._tx(self._app, workspace, kind or sys._getframe(1).f_code.co_qualname)

    def jobs(self):
        """One transaction as tiko_jobs, for work that crosses workspaces."""
        return self._tx(self._jobs, None, sys._getframe(1).f_code.co_qualname)

    @contextmanager
    def extension(self, name: str) -> Iterator[psycopg.Connection]:
        """One transaction on the tables of one extension."""
        schema = f"ext_{name}"
        with self._tx(self._extensions, None, schema) as conn:
            conn.execute(sql.SQL("SET LOCAL search_path TO {}").format(sql.Identifier(schema)))
            yield conn

    @contextmanager
    def _tx(self, pool: ConnectionPool, workspace: str | None, kind: str) -> Iterator:
        asked = time.perf_counter()
        with pool.connection() as conn:
            started = time.perf_counter()
            DB_WAIT.observe(started - asked)
            try:
                with conn.transaction():
                    if workspace:
                        # Local to the transaction, so the pooled connection forgets it after.
                        conn.execute(
                            "SELECT set_config('app.workspace_id', %s, true)", (workspace,)
                        )
                    yield conn
            finally:
                held = time.perf_counter() - started
                DB_HELD.observe(held)
                DB_HELD_BY_KIND.labels(kind).observe(held)

    def size(self) -> int:
        """Bytes the database takes on disk."""
        with self.jobs() as conn:
            return conn.execute("SELECT pg_database_size(current_database()) AS n").fetchone()["n"]

    def ping(self) -> bool:
        try:
            with self._app.connection() as conn:
                return conn.execute("SELECT 1 AS one").fetchone()["one"] == 1
        except psycopg.Error:
            return False


@cache
def shared(url: str) -> Database:
    """One database per process: apps built again, as tests do, reuse its pools."""
    return Database(url)


@contextmanager
def _migrating(conn: psycopg.Connection) -> Iterator[None]:
    """Several processes start together; one changes the schema, the others find it done."""
    conn.execute("SELECT pg_advisory_lock(%s)", (_MIGRATION_LOCK,))
    try:
        yield
    finally:
        conn.execute("SELECT pg_advisory_unlock(%s)", (_MIGRATION_LOCK,))


def _extension_role(conn: psycopg.Connection) -> None:
    role = sql.Identifier(EXT_ROLE)
    # Each only when missing: an owner who may not do it can have had it done by an admin.
    exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (EXT_ROLE,)).fetchone()
    try:
        if not exists:
            conn.execute(sql.SQL("CREATE ROLE {} NOLOGIN").format(role))
        may = conn.execute("SELECT pg_has_role(%s, 'SET') AS may", (EXT_ROLE,)).fetchone()["may"]
        if not may:
            conn.execute(
                sql.SQL("GRANT {} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE").format(role)
            )
    except psycopg.errors.InsufficientPrivilege as error:
        owner = conn.info.user
        raise RuntimeError(
            f"extensions need the database role {EXT_ROLE}, and {owner} may not set it up."
            f" As a superuser run: CREATE ROLE {EXT_ROLE} NOLOGIN;"
            f' GRANT {EXT_ROLE} TO "{owner}" WITH SET TRUE, INHERIT FALSE;'
        ) from error
    # Every time: a database restored from before the first extension lacks them.
    conn.execute(sql.SQL("GRANT USAGE ON SCHEMA public TO {}").format(role))
    conn.execute(sql.SQL("GRANT REFERENCES (id) ON users, workspaces TO {}").format(role))


def _extension_steps(folder: Traversable) -> list[tuple[int, Traversable]]:
    steps: dict[int, Traversable] = {}
    for file in folder.iterdir():
        if not file.name.endswith(".sql"):
            continue
        named = re.fullmatch(r"(\d+)_.+\.sql", file.name)
        if named is None:
            raise RuntimeError(f"migration {file.name} has no number, as in 001_init.sql")
        number = int(named[1])
        if number in steps:
            raise RuntimeError(f"migrations {steps[number].name} and {file.name} share a number")
        steps[number] = file
    return sorted(steps.items(), key=lambda step: step[0])


def _work_in(conn: psycopg.Connection, schema: str) -> None:
    """The rest of the transaction is an extension's, in its own schema."""
    conn.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(EXT_ROLE)))
    conn.execute(sql.SQL("SET LOCAL search_path TO {}").format(sql.Identifier(schema)))


def _refuse_blocking_keys(conn: psycopg.Connection, schema: str, file: str) -> None:
    """A foreign key of an extension must not keep tiko from deleting its own row."""
    row = conn.execute(
        "SELECT c.conname, t.relname FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid"
        " JOIN pg_class target ON target.oid = c.confrelid"
        " WHERE c.contype = 'f' AND (c.confdeltype NOT IN ('c', 'n')"
        # Nothing can be set to NULL in a column that must have a value.
        " OR (c.confdeltype = 'n' AND EXISTS (SELECT 1 FROM pg_attribute a"
        " WHERE a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) AND a.attnotnull)))"
        " AND t.relnamespace = %s::regnamespace"
        " AND target.relnamespace = 'public'::regnamespace ORDER BY c.conname LIMIT 1",
        (schema,),
    ).fetchone()
    if row:
        raise RuntimeError(
            f"migration {file}: {row['conname']} of {row['relname']} needs"
            " ON DELETE CASCADE, or ON DELETE SET NULL on a column that may be empty"
        )


def _refuse_bypass(conn: psycopg.Connection, *roles: str) -> None:
    for role in roles:
        row = conn.execute(
            "SELECT r.rolsuper, r.rolbypassrls,"
            " EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid"
            " AND c.relnamespace = 'public'::regnamespace) AS owns"
            " FROM pg_roles r WHERE r.rolname = %s",
            (role,),
        ).fetchone()
        if row is None or row["rolsuper"] or row["rolbypassrls"] or row["owns"]:
            raise RuntimeError(
                f"database role {role} must exist, not be a superuser, not have BYPASSRLS"
                " and own no table; see the guide's database page"
            )


class Lock:
    def __init__(self, url: str, name: str) -> None:
        self._url = url
        self._name = name
        # Threads of one process queue here, so each process waits with one connection.
        self._threads = threading.Lock()
        self._conn: psycopg.Connection | None = None

    def __enter__(self) -> "Lock":
        self._threads.acquire()
        try:
            # A connection of its own: the work inside takes pooled ones, and the lock goes
            # with the connection when the process dies.
            self._conn = _connect(self._url)
            self._conn.execute("SELECT pg_advisory_lock(hashtextextended(%s, 0))", (self._name,))
        except BaseException:
            self._release()
            raise
        return self

    def __exit__(self, *exc: object) -> None:
        self._release()

    def _release(self) -> None:
        if self._conn:
            self._conn.close()
            self._conn = None
        self._threads.release()


def _seed(conn: psycopg.Connection, workspace: str) -> None:
    conn.execute(
        "INSERT INTO planning_fields (workspace_id, id, name, position)"
        " VALUES (%s, 'priority', 'Priority', 1), (%s, 'size', 'Size', 2),"
        " (%s, 'team', 'Team', 3) ON CONFLICT DO NOTHING",
        (workspace, workspace, workspace),
    )


# What the default workspace is called until an admin names it.
_UNNAMED = "Default"


def _default_workspace(conn: psycopg.Connection) -> str:
    conn.execute(
        "INSERT INTO workspaces (id, name, kind, created_at) VALUES (%s, %s, 'default', %s)"
        " ON CONFLICT DO NOTHING",
        (uuid.uuid4().hex, _UNNAMED, now_iso()),
    )
    return conn.execute("SELECT id FROM workspaces WHERE kind = 'default'").fetchone()["id"]


class _Repo:
    def __init__(self, db: Database, workspace: str | None = None) -> None:
        self._db = db
        self._fixed = workspace

    @property
    def _ws(self) -> str:
        # Given at construction, else the request's or job's. Never a default one: a forgotten
        # workspace would then read and write another team's rows.
        workspace = self._fixed or current_workspace.get()
        if workspace is None:
            raise WorkspaceMissing("storage was asked for rows without a workspace")
        return workspace

    def _tx(self):
        # Named after the repository method, so a slow kind of work can be told from the rest.
        return self._db.transaction(self._ws, sys._getframe(1).f_code.co_qualname)

    def _server_tx(self):
        """For global tables, before a workspace is known: no workspace's rows are seen."""
        return self._db.transaction(None, sys._getframe(1).f_code.co_qualname)


# Rows `i` of a workspace that is not closed.
_IN_OPEN = "JOIN workspaces w ON w.id = i.workspace_id AND w.closed_at IS NULL"
# Until then the owner can take a closed workspace `w` back, and only after it is it erased. By
# the clock of the database, as it was when the transaction began.
_KEPT = f"w.closed_at > now() - interval '{KEEP_CLOSED_H} hours'"
_OVER = f"w.closed_at IS NOT NULL AND NOT {_KEPT}"


def _is_open(conn: psycopg.Connection, workspace: str) -> bool:
    return (
        conn.execute(
            "SELECT 1 FROM workspaces WHERE id = %s AND closed_at IS NULL", (workspace,)
        ).fetchone()
        is not None
    )


class PgWorkspaces:
    """Reads only global tables, so it works before the workspace is known."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def of_board(self, board_id: str) -> str | None:
        with self._db.transaction(None) as conn:
            row = conn.execute(
                f"SELECT i.workspace_id FROM board_index i {_IN_OPEN} WHERE i.board_id = %s",
                (board_id,),
            ).fetchone()
        return row["workspace_id"] if row else None

    def of_public_token(self, token: str) -> str | None:
        with self._db.transaction(None) as conn:
            row = conn.execute(
                f"SELECT i.workspace_id FROM board_index i {_IN_OPEN} WHERE i.public_token = %s",
                (token,),
            ).fetchone()
        return row["workspace_id"] if row else None

    def of_person(self, user_id: str) -> list[Place]:
        with self._db.transaction(None) as conn:
            rows = conn.execute(
                f"SELECT w.id, w.name, m.role, {_OWNS} AS owner FROM memberships m"
                " JOIN workspaces w ON w.id = m.workspace_id"
                " WHERE m.user_id = %s AND w.closed_at IS NULL ORDER BY lower(w.name), w.id",
                (user_id,),
            ).fetchall()
        return [Place(**row) for row in rows]

    def role_in(self, user_id: str, workspace: str) -> Role | None:
        with self._db.transaction(None) as conn:
            row = conn.execute(
                f"SELECT i.role FROM memberships i {_IN_OPEN}"
                " WHERE i.user_id = %s AND i.workspace_id = %s",
                (user_id, workspace),
            ).fetchone()
        return row["role"] if row else None

    def is_open(self, workspace: str) -> bool:
        with self._db.transaction(None) as conn:
            return _is_open(conn, workspace)

    def name(self, workspace: str) -> str | None:
        with self._db.transaction(None) as conn:
            row = conn.execute("SELECT name FROM workspaces WHERE id = %s", (workspace,)).fetchone()
        return row["name"] if row else None

    def given_name(self, workspace: str) -> str | None:
        with self._db.transaction(None) as conn:
            row = conn.execute(
                "SELECT name FROM workspaces WHERE id = %s AND (kind, name) <> ('default', %s)",
                (workspace, _UNNAMED),
            ).fetchone()
        return row["name"] if row else None

    def rename(self, workspace: str, name: str) -> None:
        with self._db.transaction(None) as conn:
            conn.execute("UPDATE workspaces SET name = %s WHERE id = %s", (name, workspace))


# The member `m` answers for the workspace `w`.
_OWNS = "(w.kind <> 'demo' AND w.owner_id IS NOT DISTINCT FROM m.user_id)"
# An active admin of the workspace `w`, by the age of their account.
_ADMINS = (
    "SELECT u.id, u.name FROM memberships a JOIN users u ON u.id = a.user_id"
    " WHERE a.workspace_id = w.id AND a.role = 'admin' AND u.disabled_at IS NULL"
)
_OLDEST = "u.created_at, u.id LIMIT 1"


def _lock_people(conn: psycopg.Connection) -> None:
    """Who is in a workspace, as what and who owns it change one at a time on the whole server.
    Such changes are rare, and one lock cannot be taken in the wrong order."""
    _lock_key(conn, "people of workspaces")


def _lock_members(conn: psycopg.Connection, workspace: str) -> None:
    """Before the people of a workspace change: it may have been closed since the request
    found it."""
    _lock_people(conn)
    if not _is_open(conn, workspace):
        raise WorkspaceGone("There is no such workspace, or you are not in it.")


def _settle(conn: psycopg.Connection, workspaces: "list[str] | None" = None) -> None:
    """An ordinary workspace whose owner is not an active admin of it goes to one who is; all
    of them for None, where the default one goes to the server admin first. Lock people first."""
    first = "(w.kind = 'default' AND u.server_admin) DESC, " if workspaces is None else ""
    conn.execute(
        f"UPDATE workspaces w SET owner_id = (SELECT id FROM ({_ADMINS}"
        f" ORDER BY {first}{_OLDEST}) AS next)"
        " WHERE w.kind <> 'demo' AND (%s::text[] IS NULL OR w.id = ANY(%s))"
        f" AND (w.closed_at IS NULL OR {_KEPT})"
        f" AND NOT EXISTS ({_ADMINS} AND u.id = w.owner_id)",
        (workspaces, workspaces),
    )


def _owner(conn: psycopg.Connection, workspace: str) -> str | None:
    """Who owns an ordinary workspace; a demo one refuses."""
    row = conn.execute(
        "SELECT kind, owner_id FROM workspaces WHERE id = %s", (workspace,)
    ).fetchone()
    if row["kind"] == "demo":
        raise Forbidden("A demo workspace cannot be left or handed over.")
    return row["owner_id"]


def _workspaces_owned(conn: psycopg.Connection, user_id: str) -> int:
    """Lock people first. A demo workspace has no owner in this sense."""
    return conn.execute(
        "SELECT COUNT(*) AS n FROM workspaces"
        " WHERE owner_id = %s AND kind <> 'demo' AND closed_at IS NULL",
        (user_id,),
    ).fetchone()["n"]


def _too_many_closed(conn: psycopg.Connection, user_id: str) -> bool:
    """Closed ones are not counted as owned, so making and closing in turns would fill the disk."""
    return (
        conn.execute(
            f"SELECT COUNT(*) AS n FROM workspaces w WHERE w.owner_id = %s AND {_KEPT}",
            (user_id,),
        ).fetchone()["n"]
        >= MAX_CLOSED
    )


def _lock_workspace(conn: psycopg.Connection, workspace: str) -> None:
    # Count-then-insert checks run one at a time per workspace, as SQLite's write lock did.
    conn.execute("SELECT 1 FROM workspaces WHERE id = %s FOR UPDATE", (workspace,))


def _sole_admin(conn: psycopg.Connection, workspace: str, user_id: str) -> bool:
    """Whether the person is the last active admin of the workspace; lock it first."""
    return conn.execute(
        "SELECT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id"
        " WHERE m.workspace_id = %s AND m.user_id = %s AND m.role = 'admin'"
        " AND u.disabled_at IS NULL) AND (SELECT COUNT(*) FROM memberships m"
        " JOIN users u ON u.id = m.user_id WHERE m.workspace_id = %s AND m.role = 'admin'"
        " AND u.disabled_at IS NULL) <= 1 AS sole",
        (workspace, user_id, workspace),
    ).fetchone()["sole"]


def _lock_key(conn: psycopg.Connection, *parts: str) -> None:
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("\x1f".join(parts),))


def _index_stages(conn: psycopg.Connection, ws: str, board_id: str, doc: BoardDoc) -> None:
    # In the transaction that saves the board, so the workload never sees a half-saved plan.
    conn.execute("DELETE FROM planning_stages WHERE board_id = %s", (board_id,))
    stages = planned_stages(doc)
    if stages:
        conn.cursor().executemany(
            "INSERT INTO planning_stages"
            ' (workspace_id, board_id, person_id, row_title, type, start, "end")'
            " VALUES (%s, %s, %s, %s, %s, %s, %s)",
            [(ws, board_id, *stage) for stage in stages],
        )


# How long a reminder that left its board remembers who set it, for an undo.
_REMINDER_KEPT = timedelta(days=30)
_REMINDER_COLUMNS = ("note", "due_at", "snoozed_until", "repeat", "done", "watch", "holder")
_UPSERT_REMINDER = (
    f"INSERT INTO board_reminders AS r (workspace_id, board_id, reminder_id, set_by,"
    f" {', '.join(_REMINDER_COLUMNS)})"
    # Someone who left the workspace before the save sets nothing.
    " VALUES (%s, %s, %s, (SELECT user_id FROM memberships WHERE user_id = %s"
    " AND workspace_id = %s),"
    " %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)"
    " ON CONFLICT (board_id, reminder_id) DO UPDATE SET removed_at = NULL,"
    f" {', '.join(f'{c} = excluded.{c}' for c in _REMINDER_COLUMNS)}"
    f" WHERE r.removed_at IS NOT NULL OR ({', '.join(f'r.{c}' for c in _REMINDER_COLUMNS)})"
    f" IS DISTINCT FROM ({', '.join(f'excluded.{c}' for c in _REMINDER_COLUMNS)})"
)


def index_reminders(
    conn: psycopg.Connection,
    ws: str,
    board_id: str,
    doc: BoardDoc,
    made: Mapping[str, str] | None = None,
) -> None:
    """Who set a reminder is written with its first row and never again."""
    reminders = board_reminders(doc)
    now = datetime.now(UTC)
    conn.execute(
        "UPDATE board_reminders SET removed_at = %s"
        " WHERE board_id = %s AND removed_at IS NULL AND NOT reminder_id = ANY(%s)",
        (now, board_id, [r.id for r in reminders]),
    )
    conn.execute(
        "DELETE FROM board_reminders WHERE board_id = %s AND removed_at < %s",
        (board_id, now - _REMINDER_KEPT),
    )
    if reminders:
        conn.cursor().executemany(
            _UPSERT_REMINDER,
            [
                (
                    ws,
                    board_id,
                    r.id,
                    (made or {}).get(r.id),
                    ws,
                    r.note,
                    r.due_at,
                    r.snoozed_until,
                    r.repeat,
                    r.done,
                    json.dumps(r.watch) if r.watch else None,
                    json.dumps(r.holder) if r.holder else None,
                )
                for r in reminders
            ],
        )


def _doc(doc: BoardDoc) -> str:
    return doc.model_dump_json(exclude_none=True)


# A board out of the trash; `b` is the boards row.
_ALIVE = "b.deleted_at IS NULL"


class _Limited(_Repo):
    """Rows a workspace may have room for only so many of."""

    def __init__(
        self, db: Database, workspace: str | None = None, rooms: Rooms | None = None
    ) -> None:
        super().__init__(db, workspace)
        self._rooms = rooms or Rooms()


class PgRoomUse(_Repo):
    def used(self) -> dict[Kind, int]:
        with self._tx() as conn:
            return {"boards": _boards_in(conn), "bytes": _bytes_in(conn)}


def _boards_in(conn: psycopg.Connection) -> int:
    return conn.execute("SELECT COUNT(*) AS n FROM boards WHERE deleted_at IS NULL").fetchone()["n"]


def _bytes_in(conn: psycopg.Connection) -> int:
    return conn.execute("SELECT coalesce(sum(size), 0)::bigint AS n FROM files").fetchone()["n"]


class PgBoardRepo(_Limited):
    def listing(
        self, user_id: str, board_id: str | None = None, others: bool = False
    ) -> list[BoardRow]:
        if board_id:
            which = "b.id = %(board)s"
        elif others:
            # A demo visitor's boards are theirs alone and gone in days; they would bury the rest.
            which = "m.role IS NOT NULL OR u.demo_expires_at IS NULL"
        else:
            which = (
                "b.id IN (SELECT board_id FROM board_members WHERE user_id = %(user)s"
                " UNION SELECT id FROM boards WHERE everyone_role IS NOT NULL)"
            )
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT b.id, b.name, b.created_at, b.updated_at, b.everyone_role,"
                " m.role AS member_role,"
                " o.user_id AS owner_id, u.name AS owner_name,"
                " i.public_token IS NOT NULL AS public,"
                " CASE WHEN b.has_nodes THEN b.version END AS preview,"
                " s.user_id IS NOT NULL AS starred, f.folder_id FROM boards b"
                " JOIN board_index i ON i.board_id = b.id"
                " LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = %(user)s"
                " LEFT JOIN board_members o ON o.board_id = b.id AND o.role = 'owner'"
                " LEFT JOIN board_stars s ON s.board_id = b.id AND s.user_id = %(user)s"
                " LEFT JOIN folder_boards f ON f.board_id = b.id AND f.user_id = %(user)s"
                f" LEFT JOIN users u ON u.id = o.user_id WHERE {_ALIVE} AND ({which})"
                # Changes in the same second keep one order, the one Home sorts by too.
                " ORDER BY b.updated_at DESC, b.created_at DESC, b.id",
                {"user": user_id, "board": board_id},
            ).fetchall()
        return [BoardRow(**row) for row in rows]

    def create(
        self, name: str, doc: BoardDoc, owner_id: str, limit: int | None = None
    ) -> str | None:
        room = self._rooms.limit(self._ws, "boards")
        with self._tx() as conn:
            if limit is not None:
                _lock_key(conn, "owned", owner_id)
                if self._owned(conn, owner_id) >= limit:
                    return None
            self._lock_room(conn, room)
            room.check(lambda: _boards_in(conn))
            return self._insert(conn, name, doc, owner_id)

    def _lock_room(self, conn: psycopg.Connection, room: Limit) -> None:
        """Before boards are counted, so two at once do not both take the last place, and before
        the person's row changes, as every way in takes the two in this order. Not the lock of
        the workspace's row, which saves of its boards would wait for."""
        if room.most is not None:
            _lock_key(conn, "room", self._ws, "boards")

    def create_welcome(self, user_id: str, name: str, doc: BoardDoc) -> str | None:
        with self._tx() as conn:
            waits = conn.execute(
                "SELECT 1 FROM users WHERE id = %s AND welcomed_at IS NULL", (user_id,)
            ).fetchone()
        if waits is None:
            return None
        try:
            room = self._rooms.limit(self._ws, "boards")
        except Exception:
            # Home opens without it, and it comes another time.
            log.exception("nobody said how many boards fit in a workspace")
            return None
        return self._welcome(user_id, name, doc, room)

    def _welcome(self, user_id: str, name: str, doc: BoardDoc, room: Limit) -> str | None:
        """In a full workspace there is none, now or later: it must not take the place somebody
        frees for a board of their own."""
        with self._tx() as conn:
            self._lock_room(conn, room)
            claimed = conn.execute(
                "UPDATE users SET welcomed_at = %s WHERE id = %s AND welcomed_at IS NULL",
                (now_iso(), user_id),
            )
            if claimed.rowcount == 0:
                return None
            if self._owned(conn, user_id) or not room.fits(lambda: _boards_in(conn)):
                return None
            return self._insert(conn, name, doc, user_id)

    @staticmethod
    def _owned(conn: psycopg.Connection, user_id: str) -> int:
        return conn.execute(
            "SELECT COUNT(*) AS n FROM board_members WHERE user_id = %s AND role = 'owner'",
            (user_id,),
        ).fetchone()["n"]

    def _insert(self, conn: psycopg.Connection, name: str, doc: BoardDoc, owner_id: str) -> str:
        board_id, now = uuid.uuid4().hex, now_iso()
        conn.execute(
            "INSERT INTO boards (workspace_id, id, name, doc, version, created_at, updated_at)"
            " VALUES (%s, %s, %s, %s::jsonb, 1, %s, %s)",
            (self._ws, board_id, name, _doc(doc), now, now),
        )
        conn.execute(
            "INSERT INTO board_index (board_id, workspace_id) VALUES (%s, %s)",
            (board_id, self._ws),
        )
        conn.execute(
            "INSERT INTO board_members (workspace_id, board_id, user_id, role)"
            " VALUES (%s, %s, %s, 'owner')",
            (self._ws, board_id, owner_id),
        )
        _index_stages(conn, self._ws, board_id, doc)
        index_reminders(conn, self._ws, board_id, doc)
        _index_files(conn, self._ws, board_id, doc)
        # Someone who made a board of their own needs no welcome board later.
        conn.execute(
            "UPDATE users SET welcomed_at = %s WHERE id = %s AND welcomed_at IS NULL",
            (now, owner_id),
        )
        return board_id

    def owned(self, user_id: str) -> int:
        with self._tx() as conn:
            return self._owned(conn, user_id)

    def owner(self, board_id: str) -> str | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT m.user_id FROM board_members m JOIN boards b ON b.id = m.board_id"
                f" WHERE m.board_id = %s AND m.role = 'owner' AND {_ALIVE}",
                (board_id,),
            ).fetchone()
        return row["user_id"] if row else None

    def get(self, board_id: str) -> BoardRecord | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT id, name, doc, version, updated_at FROM boards b"
                f" WHERE id = %s AND {_ALIVE}",
                (board_id,),
            ).fetchone()
        if row is None:
            return None
        return BoardRecord(
            id=row["id"],
            name=row["name"],
            version=row["version"],
            updated_at=row["updated_at"],
            doc=BoardDoc.model_validate_json(row["doc"]),
        )

    def load(self, board_id: str) -> tuple[BoardRecord, bytes | None] | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT id, name, doc, version, updated_at, ydoc FROM boards b"
                f" WHERE id = %s AND {_ALIVE}",
                (board_id,),
            ).fetchone()
        if row is None:
            return None
        record = BoardRecord(
            id=row["id"],
            name=row["name"],
            version=row["version"],
            updated_at=row["updated_at"],
            doc=BoardDoc.model_validate_json(row["doc"]),
        )
        return record, row["ydoc"]

    def save_live(
        self,
        board_id: str,
        doc: BoardDoc,
        ydoc: bytes,
        made: Mapping[str, str] | None = None,
    ) -> int:
        with self._tx() as conn:
            row = conn.execute(
                "UPDATE boards b SET doc = %s::jsonb, ydoc = %s, version = version + 1,"
                f" updated_at = %s WHERE id = %s AND {_ALIVE} RETURNING version",
                (_doc(doc), ydoc, now_iso(), board_id),
            ).fetchone()
            if row is not None:
                _index_stages(conn, self._ws, board_id, doc)
                index_reminders(conn, self._ws, board_id, doc, made)
                _index_files(conn, self._ws, board_id, doc)
        if row is None:
            raise NotFound("board not found")
        return row["version"]

    def preview(self, board_id: str, drawing: int) -> tuple[int, str | None] | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT b.version, p.svg FROM boards b LEFT JOIN board_previews p"
                " ON p.board_id = b.id AND p.version = b.version AND p.drawing = %s"
                f" WHERE b.id = %s AND {_ALIVE}",
                (drawing, board_id),
            ).fetchone()
        return (row["version"], row["svg"]) if row else None

    def keep_preview(self, board_id: str, version: int, drawing: int, svg: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO board_previews (workspace_id, board_id, version, drawing, svg)"
                f" SELECT %s, id, %s, %s, %s FROM boards b WHERE id = %s AND {_ALIVE}"
                " ON CONFLICT (board_id) DO UPDATE"
                " SET version = excluded.version, drawing = excluded.drawing, svg = excluded.svg"
                " WHERE (board_previews.version, board_previews.drawing)"
                " < (excluded.version, excluded.drawing)",
                (self._ws, version, drawing, svg, board_id),
            )

    def keep_live_state(self, board_id: str, ydoc: bytes) -> None:
        with self._tx() as conn:
            conn.execute(
                f"UPDATE boards b SET ydoc = %s WHERE id = %s AND ydoc IS NULL AND {_ALIVE}",
                (ydoc, board_id),
            )
            exists = conn.execute(
                f"SELECT 1 FROM boards b WHERE id = %s AND {_ALIVE}", (board_id,)
            ).fetchone()
        if exists is None:
            raise NotFound("board not found")

    def save(
        self,
        board_id: str,
        version: int,
        doc: BoardDoc,
        ydoc: bytes | None = None,
        made: Mapping[str, str] | None = None,
    ) -> int:
        with self._tx() as conn:
            cursor = conn.execute(
                "UPDATE boards b SET doc = %s::jsonb, ydoc = %s, version = version + 1,"
                f" updated_at = %s WHERE id = %s AND version = %s AND {_ALIVE}",
                (_doc(doc), ydoc, now_iso(), board_id, version),
            )
            if cursor.rowcount == 0:
                exists = conn.execute(
                    f"SELECT 1 FROM boards b WHERE id = %s AND {_ALIVE}", (board_id,)
                ).fetchone()
                if exists is None:
                    raise NotFound("board not found")
                raise VersionConflict("board was changed elsewhere; reload it")
            _index_stages(conn, self._ws, board_id, doc)
            index_reminders(conn, self._ws, board_id, doc, made)
            _index_files(conn, self._ws, board_id, doc)
        return version + 1

    def rename(self, board_id: str, name: str) -> None:
        with self._tx() as conn:
            cursor = conn.execute(
                f"UPDATE boards b SET name = %s, updated_at = %s WHERE id = %s AND {_ALIVE}",
                (name, now_iso(), board_id),
            )
        if cursor.rowcount == 0:
            raise NotFound("board not found")

    def delete(self, board_id: str, by_id: str) -> None:
        # Every other row stays, so a restore brings back members, roles and the link.
        with self._tx() as conn:
            cursor = conn.execute(
                f"UPDATE boards b SET deleted_at = %s, deleted_by = %s WHERE id = %s AND {_ALIVE}",
                (now_iso(), by_id, board_id),
            )
        if cursor.rowcount == 0:
            raise NotFound("board not found")

    def trash(self, owner_id: str | None, board_id: str | None = None) -> list[TrashRow]:
        params = {"owner": owner_id, "board": board_id}
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT b.id, b.name, b.deleted_at, o.user_id AS owner_id, u.name AS owner_name,"
                " b.deleted_by AS deleted_by_id, d.name AS deleted_by_name FROM boards b"
                " LEFT JOIN board_members o ON o.board_id = b.id AND o.role = 'owner'"
                " LEFT JOIN users u ON u.id = o.user_id"
                " LEFT JOIN users d ON d.id = b.deleted_by WHERE b.deleted_at IS NOT NULL"
                " AND (%(owner)s::text IS NULL OR o.user_id = %(owner)s)"
                " AND (%(board)s::text IS NULL OR b.id = %(board)s)"
                " ORDER BY b.deleted_at DESC, b.id",
                params,
            ).fetchall()
        return [TrashRow(**row) for row in rows]

    def restore(self, board_id: str) -> bool:
        room = self._rooms.limit(self._ws, "boards")
        with self._tx() as conn:
            self._lock_room(conn, room)
            waits = conn.execute(
                "SELECT 1 FROM boards WHERE id = %s AND deleted_at IS NOT NULL", (board_id,)
            ).fetchone()
            if waits is None:
                return False
            room.check(lambda: _boards_in(conn))
            cursor = conn.execute(
                "UPDATE boards SET deleted_at = NULL, deleted_by = NULL"
                " WHERE id = %s AND deleted_at IS NOT NULL",
                (board_id,),
            )
        return cursor.rowcount > 0

    def purge(self, board_id: str) -> bool:
        # Members, stages, stars and the index row go by cascade.
        with self._tx() as conn:
            cursor = conn.execute(
                "DELETE FROM boards WHERE id = %s AND deleted_at IS NOT NULL", (board_id,)
            )
        return cursor.rowcount > 0

    def purge_trashed(self, before: str, batch: int = 500) -> int:
        gone = 0
        while True:
            # A transaction per batch keeps each one short.
            with self._db.jobs() as conn:
                n = conn.execute(
                    "DELETE FROM boards WHERE id IN (SELECT id FROM boards"
                    " WHERE deleted_at <= %s ORDER BY deleted_at LIMIT %s)",
                    (before, batch),
                ).rowcount
            gone += n
            if n < batch:
                return gone

    def public_token(self, board_id: str) -> str | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT i.public_token FROM boards b JOIN board_index i ON i.board_id = b.id"
                f" WHERE b.id = %s AND {_ALIVE}",
                (board_id,),
            ).fetchone()
        return row["public_token"] if row else None

    def ensure_public_token(self, board_id: str, token: str) -> str | None:
        with self._tx() as conn:
            # Through boards, so only a board this workspace sees gets a link.
            conn.execute(
                "UPDATE board_index i SET public_token = %s FROM boards b"
                " WHERE b.id = i.board_id AND i.board_id = %s AND i.public_token IS NULL"
                f" AND {_ALIVE}",
                (token, board_id),
            )
        return self.public_token(board_id)

    def clear_public_token(self, board_id: str) -> str | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT i.public_token FROM boards b JOIN board_index i ON i.board_id = b.id"
                f" WHERE b.id = %s AND {_ALIVE} FOR UPDATE OF i",
                (board_id,),
            ).fetchone()
            # board_index is global: only a board this workspace sees loses its link.
            if row is None:
                return None
            conn.execute(
                "UPDATE board_index SET public_token = NULL WHERE board_id = %s", (board_id,)
            )
        return row["public_token"]

    def by_public_token(self, token: str) -> tuple[str, int, str] | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT b.id, b.version, b.updated_at FROM board_index i"
                f" JOIN boards b ON b.id = i.board_id WHERE i.public_token = %s AND {_ALIVE}",
                (token,),
            ).fetchone()
        return (row["id"], row["version"], row["updated_at"]) if row else None


# Whether the person `x.user_id` may open the board `b`, as effective_role decides.
_CAN_OPEN = (
    "EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = x.user_id)"
    " OR EXISTS (SELECT 1 FROM memberships w WHERE w.workspace_id = b.workspace_id"
    " AND w.user_id = x.user_id AND (w.role = 'admin' OR (b.everyone_role IS NOT NULL"
    " AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id"
    " AND u.demo_expires_at IS NOT NULL))))"
)


class PgFolderRepo(_Repo):
    def star(self, user_id: str, board_id: str, starred: bool) -> None:
        with self._tx() as conn:
            if starred:
                conn.execute(
                    "INSERT INTO board_stars (workspace_id, board_id, user_id)"
                    f" SELECT %s, id, %s FROM boards b WHERE id = %s AND {_ALIVE}"
                    " ON CONFLICT DO NOTHING",
                    (self._ws, user_id, board_id),
                )
            else:
                conn.execute(
                    "DELETE FROM board_stars WHERE board_id = %s AND user_id = %s",
                    (board_id, user_id),
                )

    def folders(self, user_id: str) -> list[Folder]:
        with self._tx() as conn:
            return self._folders(conn, user_id)

    @staticmethod
    def _folders(conn: psycopg.Connection, user_id: str) -> list[Folder]:
        rows = conn.execute(
            "SELECT id, name, position FROM folders WHERE user_id = %s ORDER BY position, id",
            (user_id,),
        ).fetchall()
        return [Folder(**row) for row in rows]

    def add(self, user_id: str, name: str, limit: int) -> Folder | None:
        with self._tx() as conn:
            _lock_key(conn, "folders", user_id)
            kept = self._folders(conn, user_id)
            if len(kept) >= limit:
                return None
            folder = Folder(
                id=uuid.uuid4().hex,
                name=name,
                position=max((f.position for f in kept), default=0) + 1,
            )
            conn.execute(
                "INSERT INTO folders (workspace_id, id, user_id, name, position)"
                " VALUES (%s, %s, %s, %s, %s)",
                (self._ws, folder.id, user_id, folder.name, folder.position),
            )
        return folder

    def change(
        self, user_id: str, folder_id: str, name: str | None, position: int | None
    ) -> Folder | None:
        with self._tx() as conn:
            _lock_key(conn, "folders", user_id)
            kept = self._folders(conn, user_id)
            folder = next((f for f in kept if f.id == folder_id), None)
            if folder is None:
                return None
            if name is not None:
                conn.execute("UPDATE folders SET name = %s WHERE id = %s", (name, folder_id))
                folder.name = name
            if position is not None:
                kept.remove(folder)
                kept.insert(min(max(position, 1), len(kept) + 1) - 1, folder)
                moved = [(i, f.id) for i, f in enumerate(kept, 1) if f.position != i]
                conn.cursor().executemany("UPDATE folders SET position = %s WHERE id = %s", moved)
                folder.position = kept.index(folder) + 1
        return folder

    def remove(self, user_id: str, folder_id: str) -> bool:
        # Its places go by cascade; the boards stay.
        with self._tx() as conn:
            cursor = conn.execute(
                "DELETE FROM folders WHERE id = %s AND user_id = %s", (folder_id, user_id)
            )
        return cursor.rowcount > 0

    def place(self, user_id: str, board_id: str, folder_id: str | None) -> bool:
        with self._tx() as conn:
            if folder_id is None:
                conn.execute(
                    "DELETE FROM folder_boards WHERE board_id = %s AND user_id = %s",
                    (board_id, user_id),
                )
                return True
            # Through folders, so only a folder of this person in this workspace takes it.
            cursor = conn.execute(
                "INSERT INTO folder_boards (workspace_id, board_id, user_id, folder_id)"
                " SELECT %s, %s, user_id, id FROM folders WHERE id = %s AND user_id = %s"
                f" AND EXISTS (SELECT 1 FROM boards b WHERE b.id = %s AND {_ALIVE})"
                " ON CONFLICT (board_id, user_id) DO UPDATE SET folder_id = excluded.folder_id",
                (self._ws, board_id, folder_id, user_id, board_id),
            )
        return cursor.rowcount > 0

    def forget_unreachable(self) -> int:
        with self._db.jobs() as conn:
            gone = conn.execute(
                "DELETE FROM folders x WHERE NOT EXISTS (SELECT 1 FROM memberships w"
                " WHERE w.workspace_id = x.workspace_id AND w.user_id = x.user_id)"
            ).rowcount
            for table in ("board_stars", "folder_boards"):
                gone += conn.execute(
                    f"DELETE FROM {table} x USING boards b"
                    f" WHERE b.id = x.board_id AND NOT ({_CAN_OPEN})"
                ).rowcount
        return gone


class PgSnapshotRepo(_Repo):
    """Task snapshots of one person."""

    def __init__(self, db: Database, workspace: str | None = None, owner: str = "") -> None:
        super().__init__(db, workspace)
        self._owner = owner

    def scoped(self, owner: str) -> "PgSnapshotRepo":
        return PgSnapshotRepo(self._db, self._fixed, owner)

    def get_many(self, refs: list[str]) -> dict[str, Task]:
        if not refs:
            return {}
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT data FROM task_snapshots"
                " WHERE user_id = %s AND source || ':' || key = ANY(%s)",
                (self._owner, refs),
            ).fetchall()
        tasks = [Task.model_validate_json(row["data"]) for row in rows]
        return {task.ref: task for task in tasks}

    def put_many(self, tasks: list[Task]) -> None:
        if not tasks:
            return
        with self._tx() as conn:
            conn.cursor().executemany(
                "INSERT INTO task_snapshots"
                " (workspace_id, user_id, source, key, state, data, fetched_at)"
                " VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)"
                " ON CONFLICT (workspace_id, user_id, source, key) DO UPDATE SET"
                " state = excluded.state, data = excluded.data, fetched_at = excluded.fetched_at",
                [
                    (
                        self._ws,
                        self._owner,
                        t.source,
                        t.key,
                        t.state,
                        t.model_dump_json(),
                        t.fetched_at,
                    )
                    for t in tasks
                ],
            )

    def forget(self, source: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM task_snapshots WHERE user_id = %s AND source = %s",
                (self._owner, source),
            )


class PgCredentialRepo(_Repo):
    def get(self, user_id: str, provider: str) -> tuple[str, str] | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT token_enc, base_url FROM user_credentials"
                " WHERE user_id = %s AND provider = %s",
                (user_id, provider),
            ).fetchone()
        return (row["token_enc"], row["base_url"]) if row else None

    def set(self, user_id: str, provider: str, token_enc: str, base_url: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO user_credentials"
                " (workspace_id, user_id, provider, token_enc, base_url)"
                " VALUES (%s, %s, %s, %s, %s) ON CONFLICT (workspace_id, user_id, provider)"
                " DO UPDATE SET token_enc = excluded.token_enc, base_url = excluded.base_url",
                (self._ws, user_id, provider, token_enc, base_url),
            )

    def delete(self, user_id: str, provider: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM user_credentials WHERE user_id = %s AND provider = %s",
                (user_id, provider),
            )

    def adopt_instance_token(self, user_id: str) -> None:
        """Moves the token from before accounts to this person, once."""
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO user_credentials"
                " (workspace_id, user_id, provider, token_enc, base_url)"
                " SELECT %s, %s, 'jira', t.value, u.value FROM settings t"
                " JOIN settings u ON u.key = 'jira_base_url' WHERE t.key = 'jira_token_enc'"
                " ON CONFLICT DO NOTHING",
                (self._ws, user_id),
            )
            conn.execute("DELETE FROM settings WHERE key = 'jira_token_enc'")


class PgPrefixChoiceRepo(_Repo):
    def all(self, user_id: str) -> dict[str, str]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT prefix, source FROM key_prefix_choices WHERE user_id = %s ORDER BY prefix",
                (user_id,),
            ).fetchall()
        return {row["prefix"]: row["source"] for row in rows}

    def get(self, user_id: str, prefix: str) -> str | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT source FROM key_prefix_choices WHERE user_id = %s AND prefix = %s",
                (user_id, prefix),
            ).fetchone()
        return row["source"] if row else None

    def set(self, user_id: str, prefix: str, source: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO key_prefix_choices (workspace_id, user_id, prefix, source)"
                " VALUES (%s, %s, %s, %s) ON CONFLICT (workspace_id, user_id, prefix)"
                " DO UPDATE SET source = excluded.source",
                (self._ws, user_id, prefix, source),
            )

    def delete(self, user_id: str, prefix: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM key_prefix_choices WHERE user_id = %s AND prefix = %s",
                (user_id, prefix),
            )


class PgDayRepo(_Repo):
    def get(self, user_id: str) -> Widgets:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT widgets FROM person_day WHERE user_id = %s", (user_id,)
            ).fetchone()
        return json.loads(row["widgets"]) if row else {}

    def change(self, user_id: str, change: Callable[[Widgets], Widgets]) -> Widgets:
        with self._tx() as conn:
            # The row is there before it is locked, so two first changes wait for each other too.
            conn.execute(
                "INSERT INTO person_day (workspace_id, user_id, widgets) VALUES (%s, %s, '{}')"
                " ON CONFLICT (workspace_id, user_id) DO NOTHING",
                (self._ws, user_id),
            )
            row = conn.execute(
                "SELECT widgets FROM person_day WHERE user_id = %s FOR UPDATE", (user_id,)
            ).fetchone()
            after = change(json.loads(row["widgets"]))
            conn.execute(
                "UPDATE person_day SET widgets = %s::jsonb WHERE user_id = %s",
                (json.dumps(after), user_id),
            )
        return after


_OWN_TASK = (
    "SELECT t.id, t.number, t.title, t.description_version, t.status, t.priority,"
    " t.start_on AS start, t.due_on AS due, t.assignee_id, a.name AS assignee_name,"
    " EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = t.assignee_id"
    " AND m.workspace_id = t.workspace_id) AS assignee_here, t.parent_id,"
    " p.number AS parent_number, p.title AS parent_title, w.name AS author_name,"
    " t.created_at, t.updated_at, t.done_at FROM own_tasks t"
    " LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users w ON w.id = t.author_id"
    " LEFT JOIN own_tasks p ON p.workspace_id = t.workspace_id AND p.id = t.parent_id"
)
_OWN_WORDS = _OWN_TASK.replace("t.title,", "t.title, t.description,", 1)
# The column of each field a person writes.
_OWN_COLUMNS = {
    "title": "title",
    "description": "description",
    "status": "status",
    "priority": "priority",
    "start": "start_on",
    "due": "due_on",
    "assignee_id": "assignee_id",
    "parent": "parent_id",
}


def _own_task(row: dict) -> OwnTask:
    parent, number, title = (row.pop(f"parent_{name}") for name in ("id", "number", "title"))
    if parent:
        row["parent"] = ParentTask(key=parent, number=f"{PREFIX}-{number}", title=title)
    return OwnTask(**row)


class PgOwnTaskRepo(_Repo):
    def get_many(self, ids: list[str], words: bool = False) -> dict[str, OwnTask]:
        if not ids:
            return {}
        select = _OWN_WORDS if words else _OWN_TASK
        with self._tx() as conn:
            rows = conn.execute(f"{select} WHERE t.id = ANY(%s)", (ids,)).fetchall()
        return {row["id"]: _own_task(row) for row in rows}

    def id_of(self, number: int) -> str | None:
        with self._tx() as conn:
            row = conn.execute("SELECT id FROM own_tasks WHERE number = %s", (number,)).fetchone()
        return row["id"] if row else None

    def any(self) -> bool:
        with self._tx() as conn:
            row = conn.execute("SELECT 1 FROM own_task_counters WHERE last_number > 0").fetchone()
        return row is not None

    def find(self, words: list[str], number: int | None, done: bool, limit: int) -> Found:
        # Folded by the database on both sides, so letters of any alphabet match.
        where = (
            "(t.number = %s OR NOT EXISTS (SELECT 1 FROM unnest(%s::text[]) AS word"
            " WHERE strpos(lower(t.title), lower(word)) = 0))"
        )
        args: list = [number, words]
        if not done:
            # A number names one task, done or not.
            where += " AND (t.status <> 'done' OR t.number = %s)"
            args.append(number)
        with self._tx() as conn:
            rows = conn.execute(
                f"{_OWN_TASK} WHERE {where} ORDER BY (t.number = %s) DESC NULLS LAST,"
                " t.change DESC LIMIT %s",
                (*args, number, limit),
            ).fetchall()
            total = conn.execute(
                f"SELECT COUNT(*) AS n FROM own_tasks t WHERE {where}", args
            ).fetchone()["n"]
        return Found([_own_task(row) for row in rows], total)

    def open_of(self, user_id: str, limit: int) -> Mine:
        mine = "t.assignee_id = %s AND t.status <> 'done'"
        with self._tx() as conn:
            rows = conn.execute(
                f"{_OWN_TASK} WHERE {mine} ORDER BY t.due_on NULLS LAST, t.number LIMIT %s",
                (user_id, limit),
            ).fetchall()
            counts = conn.execute(
                f"SELECT COUNT(*) AS n, COUNT(t.due_on) AS dated FROM own_tasks t WHERE {mine}",
                (user_id,),
            ).fetchone()
        return Mine([_own_task(row) for row in rows], counts["n"], counts["dated"])

    def under(self, ids: list[str]) -> list[OwnTask]:
        with self._tx() as conn:
            rows = conn.execute(
                f"{_OWN_TASK} WHERE t.parent_id = ANY(%s) ORDER BY t.number LIMIT %s",
                (ids, MAX_CALL),
            ).fetchall()
        return [_own_task(row) for row in rows]

    @staticmethod
    def _one(conn: psycopg.Connection, task_id: str) -> OwnTask:
        row = conn.execute(f"{_OWN_WORDS} WHERE t.id = %s", (task_id,)).fetchone()
        if row is None:
            raise TaskNotFound("This task is not in tiko any more.")
        return _own_task(row)

    def _next(self, conn: psycopg.Connection, numbers: int = 0) -> dict:
        """Locks the workspace's tasks for the transaction and counts one more change."""
        return conn.execute(
            "INSERT INTO own_task_counters AS c (workspace_id, last_number, last_change)"
            " VALUES (%(ws)s, %(n)s, 1) ON CONFLICT (workspace_id) DO UPDATE SET"
            " last_number = c.last_number + %(n)s, last_change = c.last_change + 1"
            " RETURNING last_number, last_change",
            {"ws": self._ws, "n": numbers},
        ).fetchone()

    @staticmethod
    def _line(conn: psycopg.Connection, task_id: str) -> list[str]:
        rows = conn.execute(
            "WITH RECURSIVE line AS (SELECT id, parent_id, 1 AS depth FROM own_tasks WHERE id = %s"
            " UNION ALL SELECT t.id, t.parent_id, line.depth + 1 FROM own_tasks t"
            " JOIN line ON t.id = line.parent_id) SELECT id FROM line ORDER BY depth",
            (task_id,),
        ).fetchall()
        return [row["id"] for row in rows]

    def add(
        self, task_id: str, author_id: str, limit: int, check: Callable[[Line], TaskChange]
    ) -> OwnTask:
        with self._tx() as conn:
            counted = self._next(conn, numbers=1)
            kept = conn.execute("SELECT COUNT(*) AS n FROM own_tasks").fetchone()["n"]
            if kept >= limit:
                raise TaskLimit(f"This workspace already keeps {limit} tasks of its own.")
            change = check(lambda parent: self._line(conn, parent))
            conn.execute(
                "INSERT INTO own_tasks (workspace_id, id, number, title, description, status,"
                " priority, start_on, due_on, assignee_id, parent_id, author_id, change, done_at)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,"
                " CASE WHEN %s = 'done' THEN now() END)",
                (
                    self._ws,
                    task_id,
                    counted["last_number"],
                    change.title,
                    change.description,
                    change.status,
                    change.priority,
                    change.start,
                    change.due,
                    change.assignee_id,
                    change.parent,
                    author_id,
                    counted["last_change"],
                    change.status,
                ),
            )
            return self._one(conn, task_id)

    def change(self, task_id: str, check: Callable[[OwnTask, Line], TaskChange]) -> OwnTask:
        with self._tx() as conn:
            counted = self._next(conn)
            before = self._one(conn, task_id)
            change = check(before, lambda parent: self._line(conn, parent))
            sent = sorted(change.model_fields_set)
            if not sent:
                return before
            values = {name: getattr(change, name) for name in sent}
            sets = [f"{_OWN_COLUMNS[name]} = %({name})s" for name in sent]
            if "description" in values:
                sets.append(
                    "description_version = description_version"
                    " + (description IS DISTINCT FROM %(description)s)::int"
                )
            if "status" in values:
                sets.append(
                    "done_at = CASE WHEN %(status)s = 'done' THEN coalesce(done_at, now()) END"
                )
            conn.execute(
                f"UPDATE own_tasks SET {', '.join(sets)}, change = %(counted)s,"
                " updated_at = now() WHERE id = %(task)s",
                {**values, "counted": counted["last_change"], "task": task_id},
            )
            return self._one(conn, task_id)


class PgSettingsRepo(_Repo):
    def get_all(self) -> dict[str, str]:
        with self._tx() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        return {row["key"]: row["value"] for row in rows}

    def set_many(self, values: dict[str, str | None]) -> None:
        with self._tx() as conn:
            for key, value in values.items():
                if value is None:
                    conn.execute("DELETE FROM settings WHERE key = %s", (key,))
                else:
                    conn.execute(
                        "INSERT INTO settings (workspace_id, key, value) VALUES (%s, %s, %s)"
                        " ON CONFLICT (workspace_id, key) DO UPDATE SET value = excluded.value",
                        (self._ws, key, value),
                    )


class PgServerSettingsRepo:
    """Settings of the server itself, outside every workspace."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def get_all(self) -> dict[str, str]:
        with self._db.transaction(None) as conn:
            rows = conn.execute("SELECT key, value FROM server_settings").fetchall()
        return {row["key"]: row["value"] for row in rows}

    def set_many(self, values: dict[str, str | None]) -> None:
        with self._db.transaction(None) as conn:
            for key, value in values.items():
                if value is None:
                    conn.execute("DELETE FROM server_settings WHERE key = %s", (key,))
                else:
                    conn.execute(
                        "INSERT INTO server_settings (key, value) VALUES (%s, %s)"
                        " ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                        (key, value),
                    )


# Kept by the server, not a workspace: the usage stats id, the privacy switches, the last ping.
SERVER_KEYS = ("instance_id", "usage_stats", "error_reports", "last_ping_at")


def move_server_settings(conn: psycopg.Connection, workspace: str) -> None:
    """Moves the server's keys out of a workspace's settings, replacing what the server had."""
    conn.execute(
        "INSERT INTO server_settings (key, value) SELECT key, value FROM settings"
        " WHERE workspace_id = %s AND key = ANY(%s)"
        " ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (workspace, list(SERVER_KEYS)),
    )
    conn.execute(
        "DELETE FROM settings WHERE workspace_id = %s AND key = ANY(%s)",
        (workspace, list(SERVER_KEYS)),
    )


class PgPlanningTypeRepo(_Repo):
    def all(self) -> list[StageType]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT id, name, hue, archived FROM planning_types ORDER BY position"
            ).fetchall()
        return [StageType(**r) for r in rows]

    def add(self, stage_type: StageType) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO planning_types (workspace_id, id, name, hue, archived, position)"
                " VALUES (%s, %s, %s, %s, %s,"
                " (SELECT COALESCE(MAX(position), 0) + 1 FROM planning_types))",
                (self._ws, stage_type.id, stage_type.name, stage_type.hue, stage_type.archived),
            )

    def update(self, stage_type: StageType) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE planning_types SET name = %s, hue = %s, archived = %s WHERE id = %s",
                (stage_type.name, stage_type.hue, stage_type.archived, stage_type.id),
            )


class PgPlanningFieldRepo(_Repo):
    def all(self) -> list[PlanningField]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT id, name, archived, type, options, kind, source, site, tracker_field"
                " FROM planning_fields ORDER BY position"
            ).fetchall()
        return [PlanningField(**{**r, "options": json.loads(r["options"])}) for r in rows]

    def add(self, field: PlanningField, limit: int) -> bool:
        with self._tx() as conn:
            _lock_workspace(conn, self._ws)
            cursor = conn.execute(
                "INSERT INTO planning_fields (workspace_id, id, name, archived, type, options,"
                " kind, source, site, tracker_field, position)"
                " SELECT %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s,"
                " (SELECT COALESCE(MAX(position), 0) + 1 FROM planning_fields)"
                " WHERE (SELECT COUNT(*) FROM planning_fields WHERE NOT archived) < %s",
                (
                    self._ws,
                    field.id,
                    field.name,
                    field.archived,
                    field.type,
                    json.dumps(field.options, ensure_ascii=False),
                    field.kind,
                    field.source,
                    field.site,
                    field.tracker_field,
                    limit,
                ),
            )
            return cursor.rowcount == 1

    def restore(self, field: PlanningField, limit: int) -> bool:
        with self._tx() as conn:
            _lock_workspace(conn, self._ws)
            cursor = conn.execute(
                "UPDATE planning_fields SET name = %s, archived = false"
                " WHERE id = %s AND (SELECT COUNT(*) FROM planning_fields WHERE NOT archived) < %s",
                (field.name, field.id, limit),
            )
            return cursor.rowcount == 1

    def update(self, field: PlanningField, options: bool = False) -> None:
        with self._tx() as conn:
            if options:
                conn.execute(
                    "UPDATE planning_fields SET name = %s, archived = %s, options = %s::jsonb"
                    " WHERE id = %s",
                    (
                        field.name,
                        field.archived,
                        json.dumps(field.options, ensure_ascii=False),
                        field.id,
                    ),
                )
            else:
                conn.execute(
                    "UPDATE planning_fields SET name = %s, archived = %s WHERE id = %s",
                    (field.name, field.archived, field.id),
                )


class PgPlanningStageRepo(_Repo):
    def for_person(self, person_id: str) -> list[IndexedStage]:
        with self._tx() as conn:
            rows = conn.execute(
                'SELECT s.board_id, b.name AS board_name, s.row_title, s.type, s.start, s."end"'
                " FROM planning_stages s JOIN boards b ON b.id = s.board_id"
                f" WHERE s.person_id = %s AND {_ALIVE} ORDER BY s.start",
                (person_id,),
            ).fetchall()
        return [
            IndexedStage(
                board=r["board_id"],
                board_name=r["board_name"],
                row=r["row_title"],
                type=r["type"],
                start=r["start"],
                end=r["end"],
            )
            for r in rows
        ]


# The reminders `r` of a person on boards `b` they may edit, as effective_role decides.
_MINE = (
    "FROM board_reminders r JOIN boards b ON b.id = r.board_id"
    " LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = %(user)s"
    " WHERE r.removed_at IS NULL AND NOT r.done"
    " AND (r.set_by = %(user)s OR (r.set_by IS NULL AND m.role = 'owner'))"
    f" AND {_ALIVE} AND (%(admin)s OR m.role IN ('owner', 'editor')"
    " OR (b.everyone_role = 'editor' AND NOT %(demo)s))"
)


def _exact(column: str) -> str:
    """A moment to the fraction, as the board holds it; the loader keeps whole seconds."""
    return f"""to_char({column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"""


class PgReminderRepo(_Repo):
    @staticmethod
    def _who(person: Person) -> dict[str, object]:
        return {
            "user": person.id,
            "admin": person.role == "admin",
            "demo": bool(person.demo_expires_at),
        }

    def waiting(self, person: Person) -> list[WaitingReminder]:
        with self._tx() as conn:
            rows = conn.execute(
                f"SELECT r.board_id, r.reminder_id, r.watch {_MINE}"
                " AND r.watch IS NOT NULL AND r.due_at IS NULL AND r.snoozed_until IS NULL"
                " ORDER BY r.board_id, r.reminder_id",
                self._who(person),
            ).fetchall()
        return [
            WaitingReminder(
                r["board_id"], r["reminder_id"], TimerWatch.model_validate_json(r["watch"])
            )
            for r in rows
        ]

    def for_person(self, person: Person, now: datetime, until: datetime, limit: int) -> MyReminders:
        params = {**self._who(person), "now": now, "until": until, "limit": limit}
        mine = (
            "SELECT r.board_id, r.reminder_id, r.note, r.repeat, r.watch, r.holder,"
            f" {_exact('r.due_at')} AS due_at, {_exact('r.snoozed_until')} AS snoozed_until,"
            " b.name AS board_name, coalesce(r.snoozed_until, r.due_at) AS at"
            f" {_MINE}"
        )
        with self._tx() as conn:
            rows = conn.execute(
                f"WITH mine AS ({mine}), named AS (SELECT *, CASE WHEN at IS NULL THEN 'watching'"
                " WHEN at <= %(now)s THEN 'fired' WHEN at < %(until)s THEN 'today' END AS part"
                " FROM mine), ranked AS (SELECT *, count(*) OVER (PARTITION BY part) AS total,"
                " row_number() OVER (PARTITION BY part ORDER BY"
                " CASE WHEN part = 'fired' THEN at END DESC,"
                " CASE WHEN part = 'today' THEN at END, board_id, reminder_id) AS place"
                " FROM named WHERE part IS NOT NULL)"
                f" SELECT *, {_exact('at')} AS moment FROM ranked"
                " WHERE place <= %(limit)s ORDER BY part, place",
                params,
            ).fetchall()
        lists: dict[str, list[MyReminder]] = {"fired": [], "today": []}
        totals = {"fired": 0, "today": 0, "watching": 0}
        for r in rows:
            totals[r["part"]] = r["total"]
            if r["part"] in lists:
                lists[r["part"]].append(
                    MyReminder.model_validate(
                        {
                            **{k: r[k] for k in ("note", "due_at", "snoozed_until", "repeat")},
                            "at": r["moment"],
                            "id": r["reminder_id"],
                            "board": {"id": r["board_id"], "name": r["board_name"]},
                            "watch": json.loads(r["watch"]) if r["watch"] else None,
                            "holder": json.loads(r["holder"]) if r["holder"] else None,
                        }
                    )
                )
        return MyReminders(
            person=person.id,
            fired=lists["fired"],
            fired_total=totals["fired"],
            today=lists["today"],
            today_total=totals["today"],
            watching=totals["watching"],
        )


class PgPlanningViewRepo(_Repo):
    def all(self) -> list[SavedView]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT id, name, filters FROM planning_views ORDER BY position"
            ).fetchall()
        return [
            SavedView(id=r["id"], name=r["name"], filters=json.loads(r["filters"])) for r in rows
        ]

    def add(self, view: SavedView, limit: int) -> bool:
        # Names compare in Python, where casefold covers every script.
        with self._tx() as conn:
            _lock_workspace(conn, self._ws)
            names = [r["name"] for r in conn.execute("SELECT name FROM planning_views")]
            if len(names) >= limit or view.name.casefold() in {n.casefold() for n in names}:
                return False
            conn.execute(
                "INSERT INTO planning_views (workspace_id, id, name, filters, position)"
                " SELECT %s, %s, %s, %s::jsonb, COALESCE(MAX(position), 0) + 1 FROM planning_views",
                (self._ws, view.id, view.name, json.dumps(view.filters)),
            )
            return True

    def remove(self, view_id: str) -> bool:
        with self._tx() as conn:
            cursor = conn.execute("DELETE FROM planning_views WHERE id = %s", (view_id,))
            return cursor.rowcount == 1


class PgPlanningPeopleRepo(_Repo):
    def all(self) -> list[PlanningPerson]:
        with self._tx() as conn:
            return self._all(conn)

    def _all(self, conn: psycopg.Connection) -> list[PlanningPerson]:
        rows = conn.execute(
            "SELECT p.id, p.name, p.teams, p.source, p.archived, p.key, p.hook_id,"
            " h.name AS hook_name FROM planning_people p"
            " LEFT JOIN webhooks h ON h.id = p.hook_id ORDER BY p.position"
        ).fetchall()
        offs = conn.execute(
            "SELECT id, person_id, start_day, end_day FROM planning_off"
            " ORDER BY start_day, end_day, id"
        ).fetchall()
        off: dict[str, list[TimeOff]] = {}
        for o in offs:
            off.setdefault(o["person_id"], []).append(
                TimeOff(id=o["id"], start=o["start_day"], end=o["end_day"])
            )
        return [
            PlanningPerson(
                id=r["id"],
                name=r["name"],
                teams=json.loads(r["teams"]),
                source=r["source"],
                archived=r["archived"],
                off=off.get(r["id"], []),
                key=r["key"],
                hook_id=r["hook_id"],
                from_hook=r["hook_name"],
            )
            for r in rows
        ]

    def add(self, person: PlanningPerson) -> None:
        with self._tx() as conn:
            self._add(conn, person)

    def _add(self, conn: psycopg.Connection, person: PlanningPerson) -> None:
        conn.execute(
            "INSERT INTO planning_people"
            " (workspace_id, id, name, teams, source, archived, key, hook_id, position)"
            " VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s,"
            " (SELECT COALESCE(MAX(position), 0) + 1 FROM planning_people))",
            (
                self._ws,
                person.id,
                person.name,
                json.dumps(person.teams, ensure_ascii=False),
                person.source,
                person.archived,
                person.key,
                person.hook_id,
            ),
        )

    def sync(
        self, plan: Callable[[list[PlanningPerson]], PeoplePlan], write: bool = True
    ) -> PeoplePlan:
        """Plans against the list as it is and writes the plan in one transaction, one
        delivery at a time per workspace."""
        with self._tx() as conn:
            _lock_workspace(conn, self._ws)
            planned = plan(self._all(conn))
            if not write:
                return planned
            for person in planned.added:
                self._add(conn, person)
            for person in planned.changed:
                conn.execute(
                    "UPDATE planning_people SET name = %s, teams = %s::jsonb, archived = %s,"
                    " key = %s, hook_id = %s WHERE id = %s",
                    (
                        person.name,
                        json.dumps(person.teams, ensure_ascii=False),
                        person.archived,
                        person.key,
                        person.hook_id,
                        person.id,
                    ),
                )
        return planned

    def set_archived(self, person_id: str, archived: bool) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE planning_people SET archived = %s WHERE id = %s", (archived, person_id)
            )

    def update(self, person: PlanningPerson) -> bool:
        with self._tx() as conn:
            # The guard holds even when a delivery claims the person between read and write.
            done = conn.execute(
                "UPDATE planning_people SET name = %s, teams = %s::jsonb, archived = %s"
                " WHERE id = %s AND hook_id IS NULL",
                (
                    person.name,
                    json.dumps(person.teams, ensure_ascii=False),
                    person.archived,
                    person.id,
                ),
            )
            return done.rowcount > 0

    def add_off(self, person_id: str, off: TimeOff, limit: int) -> bool:
        with self._tx() as conn:
            _lock_key(conn, "off", person_id)
            cursor = conn.execute(
                "INSERT INTO planning_off (workspace_id, id, person_id, start_day, end_day)"
                " SELECT %s, %s, %s, %s, %s"
                " WHERE (SELECT COUNT(*) FROM planning_off WHERE person_id = %s) < %s",
                (self._ws, off.id, person_id, off.start, off.end, person_id, limit),
            )
            return cursor.rowcount == 1

    def remove_off(self, person_id: str, off_id: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM planning_off WHERE id = %s AND person_id = %s", (off_id, person_id)
            )


class PgUsageCounts:
    """Counts of the whole server, for usage stats and metrics."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def people(self) -> int:
        with self._db.jobs() as conn:
            return conn.execute(
                "SELECT COUNT(*) AS n FROM users"
                " WHERE demo_expires_at IS NULL AND disabled_at IS NULL"
            ).fetchone()["n"]

    def boards(self) -> int:
        with self._db.jobs() as conn:
            return conn.execute("SELECT COUNT(*) AS n FROM boards").fetchone()["n"]

    def boards_active(self, since: str) -> int:
        with self._db.jobs() as conn:
            return conn.execute(
                "SELECT COUNT(*) AS n FROM boards WHERE updated_at >= %s"
                " AND (version > 1 OR updated_at > created_at)",
                (since,),
            ).fetchone()["n"]

    def sources(self) -> set[tuple[str, str | None]]:
        with self._db.jobs() as conn:
            rows = conn.execute(
                "SELECT DISTINCT t.source, s.value AS jira_kind FROM task_snapshots t"
                " JOIN workspaces w ON w.id = t.workspace_id AND w.kind <> 'demo'"
                " LEFT JOIN settings s ON s.workspace_id = w.id AND s.key = 'jira_kind'"
            ).fetchall()
        return {(row["source"], row["jira_kind"]) for row in rows}


# Read before a workspace is known: the role in it is looked up once it is.
_SIGNED_IN = (
    "u.id, u.username, u.name, u.disabled_at, u.server_admin, u.demo_expires_at,"
    " u.must_change_password"
)
# The role is the person's in the request's workspace.
_PERSON = f"{_SIGNED_IN}, m.role"
# Only the members of the workspace in %s: an account elsewhere is not found here, so no admin
# reaches it.
_MEMBER_FROM = "users u JOIN memberships m ON m.user_id = u.id AND m.workspace_id = %s"
# A demo visitor who changed nothing: at most the welcome board, as it was made, no task
# status of their own and no change to their Planning lists. A rename leaves the version alone,
# so the time of the last change counts.
_UNTOUCHED = (
    "NOT EXISTS (SELECT 1 FROM board_members m JOIN boards b ON b.id = m.board_id"
    " WHERE m.user_id = users.id AND m.role = 'owner'"
    " AND (b.version > 1 OR b.updated_at > b.created_at))"
    " AND (SELECT COUNT(*) FROM board_members m"
    " WHERE m.user_id = users.id AND m.role = 'owner') <= 1"
    " AND NOT EXISTS (SELECT 1 FROM demo_statuses s WHERE s.user_id = users.id)"
    " AND NOT EXISTS (SELECT 1 FROM workspaces w JOIN settings s ON s.workspace_id = w.id"
    " WHERE w.owner_id = users.id AND s.key = 'planning_touched')"
)


def _person(row: dict) -> Person:
    return Person(
        id=row["id"],
        username=row["username"],
        name=row["name"],
        role=row.get("role") or "member",
        disabled=row["disabled_at"] is not None,
        server_admin=row["server_admin"],
        demo_expires_at=row["demo_expires_at"],
        must_change_password=row["must_change_password"],
    )


def _passes_on(conn: psycopg.Connection, user_ids: list[str]) -> dict[str, list[PassesOn]]:
    """By owner, the workspaces that disabling them would hand over, and to whom."""
    rows = conn.execute(
        "SELECT w.owner_id, w.name AS workspace, next.name AS heir FROM workspaces w"
        f" CROSS JOIN LATERAL ({_ADMINS} AND u.id <> w.owner_id ORDER BY {_OLDEST}) next"
        " WHERE w.kind <> 'demo' AND w.closed_at IS NULL AND w.owner_id = ANY(%s)"
        " ORDER BY lower(w.name), w.id",
        (user_ids,),
    ).fetchall()
    found: dict[str, list[PassesOn]] = {}
    for row in rows:
        passed = PassesOn(workspace=row["workspace"], to=row["heir"])
        found.setdefault(row["owner_id"], []).append(passed)
    return found


def _account(row: dict, passed: dict[str, list[PassesOn]]) -> Account:
    return Account(
        id=row["id"],
        username=row["username"],
        name=row["name"],
        email=row["email"],
        server_admin=row["server_admin"],
        disabled=row["disabled_at"] is not None,
        in_workspace=row["in_workspace"],
        must_change_password=row["must_change_password"],
        last_sign_in_at=row["last_sign_in_at"],
        created_at=row["created_at"],
        passes_on=passed.get(row["id"], []),
    )


_HAND_OVER_FIRST = "Hand the workspace over first."
_ACCOUNT = (
    "id, username, name, email, server_admin, disabled_at, last_sign_in_at, created_at,"
    " must_change_password,"
    f" EXISTS (SELECT 1 FROM memberships i {_IN_OPEN} WHERE i.user_id = users.id) AS in_workspace"
)


_Gone = tuple[list[str], list[str]]


def _delete_people(conn: psycopg.Connection, user_ids: list[str]) -> list[str]:
    """Deletes people with their demo workspaces and the boards they own elsewhere; returns
    the ids of the boards that went. Run as tiko_jobs, which sees every workspace."""
    if not user_ids:
        return []
    # One statement sees the rows as they were before it, so the index still names the boards.
    rows = conn.execute(
        "WITH gone AS (DELETE FROM workspaces WHERE kind = 'demo' AND owner_id = ANY(%s)"
        " RETURNING id) SELECT board_id AS id FROM board_index"
        " WHERE workspace_id IN (SELECT id FROM gone)",
        (user_ids,),
    ).fetchall()
    rows += conn.execute(
        "DELETE FROM boards WHERE id IN (SELECT board_id FROM board_members"
        " WHERE user_id = ANY(%s) AND role = 'owner') RETURNING id",
        (user_ids,),
    ).fetchall()
    # The rest of theirs goes by cascade from users.
    conn.execute("DELETE FROM users WHERE id = ANY(%s)", (user_ids,))
    return [row["id"] for row in rows]


def _onboarding(row: dict[str, Any] | None) -> Onboarding:
    return Onboarding.model_validate_json(row["state"]) if row else Onboarding()


@contextmanager
def _taken() -> Iterator[None]:
    """Says which part of a new account somebody else has."""
    try:
        yield
    except UniqueViolation as error:
        where = error.diag.constraint_name or ""
        if where == "users_email_key":
            raise EmailTaken("Another account here has this address.") from error
        if where.startswith("user_identities"):
            raise IdentityTaken("This account signs in someone else here.") from error
        raise UsernameTaken("This username is taken.") from error


def _new_user(
    conn: psycopg.Connection,
    person: Person,
    password_hash: str,
    email: str | None,
    identity: NewIdentity | None,
) -> None:
    conn.execute(
        "INSERT INTO users (id, username, name, password_hash, email, created_at,"
        " demo_expires_at, server_admin, must_change_password)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (
            person.id,
            person.username,
            person.name,
            password_hash,
            email,
            now_iso(),
            person.demo_expires_at,
            person.server_admin,
            person.must_change_password,
        ),
    )
    if identity:
        conn.execute(
            "INSERT INTO user_identities (provider, subject, user_id, email)"
            " VALUES (%s, %s, %s, %s)",
            (identity.service, identity.subject, person.id, identity.email),
        )


class PgUserRepo(_Repo):
    def __init__(self, db: Database, workspace: str | None = None) -> None:
        super().__init__(db, workspace)
        # Where the last search for an idle demo visitor ended; see evict_untouched_demo.
        self._changed_until: str | None = None

    def count(self) -> int:
        with self._server_tx() as conn:
            return conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]

    def add(
        self,
        person: Person,
        password_hash: str,
        email: str | None = None,
        identity: NewIdentity | None = None,
    ) -> None:
        with _taken(), self._tx() as conn:
            _lock_members(conn, self._ws)
            _new_user(conn, person, password_hash, email, identity)
            conn.execute(
                "INSERT INTO memberships (workspace_id, user_id, role) VALUES (%s, %s, %s)",
                (self._ws, person.id, person.role),
            )
            _settle(conn, [self._ws])

    def add_newcomer(
        self, person: Person, password_hash: str, email: str, identity: NewIdentity | None
    ) -> None:
        with _taken(), self._server_tx() as conn:
            _new_user(conn, person, password_hash, email, identity)

    def reachable_admin(self) -> bool:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT 1 FROM users WHERE server_admin AND disabled_at IS NULL"
                " AND email IS NOT NULL LIMIT 1"
            ).fetchone()
        return row is not None

    def add_visitor(self, person: Person, password_hash: str) -> str:
        workspace = uuid.uuid4().hex
        with self._db.transaction(workspace) as conn:
            conn.execute(
                "INSERT INTO users (id, username, name, password_hash, created_at,"
                " demo_expires_at) VALUES (%s, %s, %s, %s, %s, %s)",
                (
                    person.id,
                    person.username,
                    person.name,
                    password_hash,
                    now_iso(),
                    person.demo_expires_at,
                ),
            )
            conn.execute(
                "INSERT INTO workspaces (id, name, kind, owner_id, created_at)"
                " VALUES (%s, 'Demo', 'demo', %s, %s)",
                (workspace, person.id, now_iso()),
            )
            conn.execute(
                "INSERT INTO memberships (workspace_id, user_id, role) VALUES (%s, %s, %s)",
                (workspace, person.id, person.role),
            )
            _seed(conn, workspace)
        return workspace

    def find(self, username: str) -> tuple[Person, str] | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"SELECT {_SIGNED_IN}, u.password_hash FROM users u"
                " WHERE lower(u.username) = lower(%s)",
                (username,),
            ).fetchone()
        return (_person(row), row["password_hash"]) if row else None

    def by_email(self, email: str) -> Person | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"SELECT {_SIGNED_IN} FROM users u WHERE u.email = %s", (email,)
            ).fetchone()
        return _person(row) if row else None

    def email(self, user_id: str) -> str | None:
        with self._server_tx() as conn:
            row = conn.execute("SELECT email FROM users WHERE id = %s", (user_id,)).fetchone()
        return row["email"] if row else None

    def set_email(self, user_id: str, email: str) -> None:
        try:
            with self._server_tx() as conn:
                conn.execute("UPDATE users SET email = %s WHERE id = %s", (email, user_id))
        except UniqueViolation as error:
            raise EmailTaken("Another account here has this address.") from error

    def update(self, person: Person) -> None:
        try:
            with self._server_tx() as conn:
                conn.execute(
                    "UPDATE users SET name = %s, username = %s WHERE id = %s",
                    (person.name, person.username, person.id),
                )
        except UniqueViolation as error:
            raise UsernameTaken("This username is taken.") from error

    def set_password(self, user_id: str, password_hash: str) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "UPDATE users SET password_hash = %s, must_change_password = false WHERE id = %s",
                (password_hash, user_id),
            )

    def onboarding(self, user_id: str) -> Onboarding:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT state FROM onboarding WHERE user_id = %s", (user_id,)
            ).fetchone()
        return _onboarding(row)

    def set_onboarding(self, user_id: str, state: Onboarding) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO onboarding (workspace_id, user_id, state) VALUES (%s, %s, %s::jsonb)"
                " ON CONFLICT (workspace_id, user_id) DO UPDATE SET state = excluded.state",
                (self._ws, user_id, state.model_dump_json()),
            )

    def get(self, user_id: str) -> Person | None:
        with self._tx() as conn:
            row = conn.execute(
                f"SELECT {_PERSON} FROM {_MEMBER_FROM} WHERE u.id = %s", (self._ws, user_id)
            ).fetchone()
        return _person(row) if row else None

    def list(self) -> list[PersonRecord]:
        with self._tx() as conn:
            rows = conn.execute(
                f"SELECT {_PERSON}, u.email, u.last_sign_in_at, u.created_at, {_OWNS} AS owner"
                f" FROM {_MEMBER_FROM} JOIN workspaces w ON w.id = m.workspace_id"
                " WHERE u.demo_expires_at IS NULL ORDER BY lower(u.name), lower(u.username)",
                (self._ws,),
            ).fetchall()
        return [
            PersonRecord(
                **_person(row).model_dump(),
                owner=row["owner"],
                email=row["email"],
                last_sign_in_at=row["last_sign_in_at"],
                created_at=row["created_at"],
            )
            for row in rows
        ]

    def set_role(self, user_id: str, role: Role) -> None:
        with self._tx() as conn:
            _lock_members(conn, self._ws)
            if role == "member" and _owner(conn, self._ws) == user_id:
                raise OwnerMustStay(_HAND_OVER_FIRST)
            conn.execute(
                # A role changes inside the workspace; joining one is an invite's job.
                "UPDATE memberships SET role = %s WHERE workspace_id = %s AND user_id = %s",
                (role, self._ws, user_id),
            )
            _settle(conn, [self._ws])

    def create_workspace(self, user_id: str, name: str, limit: int | None) -> str | None:
        workspace, seen = uuid.uuid4().hex, self._seen_first(user_id)
        with self._db.transaction(workspace) as conn:
            _lock_people(conn)
            # Disabled a moment ago: the workspace would start without an owner.
            if conn.execute("SELECT disabled_at FROM users WHERE id = %s", (user_id,)).fetchone()[
                "disabled_at"
            ]:
                raise AccountDisabled("This account is disabled. Ask your admin.")
            if _too_many_closed(conn, user_id):
                raise WorkspacesClosing(
                    f"{MAX_CLOSED} workspaces you deleted are still kept for you. Restore one, or"
                    " wait until the first of them is gone."
                )
            if limit is not None and _workspaces_owned(conn, user_id) >= limit:
                return None
            conn.execute(
                "INSERT INTO workspaces (id, name, kind, owner_id, created_at)"
                " VALUES (%s, %s, 'regular', %s, %s)",
                (workspace, name, user_id, now_iso()),
            )
            conn.execute(
                "INSERT INTO memberships (workspace_id, user_id, role) VALUES (%s, %s, 'admin')",
                (workspace, user_id),
            )
            _seed(conn, workspace)
            if seen:
                conn.execute(
                    "INSERT INTO onboarding (workspace_id, user_id, state)"
                    " VALUES (%s, %s, %s::jsonb)",
                    (workspace, user_id, seen.model_dump_json()),
                )
        return workspace

    def hand_over(self, by_id: str, user_id: str, limit: int | None = None) -> None:
        ws = self._ws
        with self._tx() as conn:
            _lock_members(conn, ws)
            if _owner(conn, ws) != by_id:
                raise Forbidden("Only the owner of the workspace can hand it over.")
            heir = conn.execute(
                f"SELECT u.name, u.disabled_at FROM {_MEMBER_FROM} WHERE u.id = %s", (ws, user_id)
            ).fetchone()
            if heir is None:
                raise NotFound("person not found")
            if heir["disabled_at"] is not None:
                raise ValidationFailed("This account is disabled.")
            if user_id != by_id:
                refused = f"{heir['name']} cannot own another workspace."
                if _too_many_closed(conn, user_id):
                    raise WorkspacesClosing(refused)
                if limit is not None and _workspaces_owned(conn, user_id) >= limit:
                    raise WorkspaceLimit(refused)
            conn.execute(
                "UPDATE memberships SET role = 'admin' WHERE workspace_id = %s AND user_id = %s",
                (ws, user_id),
            )
            conn.execute("UPDATE workspaces SET owner_id = %s WHERE id = %s", (user_id, ws))

    def closing(self) -> Closing:
        ws = self._ws
        with self._tx() as conn:
            row = conn.execute(
                "SELECT (SELECT kind = 'regular' FROM workspaces WHERE id = %s) AS allowed,"
                " (SELECT COUNT(*) FROM boards WHERE deleted_at IS NULL) AS boards,"
                " (SELECT COUNT(*) FROM boards WHERE deleted_at IS NOT NULL) AS trashed,"
                " (SELECT COUNT(*) FROM memberships m JOIN workspaces w ON w.id = m.workspace_id"
                " WHERE w.id = %s AND m.user_id IS DISTINCT FROM w.owner_id) AS people",
                (ws, ws),
            ).fetchone()
        return Closing(**row)

    def close_workspace(self, by_id: str, name: str) -> None:
        ws = self._ws
        with self._tx() as conn:
            _lock_members(conn, ws)
            row = conn.execute(
                "SELECT kind, owner_id, name FROM workspaces WHERE id = %s", (ws,)
            ).fetchone()
            if row["kind"] != "regular":
                raise Forbidden("This workspace cannot be deleted.")
            if row["owner_id"] != by_id:
                raise Forbidden("Only the owner of the workspace can delete it.")
            if row["name"] != name:
                raise ValidationFailed("The name does not match.")
            conn.execute("UPDATE workspaces SET closed_at = now() WHERE id = %s", (ws,))

    def reopen_workspace(self, user_id: str, workspace: str, limit: int | None) -> bool:
        with self._server_tx() as conn:
            _lock_people(conn)
            # Locked: a request that waited past the deadline could otherwise bring back a row the
            # server has just erased.
            if not conn.execute(
                f"SELECT 1 FROM workspaces w WHERE w.id = %s AND w.owner_id = %s AND {_KEPT}"
                " FOR NO KEY UPDATE",
                (workspace, user_id),
            ).fetchone():
                raise WorkspaceGone("There is no such workspace to restore.")
            if limit is not None and _workspaces_owned(conn, user_id) >= limit:
                return False
            conn.execute("UPDATE workspaces SET closed_at = NULL WHERE id = %s", (workspace,))
        return True

    def closed_workspaces(self, user_id: str) -> "list[ClosedWorkspace]":
        with self._server_tx() as conn:
            rows = conn.execute(
                f"SELECT w.id, w.name, w.closed_at + interval '{KEEP_CLOSED_H} hours' AS erased_at"
                f" FROM workspaces w WHERE w.owner_id = %s AND {_KEPT} ORDER BY w.closed_at, w.id",
                (user_id,),
            ).fetchall()
        return [ClosedWorkspace(**row) for row in rows]

    def closed_for_good(self) -> "list[str]":
        with self._db.jobs() as conn:
            rows = conn.execute(f"SELECT w.id FROM workspaces w WHERE {_OVER}").fetchall()
        return [row["id"] for row in rows]

    def erase_workspace(self, workspace: str) -> bool:
        with self._db.jobs() as conn:
            gone = conn.execute(
                f"DELETE FROM workspaces w WHERE w.id = %s AND {_OVER}", (workspace,)
            )
        return gone.rowcount == 1

    def settle_owners(self) -> None:
        with self._server_tx() as conn:
            _lock_people(conn)
            _settle(conn)

    def leaving(self, user_id: str) -> Leaving:
        ws = self._ws
        with self._tx() as conn:
            row = conn.execute(
                "SELECT (SELECT COUNT(*) FROM board_members b"
                " WHERE b.user_id = %s AND b.role = 'owner') AS boards,"
                " o.id AS owner_id, o.name AS owner_name,"
                " NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id"
                " WHERE m.workspace_id = w.id AND u.id <> %s AND u.disabled_at IS NULL) AS alone"
                " FROM workspaces w LEFT JOIN users o ON o.id = w.owner_id AND w.kind <> 'demo'"
                " WHERE w.id = %s",
                (user_id, user_id, ws),
            ).fetchone()
        return Leaving(**row)

    def set_disabled(self, user_id: str, disabled: bool) -> Literal["server", "workspace"] | None:
        with self._server_tx() as conn:
            # Two admins disabled at once must not both see the other still active.
            _lock_people(conn)
            rows = conn.execute(
                "SELECT i.workspace_id, w.closed_at IS NULL AS open FROM memberships i"
                " JOIN workspaces w ON w.id = i.workspace_id WHERE i.user_id = %s",
                (user_id,),
            ).fetchall()
            if disabled:
                if conn.execute(
                    "SELECT u.server_admin AND u.disabled_at IS NULL AND (SELECT COUNT(*)"
                    " FROM users o WHERE o.server_admin AND o.disabled_at IS NULL) <= 1 AS last"
                    " FROM users u WHERE u.id = %s",
                    (user_id,),
                ).fetchone()["last"]:
                    return "server"
                if any(
                    row["open"] and _sole_admin(conn, row["workspace_id"], user_id) for row in rows
                ):
                    return "workspace"
            conn.execute(
                "UPDATE users SET disabled_at = %s WHERE id = %s",
                (now_iso() if disabled else None, user_id),
            )
            _settle(conn, [row["workspace_id"] for row in rows])
        return None

    def join(self, user_id: str, workspace: str, role: Role) -> bool:
        seen = self._seen_first(user_id)
        with self._db.transaction(workspace) as conn:
            _lock_members(conn, workspace)
            joined = conn.execute(
                "INSERT INTO memberships (workspace_id, user_id, role) VALUES (%s, %s, %s)"
                " ON CONFLICT DO NOTHING",
                (workspace, user_id, role),
            ).rowcount
            _settle(conn, [workspace])
            if joined and seen:
                # Someone who was here before has marks of their own.
                row = conn.execute(
                    "SELECT state FROM onboarding WHERE user_id = %s", (user_id,)
                ).fetchone()
                state = merged(_onboarding(row), seen)
                conn.execute(
                    "INSERT INTO onboarding (workspace_id, user_id, state)"
                    " VALUES (%s, %s, %s::jsonb)"
                    " ON CONFLICT (workspace_id, user_id) DO UPDATE SET state = excluded.state",
                    (workspace, user_id, state.model_dump_json()),
                )
        return joined == 1

    def _seen_first(self, user_id: str) -> Onboarding | None:
        """The onboarding marks of the person's oldest workspace, read inside it."""
        with self._db.transaction(None) as conn:
            oldest = conn.execute(
                "SELECT m.workspace_id FROM memberships m"
                " JOIN workspaces w ON w.id = m.workspace_id"
                " WHERE m.user_id = %s ORDER BY w.created_at, w.id LIMIT 1",
                (user_id,),
            ).fetchone()
        if oldest is None:
            return None
        with self._db.transaction(oldest["workspace_id"]) as conn:
            row = conn.execute(
                "SELECT state FROM onboarding WHERE user_id = %s", (user_id,)
            ).fetchone()
        return _onboarding(row) if row else None

    def remove_member(self, user_id: str, by_id: str | None) -> "list[str]":
        ws = self._ws
        with self._tx() as conn:
            _lock_members(conn, ws)
            owner = _owner(conn, ws)
            if not conn.execute(
                "SELECT 1 FROM memberships WHERE workspace_id = %s AND user_id = %s",
                (ws, user_id),
            ).fetchone():
                raise NotFound("person not found")
            if user_id == owner:
                raise OwnerMustStay(_HAND_OVER_FIRST)
            heir = by_id or owner
            # Removed or made a member a moment ago: nothing may go to them any more.
            if not conn.execute(
                "SELECT 1 FROM memberships"
                " WHERE workspace_id = %s AND user_id = %s AND role = 'admin'",
                (ws, heir),
            ).fetchone():
                raise Forbidden("Only an admin of the workspace can take over the boards.")
            boards = conn.execute(
                "SELECT board_id, role FROM board_members WHERE user_id = %s", (user_id,)
            ).fetchall()
            # The other members of a board stay.
            conn.cursor().executemany(
                "INSERT INTO board_members (workspace_id, board_id, user_id, role)"
                " VALUES (%s, %s, %s, 'owner')"
                " ON CONFLICT (board_id, user_id) DO UPDATE SET role = 'owner'",
                [(ws, row["board_id"], heir) for row in boards if row["role"] == "owner"],
            )
            for table in (
                "board_members",
                "user_credentials",
                "task_snapshots",
                "key_prefix_choices",
                "person_day",
            ):
                conn.execute(f"DELETE FROM {table} WHERE user_id = %s", (user_id,))
            # Nobody else would see them: from now on they are the board owner's.
            conn.execute("UPDATE board_reminders SET set_by = NULL WHERE set_by = %s", (user_id,))
            conn.execute(
                "DELETE FROM memberships WHERE workspace_id = %s AND user_id = %s", (ws, user_id)
            )
        return [row["board_id"] for row in boards]

    def accounts(self) -> "list[Account]":
        with self._server_tx() as conn:
            rows = conn.execute(
                f"SELECT {_ACCOUNT} FROM users WHERE demo_expires_at IS NULL"
                " ORDER BY lower(name), lower(username)"
            ).fetchall()
            passed = _passes_on(conn, [row["id"] for row in rows])
        return [_account(row, passed) for row in rows]

    def account(self, user_id: str) -> Account | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"SELECT {_ACCOUNT} FROM users WHERE id = %s AND demo_expires_at IS NULL",
                (user_id,),
            ).fetchone()
            passed = _passes_on(conn, [user_id])
        return _account(row, passed) if row else None

    def touch_sign_in(self, user_id: str) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "UPDATE users SET last_sign_in_at = %s WHERE id = %s", (now_iso(), user_id)
            )

    def touch_demo(self, user_id: str, until: str) -> bool:
        with self._server_tx() as conn:
            cursor = conn.execute(
                "UPDATE users SET demo_expires_at = %s"
                " WHERE id = %s AND demo_expires_at IS NOT NULL",
                (until, user_id),
            )
        return cursor.rowcount == 1

    def sign_up_demo(self, user_id: str, username: str, name: str, password_hash: str) -> bool:
        try:
            with self._server_tx() as conn:
                # Only a row that still has an expiry: the cleanup or a second sign-up got there
                # first otherwise.
                cursor = conn.execute(
                    "UPDATE users SET username = %s, name = %s, password_hash = %s,"
                    " demo_expires_at = NULL, last_sign_in_at = %s"
                    " WHERE id = %s AND demo_expires_at IS NOT NULL",
                    (username, name, password_hash, now_iso(), user_id),
                )
        except UniqueViolation as error:
            raise UsernameTaken("This username is taken.") from error
        return cursor.rowcount == 1

    def delete_unused_members(self, before: str) -> _Gone:
        with self._db.jobs() as conn:
            rows = conn.execute(
                # In nothing but the default workspace and a demo one they kept.
                "SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id"
                " JOIN workspaces w ON w.id = m.workspace_id"
                " WHERE u.demo_expires_at IS NULL"
                " AND COALESCE(u.last_sign_in_at, u.created_at) <= %s"
                " GROUP BY u.id HAVING bool_and(m.role <> 'admin')"
                " AND bool_and(w.kind IN ('default', 'demo'))",
                (before,),
            ).fetchall()
            user_ids = [row["id"] for row in rows]
            return user_ids, _delete_people(conn, user_ids)

    def demo_alive(self, now: str) -> int:
        with self._server_tx() as conn:
            return conn.execute(
                "SELECT COUNT(*) AS n FROM users WHERE demo_expires_at > %s", (now,)
            ).fetchone()["n"]

    def delete_expired_demo(self, now: str, untouched: str) -> _Gone:
        # Visitors' boards are in their own workspaces.
        with self._db.jobs() as conn:
            rows = conn.execute(
                "SELECT id FROM users WHERE demo_expires_at <= %s"
                f" OR (demo_expires_at <= %s AND {_UNTOUCHED})",
                (now, untouched),
            ).fetchall()
            user_ids = [row["id"] for row in rows]
            return user_ids, _delete_people(conn, user_ids)

    def evict_untouched_demo(self) -> _Gone:
        with self._db.jobs() as conn:
            # The search starts where the last one ended: everyone before that had changed
            # something then, and walking past all of them every time grows with the demo.
            # Only a hint: before the demo is called full, the search is made from the start.
            row = None
            for since in dict.fromkeys((self._changed_until, None)):
                row = conn.execute(
                    "SELECT id, demo_expires_at FROM users WHERE demo_expires_at IS NOT NULL"
                    f" AND (%s::timestamptz IS NULL OR demo_expires_at >= %s) AND {_UNTOUCHED}"
                    " ORDER BY demo_expires_at LIMIT 1",
                    (since, since),
                ).fetchone()
                if row:
                    break
            self._changed_until = row["demo_expires_at"] if row else None
            user_ids = [row["id"]] if row else []
            return user_ids, _delete_people(conn, user_ids)


class PgDemoStatusRepo(_Repo):
    def get(self, user_id: str) -> dict[str, tuple[str, str]]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT key, status, updated_at FROM demo_statuses WHERE user_id = %s", (user_id,)
            ).fetchall()
        return {row["key"]: (row["status"], row["updated_at"]) for row in rows}

    def set(self, user_id: str, key: str, status: str, updated_at: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO demo_statuses (workspace_id, user_id, key, status, updated_at)"
                " VALUES (%s, %s, %s, %s, %s) ON CONFLICT (workspace_id, user_id, key)"
                " DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at",
                (self._ws, user_id, key, status, updated_at),
            )


class PgAttempts(_Repo):
    def recent(self, scope: str, key: str, since: float) -> tuple[int, float]:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT COUNT(*) AS n, MIN(at) AS oldest FROM attempts"
                " WHERE scope = %s AND key = %s AND at > %s",
                (scope, key, since),
            ).fetchone()
        return row["n"], row["oldest"] or 0.0

    def add(self, scope: str, key: str, at: float, since: float) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM attempts WHERE scope = %s AND at <= %s", (scope, since))
            conn.execute(
                "INSERT INTO attempts (scope, key, at) VALUES (%s, %s, %s)", (scope, key, at)
            )

    def add_under(self, scope: str, key: str, limit: int, at: float, since: float) -> float | None:
        with self._server_tx() as conn:
            _lock_key(conn, "attempts", scope, key)
            conn.execute("DELETE FROM attempts WHERE scope = %s AND at <= %s", (scope, since))
            row = conn.execute(
                "SELECT COUNT(*) AS n, MIN(at) AS oldest FROM attempts"
                " WHERE scope = %s AND key = %s",
                (scope, key),
            ).fetchone()
            if row["n"] >= limit:
                return row["oldest"]
            conn.execute(
                "INSERT INTO attempts (scope, key, at) VALUES (%s, %s, %s)", (scope, key, at)
            )
        return None

    def forget(self, scope: str, before: float) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "DELETE FROM attempt_windows WHERE scope = %s AND opened <= %s", (scope, before)
            )

    def spend(self, scope: str, key: str, limit: int, window_s: float, at: float) -> float | None:
        with self._server_tx() as conn:
            _lock_key(conn, "windows", scope, key)
            row = conn.execute(
                "SELECT opened, used FROM attempt_windows WHERE scope = %s AND key = %s",
                (scope, key),
            ).fetchone()
            opened, used = (row["opened"], row["used"]) if row else (at, 0)
            if not row or at - opened >= window_s:
                # A window opens: the moment to drop the scope's spent ones, or keys that
                # went quiet would stay here for good.
                conn.execute(
                    "DELETE FROM attempt_windows WHERE scope = %s AND opened <= %s",
                    (scope, at - window_s),
                )
                opened, used = at, 0
            if used >= limit:
                return opened
            conn.execute(
                "INSERT INTO attempt_windows (scope, key, opened, used) VALUES (%s, %s, %s, %s)"
                " ON CONFLICT (scope, key) DO UPDATE SET opened = excluded.opened,"
                " used = excluded.used",
                (scope, key, opened, used + 1),
            )
        return None

    def drop(self, scope: str, key: str) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM attempt_windows WHERE scope = %s AND key = %s", (scope, key))


class PgKnownBrowsers(_Repo):
    def add(self, token_hash: str, user_id: str, at: float, since: float) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM known_browsers WHERE created_at <= %s", (since,))
            conn.execute(
                "INSERT INTO known_browsers (token_hash, user_id, created_at)"
                " VALUES (%s, %s, %s) ON CONFLICT (token_hash) DO UPDATE"
                " SET user_id = excluded.user_id, created_at = excluded.created_at",
                (token_hash, user_id, at),
            )
            conn.execute(
                "DELETE FROM known_browsers WHERE user_id = %s AND token_hash NOT IN"
                " (SELECT token_hash FROM known_browsers WHERE user_id = %s"
                " ORDER BY created_at DESC LIMIT %s)",
                (user_id, user_id, BROWSERS_PER_PERSON),
            )

    def owner(self, token_hash: str, since: float) -> str | None:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT user_id FROM known_browsers WHERE token_hash = %s AND created_at > %s",
                (token_hash, since),
            ).fetchone()
        return row["user_id"] if row else None

    def forget(self, user_id: str) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM known_browsers WHERE user_id = %s", (user_id,))


class PgSessionRepo(_Repo):
    def add(self, token_hash: str, user_id: str, expires_at: str, created_at: str) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "INSERT INTO sessions (token_hash, user_id, expires_at, created_at, proven_at)"
                " VALUES (%s, %s, %s, %s, %s)",
                (token_hash, user_id, expires_at, created_at, created_at),
            )

    def get(self, token_hash: str) -> tuple[Person, str] | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"SELECT {_SIGNED_IN}, s.expires_at FROM sessions s"
                " JOIN users u ON u.id = s.user_id WHERE s.token_hash = %s",
                (token_hash,),
            ).fetchone()
        return (_person(row), row["expires_at"]) if row else None

    def delete(self, token_hash: str) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = %s", (token_hash,))

    def delete_for_user(self, user_id: str, keep: str | None) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "DELETE FROM sessions WHERE user_id = %s AND token_hash IS DISTINCT FROM %s",
                (user_id, keep),
            )

    def delete_expired(self, now: str) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM sessions WHERE expires_at <= %s", (now,))

    def prove(self, token_hash: str, at: str) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "UPDATE sessions SET proven_at = %s WHERE token_hash = %s", (at, token_hash)
            )

    def proven_at(self, token_hash: str) -> str | None:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT proven_at FROM sessions WHERE token_hash = %s", (token_hash,)
            ).fetchone()
        return row["proven_at"] if row else None


class PgIdentityRepo(_Repo):
    def owner(self, service: str, subject: str) -> Person | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"SELECT {_SIGNED_IN} FROM user_identities i JOIN users u ON u.id = i.user_id"
                " WHERE i.provider = %s AND i.subject = %s",
                (service, subject),
            ).fetchone()
        return _person(row) if row else None

    def add(self, user_id: str, service: str, subject: str, email: str | None) -> bool:
        with self._server_tx() as conn:
            added = conn.execute(
                "INSERT INTO user_identities (provider, subject, user_id, email)"
                " VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                (service, subject, user_id, email),
            )
            if added.rowcount:
                return True
            row = conn.execute(
                "SELECT 1 FROM user_identities WHERE provider = %s AND subject = %s"
                " AND user_id = %s",
                (service, subject, user_id),
            ).fetchone()
        if row is None:
            raise IdentityTaken("This account signs in someone else here.")
        return False

    def of(self, user_id: str) -> list[MyIdentity]:
        with self._server_tx() as conn:
            rows = conn.execute(
                "SELECT provider, email, added_at FROM user_identities WHERE user_id = %s"
                " ORDER BY added_at, provider",
                (user_id,),
            ).fetchall()
        return [MyIdentity(r["provider"], r["email"], r["added_at"]) for r in rows]

    def remove(self, user_id: str, service: str, mail: bool) -> bool:
        with self._server_tx() as conn:
            # Two removals at once must not leave the person without a way in.
            person = conn.execute(
                "SELECT password_hash, email FROM users WHERE id = %s FOR UPDATE", (user_id,)
            ).fetchone()
            ways = conn.execute(
                "SELECT provider FROM user_identities WHERE user_id = %s", (user_id,)
            ).fetchall()
            if person is None or service not in {row["provider"] for row in ways}:
                return False
            by_mail = mail and person["email"] is not None
            if person["password_hash"] == NO_PASSWORD and not by_mail and len(ways) == 1:
                raise LastWay("Add another way to sign in first.")
            conn.execute(
                "DELETE FROM user_identities WHERE user_id = %s AND provider = %s",
                (user_id, service),
            )
        return True


class PgFlowRepo(_Repo):
    def answered(self, flow_id: str) -> Asked | None:
        with self._server_tx() as conn:
            # The values of before the update: what is given is gone.
            row = conn.execute(
                "UPDATE sign_in_flows f SET nonce = NULL, verifier = NULL"
                " FROM (SELECT id, nonce, verifier FROM sign_in_flows WHERE id = %s FOR UPDATE) was"
                " WHERE f.id = was.id AND was.nonce IS NOT NULL RETURNING was.nonce, was.verifier",
                (flow_id,),
            ).fetchone()
        return Asked(row["nonce"], row["verifier"]) if row else None

    def came(
        self, flow_id: str, subject: str, email: str | None, proven: bool, name: str | None
    ) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "UPDATE sign_in_flows SET subject = %s, email = %s, proven = %s, name = %s"
                " WHERE id = %s",
                (subject, email, proven, name, flow_id),
            )

    def confirm(self, flow_id: str) -> bool:
        with self._server_tx() as conn:
            cursor = conn.execute(
                "UPDATE sign_in_flows SET confirmed = true, code_hash = NULL"
                " WHERE id = %s AND NOT confirmed AND used_at IS NULL",
                (flow_id,),
            )
        return cursor.rowcount == 1

    def first_code(
        self,
        flow_id: str,
        user_id: str | None,
        code_hash: str,
        code_expires_at: str,
        expires_at: str,
    ) -> bool:
        with self._server_tx() as conn:
            cursor = conn.execute(
                "UPDATE sign_in_flows SET user_id = %s, code_hash = %s, code_expires_at = %s,"
                " expires_at = %s WHERE id = %s AND code_hash IS NULL AND used_at IS NULL",
                (user_id, code_hash, code_expires_at, expires_at, flow_id),
            )
        return cursor.rowcount == 1

    def add(self, flow: Flow, nonce: str | None = None, verifier: str | None = None) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "INSERT INTO sign_in_flows (id, browser_hash, purpose, user_id, email, code_hash,"
                " code_expires_at, expires_at, service, nonce, verifier, invite_hash) VALUES ("
                "%(id)s, %(browser_hash)s, %(purpose)s, %(user_id)s, %(email)s, %(code_hash)s,"
                " %(code_expires_at)s, %(expires_at)s, %(service)s, %(nonce)s, %(verifier)s,"
                " %(invite_hash)s)",
                {**flow.model_dump(), "nonce": nonce, "verifier": verifier},
            )

    def get(self, flow_id: str, browser_hash: str, now: str) -> Flow | None:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT * FROM sign_in_flows WHERE id = %s AND browser_hash = %s"
                " AND used_at IS NULL AND expires_at > %s",
                (flow_id, browser_hash, now),
            ).fetchone()
        return Flow(**{field: row[field] for field in Flow.model_fields}) if row else None

    def new_code(self, flow_id: str, code_hash: str, code_expires_at: str, expires_at: str) -> None:
        with self._server_tx() as conn:
            conn.execute(
                "UPDATE sign_in_flows SET code_hash = %s, code_expires_at = %s, expires_at = %s,"
                " wrong = 0 WHERE id = %s AND used_at IS NULL",
                (code_hash, code_expires_at, expires_at, flow_id),
            )

    def take_try(self, flow_id: str, tries: int, now: str) -> Tried | None:
        with self._server_tx() as conn:
            row = conn.execute(
                "UPDATE sign_in_flows SET wrong = wrong + 1 WHERE id = %s AND wrong < %s"
                " AND used_at IS NULL AND code_expires_at > %s RETURNING code_hash, wrong",
                (flow_id, tries, now),
            ).fetchone()
        return Tried(row["code_hash"], row["wrong"]) if row else None

    def use(self, flow_id: str, now: str) -> bool:
        with self._server_tx() as conn:
            cursor = conn.execute(
                "UPDATE sign_in_flows SET used_at = %s WHERE id = %s AND used_at IS NULL",
                (now, flow_id),
            )
        return cursor.rowcount == 1

    def purge(self, now: str) -> None:
        with self._server_tx() as conn:
            conn.execute("DELETE FROM sign_in_flows WHERE expires_at <= %s", (now,))


# Named apart, since a key is read next to its person and both have an id and a name.
_KEY = (
    "k.id AS key_id, k.name AS key_name, k.scope AS key_scope, k.boards AS key_boards,"
    " k.prefix AS key_prefix, k.created_at AS key_created_at, k.expires_at AS key_expires_at,"
    " k.last_used_on::text AS key_last_used_on"
)


def _api_key(row: dict) -> ApiKey:
    return ApiKey(**{field: row[f"key_{field}"] for field in ApiKey.model_fields})


# Named before the class, whose own `list` method would shadow the type there.
ChosenBoards = list[str] | None


class PgApiKeyRepo:
    """A global table: every query names the person or the workspace it means."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def _tx(self):
        return self._db.transaction(None, sys._getframe(1).f_code.co_qualname)

    def add(self, key: ApiKey, token_hash: str, user_id: str, workspace: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO api_keys (id, token_hash, user_id, workspace_id, name, scope,"
                " boards, prefix, created_at, expires_at)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    key.id,
                    token_hash,
                    user_id,
                    workspace,
                    key.name,
                    key.scope,
                    key.boards,
                    key.prefix,
                    key.created_at,
                    key.expires_at,
                ),
            )

    def get(self, token_hash: str) -> tuple[StoredKey, Person] | None:
        with self._tx() as conn:
            row = conn.execute(
                f"SELECT {_KEY}, k.user_id, k.workspace_id, k.ended_at, {_PERSON}"
                " FROM api_keys k JOIN users u ON u.id = k.user_id"
                " LEFT JOIN memberships m ON m.user_id = u.id AND m.workspace_id = k.workspace_id"
                " WHERE k.token_hash = %s",
                (token_hash,),
            ).fetchone()
        if row is None:
            return None
        stored = StoredKey(
            key=_api_key(row),
            user_id=row["user_id"],
            workspace_id=row["workspace_id"],
            ended_at=row["ended_at"],
        )
        return stored, _person(row)

    def list(self, user_id: str, workspace: str) -> list[ApiKey]:
        with self._tx() as conn:
            rows = conn.execute(
                f"SELECT {_KEY} FROM api_keys k WHERE k.user_id = %s AND k.workspace_id = %s"
                " AND k.ended_at IS NULL ORDER BY k.created_at DESC, k.id",
                (user_id, workspace),
            ).fetchall()
        return [_api_key(row) for row in rows]

    def count_live(self, user_id: str, workspace: str, now: str) -> int:
        with self._tx() as conn:
            return conn.execute(
                "SELECT COUNT(*) AS n FROM api_keys WHERE user_id = %s AND workspace_id = %s"
                " AND ended_at IS NULL AND expires_at > %s",
                (user_id, workspace, now),
            ).fetchone()["n"]

    def count_workspace_live(self, workspace: str, now: str) -> int:
        with self._tx() as conn:
            return conn.execute(
                "SELECT COUNT(*) AS n FROM api_keys WHERE workspace_id = %s"
                " AND ended_at IS NULL AND expires_at > %s",
                (workspace, now),
            ).fetchone()["n"]

    def end(self, key_id: str, user_id: str, workspace: str, now: str, reason: EndReason) -> bool:
        with self._tx() as conn:
            return (
                conn.execute(
                    "UPDATE api_keys SET ended_at = %s, ended_reason = %s WHERE id = %s"
                    " AND user_id = %s AND workspace_id = %s AND ended_at IS NULL",
                    (now, reason, key_id, user_id, workspace),
                ).rowcount
                == 1
            )

    def end_for_person(
        self, user_id: str, workspace: str | None, now: str, reason: EndReason
    ) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE api_keys SET ended_at = %s, ended_reason = %s WHERE user_id = %s"
                " AND (%s::text IS NULL OR workspace_id = %s) AND ended_at IS NULL",
                (now, reason, user_id, workspace, workspace),
            )

    def touch(self, key_id: str, day: str) -> None:
        with self._tx() as conn:
            conn.execute("UPDATE api_keys SET last_used_on = %s WHERE id = %s", (day, key_id))

    def chosen_boards(self, key_id: str) -> ChosenBoards:
        with self._tx() as conn:
            row = conn.execute("SELECT boards FROM api_keys WHERE id = %s", (key_id,)).fetchone()
        return row["boards"] if row else None

    def add_board(self, key_id: str, board_id: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE api_keys SET boards = array_append(boards, %s)"
                " WHERE id = %s AND boards IS NOT NULL",
                (board_id, key_id),
            )

    def purge(self, before: str) -> int:
        with self._tx() as conn:
            return conn.execute(
                "DELETE FROM api_keys WHERE ended_at < %s OR expires_at < %s", (before, before)
            ).rowcount


class PgWebhookRepo:
    """The webhooks table is global; every query names the workspace or the secret it means."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def _tx(self, workspace: str | None = None):
        return self._db.transaction(workspace, sys._getframe(1).f_code.co_qualname)

    def add(self, hook: Webhook, token_hash: str, workspace: str, by: str, limit: int) -> bool:
        with self._tx() as conn:
            _lock_workspace(conn, workspace)
            cursor = conn.execute(
                "INSERT INTO webhooks (id, token_hash, workspace_id, name, kind, paused,"
                " created_at, created_by) SELECT %s, %s, %s, %s, %s, %s, %s, %s"
                " WHERE (SELECT COUNT(*) FROM webhooks WHERE workspace_id = %s) < %s",
                (
                    hook.id,
                    token_hash,
                    workspace,
                    hook.name,
                    hook.kind,
                    hook.paused,
                    hook.created_at,
                    by,
                    workspace,
                    limit,
                ),
            )
            return cursor.rowcount == 1

    def list(self, workspace: str) -> list[Webhook]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT id, name, kind, paused, created_at FROM webhooks"
                " WHERE workspace_id = %s ORDER BY created_at, id",
                (workspace,),
            ).fetchall()
        return [_hook(r) for r in rows]

    def by_hash(self, token_hash: str) -> StoredHook | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT i.id, i.name, i.kind, i.paused, i.created_at, i.workspace_id"
                f" FROM webhooks i {_IN_OPEN} WHERE i.token_hash = %s",
                (token_hash,),
            ).fetchone()
        return StoredHook(hook=_hook(row), workspace_id=row["workspace_id"]) if row else None

    def update(self, hook: Webhook) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE webhooks SET name = %s, paused = %s WHERE id = %s",
                (hook.name, hook.paused, hook.id),
            )

    def set_secret(self, hook_id: str, token_hash: str) -> None:
        with self._tx() as conn:
            conn.execute("UPDATE webhooks SET token_hash = %s WHERE id = %s", (token_hash, hook_id))

    def remove(self, hook_id: str) -> None:
        with self._tx() as conn:
            conn.execute("DELETE FROM webhooks WHERE id = %s", (hook_id,))

    def add_delivery(self, hook_id: str, workspace: str, delivery: Delivery, keep: int) -> None:
        with self._tx(workspace) as conn:
            conn.execute(
                "INSERT INTO webhook_deliveries (workspace_id, webhook_id, at, code, summary)"
                " VALUES (%s, %s, %s, %s, %s::jsonb)",
                (workspace, hook_id, delivery.at, delivery.code, json.dumps(delivery.summary)),
            )
            conn.execute(
                "DELETE FROM webhook_deliveries WHERE webhook_id = %s AND id NOT IN"
                " (SELECT id FROM webhook_deliveries WHERE webhook_id = %s"
                " ORDER BY id DESC LIMIT %s)",
                (hook_id, hook_id, keep),
            )

    def deliveries(self, hook_id: str, workspace: str) -> Deliveries:
        with self._tx(workspace) as conn:
            rows = conn.execute(
                "SELECT at, code, summary FROM webhook_deliveries WHERE webhook_id = %s"
                " ORDER BY id DESC",
                (hook_id,),
            ).fetchall()
        return [
            Delivery(
                at=str(r["at"]),
                code=r["code"],
                summary=r["summary"]
                if isinstance(r["summary"], dict)
                else json.loads(r["summary"]),
            )
            for r in rows
        ]


def _hook(row: dict) -> Webhook:
    return Webhook(
        id=row["id"],
        name=row["name"],
        kind=row["kind"],
        paused=row["paused"],
        created_at=str(row["created_at"]),
    )


class PgApiElementRepo(_Repo):
    def of_board(self, board_id: str) -> dict[str, str]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT element_id, user_id FROM api_elements WHERE board_id = %s", (board_id,)
            ).fetchall()
        return {row["element_id"]: row["user_id"] for row in rows}

    def add(self, board_id: str, element_ids: list[str], user_id: str, now: str) -> None:
        if not element_ids:
            return
        with self._tx() as conn:
            conn.cursor().executemany(
                "INSERT INTO api_elements (workspace_id, board_id, element_id, user_id, created_at)"
                " VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                [(self._ws, board_id, element_id, user_id, now) for element_id in element_ids],
            )

    def remove(self, board_id: str, element_ids: list[str]) -> None:
        if not element_ids:
            return
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM api_elements WHERE board_id = %s AND element_id = ANY(%s)",
                (board_id, element_ids),
            )


_COPY = (
    "SELECT c.id, c.saved_at, c.by_user_id, u.name AS by_name, c.reason, c.elements"
    " FROM board_copies c LEFT JOIN users u ON u.id = c.by_user_id"
)


def _copy_info(row) -> CopyInfo:
    return CopyInfo(
        id=row["id"],
        saved_at=row["saved_at"],
        by_user_id=row["by_user_id"],
        by_name=row["by_name"],
        reason=row["reason"],
        elements=row["elements"],
    )


class PgBoardCopies(_Repo):
    def latest(self, board_id: str) -> Latest | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT id, doc, written FROM board_copies WHERE board_id = %s"
                " AND saved_at > %s ORDER BY saved_at DESC, id DESC LIMIT 1",
                (board_id, datetime.now(UTC) - timedelta(days=copies.KEEP_DAYS)),
            ).fetchone()
        if row is None:
            return None
        return Latest(
            id=row["id"],
            doc=BoardDoc.model_validate_json(row["doc"]),
            written=Written.model_validate_json(row["written"]),
        )

    def note_written(self, board_id: str, copy_id: str, written: Written) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE board_copies SET written = jsonb_build_object("
                "'nodes', (written -> 'nodes') || (%s::jsonb -> 'nodes'),"
                "'edges', (written -> 'edges') || (%s::jsonb -> 'edges'))"
                " WHERE board_id = %s AND id = %s",
                (written.model_dump_json(), written.model_dump_json(), board_id, copy_id),
            )

    def add(self, board_id: str, doc: BoardDoc, by_user_id: str | None, reason: str) -> str:
        copy_id = uuid.uuid4().hex
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO board_copies (workspace_id, board_id, id, saved_at, by_user_id,"
                " reason, elements, doc) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)",
                (
                    self._ws,
                    board_id,
                    copy_id,
                    # To the microsecond: the newest copy decides whether another is needed.
                    datetime.now(UTC).isoformat(),
                    by_user_id,
                    reason,
                    len(doc.nodes),
                    _doc(doc),
                ),
            )
            conn.execute(
                "DELETE FROM board_copies WHERE board_id = %s AND id NOT IN (SELECT id FROM"
                " board_copies WHERE board_id = %s ORDER BY saved_at DESC, id DESC LIMIT %s)",
                (board_id, board_id, copies.KEEP),
            )
        return copy_id

    def list(self, board_id: str) -> list[CopyInfo]:
        with self._tx() as conn:
            rows = conn.execute(
                f"{_COPY} WHERE c.board_id = %s ORDER BY c.saved_at DESC, c.id DESC",
                (board_id,),
            ).fetchall()
        return [_copy_info(row) for row in rows]

    def get(self, board_id: str, copy_id: str) -> Copy | None:
        with self._tx() as conn:
            row = conn.execute(
                f"{_COPY.replace(' FROM', ', c.doc FROM', 1)} WHERE c.board_id = %s AND c.id = %s",
                (board_id, copy_id),
            ).fetchone()
        if row is None:
            return None
        return Copy(info=_copy_info(row), doc=BoardDoc.model_validate_json(row["doc"]))

    def purge(self, before: str) -> int:
        with self._db.jobs() as conn:
            return conn.execute("DELETE FROM board_copies WHERE saved_at < %s", (before,)).rowcount


# Invites join a workspace, password resets belong to the server; the domain sees one list.
_LINKS = (
    "(SELECT id, 'invite' AS kind, role, NULL::text AS user_id, workspace_id, token_hash,"
    " expires_at, used_at, revoked_at, created_at FROM invites"
    " UNION ALL SELECT id, 'reset', NULL, user_id, NULL, token_hash, expires_at, used_at,"
    " revoked_at, created_at FROM password_resets) i"
)
_INVITE = (
    "SELECT i.id, i.kind, i.role, i.user_id, u.username, i.workspace_id AS workspace,"
    f" i.expires_at, i.created_at FROM {_LINKS} LEFT JOIN users u ON u.id = i.user_id"
)
_OPEN = "used_at IS NULL AND revoked_at IS NULL AND expires_at > %s"


class PgInviteRepo(_Repo):
    def add(self, invite: Invite, token_hash: str, created_by: str) -> None:
        # A password reset is the account's, not a workspace's.
        with self._server_tx() if invite.kind == "reset" else self._tx() as conn:
            if invite.kind == "reset":
                conn.execute(
                    "INSERT INTO password_resets (id, token_hash, user_id, created_by,"
                    " expires_at, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                    (
                        invite.id,
                        token_hash,
                        invite.user_id,
                        created_by,
                        invite.expires_at,
                        invite.created_at,
                    ),
                )
                return
            conn.execute(
                "INSERT INTO invites (id, workspace_id, token_hash, role, created_by,"
                " expires_at, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                (
                    invite.id,
                    self._ws,
                    token_hash,
                    invite.role,
                    created_by,
                    invite.expires_at,
                    invite.created_at,
                ),
            )

    def find_open(self, token_hash: str, now: str) -> Invite | None:
        with self._server_tx() as conn:
            row = conn.execute(
                f"{_INVITE} WHERE i.token_hash = %s AND i.{_OPEN} AND (i.workspace_id IS NULL"
                " OR EXISTS (SELECT 1 FROM workspaces w WHERE w.id = i.workspace_id"
                " AND w.closed_at IS NULL))",
                (token_hash, now),
            ).fetchone()
        return Invite(**row) if row else None

    def led_to(self, token_hash: str) -> str | None:
        with self._server_tx() as conn:
            row = conn.execute(
                "SELECT workspace_id FROM invites WHERE token_hash = %s", (token_hash,)
            ).fetchone()
        return row["workspace_id"] if row else None

    def _mark(
        self, column: str, value: str | None, invite_id: str, now: str | None, own: bool = False
    ) -> bool:
        """`own`: only an invite of this workspace; a link is used from outside it."""
        where = f" AND {_OPEN}" if now else ""
        count = 0
        tables = [("invites", " AND workspace_id = %s")]
        if not own:
            tables.append(("password_resets", ""))
        # Revoking names the workspace; whoever holds a link needs none.
        with self._tx() if own else self._server_tx() as conn:
            for table, scope in tables:
                scope = scope if own else ""
                ws = (self._ws,) if scope else ()
                params = (value, invite_id, *ws, *((now,) if now else ()))
                count += conn.execute(
                    f"UPDATE {table} SET {column} = %s WHERE id = %s{scope}{where}", params
                ).rowcount
        return count == 1

    def consume(self, invite_id: str, now: str) -> bool:
        return self._mark("used_at", now, invite_id, now)

    def unconsume(self, invite_id: str) -> None:
        self._mark("used_at", None, invite_id, None)

    def pending(self, now: str) -> list[Invite]:
        with self._tx() as conn:
            rows = conn.execute(
                # Reset links are the server admin's, not the workspace's.
                f"{_INVITE} WHERE i.workspace_id = %s AND i.{_OPEN} ORDER BY i.created_at",
                (self._ws, now),
            ).fetchall()
        return [Invite(**row) for row in rows]

    def revoke(self, invite_id: str, now: str) -> bool:
        return self._mark("revoked_at", now, invite_id, now, own=True)


class PgMemberRepo(_Repo):
    def roles(
        self, board_id: str, user_id: str
    ) -> tuple[BoardRole | None, ShareRole | None] | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT m.role, b.everyone_role FROM boards b"
                " LEFT JOIN board_members m ON m.board_id = b.id AND m.user_id = %s"
                f" WHERE b.id = %s AND {_ALIVE}",
                (user_id, board_id),
            ).fetchone()
        return (row["role"], row["everyone_role"]) if row else None

    def role(self, board_id: str, user_id: str) -> BoardRole | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT m.role FROM board_members m JOIN boards b ON b.id = m.board_id"
                f" WHERE m.board_id = %s AND m.user_id = %s AND {_ALIVE}",
                (board_id, user_id),
            ).fetchone()
        return row["role"] if row else None

    def members(self, board_id: str) -> list[Member]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT u.id, u.username, u.name, m.role FROM board_members m"
                " JOIN boards b ON b.id = m.board_id JOIN users u ON u.id = m.user_id"
                f" WHERE m.board_id = %s AND {_ALIVE}"
                " ORDER BY m.role = 'owner' DESC, lower(u.name)",
                (board_id,),
            ).fetchall()
        return [
            Member(
                user=MemberUser(id=row["id"], username=row["username"], name=row["name"]),
                role=row["role"],
            )
            for row in rows
        ]

    def everyone(self, board_id: str) -> ShareRole | None:
        with self._tx() as conn:
            row = conn.execute(
                f"SELECT everyone_role FROM boards b WHERE id = %s AND {_ALIVE}", (board_id,)
            ).fetchone()
        return row["everyone_role"] if row else None

    def set_role(self, board_id: str, user_id: str, role: BoardRole) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO board_members (workspace_id, board_id, user_id, role)"
                f" SELECT %s, id, %s, %s FROM boards b WHERE id = %s AND {_ALIVE}"
                " ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role",
                (self._ws, user_id, role, board_id),
            )

    def remove(self, board_id: str, user_id: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "DELETE FROM board_members m USING boards b WHERE b.id = m.board_id"
                f" AND m.board_id = %s AND m.user_id = %s AND {_ALIVE}",
                (board_id, user_id),
            )

    def set_everyone(self, board_id: str, role: ShareRole | None) -> None:
        with self._tx() as conn:
            conn.execute(
                f"UPDATE boards b SET everyone_role = %s WHERE id = %s AND {_ALIVE}",
                (role, board_id),
            )

    def transfer(self, board_id: str, user_id: str) -> None:
        with self._tx() as conn:
            if not conn.execute(
                f"SELECT 1 FROM boards b WHERE id = %s AND {_ALIVE}", (board_id,)
            ).fetchone():
                return
            conn.execute(
                "UPDATE board_members SET role = 'editor' WHERE board_id = %s AND role = 'owner'",
                (board_id,),
            )
            conn.execute(
                "INSERT INTO board_members (workspace_id, board_id, user_id, role)"
                " VALUES (%s, %s, %s, 'owner')"
                " ON CONFLICT (board_id, user_id) DO UPDATE SET role = 'owner'",
                (self._ws, board_id, user_id),
            )

    def adopt_orphans(self, owner_id: str) -> None:
        with self._tx() as conn:
            conn.execute(
                "INSERT INTO board_members (workspace_id, board_id, user_id, role)"
                " SELECT b.workspace_id, b.id, %s, 'owner' FROM boards b WHERE NOT EXISTS"
                " (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.role = 'owner')",
                (owner_id,),
            )
            # An install that already had its welcome board does not get a second one.
            conn.execute(
                "UPDATE users SET welcomed_at = created_at WHERE id = %s AND welcomed_at IS NULL"
                " AND EXISTS (SELECT 1 FROM settings WHERE key = 'welcome_seeded')",
                (owner_id,),
            )


_STORED = "SELECT id, width, height, color, moving FROM files WHERE sha256 = %s"


class PgFileStore(_Limited):
    def find(self, sha256: str) -> StoredFile | None:
        with self._tx() as conn:
            row = conn.execute(_STORED, (sha256,)).fetchone()
        return StoredFile(**row) if row else None

    def add(self, sha256: str, picture: Picture, size: int, uploaded_by: str) -> StoredFile:
        file_id = uuid.uuid4().hex
        room = self._rooms.limit(self._ws, "bytes")
        with self._tx() as conn:
            if room.most is not None:
                # Two uploads at once must not both fit into the same room.
                _lock_workspace(conn, self._ws)
                found = conn.execute(_STORED, (sha256,)).fetchone()
                if found:
                    return StoredFile(**found)
                room.check(lambda: _bytes_in(conn), size)
            row = conn.execute(
                "INSERT INTO files (workspace_id, id, sha256, mime, width, height, color, moving,"
                " size, uploaded_by, data, motion)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
                " ON CONFLICT (workspace_id, sha256) DO NOTHING RETURNING id",
                (
                    self._ws,
                    file_id,
                    sha256,
                    picture.mime,
                    picture.width,
                    picture.height,
                    picture.color,
                    picture.moving,
                    size,
                    uploaded_by,
                    picture.data,
                    picture.motion,
                ),
            ).fetchone()
            if row is not None:
                conn.cursor().executemany(
                    "INSERT INTO file_copies (workspace_id, file_id, width, data)"
                    " VALUES (%s, %s, %s, %s)",
                    [(self._ws, file_id, width, data) for width, data in picture.copies.items()],
                )
        if row is None:
            found = self.find(sha256)
            assert found is not None
            return found
        return StoredFile(file_id, picture.width, picture.height, picture.color, picture.moving)

    def link(self, board_id: str, file_id: str) -> bool:
        with self._tx() as conn:
            # The lock holds the cleanup off until the file is marked used again.
            row = conn.execute(
                "SELECT unused_since FROM files WHERE id = %s FOR KEY SHARE", (file_id,)
            ).fetchone()
            if row is None:
                return False
            if row["unused_since"] is not None:
                conn.execute("UPDATE files SET unused_since = NULL WHERE id = %s", (file_id,))
            conn.execute(
                "INSERT INTO board_files (workspace_id, board_id, file_id) VALUES (%s, %s, %s)"
                " ON CONFLICT DO NOTHING",
                (self._ws, board_id, file_id),
            )
        return True

    def get(self, board_id: str, file_id: str, width: int | None, moving: bool) -> Served | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT f.mime, f.moving, f.motion IS NOT NULL AS has_motion FROM files f"
                " JOIN board_files l ON l.file_id = f.id AND l.board_id = %s WHERE f.id = %s",
                (board_id, file_id),
            ).fetchone()
            if row is None:
                return None
            if moving and row["has_motion"]:
                motion = conn.execute("SELECT motion FROM files WHERE id = %s", (file_id,))
                return Served(bytes(motion.fetchone()["motion"]), "image/webp")
            if width is not None and not (moving and row["moving"]):
                # The narrowest copy wide enough, else the widest, which a picture drawn still
                # falls back to.
                copy = conn.execute(
                    "SELECT data, width >= %s AS enough FROM file_copies WHERE file_id = %s"
                    " ORDER BY width >= %s DESC,"
                    " CASE WHEN width >= %s THEN width ELSE -width END LIMIT 1",
                    (width, file_id, width, width),
                ).fetchone()
                if copy and (copy["enough"] or row["moving"]):
                    return Served(bytes(copy["data"]), "image/webp")
            data = conn.execute("SELECT data FROM files WHERE id = %s", (file_id,)).fetchone()
        return Served(bytes(data["data"]), row["mime"])


_PACK = (
    "SELECT s.id, s.name, f.id AS file_id, f.width, f.height, f.color, f.moving"
    " FROM stickers s JOIN files f ON f.id = s.file_id"
)


def _pack_sticker(row: dict) -> PackSticker:
    file = StoredFile(row["file_id"], row["width"], row["height"], row["color"], row["moving"])
    return PackSticker(row["id"], row["name"], file)


class PgStickerPack(_Repo):
    def list(self) -> list[PackSticker]:
        with self._tx() as conn:
            rows = conn.execute(_PACK + " ORDER BY s.created_at DESC, s.id").fetchall()
        return [_pack_sticker(row) for row in rows]

    def get(self, sticker_id: str) -> PackSticker | None:
        with self._tx() as conn:
            row = conn.execute(_PACK + " WHERE s.id = %s", (sticker_id,)).fetchone()
        return _pack_sticker(row) if row else None

    def add(self, file_id: str, name: str, created_by: str, limit: int) -> PackSticker | None:
        with self._tx() as conn:
            # Two saves at once must not both pass the limit.
            _lock_workspace(conn, self._ws)
            found = conn.execute(_PACK + " WHERE s.file_id = %s", (file_id,)).fetchone()
            if found:
                return _pack_sticker(found)
            # Marked used at once: the cleanup may have counted it unused a while ago.
            if (
                conn.execute(
                    "UPDATE files SET unused_since = NULL WHERE id = %s RETURNING id", (file_id,)
                ).fetchone()
                is None
            ):
                raise NotFound("picture not found")
            if conn.execute("SELECT count(*) AS n FROM stickers").fetchone()["n"] >= limit:
                return None
            sticker_id = uuid.uuid4().hex
            conn.execute(
                "INSERT INTO stickers (workspace_id, id, file_id, name, created_by)"
                " VALUES (%s, %s, %s, %s, %s)",
                (self._ws, sticker_id, file_id, name, created_by),
            )
            row = conn.execute(_PACK + " WHERE s.id = %s", (sticker_id,)).fetchone()
        return _pack_sticker(row)

    def remove(self, sticker_id: str) -> bool:
        with self._tx() as conn:
            gone = conn.execute("DELETE FROM stickers WHERE id = %s", (sticker_id,)).rowcount
        return gone > 0

    def picture(self, sticker_id: str, width: int | None, moving: bool) -> Served | None:
        with self._tx() as conn:
            row = conn.execute(
                "SELECT f.id, f.mime, f.moving, f.motion IS NOT NULL AS has_motion"
                " FROM stickers s JOIN files f ON f.id = s.file_id WHERE s.id = %s",
                (sticker_id,),
            ).fetchone()
            if row is None:
                return None
            if moving and row["moving"]:
                # A light animated WebP plays as it is; a GIF from its animated copy.
                column = "motion" if row["has_motion"] else "data"
                kind = "image/webp" if row["has_motion"] else row["mime"]
                played = conn.execute(
                    f"SELECT {column} AS b FROM files WHERE id = %s", (row["id"],)
                )
                return Served(bytes(played.fetchone()["b"]), kind)
            # The narrowest copy wide enough, else the widest; a small still picture has none.
            copy = conn.execute(
                "SELECT data FROM file_copies WHERE file_id = %s"
                " ORDER BY width >= %s DESC, CASE WHEN width >= %s THEN width ELSE -width END"
                " LIMIT 1",
                (row["id"], width or 0, width or 0),
            ).fetchone()
            if copy:
                return Served(bytes(copy["data"]), "image/webp")
            data = conn.execute("SELECT data FROM files WHERE id = %s", (row["id"],)).fetchone()
        return Served(bytes(data["data"]), row["mime"])


def _index_files(conn: psycopg.Connection, ws: str, board_id: str, doc: BoardDoc) -> None:
    """Lets the board serve the pictures its saved document shows; only ever adds."""
    files = image_files(doc)
    if files:
        conn.execute(
            "UPDATE files SET unused_since = NULL WHERE id = ANY(%s) AND unused_since IS NOT NULL",
            (list(files),),
        )
        conn.execute(
            "INSERT INTO board_files (workspace_id, board_id, file_id)"
            " SELECT %s, %s, id FROM files WHERE id = ANY(%s) ON CONFLICT DO NOTHING",
            (ws, board_id, list(files)),
        )


# Files a saved board shows, in the trash too, and files a sticker pack holds. A document
# without a list of nodes, copied in from an old file, shows nothing and must not stop the job.
# Pictures in saved copies stay as long as the copies (spec 055).
_USED_FILES = (
    "SELECT n -> 'data' ->> 'file' AS id FROM (SELECT doc FROM boards"
    " UNION ALL SELECT doc FROM board_copies) b, jsonb_array_elements(CASE"
    " WHEN jsonb_typeof(b.doc -> 'nodes') = 'array' THEN b.doc -> 'nodes' ELSE '[]' END) n"
    " WHERE n -> 'data' ->> 'file' IS NOT NULL UNION SELECT file_id FROM stickers"
)


class PgUnusedFiles(_Repo):
    def clean(self, now: str, before: str) -> int:
        with self._db.jobs() as conn:
            conn.execute(
                f"WITH used AS ({_USED_FILES}) UPDATE files f"
                " SET unused_since = CASE WHEN f.id IN (SELECT id FROM used) THEN NULL"
                " ELSE %s::timestamptz END"
                " WHERE (f.unused_since IS NULL) = (f.id NOT IN (SELECT id FROM used))",
                (now,),
            )
        with self._db.jobs() as conn:
            # Counted again: a board saved since the first step may show the file once more.
            return conn.execute(
                f"WITH used AS ({_USED_FILES}) DELETE FROM files"
                " WHERE unused_since <= %s AND id NOT IN (SELECT id FROM used)",
                (before,),
            ).rowcount


# The names main.py builds the app from, the same in both adapters until SQLite goes.
BoardRepo = PgBoardRepo
FolderRepo = PgFolderRepo
SnapshotRepo = PgSnapshotRepo
CredentialRepo = PgCredentialRepo
SettingsRepo = PgSettingsRepo
ServerSettingsRepo = PgServerSettingsRepo
PlanningTypeRepo = PgPlanningTypeRepo
PlanningFieldRepo = PgPlanningFieldRepo
PlanningStageRepo = PgPlanningStageRepo
ReminderRepo = PgReminderRepo
PlanningViewRepo = PgPlanningViewRepo
PlanningPeopleRepo = PgPlanningPeopleRepo
UsageCounts = PgUsageCounts
UserRepo = PgUserRepo
DayRepo = PgDayRepo
OwnTaskRepo = PgOwnTaskRepo
DemoStatusRepo = PgDemoStatusRepo
Attempts = PgAttempts
KnownBrowsers = PgKnownBrowsers
PrefixChoiceRepo = PgPrefixChoiceRepo
SessionRepo = PgSessionRepo
FlowRepo = PgFlowRepo
IdentityRepo = PgIdentityRepo
ApiKeyRepo = PgApiKeyRepo
WebhookRepo = PgWebhookRepo
ApiElementRepo = PgApiElementRepo
BoardCopies = PgBoardCopies
InviteRepo = PgInviteRepo
MemberRepo = PgMemberRepo
Workspaces = PgWorkspaces
FileStore = PgFileStore
RoomUse = PgRoomUse
UnusedFiles = PgUnusedFiles
StickerPack = PgStickerPack


_ROUND = (
    "SELECT id, board_id, name, votes, stack, anonymous, elements, texts, started_by,"
    " started_at, ends_at, ended_at FROM vote_rounds"
)


def _vote_round(row: dict) -> Round:
    return Round(
        **{**row, "elements": json.loads(row["elements"]), "texts": json.loads(row["texts"])}
    )


class PgVoteRepo(_Repo):
    def running(self, board_id: str) -> Round | None:
        with self._tx() as conn:
            row = conn.execute(
                _ROUND + " WHERE board_id = %s AND ended_at IS NULL", (board_id,)
            ).fetchone()
        return _vote_round(row) if row else None

    def get(self, board_id: str, round_id: str) -> Round | None:
        with self._tx() as conn:
            row = conn.execute(
                _ROUND + " WHERE board_id = %s AND id = %s", (board_id, round_id)
            ).fetchone()
        return _vote_round(row) if row else None

    def add(self, round_: Round) -> bool:
        try:
            with self._tx() as conn:
                conn.execute(
                    "INSERT INTO vote_rounds (workspace_id, id, board_id, name, votes, stack,"
                    " anonymous, elements, started_by, started_at, ends_at)"
                    " VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s)",
                    (
                        self._ws,
                        round_.id,
                        round_.board_id,
                        round_.name,
                        round_.votes,
                        round_.stack,
                        round_.anonymous,
                        json.dumps(round_.elements),
                        round_.started_by,
                        round_.started_at,
                        round_.ends_at,
                    ),
                )
        except UniqueViolation:
            return False
        return True

    def past(self, board_id: str, limit: int) -> list[Round]:
        with self._tx() as conn:
            rows = conn.execute(
                _ROUND + " WHERE board_id = %s AND ended_at IS NOT NULL"
                " ORDER BY started_at DESC, id LIMIT %s",
                (board_id, limit),
            ).fetchall()
        return [_vote_round(row) for row in rows]

    def people(self, round_id: str) -> list[Participant]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT person_id, done FROM vote_people WHERE round_id = %s ORDER BY person_id",
                (round_id,),
            ).fetchall()
        return [Participant(row["person_id"], row["done"]) for row in rows]

    def ballots(self, round_id: str) -> list[Ballot]:
        with self._tx() as conn:
            rows = conn.execute(
                "SELECT person_id, element_id, count FROM vote_ballots WHERE round_id = %s"
                " ORDER BY person_id, element_id",
                (round_id,),
            ).fetchall()
        return [Ballot(row["person_id"], row["element_id"], row["count"]) for row in rows]

    def _join(self, conn: psycopg.Connection, round_id: str, person_id: str) -> None:
        conn.execute(
            "INSERT INTO vote_people (workspace_id, round_id, person_id) VALUES (%s, %s, %s)"
            " ON CONFLICT DO NOTHING",
            (self._ws, round_id, person_id),
        )

    def join(self, round_id: str, person_id: str) -> None:
        with self._tx() as conn:
            self._join(conn, round_id, person_id)

    def set_done(self, round_id: str, person_id: str, done: bool) -> None:
        with self._tx() as conn:
            conn.execute(
                "UPDATE vote_people SET done = %s WHERE round_id = %s AND person_id = %s",
                (done, round_id, person_id),
            )

    def cast(
        self,
        round_id: str,
        person_id: str,
        change: Callable[[dict[str, int]], dict[str, int]],
    ) -> dict[str, int]:
        with self._tx() as conn:
            # Shared: votes go on side by side, and an end waits for them or comes first.
            open_ = conn.execute(
                "SELECT ended_at IS NULL AS open FROM vote_rounds WHERE id = %s FOR SHARE",
                (round_id,),
            ).fetchone()
            if not open_ or not open_["open"]:
                raise VoteClosed("This vote has ended.")
            self._join(conn, round_id, person_id)
            # The person's row is the lock: their clicks take turns, other people's do not wait.
            conn.execute(
                "SELECT 1 FROM vote_people WHERE round_id = %s AND person_id = %s FOR UPDATE",
                (round_id, person_id),
            )
            rows = conn.execute(
                "SELECT element_id, count FROM vote_ballots WHERE round_id = %s AND person_id = %s",
                (round_id, person_id),
            ).fetchall()
            mine = {row["element_id"]: row["count"] for row in rows}
            after = change(mine)
            for element in mine.keys() - after.keys():
                conn.execute(
                    "DELETE FROM vote_ballots"
                    " WHERE round_id = %s AND person_id = %s AND element_id = %s",
                    (round_id, person_id, element),
                )
            for element, count in after.items():
                if mine.get(element) != count:
                    conn.execute(
                        "INSERT INTO vote_ballots"
                        " (workspace_id, round_id, person_id, element_id, count)"
                        " VALUES (%s, %s, %s, %s, %s) ON CONFLICT (round_id, person_id,"
                        " element_id) DO UPDATE SET count = EXCLUDED.count",
                        (self._ws, round_id, person_id, element, count),
                    )
        return after

    def extend(self, round_id: str, now: str) -> None:
        with self._tx() as conn:
            # In the database, so two extensions at once add two minutes.
            conn.execute(
                "UPDATE vote_rounds SET ends_at = GREATEST(ends_at, %s::timestamptz)"
                " + interval '1 minute'"
                " WHERE id = %s AND ended_at IS NULL AND ends_at IS NOT NULL",
                (now, round_id),
            )

    def end(
        self, round_id: str, ended_at: str, texts: dict[str, str], deadline: str | None = None
    ) -> bool:
        # An end by the timer holds only while the deadline is the one it saw pass.
        when = " AND date_trunc('second', ends_at) = %s" if deadline else ""
        with self._tx() as conn:
            row = conn.execute(
                "UPDATE vote_rounds SET ended_at = %s, texts = %s::jsonb"
                " WHERE id = %s AND ended_at IS NULL" + when + " RETURNING id",
                (ended_at, json.dumps(texts), round_id, *([deadline] if deadline else [])),
            ).fetchone()
        return row is not None

    def rename(self, round_id: str, name: str) -> None:
        with self._tx() as conn:
            conn.execute("UPDATE vote_rounds SET name = %s WHERE id = %s", (name, round_id))

    def delete(self, round_id: str) -> None:
        with self._tx() as conn:
            conn.execute("DELETE FROM vote_rounds WHERE id = %s", (round_id,))


VoteRepo = PgVoteRepo
