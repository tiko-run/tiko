# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [CalVer](https://calver.org/) `YYYY.M.N`: the year, the month and the release's number in that month, so a same-day hotfix gets the next number. Releases up to 2026.10.8 used the day as the last number. `make release` moves Unreleased into a version section.

## [Unreleased]

### Added

- Write down the work that never gets a ticket: make a **task in tiko** itself from the card tool's new tab, with a status, an assignee, a priority, days and a description. It needs no tracker, stands on a Gantt, a Calendar and My day next to your Jira, GitHub and Linear tasks, and is changed right on its card. Everyone in the workspace shares these tasks; tasks of your trackers are still only read. See [tiko's own tasks](https://docs.tiko.run/own-tasks/).
- Try smoother swipes and zooms on big boards: turn on **Faster drawing** in Settings → Appearance, and the graphics card draws the elements you are not touching. It is off by default and kept in this browser. While it is on, the browser's find in page does not see the board; search (`Cmd` or `Ctrl` + `K`) does.
- Start the day knowing what is on you: press `D` anywhere for **My day**, with your open tasks from every tracker you connected, on a board or not. It counts what is overdue and due this week, puts what cannot wait first, next to your reminders, and shows the rest on a calendar. The view and the projects you switch off stay with your account. See [My day](https://docs.tiko.run/my-day/).
- Put your own plans next to your team's work: connect **Todoist** with your API token in Settings → Connections, then paste a link or add a whole week with a filter like `#Work & 7 days`. Cards turn to Done by themselves, and tiko never changes your tasks. API v1 and AI agents read them too. See [Todoist](https://docs.tiko.run/todoist/).
- Your reminders reach you on any board: one that goes off rings on whatever page of tiko you have open, once however many tabs there are, with a note that opens its board. Reminders on a task's status work while their board is closed too. What went off while tiko was closed waits on Home without a sound. See [Reminders](https://docs.tiko.run/focus-and-reminders/#when-it-goes-off).
- Put a reminder off to when you can act on it: **Later…** offers this evening, tomorrow morning, next week, or any day and time you pick, on Home and on the board. See [Reminders](https://docs.tiko.run/focus-and-reminders/#when-it-goes-off).
- See what you asked to be reminded of without opening every board: Home lists your reminders that went off and those due later today, from all your boards, and a click opens the board at the reminder. Finish one, put it off or clear a whole board's at once right there, with an **Undo**. On a shared board only the ones you set are yours; those set before this version go to the board's owner. See [Home](https://docs.tiko.run/home/#needs-attention).
- See what is due and when across all your trackers: add a **Calendar** from **+**, and every task on the board with a start or due date is already on it, from a single day to a year, or on dates of your own, such as a sprint. Click a day to add a task there, then drag and stretch it to plan it. Overdue tasks are never hidden behind longer ones. See [Calendar](https://docs.tiko.run/calendar/).
- Know what works with your tracker before you connect it: [Task trackers](https://docs.tiko.run/trackers/#what-works-with-each-tracker) says what tiko does with Jira, GitHub, Linear and CalDAV tasks, what it does not do yet and why.
- See what is late without opening a card: an open task past its due day says how many days late it is.
- Put the words where they read best: text in a sticky note, a text or a shape sits at the top, in the middle or at the bottom, next to left, center and right under **Text** in the bar. The API and AI agents set it too, as `valign`. See [Select and change elements](https://docs.tiko.run/on-the-board/#select-and-change-elements).
- Let newcomers see where an invite leads: give your workspace a name in Settings → People and access, and the invite says it. Someone who has an account already joins with it. See [Invite people](https://docs.tiko.run/security/#invite-people).
- Ask a question, show your board or hear about a new release on [Discord](https://tiko.run/discord).
- Know who answers for your workspace, and pass it on when that changes: it has an **Owner** other admins cannot remove, and the owner makes someone else one in Settings → People and access. Anyone else can leave from Settings → Profile; tiko says first who gets their boards. See [Leave a workspace](https://docs.tiko.run/security/#leave-a-workspace).
- Run tiko on a public address without opening your own network to it: `TIKO_PRIVATE_NETWORK=deny` keeps Jira and CalDAV connections on the public internet. Without it nothing changes, and a Jira behind your firewall works as before. A demo instance denies by default. See [Configuration](https://docs.tiko.run/configuration/#limits-and-the-demo).
- Get in when your password is not at hand: once whoever runs tiko connects a mail server, add your e-mail in Settings → Profile and sign in with a six-digit code sent to it. See [Sign in with a code](https://docs.tiko.run/security/#sign-in-with-a-code).
- Sign in with the account you already have: **Google**, **Apple** or **GitHub**, one click after the first time. Whoever runs tiko turns each on with keys of their own, and you add or remove them in Settings → Profile. See [Sign in with Google, Apple or GitHub](https://docs.tiko.run/security/#sign-in-with-google-apple-or-github).
- See how full your workspace is before a picture is refused: where the server sets a limit, Settings → People and access shows what is taken and what is left, and the refusal says the numbers too. See [Pictures](https://docs.tiko.run/data-and-upgrades/#pictures).
- Join by an invite without thinking up a password: the invite page offers the same services and the code by e-mail, and you are in the workspace right away.
- Run tiko without passwords: `TIKO_PASSWORDS=off` leaves codes by e-mail and the services you set up, so there is nothing to forget or leak. See [Configuration](https://docs.tiko.run/configuration/#who-signs-in-and-how).

### Changed

- See at a glance who can open a board: **Share** lists people, everyone in the workspace and guests in one place, with one button for the board link and another for the public one. It stays on the screen with a hundred people on the board, and one field both adds people and finds who is there already. See [Share a board](https://docs.tiko.run/working-together/#share-a-board).
- The first page shows what tiko is: signing in, an invite, a new password and the demo now lie on a small board with cards and notes, which part when you come in.
- tiko has a new, quieter look: cool greys, softer shadows instead of outlines, a dot for the status on a card, and color left to your statuses and notes. In the dark theme sticky notes are deep instead of bright. Menus open out of the button you pressed, and the tool in hand is easy to see.
- Settings are sorted by whose they are: **You**, **Workspace** and **Server**. Your password is in **Profile**, every tracker you can connect is one row in **Connections** (was My tracker), what people may do is next to them in **People and access**, and **Planning** has a tab for each list.
- Pick days in a calendar that looks the same in every browser, or type them the way you say them: "jan 5", "tomorrow". One calendar sets both the first and the last day of a Gantt, a Calendar or someone's time off, and days off are added with a click each.
- Menus stay in one place: folders, shapes and other Gantts open as a second page instead of a menu beside the menu, and the theme is one row of icons. A board has the same menu on Home and when it is open, so you can star it, copy it or put it in a folder without leaving it.
- Take back more by mistake: deleting a folder, removing a sticker or someone's time off has an **Undo**. Turning a public link off, passing a board to a new owner, taking access away and deleting a vote ask first.
- Right click on an empty spot adds shapes and stickers too.
- Plans are easy on the eyes in the dark theme: bars and stages are deep instead of bright. Board pictures on Home follow the theme too, and a Calendar looks like one there.
- Boards open out of their picture on Home and fold back into it.
- The board answers your hand: a card lifts when you pick it up, a new one flies to its place, and a Gantt or a Calendar opens out of its block. With reduced motion on in your system, nothing moves.
- More room for the board: five blocks around it instead of nine. Reminders and sync share one, **Help** holds what to try first, updates and the links that were in About, and the zoom shows its value in one row.
- Move around a big board and zoom it more smoothly, and keep reading on the way: text no longer turns into grey bars while the board catches up.
- Start working on a big board sooner: it is built once as it opens, not a second time a moment later.
- Swipe across the board without getting stuck: a Gantt, a Calendar or a reaction that comes under the pointer no longer takes the swipe over, and the board goes as far as your fingers do, twice as far as before.
- The minimap steps aside while the whole board is on screen.
- Find your way on Home in one place: your boards, the ones shared with you, stars, folders, the trash and Settings are in one column at the left. Boards fill a wide screen, the view and sorting are under **View**, and **Import** is under the arrow next to **New board**.
- Read whole task titles in an expanded Gantt: the task column opens twice as wide until you set your own width.
- The top of the screen is free for your board: the focus timer is off until you turn on **Focus timer** in the main menu. If you have used it before, it stays where it was.
- Get to your real tasks sooner: **Connect your tracker** is the first thing in **Getting started**, and on demo tasks **Connections** leads an admin to where Jira is chosen.

### Fixed

- Adding people in a big workspace finds everyone who is not on the board yet: those already on it no longer push them out of the list.
- Long names stay in their place: a link or an error name in a task's title no longer runs over the next card, a frame's long title takes one line, and My day on a phone shows the title next to a long key or status. Point at a cut value in a Gantt column or at a frame's title to read it whole.
- A list in a text aligned left or right follows that side instead of staying in the middle.
- Pasting over selected words in a text, a sticky note or a shape no longer adds a second element to the board, and cutting all the words no longer deletes the element with them.
- An open card, reminder or reaction picker closes when you move the board, instead of staying behind.
- What you search for in a tracker no longer appears in the server's log.
- On a board you can only view, a code block you unfold stays unfolded while you move around the board.
- A long element you turned stays on screen while you move along it at a close zoom.
- You see everyone who is on the board with you, cursors included, whatever alphabet their name is in. Before, a person with a letter like "ë" or "Я" in their name was missing for the others.
- A mistyped Jira URL, such as one with two ports, is refused when you save it, instead of breaking boards later. Keep a user name and password out of the address.
- A slow Jira or CalDAV server holds cards up for less: reading an answer stops after a minute or 20 MB.
- One slow tracker no longer holds up everyone: your cards refresh at your own tracker's pace, and boards, search and settings open as usual while somebody else's Jira or CalDAV server hangs. A new Jira URL is saved at once too, without waiting for the old one.
- A Jira Cloud token saved while the site was down says what is missing once the site is back: your Atlassian e-mail. An e-mail sent with the token is no longer lost.

## [2026.12.3] - 2026-12-25

### Added

- Make the line that matters stand out: bold, italic, struck words, links and lists inside sticky notes, texts and shapes. Select words and paste an address to turn them into a link, and choose what any link says. AI agents write formatted notes too. See [Format text](https://docs.tiko.run/on-the-board/#format-text).
- What slipped moves to the next plan whole: drag rows from one Gantt onto another on the same board, or pick **Move to…** in a row's menu. Stages, people, dates and the links inside go along, and AI agents can do it too. See [Move rows to another Gantt](https://docs.tiko.run/gantt/#move-rows-to-another-gantt).
- Duplicate a Gantt row with everything under it from its menu.
- Point a teammate at the exact note: right-click any element and pick **Copy link**, and the link opens the board right there for everyone it is shared with. Or paste it into search (`⌘K`) and press Enter. See [Link to an element](https://docs.tiko.run/on-the-board/#link-to-an-element).
- Web addresses in notes, texts and shapes are links you can click, shown short so a long one does not fill the note.
- Things that belong together move together: select a heading with its notes, or a picture with its caption, and press `⌘G`. One click takes the whole group, a second click picks one element out of it, and `⌘⇧G` takes it apart. AI agents group elements too. See [Group elements](https://docs.tiko.run/on-the-board/#group-elements).
- Keep the layout your team agreed on: lock a frame, a heading, a card or a whole Gantt, and a stray drag no longer moves it for everyone. Anyone who can edit the board unlocks it, and AI agents lock and unlock too. See [Lock an element in place](https://docs.tiko.run/on-the-board/#lock-an-element-in-place).
- Lead a retro one topic at a time: hide what a frame holds, and everyone sees only its title until an editor shows it. See [Run a retro](https://docs.tiko.run/on-the-board/#run-a-retro).
- Hand out notes: turn any sticky note into a stack, and each drag from it takes a new empty note of the same color. See [Run a retro](https://docs.tiko.run/on-the-board/#run-a-retro).
- Set a text size in pixels, from 8 to 144, in sticky notes, texts and shapes, and align the text left, center or right.
- Choose what lies on top: bring an element to the front or send it to the back from the right-click menu, or with `]` and `[`. See [What lies on top](https://docs.tiko.run/on-the-board/#what-lies-on-top).
- AI agents and API v1 set text size in pixels and alignment, hide and show frames, and make stacks of notes.
- Tell open boards apart: the browser tab shows the board's name.
- Hold `Shift` while you resize to keep an element's proportions.
- Several selected elements snap to their neighbors together, with the same guides one element gets. See [Move, resize and rotate](https://docs.tiko.run/on-the-board/#move-resize-and-rotate).
- A client generated from the API v1 schema now knows about refusals: every call that can answer `409` declares it, with the reasons.

### Changed

- A calmer toolbar: tasks, notes, text, frames and shapes stay in reach, and the rest is one click away under **+**, by name. Every key works as before. See [Add elements](https://docs.tiko.run/on-the-board/#add-elements).
- The bar over a selection no longer grows with every feature: it keeps what you use most, and **⋯** holds the rest. See [Select and change elements](https://docs.tiko.run/on-the-board/#select-and-change-elements).
- Pick notes inside a frame without moving it: a drag that starts inside a frame draws the selection box. Move the frame by its title, or select it first and drag any spot. See [Select and change elements](https://docs.tiko.run/on-the-board/#select-and-change-elements).
- A Gantt row's title stays readable on hover: its small icons are now one menu with words, on **⋯** or a right-click on the row or its bar.
- The first tab of a Gantt's **Add** reads **From tracker**: it takes tasks from any tracker you connected, not only the one it was named after.

### Fixed

- Resizing with `Shift` held no longer clears the selection.
- The hand tool always moves the board, even when the drag starts on a frame or a note.
- Hold `Space` and drag to move around the board from any spot, also from a note or inside a frame.
- Search (`⌘K`) no longer slides out of its window after you paste a long address that finds nothing.
- Deleting elements of a running vote says why they stay, instead of doing nothing.

## [2026.12.2] - 2026-12-19

### Added

- AI agents tick reminders done, or bring one back, through MCP and API v1. See [Reminders](https://docs.tiko.run/api/#reminders).
- **Fit to the plan** under a Gantt's **Dates** sets its dates and scale so every bar, stage and milestone is in view.
- Fold Gantt columns you do not need right now: click a column's name to turn it into a thin strip, and click the strip to bring it back at the same width. See [Columns](https://docs.tiko.run/gantt/columns-and-filters/#columns).
- See what is stuck before the dates slip: mark a Gantt stage as a risk or a blocker and write why. The stage gets a coloured ring, the reason is a hover away, and its row and every group above it show the mark, so a folded plan still tells. AI agents set and clear flags too. See [Stages](https://docs.tiko.run/gantt/stages/#stages).
- Run a sync over only what needs it: filter a Gantt by plan status, such as blockers, risks or overdue tasks, together with any other filter, and save it as a view. See [Filters and views](https://docs.tiko.run/gantt/columns-and-filters/#filters-and-views).
- Sort a Gantt by its columns: by a field, by name or by dates, with up to three keys. The sort is yours alone and keeps each task under its parent; clear it and the rows come back in the order your team arranged. See [Columns](https://docs.tiko.run/gantt/columns-and-filters/#columns).

### Changed

- People who view a shared board see a Gantt bar's dates, people and notes on hover, as editors do, a stage's risk or blocker reason included.
- Reactions hang under a card or a sticky as small tabs joined to its edge, so they no longer cover the key, the status or the text. Your own reaction is tinted, not see-through.
- The cursor stays an arrow over the board and its elements, as in other whiteboards, instead of flickering between a pointing hand, an open hand and the arrow. The hand shows with the hand tool and while you drag.
- A second click on a card closes its mini-card, and the mini-card's button reads **Open**, so it fits next to **Collapse card** for every tracker.
- Everyone who can add a person to Planning can now import people from a table. Archiving the people who are not in the table stays with an admin.
- Column edges in a Gantt are easier to grab for resizing, both the task column and the field columns.

### Fixed

- A Gantt's Add for a plain task drops the extra Title heading above its field.
- In the card tool on a board, the recent inputs list no longer covers the Keys and queries, Linear and CalDAV tabs: the tabs now sit under the field.
- Import people stays on screen with a long pasted table: the table scrolls inside its box and Check stays in reach.
- A new reset password or invite link now comes into view with the link selected, instead of appearing above a long list out of sight.
- The REST API schema no longer marks element change fields as nullable when the server refuses `null` for them, so a client built from it sends valid requests.
- Importing a board whose Gantt is near its size limit no longer fails with a server error: tiko says the Gantt grows too large once its people and stages are matched.
- The query box no longer suggests the same function twice, such as `openSprints()` for a Linear cycle.
- On a live board, a change someone else made to an arrow or an element is no longer overwritten by the value it had a moment before.
- Viewers of a board can now expand and collapse Gantt rows, one by one or all at once. The fold is theirs alone: the board stays as its editors left it.
- Gantt columns no longer spill past the Gantt on the board. Columns that do not fit leave the timeline in view and wait behind a +N button that opens the expanded view, where every column shows. In the expanded view, columns wider than the window now scroll sideways with the timeline instead of covering it.

## [2026.12.1] - 2026-12-14

### Changed

- Plan a whole program in one Gantt: it now holds 1000 rows and 768 KB instead of 200 rows and 256 KB. A full plan tells you so instead of dropping your change, and when rows added by two people at once do not all fit, the one who added them hears how many were left out. AI assistants read a long plan a hundred rows at a time.
- A long Gantt scrolls and drags smoothly in the expanded view: only the rows in sight are drawn. On the board a Gantt shows its first 200 rows and a link to the rest.
- Two people can work on one Gantt at once: changes to different rows, and a move and a date change of the same row, all stay, where before the later save of the whole plan won. Undo after someone else's edit takes back only your own row.
- After this upgrade tiko cannot go back to an earlier release: the first start stores each Gantt a row at a time. Back up before upgrading, as always. Tabs left open from the earlier release reload by themselves.
- Drag a Gantt bar, stage, milestone or column edge without wiping out what others change meanwhile: the move is saved once, when you let go, and keeps their edits to other rows. Press Esc while dragging to put it back.

### Fixed

- A full Gantt now says why nothing is added: Add and the + on a row show that a Gantt holds up to 1000 rows, instead of doing nothing.

## [2026.12.0] - 2026-12-06

### Added

- Widen a Gantt column to read long values: drag the edge of its header, and double-click the edge to bring it back to the usual width. See [Columns](https://docs.tiko.run/gantt/columns-and-filters/#columns).

### Changed

- Indent, outdent and remove a whole batch of Gantt rows at once: the buttons of a selected row act on every selected row, and rows side by side keep their order. See [Arrange rows](https://docs.tiko.run/gantt/#arrange-rows).
- A Gantt filter keeps the rows under a match that leave the filtered field empty: filter by a hypothesis's teams and its epics stay in view under it. A row with another value still hides.
- The expanded Gantt leaves a few blank rows under a long list, so a selection box has room to start below the last row.
- Import people from a plain list: paste rows like `Ann Lee,Payments` or `Bob Kim,Core;Web`, no heading row needed, and the example in Import… now shows just that. See [Stages and people](https://docs.tiko.run/gantt/stages/).

### Fixed

- A Gantt dependency is made wherever you drop it on a row: another line crossing that row no longer swallows the drop, which made linking look like it worked only onto some stages.
- Long Gantt dependency lines are drawn to the end again: a line to a task far to the right no longer stops halfway in empty space.
- A Gantt dependency that loops back runs along the edge of a row instead of through the middle of rows in between, so it no longer looks like it points at their stages.
- When the tracker does not answer after you add a task to a Gantt, tiko now says so and offers Try again, instead of silently skipping the offer of tasks under and linked to it.
- The tracker picker in a Gantt's Columns no longer squeezes its arrow against the edge.
- A task's status from Jira can now be shown as a Gantt column: it was missing from the fields you could pick.

## [2026.11.3] - 2026-11-29

### Added

- Ask your AI agent to show a big change before it makes it: it tries the change, tells you what would move or go, people's work included, and makes it only after your yes. See [AI agents](https://docs.tiko.run/ai-agents/).
- Let your AI agent keep your Gantt plan current: from the notes of a planning call it adds tasks under their goals, shifts a branch by two weeks, ticks stages done, sets milestones and dependencies, all in one change you can put back from Saved copies. A plan someone made by hand needs a key with full access. See [AI agents](https://docs.tiko.run/ai-agents/).
- Let your AI agent keep the whole board, not just what it added: a key with full access renames your frames, fixes the words of notes and clears old elements on boards you can edit. tiko saves a copy of the board before the key changes people's work, and you put the board back from Saved copies in the board menu, no agent needed. An admin turns it on in Settings → Sharing. See [API keys](https://docs.tiko.run/api-keys/).
- Put your Linear issues on a board: paste an issue's link and it becomes a live card with its status, priority, labels, project and cycle, read with your own Linear API key. Teammates see a card only with a key of their own, and guests of a public link see just its identifier. Typing just `ENG-12` works too: it goes to the tracker that knows `ENG`, and when Jira and Linear both do, tiko asks once and can remember your answer. Fill a board from a whole cycle or project at once: the card tool's Linear tab takes a query in the JQL you know from Jira, such as `team = ENG AND cycle in openSprints()`, or a link to a saved view. See [Linear](https://docs.tiko.run/linear/).
- Say what an arrow means, "blocks" or "waits for API", right on the arrow: double-click it and type. The label rides along when things move, slides along the arrow when two of them crowd one spot, stays level on any bend, and takes a fill and a size from the bar above it. Search finds labels, and your scripts and AI agent can read and write them on the arrows they draw. See [Arrow labels](https://docs.tiko.run/on-the-board/#arrow-labels).
- Tell task types apart at a glance: give your own types, such as Hypothesis or Initiative, or types your tracker names in another language, their own icon in Settings → Task source. Cards and Gantt rows show it for everyone, guests of a public link too. See [Adding tasks](https://docs.tiko.run/adding-tasks/#read-a-card).
- Plan a goal with everything under it in one step: add an epic or an initiative to a Gantt, and tiko offers the tasks under it in Jira or the sub-issues in Linear, with their counts, to add nested under it, one more level down if you like. Linked tasks come too if you tick them, with what blocks the goal drawn as dependency lines, and any row can bring along what is new later. Say once that every hypothesis comes with its epics, and the plan remembers it for everyone on the board. Your AI agent can add a goal with everything under it the same way. See [Gantt](https://docs.tiko.run/gantt/#plan-tasks).
- Bring a goal's parts along when your Jira ties them with links: an admin picks link types such as "is parent of" in Settings → Task source, and epics linked that way come under their hypothesis like child issues, with their own tasks one level down. See [Jira Data Center](https://docs.tiko.run/jira-data-center/#links-that-count-as-children).

- See what your tracker says next to the plan: add any short field of your Jira tasks, such as the leading team, the quarter or the planned launch date, as a Gantt column, found by name. The tracker stays the source of truth: cells show each task's value and cannot be typed in, and you filter the Gantt by them like by any column. See [Columns and filters](https://docs.tiko.run/gantt/columns-and-filters/).
- Give a Gantt column a type: a number column takes only numbers, and a list column, such as a quarter or a stage of the funnel, lets you pick one of its options instead of typing, so the same value is always spelled the same way. See [Columns and filters](https://docs.tiko.run/gantt/columns-and-filters/).
- Keep Planning's people and teams in step with the list your team already keeps: an admin makes a webhook in Settings → Webhooks, and a script or a Google Sheet sends it the team. New people appear, changed teams follow, people who left are archived with their stages kept, and nobody retypes the team in tiko. For a one-off list, paste a table or pick a CSV file in Import…, and see who changes before anything does. See [Webhooks](https://docs.tiko.run/webhooks/).

### Changed

- A Gantt shows up to 10 columns instead of 6, and an archived field no longer takes one of the 50 places for fields, so clearing out old ones makes room. Priority, Size and Team can be archived too when a team does not use them. See [Columns and filters](https://docs.tiko.run/gantt/columns-and-filters/).
- The MCP tool `remove_elements` now answers what it removed, arrows that went with the elements included, instead of a line of text.
- Your AI agent lays a board out right the first time: it puts cards, notes and frames exactly where it means to, fits a grid of cards to its frame, sorts them by key or status, and sizes the frame to what it holds. On a large board it reads only what it needs, such as the done cards outside frames. See [AI agents](https://docs.tiko.run/ai-agents/).
- Rearranging a Gantt plan is no longer guesswork: while you drag a row, the other rows move aside and a gap shows where and at which level it will land. Near an edge the expanded view scrolls and the board pans, and Esc puts the row back. A row dropped into a collapsed row now opens it instead of vanishing from view. See [Arrange rows](https://docs.tiko.run/gantt/#arrange-rows).
- Rearrange a Gantt plan in batches: select rows with Shift and Cmd-click or by dragging a box, then move them together in one drag, drop them on the board as cards and notes, or remove them with Delete. Backspace with rows selected no longer deletes the whole Gantt. See [Arrange rows](https://docs.tiko.run/gantt/#arrange-rows).
- A Gantt plan keeps its order when dates slip: move or stretch a task past the start of one that waits for it, and the waiting task, with its stages and its own waiting tasks, moves to start the next day. Moving a task earlier pulls nothing back, and a task on your tracker's dates stays put. Your AI agent's changes to a plan do the same and say what moved. See [Gantt](https://docs.tiko.run/gantt/#plan-tasks).
- Removing a parent row from a Gantt now removes the rows under it too, instead of leaving them behind one level up. One Undo brings the whole branch back.
- API keys, reminders and the Settings People page write dates in words (`Nov 16`, or `Nov 16, 2026` outside the current year) like the rest of the app, instead of `16.11.2026` and `16.11`. The reminder field still reads `25.10 15:00` as typed input.

### Fixed

- A Gantt dependency line to a bar that starts before the shown dates no longer runs over the task names; it stays on the timeline.
- A Gantt filter now finds a parent row by its own value: a goal owned by one team shows when you filter by that team, even when the rows under it belong to other teams.
- `Enter` in the card field takes the suggestion you are typing toward, such as a field or a status, instead of sending the half-typed query. A finished word still sends it on the first `Enter`.
- The list of recent inputs in a Gantt's Add opens under the field, so it no longer covers the tabs above it.
- A parent row dragged out of a Gantt onto the board now takes its children along as cards and notes, in plan order, instead of leaving them behind in the plan.
- A reminder no longer flies off its note when your AI agent moves both at once: a reminder now goes wherever its element goes, and the agent can hang it on another element, free it, or put a free one in a frame.
- With `DATABASE_URL` pointing at a Postgres server of your own, Update now in About no longer runs with a backup of the unused local database and a rollback that would restore it instead of yours. It stops before it touches anything, and About says to back up your server and update with the installer.
- Importing a board whose Gantt has stages with no type no longer warns that stages arrived without their types, and the import report shows one Planning button instead of one per note.
- Gantt stages work from the keyboard: Tab reaches each stage, and Enter or Space opens its type, people and Done settings.
- A CalDAV card on a public link no longer offers guests a broken Jira link.

## [2026.11.2] - 2026-11-16

**Hotfix.**

### Changed

- One-click updates are now off unless you turn them on: the one-line installers ask with no as the default answer, and an install without a terminal leaves them off. The updater has root-level access to Docker, so it is your call, not a default. With `--yes` (`-Yes` on Windows) they are still turned on; add `--no-updater` (`-NoUpdater`) to keep them off. Installs that already answered keep their choice.

### Fixed

- Exporting a board to a `.tiko` file works again when the board has a timer or a picture that is still uploading; it used to fail with a server error and the download never started.

## [2026.11.1] - 2026-11-15

### Added

- See how far along a plan is: tick a Gantt row done, and its bar is hatched and struck through where it was planned instead of moving to a "done" group. Tracker tasks count as done when the tracker says so, and every parent row shows how many rows under it are done, such as 3/5. With Planning on, tick stages one by one: a finished stage stops counting in its people's workload. The API and MCP read the marks and the numbers too. See [Track progress](https://docs.tiko.run/gantt/#track-progress).
- Take a board with you to another tiko, from your laptop to your company's server. Export board in the board's menu saves one `.tiko` file with the pictures, Gantts and the tasks as you last saw them; Import on Home makes a new board from it, and a short report says what still needs connecting. Cards from a tracker that tiko does not read yet keep their title until it is connected. See [Move a board to another tiko](https://docs.tiko.run/moving-boards/).
- Let your scripts read your boards with a personal API key: list your boards, read what is on one with live task fields, and search your tasks. Make a key in Settings → API keys for all your boards or only the ones you pick; it lives at most a year and stops when you revoke it or sign out everywhere. Admins switch keys on and off for the workspace; a tiko updated from an earlier version starts with them off. See [API](https://docs.tiko.run/api/) and [API keys](https://docs.tiko.run/api-keys/).
- Ask your AI agent about your boards. tiko now speaks MCP, so Claude Code, Codex, VS Code and other agents can list your boards, read what is on one with the live status of every card, and search your tasks, signed in with an API key. tiko runs no model itself; what the agent reads goes to the model it uses. See [Connect your AI agent](https://docs.tiko.run/ai-agents/).
- Let your agent arrange your boards too. A key with write access can make and rename a board, add cards, notes, frames and arrows, lay cards out in rows or a column per status, and tidy what is there: colours, bold, text size, opacity, rotation. It can set reminders as well, at a time or for when a task on the board changes status, and they ring in tiko like the ones you set. Everyone with the board open sees it happen. What people made stays theirs: a key may move and restyle it but never changes its words or removes it. See [API](https://docs.tiko.run/api/#writing).
- Put code next to your design: the request an arrow sends, the config by its task, the migration by its database. A code block colors 27 languages in both themes, copies in one click and folds down to its title. Search finds a block by its title and its code, and the language list narrows as you type. Paste copied code straight into a block with `⇧⌘V`, and the language is picked for you when the code makes it plain. Turn on line numbers and click one to mark the line you are talking about. Your AI agent can put code on the board too, colored and with the lines that matter marked. A text or a sticky turns into code and back, arrows and reminders stay on it. Press `K` to add one. See [On the board](https://docs.tiko.run/on-the-board/#code).
- Ask your agent about the plan, not only the board: it reads a Gantt as you see it, with each task's live status, the dates the tracker holds next to yours, stages and the people on them. "What is late on the release plan?" and "is Mira overloaded in December?" get answers from the plan itself. See [API](https://docs.tiko.run/api/#gantts).

### Changed

- The guide is easier to read: every page has short sections, tables and steps instead of long paragraphs, Adding tasks and Working together are split into shorter pages, and the sidebar groups pages by what you do. The API pages link each call to its reference. Old links still land on the right section.
- The API has a full reference in the guide: every call with its fields, errors and samples in curl, Python, JavaScript and Go, each one ready to copy as Markdown for your agent. See [API reference](https://docs.tiko.run/reference/).
- A new tiko starts with Planning on, so the Gantt shows stages, people and workload from the first board. Instances already running keep their setting.
- Enter now adds a person in Share when the search finds exactly one, and adds the ticked tasks, or the only one found, in the CalDAV task picker.

### Fixed

- Fixed the note boxes in the guide that stayed dark in the light theme.
- Fixed the X in Settings that did nothing on click; only Esc closed the window.
- Fixed the Settings sections list that was cut off in a short window: it scrolls now.
- Fixed Fit view and the first open of a board, which left out everything off screen.
- Fixed Enter doing nothing in forms, such as sign-in and the board name, in browsers that hold it back, such as Aside. Sign-in also takes a name and password the browser filled in.
- Fixed the "In vote" label that stayed on notes after a vote was ended and deleted.
- Fixed a picture you paste or drop on a board blinking a moment after it appears.
- Fixed cards that a teammate or an AI agent adds showing Loading on your open board until the next refresh: they show their task at once.
- Fixed arrows your AI agent or a script draws, which looped into the top of both elements: they join the sides that face each other.

## [2026.11.0] - 2026-11-09

Requires: installer

### Added

- Your to-dos from Nextcloud, Thunderbird or Apple Reminders now sit on the board next to the tracker's tasks and stay current. Connect any CalDAV server in Settings → My tracker, choose which lists to show, and find tasks by their title in the card tool. tiko only reads them. A public instance sets `TIKO_CALDAV_PRIVATE_NETWORK=deny`. See [CalDAV tasks](https://docs.tiko.run/caldav/).
- See when a task is due without opening the tracker: cards show the start and due dates from Jira, and the milestone's due date for GitHub issues. Jira projects that keep the start in different fields work without setup; an admin can pick the field in Settings → Task source. See [Start and due dates](https://docs.tiko.run/jira-data-center/#start-and-due-dates).
- Plan with the dates your team already keeps: a task added to the Gantt takes its start and due dates from your tracker and moves when they change there. Move a bar, and it keeps your dates; a dashed frame shows where the tracker has the task when your plan says otherwise, and lines up a row's stages inside the tracker's dates at one click. Tasks planned before keep their dates. See [Dates from your tracker](https://docs.tiko.run/gantt/#dates-from-your-tracker).
- Pick what a retro talks about first with a timed vote: select the notes, give everyone a few votes, and get them ranked at the end. Votes stay hidden until then, and an anonymous vote never shows who voted for what. Until it ends, nobody can change or delete the notes in a vote; they can still be moved and take reactions. See [Voting](https://docs.tiko.run/working-together/reactions-and-voting/#run-a-vote).
- See which retro notes the team agrees with: react to a sticky note or a card with one of six emoji, and hover a reaction to see who put it. Select several notes to react to all of them at once. See [Reactions](https://docs.tiko.run/working-together/reactions-and-voting/#react-to-a-note).
- Liven up a retro with stickers: press E for about 880 animated emoji, or save any picture of the board as your team's own sticker. Stickers play like GIFs and cost the board as little. See [Around the cards](https://docs.tiko.run/on-the-board/).
- Put screenshots and pictures on the board: paste one with ⌘V, drop files from your computer, or press I to pick them. A board full of 4K screenshots stays as quick to pan and zoom as one of sticky notes, because each picture loads only as sharp as it shows on your screen. GIFs play as you look at them and rest when far away. Location and camera data are removed from photos. Pictures are kept in the database, so the backups take them along; `TIKO_FILES_QUOTA_MB` caps how much a workspace keeps, and a picture gone from every board frees its room a week later. See [Around the cards](https://docs.tiko.run/on-the-board/).
- Turn sticky notes, shapes and text to any angle, as in Miro: drag from just outside a corner, with Shift for 15° steps. Arrows follow the turned sides. See [Around the cards](https://docs.tiko.run/on-the-board/).
- Add yesterday's cards again without retyping the query: the card tool lists your last five inputs while its field is empty. They stay in your browser. See [What you can add](https://docs.tiko.run/what-you-can-add/).
- A new instance asks its first admin to pick a password of their own at the first sign-in, before anything else opens: the generated one sat in a log, a file or a hosting variable. tiko then deletes `data/password`. Instances that already have people are not affected. See [The first password](https://docs.tiko.run/security/#the-first-password).
- Fold a big plan down to its top rows and open it again with one click: Collapse all and Expand all sit at the top of the Gantt's task column. See [Gantt](https://docs.tiko.run/gantt/).
- Zoom with the mouse wheel and pan with a trackpad, as in most whiteboards: tiko tells them apart by itself. If your mouse pans instead of zooming, set Settings → Preferences → Mouse wheel to Always zoom. See [Around the cards](https://docs.tiko.run/on-the-board/).
- Your boards survive a reset of Docker Desktop and a broken database: tiko saves a copy of its database to `data/backups/` every 2 hours, keeps the last day of them and one a day for 14 days. Make one by hand with `docker compose exec backup tiko-dump`. Run the installer to get it. See [Back up and restore](https://docs.tiko.run/data-and-upgrades/#back-up-and-restore).

### Changed

- Copy as you drag, as in Miro and Figma: hold Alt as you start a drag, and a copy follows the pointer while the original stays put. Moving without snapping to guides is now ⌘ or Ctrl + drag. See [Keyboard shortcuts](https://docs.tiko.run/keyboard-shortcuts/).
- Share a board with your team in one copy: Share now has the board's own link at the top, for everyone who can open it. A teammate who follows it before you add them sees that they have no access yet, instead of landing on Home. See [Three ways to share a board](https://docs.tiko.run/working-together/#share-a-board).
- A public link no longer locks your teammates into view only: anyone it is shared with lands on the board itself, ready to edit, and Sign in on a public page takes you back to that board instead of Home. See [Public link](https://docs.tiko.run/working-together/#share-a-public-link).
- No more empty strip at the edge of Settings, menus, search and the Gantt filters: scroll bars sit over the content, show while it scrolls and fade a second after, as in the expanded Gantt.
- Shift a plan in one drag: hold Alt while you move or stretch a stage to the right in Planning, and the later stages of its row go along, gaps kept. See [Stages](https://docs.tiko.run/gantt/stages/#stages).
- Select several elements faster: a selection box takes everything it touches, not only what fits inside it whole. A frame is still selected only when the box covers all of it, so you can pick the notes inside without the frame. See [Around the cards](https://docs.tiko.run/on-the-board/).
- A big board stays smooth when you zoom far out: at 20% and below elements turn into colored blocks that keep their arrows, like a map, and a fast pinch on a trackpad runs at about twice the frame rate it did. See [Around the cards](https://docs.tiko.run/on-the-board/).
- Timers on the board are now called reminders, in the app, the guide and the site; the focus timer keeps its name. The guide page moved to [Reminders and focus](https://docs.tiko.run/focus-and-reminders/), old links still work.

### Fixed

- The people on a board no longer blink in and out of the top bar when someone's tab sits in the background, and that tab no longer reconnects every minute.
- Opening an invite link again after you have joined takes you to your boards instead of saying the link expired.
- Task bars no longer show through the month header of an expanded Gantt while you scroll.
- A view-only board no longer lets you draw arrows that vanish on refresh.
- Open a task from a Gantt on a view-only board: its key is now a link to the tracker.
- A large board no longer stutters while someone else moves things on it, in Firefox too.
- The minimap no longer slows down a big board while you pan, zoom or watch others move things.
- Arrows to the right side of a triangle or a parallelogram now touch its outline.

## [2026.10.24] - 2026-10-22

Requires: installer

### Added

- Land on Home, a page with every board you can open, the latest change first. Split your own boards from shared ones, sort by name, find a board from the keyboard with `/`, and open, rename, duplicate, share or move it to the trash from its menu. "New board" opens a board at once with its name ready to type, and Back moves between Home and your boards. A link to a board still opens the board. See [Home](https://docs.tiko.run/home/).
- Tell boards apart before opening them: Home shows each board as a small picture of its sticky notes, frames, cards, shapes and Gantts, kept current within a minute of a change. Task titles stay out of it. Switch to the compact list with the button next to the sort menu. See [Home](https://docs.tiko.run/home/#grid-and-list).
- Keep your boards in order on Home: star the ones you use daily to keep them on top, and sort the rest into folders of your own from the board menu or by dragging a board onto a folder. Stars and folders are yours alone, so teammates' Home stays as it was, and deleting a folder keeps its boards. See [Home](https://docs.tiko.run/home/#stars-and-folders).
- Get a deleted board back: deleting now moves a board to your trash on Home for 30 days, with an Undo right after. Restore it with everyone it was shared with, their roles and its public link, or delete it for good. A workspace admin sees and restores the whole workspace's trash. See [Home](https://docs.tiko.run/home/#trash).
- Run tiko on a Postgres server of your own, managed or not, with `DATABASE_URL`. The Render blueprint now brings a Render Postgres database. See [Your own Postgres server](https://docs.tiko.run/data-and-upgrades/#your-own-postgres-server).
- Remove someone from the workspace in Settings → People without deleting their account: their boards move to you with everyone else on them kept, and their tracker tokens go. They can still sign in, see that they are not in a workspace, and come back by opening an invite link with the same account. See [People](https://docs.tiko.run/security/#people).
- Open an invite while you already have an account and sign in instead of making a new one.
- Line up elements from the selection bar: align their left, right, top or bottom edges or their centers, and space three or more evenly. Elements in different frames line up on the board, arrows follow, and one Undo puts them back. See [Adding tasks](https://docs.tiko.run/on-the-board/).
- Find your way on a big board with the minimap in the bottom right corner: click a spot to jump there, or drag the frame to look around. Hide it with the map button under the zoom buttons. See [Adding tasks](https://docs.tiko.run/on-the-board/).

### Changed

- tiko keeps boards, people and settings in Postgres, in a `db` container next to it, so several API processes write at once without waiting for each other. Update with the installer: it adds the database, and the first start moves everything from `data/app.db` with the same accounts, boards, Planning lists and public links, then keeps the old file as `data/app.db.copied-<date>`. See [Coming from an SQLite release](https://docs.tiko.run/data-and-upgrades/#coming-from-an-sqlite-release).
- One-click updates save a dump of the database to `data/backups/` before they start and put it back if the new version does not come up. `make backup` writes a dump too.
- Settings come in three groups: Account, Workspace and Server. A workspace admin sets the tracker, sharing and Planning and manages people; only the server admin, the first account, sees Privacy, updates tiko and manages accounts. On a server you run alone nothing else changes. See [People](https://docs.tiko.run/security/#people).
- Disable an account or make a password reset link in Settings → Server → Accounts, which lists everyone who can sign in. Settings → People keeps inviting people and choosing who is admin.
- Resize a sticky note, shape, text, frame or Gantt from any side to change just its width or height. The side is easy to grab at any zoom, and the arrow dot in its middle still starts an arrow.
- Several cards added at once line up close together in columns of five, so a list from a query reads top to bottom.
- Share's role for the whole team now reads "Everyone in this workspace".
- Plan on the demo in your own space: add stage types, people and time off, and see their workload. Each visitor gets a workspace of their own with a copy of the sample lists, kept when they sign up. See [The demo](https://docs.tiko.run/demo/).
- The guide wears tiko's own colors in light and dark, with Docs and What's new as tabs in the top bar and a "Try the demo" button. Copy any page as Markdown, or open it in ChatGPT or Claude to ask about it.
- Guide pages are easier to scan: tables in a frame, Install with one tab per system that the whole page follows, callouts for what to watch out for, and Gantt split into a short overview and a page per planning topic. Old links to Gantt sections still land on the right page.

### Fixed

- The selection bar no longer hides behind the focus timer when a selection reaches the top of the window: it moves below the timer, so every button stays clickable.
- Cards no longer show tasks read with a Jira or GitHub token you have just replaced or removed.
- A second click on a time off bar in the Gantt closes its menu, instead of closing it and opening it again.
- On a board that mixes trackers, Gantt task titles get as much room as on a board with one tracker: the tracker logo sits where the drag grip was, and the grip shows on hover.
- Settings → People and Settings → Server → Accounts no longer say "Never signed in" for someone who joined by an invite link and has used tiko since.

### Security

- tiko no longer trusts the emSign ECC Root CA - G3 certificate, under which several intermediate keys were compromised, when it connects to your tracker, GitHub or the update server ([GHSA-6q48-6c7w-9gw2](https://github.com/advisories/GHSA-6q48-6c7w-9gw2)).

## [2026.10.23] - 2026-10-20

### Added

- Put your Jira Cloud tasks on a board: an admin enters the site address, and each person connects with their Atlassian e-mail and an API token in Settings → My tracker. Cards come by key, by link, by a link copied from a Jira board or by a JQL query with suggestions as you type, and stay live like Data Center ones. See [Connect Jira Cloud](https://docs.tiko.run/jira-cloud/).
- Run tiko behind Railway or Cloudflare and still count each visitor on their own: `TIKO_TRUSTED_PROXIES` and `TIKO_CLIENT_IP_HEADER` tell the web container which proxy to believe about the visitor's address, which sign-in and demo limits use. Values per platform are in [The client's address](https://docs.tiko.run/configuration/#the-clients-address).
- Expand a Gantt over the board to work on a long plan at full size: days keep a readable width, the timeline scrolls sideways under the task column, and the view opens on today. Esc takes you back to the board.
- Set a timer without spelling the time out: type `3` and pick 3 minutes, 3 hours or 3 days; type `tu` and pick Tuesday at 10:00, 14:00 or 18:00. Each suggestion shows when it goes off, and Tab takes the first one.
- Add a run of tasks at once: `APP-1 - APP-20` (or `APP-1..20`) in the Task card tool or pasted on the board adds every task from the first to the last, up to 50.
- Jump back to where you were: after search or the timer list moves the board, press B or the arrow under the zoom buttons.
- Cut with ⌘X (Ctrl+X): the selection goes to the clipboard and off the board, in one undo step.
- Each creation tool has its own pointer, a crosshair with the tool's icon, so you can see which one is picked.
- Choose where task links open: Settings → Preferences → Open task links in, a new tab or this one.
- Hear when tiko Cloud opens: leave your e-mail on tiko.run and get one message when the hosted tiko starts, free plan first. Tick a box if you also want news: that message asks you to confirm it, and you can unsubscribe anytime. The new [Privacy](https://tiko.run/privacy/) page says what is kept and how to have it removed.
- Try Planning mode on the public demo: the welcome Gantt opens with stages, people, Priority, Size and Team columns, working days and a clash with someone's time off. The demo's people and stage types are made-up samples everyone shares; you plan with them on your own boards, and nobody can change the list.

### Changed

- The demo says where your boards live: only you see them, they are deleted after 7 days without a visit, and real work data does not belong there.
- The card tool says what it takes in one line, with a link to [What you can add](https://docs.tiko.run/what-you-can-add/): keys, links, ranges and queries for each tracker, with examples.
- Sign-in remembers the browsers you signed in from, for a year: wrong passwords typed somewhere else no longer hold you up there. Wrong passwords are also counted per address now, so one place that keeps guessing slows down only itself.
- tiko.run reads easier on a wide screen: a wider page, larger text, and the install command for your system: PowerShell on Windows, the shell script on macOS and Linux.
- tiko.run is now one canvas you scroll through: the board in the first screen pulls back to show the rest of the canvas, each feature has its own frame with a drawing of the real board, ten board layouts sit in a carousel you can drag, and a map shows what stays on your server.
- Selecting several lines of text shows one even highlight instead of darker bands where the lines meet.
- The site, the README and About now say "No ads, no analytics trackers" and "Your tracker stays the source of truth" instead of "No tracking" and "never edits it"; the site links to the list of usage counts tiko sends.
- Write to tiko at hi@tiko.run, report a vulnerability to security@tiko.run and a Code of Conduct issue to conduct@tiko.run.
- The Gantt's task column and field columns now sit on a light gray panel, so it is clear where the timeline starts.
- The **+** at the ends of a Gantt's timeline adds one step of its scale instead of a whole quarter: a week on Days, a month on Weeks, a quarter on Months, a year on Quarters.
- The daily usage counts now say how many boards changed in the last week and which system tiko was installed on, and the installer says whether it is a new install or a retry. Still only counts, nothing about any one person, and a restart no longer sends an extra count. Every field is listed on the Usage stats page of the guide.
- Share says plainly who gets a board: "Everyone in tiko" is now "Everyone with an account", "Anyone with the link can view" is now "Public link", and each line says who gets in. The guide compares the three ways to share in [Working together](https://docs.tiko.run/working-together/#share-a-board).
- About knows when a release cannot be installed with one click: if any release you missed needs the installer, About shows the installer command for your system instead of **Update now**, and nothing is stopped. See [When a release needs the installer](https://docs.tiko.run/updates/#when-a-release-needs-the-installer).

### Fixed

- Behind nginx set up from the guide's example, tiko sees each visitor's own address again: the example now passes it on.
- The welcome tour no longer opens with a focus outline around its close button.
- A second click on a Gantt stage closes its menu again, instead of reopening it when the Gantt is selected.
- On the Gantt's Weeks scale, month lines now fall on week lines: a week belongs to the month most of its days are in.
- A closed GitHub issue with a status label such as `shipped` shows that label as its status instead of "Closed".
- On a public board a GitHub card that cannot be read right now still links to its issue.
- Copy next to a public or invite link no longer does nothing when tiko is opened over plain HTTP by an IP address: when the browser refuses to copy, the link is selected and a message asks to copy it by hand.
- The database copy made before an upgrade now starts the previous version again: it is taken before the first step of the upgrade, not halfway through.
- Replacing or removing your Jira token clears what the old token read: cards show only their keys until the new token reads them.
- A GitHub task on a Gantt bar shows the same short key as the task column.
- The focus timer no longer flashes at the top of the page while it loads or on the sign-in screen.

## [2026.10.22] - 2026-10-17

### Added

- Planning mode for the Gantt, off by default: an admin turns it on in Settings → Planning, and rows can then be cut into stages such as Discovery, Build or On hold. Stage types are shared by every board.
- People on Gantt stages in Planning mode: one list of people for the whole tiko, added by hand, on the fly from a stage, or picked from the assignees of the Gantt's tasks. Names show after the stage type or under each stage.
- Columns in the Gantt in Planning mode: Priority, Size, Team and fields of your own, typed straight into the cells. An empty cell shows the parent row's value.
- Filters and saved views in the Gantt in Planning mode: filter rows by any field or by person, with inherited values and teams counted through people on stages, and save a set of filters as a view every Gantt can use.
- Time off for people in Planning mode: dates only, added in Settings or on a Time off lane in the Gantt. A stage whose person is away gets a red outline and says who is away.
- A person's workload in Planning mode: twelve weeks of their stages across every board, with clashes in red and time off hatched. Stages on boards you cannot open show as Busy.
- Working days only in the Gantt in Planning mode: weekends are hidden, stages snap to working days, and durations leave out the days off listed in Settings.

- What's new in the guide: a page per release with what you can try, told in a few lines, with short clips and pictures where they help, and the fixes and smaller changes below. Click a clip or a picture to see it full size.

### Changed

- The Gantt reads easier: larger text and stages, taller rows, header labels centered and months spelled out.
- The Gantt's Weeks scale shows months over weeks, and each week reads by its dates, such as 5–9, instead of its ISO number.
- The guide keeps its header in place and transitions between pages without a full reload.
- Larger text in the guide, from the sidebar to the page body.

### Fixed

- Pages with code blocks no longer jump right after you open them from a page without code.

## [2026.10.21] - 2026-10-15

### Added

- A short product tour on a person's first editable board: adding tasks, search filters, timers, the Gantt chart and the focus timer, each with a small animation. About → Take the tour runs it again.

- Getting started: a short list of things to try next to About. Items tick themselves when you add a card, paste a link, search with a filter, set a timer, open the timer list, put a task on a Gantt chart, start a focus session or connect your tracker. Show me walks you through each one on your board.

## [2026.10.20] - 2026-10-14

### Added

- Usage stats: the installers send one event per install and a running instance sends one ping a day with its version, how it runs, the kinds of trackers in use and the number of people and boards as ranges. No personal data, board contents or addresses. Every field is listed in the guide's [Usage stats](https://docs.tiko.run/privacy/) page; turn them off in Settings → Privacy, with `TIKO_USAGE_STATS=false` or with the installer's `--no-stats` (`-NoStats`).

- Error reports, off by default: an admin turns them on in Settings → Privacy or with `TIKO_ERROR_REPORTS=true`. A report holds the error type, the lines of tiko's code it came through and the version; no error text, request, people or board contents, and the page sends through the tiko server. `TIKO_ERROR_REPORTS_DSN` sends them to your own Sentry.

### Changed

- "No telemetry" in the README, the site and About now reads "No tracking", with a link to what is sent.

## [2026.10.19] - 2026-10-14

### Changed

- About shows the download of a one-click update under "Updating to", instead of a separate card the panel covered, and names the new versions once.
- After a one-click update About offers a **Reload** button as soon as the new version serves the page, instead of reloading by itself once the updater has cleaned up.

### Fixed

- A selected Gantt chart shows one bar: the scale, dates and milestone buttons moved into the selection bar instead of a second bar under it.

## [2026.10.18] - 2026-10-14

### Fixed

- The Windows installer installs Docker Desktop on a new user profile too: it registers winget for the profile instead of stopping with "winget is missing".
- The download bar of a one-click update no longer jumps back: it moves by layers and images instead of bytes, whose total Docker learns only along the way.

## [2026.10.17] - 2026-10-14

### Added

- One-click updates: an admin clicks **Update now** in About, watches the download and the restart, and the page comes back on the new version. tiko copies the database first, goes back to the previous version when the new one does not start, and keeps the disk to two releases and three such copies. The installers ask to turn it on, yes by default; it runs a small `updater` service, the only part of tiko with access to Docker.
- About shows every release you missed and marks security releases, breaking changes and hotfixes. A security release turns the About dot red and shows admins a banner until they upgrade. **Check now** in About asks GitHub at once.
- A bar above the selection, one for any element: pick a fill for several sticky notes and shapes at once, with one Undo for all of them, and see a color on the board before you pick it. A mixed selection can be narrowed to one kind of element. The bar also collapses cards, adds a timer, duplicates and deletes. It replaces the color pickers of the sticky note and the shape.
- Frames take a fill: one of the six colors, shown as a light tint under the elements inside.
- Style beyond color in the selection bar: opacity for sticky notes, shapes, frames and text, a 1, 1.5 or 3px or dashed outline for shapes, and text size and bold.

### Changed

- tiko checks for a new release every 30 minutes instead of every 6 hours, and About refreshes the answer every 5 minutes.
- Saving boards no longer queues behind the disk with several API processes: SQLite stops flushing to disk on every commit. In a load test of 2000 demo visitors on 4 cores, a board save went from 1.8 s on average to 18 ms. A crash of tiko loses nothing; a power cut or a crash of the host may lose the last changes to the database, of boards, settings or accounts alike.

## [2026.10.16] - 2026-10-14

### Added

- Shapes: rectangle, rounded rectangle, ellipse, rhombus, triangle, parallelogram, hexagon and cylinder, for a flowchart next to the tasks. Pick one in the toolbar (`S`), drag to set its size or click to place it, type text, pick a fill. Shapes take arrows, timers and frames like sticky notes, and search finds their text.
- `TIKO_SOCKET_DIR` lets the web container reach the API over Unix sockets in a directory both share, instead of the Docker network: about a tenth less CPU on busy boards in our measurement. Off by default. See "A Unix socket between the containers" in the guide's Configuration page.
- `tiko.run` gets a landing page instead of a redirect to the guide: what tiko is, a board that plays in the first screen, three ways to lay a board out drawn as small boards, the demo and the install command one click away. A shared `tiko.run` link previews with the headline over the board. `tiko.run/install.sh`, `tiko.run/install.ps1` and the old links to guide pages keep working.
- Monitoring: `/metrics` now tells how busy an instance is. Open boards and sockets, live messages and bytes, sockets the server closed, the time to check and save a board, the delay of the event loop, the wait for the database, busy worker threads and, on a demo, visitors against the limit. `TIKO_METRICS_TOKEN` lets Prometheus read them without an account. See "Monitoring" in the guide.
- Monitoring: `tiko_db_held_seconds` tells which kind of work holds the database, as a sum and a count by `kind`.
- `TIKO_DEMO_LIMIT` sets how many demo visitors an instance keeps at once. Empty means 500, as before.
- GitHub private repositories: add your own GitHub token in Settings → My tracker, and issues and pull requests of the private repositories it reads become live cards. Your GitHub cards then refresh at the board's pace on your own request limit. A private task shows in full only to a person whose own token reads it: others on the board see its key with a hint to connect a token, a guest of the public link sees the key only. See "Your own token" in the guide's GitHub Issues page.

- `TIKO_METRICS_PORT` opens a second port for `/metrics`, served by its own thread: Prometheus keeps getting the numbers of an instance that is too overloaded to answer on port 8000. It needs `TIKO_METRICS_TOKEN`. See "Monitoring" in the guide.

- `TIKO_WORKERS` runs several API processes, one core each, so an instance with many busy boards is no longer held to one core. A board is always served by the same process; signing out, role changes and the limits on wrong passwords and public links work across all of them. With several processes each has its own metrics port, counted up from `TIKO_METRICS_PORT`. See "Several processes" in the guide's Configuration page.

### Changed

- An instance with thousands of boards answers as fast as an empty one: the list of your boards no longer reads every board of the instance, and requests that only read no longer wait for the ones that write.
- The socket of a public link moved from `/api/public/{token}/live` to `/api/public/{token}/live/{room}`, with `room` taken from `GET /api/public/{token}`. Reload public boards left open over the upgrade.
- The limits on wrong passwords, demo starts, people searches and requests of a public link are kept in the database, so they survive a restart of the API.

- `/metrics` answers only to admins and to the metrics token. A member or a demo visitor, who could read it before, gets 404.
- A card's node type in the API and in stored boards is `task_card` instead of `jira_card`, now that a card holds a task of any tracker. Boards are rewritten on the first start of the new version, and tiko first copies the database to `data/backups/before-v12-<time>.db`. A board sent to the API with `jira_card` is still accepted. Reload tabs left open over the upgrade.
- After an edit the server checks the elements that changed instead of the whole board. On a board of 1000 elements a check took about 60 ms on a laptop and stalled everyone on the instance for that long; it now takes about 4 ms.
- Pointers, selections and drags of the people on a board reach the others as one message for the whole board, at most 20 times a second, instead of one message per move and person. Ten people moving at once used to mean 200 messages a second for every tab on the board; now it is 20.
- A board with ten or more people on it sends pointers, selections and drags 10 times a second instead of 20, and the web app moves them evenly in between, so they look the same while the server sends half the messages.
- Sockets of live boards are no longer compressed per message. Compressing every pointer frame took up to 15% of the server's core in a load test; a busy board now sends more bytes and the server has more room for people.
- About: "Report a bug or idea" opens the form chooser for a bug, an idea or a question instead of the list of issues.

### Fixed

- Demo: a visitor who only opened their board counted as one who changed it, so they kept their place for a week and a full demo could not give it to a newcomer. Opening a board no longer gives it a new version; such a visitor leaves within the hour and makes room at once when the demo is full.
- An instance no longer stops at about 510 open boards. The web container's nginx kept its stock limit of 1024 connections per worker, and past it every request answered 500. The limit is now 16384.
- An instance on a Linux host no longer stops at about 1000 open boards: the compose files raise the API container's limit of open files from the host's 1024 to 65536. If you run tiko from your own compose file, add `ulimits: nofile: 65536` to the `api` service.
- From source, `docker compose up` brings the containers back after a crash or a reboot of the host, as `compose.release.yml` already did.
- Install guide: a "Lost the password" section says where the first password is kept after each way of installing, with commands for Windows PowerShell next to the ones for Linux and macOS. The guide used to point to the log, which has no password after the one-line installer, and gave Windows a `grep` command that PowerShell does not have.

## [2026.10.15] - 2026-10-11

### Added

- GitHub cards: the mini-card shows the labels as chips in their GitHub colors and the author. A task without a priority no longer shows an empty Priority row.
- Demo mode: `TIKO_DEMO=1` turns an instance into a public demo. "Try the demo" at `/demo` gives anyone a board of their own without an account, with their own task statuses, kept for 7 days after their last visit. Limits hold off abuse: 5 new visitors an hour per address, 500 on the instance, 3 boards each. A visitor who likes it presses "Sign up to keep it" and stays as a regular member with the same boards; an account nobody signs in to for 90 days is deleted. The instance keeps its tracker: visitors work on the demo tasks, and whoever signs up connects their own token and adds real tasks next to the demo cards. Share on such an instance finds a person by their whole username, 20 searches a minute, and has no "Everyone in tiko". See "Running a demo" in the guide.
- `TIKO_BOARD_LIMIT` sets how many boards a person may own, admins aside. Empty means no limit.
- Toasts: the result of an action shows as a toast in the bottom right. Saving your profile, password, token or the task source, deleting a board, sharing it, changing a person's role and revoking a link now say that they worked, and an action the server refuses says why in the same place. Errors of typed input, like a wrong password, stay under their form.
- GitHub Issues: an issue or a pull request of a public repository becomes a live card on any tiko, with no token and no setup. Paste its link on the board, or type the link or `owner/repo#12` into the card tool. The status follows GitHub (Open, Draft, Merged, Closed, Not planned), and an open issue with a label like `planned`, `in progress` or `shipped` shows that label as its status. Without a token cards update every few minutes inside GitHub's limit of 60 requests an hour; `GITHUB_TOKEN` in the environment brings back the board's pace. See "GitHub Issues" in the guide.
- Tracker logos: on a board that mixes trackers every card and Gantt row starts with the logo of its tracker, so you see at a glance where a task comes from. A board with one tracker looks as before. The mini-card and the sync list always show the logo.
- Demo tasks stay live on an instance connected to Jira: the welcome board keeps its titles and statuses next to your Jira cards, and the sync list shows each tracker on its own row. A task now belongs to its tracker, so the same key in two trackers is two tasks.

### Changed

- The card tool is called "Task card" instead of "Jira card" in the toolbar, the context menu, the shortcuts list and the command palette.

### Fixed

- `make up` prints the addresses of the ports set in `.env`, and `scripts/worktree-setup.sh` gives a worktree a stack of its own when its folder is named like another one or its `.env` came from the main checkout.
- A variable left empty in `.env` means its default. An `.env` copied from `.env.example` stopped the start on the empty `TIKO_TRACKER=`.
- "Test connection" checks the Jira address the instance is set to. Only an admin can test another address, so a member cannot make the server call a host of their choice.
- Deploy to Render puts both services into a project named `tiko` with a `production` environment instead of leaving them ungrouped.
- The web container starts as many nginx workers as it has CPUs to use. On Railway it started one per core of the host, 48 of them.

## [2026.10.14] - 2026-10-10

### Added

- Public link: the owner of a board turns on "Anyone with the link can view" in Share, and anyone opens the board without an account, view-only. Tasks from a tracker show a guest only their key, and the board updates live as people change it. Turning the link off stops it for good; an admin can switch public links off in Settings → Sharing. See "Working together" in the guide.
- Live boards: everyone on a shared board sees each other's changes as they happen. Changes to different parts of one element merge; when two people change the same thing at once, the later change wins. Viewers watch live. See "Working together" in the guide.
- Undo and redo go through your own changes only.
- A dropped connection no longer costs work: you keep editing, "Reconnecting…" shows, and changes merge when the connection is back. After 30 seconds offline with unsent changes tiko warns and the browser asks before the tab is closed. Restarting tiko under open boards loses nothing.
- A role change, lost access or an ended session reaches an open board at once and says what happened.
- Presence on shared boards: avatars of the people on the board in the top bar, each person's cursor with their avatar, an outline around what they have selected, elements that move while someone drags them, and other people's changes gliding into place.
- One-command install for Windows 10 and 11: `irm https://tiko.run/install.ps1 | iex` installs WSL 2 and Docker Desktop after asking, with one restart, then starts tiko and opens the browser.
- From source, `TIKO_PORT` and `TIKO_API_PORT` in `.env` move `docker compose up` to other ports, so a second copy runs next to the first.

### Changed

- Dark theme is a soft slate instead of near-black, with lower contrast, after GitHub's dark dimmed palette.
- **Breaking for instances behind their own reverse proxy:** boards are edited over a WebSocket at `/api/boards/<id>/live`. A proxy that does not pass WebSocket upgrades leaves boards view-only; the guide has settings for nginx, Caddy and Traefik under Configuration. `docker compose`, Railway and Render need no changes.
- Reload tabs that were open during the upgrade: a tab still running the old app saves the old way and keeps reloading the board. Pages are now served with `Cache-Control: no-cache`, so a reload always gets the current app.
- The "This board changed in another tab" reload is gone: two tabs or two people no longer overwrite each other.
- Selecting an element no longer brings it to the front: stacking is the same for everyone on the board.
- Pan and zoom are remembered per person in the browser instead of being saved with the board.
- `PUT /api/boards/{id}` keeps working and is applied to the live board, so people who have it open see the change.
- The installers print the address, username and password as a highlighted block.

- The guide at [docs.tiko.run](https://docs.tiko.run) has a new look in tiko's colors and fonts, a start page with links to every section, and a regrouped sidebar. Page addresses did not change.
- The README is shorter. The roadmap, the list of trackers and the architecture overview moved to the guide: [Roadmap](https://docs.tiko.run/roadmap/), [Task trackers](https://docs.tiko.run/trackers/), [Architecture](https://docs.tiko.run/architecture/).

- The guide moved to [docs.tiko.run](https://docs.tiko.run), and the installer is `curl -fsSL https://tiko.run/install.sh | sh`. Old `tiko-run.github.io/tiko` links redirect.

## [2026.10.13] - 2026-10-09

### Added

- One-command install for Linux and macOS: `curl -fsSL https://tiko-run.github.io/tiko/install.sh | sh` checks the machine, installs Docker after asking (Docker Engine on Linux, Colima on macOS), writes `.env` with a generated password and key, and starts the latest release. Running it again upgrades and keeps your data.
- Install guide with step-by-step Docker setup for Windows, macOS and Linux, everyday commands and fixes for common errors.
- `TIKO_PORT` sets the port of `compose.release.yml`; each release attaches its compose file pinned to that version.

## [2026.10.12] - 2026-10-09

### Added

- Deploy to Render button: a private `tiko-api` with a 1 GB disk and a public `tiko-web`, both from the released images, with the password and the encryption key generated on deploy.

### Fixed

- The web image reaches the API by a short host name on platforms whose DNS needs a search domain, such as Render's private network.

## [2026.10.11] - 2026-10-09

### Changed

- The project is now called tiko and lives at [github.com/tiko-run/tiko](https://github.com/tiko-run/tiko). Images move to `ghcr.io/tiko-run/tiko-api` and `ghcr.io/tiko-run/tiko-web`, the guide to [tiko-run.github.io/tiko](https://tiko-run.github.io/tiko/). Environment variables are now `TIKO_PASSWORD`, `TIKO_SECRET_KEY` and `TIKO_TRACKER`; the session cookie is `tiko_session`, so everyone signs in once more. Browser preferences and focus tracks added in the browser start fresh. Boards and settings in `data/app.db` stay as they are.

## [2026.10.10] - 2026-10-08

### Changed

- Sign-in asks for a username and a password. An upgraded instance creates the account `admin` with the instance password it had, so you sign in as `admin` and find every board and the tracker connection as before. After that `TIKO_PASSWORD` and `data/password` are no longer read.
- API: `POST /api/auth/login` takes `{username, password}` and answers `invalid_credentials` instead of `invalid_password`; `GET /api/auth/status` also returns `me`. Sessions are stored on the server, so signing out ends the session for good.

### Added

- Settings → Profile and Security: change your name, username and password, and sign out everywhere. Changing the password signs out your other devices.
- Settings open in a window over the board with sections: Profile, Security, Preferences (theme, paste text as) and, for admins, Task source. Open it from the main menu or with `⌘,`; the section stays in the link (`?settings=security`). On a narrow screen it fills the screen and lists the sections first.
- The main menu shows who is signed in and ends with "Sign out".
- Settings → People for admins: invite people with a one-time link (7 days, no mail needed), make someone admin or member, disable them, or give them a password reset link (24 hours). Open links are listed and can be revoked.
- `python -m app.reset_password <username>` in the api container prints a reset link for a locked-out admin.
- Board sharing: each board has an owner. "Share" in the top bar adds people as editors or viewers, opens the board to everyone in tiko, or hands it to a new owner. Viewers get a "View only" board with no toolbar, and the server refuses their saves. A board you cannot open is not in your list. Admins act as owner on every board and find the others under "All boards". Each new person gets their own welcome board.
- Each person connects their own Jira token in Settings → My tracker, and cards show each person what their own Jira access allows. Task data is fetched and cached per person, so a shared board never shows a task through someone else's token. Without a token a card shows its key and "Connect your Jira token to see this task". An upgraded instance keeps its token as the admin's. Task source (admins) holds the provider, the Jira URL and the refresh interval; moving to another URL asks everyone to enter their token again.
- `TIKO_TRACKER` and `JIRA_BASE_URL` set the tracker at deploy time, so tiko can be handed over with Jira already in place: admins only invite people and everyone adds their own token. Settings → Task source shows them read-only.
- API: `GET /api/boards` returns `{boards, all}`, and every board carries `my_role` and `owner`. New routes: `/api/boards/{id}/members`, `/everyone`, `/transfer`, `/api/people/directory` and `/api/me/tracker`. `PUT /api/settings` is for admins; its `jira.token` becomes the admin's own token, and `jira.token_state` in `GET /api/settings` is the caller's. Tasks gain the state `no_token`.

- A logo: the emblem is a dot grid where one dot grew into a card. The app has a favicon and a home screen icon, the sign-in screen and the About panel show the emblem, and the user guide shows the logo. Logo files, the app icon and social covers for GitHub and Product Hunt are in `brand/`.

## [2026.10.9] - 2026-10-08

### Changed

- Release numbers are now `YYYY.M.N`, counting releases within the month, so a hotfix can ship on the same day. The next release after 2026.10.8 is 2026.10.9; image tags and update checks work as before.

### Added

- Password sign-in: every instance asks for a password before it shows boards or answers the API. Set it with `TIKO_PASSWORD`, or leave it empty and tiko generates one on first start, prints it to the API log and saves it to `data/password`. The Railway template generates it too. A sign-in lasts 30 days; "Sign out" is in Settings. `/metrics` now needs a sign-in as well.
- Deploy on Railway: a one-click template in the README and the quick start guide runs the released images with boards on a volume and a generated encryption key.

### Fixed

- A tab left open across an upgrade no longer goes blank when it opens a board: it reloads once to get the new version.

## [2026.10.8] - 2026-10-08

### Fixed

- The web container no longer loses the API after the API restarts on a new address, as it does on every redeploy on Railway or Render. The API address is now set with `API_UPSTREAM` (default `api:8000`), so the web image runs on hosts without compose networking.
- The keyboard shortcuts list shows the second Redo shortcut as `⌃Y` on macOS and `Ctrl+Y` elsewhere instead of `CTRL Y`.

## [2026.10.7] - 2026-10-07

### Added

- User guide at [tiko-run.github.io/tiko](https://tiko-run.github.io/tiko/): quick start, adding tasks, search, Gantt, timers, keyboard shortcuts and self-hosting. It is written in `docs/guide/` and published on every change to `main`.
- Paste onto the board: `⌘V` over the board turns copied text into a text element at the pointer, or a sticky note if you pick that under "Paste text as" in Settings. When the clipboard holds only task keys or task links, for example the URLs of several open Jira tabs, each one becomes a card, up to 50 in a grid; keys that cannot be added are listed in a short notice. Elements copied in tiko paste as before.
- Long text in a sticky note gets smaller as you type so it always stays inside the note, and grows back when you delete or make the note bigger. A note holds up to 2000 characters: past that, typing and pasting stop and a "no entry" sign flashes over it. Older, longer notes still show in full.
- A fresh install opens on "Welcome to tiko", a sample board with demo task cards in frames, sticky notes on what to try, arrows, a Gantt with a milestone and a dependency, and a timer. Everything on it can be moved, edited or deleted, and once deleted it does not come back. Upgrades keep their boards and get no sample. A board that was never saved opens fitted to the screen.
- Search on the board: press `⌘K` or `⌘F` (`Ctrl+K`, `Ctrl+F` on Windows and Linux) or pick "Search" in the main menu, and type. The palette finds any text on the board: sticky notes, text, frame titles, Jira cards by key, title, status, assignee, type or priority, timer notes, modules, Gantt rows and milestones. Several words narrow the results, matches are highlighted and each row says where it lives. Arrows and Enter, or a click, move the board to the element, select it and flash it. An empty search lists your recent jumps and the board's frames. A query typed in the wrong keyboard layout (Russian or English) still finds what you meant.
- Search previews and highlights: moving through results with the arrow keys moves the board to each one, in the space under the palette, and Esc puts the board back where it was. While you search, matches are ringed on the board and everything else fades. `⌘Enter` or "Select all N" selects every match and fits them in view, ready to collapse, move or delete together.
- Search filters: type `@anna`, `status:review`, `type:bug` or `priority:high` to narrow search to Jira tasks, and start with `#` to find only frames and modules. While you type a filter, the palette suggests the values on the board with task counts; Tab or Enter turns one into a chip. Several values of one field mean any of them, different fields must all match. Backspace in an empty input turns the last chip back into text; values with spaces go in quotes: `@"Anna Lee"`.
- Commands in search: the palette also offers app commands with their shortcuts (add a sticky note, text, frame, timer, Jira card or Gantt, show timers or the focus timer, switch the theme, keyboard shortcuts, settings, new or renamed board) and other boards by name as "Go to board". Start with `>` to list only commands and boards, or open the palette right there with `⌘P` or `⌘⇧P` (`Ctrl` on Windows and Linux) or "Commands" in the main menu; pressing it again in the palette narrows to commands, then closes.
- Timers on the board: a small amber cube that counts down next to the thing you are waiting for. Pick the Timer tool (`R`) and click a card, sticky note, text or module, or right-click one and choose "Add timer"; it attaches beside the element, moves with it and goes away with it. A timer on an empty spot stays on its own. Click the cube to note what you are waiting for and set when it goes off: 15m, 1h 30m, tomorrow 10:00, fri 9:00, 25.10.2026 15:00. When the time comes you get a browser notification and a chime, the cube turns coral, the tab title shows a count, and a note at the top right offers Done, +10 min and +1 hour. Timers that went off while the board was closed are listed when you open it.
- Timer list: a button left of the sync indicator counts the board's running timers, with a coral badge for those that went off; hover it to see the next one. It opens a panel with every timer of the board, grouped as Gone off, Today, Later, Waiting for status and Done. Click a row to move the board to that timer; the panel stays open until Esc or ×. "Timers" in the main menu opens it too.
- Timers can wait for the tracker: on a Jira card, pick "When the status changes" and the timer goes off as soon as the board sees the task leave its current status, with the new status in the notification. While such a timer waits, the board keeps checking the tracker even when its tab is in the background, so the notification comes while you are in the tracker. Clock timers can repeat every day, on weekdays or every week; Done moves a repeating timer to its next time.
- Focus timer: a pomodoro capsule at the top center of the screen. Start 25 minutes of focus with one click; a chime and a browser notification mark the end, then a 5 minute break, and a 15 minute one after every fourth round. The capsule's color shows the state: gray at rest, green warming to raspberry as the focus runs out, blue on pause, lavender on a break; hover its icon for the state and round. The sliders button sets the lengths, rounds, sound, notification and auto start, and skips or resets the cycle. The countdown survives a reload. Hide it from the main menu.
- Background music under the focus timer: seven built-in lofi tracks (CC0, from OpenGameArt) play in a loop from the capsule's player row. Pick a track, set the volume or add your own audio files in the Music tab of the timer settings; your files stay in this browser (IndexedDB) across reloads until you remove them, and are never uploaded. The Music tab shows how much space they take and whether the browser protects them from automatic cleanup, and names any file it could not keep. Music pauses on breaks and comes back with the next focus, unless you turn that off.
- Arrows can point at a spot instead of an element: drag an arrow from a handle and release it over empty space. Its free end shows a dot on hover; drag it to point elsewhere. Deleting the arrow removes its free end too.
- Smart guides: a dragged element snaps to the edges and centers of the others on screen and to an equal gap in a row or column, with dashed alignment lines and gap markers as in most whiteboards. Resizing snaps to the width or height of the others and marks each element of that size. Hold Alt to move or resize freely. The sticky color bar and module controls hide while you drag.
- About button in the bottom left: what tiko is, the running version with a link to its release notes, and links to the source on GitHub, documentation and issues.
- Modules: interactive blocks added from the Modules button in the toolbar (`M`) or the right-click menu. The first one is Gantt: a timeline over days, weeks, months or quarters, with its own name (double-click the header), a line for today, start and end dates, and "+" buttons that add a calendar quarter on either side. Stretch the block to give each day more room.
- Gantt rows: drop a Jira card onto a Gantt to plan it as a bar at the drop date, or use "Add" in the module: a task from the tracker by key, link or JQL, or a plain task that lives only on the board. Bars show the task's live status color, and done tasks are struck through. Drag a bar to move it, drag its ends to change the dates, drag a row's label to reorder it, or drag it out onto the board to turn it back into a card (plain rows become sticky notes). Plan dates stay on the board and are never written to Jira. Drag the border of the task column to show more of the titles.
- Gantt rows form a tree: nest tasks and plain rows under each other up to five levels by dragging a row label right or with the indent buttons, and add a row under any row. A row with children keeps its own dates and always covers its children (a task keeps its key, title and status color): stretch it wider than its children, drag it to move the whole branch, and collapse it. A child that moves past its parent's edge pushes the parent out. A task row opens in the tracker from its own link button, so dragging never opens it by accident. Deleting a parent keeps its children one level up.
- Gantt milestones and dependencies: add a milestone from the module controls, rename it with a double-click and drag it to its date. Drag the dot past a bar's end onto another row to say that row starts after this one; the line follows both bars and turns amber when the second one starts before the first ends. Click a line to remove it; deleting a row removes its lines. Hover a bar to see its exact dates and length; they follow the bar while you drag it or its ends. A milestone shows its date on hover.
- Update notice: when a newer tiko release is out, the About button gets a dot and the panel links to what's new and how to upgrade. The server asks GitHub at most every 6 hours; `UPDATE_CHECK=false` turns it off.

### Changed

- Panels, menus and dialogs scroll with thin scrollbars in the theme's colors instead of the browser's default bars.
- tiko is now licensed under the GNU AGPL v3 (`AGPL-3.0-only`) instead of MIT. Using and self-hosting it stays free; if you modify tiko and offer it over a network, you share your changes under the same license. Contributions need the [CLA](CLA.md), and the name and logo follow [TRADEMARKS.md](TRADEMARKS.md). Releases up to `v2026.10.6` remain available under MIT.
- The Theme item in the main menu has an icon.
- The sync indicator shows only a colored dot and the last sync time: green when every tracker syncs, amber when some fail, red when none do. Click it to see each tracker with its last sync and the reason it fails.

### Fixed

- A plain Gantt row's title opens for editing on a double-click again.
- A selection box no longer picks up a frame or element that was dragged earlier and sits outside the box.
- Syncing resumes on its own on the next tick after the network or VPN comes back, instead of waiting out a backoff of up to five minutes. Only rate limits and Jira server errors slow polling down now.

## [2026.10.6] - 2026-10-06

### Added

- Boards on an infinite canvas: add Jira task cards by key or link, pan, zoom and drag; boards save automatically and reopen as left. Works out of the box with built-in demo tasks.
- Connect Jira Data Center with a personal access token in Settings; the token is encrypted at rest with `TIKO_SECRET_KEY` and never sent back to the browser.
- Card statuses refresh on their own while a board is open (every 30 s by default, configurable), with one batched Jira request per board, an "updated N s ago" indicator, "Refresh all" and automatic backoff when Jira struggles. Closed tasks are struck through.
- Frames, sticky notes, free text and arrows. Drop cards and notes into a frame to group them; moving the frame moves everything inside, and deleting it keeps the contents. Box-select or shift-click to move or delete several items.
- Right-click menu on the canvas: add a Jira card, frame, sticky note or text at the clicked spot, or delete the selection.
- Keyboard shortcuts for tools (V, H, F, N, T, C), copy and paste at the cursor, duplicate and select all; press ? for the full list.
- Add several Jira cards at once: separate keys or links with commas, and they are laid out in a grid. Keys that fail stay in the field with their errors.
- Draw a frame by dragging; a new frame takes in the elements under it.
- Click a card to open a mini-card with assignee, priority, last update and an "Open in Jira" link. Collapse cards to a single line with key and status from the mini-card or, for the whole selection, from the right-click menu; the state is saved with the board.
- Rename or delete the current board from the board menu; deleting asks first.
- Add cards by JQL: type a query such as `project = DEV AND status != Done` into the Jira card input, and up to 50 matching tasks are laid out in a grid. Jira's own error is shown for a broken query.
- JQL suggestions in the Jira card input, from your own Jira: field names (custom fields too), the operators each field allows, values such as statuses and people, then AND, OR or ORDER BY. Tab inserts a suggestion. Before you press Enter, the hint shows how many tasks match or Jira's error.
- Undo and redo on the board: Cmd/Ctrl+Z takes back a move, resize, delete, edit or new element, Cmd/Ctrl+Shift+Z or Ctrl+Y brings it back. A drag is one step; text fields keep their own undo.
- `make backup` saves a timestamped copy of the database to `data/backups/`; `make up` runs it before every rebuild.

### Changed

- Cards are added from the "Jira card" tool in a floating toolbar at the bottom; the card input no longer stays on the canvas.
- Closing a menu or dialog with the mouse no longer leaves a focus ring on the button that opened it.
- The board panel is replaced by a compact top bar: a main menu with Settings and Theme (Light, Dark, System; kept in the browser) and the board name with a menu to switch or create boards. The canvas library label is gone.
- The Jira card input grows with the text and keeps line breaks, so a long or pasted multi-line JQL query stays readable; Shift+Enter starts a new line. Suggestions open above the input, so it no longer jumps while you type.
