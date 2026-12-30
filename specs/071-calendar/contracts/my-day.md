# Contract: widgets of My day

My day is a set of widgets. It knows where each stands; a widget knows what is in it. This file is what a new widget has to answer, and nothing in it is specific to the first three.

## A widget

Declared in one registry in the web app:

| Field | What it is |
|---|---|
| `id` | Its name in the kept settings; never reused for something else |
| `title` | The heading, and its name for a screen reader |
| `settings` | A parser with defaults: kept settings it cannot read give the defaults, never an error. Fields it does not know are kept when it writes |
| `Component` | Gets its settings, a way to change them, the size of its cell in pixels, and the host |

- The host is how a widget acts on what is around it. It has `showOnBoard(task)`, absent when no open board has the task; it finds the card and closes the sheet.
- A widget does not know whether it is in the sheet, on a full page or anywhere else, and never reaches for another widget.
- It draws its own loading, empty and error states inside its cell. One that throws is replaced by a line in that cell, and the others go on.
- It is mounted only while My day is open. Something that has to go on while My day is closed, such as a running timer, lives outside, and the widget only shows it.

## Data

A widget reads data through a shared query: a key, with parameters when it has them. Widgets that read the same key share one request and one answer, so three widgets with my tasks cost one request per tracker.

- My tasks ([my-tasks.md](my-tasks.md)) are asked for only while My day is open. Read by the numbers, needs attention and the calendar.
- My reminders are the list Home and the alerts already keep (spec 074). Read by needs attention.

## The layout

- Named areas of one grid, written as data next to the registry: numbers across the header, needs attention on the left, the calendar on the right. Below 768px they stand in one column in that order.
- A cell's size never depends on its content.
- One layout for everybody. It is not stored: nobody can change it yet.

## `GET /api/me/day`

```json
{ "widgets": { "calendar": { "view": "week", "dueOnly": false, "hideDone": true, "off": [] } } }
```

What the person changed in their widgets, by widget id. Empty until something is changed. Kept per person and workspace: what is switched off names projects of that workspace's trackers.

## `PATCH /api/me/day`

```json
{ "widgets": { "calendar": { "view": "month", "dueOnly": false, "hideDone": true, "off": [] } } }
```

- Replaces the settings of the widgets named and leaves the others, in one transaction, so two tabs do not undo each other. `null` takes a widget's settings away. Answers with all the settings after the change.
- The server does not read the settings. It checks the merged result: up to 50 widgets, 16 KB in all, ids `^[a-z][a-z0-9-]{0,39}$`, no NUL in strings. Otherwise 422.
- Ids it does not know are kept: a browser with an older page must not erase them.
- 401 without a session, 403 without a workspace. A guest of a public link has none.
- Goes away with the person's membership of the workspace.

## Checked against widgets that do not exist yet

| Widget | What it needs | Fits because |
|---|---|---|
| Meetings of today | Its own access, items with hours | It is a query of its own |
| Workload of a team | Planning data, rights to see it | The same; which team is in its settings |
| Focus timer | Goes on while My day is closed | Its state lives outside |
| Meetings inside the calendar | Data for the days the calendar shows | A query takes parameters |
