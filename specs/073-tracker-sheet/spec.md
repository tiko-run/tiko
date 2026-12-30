# Feature Specification: A support sheet for every tracker

**Status**: G2 approved 2026-12-29; architecture review applied; EGM review applied 2026-12-30, before step 2.

**Input**: Each new tracker takes long to add, and nothing says when it is finished. Trackers already differ and no record shows it: tiko does not read GitHub's search, sub-issues or issue fields, nor Linear's links. Every new feature, such as writing back to a tracker, will widen the gap. Builds on [spec 013](../013-task-sources/spec.md) (a source is an adapter) and [spec 053](../053-linear/spec.md) (a source is described once).

## Why

- Which fog does this clear: "will this work with my tracker?" The guide answers it per feature, and the answer comes from the code.
- For whoever adds a tracker, "done" becomes a list that tests check instead of memory.
- Principle: Truth, in [Why tiko](../../docs/guide/src/content/docs/why.mdx). tiko does not claim support it has not tested.

## Terms

- **Source**: a tracker as `backend/app/domain/sources.py` describes it: `jira`, `github`, `linear`, `caldav`, `demo`.
- **Capability**: a tiko feature that depends on what the tracker offers, such as search, children or a due date.
- **Core**: what every tracker must do. It has no opt-out.
- **Support sheet**: one answer per capability for one source.
- **Bench**: the test setup of one tracker: the app on top of the tracker's fake API, with an agreed set of tasks. Jira has two, Data Center and Cloud; the demo's runs on its own made-up tasks.

## Decisions

### The sheet

1. **One sheet per source, a required part of its description.** It is a frozen dataclass with one field per capability and no defaults, so a missing answer fails at import. It lives in a module of its own that imports nothing from `domain/`. The other fields of `Source` lose their defaults too: today a new tracker that forgets one silently gets Jira's key shape, no guest link and no usage stats.
2. **Jira has one sheet.** Data Center and Cloud share a source id, every reader of the sheet knows only that id, and today their answers are the same. Both benches must prove it. When they first differ, the sheet is split.
3. **Three answers.** Code never reads the notes and reasons; they are for people.
   - `Works(note)`: supported, and the contract tests prove it. The note is optional and names a limit, such as "from the milestone". For `search` it is `Search(by)`, by `query` or by `titles`.
   - `NotYet(issue)`: the tracker allows it, tiko does not do it yet. It carries the number of a public issue.
   - `No(reason)`: the tracker has no such thing, or tiko decided against it for a product reason. One sentence that a person can read in the guide. "Nobody got to it" is a `NotYet`.
4. **The sheet is the only record.** `Source.search` and `Source.prefixes` go away; code that reads them asks the sheet. The web registry keeps a copy of the search form, checked by a test (Decision 15).

### Capabilities at the start

5. The sheet starts with what tiko does today. Write-back is not listed: its capabilities arrive with its own spec, one per thing written (status, dates, assignee), because trackers differ on each. The table is the state of 2026-12-29; from step 1 on the code is the truth and the table is not updated.

   | Capability | Jira | GitHub | Linear | CalDAV | Demo |
   |---|---|---|---|---|---|
   | `search`: many tasks at once | by query | not yet | by query | by titles | by query |
   | `prefixes`: a bare key like `ENG-12` | works | no: a key has no prefix, it names the repository | works | no: ids mean nothing to people | works |
   | `assignee` | works | works | works | no: task apps do not write one | works |
   | `priority` | works | not yet: issue fields | works | works | works |
   | `labels` in the mini-card | not yet | works | works | works | no: the made-up tasks have none |
   | `start` | works, from a field named Start date or Target start, or the one an admin chose | not yet: issue fields | no: issues have none | works | works |
   | `due` | works | works, from the milestone | works | works | works |
   | `children` | works | not yet | works | not yet | works |
   | `links` | works | not yet | not yet | no: task apps write only the parent | works |
   | `fields` as Gantt columns | works | not yet | not yet: project, cycle, estimate | no: no standard way to define them | works |
   | `guests`: a public link shows the task in full | no: needs a personal token | works, public repositories | no: needs a personal key | no: needs a personal account | works |

   GitHub has had [issue fields](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available) for priority and dates since July 2026. They are set per organization; whether personal repositories have them is checked when that issue is taken.

### Nothing slips past the sheet

6. **The code and the sheet must agree.** The check runs through the running app with fake transports, not on an adapter class: a request often gets a wrapper such as `PersonalGitHub`, and a feature added only to the reader inside it would not reach people. A `Works` without the behaviour fails, and so does a `NotYet` or `No` when the behaviour is there. Absence is proved in one of three ways:
   - a capability with a port of its own (`prefixes`, `fields`, and `children` with `links` when both are absent): the provider the request gets, wrapper included, does not implement the port;
   - `search`: the routes ask the sheet first, so through them the sheet would be compared with itself. The check calls the provider and expects a refusal;
   - what would arrive in an answer tiko already reads: the rich task carries it in the tracker's own wire format, such as labels in Jira, relations in Linear and an attendee in CalDAV.

   Data behind an endpoint tiko does not call is not faked. The first adapter to call it trips the list of read calls (Decision 12), whose message says to update the sheet. A `No` with nothing to feed, such as a start date in Linear, is listed in the test as declared, not tested.
7. **New behaviour needs a decision.** A test takes every member of `TaskProvider`, every protocol in the domain that declares a `source_id`, and every field of `Task`. Each must be assigned to a capability, to the core, or to one tracker's own (Decision 8); one that is not fails the test, and the message says what to do. The benches add the reverse: every public method of a provider a request gets must be named by a port or listed with a reason. Once it is a capability, every sheet has to answer it before the build is green.
8. **No side doors.** Settings read Jira's date fields and link types from the concrete adapter; they get a port, `JiraChoices`. The demo's `set_status` has a port without a `source_id`, which the guard cannot see; `DemoTasks` becomes a `TaskProvider`, as `CalDavSource` is. Members that serve one tracker only are assigned as such. A test fails when `api/` or `domain/` imports an adapter.
   Search by titles is wired to CalDAV by name, in the API and in the card tool. A test fails on a second source with `by="titles"`: whoever adds it makes the port first.
9. **The limit of these guards.** A feature built only in the web app, on data every task already has, does not trip them. Nor does the assignment test see a port without a `source_id`; the reverse check on the benches does. The checklist of Decision 14 covers that case.

### Contract tests

10. **One suite, every tracker.** `backend/tests/trackers/` holds the scenarios once and runs them for each bench. A source without a bench fails. Tests of one tracker's own ways, such as the Linear query translation or CalDAV discovery, stay where they are, and so do the routing tests in `test_sources_matrix.py`.
11. **A bench supplies** an ordinary task, the rich task, a missing key, a parent with a child and a link where the sheet says `Works`, two people with valid credentials and different access, a person who connected nothing, a guest, a clock, and switches: change a task, revoke the credential, reach the rate limit, answer with an error that repeats the credential, drop the network. A refresh may leave out keys the reader is not allowed to ask for yet; `settle()` moves the clock past that wait. It is built on the existing fakes, extended where they lack data.
    **A fake answers only what was asked**: the fields the request names, one agreed query that finds one task and one that finds none. Today the Jira and Linear fakes return whole issues to any query, so a field dropped from a request would still pass.
12. **Core scenarios, for every tracker:**
    - a missing task raises `TaskNotFound` on lookup and reads `not_found` in a refresh, next to tasks that are fine;
    - after `settle()` a board refresh has every asked key, as a task or as `not_found`, and shows a change made in the tracker;
    - a rate limit, an error answer and no network each end in the domain error meant for it, never in a crash or in a task that looks deleted;
    - after a revoked credential no task reads `not_found`. What happens instead differs by design and the bench declares it: Jira and Linear report the refused credential, CalDAV asks to connect again, GitHub goes on with public tasks and says a private one needs a token;
    - a task only one person may read never reaches another, not even from the cache: it is first seen by the one, then looked for in the raw answers to the other, on lookup, refresh, search and relations. A credential replaced or removed drops what the old one read;
    - a person without a credential gets the key and how to connect for a task that needs one; a public task shows in full;
    - a guest never gets a task that needs a credential, only its key. On GitHub this runs with the server's own token set and a private repository that both this token and the board's owner can read;
    - the credential goes only to the hosts the bench declares and appears in no answer or log line, raw or base64;
    - nothing is written to the tracker: every request of every scenario matches the bench's short list of read calls. Linear's calls are all a `POST` to one address, so there the check is that none is a `mutation`.

    A scenario that cannot exist for a tracker, such as revoking a credential of the demo tracker, is exempt. The exemptions are one table with reasons, compared exactly, so a new one is a visible change.
13. **Capability scenarios** run where the sheet says `Works`, at least one for each: search finds, finds nothing, says when more match and, by query, refuses a bad one; children and links come back one level away; dates name the field they were read from; a chosen field's value arrives in the task; the provider a request gets knows the prefix of the bench's task and not a made-up one, and the key it makes from a bare key resolves. Routing a bare key between trackers stays in `test_linear_keys.py`. A capability without a scenario fails.

### Around it

14. **The guide is built from the sheet.** `make trackers` writes a JSON file, per source its id, name, what a person connects and the sheet. The Task trackers page shows it as a table without the demo tasks, which nobody chooses as a tracker, with the notes, the reasons and links to the issues. `make check` fails when the file is out of date, as for the API schema. Planned trackers stay a list written by hand. The page ends with a **checklist for adding a tracker**: open the issue, check the tracker's API and terms, fill in the sheet, write the fake and the bench, write the adapter, add the web entry and the guide page, try it on a real account. It ends with a line for feature authors: say in the spec what the feature does for each tracker.
15. **The web app reads the same file in a test.** Every source needs a name and, where a person connects it, a form; every source searched by query or titles needs its place in the card tool; the Key prefixes list offers the instance's tracker, the stored choice and every source with `prefixes` read with one token of the person's own, as today. The test renders the tabs and the list, since an entry in the registry does not prove there is a screen. Today the card tool and that list name Linear and CalDAV by hand, so a new tracker could pass every backend test and still have no search on the screen.

## Requirements

- Removing an answer from a sheet, or adding a capability without answers, fails `make check`.
- Changing a `NotYet` to `Works` without the behaviour fails `make check`; so does adding the behaviour without changing the sheet, except for a `No` listed as declared.
- A new member of `TaskProvider`, a new tracker port or a new `Task` field that is not assigned fails `make check` and names what to do.
- Every bench passes the core scenarios, and every `Works` has a passing scenario.
- The guide's table matches the sheets, and every "not yet" links to an issue.
- Apart from bug fixes, each in its own commit, what people can do with each tracker does not change. The API schema and the MCP tool's source list stay as they are.

## Testing

- The guards are tested on made-up sheets and providers: a missing answer, a false `Works`, an outdated `NotYet`, an unassigned method. Then by hand, once per bench: a field dropped from the adapter's request fails its scenario.
- The contract suite runs in `make check` without keys or a tracker.
- A bug the suite finds in an existing adapter is fixed in its own commit, or gets an issue when it is large. A scenario is not weakened to pass.

## Slices

One PR, three steps:

1. **`tracker-sheet`**: the sheets, the required `Source` fields, `search` and `prefixes` read from the sheet, the guards of Decisions 7 and 8 that need no bench.
2. **`tracker-contract`**: six benches and the shared suite, then the fixes it asks for.
3. **`tracker-guide`**: the generated table, card tool tabs and prefix choices read from the web registry, the web test, the checklist.

The "not yet" issues are filed first, since the sheet needs their numbers.

## Out of scope

- Closing the gaps the sheet shows. Each has an issue; related ones share it.
- Todoist and Plane. Todoist comes next, as the first tracker added this way.
- An automatic check against real trackers. Fakes do not notice when a tracker changes its API, but such a check needs a test account for each, a Jira Data Center server among them. Until then a real account is tried by hand when a tracker is added.
- A shared HTTP client for adapters. GitHub and Linear each have their own; Todoist will show what is really common.
- Sign-in with OAuth. It fills the same per-person credential later and does not change the sheet.
- Write-back, a tracker connected by the user's own HTTP bridge, and plugins loaded at run time.
