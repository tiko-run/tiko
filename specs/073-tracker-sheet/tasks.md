---
description: "Task list for the tracker support sheet"
---

# Tasks: A support sheet for every tracker

**Input**: [spec.md](spec.md), [plan.md](plan.md)

One branch, `feat/tracker-sheet`, one PR.

## Phase 1: Step `tracker-sheet`

- [x] T001 File the "not yet" issues and put their numbers into the sheet
- [x] T002 `domain/support.py` with its checks and tests
- [x] T003 `Source` without defaults and with a sheet for each of the five sources; `search` and `prefixes` gone, their readers moved
- [x] T004 `JiraChoices` port for the two Jira settings lists
- [x] T005 Guards: every tracker method and `Task` field is assigned; no adapter imports in `api/` and `domain/`; both tested on made-up code
- [x] T006 Proof: `make openapi` changes nothing, `make check` green

- [x] T006a After the EGM review: `DemoTasks` in the guard, one source by titles, reasons people can read

## Phase 2: Step `tracker-contract`

- [ ] T007 `clock` in `create_app`; `Bench` base and the demo bench, core scenarios running on it
- [ ] T008 [P] Jira Data Center and Cloud benches; labels, requested fields only, agreed queries and a second Cloud login in the fakes
- [ ] T009 [P] GitHub bench; a private repository for the guest scenario, a redirect test for its client
- [ ] T010 [P] Linear bench; relations, requested fields only, the agreed filter and access per key in the fake
- [ ] T011 [P] CalDAV bench; an attendee, a second user, error and rate limit answers in the fake
- [ ] T012 Capability scenarios, one per field of `Support`; the absent side for `NotYet` and `No`, tested on a made-up sheet too; every provider method is named by a port
- [ ] T013 Fix or file what the suite finds; remove tests it repeats
- [ ] T014 Proof: break one capability, one `NotYet`, one port and, per bench, one requested field by hand, show each fails, put them back

## Phase 3: Step `tracker-guide`

- [ ] T015 `make trackers`, the JSON and its freshness test
- [ ] T016 Table and checklist on the Task trackers page, seen in light and dark, at 390px and wide
- [ ] T017 Card tool tabs and prefix choices from the registry; the registry test
- [ ] T018 Card tool and Connections looked at in a browser, before and after
- [ ] T019 `make check`, `make smoke`, the web image builds, the reviewer subagent on the diff, PR
