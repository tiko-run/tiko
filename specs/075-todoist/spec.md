# Feature Specification: Todoist

**Status**: G2 approved 2026-12-30. Architecture and EGM reviews applied.

**Input**: Issue [#88](https://github.com/tiko-run/tiko/issues/88). The first tracker added by the [support sheet](../073-tracker-sheet/spec.md): its answers, its bench and the shared scenarios say when it is done. Builds on [spec 053](../053-linear/spec.md) (a person's own token, a query tab) and [spec 040](../040-caldav/spec.md) (tasks whose id says nothing to people).

## Why

Which fog does this clear: a person's own plans live in Todoist, the team's work in Jira, GitHub or Linear, and nobody sees both at once. On one board the Todoist tasks of a week stand next to the issues they depend on and stay current without being copied.

## Terms

- **Task id**: Todoist's own, like `6X7rM8997g3RQmvh`. It is the key; the ref is `todoist:6X7rM8997g3RQmvh`.
- **Date**: the day a person plans to do the task. **Deadline**: the day it must be done; a paid feature. A task may have either, both or none.
- **Filter**: Todoist's query, like `#Work & 7 days`.
- **Section**: a part of a project, shown as a column when the Todoist project uses the board layout.
- **List request**, **single request**: `GET /tasks?ids=…` for many tasks, `GET /tasks/<id>` for one.

## Facts the design rests on

"Tried" means on a live account with made-up tasks, 2026-12-30.

| Fact | Source |
|---|---|
| The list request leaves out completed tasks, deleted ones and those of an archived project, without a word | tried |
| The single request answers a completed task with `checked: true`, one of an archived project as open, a deleted or unknown one with `404`. The documentation promises active tasks only | tried |
| Completing a recurring task leaves it open with its next date; completing a task completes its sub-tasks | tried |
| An unknown id in the list request is skipped. A string that is not an id, or an old numeric one, fails the whole request with `400` | tried |
| The list request may go on naming tasks for minutes after their project was deleted | tried |
| A request line over 4,094 characters is refused; a page holds at most 200 tasks, 50 by default | tried, documentation |
| A date is a day, a local time without a zone, or a UTC time with a zone name | tried |
| A filter that cannot be read is `400`, naming the word when it is one word. With a comma the answer is empty instead of an error, though both halves match | tried |
| A filter finds open tasks only, page by page, without a count | tried |
| A task carries the ids of its project, section and assignee, not their names; labels are names without a color | tried |
| `GET /user` returns the account's token among other fields | documentation |
| The limits of the REST API are not documented; the Sync API allows 1,000 requests in 15 minutes. `429` says how long to wait | documentation |
| Integrations may show the logo unchanged, at 16px or more, not in a frame, and must say they are not made by Todoist | [brand guidelines](https://www.todoist.com/brand-assets/todoist-logo.zip), [API introduction](https://developer.todoist.com/api/v1/introduction.md) |

What another person's task answers was not tried: it needs a second account. Decision 11 holds for any answer.

## Decisions

### What a person sees

1. **The connection is personal.** A person pastes their API token from Todoist, Settings → Integrations → Developer, in tiko under Settings → Connections. Saving checks it and answers with their name. It works on every tiko, is stored encrypted and goes to `api.todoist.com` only. Todoist has no read-only personal token, so the form says that tiko only reads. A demo visitor cannot connect one.
2. **A task is added by its link or from the Todoist tab.** A link is `app.todoist.com/app/task/<name>-<id>`, with or without the name, on any instance. The API and MCP also take `todoist:<id>`.
3. **The id is shown nowhere**: not on the card, in the mini-card, in search, in a Gantt, in the calendar or in a reminder. The card shows the project instead, as a CalDAV card shows its list.
4. **Status is "To do" or "Done".** Todoist knows only open and completed. The section is a row of the mini-card: it may be a column like "Doing" or a topic like "Groceries", and tiko cannot tell which.
5. **Dates.**
   - A deadline and a date: the deadline is `due`, the date is `start`. A Gantt bar runs from the day the work is planned to the day it must be done, and the card is late by the deadline.
   - Only one of them: it is `due`.
   - The date is after the deadline: the deadline is `due` and there is no start, as for every tracker; the mini-card shows the date in a row.
   - A recurring task: its date is `due`, since it moves with every completion; a deadline is only a row.
   - A time with a zone is the day in that zone.
6. **Priority** reads P1, P2 or P3, as in Todoist; P4 is its default and shows nothing. The API counts the other way round: its 4 is P1.
7. **The title is plain text.** Todoist keeps Markdown in it; tiko drops the marks and keeps the words of a link.
8. **The mini-card** also has labels as chips without color, and rows for the section, "Repeats: Yes" and what Decision 5 names. No assignee row: see the sheet.
9. **The Todoist tab** takes a filter in Todoist's own language, with `#Work & 7 days` as the hint. Whatever is not all links is a filter. It runs once, on Enter, and adds up to 50 tasks, saying when more match; there is no count while typing and no suggestion, since a half-typed filter is an error. When Todoist refuses a filter, tiko says so and that `search: word` looks for words. A comma is refused with "one filter at a time".
10. **Others.** A teammate without a token sees "Task", the link and how to connect. A guest sees "Task" and the link.

### Reading

11. **A task that is missing from the list is asked for by itself.** Completed reads Done, open stays open, and `400`, `403` or `404` reads "not found". Every other failure follows Decision 13.
    - Every id stays in the list request, and what the list says replaces what a single request said. So a reopened task is back at once. "Done" and "not found" are asked again hourly. "Open" outside the list is asked again after a minute, then in longer pauses up to ten minutes: the list may be ahead of the task.
    - Order: tasks that just left the list, then those never read. Repeated requests have a small share of their own and hold nothing back.
12. **Pace.** Each refresh asks for the cards of its own board. A task read less than 25 seconds ago is served from memory; a new one is asked for at once. One list request per 200 tasks, and up to 20 single requests per person in 25 seconds, over all their boards, plus 5 repeated ones. Until a task was read, its card keeps what it last showed; while some wait, the sync list says how many are still being checked.
13. **Failures.**
    - `429` and no network: the cards keep their last data, the sync list says so, and tiko waits as long as Todoist asks.
    - `401`: the sync list says Todoist rejected the token and where to enter a new one; the cards keep their last data.
    - A single task that cannot be read is skipped until its next turn; what was read before it is kept.
    - tiko checks the form of an id before sending it. If a list is refused all the same, tiko halves it until the refused id is found. That id reads "not found", stays out of later lists and is asked by itself hourly. A list refused for every id, or with any status but `400`, is a failure of Todoist and not of the ids.
14. **Names** of projects and sections are read once an hour, two requests, and once more when a task names a new one; one still unknown then waits for the hour. Without its name a project shows as "Task" and a section row is left out.
15. **Read only, by construction.** The adapter can only send `GET`. It follows no redirects, takes only the name from `GET /user`, and trusts a single answer only when its id is the one asked.
16. **The mark** is Todoist's logomark from its brand assets, unchanged: in color on light, white on dark, without a frame. tiko draws marks at 14px today; this one is drawn at 16px everywhere. The guide says that tiko is not created by, affiliated with, or supported by Todoist.

### Support sheet

| Capability | Answer |
|---|---|
| `search` | by query |
| `priority`, `labels`, `due` | works |
| `start` | works: the date, when the task also has a deadline |
| `assignee`, `children` | not yet, one issue filed before step 1. An assignee costs a request per shared project, sub-tasks one per parent, and completed sub-tasks are not in it |
| `fields` | not yet, the same issue: project and section |
| `prefixes` | no: a task's id is long and means nothing to people |
| `links` | no: Todoist does not link tasks to each other |
| `guests` | no: reading Todoist takes a personal token, and a guest has none |

### Shared code

17. No new port, dependency or ENV. What was written for one tracker by name becomes a property of a tracker:
    - "its id means nothing to people" in the web registry, instead of `caldav` by name in the mini-card, search and the calendar. Reminders and the Gantt's stage, column and move texts, which print the raw key today, use the card's short name too, which also helps CalDAV. Without it every Todoist task would be a project of its own in the calendar;
    - "its query has its own language" in the web registry: the field of such a tab takes anything as a query and offers no JQL.
18. The texts of the API and MCP that name what each tracker searches by name Todoist too. Usage stats do not count it yet, as CalDAV.

## Requirements

- The bench passes every core scenario of spec 073 and every `Works` above.
- When up to 20 tasks were completed since the last refresh, all of them read Done in the next one; more take one refresh for every 20. None reads "not found" in between.
- A deleted task reads "not found", a reopened one is open again, a completed recurring one stays open with its next date.
- A board of 300 open tasks costs two task requests per refresh once names are known.
- Two boards opened seconds apart both get their cards, and both go on showing changes.
- One id Todoist refuses, or one failing single request, does not stop the other cards.
- `today`, `#Work & 7 days` and `search: word` in the Todoist tab are filters, a link is a task.
- The task id is in no text tiko writes on the screen; a link a person pasted stays as typed.
- The token is in no answer, no log line and no request to another host.
- A filter is part of the request's address, and httpx logs addresses: the log keeps no text after `?`, for any tracker.

## Testing

- The fake answers as the facts table says, `GET /user` with a token in it included.
- Dates: both, one, date after deadline, recurring, and a zoned time that is another day in UTC.
- By hand on a real account before the PR: connect, a link, a filter, complete, reopen, delete, a recurring task, an archived project, a wrong token. Deadlines need a paid account, so they are tested on the documented form only.

## Slices

One PR, two steps; Todoist is useful only with both:

1. **`todoist-card`**: connect, add by link, the live card, dates, the bench. Its sheet says "not yet" for `search`.
2. **`todoist-filter`**: the Todoist tab, `search` in the sheet, the guide page, the API and MCP texts.

## Out of scope

- Writing to Todoist, and signing in with OAuth.
- Assignee, sub-tasks and Gantt columns: their own issue.
- Suggestions while typing a filter, and saved filters by link.
- Comments, reminders, durations and label colors.
- Todoist's Sync API. It reports completed and deleted tasks in one request, but downloads the whole account first, shares its address with writes, and still needs single requests for what was completed before.
