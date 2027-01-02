---
title: What you can add
description: What the card tool takes for each tracker, from keys and links to ranges and queries.
---

Pick the card tool (`C`) and type into its field, or paste on the board with `⌘V` (`Ctrl+V`). Up to 50 cards go on the board at a time.

:::tip[Add the same cards again]
An empty field lists the last five inputs that added a card, newest first. Pick one with the arrow keys and `Enter`, or click it, to add its cards again. The list stays in this browser and is never sent to the server.
:::

## Any tracker

- **Several at once**, separated by commas or spaces: `DEV-12, DEV-15`.
- **A range** for every task in between: `DEV-1 - DEV-20` or `DEV-1..20`.
- **GitHub tasks** work on every tiko, whatever tracker is connected: see [GitHub](#github).

## tiko's own tasks

| What | Example |
|---|---|
| A new task, in the card tool's tiko tab | `Call the venue` |
| A few words of one that is there, in the same tab | `venue` |
| A number | `TIKO-12` |

More in [tiko's own tasks](../own-tasks/), coming in the next release.

## Jira Data Center and Jira Cloud

| What | Example |
|---|---|
| A key, in any case | `DEV-12`, `dev-12` |
| A link to the task | `https://jira.example.com/browse/DEV-12` |
| A link copied from a Jira board | `…/boards/7?selectedIssue=DEV-12` |
| A JQL query | `project = DEV AND status = "In Progress"` |

The field suggests fields, operators and values as you type a query, and shows how many tasks match before you press Enter. The first 50 go on the board. On Jira Cloud the count of a large query is Jira's estimate and reads "About 140 tasks match".

A link must point at the Jira tiko is connected to. Setup: [Jira Data Center](../jira-data-center/), [Jira Cloud](../jira-cloud/).

A card shows the task's type, key, title and status. An open task past its due day also says how late it is, like "3 days late".

## GitHub

| What | Example |
|---|---|
| A short key | `owner/repo#12` |
| A link to an issue or a pull request | `https://github.com/owner/repo/pull/12` |
| A range | `owner/repo#3 - #9` |

There are no queries for GitHub. Setup: [GitHub Issues](../github-issues/).

## Linear

| What | Example |
|---|---|
| A link to an issue | `https://linear.app/your-workspace/issue/ENG-12/fix-the-thing` |
| The workspace and the identifier | `your-workspace/ENG-12` |
| Just the identifier | `ENG-12`, once you connected Linear |
| A query, in the card tool's Linear tab | `team = ENG AND cycle in openSprints()` |
| A saved view, in the same tab | `https://linear.app/your-workspace/view/my-cycle-0a1b2c3d4e5f` |

A bare `ENG-12` goes to the tracker that knows `ENG`. When Jira and Linear both know it, tiko asks once; see [Bare identifiers](../linear/#bare-identifiers). The fields of a query: [Many issues by a query](../linear/#many-issues-by-a-query). Setup: [Linear](../linear/).

## Todoist

| What | Example |
|---|---|
| A link to a task | `https://app.todoist.com/app/task/buy-milk-6X7rM8997g3RQmvh` |
| A filter, in the card tool's Todoist tab | `#Work & 7 days` |

A task's id means nothing by itself, so there are no short keys. Setup and filters: [Todoist](../todoist/), coming in the next release.

## CalDAV

CalDAV tasks are found by their title: switch the card tool to **CalDAV** once you have [connected an account](../caldav/) and type a few words. A task's id is long and nobody types it, so there are no keys or queries for CalDAV.

## Demo tasks

Keys `DEMO-1` to `DEMO-12`. A query like `project = DEMO` adds all twelve; words in quotes keep the tasks that contain them: `summary ~ "deploy"`.

## Other trackers

The list of trackers, with what is planned, is in [Task trackers](../trackers/).
