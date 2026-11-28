---
description: "Task list for people and teams from a webhook"
---

# Tasks: People and teams from a webhook

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Slice `hooks-people`

- [ ] T001 Storage: webhooks, deliveries, a person's key and owner (migration 016)
- [ ] T002 Webhook core: sign-in kind in the gate, the webhook's workspace, secret by hash, budgets, the log
- [ ] T003 People and teams kind: pure plan, one-transaction apply, the lock on name and teams, nothing leaks
- [ ] T004 Settings → Webhooks, "From <webhook>" in People
- [ ] T005 Guide, CHANGELOG

## Phase 2: Slice `people-import`

- [ ] T006 Import… in Settings on the same plan step
