# Plan: Server extensions

## Checked first

- `PasswordGate` lets through only a signed-in person for an address it does not know, and API keys and webhooks have addresses of their own. `/api/ext/` needs no change there.
- `kind_of` decides by the first word after `/api/`. `ext` joins the words that need no workspace, so `/api/w/<id>/ext/…` answers `404` by itself.
- `tiko_owner` owns the database and may create roles, both in compose and in the guide's steps for a server of one's own. It can make the schema and the role.
- The image starts with `uv run --no-sync`, so a package installed on top stays.
- **Restore**: the guide empties only the schema `public`. With an extension its schema would stay, and `pg_restore --exit-on-error` would stop at it. The way back after a failed update does the same in `updater.py`. See Restore below.
- **Update now** asks the repository of the running image for the new version. An image of one's own either has that version, or the pull fails before anything is stopped.
- **Error reports** keep the names of modules and functions. Those of an extension are not tiko's to send.

## How it works

- **`app/extensions.py`** holds the contract's types and nothing that imports FastAPI at run time beyond the router's type. Loading and the host are in **`app/extending.py`**, called from `create_app`. The domain knows of neither.
- **`create_app`** takes `extensions` like its other test seams: `None` looks for entry points, tests pass their own.
- **Order**: entry points are found and their import, name and contract checked before the database is opened, so a refused extension changes nothing. Then tiko's migrations, the SQLite copy and the steps that follow it, as today; then the extensions' migrations and `start`, after the services they ask exist; then their routers, after tiko's.
- **The role** is made by `Database.allow_extensions`, called only when an extension is loaded, and not by a migration: a server without extensions does not change, whatever its owner may do. It creates `tiko_ext` without login, lets the owner switch to it, and grants `USAGE` on `public` and `REFERENCES (id)` on `users` and `workspaces`. `_refuse_bypass` checks it like the other two. When the owner may not create or grant roles, the start is refused with the statements a database admin has to run.
- **Extension migrations** run on a connection of their own under the same advisory lock. The owner creates the schema for `tiko_ext`; the list table and the files are made as `tiko_ext`, with `search_path` set to the schema. Before each file's transaction ends, a query over `pg_constraint` looks for foreign keys to `public` without `CASCADE` or `SET NULL`, so a file that breaks the rule leaves nothing.
- **Transactions** use a third pool of two connections as `tiko_ext`, opened only when an extension is loaded. Whatever an extension leaves behind on a connection stays away from tiko's requests, and a slow one does not take theirs. `search_path` is set for the transaction.
- **Jobs** run beside housekeeping in process 0, and are cancelled the same way.
- **Error reports** drop an event when one of its frames is in a package of an extension.

## Restore

The guide's step 3 makes the database anew instead of emptying `public`, which leaves no schema behind and says nothing about extensions. `updater.py` has to stay in one transaction, so it drops every schema whose name starts with `ext_` in the same transaction as `public` when it puts the saved database back.

## Tests

- `notes` is a package in `backend/tests/extensions/notes`, passed to `create_app`. One test finds it by a made-up `entry_points.txt` on `sys.path`; SC-004 covers a real install.
- Broken forms of it are made in the tests: one for each reason in the contract.
- The suite connects as a superuser, which hides missing rights. One test migrates, writes and cascades on a database of its own, whose owner is made like `tiko_owner` in compose.
- Tests that look for schemas or leave broken ones use databases of their own, as the suite empties only `public`.
- The role: read and change every table of `public`, taken from `pg_tables` (SC-002).
- The walks over all routes run with `notes` as well (SC-001).
- SC-004 and the restore are done once by hand on a stand with made-up data, with the output in the PR.

## Considered and left out

- **An environment variable with a module name**: one more thing to keep in step with the image. Installing the package already says it.
- **A folder with Python files**: whoever can write into a volume could run code in the server.
- **A separate service behind the proxy**: it would need its own sign-in, its own database access and another container to run.
- **Extensions' tables in `public` with a prefix**: nothing would keep them from tiko's tables or from its numbers.
- **A role for each extension**: more roles on a server that other databases share, against a mistake nobody has made yet.

## Agents

Nothing a person does with a board changes, so API v1 and MCP stay as they are. Routes of extensions are closed to API keys by design.

## Risks

- **The contract is a promise.** It is kept small, has a number, and stays out of the guide until something real uses it.
- **A dump with an extension's tables** restores only where the role exists. On a new machine the image with the extension has to start once before the restore; the contract says so.
- **Going back** to the version before leaves the role and the schemas, which it ignores.
- **Two more connections per process** with an extension loaded; the contract says so, as the guide does not describe extensions.
