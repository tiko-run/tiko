# Feature Specification: Server extensions

**Feature Branch**: `feat/extension-point`, one slice

**Created**: 2027-01-01

**Status**: Scope approved on 2027-01-01; design on the same day.

**Input**: Let a separately installed Python package add routes and tables to the tiko server, without a change to tiko's code.

## Why

- Whoever runs tiko and needs a route or a table of their own has to fork it today, and merge every release by hand.
- A fork writes into tiko's tables and its numbered migrations. The next release can take the same number.
- People who use tiko see no change. A server without extensions works as it does now.

## Terms

- **Extension**: a Python package installed next to the server in its image. The server finds it at start.
- **Host**: the small set of functions tiko gives to an extension.

## Decisions

1. **Found by entry point.** The server looks for Python entry points in the group `tiko.extensions`. The name of the entry point is the name of the extension: lowercase letters, digits and `_`, starting with a letter. There is no folder to drop files into and no upload in the interface.
2. **A broken extension stops the start.** If it cannot be loaded, its migration fails or it was made for another version of the contract, the server does not start and the log names the extension and the reason. If it started anyway, the missing part could go unnoticed for weeks.
3. **The contract has a number.** An extension says which one it was made for. The number grows when a change would break extensions, not with each release.
4. **Routes live under `/api/ext/<name>/`.** They need a signed-in person, like the rest of the web API. API keys, webhooks and public links do not open them. An extension cannot add a route elsewhere or replace one of tiko's.
5. **These routes belong to no workspace.** They take no `/w/<id>` prefix, and storage has no workspace set. An extension that works with one gets its id in the request and asks the host whether the person is in it.
6. **Tables live in their own schema**, `ext_<name>`, with their own list of applied migrations. They are applied after tiko's, under the same lock. They may refer to `users(id)` and `workspaces(id)` and to no other table of tiko.
7. **The database keeps an extension out of tiko's tables.** Its queries run as a separate role that has no rights on them. What it needs to know about people and workspaces it asks the host.
8. **The host is small.** It tells who is asking and which workspaces a person is in with their role and ownership. It opens a transaction on the extension's own tables and runs a repeating job. More is added when something needs it.
9. **An extension is trusted code.** It runs inside the server process. The rules above catch mistakes but cannot stop a hostile package. Only whoever builds the image can install one.

## User Scenarios & Testing *(mandatory)*

The tests use a made-up extension, `notes`, which keeps one line of text per workspace. It lives in `backend/tests` and is not in the image.

### User Story 1 - A server without extensions (Priority: P1) 🎯

A team updates its server and notices nothing.

**Independent Test**: the existing tests, `make smoke` and an upgrade of a made-up server pass with no extension installed.

**Acceptance Scenarios**:

1. **Given** no extension, **When** anyone asks for an address under `/api/ext/`, **Then** a signed-in person gets `404` and anyone else `401`.
2. **Given** no extension, **Then** the database has no `ext_…` schema.

### User Story 2 - Add a route and a table (Priority: P1)

Dan runs tiko for his team. He installs `notes` in an image built on tiko's and restarts the server.

**Independent Test**: start the server with `notes` on an empty database and on one that already has data, then write and read a note.

**Acceptance Scenarios**:

1. **Given** `notes` is installed, **When** the server starts, **Then** its schema and tables are there and its routes answer.
2. **Given** several server processes that start together, **Then** each migration is applied once.
3. **Given** a member of Acme, **When** they ask for the note of Birch, **Then** `notes` can tell from the host that they are not in Birch.
4. **Given** someone signed out, or a request with an API key, **Then** the route answers `401` before the extension's code runs.
5. **Given** a workspace is deleted from the database, **Then** rows that refer to it with `ON DELETE CASCADE` go too.

### User Story 3 - Something is wrong with it (Priority: P2)

**Independent Test**: start the server with each broken form of `notes`, and read the log.

**Acceptance Scenarios**:

1. **Given** an extension that fails to import, has a wrong name or another contract number, or shares its name with another one, **Then** the server does not start and the log says which and why.
2. **Given** a migration that fails, **Then** nothing of that migration stays, and the next start tries it again.
3. **Given** a query of the extension on a table of tiko, **Then** the database refuses it.
4. **Given** an error inside a route, **Then** that request gets tiko's usual `500` and the server goes on.
5. **Given** an error inside a repeating job, **Then** it is logged and the job runs again at its next time.

### Edge Cases

- The extension is taken out: its schema stays and nothing reads it. Installed again, it goes on from its last migration.
- The server has several processes: a repeating job runs in one of them.
- `/api/w/<id>/ext/…` answers `404`, like every route that belongs to no workspace.
- The first admin who has not replaced the password cannot use these routes yet, like the rest.
- A demo visitor can reach them. The host says that the person is a visitor, and the extension decides.
- A backup of the database holds the extension's tables too.

## Requirements *(mandatory)*

- **FR-001**: The contract of the host and of an extension MUST be written in `contracts/` before the code.
- **FR-002**: Without extensions the server MUST open no more database connections than before and answer every existing route the same.
- **FR-003**: The new role MUST be checked at start like the two existing ones: no superuser, no `BYPASSRLS`, and it owns no table in `public`.
- **FR-004**: Errors an extension raises on purpose MUST have the shape of tiko's: `{"error": {"code", "message"}}`.
- **FR-005**: The log MUST name each loaded extension and its version at start.
- **FR-006**: The domain MUST NOT import anything of extensions. Loading them belongs to the assembly of the app.

- **FR-007**: Error reports MUST leave out errors that passed through an extension.
- **FR-008**: The guide's restore steps and the way back after a failed update MUST work for a database with an extension's tables.
- **FR-009**: An extension that cannot be loaded or was made for another contract MUST be refused before the database is changed.

## Success Criteria *(mandatory)*

- **SC-001**: All backend tests pass without an extension. Those that start the app and walk its routes pass with `notes` installed too.
- **SC-002**: A test tries to read and to change every table of the `public` schema as the extension's role. All attempts are refused. It takes the list from the database, so a new table is covered by itself.
- **SC-003**: Every case of User Story 3 has a test.
- **SC-004**: `notes` is installed and working in an image built `FROM` tiko's API image, with no file of tiko changed.

## Out of scope

- Extensions of the web app: screens, buttons, board elements.
- Hooks on tiko's events, and changing the answers of its routes.
- Creating, changing or deleting tiko's own data through the host.
- Installing from the interface, a catalog of extensions, turning one on and off while the server runs.
- A page in the guide. The contract stays in this folder until it has settled.
