# Feature Specification: Move Gantt rows to another Gantt, and a row menu

**Feature Branch**: `feat/gantt-move-rows`

**Created**: 2026-12-23

**Status**: Approved by the owner at G2 on 2026-12-23.

**Input**: Issue #417: moving part of a plan to another Gantt means removing the rows and adding them again, which loses their stages, dates and links. And a request for a menu on a Gantt row.

## Why

- A quarter ends and an epic with five tasks did not make it. Today it is planned again from scratch in the next quarter's Gantt.
- Which fog does this clear: "what slipped, and where is it planned now?" The work moves between plans with everything the team decided about it.
- A row's actions are up to seven small icons that cover its title on hover. They have no words, and there is no room for one more.

## Decisions

### Moving

1. **Drag rows onto another Gantt on the same board.** While the pointer is over it, that Gantt opens the gap and shows the level, as it does for its own rows. The drop puts them there. A drop on the empty board works as today.
2. **"Move to…" in the row menu** lists the other Gantts on the board by title. The rows land at the end of the chosen plan, at the top level. This is the way from the expanded view and to a Gantt far away. With no other Gantt on the board the item is absent.
3. **The whole branch moves**, collapsed rows included, with stages, people, flags, done marks, field values and the links inside it. Several selected rows move together.
4. **Dates do not change.** When they fall outside the target plan, the plan widens to show them. When that would be longer than a Gantt may be, its range stays and the toast says so. No waiting rows are pushed in either plan.
5. **Links to rows that stay are removed**, since a line cannot join two plans. The toast says how many.
6. **Field values are kept.** A value whose column the target does not show appears once the column is added.
7. **A task is planned once per Gantt.** If the target already has one of the tasks, nothing moves and the toast names it. The same goes for a move that breaks the limits on rows, levels or links.
8. **One Undo returns everything** to both plans. The toast offers Undo too.
9. **A sorted or filtered target.** On a sorted Gantt the rows land at the end. When a filter hides them there, the toast says so.

### Row menu

10. **A "⋯" button on hover, and a right-click** on the row's label or its bar, open one menu:
    - Open in the tracker (task rows)
    - Add a task under
    - Bring along…, Follow tracker dates or Keep own dates (where they apply today)
    - Mark done or not done (rows tiko owns)
    - Duplicate (a branch with no tracker tasks, since a task is planned once)
    - Indent, Outdent
    - Move to…
    - Remove
11. **On hover only "Add a task under" and "⋯" stay.** The other icons move into the menu.
12. **On a selection of several rows** the menu offers what applies to all of them: Indent, Outdent, Move to… and Remove.
13. **Viewers and guests** get no menu.

### API and MCP

14. **`POST /boards/{id}/modules/{module}/move`** and the MCP tool `move_gantt_rows` take `rows`, `to` (the other Gantt), optional `parent` and `after` there, and `dry_run`. The answer has the rows as they stand in the target, and the links removed. The key must be allowed to change both Gantts, and tiko saves a copy of the board first, as for other plan changes.
15. **Row ids stay the same**, so an agent can go on using them. A row gets a new id only when the target already has that id, as after duplicating a Gantt; the answer then names both.

## Done when

- [ ] Domain tests: a branch arrives whole; outside links go and inside ones stay; the range widens; a planned task, a limit and a clash of ids behave as above; a refusal changes neither plan.
- [ ] The web app and the API give the same result on shared fixtures.
- [ ] Frontend tests: the menu per kind of row and for a selection; one Undo step for both plans.
- [ ] Two windows: a branch dragged from one Gantt to another shows up in both plans for the second person, and Undo returns it.
- [ ] `make check` and `make smoke` green; guide, API contract and `CHANGELOG.md` updated.

## Slices

1. `gantt-row-menu`: Decisions 10 to 13 without "Move to…".
2. `gantt-move-rows`: Decisions 1 to 9.
3. `gantt-move-api`: Decisions 14 and 15.

All three go in one PR.

## Out of scope

- Moving rows to a Gantt on another board.
- Copying rows instead of moving them.
- Shifting the dates during the move.
- Links between two Gantts.

## Known limits

- Two people who move the same row at the same moment to different Gantts leave it in both: each plan keeps its own rows, and nothing ties them together.
