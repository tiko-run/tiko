---
title: Calendar
description: See when the tasks of a board are due, whatever tracker they come from.
---

:::note[Coming in the next release]
The calendar is not in a released version yet.
:::

Add a calendar from **+** in the toolbar (`M`) to see when the tasks of the board are due. It shows tasks from every tracker.

## Add tasks

- **What is on the board is already there.** The calendar takes the board's task cards and the tracker tasks in its [Gantts](../gantt/).
- **Click a day** to add a task that starts there, without putting a card on the board: by key, link or query, as in the [card tool](../what-you-can-add/). It lasts until its due date in your tracker, or that one day.
- To take such a task off, click it and press **Remove**. A task that comes from a card or a Gantt leaves with that card or row.

## Read the calendar

- A task with a start and a due date is a bar from one to the other. A task with one date sits on that day.
- The thick edge of a bar is its due day. A bar with a dashed edge has a start and no due date.
- The color is the task's status. A red outline means the task is overdue.
- Click a task for its details and a link to your tracker.
- When a day has more tasks than fit, **+3** opens the day with all of them. Overdue tasks are shown first, so a long task never hides them.
- **No dates** lists the tasks your tracker has no dates for.

## Move and stretch tasks

- **Drag a task** to other days, or **drag either end** to make it longer or shorter, over a week's end too.
- **Drag from No dates** onto a day to give a task its place.
- Press `Esc` while you drag to put it back, or undo it later.

Until you move a task, it follows the dates in your tracker. Which fields they come from is on each tracker's page, such as [Jira](../jira-data-center/#start-and-due-dates). Days you set here are a plan, the same for everyone on the board. A dashed amber outline means the plan and the tracker disagree: click the task to see both, and press **Tracker dates** to go back. A task late in your tracker stays red wherever you move it.

:::note[tiko never writes dates back]
Days you set on the calendar stay on this board. Dates you plan in a Gantt stay in the Gantt.
:::

## Choose what you see

- **Day, Week, Month** change the view. Click a date to open that day.
- **Start to due** or **Due only:** long tasks fill every week they cross. **Due only** leaves each one on its due day.
- **Projects** switches trackers and projects off, and hides done tasks. CalDAV is one line, without the names of your lists.
- **Expand**, at the top right of the calendar, opens it over the whole window.

## On a shared board

The tasks, their days, the view and the projects you switch off are the same for everyone on the board. The month, week or day you have open is only yours. Someone who can only view the board changes all of it for themselves, and nothing is saved.

Each person sees the tasks their own tracker access lets them read, as with cards. Cards in a frame that [hides its content](../on-the-board/#run-a-retro) stay off the calendar until the frame shows them.
