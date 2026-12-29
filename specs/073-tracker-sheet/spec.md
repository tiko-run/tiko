# Feature Specification: A support sheet for every tracker

**Status**: G2 approved 2026-12-29; architecture review applied.

**Input**: Each new tracker takes long to add, and nothing says when it is finished. Trackers already differ and no record shows it: GitHub has no search, sub-issues or Gantt fields, Linear has no links or Gantt fields. Every new feature, such as writing back to a tracker, will widen the gap. Builds on [spec 013](../013-task-sources/spec.md) (a source is an adapter) and [spec 053](../053-linear/spec.md) (a source is described once).

## Why

- Which fog does this clear: "will this work with my tracker?" The guide answers it per feature, and the answer comes from the code.
- For whoever adds a tracker, "done" becomes a list that tests check instead of memory.
- Principle: Truth, in [Why tiko](../../docs/guide/src/content/docs/why.mdx). tiko does not claim support it has not tested.

## Terms

- **Source**: a tracker as `backend/app/domain/sources.py` describes it: `jira`, `github`, `linear`, `caldav`, `demo`.
- **Capability**: something tiko does with a task only when its tracker provides for it, such as children or a due date.
- **Core**: what every tracker must do. It has no opt-out.
- **Support sheet**: one answer per capability for one source.
- **Bench**: the test setup of one tracker: the app on top of the tracker's fake API, with an agreed set of tasks. Jira has two, Data Center and Cloud.

## Decisions

### The sheet

1. **One sheet per source, a required part of its description.** It is a frozen dataclass with one field per capability and no defaults, so a missing answer fails at import. It lives in a module of its own that imports nothing from `domain/`. The other fields of `Source` lose their defaults too: today a new tracker that forgets one silently gets Jira's key shape, no guest link and no usage stats.
2. **Jira has one sheet.** Data Center and Cloud share a source id, every reader of the sheet knows only that id, and today their answers are the same. Both benches must prove it. When they first differ, the sheet is split.
3. **Three answers.**
   - `Works(note)`: supported, and the contract tests prove it. The note is optional and names a limit, such as "from the milestone".
   - `NotYet(issue)`: the tracker allows it, tiko does not do it yet. It carries the number of a public issue.
   - `No(reason)`: the tracker has no such thing, or tiko decided against it for a product reason. One sentence that a person can read in the guide. "Nobody got to it" is a `NotYet`.
4. **The sheet is the only record.** `Source.search` and `Source.prefixes` go away; code that reads them asks the sheet. Search keeps its two forms, by query and by titles.

### Capabilities at the start

5. The sheet starts with what tiko does today. Write-back is not listed: its capabilities arrive with its own spec, one per thing written (status, dates, assignee), because trackers differ on each.

   | Capability | Jira | GitHub | Linear | CalDAV | Demo |
   |---|---|---|---|---|---|
   | `search`: many tasks at once | by query | not yet | by query | by titles | by query |
   | `prefixes`: a bare key like `ENG-12` | works | no: a key names its repository | works | no: ids mean nothing to people | works |
   | `assignee` | works | works | works | no: task apps do not write one | works |
   | `priority` | works | not yet: issue fields | works | works | works |
   | `labels` in the mini-card | not yet | works | works | works | no: the made-up tasks have none |
   | `start` | works, from a field named Start date or Target start, or the one an admin chose | not yet: issue fields | no: issues have none | works | works |
   | `due` | works | works, from the milestone | works | works | works |
   | `children` | works | not yet | works | not yet | works |
   | `links` | works | not yet | not yet | no: task apps write only the parent | works |
   | `fields` as Gantt columns | works | not yet | not yet | no: a task has a fixed set of properties | works |
   | `guests`: a public link shows the task in full | no: read with a person's own token | works, public repositories | no: read with a person's own key | no: read with a person's own account | works |

   GitHub has had [issue fields](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available) for priority and dates since July 2026. They are set per organization; whether personal repositories have them is checked when that issue is taken.

### Nothing slips past the sheet

6. **The code and the sheet must agree.** The check runs through the running app with fake transports, not on an adapter class: a request often gets a wrapper such as `PersonalGitHub`, and a feature added only to the reader inside it would not reach people. A `Works` without the behaviour fails, and so does a `NotYet` or `No` when the behaviour is there. For that, a bench's rich task carries, in the tracker's own wire format, the data for every capability the tracker has, also those tiko does not read yet.
7. **New behaviour needs a decision.** A test takes every member of `TaskProvider`, every protocol in the domain that declares a `source_id`, and every field of `Task`. Each must be assigned to a capability or to the core; one that is not fails the test, and the message says what to do. Once it is a capability, every sheet has to answer it before the build is green.
8. **No side doors.** Three things reach a tracker today by a method that no port names: CalDAV's title search and its lists, and Jira's link types. Each gets a port or is written down in the test as belonging to one tracker's settings, with the reason.
9. **The limit of these guards.** A feature built only in the web app, on data every task already has, does not trip them. The checklist of Decision 14 covers that case.

### Contract tests

10. **One suite, every tracker.** `backend/tests/trackers/` holds the scenarios once and runs them for each bench. A source without a bench fails. Tests of one tracker's own ways, such as the Linear query translation or CalDAV discovery, stay where they are, and so do the routing tests in `test_sources_matrix.py`.
11. **A bench supplies** an ordinary task, the rich task, a missing key, a parent with a child and a link where the tracker has them, two people with different access, a clock, and switches: change a task, revoke the credential, reach the rate limit, answer with an error, drop the network. `settle()` moves the clock until the reader may ask again. It is built on the existing fakes, extended where they lack data.
12. **Core scenarios, for every tracker:**
    - a missing task raises `TaskNotFound` on lookup and reads `not_found` in a refresh, next to tasks that are fine;
    - one refresh returns a key at most once; after `settle()` every asked key is there and a change shows;
    - a rate limit, an error answer and no network each end in the domain error meant for it, never in a crash or in a task that looks deleted;
    - after a revoked credential no task reads `not_found`. What happens instead differs by design and the bench declares it: Jira and Linear say so, CalDAV asks to connect again, GitHub goes on with public tasks;
    - a task read with one person's credential never reaches another person, also from the cache;
    - a person without a credential gets the key and how to connect;
    - a guest gets the key only, unless `guests` works;
    - the credential goes only to the tracker's own address and appears in no error text;
    - nothing is written to the tracker: every request matches the bench's short list of read calls, since Jira and Linear read by `POST` too.

    A scenario that cannot exist for a tracker, such as revoking a credential of the demo tracker, is skipped with a written reason that shows in the test output.
13. **Capability scenarios** run where the sheet says `Works`, at least one for each: search finds, finds nothing, refuses a bad query and says when more match; children and links come back one level away and stop at the limit; dates name the field they were read from. A capability without a scenario fails.

### Around it

14. **The guide is built from the sheet.** `make trackers` writes a JSON file that the Task trackers page shows as a table, with the notes, the reasons and links to the issues. `make check` fails when the file is out of date, as for the API schema. Planned trackers stay a list written by hand. Below it, a **checklist for adding a tracker**: open the issue, check the tracker's API and terms, fill in the sheet, write the fake and the bench, write the adapter, add the web entry and the guide page, try it on a real account. It ends with a line for feature authors: say in the spec what the feature does for each tracker.
15. **The web app reads the same file in a test.** Every source needs a name and, where a person connects it, a form; every source searched by query or titles needs its place in the card tool; every source with `prefixes` needs to be a choice in the Key prefixes list. Today the card tool and that list name Linear and CalDAV by hand, so a new tracker could pass every backend test and still have no search on the screen.

## Requirements

- Removing an answer from a sheet, or adding a capability without answers, fails `make check`.
- Changing a `NotYet` to `Works` without the behaviour fails `make check`; so does adding the behaviour without changing the sheet.
- A new member of `TaskProvider`, a new tracker port or a new `Task` field that is not assigned fails `make check` and names what to do.
- Every bench passes the core scenarios, and every `Works` has a passing scenario.
- The guide's table matches the sheets, and every "not yet" links to an issue.
- What people can do with each tracker does not change. API v1 answers stay as they are.

## Testing

- The guards are tested on made-up sheets and providers: a missing answer, a false `Works`, an outdated `NotYet`, an unassigned method.
- The contract suite runs in `make check` without keys or a tracker.
- A bug the suite finds in an existing adapter is fixed in its own commit, or gets an issue when it is large. A scenario is not weakened to pass.

## Slices

One PR, three steps:

1. **`tracker-sheet`**: the sheets, the required `Source` fields, `search` and `prefixes` read from the sheet, the guard of Decision 7.
2. **`tracker-contract`**: six benches and the shared suite, then the fixes it asks for.
3. **`tracker-guide`**: the generated table, the web test, the checklist.

The "not yet" issues are filed before step 1 is merged, since the sheet needs their numbers.

## Out of scope

- Closing the gaps the sheet shows. Each is its own issue.
- Todoist and Plane. Todoist comes next, as the first tracker added this way.
- An automatic check against real trackers. Fakes do not notice when a tracker changes its API, but such a check needs a test account for each, a Jira Data Center server among them. Until then a real account is tried by hand when a tracker is added.
- A shared HTTP client for adapters. GitHub and Linear each have their own; Todoist will show what is really common.
- Sign-in with OAuth. It fills the same per-person credential later and does not change the sheet.
- Write-back, a tracker connected by the user's own HTTP bridge, and plugins loaded at run time.
