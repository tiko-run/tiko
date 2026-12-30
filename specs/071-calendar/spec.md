# Feature Specification: Calendar and My day

**Feature Branch**: `feat/calendar-module` (slices 1 and 2), `feat/my-day`

**Created**: 2026-12-28

**Status**: Approved at G1 on 2026-12-28.

**Input**: Managers want the dates of their tasks in one calendar, whatever tracker each task lives in: on the board as a module, and in a personal panel that opens from any board and says how things stand.

## Why

- Dates sit in several trackers, and each one shows only its own. "What is due this week?" takes a tab per tracker and a sum in the head.
- A Gantt answers how a plan is built. It does not answer what lands on Thursday, and somebody has to put the rows into it.
- Which fog does this clear: what is due and when across every tracker, and what already slipped.

## Terms

- **Calendar**: one component that draws tasks on days. It is used in two places.
- **Calendar module**: the calendar as a block on a board, next to Gantt.
- **My day**: a personal panel over any board, made of widgets. The first three are numbers, what needs attention, and the same calendar.
- **Widget**: one block of My day, which draws itself and has its own settings.
- **Dated task**: a task with a start, a due date or both (spec 041).

## Decisions

1. **One calendar, two places.** The module and My day draw the same component. They differ in which tasks they get and where their settings are kept.
2. **The module shows the tasks of its board**: its task cards and the task rows of its Gantts, each task once. A card put on the board appears in the calendar by itself if its task is dated. A click on a day adds tasks by key, link or query without a card, up to 500: they start on that day and last until their due date in the tracker, or that one day when it is earlier or missing. They are kept with that calendar alone, so another one on the board does not show them, and removed from their mini-card. Everyone on the board gets the same set of tasks, each read with the person's own tracker access, as on cards.
3. **My day shows the person's own open tasks** from every tracker they connected, on any board or none. Nobody else sees it.
4. **Dates come from the tracker until somebody moves the task here**. A task is dragged to other days, or stretched by either end. Those days are a plan kept with this calendar, the same for everyone on the board, and are never written to the tracker, as in a Gantt. A task whose plan differs from its tracker's dates has a dashed amber outline, its mini-card shows both, and "Tracker dates" takes the plan off. Overdue is judged by the tracker's due date, so a plan never hides a missed one. Esc cancels a drag; undo takes a drop back. The mini-card has both days as fields, for people without a pointer. Plan dates of a Gantt stay in the Gantt. A task with both dates is a bar from start to due. With a due date only it sits on that day; with a start only it sits on the start day with an open right edge.
5. **Six views and own dates**: day, week, month, quarter, half-year, year, or any span of up to a year, typed or picked as 2, 4 or 6 weeks from this one. Weeks start on Monday. Up to nine weeks of own dates are drawn as weeks, longer ones as months side by side; the arrows move by the same length. A click on a month's name opens the month, one on a date the day, and Back returns.
   - Day: a list in groups: due this day, overdue (today only), starts this day, in between.
   - Week, month, quarter: bars with titles.
   - Half-year: thin bars without titles, the title on hover.
   - Year: no bars. Each day is tinted by how many tasks are due, and a click opens the day.
   - The view and the dates are picked in the selection bar, as in a Gantt. A viewer has no selection bar and gets the view menu and the dates inside the calendar.
6. **From start to due, or the due day alone.** Long tasks fill every week they cross; "Only on the due day", under "Projects", leaves each task on its due day.
7. **Overdue is never hidden.** When a day has more tasks than fit, overdue ones take the first places, then those that end soonest, and the rest are behind "+N", which opens the day.
8. **Trackers and projects can be switched off.** A list under "Projects" shows each tracker with its projects and how many tasks each has. A project is what the key already says: a Jira project, a GitHub repository, a Linear team. CalDAV is one line without its lists: what is switched off is saved on a shared board, and the name of a personal list must not end up there. Done tasks have a switch of their own.
9. **Tasks without dates are offered where a day is picked**. The form that opens on a day lists them under the field, and one click puts a task on that day. There is no separate list. "Projects" says how many tasks are not shown for want of dates.
10. **Settings and position.** The view, own dates, "Only on the due day" and what is switched off are saved with the module for everyone and go through undo. Which day, week or month is open belongs to each person and is not saved, and so does a day or a month opened by a click: it covers the kept view until Back or another view. On a view-only board a person can change the settings and the position for themselves, not the tasks or their days. My day keeps its settings with the person's account: closing it, reloading the page or another computer changes nothing in the view, own dates and what is switched off. The day or week that was open is there again when My day is opened again in the same tab; a reload or a new day starts from today.
11. **Controls stand still.** Changing the view, the date or a filter never moves or resizes a control. One that does nothing in a view is dimmed in place.
12. **My day is a sheet from the bottom**, 74% of the window high, over the dimmed board, and on Home. `D`, a button or a command opens it when no dialog and no expanded module is open; `D`, Esc or a click outside closes it while it is the top layer.
13. **My day has three widgets to start with**, in one layout for everybody.
    - Numbers in the header: overdue, due this week, open. A click lists the tasks behind the number.
    - Needs attention on the left: my reminders that went off (spec 074), then overdue, then due within two days and not started.
    - The calendar, opening on this week.
    - "Show on board" on a task's mini-card moves to its card when the open board has it.
14. **My day asks the trackers only while it is open**, at the instance's refresh interval, with the back-off cards already use. A failing tracker leaves the others alone. One place in the header says so: a single one by name, more of them by their number, and a click lists each with what went wrong, how old its tasks are and what helps, such as connecting it again. Above the limit of tasks per tracker the panel says that more exist.
15. **Room for what comes next, nothing built for it.** The calendar places what it draws by its days alone, so meetings can stand next to tasks later; for now it draws only tasks. The week and day views leave their top part to whole-day items, so hours can go under them when meetings arrive.
16. **My day is built to grow into the place where a person sees how things stand.** More widgets come later, so the frame is right from the start: a widget is declared in one registry and knows nothing of the others, of the sheet or of where it stands; the layout is data; widgets share one answer instead of each asking. The same content can open on a full page without a change to any widget. [contracts/my-day.md](contracts/my-day.md) is what a new widget has to answer.
17. **The frame has only what the three widgets use.** No moving, hiding or adding of widgets, no full page, no widgets from others. The layout is not stored while nobody can change it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The board's tasks on a calendar (Priority: P1) 🎯

A lead has cards from Jira and Linear on a board. They add a Calendar from the `+` menu and see this month with every dated task on it, the overdue one in red. They switch Linear off, step to next month and expand the calendar to the whole window.

**Independent Test**: on the demo tracker, add six cards with both dates, a due date only and none. The calendar places the dated ones and says under "Projects" how many have none. Change a due date at the source: the bar moves within the refresh interval. Reload: the view and filters stay.

**Acceptance Scenarios**:

1. **Given** a board with dated tasks, **When** a Calendar is added, **Then** it opens on this month with those tasks, with nothing to fill in. On an empty board it says how to add some.
2. **Given** a task that is both a card and a Gantt row, **Then** it shows once.
3. **Given** a task crossing a week's end, **Then** its bar goes on in the next row, and only the last piece has the due edge.
4. **Given** a day with more tasks than fit, **Then** "+N" counts the hidden ones, and an overdue task is hidden only when overdue tasks alone do not fit.
5. **Given** a project switched off, **Then** its tasks leave the calendar for everyone on the board, and undo brings them back.
6. **Given** two people on the board, **When** one steps to the next month, **Then** the other's calendar stays where it was.
7. **Given** any change of view, date or filter, **Then** every control of the bar keeps its position and size.
8. **Given** a view-only board, **Then** the viewer steps through dates and changes views for themselves, and nothing is saved.
9. **Given** a task the person cannot read, **Then** it is not on their calendar and its title is not shown.
10. **Given** a board opened in an older tiko, **Then** the module is a placeholder and survives a save.
11. **Given** an empty spot of a day, **When** it is clicked and a key is entered, **Then** the task starts on that day; a click that only closes an open popover adds nothing.
12. **Given** a task, **When** its end is dragged into another week, **Then** dashed bars show the new days and their count, and on release it covers them for everyone.
13. **Given** a task moved off its tracker's dates, **When** "Tracker dates" is pressed, **Then** it is back on them and follows them again.

### User Story 2 - See further ahead (Priority: P2)

Before quarterly planning the lead switches to the quarter, then to the year, sees that the end of March is crowded, and clicks a day there to read what is due.

**Independent Test**: with 300 made-up dated tasks across a year, each long view opens on the period that holds the open date; a click on a month's name opens the month and a click on a day opens the day.

**Acceptance Scenarios**:

1. **Given** the quarter view, **Then** it shows the three months of the calendar quarter with titled bars.
2. **Given** the half-year view, **Then** bars have no titles, and hovering one names the task.
3. **Given** the year view, **Then** a day with more due tasks has a stronger tint, and its tooltip says how many.

### User Story 3 - My day (Priority: P1)

In the morning the lead presses `D` on whatever board is open. The sheet says one task is overdue and eight are due this week, names the overdue one, and shows the week. They press `D` again and are back where they were.

**Independent Test**: with two trackers connected and tasks assigned to the person, some on no board, `D` opens My day with all of them. Stop one tracker: the other's tasks stay and the failing one is named. A second person sees only their own.

**Acceptance Scenarios**:

1. **Given** any board, **When** `D` is pressed outside a text field, **Then** My day opens, and `D` or Esc closes it with the board unmoved.
2. **Given** an open task assigned to the person that is on no board, **Then** My day shows it.
3. **Given** a number in the header, **When** it is clicked, **Then** the tasks behind it are listed.
4. **Given** nothing overdue or due soon, **Then** the attention list says so in one line.
5. **Given** no tracker connected, **Then** My day says so and links to Settings → My tracker.
6. **Given** My day is closed, **Then** it sends no requests.
7. **Given** a guest of a public link, **Then** there is no My day.
8. **Given** a view, own dates and a project switched off, **When** My day is closed and opened again, **Then** all of it is as it was left, with no moment of the defaults.
9. **Given** three trackers that do not answer, **Then** the header says three, and a click lists each with its reason and the age of its tasks.
10. **Given** `D` pressed again while My day is still opening, **Then** it turns back from where it is, without a jump.
11. **Given** a view picked in My day's calendar, **When** the person signs in on another computer, **Then** My day opens in that view.
12. **Given** one widget fails, **Then** the other two work and its cell says so.

### Edge Cases

- A start after the due date is taken as due only (spec 041).
- Cards in a frame that hides its content (spec 069) are not on the calendar until the frame shows them.
- A period with no tasks shows an empty grid, not a message over it.
- Today changes at midnight in the browser's time zone while the board stays open.
- A project switched off whose tasks have left the board: the setting stays and does nothing.
- A tracker without a way to ask for "my tasks" is named in My day as not covered.

## Requirements *(mandatory)*

- **FR-001**: The module kind `calendar` MUST be registered through the module host (spec 002) with content for the view, the date mode, the done switch and what is switched off. Its content also holds the tasks added to the calendar itself and the days set on it, by task.
- **FR-002**: The module MUST draw the dated tasks of its board's cards, Gantt rows and its own, each once; its own tasks refresh in the same batched request as cards.
- **FR-003**: The views, own dates, "Projects" and the offer of tasks without dates MUST work as Decisions 4 to 9 describe.
- **FR-004**: Settings and position MUST be kept as Decision 10 describes.
- **FR-005**: Controls MUST keep their position and size through every change of view, date and filter; a browser test compares them.
- **FR-006**: The server MUST answer the person's own open tasks per tracker, read with their own access, with a status per tracker and a mark when more exist than were returned. The contract goes to `contracts/` before the code.
- **FR-006a**: My day MUST be built of widgets as `contracts/my-day.md` describes; a widget that fails MUST leave the others working. Its settings MUST be kept per person and workspace.
- **FR-007**: My day MUST open and close as Decision 12 describes and ask for tasks only while open.
- **FR-008**: Neither part MUST write to a tracker.
- **FR-009**: Both MUST follow `DESIGN.md` in light and dark, work by keyboard, and get their entry in the guide, the shortcut list and `CHANGELOG.md`.

## Success Criteria *(mandatory)*

- **SC-001**: A board with 500 dated tasks changes the calendar's view in under 200 ms on a laptop.
- **SC-002**: My day shows its frame at once and the first tracker's tasks within 2 seconds when that tracker answers within 1.
- **SC-003**: No route gives a person tasks read with someone else's access; a test asks as two people, and one asks without a GitHub token on a server that has its own.
- **SC-004**: While a tracker takes 15 seconds to answer My day, a board refreshes as fast as before.
- **SC-005**: My day with 1000 tasks from five trackers changes the calendar's view in under 200 ms on a laptop.

## Slices

1. **calendar-module**: User Story 1 with day, week and month views, projects, tasks added on a day, moving and stretching, expanded view.
2. **calendar-long-views**: User Story 2, the quarter, half-year, year and own dates.
3. **my-day**: User Story 3. "My tasks" for each tracker, the sheet, the attention list. Jira, Linear and Todoist can be asked for tasks of the current person today; GitHub needs a new request, and CalDAV reads every shown list.

## Later, each a spec of its own

- **A My day people arrange**: moving, hiding and adding widgets, a full page.
- **More widgets**: meetings, workload of a team, focus timer.
- **Writing dates back**: the days set on the calendar go to the tracker. It needs write access to the tracker. A GitHub due date belongs to the milestone and is shared by its issues, so it cannot be moved for one issue.
- **Meetings** from calendars, seen only by their owner, also on a shared board.
- Gantt stages and milestones on the calendar.
- Blocked tasks and changes since yesterday in "Needs attention": tasks carry neither today.

## Out of scope

- Charts and reports, and widgets made by others.
- Repeating tasks as separate occurrences.
- A calendar that follows a query and takes in new matches by itself.
- A calendar feed for other apps.
