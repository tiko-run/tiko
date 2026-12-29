# AGENTS.md — rules for AI agents (Claude Code, Codex)

**tiko** — Open-source infinite canvas for your tasks: live cards from your tracker, arranged the way you think
Profile: **oss** ([strategy](docs/playbook/01-strategy.md)). Research: [docs/research.md](docs/research.md). Idea and scope: [docs/brief.md](docs/brief.md). Full playbook: [docs/playbook/](docs/playbook/README.md).

## Hard rules

1. **Main always runs.** Unfinished work lives in `feat/<slice>` branches. `make check` before every merge.
2. **One slice at a time, end to end** (UI → API → domain). No horizontal layers.
3. **A gate is a stop.** At gates G1–G4 (see the strategy) stop and wait for the human's decision.
4. **One command to run:** `docker compose up --build` on a clean machine, following the README.
5. **Works without keys.** Everything external sits behind a port with a mock implementation. Secrets live only in ENV.
6. **Disclose third-party code** in `THIRD_PARTY.md` (libraries, models, datasets).
7. No `git push --force`, `reset --hard`, or deleting branches and tags unless the human explicitly asks.
8. **The repository goes public with its whole history.** No tokens, internal URLs, colleagues' names, real data or screenshots of work systems in commits, tests or fixtures — only made-up data.
9. **Licenses.** The project is AGPL-3.0-only. A new dependency must be permissive or weak copyleft (`make licenses`), so the code can still be dual licensed; no proprietary SDKs that need a production key. A user-visible change gets a line in `CHANGELOG.md` (`Unreleased`).
10. **Everything in the repository is in English**: code, docs, specs, commits, PRs, UI text.

## Principles

- **Product principles first.** Every feature answers "which fog does this clear?" and passes the principles in [Why tiko](docs/guide/src/content/docs/why.mdx). A feature that fails them is reworked or dropped.
- **Think before coding.** State your assumptions. If something is unclear, ask instead of guessing.
- **Simplicity.** Minimum code for the task. No features or abstractions "for later". Won't items from the brief are not built.
- **Surgical changes.** Touch only what is needed, in the style of the surrounding code.
- **Verifiable goals.** Every task has a checkable done criterion (test, curl, screenshot). Prove the result with output.
- **Contract-first.** The API contract (`specs/*/contracts/`) changes only deliberately and with notice.
- **Stay in your zone** when working in parallel.
## UI

Any change a person can see, even one button:

1. Read "How we design" at the top of [DESIGN.md](DESIGN.md) and the entries of the parts you touch. Need comes before looks: say what stays, goes and moves before drawing.
2. Build from what is there: `frontend/src/components/ui/`, `frontend/src/components/`, theme tokens. No native controls, no submenus, no raw sizes, shadows, durations or colors. A piece added with the shadcn CLI is brought to our tokens first.
3. `frontend/src/test/design.test.ts` guards this. It fails → fix the screen, not the rule.
4. Look at it in a browser in light and dark, at 390px and on a wide screen, and update `DESIGN.md` in the same PR.
5. The report or the PR says what was kept, removed and moved and why, and in which themes, sizes and browsers it was seen.

DESIGN.md wins over any design skill: `/impeccable` and `/ui-review` check against it, `/hallmark` is for pages outside the app.

## Coding standards

In full: [docs/playbook/04-coding-standards.md](docs/playbook/04-coding-standards.md). In short:

- A comment explains *why*, not *what*. Usually one line. Docstrings only on public API, one line.
- No commented-out code or decorative banners.
- Formatting and linting by tools (`make fmt`), not by hand.

## Architecture

In detail: [docs/playbook/03-architecture.md](docs/playbook/03-architecture.md).

```text
backend/app/api/       HTTP: routes, schemas, error mapping
backend/app/domain/    business logic, ports, domain errors — tests live here
backend/app/adapters/  port implementations (including mock)
backend/app/config.py  ENV, single entry point
frontend/src/          React/TS: api/ (zod), components/ui/ (shadcn), lib/, index.css (theme)
```

Dependencies: `api → domain ← adapters`. The domain does not import FastAPI or provider SDKs.

## Commands

| Command | What it does |
|---|---|
| `make check` | lint + tests — the gate before merge |
| `make licenses` | dependency licenses compatible with AGPL-3.0 and dual licensing |
| `make up` / `make down` | start / stop compose |
| `make smoke` | core scenario against the running stack |
| `make dev-api` / `make dev-web` | local run with hot reload |
| `make fmt` | auto-format |

## Pipeline

The phase is in `.launch/state.json`. Continue with the `/pipeline` skill (Claude) or by hand following the table in [docs/playbook/README.md](docs/playbook/README.md). Specs: spec-kit in `specs/`, principles: `.specify/memory/constitution.md`.

## Experience

The experience library is `library/` in launchpad (path: `launch home`). Before choosing a tool or when an error looks strange, search it (`rg -il '<key>' "$(launch home)/library"`). New pitfalls and findings — `/lib-add`, project results — `/retro`.

## Definition of Done for a task

- [ ] Done criterion met and shown (test output / curl / screenshot)
- [ ] `make check` green
- [ ] Main runs
- [ ] New ENV variables in `.env.example` and README
- [ ] New dependencies in `THIRD_PARTY.md`, `make licenses` green
- [ ] User-visible change in `CHANGELOG.md`
- [ ] Conventional commit message
