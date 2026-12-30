# Feature Specification: Needs attention

**Feature Branch**: `feat/needs-attention`

**Created**: 2026-12-30

**Status**: Approved at G2 on 2026-12-30.

**Input**: A reminder goes off only on the board it sits on, and only while that board is open. Home should show what a person asked to be reminded of, from every board, and let them deal with it there.

## Why

- A reminder on a closed board is silent. A person who works on another board, or stops at Home, learns about it when they next open the right one.
- With ten boards nobody opens each one to check.
- Which fog does this clear: what I promised to come back to, wherever I left it.

## Terms

- **Reminder**: the timer element of a board (spec 004). It goes off at a set time or when a task leaves a status.
- **Gone off**: its time has come, or its task has changed status, and nobody has finished it or put it off. A repeating reminder nobody touched is one reminder, not one per missed day.
- **Done**: finished. It stays on the board, marked done; a repeating one moves to its next time instead.
- **Mine**: a reminder I set, or one that Decision 2 gives to me.
- **Needs attention**: here, the block on Home with my reminders. The part of My day with the same name (spec 071) shows those that went off, then tasks.

## Decisions

1. **Only what a person asked for.** The block holds reminders and nothing else: no comments, no status changes, no edits by others. It is not an inbox. Overdue tasks are in My day.
2. **Only mine.** On a shared board everyone sees a reminder, but Home shows it to the person who set it. tiko does not record that today, so from this version the server does.
   - Set through the API or MCP: the person of the key.
   - Pasted: the person who pasted it.
   - Moved, edited, put off, deleted and brought back by undo or from a saved copy: still the person who set it.
   - Any other, such as one from before this version, on a duplicated or imported board, or by someone who has left the workspace: the board's current owner.
3. **Kept beside the board, not in it.** Who set a reminder is never part of the board's document, so guests of a public link and exported files do not have it.
4. **Boards I can edit.** Without the right to edit I could not finish a reminder anywhere, so it leaves my list while my role is view only, when I lose access, and while the board is in the trash. It comes back with the right.
5. **The block has a height limit.** Gone off: the three latest, then "97 more went off" with "Show all". Later today: up to three, then "2 more today", which opens the same dialog. Later days are not here, nor are reminders still waiting for a status.
6. **Its place.** Above the boards, gone off beside later today; one under the other on a phone. With only one of the two, it takes the whole width. From 1600px the block is a column at the right, 400px wide, and the boards take the rest. It shows on "All boards" and stays there during a search, not in a folder or the trash.
7. **Nothing jumps.** With nothing gone off and nothing today Home has no block and no empty column. Home draws its boards once it knows whether there is a block; if the list fails or takes over a second, it draws them without one, and the block waits for the next visit. Until the person leaves Home the block never gets lower or changes its columns, and when the last row goes it says that nothing is left. Only a reminder that goes off meanwhile can make it taller.
8. **A row** is a round Done at the left, the note, and the board with the time under it. A click on the row opens the board at the reminder. Without a note the row names what it is attached to, or says "Reminder". Hover or focus also shows "Later…"; on a touch screen it is always there.
9. **Done and Later… work without opening the board**, with Undo in the toast. People who have the board open see the change at once. If somebody has finished, moved or deleted the reminder meanwhile, theirs stays, nothing is changed, and the row shows what is true now. Undo leaves alone what was touched after.
10. **"Show all"** opens a dialog: everything gone off by board, the board with the latest one first, and later today. The part it was opened from comes first. Those that went off more than a week ago are folded. Each board has "Done all" with the count it covers, the folded ones included, and Undo.
11. **Later…** offers this evening (18:00, not offered after that), tomorrow morning (10:00), next week (Monday 10:00), or a day and time. It is on Home and on the board; "+10 min" and "+1 hour" stay on the board. A repeating reminder is silent until the time picked; Done then moves it to the next time of its series after that.
12. **My reminders go off on any page of tiko I have open**, not only on their own board.
    - On its own open board a reminder alerts everyone there, as today.
    - Anywhere else only mine alert me, with a chime, a browser notification and a note at the top right that names the board and has the same buttons as a board's own. On Home the block's row takes the place of the note when the block is there.
    - The chime and the notification come once per browser, however many tabs are open. A click on either the notification or the note opens the board at the reminder.
    - Those that went off while tiko was closed or the computer slept wait on Home, without a chime, a notification or a note. The count in the tab's title stays with the open board.
13. **My status reminders are checked while I have any page of tiko open**, also those of closed boards, with my own tracker access, once per browser, at the instance's refresh interval and with the back-off cards already use. With none waiting, nothing is asked. On an open board they go off as today, from whichever editor's page sees the change first.
14. **One list for both places.** Home and My day read the same list, so a reminder finished in one is gone from the other.

This replaces two limits of spec 004: alerts once per tab, and only on the open board.

## What stays, goes and moves

- **Stays**: the cube, the notes at the top right and the Reminders panel of a board, "+10 min" and "+1 hour".
- **Added on the board**: "Later…" beside them.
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
4. **Given** somebody deletes my reminder and undoes that, **Then** it is still mine.
5. **Given** 100 gone off, **Then** the block is as high as with four, and "Show all" lists all of them by board.
6. **Given** five of mine due later today, **Then** three are shown with "2 more today", and a click lists all five.
7. **Given** a row, **When** Done is pressed, **Then** it leaves the list, the board shows it done, and Undo brings it back in both.
8. **Given** a repeating reminder, **When** Done is pressed in two tabs, **Then** it moves on by one time, not two.
9. **Given** a colleague moved the reminder to tomorrow meanwhile, **When** Done is pressed, **Then** it stays on tomorrow and the row goes. **Given** they deleted it, **Then** the row goes and nothing comes back.
10. **Given** a row, **When** "Later…" and tomorrow morning are picked, **Then** it goes off tomorrow at 10:00, on the board too.
11. **Given** a board in "Show all", **When** "Done all" is pressed, **Then** all of its reminders gone off are done, and Undo brings back those nobody touched since.
12. **Given** a row, **When** it is clicked, **Then** the board opens with the reminder in view.
13. **Given** a row is finished, the last one included, **Then** the boards do not move.
14. **Given** nothing gone off and nothing today, **Then** Home has no block and the boards take the full width.
15. **Given** my role became view only, or the board went to the trash, **Then** its reminders are not listed and the server refuses to change them; with the right they are back.
16. **Given** a guest of a public link, **Then** nothing they receive says who set a reminder, and neither does an exported file.

### User Story 2 - A reminder reaches me on another board (Priority: P1)

The lead works on "Roadmap" when a reminder on "Retro" goes off. A note appears at the top right with the name of its board. A click opens "Retro" at the reminder.

**Independent Test**: two tabs on two boards, a reminder on a third: one chime, one notification, and Done in one tab removes the note in the other.

**Acceptance Scenarios**:

1. **Given** several open tabs, **Then** the chime and the notification come once.
2. **Given** a reminder of mine on another board, **Then** its note names that board, and a click opens it there.
3. **Given** a colleague's reminder on a board I do not have open, **Then** nothing alerts me.
4. **Given** 90 went off on other boards while tiko was closed, **When** I open a board, **Then** there is no chime and no note about them.
5. **Given** a status reminder of mine on a closed board, a page of tiko open and the tracker answering, **When** its task leaves the status, **Then** it goes off within one refresh interval, once.
6. **Given** the tracker does not answer, **Then** the reminder keeps waiting and does not go off.
7. **Given** a board and its duplicate, **Then** the same reminder on each alerts on its own.

### Edge Cases

- Day borders ("today", "a week ago") follow the browser's time zone, and an open page moves on at midnight.
- A demo visitor sees only the reminders of their own boards.
- The sample reminder of the welcome board is already done: it shows what a reminder looks like and alerts nobody.
- A guest of a public link has no Home, and nothing changes in what alerts they get.
- A browser that cannot share a lock between tabs, such as on plain HTTP, may chime once per tab, as today.
- Finishing a reminder is a change of its board, so Home may sort that board higher on the next visit.

## Requirements *(mandatory)*

- **FR-001**: The server MUST record who set a reminder beside the board, by board and reminder id, from the person of the connection or key that adds it. It is written once: a reminder that comes back under the same id keeps it, or keeps having none.
- **FR-002**: The server MUST answer a person's own reminders across boards without reading every board, from an index written in the same transaction as the board. Saving a board never loses who set a reminder.
- **FR-003**: Existing boards, those in the trash included, MUST get into that index on upgrade without being opened.
- **FR-004**: Done, Later…, Undo and a status reminder's going off MUST go through the board's live room and check the person's role at that moment. Each says which state it saw and applies only to that state. The browser works out the next time of a repeating reminder, since only it knows the person's calendar.
- **FR-005**: A reminder MUST be named by board and id everywhere, alerts included: a duplicated board has the same ids.
- **FR-006**: Alerts and status checks MUST work as Decisions 12 and 13 describe. The check of closed boards uses only the access of the person whose reminder it is.
- **FR-007**: The contract goes to `contracts/reminders.md` before the code.
- **FR-008**: The screens MUST follow `DESIGN.md` in light and dark, at 390px and from 1600px, and work by keyboard.
- **FR-009**: Guide, `DESIGN.md`, `CHANGELOG.md` and the reminder texts of the API and MCP change in the same PR.

## Success Criteria *(mandatory)*

- **SC-001**: With 200 boards and 1000 reminders of one person, the server answers the list in under 100 ms on a laptop.
- **SC-002**: A browser test records no move of the boards after their first drawing: not when the list arrives, not on Done, Undo or a search. A reminder going off is the only exception.
- **SC-003**: A test asks as two people: neither gets or changes the other's list, and a guest's data does not say who set a reminder.
- **SC-004**: A reminder set on a board is on Home when its author goes there from that board, whoever else has it open. Any other change shows within a minute in a block that is there, and at once in the same browser.

## Slices

1. **reminders-list**: who set it, the index, existing boards, the list, the block with a click to the board. "97 more" is plain text.
2. **reminders-actions**: Done, Later…, Undo, "Show all", "Done all", and "Later…" on the board.
3. **reminders-everywhere**: alerts on any page, status reminders of closed boards. Until then those go off only with their board open.

My day (spec 071, slice 3) follows and reads the same list.

## Out of scope

- E-mail, push and messengers.
- Setting a reminder for somebody else.
- Comments, mentions and "what changed since yesterday".
- Making a reminder on Home, without a board.
