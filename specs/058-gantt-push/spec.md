# Feature Specification: Waiting rows make way

**Status**: Approved on 2026-11-28.

**Input**: Early users plan a quarter in a Gantt with dependency lines. When a task slips, the tasks that wait for it stay where they are, and the plan quietly turns into amber lines that someone fixes by hand, one bar at a time.

## Why

- Which fog does this clear: "if this slips, what else moves?" The plan answers by moving it.
- What this spec does not give: pulling rows earlier, lags between tasks, start-to-start links, a critical path, moving rows when the tracker's dates change.

| Principle | How the feature passes it |
|---|---|
| Truth | A row never starts before the one it waits for ends, unless a person put it there. |
| Clarity | "Push a task, the ones waiting for it make way." |
| Calm | Nothing moves while the slack lasts; moving earlier changes nothing else. |
| Trust | The tracker's dates are never moved by the plan; a toast and the API answer say what moved. |

## Decisions

1. **Push only.** When a change moves a row's bar end past the start of a row waiting for it (a link `from` → `to`), the waiting row moves to start the day after, with its branch and stages. Slack absorbs a move first. A row moved earlier pulls nothing. A row waiting for several starts after the latest. A pushed row pushes the rows waiting for it in turn.
2. **Always on**, no setting. Only a change of the moved row's end pushes: drawing a link, or a conflict a person made by moving the waiting row, stays amber.
3. **The same in the API and MCP**, after every step of `change_gantt`; the answer lists the pushed rows in `pushed` (they are in `rows` too). An addition to the v1 contract.
4. **What stays:** a branch the change itself set (the person's own dates win); a branch with a row that follows its tracker (the tracker's dates are the truth, and the web app and the API would otherwise treat it differently); a link between a row and its own ancestor; a line that was amber already, since people left that overlap on purpose, so a slip of one day never throws a branch weeks ahead. A circle of links always holds such a line and stops there; a change that still never settles pushes nothing.
5. **Calendar days.** The day after counts weekends; with weekends hidden, a bar that starts on Saturday shows from Monday.
6. **A drag pushes as it goes and takes it back.** Bars move live while a bar is dragged, measured from where the drag began: dragging back within the same drag returns the pushed rows. One Undo takes the drag and its pushes back.
7. **One engine, two languages.** `frontend/src/modules/gantt/push.ts` and `_Plan.push` in `backend/app/domain/gantt_steps.py` share `push.fixtures.json`.

## Requirements

- **FR-001**: Every change in the web app and every API step MUST push waiting rows as Decision 1 says, within the limits of Decision 4.
- **FR-002**: The web app MUST say how many bars moved; the API answer MUST list them.

## Testing

- Web app: dragging back within one drag returns the pushed rows.
- Shared fixtures: slack, moving left, a chain, two waits, a parent with stages, a child stretching its parent, a following row and branch, a row the change set, an amber line, a circle, a link inside one branch.
- API: a shift answers `pushed` and the plan reads the new dates.
- By hand: drag a bar past the start of one that waits for it.

## Slices

1. `gantt-dependents-follow`: all of it.
