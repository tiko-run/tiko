# Contract: my tasks

Session of the web app, not the public API. Open tasks assigned to the signed-in person, read with their own access.

## `GET /api/me/tasks`

Which trackers there are to ask. Asks none of them.

```json
{ "sources": [
  { "id": "jira", "name": "Jira", "state": "ready" },
  { "id": "linear", "name": "Linear", "state": "not_connected" }
] }
```

- `ready`: the person has access. `not_connected`: the instance reads it, the person has not connected it. `not_covered`: tiko cannot ask it for a person's tasks.
- The demo tracker is listed only where it is the tracker of the request. A demo visitor is shown no other.

## `GET /api/me/tasks/{source}`

One tracker a request, so a slow one holds nobody else back.

```json
{
  "status": { "id": "jira", "name": "Jira", "state": "ok", "synced_at": "2026-12-30T09:00:00Z", "error": null, "note": null },
  "tasks": [ { "source": "jira", "key": "ABC-12", "summary": "…", "due": "2026-12-31" } ],
  "more": false,
  "more_dated": false
}
```

- `tasks` are the `Task` of cards, in full; up to 200. Tasks with a due date come first, the soonest first, so what is cut off is what has no date.
- `more`: the tracker has tasks beyond these; "open" is then "at least". `more_dated`: some of them have a due date, or the tracker cannot say; "overdue" and "due this week" are then "at least" too.
- `status` has the shape of a board's source status and its own values; `note` is always null, as the notes are about cards. A failing tracker answers 200 with `state: "error"` and the tasks last read, if any.
- 404 for a tracker that is not `ready`.
- Asked again within half the refresh interval, it answers from memory: two tabs cost one request. The memory is kept by person, tracker and the stamp of their token, so a changed token starts from nothing. It is per API process.
- Nothing is written to the task cache of boards.

## Next to the boards' refresh

- My tasks have a service of their own. It never takes the lock of `RefreshService`, and holds no lock that a board's poll waits for while a tracker is being asked. Two requests for one person and tracker wait on a lock of their own.
- They keep their own errors and pause, so a failure here never marks a board as out of sync. They also wait out a pause the board's poll of that person and tracker is in.

## The port

`KnowsMine`, next to `KnowsRelations`: `my_tasks(limit) -> MyTasks(tasks, more, more_dated)`. Whether a tracker has it is a field of `Support` (spec 073), `mine`, so a new tracker has to answer.

| Tracker | "Mine" | How |
|---|---|---|
| Jira | Assignee is the current user, status category not Done | Two queries: with a due date, by due date; then without one, for the room left |
| Linear | Assignee is the viewer, state not completed, cancelled or duplicate | One query sorted by due date |
| GitHub | Open issues and pull requests assigned to the token's owner | `GET /issues`, up to two pages, sorted here; due is the milestone's. `more_dated` equals `more` |
| Todoist | Open, assigned to me, or in a project that is not shared | A filter; dated ones first, then the rest |
| CalDAV | Open, in the shown lists | The server filters; a list is read again only when its change tag moved |
| Demo | Tasks of one named made-up person, some of them overdue | New sample tasks; the old ones stay as they are |

GitHub is asked only through the person's own reader. The shared one carries the server's token, whose owner's private issues would reach everybody: without a personal token the answer is `not_connected`, and with a rejected one `state: "error"`.
