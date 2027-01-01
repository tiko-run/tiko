# Feature Specification: Several workspaces for one account

**Feature Branch**: `feat/several-workspaces`; slices in [Slices](#slices)

**Created**: 2026-12-30

**Status**: Scope approved on 2026-12-30, design on 2026-12-31.

**Input**: An account can be in one workspace at a time ([spec 032](../032-workspaces/spec.md)). Let a person be in several, see which one is open and switch between them, with nothing passing from one to another.

## Why

- Someone who works with two teams needs two accounts today: an invite into a second workspace is refused.
- The tables already allow several workspaces per person. The code does not: outside a board, the server takes the person's oldest workspace, and storage falls back to the default workspace when none is named. With several workspaces that fallback would show or change another team's data.
- tiko still offers no way to create a second workspace. Today the only people who can be in two are those who signed up on a demo and got an invite to its default workspace, so on most servers little changes. This spec makes holding several safe before anything creates them.
- Which fog does this clear: whose work am I looking at, and where will this new board go.

## Terms

Workspace, member, server admin and default workspace are as in spec 032. New here:

- **Open workspace**: the one a browser tab works in.
- **Workspace owner**: the one member who answers for the workspace. Always an active admin of it. A board's owner is a different thing.
- **Active**: an account that is not disabled.
- **Demo workspace**: the one a demo visitor gets, kept after they sign up. It has no workspace owner in the sense above, and the rules for owners and leaving do not apply to it.

## Decisions

1. **One account, many memberships.** The role, tracker tokens, API keys, folders, My day and Planning are separate in each workspace. The name, username, password and sessions belong to the account.
2. **The address names the workspace, the session does not.** `/w/<workspace id>` is its Home. Two tabs can hold two workspaces, and a reload stays where it was. The last one used is remembered in the browser only to choose where `/` leads.
3. **The address of a person in one workspace does not change.** It stays `/` and `/?board=…`. `/w/…` appears once they are in more than one.
4. **A board knows its workspace.** Board links stay `/?board=…` and work for everyone who can open the board, whichever workspace is open. When the address names another workspace, the board wins and the address is corrected. Public links do not change.
5. **The API takes the workspace in the path**: `/api/w/<workspace id>/…` in front of every route that needs one and does not name a board. A header would not reach pictures, which the browser loads by itself.
6. **The web app always says which workspace it means**, for a person in one workspace too. Otherwise a tab left open on Acme could write into Birch after the person was moved from one to the other. A request without the prefix still works for a person in exactly one workspace, for tabs from before the upgrade and for scripts. With more it answers `409`. Storage has no default to fall back to.
7. **Addresses carry the id, not a name.** Every upgraded server would otherwise be `/w/default` for good. Names in addresses can come when people create workspaces and choose them.
8. **Each workspace has one owner.** Other admins cannot remove or demote them. The owner can hand the workspace to another active member, who becomes an admin; the old owner stays one. On upgrade the default workspace goes to the server admin if they are an active admin there, otherwise to its active admin with the oldest account.
9. **Disabling an owner passes their workspaces on**, each to its other active admin with the oldest account, and the server admin is told to whom before confirming. The last active admin of a workspace cannot be disabled, as today; the server admin can reset their password instead. A demo account can always be disabled.
10. **A person can leave a workspace.** Their boards there pass to its owner, and the question before leaving says how many and to whom. The owner has to hand the workspace over first; when there is nobody to hand it to, leaving is not offered.
11. **Switching loads the page anew**, so nothing read in one workspace is left in the memory of the next. Following a link into another workspace, Back and Forward do the same.
12. **This spec adds no way to create a workspace**, as spec 032 did not.

## What stays, goes and moves

- **Stays**: Home, boards and settings of a person in one workspace.
- **Added**: the switcher at the top left of Home, only with two or more workspaces; the workspace's name in Settings, which its admins can change; "Owner" in People; "Leave workspace" in Profile.
- **Goes**: "You are already in a workspace" on an invite. Joining is offered instead.
- **Moves**: My day on Home, from the top bar to the first row of the side column.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Work in two workspaces (Priority: P1) 🎯

Mira is in "Acme" and gets an invite to "Birch". She joins with the account she has and lands in Birch. The top of Home now names Birch and offers both. She keeps Acme in one tab and Birch in another.

**Independent Test**: one person in two workspaces, a tab for each. A board made in either tab appears only in that tab's workspace, also after both are reloaded.

**Acceptance Scenarios**:

1. **Given** a signed-in member of Acme, **When** they open an invite to Birch, **Then** it names Birch and offers to join with this account. A workspace nobody has named yet is "a workspace", as today.
2. **Given** someone signed out who has an account, **When** they open the invite, **Then** they can sign in and join without a second account.
3. **Given** two tabs on two workspaces, **When** a board, a Planning type or a tracker token is added in one, **Then** the other workspace does not have it.
4. **Given** an admin of Acme who is a member of Birch, **Then** the admin settings open only in Acme.
5. **Given** Acme is open, **When** they follow a link to a board of Birch, **Then** the board opens and the menu shows Birch. Back returns to Acme.
6. **Given** a link to a board or a workspace the person is not in, **Then** the answer is the same as for one that does not exist.
7. **Given** they are already in Birch, **When** they open an invite to it, **Then** it offers to open Birch and the invite stays unused.
8. **Given** a tab on Acme, **When** the person joins Birch and is removed from Acme elsewhere, **Then** nothing done in that tab reaches Birch.

### User Story 2 - An upgraded server looks the same (Priority: P1)

A team updates its server. Everyone is still in one workspace, and their bookmarks, API keys, webhooks and public links work as before.

**Independent Test**: upgrade a stack with made-up boards, an API key, a webhook and a public link. All of them work without a change, and no page address contains `/w/`.

**Acceptance Scenarios**:

1. **Given** a person in one workspace, **Then** there is no switcher and `/` opens Home.
2. **Given** a tab left open during the upgrade, **Then** its requests still work.

### User Story 3 - Who answers for a workspace (Priority: P2)

The owner of Birch changes jobs and hands it to Dan, then leaves. Birch keeps its boards, and the old owner keeps their account and their other workspaces.

**Independent Test**: a workspace with an owner, a second admin and a member; try every change of role and every removal as each of them.

**Acceptance Scenarios**:

1. **Given** a second admin, **When** they try to remove or demote the owner, **Then** tiko refuses and says why.
2. **Given** the owner, **When** they hand the workspace to a member, **Then** that member is its owner and admin, and the old owner stays an admin.
3. **Given** the owner, **When** they try to leave, **Then** tiko asks them to hand the workspace over first.
4. **Given** a member leaves or is removed, **Then** their access, API keys and tracker tokens in that workspace end. They stay signed in, and a board of another workspace they have open is not interrupted.
5. **Given** the server admin disables an account that owns a workspace with another active admin, **Then** that admin becomes the owner.
6. **Given** an upgraded or a new server, **Then** the default workspace has an owner by Decision 8.

### Edge Cases

- `/` with several workspaces opens the last one used in this browser, or the first by name when there is none or access to it is gone.
- Removed from the open workspace: the tab says so and offers the others. With none left, it is today's "not in a workspace" screen.
- A demo visitor stays in their own workspace and cannot join another until they sign up. The workspace they keep stays a demo workspace: it cannot be left or handed over.
- Two people accept a one-time invite at once: one joins, the other is told that it is used.
- Two workspaces may have the same name.
- `/w/…` of a workspace the person is not in says so and offers theirs; it never opens another one by itself.
- Reminders alert only while a tab of their own workspace is open. Those of the others wait on its Home, as they do while tiko is closed. Each workspace has its own shared lock, so a tab on Acme never stops one on Birch from checking.
- ENV values such as `JIRA_BASE_URL` lock the same field in every workspace.

## Requirements *(mandatory)*

- **FR-001**: Every request and background job MUST work in one named workspace or, for jobs over the whole server, say so explicitly. Storage without a workspace MUST fail and never use the default one.
- **FR-002**: The server MUST check membership and role on each request. The address only says which workspace is asked for.
- **FR-003**: An id from another workspace, in the path, the query or the body, MUST be answered like an id that does not exist, also for a person who is in both.
- **FR-004**: Caches, live rooms, locks and messages between tabs MUST be kept apart by workspace, unless they are named by board.
- **FR-005**: A person's own list of workspaces MUST hold the id, name and role of each, and nothing about workspaces they are not in.
- **FR-006**: A workspace that is not a demo one and has an active admin MUST have exactly one owner, who is an active admin of it. Handing over, joining, leaving, removing, changing a role and disabling keep that true when they happen at once.
- **FR-007**: API keys, MCP and webhooks MUST keep working in the workspace they were made in, at the addresses they have now.
- **FR-008**: The usage report names the kinds of trackers a server uses. It MUST read them from every workspace that is not a demo one, and still say nothing about workspaces.
- **FR-009**: The API contract goes to `contracts/` before the code. The guide, `DESIGN.md` and `CHANGELOG.md` change in the same PR as what they describe.
- **FR-010**: The screens MUST follow `DESIGN.md` in light and dark, at 390px and on a wide screen, and work by keyboard.

## Success Criteria *(mandatory)*

- **SC-001**: A test sends every route the ids of Birch as a person in both, through Acme. No answer holds a row of Birch and no row of Birch changes. Live sockets and the public API are covered too, and a new route fails the test until it has a valid request there.
- **SC-002**: Without a workspace named, the same person gets `409` from every route that needs one, and nothing changes.
- **SC-003**: The existing frontend tests of a person in one workspace pass with only the addresses of requests changed, apart from "Owner", the workspace's name and "Leave workspace".
- **SC-004**: A made-up server upgrades with equal row counts, and its board links, public links, API keys and webhooks work.

## Slices

1. **workspace-scope**: the workspace in the API path, no fallback in storage, background jobs, caches and the walk over two workspaces. Nothing to see yet. US2.
2. **workspace-switch**: joining a second one, the workspace's name on invites and in Settings, `/w/…`, the switcher, the last one used, tabs. US1.
3. **workspace-owner**: the owner, handing over, leaving. US3.

## Out of scope

- A button or a route to create or delete a workspace, and names in addresses.
- Limits on boards or people.
- Open sign-up, e-mail and signing in with an outside identity.
- Moving a board between workspaces.
- One list of boards, tasks or reminders over all workspaces.
- Roles besides owner, admin and member, and teams inside a workspace.
