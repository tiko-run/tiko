---
title: Calendar
description: See when the tasks of a board are due, whatever tracker they come from.
---

:::note[Coming in the next release]
The calendar is not in a released version yet.
:::

Add a calendar from **+** in the toolbar (`M`) to see when the tasks of the board are due. It takes the board's task cards and the tracker tasks in its [Gantts](../gantt/), from every tracker, so there is nothing to fill in: put a card on the board, and if the task has a date, it is on the calendar.

## Read the calendar

- A task with a start and a due date is a bar from one to the other. A task with one date sits on that day.
- The thick edge of a bar is its due day. A bar with a dashed edge has a start and no due date.
- The color is the task's status. A red outline means the task is overdue.
- Click a task for its details and a link to your tracker.
- When a day has more tasks than fit, **+3** opens the day with all of them. Overdue tasks are shown first, so a long task never hides them.
- **No dates** lists the tasks your tracker has no dates for.

Dates come from your tracker and move when they change there. Which fields they come from is on each tracker's page, such as [Jira](../jira-data-center/#start-and-due-dates). Dates you plan by hand in a Gantt stay in the Gantt.

:::note[tiko never writes dates back]
You cannot move a task on the calendar. Change its date in the tracker, and the calendar follows.
:::

## Choose what you see

- **Day, Week, Month** change the view. Click a date to open that day.
- **Start to due** or **Due only:** long tasks fill every week they cross. **Due only** leaves each one on its due day.
- **Projects** switches trackers and projects off, and hides done tasks. CalDAV is one line, without the names of your lists.
- **Expand**, at the top right of the calendar, opens it over the whole window.

## On a shared board

The view and the projects you switch off are the same for everyone on the board. The month, week or day you have open is only yours. Someone who can only view the board changes all of it for themselves, and nothing is saved.

Each person sees the tasks their own tracker access lets them read, as with cards. Cards in a frame that [hides its content](../on-the-board/#run-a-retro) stay off the calendar until the frame shows them.
