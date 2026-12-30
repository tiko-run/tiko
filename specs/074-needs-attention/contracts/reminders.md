# Contract: my reminders

Session of the web app, not the public API. A reminder is named by board and id.

## `GET /api/me/reminders?until=<ISO moment>&limit=500&left=<board id>`

- `until`: the end of the person's day; the server does not know their time zone.
- `limit`: 1 to 500, for each list.
- `left`: the board the person comes from. What it has not saved yet is saved before the answer. Ignored when they cannot open it.

```json
{
  "person": "u1",
  "fired": [
    {
      "board": { "id": "ab12", "name": "Team board" },
      "id": "n1",
      "note": "Ask QA",
      "at": "2026-12-30T09:00:00Z",
      "due_at": "2026-12-30T09:00:00Z",
      "snoozed_until": null,
      "repeat": null,
      "watch": null,
      "holder": { "type": "task_card", "data": { "key": "DEMO-1" } }
    }
  ],
  "fired_total": 1,
  "today": [],
  "today_total": 0,
  "watching": 0
}
```

- `person`: whose list it is; a tab may outlive its account.
- `fired`: the latest first. `today`: later than now and before `until`, the soonest first. `at` is `snoozed_until`, else `due_at`.
- `watching`: how many of mine still wait for a status.
- Only boards the person can edit and that are not in the trash.
- `holder`: the element it is attached to, with only what names it: `key` of a card, `kind` and `title` of a module.

## `PATCH /api/boards/{id}/reminders`

Done, Later…, "Done all" and their Undo. Needs edit rights: 403 for a viewer, 404 without access or in the trash.

```json
{ "changes": [ { "id": "n1", "repeat": null,
  "expect": { "due_at": "2026-12-30T09:00:00Z", "snoozed_until": null, "done": false },
  "to": { "due_at": "2026-12-30T09:00:00Z", "snoozed_until": null, "done": true } } ] }
```

- 1 to 500 changes. Every field of `expect` and `to` is given.
- A reminder takes `to` only while it is as `expect` says, compared to the millisecond. One that is already as `to` says counts as changed, so a second click does nothing twice. Undo swaps the two.
- The browser works out the next time of a repeating reminder, and `repeat` names the rule it used: under another rule by now, the reminder is `changed`.
- Answer: `{"changed": ["n1"], "skipped": {"n2": "gone", "n3": "changed"}}`. It is saved before the answer.

## `POST /api/me/reminders/check`

Sets off my status reminders whose task left its status, on every board I can edit, open or not. Trackers are read with my access, with the pause their failing calls for; what a board's poll read within half an interval is not asked for again. Answers `{"fired": 2}`. One tab of a browser calls it at the instance's refresh interval, and only while `watching` is above 0.

Setting one off writes `dueAt` and `watch.changedTo` through the board's room, and only while the reminder still waits for that status.
