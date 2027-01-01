---
title: Running a demo
description: Let anyone try your tiko instance in one click, without an account, and stay on it when they sign up.
---

A demo is an ordinary tiko instance started with `TIKO_DEMO=1`. One click on "Try the demo" gives a visitor a workspace of their own with a board of the demo tasks, and nobody else sees it.

## Turn the demo on

```sh
# .env
TIKO_DEMO=1
```

- **The page:** the demo lives at `/demo`, a page with one button, "Try the demo". The click opens the visitor's board; Back or the Home button lead to [Home](../home/) with the visitor's boards.
- **No accounts from crawlers:** opening the page makes nobody; the button does, so link previews and crawlers leave no accounts behind.
- **The first screen** of the instance stays the sign-in form, with a "Try the demo" link under it. Send people who come to look straight to `https://your-tiko/demo`.
- **The tracker stays as it is.** The instance can run on the demo tasks alone, or be [connected to Jira](../jira-data-center/) for the people who have an account. A visitor works on the demo tasks either way and is not shown the tracker's address.

## What a visitor gets

- **An account made by the button:** temporary, with no username, no password, a session cookie in their browser.
- **A workspace of their own.** Nobody else is in it, and nothing in it shows anywhere else.
- **Boards:** the welcome board and up to three boards in all.
- **The demo tasks:** `DEMO-1` to `DEMO-12`, whatever tracker the instance is connected to.
- **Their own task statuses:** a status one visitor changes stays as it was for everyone else.
- **[Planning](../gantt/stages/)** turned on, with made-up stage types and people. They are the visitor's own copy: add a stage type, a person or time off, and nobody else sees it. Workload counts the visitor's own boards.
- **Seven days.** Each visit starts the count again. After seven days away the visitor is deleted with their workspace: boards, their trash, Planning lists and task statuses.

A visitor cannot share a board, turn on a public link, change a name or a password, store a tracker token, or reach **Settings → Profile** and **Connections**. A visitor who signs out, or clears cookies, cannot open their boards again.

## Signing up

The top bar shows "Demo · 7 days", the time the boards are still kept. **Sign up to keep it** next to it asks for a name, a username and a password.

The visitor becomes a regular member on the spot: the same workspace, boards, Planning lists, task statuses and session, and no seven-day clock. From then on they:

- sign in from any device and turn on public links;
- keep the workspace to themselves, so Share finds nobody to add;
- can join the default workspace by an invite and switch between the two at the top left of Home;
- add their own token in **Settings → Connections**, if the instance is connected to a tracker, and put its tasks next to the demo cards they already have.

How many boards a person with an account may own is up to you: set `TIKO_BOARD_LIMIT`, for example `TIKO_BOARD_LIMIT=3` to keep the visitor's three. Without it there is no limit after sign-up. Admins are never limited.

Share has no "Everyone in this workspace" on a demo.

- **Forgotten passwords:** there is no mail on a demo, so a person cannot reset a forgotten password. The server admin can make a reset link in **Settings → Accounts**.
- **Idle accounts:** an account that nobody signed in to for 90 days is deleted with its boards. Admins are never deleted.
- **Demos from before workspaces:** a demo that ran before visitors got workspaces of their own moves its people once, at the first start of the new version. Everyone in the default workspace who is not its admin gets a workspace of their own, with their boards, task statuses and a copy of the Planning lists. Boards they had shared with each other stay with their owners only.

## Limits

Three of them are yours to set, the rest are fixed:

| Limit | Value |
|---|---|
| New visitors from one address | 5 an hour; an IPv6 /64 network counts as one address |
| Visitors on the instance | `TIKO_DEMO_LIMIT`, 500 when empty |
| Boards per visitor | 3 |
| Boards per person with an account, admins aside | `TIKO_BOARD_LIMIT`, no limit when empty |
| Pictures per workspace | `TIKO_FILES_QUOTA_MB`, 20 MB when empty |

A visitor who changed nothing is deleted an hour after their last request, and is the first to give up their place when the instance is full. A script that only presses the button therefore cannot keep people out: "The demo is full" shows only when that many visitors have real work on a board.

## Before you publish it

- **Publish the web port only.** The API reads the visitor's address from a header that the web container sets; whoever reaches the API port directly can set it themselves. `compose.release.yml` already keeps the API port inside.
- **Put tiko behind a proxy** on the same host or private network. The web container believes forwarded addresses only from private networks, so the address limit counts real visitors. See [The client's address](../configuration/#the-clients-address).
- **Admins** are not limited and sign in on the first screen like everyone with an account. Visitors and their boards are in workspaces of their own, which no admin opens. The server admin sees the people who signed up in **Settings → Accounts**.
- **Tracker token tests:** anyone who signs up can test a tracker token against the address the instance is set to. Only an admin can point that test at another address.
- **Boards shared with everyone before:** turning the demo on does not undo "Everyone in this workspace" on boards shared that way before. Visitors never see them, signed up or not, but people of the default workspace do. Their owners can still set it to "No access" in Share.
- **Privacy notice and terms:** a demo collects what visitors put on their boards. Publish a privacy notice and terms with it.
