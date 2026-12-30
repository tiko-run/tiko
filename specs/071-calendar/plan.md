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

- `view` gains `quarter`, `half`, `year` and `custom` with `range`, on both sides. `periodOf` turns any view and day into the days shown; the arrows open the day before or after them.
- `Months.tsx`: months side by side, each week cut at its month by `placeWeek`. Up to four months have titled bars, up to six stripes, more a tint per day.
- `CalendarControls.tsx`: view and dates in the selection bar and the expanded header.

## Slice 3 `my-day`

Contracts: [my-day.md](contracts/my-day.md) (widgets, layout, settings), [my-tasks.md](contracts/my-tasks.md) (tasks per tracker).

### Backend

- Port `KnowsMine.my_tasks(limit)` and `Support.mine`; Jira, Linear and Todoist through their queries, GitHub a new request, CalDAV over the shown lists, demo.
- `domain/my_tasks.py`: a service of its own with its memory, errors and pause per person, tracker and token. It never takes the lock of `RefreshService`, which is held while trackers are asked.
- `person_day` table: person, workspace, settings as `jsonb`; row-level security as for stars; deleted with the membership.

### Web

- `src/day/`: the sheet, the layout, the registry, the queries. `src/day/widgets/`: numbers, attention, calendar.
- The calendar stays on tasks. A second kind comes with the feature that needs it: items are never stored, and `placeWeek` reads only their days.
- `BoardSourcesContext` is provided by My day itself, for the marks of trackers.
- Settings are read with the page's first data, not when My day opens, so it never flashes the defaults; a change shows at once and is sent a moment later. The open day sits outside React, as the module's `place.ts`.
- The sheet moves by a transition and not keyframes, so it can turn back halfway; transform and opacity only.
- `D` is bound with its own guard: the shared one ignores keys while a sheet is open.
- `ReminderRow` and the reminder list of Home are used as they are.

## Risks

- A month row on a 680px block has two or three lines; most busy days show "+N". The expanded view has room.
- Two people changing one calendar in the same moment: the last one wins, plan included, as with any module but the Gantt. Split it by task if people hit it.
