# Plan: A support sheet for every tracker

No storage, no new ENV, no new dependency, no change of any API answer.

## Domain

- **`backend/app/domain/support.py`** (new, imports nothing from `domain/`): frozen dataclasses `Works(note="")`, `NotYet(issue)`, `No(reason)`; `Search(by, note="")` is a `Works` with `by: "query" | "titles"`; `Support` with the eleven capabilities of spec Decision 5 as required fields. An empty reason or an issue number below 1 raises when the sheet is made.
- **`sources.py`**: `Source` gains a required `support`, loses `search`, `prefixes` and every default. Each of the five descriptions spells out all its fields. Two small properties, `search_by` (`"query"`, `"titles"` or `None`) and `has_prefixes`, read the sheet, so callers stay as short as today.
- **`ports.py`**: a protocol `JiraChoices` with `source_id`, `date_fields` and `link_types`, for the two lists Settings → Jira reads from the concrete Jira adapter today. `CalDavSource` in `domain/caldav.py` already covers `lists` and `find_tasks`. `DemoTasks` becomes a `TaskProvider` with `set_status`, so the guard sees it.

## Readers of the old fields

| Place | Reads now | Reads after |
|---|---|---|
| `api/v1/tasks.py`, `SearchIn` and `search` | `source.search` | `source.search_by` |
| `api/mcp.py`, the source list of the search tool | `s.search` | `s.search_by` |
| `api/deps.py`, `query_provider` | `found.search` | `found.search_by` |
| `domain/sources.py`, `prefix_choice` | `found.prefixes` | `found.has_prefixes` |
| `api/settings.py`, date fields and link types | the concrete adapter | `JiraChoices` |

The list the MCP tool offers and `openapi.json` must come out byte for byte the same.

## Guards, `backend/tests/test_support_sheet.py`

- `ASSIGNED` maps every name to a capability, to `core` or to `own`, what serves one tracker only.
- Names come from the code: the members of `TaskProvider`, the members of every protocol under `app.domain` with a `source_id` (its own or inherited), and `Task.model_fields`. An unknown name fails with "assign `<name>` in ASSIGNED: to a capability every sheet answers, or to the core". A name in `ASSIGNED` that the code no longer has fails too.
- The collector takes the modules as an argument, so it is tested on a made-up protocol.
- A second guard: `api/` and `domain/` import nothing from `app.adapters`. True today, unchecked.

- A third: only CalDAV is searched by titles, because its route and picker are wired by name.

## Contract suite, `backend/tests/trackers/`

- `bench.py`: the `Bench` base and its switches (spec Decision 11).
- One file per tracker: `jira.py` with both benches, `github.py`, `linear.py`, `caldav.py`, `demo.py`. Each builds the app through `create_app` with a fake transport and two signed-in people, each with a valid credential, and connects them through the real settings routes.
- `test_core.py` and `test_capabilities.py`, parametrized over the benches. `BENCHES` in `benches.py` must cover every id in `SOURCES`, `jira` twice.
- Every public method of a provider from `deps.providers` is named by a port or listed with a reason. A port of one tracker names methods for that tracker only: `set_status` of the demo must not cover for `set_status` of Linear.
- Rate limit, error, no network and a refused credential are switches of the bench, in front of every fake. Read calls, hosts and leaks are checked after every scenario, not in one of their own.
- No route looks up a CalDAV task by its id, so there the lookup asks the reader the request gets.
- Capability scenarios are registered by field name; a field of `Support` without one fails.
- **Reading through the app.** A request's providers come from `deps.providers`, wrappers included. The bench reaches them by HTTP where a route exists (`/api/tasks/resolve`, board refresh, `/api/v1` search and relations, the planning field list, the public board) and asserts on JSON. Dates, priority and labels are read from `/api/tasks/*` and the board refresh: v1 search does not carry them. The absent side of `search` calls the provider itself (spec Decision 6).
- **Clock.** `create_app` gives readers no clock. It gains one optional `clock` argument, passed to the GitHub, Linear and CalDAV readers; `settle()` moves it. Benches refresh through the board route, which has no cache window; the window of v1 compares real time and stays with its own tests. Jira's caches of fields, vocabulary and prefixes run on real time too: a bench does not change those within a test. One step of `settle()` stays under the hour after which an idle reader is dropped.
- **Fakes to extend**, in the tracker's own wire format:
  - Jira, both: labels; only the requested `fields`; one query that finds a task and one that finds none; Cloud takes a second login.
  - GitHub: nothing for sub-issues, dependencies and field values, which have endpoints of their own (#488, #489).
  - Linear: relations; only the fields named in the query; the agreed filter applied; issues only one key can see.
  - CalDAV: an attendee; a second user.
  - GitHub's client is the only one that follows redirects by itself; it gets one redirect test in `test_github.py`.
- Existing tracker tests stay. A test that a shared scenario repeats word for word is removed in its own commit.

## Guide and web app

- `scripts/trackers.py` prints, per source, id, name, what a person connects and the sheet as JSON; `make trackers` writes `docs/guide/src/data/trackers.json`. A test compares them, as `test_api_reference.py` does for the API.
- `docs/guide/src/components/TrackerTable.astro` renders it, and `docs/guide/src/lib/trackers.ts` writes the same into the page's Markdown twin, in `trackers.md`, which becomes `trackers.mdx` with the same URL. Trackers are columns; the table scrolls inside its own box on a phone. A cell says "Yes", "Not yet" with the issue link, or "No"; notes and reasons follow the table as text, not in tooltips.
- `frontend/src/sources/registry.test.tsx` reads the same JSON (spec Decision 15), with `?raw` as `design.test.ts` reads `DESIGN.md`: the frontend image is built without `docs/`, and an import would break it. For it to have something to ask, the registry gains `search`, with the sheet's own `query` or `titles` and the hint of the query field; the prefix choices come from `TOKEN_SOURCES` with a `prefixNoun`; the card tool's tabs in `Toolbar.tsx` and the choices of the Key prefixes list in `MyTracker.tsx` come from the registry instead of `linear` and `caldav` by name. The screens look the same as before.

## Facts checked, 2026-12-29

| Fact | Source |
|---|---|
| GitHub issues have Priority, Effort, Start date and Target date fields | [GitHub changelog](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available) |
| GitHub answers sub-issues, dependencies and field values of a public issue without a token | asked for an issue of `tiko-run/tiko`, `200` for each |
| A Linear issue has `relations` and `inverseRelations`, no planned start date and no custom fields; its project, cycle and estimate can be Gantt columns (#491) | Linear's published GraphQL schema |

## Risks

| Risk | Answer |
|---|---|
| The suite finds bugs in shipped adapters | Small ones are fixed here in their own commits, large ones get an issue; the scenario stays |
| Six apps make `make check` slow | One app per test, as in the API tests, so no switch leaks into the next scenario; the time before and after goes into the PR |
| The guards annoy more than they help | They ask for one line per new method; the message names the file |
| `Toolbar.tsx` is touched by a parallel branch | Step 3 comes last and takes `main` in first |
