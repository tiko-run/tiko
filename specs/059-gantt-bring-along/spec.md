# Feature Specification: Bring a task's children and links into a Gantt

**Status**: Draft for G1 and G2; architecture review applied.

**Input**: Early users plan a quarter as hypothesis → epics → tasks. Adding a hypothesis to a Gantt today adds one row; its epics and their tasks are typed in one by one, and linked work (what implements it, what blocks it) is found in the tracker by hand. A prototype of three ways to ask (after adding, a tree, a rule per type) settled on two together: ask after adding, and remember the answer as a rule of the plan.

## Why

- Which fog does this clear: "what is this goal made of, and what does it wait for?" The plan shows the goal with its parts and its blockers in one step, the same way for every goal.
- What this spec does not give: writing relations back to the tracker, keeping the plan's tree equal to the tracker's (the tree is the plan's own), tasks appearing on the plan by themselves.

| Principle | How the feature passes it |
|---|---|
| Truth | Groups and counts are what the tracker returns for this person's token, named in the tracker's words. |
| Clarity | "Add a hypothesis, tick what comes with it." One window, numbers next to every choice. |
| Room to arrange | Brought rows land in the plan's tree and can be moved, removed and nested like any row. |
| Calm | Nothing is added without a click or a rule someone set; new tasks in the tracker never become rows by themselves. |
| Trust | The toast's Undo takes the brought rows back; a rule is visible and editable in the plan. |

## Decisions

### Groups

1. **A tracker returns related tasks, tiko makes the groups.** A tracker that knows relations answers, for many keys in one call, the tasks one level away and how each relates: `under` (a child or a sub-task) or `link` (a link type and its direction). tiko groups them, counts them and caps them; it knows nothing else about a tracker's hierarchy. Counts are what the tracker returned, never a count the tracker estimates. A tracker without relations (CalDAV) answers nothing, and nothing is asked.
2. **Group ids survive renames and languages.** `children` (one level down, not a sub-task: stories in an epic, epics under an initiative or a hypothesis; Linear and GitHub sub-issues), `subtasks` (Jira only), and for links the tracker's own link type id with a direction: `link:<type id>:out` or `:in` in Jira, `link:blocks` / `link:blocked_by` in GitHub, `link:blocks:out|in` and `link:related` in Linear. The label is the tracker's wording, kept for display only. In Jira an epic's stories are its `children` however the site stores them (Epic Link, parent, Parent Link); the adapter finds those fields by their type, not their name, so a translated site works.
3. **Dependency or not is a tick, not a guess.** Each link group has "draw as dependency lines"; it starts ticked when the tracker marks the link as blocking (GitHub and Linear do; in Jira the link type named Blocks on an English site), and the person can tick any other group. The tick is saved with a rule.
4. **One level per call, with caps.** The window asks for one level. "And what is under them too" asks for the next level only when its box is ticked, then shows its count. A call returns at most 500 tasks; a group shows at most 100 and says "100+" when it has more.
5. **Trackers.** First slice Jira Data Center, Jira Cloud, Linear sub-issues and the demo tracker (made-up groups, so the stand and the tests work without keys); Linear links and GitHub later. The calls per tracker are in plan.md.

### Asking (prototype variant A)

6. **After adding.** Tasks added through the Gantt's Add (keys, links, a query) or dropped on it land at once, as today. When some of them have groups, a window opens under Add: one block per tracker and task type among them ("3 Hypotheses"), each group with its total count. `children` starts ticked, everything else not; a task with no children starts with its sub-tasks ticked. **Add N** brings the ticked groups; **Just the tasks** or Esc closes it. N comes from the same landing function run without writing, so it matches what lands.
7. **Where brought tasks land.** `under` groups nest under their task, in the tracker's order. `link` groups land right after their task, at its level: next to it, not part of it. "What is under them too" brings one more level under each brought task. A task in two groups or under two roots lands once: `under` before `link`, the earlier root first. A level that would pass the plan's five is skipped and counted in the window.
8. **Tasks already in the plan.** A row added by the same Add, still at the top level and without children, moves under its parent: a query that found hypotheses and their epics together ends up nested. Any other planned task stays where it is, and the window says "N already in the plan".
9. **Dependency lines.** Groups ticked as dependencies become Gantt dependency lines in the right direction, also to a task already in the plan. A line is skipped when the pair already has one, when it would connect a row to its own ancestor, or past the plan's 400 lines; links among brought tasks themselves are not drawn. Brought rows follow their tracker's dates, so a line shows the wait and turns amber on a conflict; Waiting rows make way (spec 058) moves only rows that keep their own dates. Nesting children under a row can stretch its bar, and then rows waiting for it make way as usual, with that toast.
10. **Limits.** When the ticked groups would pass 200 rows, the button says how many fit and nothing is added in part. A row with stages that gets children has its stages hidden, as for any parent.
11. **Undo.** The add and the bring are two changes with a tracker call between. The toast after a bring has **Undo**, which removes the brought rows and their lines; the tasks added first stay. The board's Undo takes back the last change as usual. Landing uses the plan as it is when the person clicks, not when the window opened.
12. **A row brings along later.** A row's menu gets **Bring along…**: the same window for that one task, with "N not in the plan yet" per group. This is how a goal that grew is brought up to date, on demand.

### Remembering (prototype variant C)

13. **"Do the same for every Hypothesis in this plan"** saves the choice as a rule of this Gantt. The next task of that type is added with its groups without the window, and a toast says "Added KN-102 with 6 more · Change · Undo". **Change** removes the brought rows and opens the window with the rule's choice. When a rule's bring would pass 200 rows or five levels, nothing is brought and the window opens.
14. **Rules live in the Gantt**, for everyone on the board, keyed by tracker and type name (`jira:hypothesis`): the group ids with their labels, the dependency ticks, and "what is under them too". At most 20 rules of 10 groups each. A copied or exported Gantt takes them along. A renamed or translated type no longer matches: its tasks get the window, never a wrong bring, and the old rule stays listed until removed. The Gantt menu gets **Bring along** with the plan's rules, to change or remove.

### Who and where

15. **The person's own token.** Groups and counts come from the tracker with the token of the person adding, so they see only what they may see. Brought tasks join the board's task snapshots, so they refresh like any card. A guest of a public link adds nothing.
16. **API and MCP.** `read_relations(tasks)` answers the groups. `add_row` in `change_gantt` takes `bring` (group ids) and `deeper`; the route asks the tracker once for all steps, within the search budget, and the answer lists what each step brought. Rules show in `read_gantt`; agents pass group ids, rules are not applied or changed through the API. Brought tasks do not count toward the 50 steps that name a task.

## Requirements

- **FR-001**: A tracker that knows relations MUST return related tasks one level away for many keys in one call, with the person's token; tiko MUST group, count and cap them as Decisions 1–4 say.
- **FR-002**: Adding tasks with groups MUST offer the window of Decision 6, unless a rule of the plan covers their type and fits the plan.
- **FR-003**: Brought tasks MUST land as Decisions 7–10 say, undoable from the toast.
- **FR-004**: Rules MUST be stored in the Gantt, validated on both sides, and editable from its menu.
- **FR-005**: API and MCP MUST offer Decision 16.
- **FR-006**: No new dependency, no new ENV variable.

## Testing

- **Adapter tests** against fake trackers: an epic, an initiative above it, a story with sub-tasks, links both ways; Data Center with Epic Link and Parent Link found by field type on a site in another language; Cloud `parent` paging; 30 keys in one call; the 500 and 100 caps; a task the token cannot see; wrappers (personal GitHub, the tokenless reader, not connected).
- **Probe on real Data Center 9.x and 10.x** before slice 1 merges: `cf[id] in (…)` for Epic Link and Parent Link, what Parent Link returns.
- **Landing cases**, shared JSON for Vitest and pytest: nesting, links as siblings, one more level, a task in two groups, re-nesting a row from the same Add, duplicates, depth five, 200 rows, lines both ways and the skipped ones, a stretched parent pushing a waiting row. Input is the plan, the related tasks as the API context holds them, the options, given ids and today.
- **Web app**: the window per tracker and type, counts, ticks, the deeper count on demand, Esc, Undo, the row's Bring along…, a rule skipping the window, Change, a rule that does not fit.
- **API and MCP**: `read_relations`, `add_row` with `bring` and `deeper`, dry run, the search budget.
- **By hand**: on a Jira test site and on the demo stand, a hypothesis with three epics, one blocked.

## Slices

1. `bring-under`: the port, demo, Jira Cloud and Data Center `children` and `subtasks`, Linear sub-issues, the window, nesting, "what is under them too", re-nesting, Undo (Decisions 1, 2, 4–8, 10, 11, 15).
2. `bring-links`: link groups, siblings, dependency lines, the row's Bring along… (3, 9, 12).
3. `bring-rules` (13, 14).
4. `bring-api` (16).
5. `bring-more-trackers`: Linear links, GitHub.

## Out of scope

- A badge for tasks that appeared in the tracker later: it would ask the tracker for every open plan on a timer, and a row removed on purpose would show up again. The row's Bring along… shows what is not in the plan yet, on demand.
- A rule for the whole workspace or unit (a plan's rules travel by copying the Gantt).
- Keeping the plan's tree in step with the tracker, removing rows whose task left the group.
- Relations between tasks on the board outside a Gantt.
