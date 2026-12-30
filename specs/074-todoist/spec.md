# Feature Specification: Todoist

**Status**: Draft for G2, 2026-12-30.

**Input**: Issue [#88](https://github.com/tiko-run/tiko/issues/88). The first tracker added by the [support sheet](../073-tracker-sheet/spec.md): its answers, its bench and the shared scenarios say when it is done. Builds on [spec 053](../053-linear/spec.md) (a person's own token, a query tab) and [spec 040](../040-caldav/spec.md) (tasks whose id says nothing to people).

## Why

Which fog does this clear: a person's own plans live in Todoist, the team's work in Jira, GitHub or Linear, and nobody sees both at once. On one board the Todoist tasks of a week stand next to the issues they depend on and stay current without being copied.

## Terms

- **Task id**: Todoist's own, like `6X7rM8997g3RQmvh`. It is the key; the ref is `todoist:6X7rM8997g3RQmvh`.
- **Date**: the day a person plans to do the task. **Deadline**: the day it must be done. A task may have either, both or none.
- **Filter**: Todoist's query, like `#Work & p1 & 7 days`.
- **Section**: a part of a project, shown as a column when the project is a board.

## Facts the design rests on

The documentation leaves the first four out. They were tried on a live account with made-up tasks on 2026-12-30.

| Fact | Consequence |
|---|---|
| The list by ids leaves out completed tasks and says nothing about them | A task missing from the list is not gone yet: it is asked for by itself |
| One task asked by its id is answered when completed, with `checked: true`; a deleted one is `404` | A completed task reads Done, a deleted one not found |
| Completing a recurring task leaves it open with its next date | The card stays open and its date moves |
| The list by ids leaves out tasks of an archived project, the single request does not | They stay live, only read less often |
| An id that is not one fails the whole list request with `400` | Ids are checked before they are sent |
| A request line longer than 4094 characters is refused | At most 200 ids go into one request |
| Request limits of the REST API are not documented; the Sync API allows 1,000 requests in 15 minutes | tiko asks sparingly and obeys `429` |

## Decisions

1. **The connection is personal.** A person pastes their API token from Todoist, Settings → Integrations → Developer, in tiko under Settings → Connections. Saving checks it and answers with their name. It works on every tiko, is stored encrypted and goes to `api.todoist.com` only. Todoist has no read-only personal token, so the form says that tiko only reads.
2. **A task is added by its link or from the Todoist tab.** `app.todoist.com/app/task/<name>-<id>`, with or without the name, is a Todoist card on any instance. A bare id is taken only as `todoist:<id>`.
3. **The card shows the project instead of the id**, as a CalDAV card shows its list.
4. **Status is "To do" or "Done".** Todoist knows only open and completed. The section goes into the mini-card as a row: a section may be a column like "Doing" or a topic like "Groceries", and tiko cannot tell which.
5. **Dates.** With a deadline, the deadline is `due` and the date is `start`: a Gantt bar runs from the day the work is planned to the day it must be done. Without a deadline the date is `due`. A date with a time zone is the day in that zone.
6. **Priority** reads P1, P2 or P3, as in Todoist; P4 is its default and shows nothing. The API counts the other way round: its 4 is P1.
7. **The title is plain text.** Todoist keeps Markdown in it; tiko drops the marks and keeps the words of a link.
8. **The rest of the mini-card**: labels as chips without color, the assignee's name in shared projects, and the rows Section and Repeats.
9. **Many tasks by a filter.** The Todoist tab takes a filter in Todoist's own language and adds up to 50 tasks, saying when more match. tiko passes it on as typed. When Todoist refuses it, tiko names the word it did not understand and says that `search: word` looks for words. A comma, which this API takes and answers wrongly, is refused with "one filter at a time". Suggestions while typing are out of scope.
10. **Refresh** is one request for up to 200 cards, at most every 30 seconds for a person, whatever number of boards is open. Tasks missing from the answer are asked one by one, up to 20 in a refresh, the longest-waiting first; a completed one is asked again after ten minutes, and a reopened one is back in the list at once. Cards not read yet keep what they last showed.
11. **Sub-tasks** come into a Gantt as tasks under a task. Only open ones: Todoist does not list the completed ones by their parent.
12. **A guest and a teammate without a token** see the project-less card "Task" and the link, nothing else.
13. **The mark** is used as Todoist's brand guidelines allow. If they do not allow it, the card shows a neutral icon, as CalDAV does. The guide says tiko is not made by or affiliated with Todoist.
14. **Read only.** tiko never writes to Todoist.

### Support sheet

| Capability | Answer |
|---|---|
| `search` | by query |
| `prefixes` | no: a task's id is long and means nothing to people |
| `assignee` | works, in shared projects |
| `priority`, `labels`, `due` | works |
| `start` | works, from the date when the task also has a deadline |
| `children` | works, open sub-tasks only |
| `links` | no: Todoist does not link tasks to each other |
| `fields` | no: Todoist has no custom fields |
| `guests` | no: reading Todoist takes a personal token, and a guest has none |

## Requirements

- The bench passes every core scenario of spec 073 and every `Works` above.
- A task completed in Todoist reads Done on the board after the next refresh, and never "not found"; a deleted one reads "not found"; a reopened one is open again.
- A recurring task that was completed stays open and shows its next date.
- A board with 300 Todoist cards costs two requests in a refresh when nothing was completed.
- The token is in no answer, no log line and no request to another host.
- One task tiko cannot read does not stop the other cards.

## Testing

- The fake answers as the live account did for every row of the facts table.
- By hand on a real account before the PR: connect, a link, a filter, complete, reopen, delete, a recurring task, a wrong token.

## Slices

One PR, two steps:

1. **`todoist-card`**: connect, add by link, the live card, dates, sub-tasks, the bench, the guide page.
2. **`todoist-filter`**: the Todoist tab.

## Out of scope

- Writing to Todoist, and signing in with OAuth.
- Suggestions while typing a filter, and saved filters by link.
- Comments, reminders, durations and label colors.
- Todoist's Sync API. It reports completed and deleted tasks in one request, but it answers with the whole account first and needs state kept for each person. It is the way to go if single requests turn out too many.
