# Feature Specification: Needs attention

**Feature Branch**: `feat/needs-attention`, then `feat/my-day` (spec 071, slice 3)

**Created**: 2026-12-30

**Status**: Approved at G1 on 2026-12-30.

**Input**: A reminder goes off only on the board it sits on, and only while that board is open. Home should show what a person asked to be reminded of, from every board, and let them deal with it there.

## Why

- A reminder on a closed board is silent. A person who works on another board, or stops at Home, learns about it when they next open the right one.
- With ten boards nobody opens each one to check.
- Which fog does this clear: what I promised to come back to, wherever I left it.

## Terms

- **Reminder**: the timer element of a board, at a moment or on a task's status change.
- **Mine**: a reminder I set.
- **Needs attention**: the block on Home with my reminders. My day (spec 071) shows the same ones next to overdue tasks.

## Decisions

1. **Only what a person asked for.** The block holds reminders and nothing else: no comments, no status changes, no edits by others. It is not an inbox. Overdue tasks are in My day.
2. **Only mine.** On a shared board everyone sees a reminder, but Home shows it to the person who set it. tiko does not record that today, so a new reminder keeps who set it. One set before this belongs to the board's owner. A pasted one belongs to who pasted it; those of a duplicated or imported board to who made that board. Moving, editing or snoozing a reminder does not change whose it is.
3. **Boards I can open.** A reminder leaves my list when I lose access to its board or the board goes to the trash, and comes back with it. Who set a reminder is not shown to guests of a public link and does not leave with an exported file.
4. **The block never grows.** Gone off: the three latest, then "92 more went off" with "Show all". Later today: up to three, then "N more today". Later days are not here.
5. **Its place.** Above the boards, in two columns; one column on a phone. From 1600px it is a column at the right, 400px wide, and the boards take the rest. Nothing gone off and nothing today: no block and no empty column. It shows on "All boards" only, not in a folder, the trash or a search.
6. **A row** is a round Done at the left, the note, and the board with the time under it. A click on the row opens the board at the reminder. Without a note the row says what it is attached to. Hover or focus also shows "Later…".
7. **Done and Later work without opening the board**, with Undo in the toast. Done on a repeating reminder moves it to its next time, as on the board. People who have the board open see the change at once. If my role is now view only, the row only opens the board.
8. **"Show all"** opens a dialog with everything gone off, grouped by board, the latest board first. Reminders older than a week are folded. Each board has "Done all", with Undo.
9. **Later…** offers this evening, tomorrow morning, next week, or a day and time, on Home and on the board alike.
10. **Reminders go off on any open page of tiko**, not only on their own board: the chime and the browser notification come once per browser, however many tabs are open. A click on the notification opens the board at the reminder. With tiko closed nothing is sent; e-mail and push are not part of this.
11. **Status reminders are checked while any page of tiko is open**, with the person's own tracker access, at the instance's refresh interval and with its back-off.
12. **One source for both places.** Home and My day read the same list, so a reminder finished in one is gone from the other.

## What stays, goes and moves

- **Stays**: the cube, its popover, the notes at the top right and the Reminders panel of a board.
- **Goes**: nothing.
- **Moves**: from 1600px the boards on Home give 400px to the block while it has something to show.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Reminders from every board on Home (Priority: P1) 🎯

A lead set three reminders on two boards yesterday and closed both. In the morning Home shows the two that went off and the one due at 16:00. They finish one with the circle, put the other off until tomorrow, and never open a board.

**Independent Test**: two people, two shared boards, reminders by both. Each sees only their own on Home. Done on Home shows as done on the board that the other person has open.

**Acceptance Scenarios**:

1. **Given** a reminder of mine went off on a closed board, **When** I open Home, **Then** it is in the block with its board and time.
2. **Given** a reminder someone else set on a shared board, **Then** it is not on my Home.
3. **Given** a reminder set before this version, **Then** the board's owner sees it.
4. **Given** 100 gone off, **Then** the block is as high as with four, and "Show all" lists all of them by board.
5. **Given** a row, **When** Done is pressed, **Then** it leaves the list, the board shows it done, and Undo brings it back in both.
6. **Given** a repeating reminder, **When** Done is pressed, **Then** it waits for its next time.
7. **Given** a row, **When** it is clicked, **Then** the board opens with the reminder in view.
8. **Given** the board changed or the reminder was deleted meanwhile, **When** Done is pressed, **Then** nobody's change is lost and the row goes.
9. **Given** nothing gone off and nothing today, **Then** Home looks as it does now.
10. **Given** I lost access to a board, **Then** its reminders are not listed, and the server refuses to change them.

### User Story 2 - A reminder reaches me on another board (Priority: P1)

The lead works on "Roadmap" when a reminder on "Retro" goes off. A note appears at the top right with the name of its board. A click opens "Retro" at the reminder.

**Independent Test**: two tabs on two boards, a reminder on a third: one chime, one notification, and Done in one tab removes the note in the other.

**Acceptance Scenarios**:

1. **Given** several open tabs, **Then** the chime and the notification come once.
2. **Given** a reminder on another board, **Then** its note names that board.
3. **Given** a status reminder on a closed board, **When** its task changes status, **Then** it goes off within one refresh interval.
4. **Given** the tracker does not answer, **Then** the reminder keeps waiting and does not go off.

### Edge Cases

- Day borders ("today", "a week ago") follow the browser's time zone, also at midnight on an open page.
- A reminder whose author's account is deleted belongs to the board's owner.
- A demo visitor sees only the reminders of their own boards.
- A guest of a public link has no Home and gets no alerts.
- A board opened in an older tiko tab keeps who set a reminder.

## Requirements *(mandatory)*

- **FR-001**: A reminder MUST keep who set it, written by the server, not taken from the browser's word.
- **FR-002**: The server MUST answer a person's own reminders across the boards they can open without reading every board, from an index written together with the board, as Gantt stages are.
- **FR-003**: Existing boards MUST get into that index on upgrade without being opened.
- **FR-004**: Done, Later and Undo from outside the board MUST go through the board's live room and check the person's role at that moment.
- **FR-005**: The contract goes to `contracts/reminders.md` before the code.
- **FR-006**: The screens MUST follow `DESIGN.md` in light and dark, at 390px and from 1600px, and work by keyboard.
- **FR-007**: Guide, `DESIGN.md` and `CHANGELOG.md` change in the same PR.

## Success Criteria *(mandatory)*

- **SC-001**: With 200 boards and 1000 reminders the list answers in under 100 ms.
- **SC-002**: The block does not move the boards after they are drawn: its place is known before or together with them.
- **SC-003**: A test asks as two people and neither gets the other's reminders.

## Slices

1. **reminders-home**: who set it, the index, the list, the block, "Show all", Done, Later…, Undo.
2. **reminders-everywhere**: alerts on any page, status reminders of closed boards.
3. **my-day** (spec 071, slice 3): my open tasks from every tracker in a sheet on `D`, on Home too. Its "Needs attention" starts with these reminders, then overdue tasks, then those due within two days and not started.

## Out of scope

- E-mail, push and messengers.
- Setting a reminder for somebody else.
- Comments, mentions and "what changed since yesterday".
- Making a reminder on Home, without a board.
