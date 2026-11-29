---
description: "Task list for Gantt columns from tracker fields"
---

# Tasks: Gantt columns from tracker fields

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Slice `columns-10`

- [x] T001 10 columns per Gantt (backend and web)
- [x] T002 Archived fields out of the 50; Restore checks the cap with a reason
- [x] T003 Priority, Size and Team ordinary and archivable (migration 017), Team keeps its people's-teams filter
- [x] T004 Guide, CHANGELOG

## Phase 2: Slice `column-types`

- [x] T005 Field kind, type and options in storage, domain, Settings
- [x] T006 Number and list cells in the Gantt; type checks in the web app and Gantt writes
- [x] T007 `.tiko`, API v1, MCP and the OpenAPI contract; guide, CHANGELOG

## Phase 3: Slice `tracker-columns`

- [x] T008 Stand check (2026-11-29 on a Jira DC: ids the token cannot see are never sent; sprints read active and closed; the Advanced Roadmaps team comes with its title): unknown field ids, DC sprint string, Advanced Roadmaps team shape
- [x] T009 `KnowsFields` port, `Task.fields`, Jira DC and Cloud short types and renderers, ids in every read path
- [x] T010 Demo source fields
- [x] T011 Picker route and "From a tracker" in the column picker; read-only cells
- [x] T012 API v1, MCP `read_gantt`, `.tiko` tracker fields, guide, CHANGELOG

## Phase 4: Slice `tracker-filters`

- [x] T013 Filters and saved views on tracker columns, by item
