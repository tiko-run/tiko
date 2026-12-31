# Tasks: Several workspaces for one account

## Slice 1: workspace-scope (US2)

- [x] T001 A test fixture with a person in two ordinary workspaces
- [x] T002 Storage without a default to fall back to; the methods that run without a workspace, and the test that lists them
- [x] T003 The prefix and the three kinds of routes; `workspaces` in `me`
- [x] T004 Readers, refresh pauses and `recheck_person` by workspace; the usage report
- [x] T005 The walk: ids of the other workspace, no workspace named, sockets, `/api/v1`, signed out, in no workspace (SC-001, SC-002)
- [x] T006 Upgrade of a made-up stack: counts, board and public links, an API key, a webhook (SC-004); `make check`, `make smoke`

## Slice 2: workspace-switch (US1)

- [x] T010 `join` into a second workspace, the invite's workspace, naming, the workspace of a board and of a public link
- [x] T011 `lib/workspace.ts` and `apiPath()` for everyone, with the test for addresses that go around it (SC-003)
- [x] T012 `/w/…`, board links across workspaces, Back and Forward, the last one used, "no such workspace"
- [x] T013 The switcher at the top of Home, the name in Settings, the invite page
- [x] T014 Lock, channel and recent inputs by workspace; US1.8 in a test
- [x] T015 Two workspaces in two tabs in a browser; light and dark, 390px and wide
- [x] T016 `DESIGN.md`; the guide, with "one workspace at a time" in `security.md`; `CHANGELOG.md` names only what a person can do today

## Slice 3: workspace-owner (US3)

- [ ] T020 The owner at start; the lock; handing over, leaving, removing, roles and disabling, with tests of two changes at once
- [ ] T021 "Owner" and "Make owner" in People, "Leave workspace" in Profile, who gets what before disabling an account
- [ ] T022 `DESIGN.md`; the guide, with "Hand tiko over" in `security.md`; `CHANGELOG.md`
