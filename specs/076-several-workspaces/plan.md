# Plan: Several workspaces for one account

## Checked first

- `memberships`, `workspaces.owner_id` and row-level security already allow all of this, so **there is no migration**. One workspace per account is kept by `UserRepo.join` and `Invites.join` alone.
- `memberships`, `invites`, `board_index`, `api_keys` and `webhooks` have no row-level security on purpose: they are read before the workspace is known. Their queries name the workspace themselves.
- `_Repo._ws` ends in `or self._db.default_workspace`. Sign-in passes through it today, and so would a forgotten workspace.
- Pictures of a board, previews and the socket are board routes, so nginx and its choice of an API process need no change.
- API keys, webhooks and live rooms carry their workspace already. Housekeeping and usage counts run as `tiko_jobs`.
- A demo visitor is a `member` of their workspace. Making them its admin would lift the board limit and open the admin routes of the public demo, so demo workspaces stay out of the owner rules.

## Slice 1 `workspace-scope`

- **Prefix**: a small ASGI step outside `PasswordGate` takes `/w/{id}` out of the path and puts the id on the request, so the gate and the routes see the paths they know. `WorkspaceScope` holds the contract's list of routes with their methods and decides by it.
- **Storage**: `_ws` raises when no workspace is set. These run without one and get `transaction(None)` or a named workspace:
  - accounts, sessions, attempts and browsers, with `find` and `get` for sign-in, password resets and `reset_password.py`;
  - `find_open`, `consume` and `unconsume` of invites, and adding a password reset;
  - `touch_demo` in the gate, `demo_alive` for the metrics, `forget_guests`;
  - the switches set from ENV at start, `bootstrap_admin` and `adopt_orphans`.
- A test calls every method of every repository without a workspace: it either raises or is on the list of global ones.
- **Per person and workspace** instead of per person: the tracker readers, the pauses of `RefreshService`, and `recheck_person`, which closes sockets of one workspace when a membership ends. Disabling still closes all.
- **Usage report**: `Privacy.trackers` reads all workspaces that are not demo ones.
- **The walk** (`test_workspace_walk.py`): a person in two ordinary workspaces, made by one test fixture. It fails on a `422` that is not on a short list, so a new route needs a valid body. Beside it: both sockets, `/api/v1` with a key of each workspace, someone signed out, and someone in no workspace.

## Slice 2 `workspace-switch`

- **Which one is open** (`lib/workspace.ts`): the board's own, then the one in the address, then the last one used, then the first by name. An id in the address that is not theirs shows "no such workspace" and goes no further. For a person in one workspace there is nothing to ask.
- **Requests**: `apiPath()` adds the prefix to every route in a workspace, for a person in one workspace too. A test looks for `/api/` addresses that go around it.
- **Links**: `boardHref` stays `/?board=`. `parseBoardLink` and `isHere` also accept `/w/…?board=`. `followBoardLink`, `openAt`, `leavePublicLink`, Back and Forward load the page when the workspace changes. "Not in a workspace" looks at `workspaces`, not at `workspace`.
- **A workspace that is gone**: `workspace_not_found` reads the account again and offers the others. A tab from before the upgrade that gets `workspace_needed` shows the message until it is reloaded; its code cannot know better.
- **Browser storage**: the reminders' lock and channel and the recent inputs carry the workspace id. Recent inputs from before go to the workspace that is open at the first start.
- **Switcher**: a menu of its own at the top of Home, in place of "tiko". A row holds the name and a check on the open one. My day moves from there to the first row of the side column.
- **Joining** copies the onboarding marks of the person's oldest workspace, so the tour does not start again.

## Slice 3 `workspace-owner`

- **Who owns**: one step at start, after the SQLite copy, the first admin and the orphans, gives an owner by Decision 8 to every ordinary workspace whose owner is missing or is not an active admin. It covers an upgrade, a new server and changes made between slices, and does nothing the next time.
- **Changes at once**: joining, leaving, removing, changing a role, handing over and disabling first take one advisory lock for the whole server, then read and write in one transaction. These changes are rare, and one lock cannot be taken in the wrong order.
- `remove_member` takes who gets the boards.

## Considered and left out

- **The workspace in the session**: two tabs would switch each other.
- **A subdomain for each**: needs wildcard DNS and certificates from everyone who runs tiko at home.
- **A header**: pictures cannot send it.
- **The prefix only for people in several**: two ways of asking, with the rarer one less tested, and stale tabs that write into the wrong workspace.

## Risks

- **A missed fallback** answers with an error instead of another team's data. It can still break a screen, so slice 1 runs on the dev stack before slice 2 is merged.
- **Tabs from before the upgrade** send no prefix, so until they are reloaded the case of US1.8 is open to them.
- **No second workspace on a stand**: nothing in tiko makes one. For checks in a browser it is inserted into the stand's database by hand. The repo has no browser tests, so those checks are done with Playwright and shown in the PR.
- **Going back** to the version before needs nothing: there is no migration.
