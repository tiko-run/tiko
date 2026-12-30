---
description: "Task list for Calendar and My day"
---

# Tasks: Calendar and My day

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Slice `feat/calendar-module`

- [x] T001 [P] Backend: `calendar` content schema, registered, domain tests
- [x] T002 [P] Web: `grid.ts` and `groups.ts` with unit tests
- [x] T003 Web: the calendar with day, week and month, projects, no dates; component tests
- [x] T004 Web: the module, board tasks, viewer use, the open day per person
- [x] T005 DESIGN.md, guide page, CHANGELOG, brief
- [x] T006 Browser check on the stand: light and dark, expanded, narrow, viewer; controls keep their place

## Phase 2: Long views, in the same branch

- [x] T007 Quarter, half-year, year and own dates in the schema and the grid, unit tests
- [x] T008 The three views, drill-down to a month and a day; 500 tasks under 200 ms
- [x] T009 Guide, DESIGN.md, CHANGELOG

## Phase 3: Slice `feat/my-day`

- [x] T010 Contracts `my-tasks.md` and `my-day.md`, architect review
- [ ] T011 Port and adapters: Jira, Linear, GitHub, Todoist, CalDAV, demo; `Support.mine`; tests: two people, a server GitHub token without a personal one, a slow tracker next to a board refresh
- [ ] T012 Settings of My day per person and workspace
- [ ] T016 Prototype of the sheet in today's look, light and dark, shown to the owner
- [ ] T014 The sheet, `D`, layout and registry; a failing widget leaves the others
- [ ] T015 Numbers, needs attention, calendar, "Show on board"
- [ ] T013 Guide, shortcut list, DESIGN.md, CHANGELOG
