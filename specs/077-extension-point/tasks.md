# Tasks: Server extensions

- [x] T001 `Database.allow_extensions`: the role `tiko_ext`, its check, an owner who may not create roles, and the test over every table of `public` (SC-002)
- [x] T002 `app/extensions.py`: the types of the contract; `notes` in the tests
- [x] T003 Migrations of an extension: schema, list, lock, foreign keys; an owner like the one in compose; empty database, one with data, processes that start together
- [x] T004 Finding before the database is opened, the pool, the host, `/api/ext/`, `Refused`; no extension and US2 in tests
- [x] T005 Every refused start, with its log line (SC-003)
- [x] T006 Jobs in one process; errors in a job and in a route
- [x] T007 Error reports without extensions' code
- [x] T008 The walks with `notes` (SC-001); `make check`, `make smoke`
- [x] T009 `updater.py`: the way back with an extension's schema, with a test; the guide: the restore command; the contract: connections, a dump on a new machine
- [x] T010 By hand: an image `FROM` tiko's with `notes` (SC-004), an upgrade of a made-up server, a dump and its restore, a failed "Update now" and its way back
