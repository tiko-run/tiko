---
description: "Task list for people and teams from a webhook"
---

# Tasks: People and teams from a webhook

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Slice `hooks-people`

- [x] T001 Storage: webhooks, deliveries, a person's key and owner (migration 016)
- [x] T002 Webhook core: sign-in kind in the gate, the webhook's workspace, secret by hash, budgets, the log
- [x] T003 People and teams kind: pure plan, one-transaction apply, the lock on name and teams, nothing leaks
- [x] T004 Settings → Webhooks, "From <webhook>" in People
- [x] T005 Guide, CHANGELOG

## Phase 2: Slice `people-import`

- [x] T006 Import… in Settings on the same plan step
