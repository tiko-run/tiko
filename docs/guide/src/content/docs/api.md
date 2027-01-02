---
title: API
description: Read and arrange your boards and search your tasks from a script, with an API key.
---

The API under `/api/v1/` lets a script read what you see in tiko: your boards, what is on them and the tasks of your trackers. With a key that can write, it also adds to boards and lays them out.

- **Sign-in:** every call needs an [API key](../api-keys/) in the `Authorization` header.
- **Every field:** each call with its fields, errors and samples is in the [API reference](../reference/). Your tiko serves the same schema at `/api/v1/openapi.json`.
- **From an AI agent:** the same calls over MCP, see [Connect your AI agent](../ai-agents/).

This page walks through what the API is for; the reference is the source for every field.

## Boards

```bash
curl -H "Authorization: Bearer tiko_…" https://tiko.example.com/api/v1/boards
```

Lists every board the key reaches, newest change first, with your role, whether the board has a public link or is shared with everyone, and its link. Reference: [List Boards](../reference/operations/list-boards/).

`GET /api/v1/boards/<id>` gives an outline of one board: its frames with how many cards, notes and other elements each holds, and what lies outside them. Reference: [Read Board](../reference/operations/read-board/).

- `?frame=<frame id>` gives what is in one frame, `?elements=all` everything.
- Narrow the elements down with `kind=` (repeat it for several kinds), `status=` (cards whose task has that status), `done=true` or `done=false`, and `outside_frames=true`. Filters combine, and any of them reads elements without `elements=all`: `?done=true&outside_frames=true` gives the finished cards nobody has filed yet.
- `compact=true` gives each card its task's title and status only and leaves out empty fields, so a big board fits in fewer pages.
- Elements come 500 at a time; when `more` is true, ask again with `&after=<id of the last element>`.

What an element looks like:

- `kind` is `card`, `note`, `text`, `code`, `shape`, `frame`, `arrow`, `image`, `module` or `timer`. A `code` block has its `title`, `text`, `language`, whether it is `collapsed` and `numbered`, and its `marked` lines, counted from 1.
- `x` and `y` are its place on the board, whatever frame it sits in; `frame` names that frame. `w` and `h` are its size; a card is 320 by 50, the room a layout keeps for it, and grows taller when someone opens it.
- A card carries its tracker and key, and the task as the tracker shows it: title, status, assignee, due date, link and when tiko last read it. Cards are read again when the copy tiko holds is older than the board's refresh interval, with your own tracker credentials. A task you cannot see comes back as its key only.
- An arrow names the elements it joins in `from` and `to`; an end that points at nothing is `null`. Its `label` holds the words on it, empty when it has none.

What people change on the board itself, such as notes, frames and where cards sit, shows in the API within about 10 seconds. Task fields follow the refresh interval above.

## Gantts

The outline lists the board's modules under `modules`, each with its `id`, its kind in `module` (`gantt`), its title and, for a Gantt, how many rows it holds.

```bash
curl -H "Authorization: Bearer tiko_…" https://tiko.example.com/api/v1/boards/<id>/modules/<gantt id>
```

Reads the plan as the Gantt draws it, all rows at once, collapsed or filtered out on screen or not. Reference: [Read Module](../reference/operations/read-module/).


- Rows come in the order you see them, with `parent` and `depth` for the tree. A task row carries `key`, `source` (its tracker) and `task`, as a card does; a plain row carries its `title`.
- `start` and `end` are the dates the bar shows. `dates` says where they come from: `tracker` for a row that follows the tracker (`guessed` names a side the tracker has no date for, drawn a week from the other), `own` for dates set on the plan, and `stored` for a row that follows the tracker while its task cannot be read right now.
- `tracker` appears where the task's own dates differ from the bar, as the dashed frame does on screen. A parent row carries `span`, the dates its whole branch covers.
- `done: true` marks a row that is [done](../gantt/#track-progress): ticked on the plan, or done in the tracker for a task row. A parent row carries `progress`, `{done, total}` over the rows of its whole branch.
- With Planning on, a row carries its `stages`, with the type and the people on each, and the values of the columns the Gantt shows. Each comes with its id and name, since two people may share a name.
- `milestones` and `links` complete the plan; a link means its `to` row starts after its `from` row ends.

### Changing a plan

A key that writes puts an empty Gantt on a board with `POST /api/v1/boards/<id>/modules` (`start`, `end`, and optionally `title`, `scale`, `x`, `y`, `id`), and changes one with a list of steps:

```bash
curl -X PATCH -H "Authorization: Bearer tiko_…" -H "Content-Type: application/json" \
  https://tiko.example.com/api/v1/boards/<id>/modules/<gantt id> \
  -d '{"steps": [
    {"op": "add_row", "id": "pay", "title": "Payments"},
    {"op": "add_row", "task": "DEMO-14", "parent": "pay"},
    {"op": "update_row", "id": "search", "shift": 14}
  ]}'
```

- Steps apply in order and all or none: if one fails, nothing changes, and the error names it, such as `step 2 (update_row): row search not found`.
- `add_row` takes a `title` or a `task` (a key or a link), a `parent`, and `after`: a sibling's id, `null` for first, left out for last. Its own `id` lets later steps in the same call name it. A task row follows its tracker's dates; a task already in the plan is refused.
- `add_row` with a `task` also takes `bring`: group ids from `POST /api/v1/tasks/relations` (`{"tasks": ["DEMO-4"]}` answers each task's groups, such as `children`, `subtasks` or `link:10000:in`, with their tasks and counts). Child issues and sub-tasks land under the new row, linked tasks right after it, and links the tracker marks as blocking become dependency lines, unless the pair already has one, one row sits under the other, or the plan holds its 400 lines. `deeper: true` brings one more level under the children. A row added earlier in the same call moves under its parent instead of being added twice. The answer's `brought` says per step what came, what was already in the plan, and what did not fit. The rules a plan keeps for the web app show in its `bring`; a call is not changed by them. Brought tasks do not count toward the 50.
- `update_row` changes `title`, `start`, `end`, `done`, `follow`, links a plain row to a `task`, sets `values` of the fields the Gantt shows as columns, and `shift` moves a row with its branch and stages by whole days. A row that follows its task takes no dates until `follow` is `false`; a row cut into stages takes `shift` instead.
- `move_row` takes a row with its branch to another `parent` and place; `remove_row` lifts its children a level up, or takes them along with `branch: true`; `set_range` changes `start`, `end` and `scale`.
- With Planning on, `add_stage` cuts a row into stages (`row`, `type`, `start`, `end`, `people`, with ids from Planning), `update_stage` changes one, ticks it `done` or sets its `flag` (`{"kind": "risk" | "blocker", "reason": "…"}`, `null` clears it), `remove_stage` takes it away. A row cut into stages spans them, as on screen; a parent's stages are hidden, so they go on its rows.
- `add_milestone`, `update_milestone` and `remove_milestone` keep the plan's milestones; `link` and `unlink` take `from` and `to`, where `to` waits for `from`.
- The answer holds the rows the call touched, the ids each step made, in `kept` rows that stayed on their tracker's dates when their branch shifted, and in `brought` what each `bring` brought.
- A Gantt the key added is its own. Someone's hand-made plan needs a key with [full access](#full-access-and-saved-copies). Every change saves a copy of the board first, so **Saved copies** can put the plan back. Calls in a row with nobody else editing in between share one copy. At most 50 steps of a call name a task.

`POST /api/v1/boards/<id>/modules/<module>/move` takes rows to another Gantt on the board: `{"rows": [...], "to": "<module>", "parent"?, "after"?}`. Each row brings its branch, dates stay, and the answer lists the rows as they stand there, the ids that had to change in `renamed` and the links to rows left behind in `unlinked`. If the other Gantt already plans one of the tasks, nothing moves. The key must be allowed to change both Gantts.

## Planning

`GET /api/v1/planning` gives the lists the Gantts plan with: stage types, people with their teams and the time off still ahead, fields, and the workspace's days off from today on. Reference: [Read Planning](../reference/operations/read-planning/).

- With Planning off, it says only `{"enabled": false}`.
- A key for chosen boards gets only the people, types and fields those boards' Gantts use.

`GET /api/v1/planning/people/<id>/workload?from=2026-11-09&weeks=12` shows how busy one person is, as Settings does: for each week from that Monday, how many stages they are on, whether two overlap on a working day and whether they are away, and the stages themselves. Up to 26 weeks. Reference: [Read Workload](../reference/operations/read-workload/).

- A stage on a board the key does not reach shows only its dates.
- A key for chosen boards counts only the stages on its boards.

## Writing

A key with read and write access can change the boards you can edit:

| Call | Does | Reference |
|---|---|---|
| `POST /api/v1/boards` | Makes a new board | [Make Board](../reference/operations/make-board/) |
| `PATCH /api/v1/boards/<id>` with `{"name": "…"}` | Renames a board | [Rename](../reference/operations/rename/) |
| `POST /api/v1/boards/<id>/elements` | Adds notes, text, code blocks, shapes, frames, cards (by a task key or link) and arrows | [Add Elements](../reference/operations/add-elements/) |
| `PATCH /api/v1/boards/<id>/elements` | Moves and resizes elements, puts them in and out of frames, and changes their look | [Change Elements](../reference/operations/change-elements/) |
| `POST /api/v1/boards/<id>/arrange` | Lays cards out as a grid or in a column per status, in a frame or below the board, sorted as you ask, and can size the frame to fit them. Only the cards you name move. | [Arrange](../reference/operations/arrange/) |
| `POST /api/v1/boards/<id>/elements/remove` | Removes elements | [Remove Elements](../reference/operations/remove-elements/) |

- **Placing:** without `x` and `y`, new elements are laid out in rows below what is on the board, or inside the frame you name, which grows to hold them.
- **Arranging:** a grid fills as many columns as fit the frame, or the number you give in `columns`. `order` sorts the cards by `key` (DEMO-9 before DEMO-10) or by `status`, and `fit: true` makes the frame just big enough for what it holds.
- **Retries:** give each element your own `id` and a retry never adds it twice.
- **Arrow labels:** an arrow takes a `label`, the words on it, when you add it: `{"kind": "arrow", "from": "<id>", "to": "<id>", "label": "blocks"}`. `PATCH …/elements` with `{"id": "<arrow>", "label": "…"}` changes the label of an arrow you drew, and an empty one removes it. Where the label sits and how it looks stay in the web app. An arrow's ends never change: remove it and draw another.
- **Look:** `color`, `bold`, `size` (`small`, `medium`, `large`), `opacity` (10 to 100 in steps of 5), `rotation` (degrees), and a shape's `stroke` (1, 1.5, 3) and `dash`. A code block's `language`, `collapsed`, `numbered` and `marked` lines count as its look too, so a key may fix the language of a block a person made. New elements take the same fields; a code block holds up to 10,000 characters of `text`. A field an element does not have in the web app, such as bold on a frame, is refused.

```bash
curl -H "Authorization: Bearer tiko_…" -H "Content-Type: application/json" \
  -d '{"elements": [{"id": "qa-note", "kind": "note", "text": "Blocked on QA", "frame": "<frame id>"}]}' \
  https://tiko.example.com/api/v1/boards/<id>/elements
```

What people made stays theirs: a key moves and restyles any element, but changes the text of, and removes, only what was added through the API by you, unless it has full access (below). Text people wrote never changes behind their back, and nothing they made disappears. During a vote, the elements in it keep their words and look.

`font_size` (pixels, 8 to 144), `align` (`left`, `center`, `right`) and `valign` (`top`, `middle`, `bottom`) on notes, texts and shapes; `hidden` on a frame; `stack` on a note. `font_size` wins over `size`, and a later `size` takes it off. On a note it is the largest size, as the text shrinks to fit. A hidden frame still answers with what it holds: `hidden` tells you people do not see it.

Notes, texts and shapes take `markdown` in place of `text`: `**bold**`, `*italic*`, `~~struck~~`, `[words](https://…)`, and lines that start with `- ` or `1. `. Other Markdown is shown as typed, and a backslash makes a sign literal. Reads give `text` as the words alone, always, and `markdown` when there are marks. Changing `text` takes the marks off. A note written earlier with `**` in its `text` stays as it is: send it again as `markdown`.

`locked: true` in a change keeps any element but an arrow or a reminder in place, for everyone, and every element that can be locked says whether it is `locked`. The rows of a locked Gantt still change. Any other call that would move, change or remove a locked element is refused whole with `409 element_locked`; so is adding to a locked frame that would have to grow. Send `locked: false` first, or in the same change as the move; to remove the element, unlock it in a call before.

### Trying a change first

Add `"dry_run": true` to a change, a removal, an arrangement or a Gantt's steps, and tiko answers as if it made the change, without making it: nothing on the board moves, nobody with it open sees anything, and no copy is saved. Show the answer to the person, then send the same call without it.

- The answer says `"dry_run": true`. Errors are the ones the real call would give.
- `overwrote` lists people's elements, arrows and reminders the call would change the words of or remove; every write answer carries it.
- A dry removal answers what would go in `removed`, arrows that go with removed elements included; the real one answers `204` as before.
- Ids you did not give are new on every call: give your own ids to get the same elements from the real call.
- The board may change between the two calls; the real call is planned again on the board as it then is.

### Reminders

A reminder is an element of kind `timer`. It belongs to the person of the key, as one they set by hand: it rings on any page of tiko they have open, waits on their [Home](../home/#needs-attention), and also rings for others who have the board open. Nothing reaches anyone without an open tiko tab.

- At a moment: `{"kind": "timer", "note": "Call legal", "at": "2026-11-12T15:00:00+01:00"}`, with `repeat` (`daily`, `weekdays`, `weekly`) if it should come back. Give `on` with an element's id to hang it on a card, note, shape, text, picture or Gantt; without it, it stands alone.
- When a task moves: `{"kind": "timer", "ref": "PROJ-12"}` goes off when the task leaves the status it has now, or the one you give in `status`. It sits on the task's card, so the card must be on the board; when several cards show the task, name one in `on`. tiko notices the move while a page of it is open in the browser of the person the reminder belongs to, on any board.

- **Limit:** a board holds at most 50 reminders that have not gone off and been marked done; one more is refused with `409 timer_limit`.
- **Past moments** are refused.
- **Changes:** `PATCH …/elements` changes the `note`, `at` and `repeat` of reminders you added; removing an element you added takes your reminders on it along.
- **Done:** `{"id": "<reminder>", "done": true}` ticks a reminder done, `false` brings it back. A repeating reminder is not ticked: give it a new `at`, or `"repeat": null` first. A reminder someone set by hand changes only with a key that has full access.
- **Moving:** a reminder on an element goes wherever the element goes and takes no place of its own. `{"id": "<reminder>", "on": "<element>"}` hangs it on another element, `"on": null` sets it free where it is. A free reminder takes `x`, `y` and a `frame`, as when you add it.

### Full access and saved copies

A key with full access changes the text of, and removes, anything on boards you can edit, once an admin allows it in **Settings → People and access**. Before a call changes people's work, tiko saves a copy of the board; one tidying session makes one copy, and work someone does in between gets a copy of its own.

- `GET /api/v1/boards/<id>/copies` lists the copies, newest first: when, by whom, and whether it came before a key's change or a restore.
- `POST /api/v1/boards/<id>/copies/<copy>/restore` puts the board back as that copy has it, for everyone at once. It needs a key with full access. The board as it is now is saved first, so a restore can be undone the same way. During a vote it is refused.
- A board keeps its newest 20 copies, for up to 14 days.
- In the web app, anyone who may edit the board finds them under **Saved copies** in the board menu and restores one there, with no agent needed.

### How writes behave

- **Whole or nothing:** if one element breaks a rule, the board stays as it was and the answer says why.
- **Live:** people with the board open see the change at once.
- **Public boards:** a key for all your boards does not write to a board with a public link. To write there, make a key for chosen boards and choose it.

## Tasks

```bash
curl -H "Authorization: Bearer tiko_…" -H "Content-Type: application/json" \
  -d '{"source": "jira", "query": "project = PROJ AND status = \"In Progress\""}' \
  https://tiko.example.com/api/v1/tasks/search
```

`source` picks the tracker. Reference: [Search](../reference/operations/search/).

| `source` | `query` takes |
|---|---|
| `jira` | JQL |
| `linear` | The JQL of [Linear queries](../linear/#many-issues-by-a-query), or a saved view link. Linear gives no count past one page: then `total` counts what came back and `more` is true |
| `todoist` | A [Todoist filter](../todoist/#many-tasks-by-a-filter), without a comma. Open tasks only, with no count past one page, as for Linear. In the next release |
| `caldav` | Words of the title |
| `demo` | Quoted words, as the card tool does |

GitHub has no search here; add a GitHub card by its key or link.

## Limits

Each person has a budget per minute, whatever key they use:

| Calls | Per minute |
|---|---|
| Reads | 120 |
| Writes | 60 |
| Task searches, on top | 20 |

Adding cards counts as a search too, since tiko asks your tracker about them. Over it, the API answers `429` with `Retry-After` in seconds.

## Errors

Every error has the same body:

```json
{"error": {"code": "not_found", "message": "board not found"}}
```

- A board the key does not reach answers `404`, the same as a missing one.
- When your tracker refuses your credentials, the answer is `403 tracker_unauthorized`: reconnect it in **Settings → Connections**.
- When trackers answer too slowly to take one more question, the answer is `429 tracker_busy`. Your tracker was not asked, so the call is safe to repeat after `Retry-After` seconds. Reading a board never fails this way: its cards come as tiko last saw them, and `fetched_at` of each tells when that was.

The full list of codes per call is in the [API reference](../reference/).

## Stability

Everything under `/api/v1/` only grows: new fields, element kinds and calls may appear, nothing is removed or changes meaning. Write clients that ignore what they do not know. A change that breaks this would come as `/api/v2/`, with `/api/v1/` kept working for at least six months and announced in the changelog.
