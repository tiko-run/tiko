# Plan: Calendar and My day

## Slice 1 `calendar-module`

### Backend

- `domain/modules/calendar.py`: `CalendarContent` with `view`, `dueOnly`, `hideDone`, `off`; registered in `modules/__init__.py`. `tasks` are those added to the calendar itself and join the board's poll through `task_keys`; `plan` holds the days set here by task ref. No API change.

### Web

- `src/calendar/`: the component both places use. `grid.ts` (days, bars, "+N"), `groups.ts` (trackers and projects from keys), `Calendar.tsx`, `Week.tsx`, `DayList.tsx`, `ProjectFilter.tsx`. It gets tasks, settings and the open day as props and knows nothing of boards.
- `src/modules/calendar/`: the module. Settings go through `onChange`, so undo and live editing work as for any module. The open day sits in `place.ts`, outside React: a block out of sight unmounts, and the expanded view is a second copy.
- `BoardTasksContext`: the board's tasks once each, computed in `Canvas` only while a module with `boardTasks` is on the board. `boardRefs` is a string that stays equal during a drag, so moving elements does not redraw the calendar.
- `ModuleDef.viewerUse`: a viewer may click inside; what they change stays in `place.ts`.

### Docs

- Guide page `calendar.md`, DESIGN.md, CHANGELOG, brief.

## Slice 2 `calendar-long-views`

- `view` gains `quarter`, `half`, `year` on both sides. An older tab shows the module as unreadable until it reloads, as with any new value.
- Months side by side reuse `placeWeek`, clipped to their month. Year counts due days and draws no bars.

## Slice 3 `my-day`

- Contract first: `contracts/my-tasks.md`, one answer per tracker with its status and `more`.
- A port of its own, as `KnowsRelations`: `my_tasks(limit)`. Jira and Linear through their queries, GitHub a new request, CalDAV over the shown lists.
- The sheet reuses `Calendar` with settings in the browser. Architect review before the build: rate limits, back-off shared with the board's poll, demo visitors.

## Risks

- A month row on a 680px block has two or three lines; most busy days show "+N". The expanded view has room.
- Two people changing one calendar in the same moment: the last one wins, plan included, as with any module but the Gantt. Split it by task if people hit it.
