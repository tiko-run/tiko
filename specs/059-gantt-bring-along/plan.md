# Plan: Bring a task's children and links into a Gantt

## Port and API

- `backend/app/domain/ports.py`: an optional `KnowsRelations` protocol, checked at runtime like `KnowsPrefixes`, with one method: `related(keys, links: bool) -> list[Related]` (the task, the key it relates to, `under` or a link type id, direction and label, whether the tracker marks it blocking). One level only.
- `backend/app/domain/relations.py`: grouping, counting, the 100-per-group and 500-per-call caps, the deeper level as a second `related(brought_keys, links=False)`; pure.
- `backend/app/api/tasks.py`: `POST /api/tasks/relations` (refs, links, deeper) answers groups with their tasks; the client lands from that answer, so there is no second fetch. The route puts the tasks into the board's snapshots (`snapshots.put_many`, as `search_tasks` does), so brought rows refresh with the poll.
- Wrappers: `PersonalGitHub` delegates; the shared tokenless GitHub reader answers nothing (REST sub-issues are a call per issue against 60 an hour); `NotConnected` has no relations.

## Trackers

- **Jira Data Center** (`jira_dc.py`): Epic Link and Parent Link are found in `/rest/api/2/field` by `schema.custom` (`com.pyxis.greenhopper.jira:gh-epic-link`, `com.atlassian.jpo:jpo-custom-field-parent`), widening the existing `JiraDateFields` cache, and queried as `cf[id] in (…)`, asking those fields back to know whose child each is. Sub-tasks and links come from one search `key in (…)` with `subtasks` and `issuelinks`; direction from `outwardIssue` / `inwardIssue`, group id from `type.id`. A probe on real 9.x and 10.x sites gates the slice: `cf[id] in (…)`, what Parent Link returns.
- **Jira Cloud** (`jira_cloud.py`, overriding the Data Center method): `parent in (…)` covers epic children, sub-tasks and higher levels; sub-tasks told apart by `issuetype.subtask`. Paging by `nextPageToken` is new code: the adapter reads one page today.
- **Demo** (`demo.py`): made-up relations for a few seed tasks.
- **Linear**: sub-issues in slice 1, one query `issues(filter: {parent: {id: {in: identifiers}}})` per hundred keys, as the poll already filters by identifier. Slice 5: `relations` and `inverseRelations`, `related` merged into one group; read the schema by introspection first; chunk by about ten issues for the complexity limit.
- **GitHub** (slice 5): `sub_issues`, `dependencies/blocked_by` and `blocking`, 100 per page.

## Web app

- `frontend/src/api/tasks.ts`: `relations`.
- `frontend/src/modules/gantt/bring.ts`: landing, pure, taking given ids and today (no `newId()` or `today()` inside), with `bring.fixtures.json` shared with pytest for the API slice. The same function runs dry for the button's count.
- `frontend/src/modules/gantt/BringWindow.tsx`: the window under Add and from a row's menu; one block per tracker and type.
- Rules (slice 3): `bring` added to `schema.ts` and `backend/app/domain/modules/gantt.py` in the same change (zod strips and `_Strict` ignores unknown keys, so a one-sided deploy would drop rules on the next write); caps 20 rules × 10 groups, ids and labels up to 100 characters.

## API slice

- `Context.brought`: per step, the related tasks with route-made ids, so retries and dry runs give the same rows; the engine filters and lands with the shared landing cases; one tracker call for all steps under `search_budget`; `brought` per step in the answer.

## Probe (2026-11-28, a real Data Center site)

- `cf[<Epic Link id>] in (A, B)` returns both epics' issues in one search, each with the field holding its epic's key.
- `parent in (EPIC)` returns nothing for an epic's issues on Data Center; it returns sub-tasks only. Epic Link is required there.
- `cf[<Parent Link id>] in (…)` is valid JQL; the site's projects may not use the field at all.
- `issuelinks` holds `type.id`, `type.inward`, `type.outward` and either `inwardIssue` or `outwardIssue`. On issue X a link with `outwardIssue` Y reads "X <outward> Y" (X blocks Y); with `inwardIssue` Y it reads "X <inward> Y". Sites also carry hierarchy-like link types (parent-child, "contains"); they are ordinary link groups.
