---
title: tiko's own tasks
description: Make tasks right on the board, without a tracker, and plan them next to the ones from your trackers.
---

:::note[Coming in the next release]
tiko's own tasks are not in a released version yet.
:::

Some work never gets a ticket: call the venue, answer a client, prepare a talk. On a sticky note it has no status and no date, so a plan does not see it. Make it a task in tiko instead. It is a card like any other, and it works on a tiko with no tracker at all.

## Make a task

Pick the card tool (`C`), open its **tiko** tab, type a name and press `Enter`. The task is made and its card is on the board. A Gantt and a Calendar add tasks with the same form.

While you type, the form shows tasks that are there already, so the same work is not written down twice. Pick one with the arrow keys to add its card. An empty field lists the tasks changed last, also those that are on no board.

Every task has a number, such as `TIKO-12`. Type it where you would type a key from your tracker. If your Jira has a project `TIKO` too, tiko asks once which one you mean.

## Change a task

Click the card. Everything is changed right there and saved at once:

- **The title and the description:** click the text and type.
- **Status:** To do, In progress or Done.
- **Assignee:** anyone in the workspace.
- **Priority:** High, Medium, Low or none.
- **Start and due days.**

When somebody else changes the description while you are writing, tiko shows both and you choose.

Other people see a change with the next refresh of their board, within half a minute by default.

## On a plan

The start and the due day place the task in a [Gantt](../gantt/) and a [Calendar](../calendar/). Moving it there changes that plan only, as with every tracker; the days of the task itself are changed in its mini-card. A task assigned to you is in your [My day](../my-day/).

## Who sees what

- **Everyone in the workspace** sees and changes its tasks, whatever their role on a board is.
- **A guest** of a public link sees the card in full, without the description.
- **Another workspace** sees nothing of them.

Removing a card from a board leaves the task in tiko.

## Not yet

- Deleting a task, and putting one under another.
- Making and changing tasks through the API. An AI agent and a script find and read them already.
