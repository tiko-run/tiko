# Plan: People and teams from a webhook

## Storage (Postgres, migration `016`)

- `webhooks`: id, workspace_id, name, kind, secret hash (SHA-256, unique), paused, created_at, created_by; across workspaces like `api_keys`.
- `webhook_deliveries`: webhook_id, at, code, summary (counts or the error by index and field), last 50 kept per webhook; row-level security as in `014_board_copies.sql`.
- Planning people: `key` (nullable) with a partial unique index on `(workspace_id, key)`, and `hook_id` referencing `webhooks` with `ON DELETE SET NULL`, which makes removed webhooks' people hand-kept.
- `source` keeps its two values: an older tiko drops an export's `planning.json` on an unknown one.

## Domain

- `backend/app/domain/webhooks.py`: the webhook model, making, pausing, renaming, replacing the secret, removing; lookup by the secret's hash, then the id; the per-webhook budget for authenticated deliveries; the log. Kinds register a `plan` and an `apply`.
- `backend/app/domain/people_sync.py`: the People and teams kind. `plan(people, delivery, hook_id)` is pure: matching (Decision 8), ownership (11), archive (10), the cap (7), the counts (12). `apply` hands the plan to one port call.
- `Planning.change_person`: name or teams of an owned person raise a conflict naming the webhook; an archive of an owned person writes only `archived`.
- Ports: a Planning repo call that applies a people plan in one transaction under `_lock_workspace`; webhook and delivery repos.

## API

- `backend/app/api/gate.py`: a hook sign-in kind next to `BY_KEY`; `/api/hooks/` is never read with a session; wrong secrets spend a per-address budget.
- `backend/app/api/workspace.py`: `WorkspaceScope` enters the webhook's workspace for a delivery.
- `backend/app/api/hooks.py`: `POST /api/hooks/{id}`, reading at most 1 MB from the stream (`413` past it), then the kind's plan and apply; `planning_changed(workspace)` once after a change.
- `backend/app/api/webhooks.py`: admin routes for Settings (list, make, change, replace secret, remove, deliveries). Off on the demo.
- Wire models: `PlanningPerson` out gets `from_hook: str | None` (the webhook's name); `key` and `hook_id` are never serialized, also in `public.py` and `transfer.py`.

## Web app

- `frontend/src/settings/sections/Webhooks.tsx`: the list, make with the secret shown once, pause, rename, replace, remove, the deliveries table. Admin only.
- People in Settings → Planning: "From <webhook>" next to an owned person, name and teams read-only with the reason.

## Slice 2

- Import… in Settings → Planning → People: CSV or paste, the same `plan` with hand-kept people and no keys, a preview, apply; admin only.

## Guide

- `docs/guide/src/content/docs/webhooks.md`: making a webhook, the shape, `curl`, the Apps Script on a 15-minute time trigger, limits and answers. A line on the privacy page about keys in backups.
