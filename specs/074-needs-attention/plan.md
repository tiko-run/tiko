# Plan: Needs attention

## Checked first

- A deletion undone in a browser reaches the server as an `add` of the same id (pycrdt, `UndoManager`), so who set a reminder is written once and kept.
- `PUT /api/boards/{id}` names no person; the web app does not use it. Reminders made that way go to the board's owner.

## Slice 1 `reminders-list`

- **Table** `board_reminders` (migration 020): one row per reminder with `set_by`, its times, note, watch and holder. Primary key board and id; the board's key cascades on delete and on a move to another workspace. A reminder gone from the board keeps its row with `removed_at` for 30 days, so undo finds who set it.
- **Writing**: `_index_reminders` next to `_index_stages`, in the transaction that saves the board. An upsert that never touches `set_by`. `set_by` empty means the board's current owner.
- **Who**: the room watches the nodes map and notes the sender of every `add`; a batch names its own `created` and `by`. The save passes `made: {id: person}`; only a new row takes it.
- **Existing boards**: `reminder_index.index_once`, one time at start like `gantt_split`, trashed boards included.
- **Freshness**: the room saves when an editor leaves, others on the board or not. `left` makes the list wait for that save through `LiveBoards.settle`, in whichever process holds the room.
- **Home**: `home/attention.ts` (pure: what is shown at a moment), `home/Attention.tsx`. Leaving a board through its button reads the list first, at most 300 ms, so Home draws with the answer; any other way in waits up to a second. What is drawn first decides whether there is a block and how many columns.

## Slice 2 `reminders-actions`

- A batch operation of its own: `expect` is compared in the room with nothing awaited before the write. No copy of the board, no limit of waiting reminders. New error codes go to `Workers._ERRORS`.
- Later… is one component for Home and the board (`tmp/design-refresh/snooze-later.patch` is a start).

## Slice 3 `reminders-everywhere`

- One tab holds a Web Lock and polls; the rest hear over a BroadcastChannel. The tab that can play sound claims the chime. Alert keys and notification tags carry the board.
- "Slept" is a gap above the one-minute tick of a background tab.
- The status check runs on the server with the person's access and their back-off.
