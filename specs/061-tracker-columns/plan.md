# Plan: Gantt columns from tracker fields

## Storage (Postgres)

A merged migration is never edited; each slice that changes the schema adds its own.

- `017` (slice 1): `standard` is set to `false` for Priority, Size and Team and stops guarding archive. `_seed` stays `ON CONFLICT DO NOTHING`: with no delete it never brings a row back, so existing workspaces keep their rows. The field cap counts `WHERE NOT archived`; Restore runs the same count.
- `018` (slice 2): `planning_fields` gains `type` (`text` default, `number`, `list`) and `options` jsonb.
- `019` (slice 3): `planning_fields` gains `kind` (`own` default, `tracker`), `source`, `site` and `tracker_field`.
- `task_snapshots.data` holds `fields: {field_id: [str]}` next to `rows`; no schema change.

## Domain

- `planning.py`: `PlanningField` gains `kind`, `type`, `options`, `source`, `site`, `tracker_field`; `FieldIn` takes them; `change_field` lets options be added and removed, refuses a type change, and refuses Restore at 50 active. A cap of 20 tracker fields per source.
- `modules/gantt.py`: `MAX_COLUMNS = 10`.
- `gantt_steps.py` (`_values`): a value for a tracker field answers `422`; a value that does not fit a `number` or `list` field answers `422`. The step runner already has the workspace's Planning at hand.
- `tasks.py`: `Task.fields: dict[str, list[str]] = {}`, apart from `rows`.
- `ports.py`: `KnowsFields` next to `KnowsRelations`: `short_fields() -> list[TrackerField]` (id, name, type, project) for the picker.

## Adapters

- `jira_dc.py`: the site field list already read for start dates (`_site_fields`, 10 minutes per site and token) also yields short fields by `schema` type and system id; a renderer per type turns a value into `list[str]` (spec Decision 8). The wanted ids reach the provider as a callable when it is built, like the start field, and join `FIELDS + starts` in `resolve`, `_fetch`, `search` and `related`; `jira_cloud.py` inherits, plus its `bulkfetch`.
- `demo.py`: `KnowsFields` with three made-up fields and values on the demo tasks.
- `api/deps.py` `providers`: passes the workspace's tracker field ids per source.

## API

- `api/planning.py` field routes take the new attributes; a route `GET /api/planning/sources/{source}/fields?q=` lists short fields for the picker.
- API v1 and MCP: field out gains `kind`, `type`, `options`, `source`; tracker values joined by ", " in `read_gantt`; regenerate `specs/046-api-mcp/contracts/openapi-v1.json` and `docs/guide/openapi.json`.
- `transfer.py` (`.tiko`): fields carry kind, type, options, source and site; `adopt` keeps a tracker field when a source of the same kind has the same site host, else a `text` field.

## Web app

- `frontend/src/modules/gantt/fields.ts`: `MAX_COLUMNS = 10`; type checks for `number` and `list`.
- `GanttColumns.tsx`: "+" opens two paths, own (name, type, options) and "From a tracker" (source, then a searchable field list with type, id and project); the Gantt cell editor follows the type (number input, select of options); a tracker cell is read-only with a tooltip and never inherits.
- `filters.ts`: tracker values filter by item; `team` keeps people's teams.
- Settings → Planning: archived fields out of the count; Restore says why at 50; Priority, Size and Team archivable; list options editable.

## Guide and changelog

- `docs/guide/src/content/docs/gantt/`: columns of your own with types, columns from a tracker, the short types, read-only and per-person values.
- A CHANGELOG line per slice.
