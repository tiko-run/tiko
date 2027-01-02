# Contract 1: an extension and its host

An extension imports everything from `app.extensions`. Other modules of `app` can change in any release.

## Installing

```dockerfile
FROM ghcr.io/tiko-run/tiko-api:<version>
COPY notes /src/notes
RUN uv pip install --python .venv/bin/python --no-deps /src/notes
```

`--no-deps` keeps the versions tiko was tested with. A library tiko does not have is installed by name.

```toml
# notes/pyproject.toml
[project.entry-points."tiko.extensions"]
notes = "notes:extension"
```

The entry point's name is the extension's name: `^[a-z][a-z0-9_]{0,30}$`. It is used in the address and in the schema.

## What an extension is

```python
from importlib.resources import files

from app.extensions import Extension, Host, Job, Started


def start(host: Host) -> Started:
    return Started(router=routes(host), jobs=[Job(name="purge", every_s=3600, run=lambda: purge(host))])


extension = Extension(contract=1, migrations=files("notes") / "migrations", start=start)
```

All three types take their fields by name only.

| Field | Meaning |
|---|---|
| `Extension.contract` | The contract it was made for. The server takes the numbers it knows, today `1`. |
| `Extension.migrations` | A folder of `*.sql` files, or `None`. |
| `Extension.start` | Called once in each server process, after the migrations of tiko and of the extension. |
| `Started.router` | A FastAPI `APIRouter` of ordinary HTTP routes written with `def`, or `None`. An `async def` route, a socket or a mounted app in it refuses the start: the host blocks while it waits for the database, and would stall the live boards. |
| `Started.jobs` | Repeating jobs, empty by default. |
| `Started.room` | How much fits in a workspace, or `None`; see below. |

## Routes

`GET /today` in the router of `notes` answers at `GET /api/ext/notes/today`.

- Before a route runs, the person is signed in and has replaced a first password. Otherwise the answer is today's `401 auth_required` or `403 password_change_required`.
- No workspace is set. The extension takes the id from the path, the query or the body and checks it with `host.places`. For a workspace the person is not in, it answers as for one that does not exist.
- `GET` changes nothing. The session cookie comes along when someone follows a link from another site.
- With several server processes, any of them may answer, so nothing can be kept in memory between requests.
- A refusal is `raise Refused(409, "note_locked", "Someone else is writing this note.")`, which answers `{"error": {"code": "note_locked", "message": "Someone else is writing this note."}}`. Invalid input and unexpected errors answer as in the rest of the API.

## Host

| | |
|---|---|
| `host.person(request) -> Who` | Who is asking: `id`, `name`, `server_admin`, `visitor` (a demo visitor who has not signed up). Also works as a FastAPI dependency. |
| `host.places(user_id) -> list[Place]` | The workspaces the person is in, by name: `id`, `name`, `role` (`admin` or `member`), `owner`. Read anew on each call. |
| `host.transaction()` | A context manager with a `psycopg` connection in one transaction. An exception rolls it back. |

`Who` and `Place` can gain fields. A host function that changes data of tiko, should one be added, does it in a transaction of its own, outside `host.transaction()`.

In a transaction:

- rows are dictionaries, a `timestamptz` comes back as ISO 8601 text in UTC and `jsonb` as its JSON text, as in the rest of tiko;
- names without a schema mean the extension's own schema;
- there is no `COMMIT`, `SET` or `SET ROLE` in the extension's code;
- each server process has two connections for all extensions, so nothing slow, such as a call over the network, belongs inside.

## Tables

- Files are named `001_init.sql`, `002_….sql` and are applied in order, each in its own transaction, once. A number used twice refuses the start. A released file is never changed.
- The schema is `ext_<name>`. The list of applied files is `ext_<name>.schema_migrations`.
- Migrations and queries run as the role `tiko_ext`. It can refer to `public.users (id)` and `public.workspaces (id)` in a foreign key, and can neither read nor change any table of tiko.
- Each such key needs `ON DELETE CASCADE`, or `ON DELETE SET NULL` on a column that may be empty. Without it tiko could not delete a person or a workspace, so the file is not applied and the start is refused.
- A key between two tables of the extension is not checked. When the one it points to goes with a person or a workspace, it needs a rule that lets the row go too.
- Index the column of such a key: tiko looks through it each time it deletes a person or a workspace.
- The role cannot run `CREATE EXTENSION`.
- All extensions of a server share the role. The schemas keep them from getting in each other's way by accident.

- A dump of the database holds these tables. On a new machine the image with the extension has to start once before the dump is loaded, so that the role is there.
- With an extension a server process keeps up to 8 connections to Postgres instead of 6; count them in `max_connections`.

## How much fits in a workspace

```python
from app.extensions import Action, Room


def room(workspace_id: str) -> Room:
    return Room(
        limits={"boards": 10, "bytes": 1024**3},
        message="Ask us for more.",
        action=Action(label="Contact us", url="https://example.com/more"),
    )
```

- One extension of a server at most gives `Started(room=room)`. It is a plain `def` that answers with one quick query and does not call `host.places` inside `host.transaction()`.
- `limits` is by kind: `boards`, those in the trash aside, and `bytes` of media with its copies. A kind that is missing or `None` has no limit, and one tiko does not count is passed over, so new kinds do not change the contract.
- tiko asks before it adds a board or a file and when Settings show what is taken, and once for the board a newcomer finds on Home, never when a board is opened or edited. Nothing is kept between questions, so a changed limit holds at once.
- Past a limit nothing is taken away; only adding is refused. tiko says the numbers itself, and admins of the workspace read `message` and see `action` next to them.
- With `TIKO_FILES_QUOTA_MB` set too, the smaller one holds.
- An error answers `500` and adds nothing.

## Jobs

`Job(name=…, every_s=…, run=…)` runs `run()`, a plain `def`, in a thread of the first server process, soon after the start and then `every_s` seconds after the last run ended. An error is logged and the next run comes as usual. A restart can interrupt a run, and two servers can overlap during an update, so a job must be safe to run again.

## When the start is refused

The process ends with one log line that names the extension and the reason: it cannot be imported, the name is wrong or taken twice, the contract is not known, a migration failed, a foreign key breaks the rules above, the role `tiko_ext` is missing, `start` raised, a job is `async def` or has no pause between its runs, or the router holds something else than `def` routes over HTTP. Import, name and contract are checked before any migration, those of tiko included.

## Changing this contract

Adding a field with a default or a function to the host keeps the number. Anything that can break an extension raises it, and `CHANGELOG.md` says so.
