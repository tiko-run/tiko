# Feature Specification: Boards for a retro

**Feature Branch**: `feat/board-basics`, on top of `feat/rich-text`

**Created**: 2026-12-24

**Status**: Approved by the owner at G2 on 2026-12-24.

**Input**: An early user ran a retro in tiko and sent ten points. Four are done on this branch (board name in the tab, proportions on Shift, a selection box inside frames, guides for several elements). Groups wait for their own spec. This one covers the other five.

## Why

- A retro is a facilitator leading people from one frame to the next. Today everyone sees everything at once and reads ahead.
- People add notes in bursts. Each one takes a trip to the toolbar.
- Text has three sizes, notes only read from the left, and what lies on top depends on what was added last.
- Which fog does this clear: "what are we looking at now?"

## Decisions

### Text

1. **A font size in numbers,** 8 to 144, for texts, shapes and sticky notes. The size control takes a typed number and keeps Small, Medium and Large as quick picks. Arrow labels keep the three sizes.
2. **In a sticky note the number is the largest size:** a long text still shrinks to fit. Without a number it stays 14, as today.
3. **Text aligns left, center or right** in sticky notes, texts and shapes. What exists keeps its look: notes and texts left, shapes centered. New notes start at the left too.

### Order

4. **Bring to front and Send to back,** in the context menu and on `]` and `[`. The order counts among elements of the same frame, or of the board outside frames. Several selected elements keep their order among themselves.
5. **Frames stay under everything else,** and are ordered among themselves. Locked elements keep their place.

### Hidden frames

6. **Any editor hides what is in a frame and shows it again,** from the bar, the context menu or the button on the hidden frame. It is the same for everyone, the person who hid it included. The frame keeps its place, size and title, and says how many elements it hides.
7. **Hidden elements are out of the way:** no arrows to them, not on the minimap, not selectable, not found by search. A link to a hidden element leads to its frame. They still move with the frame, and reminders on them still go off. Nothing dropped on a hidden frame goes into it. Deleting the frame leaves its elements on the board, visible.
8. **A locked frame can be hidden and shown.** A frame with elements of a running vote cannot be hidden until the vote ends.
9. **Hiding helps people focus and keeps no secrets:** the content still reaches every browser, and the API still returns it. The guide says so.

### Stack of notes

10. **Any sticky note can become a stack,** from the bar or the context menu, and turn back. A stack looks like a pile and keeps its text as a label, for example "Went well".
11. **Dragging a stack that is not selected pulls a new empty note off it,** in the stack's color, text size and alignment, and opens it for typing where it lands. Selected first, the stack itself moves, the same rule as for frames. A locked stack still gives notes. One Undo takes the note back.

## Data

New optional fields in the element's `data`, absent on older boards, no migration:

- `font`: a whole number, 8 to 144, on text, shape and sticky. It wins over `size`; picking Small, Medium or Large writes `size` and removes `font`. On a sticky the quick picks write `font` 12, 14 and 20, as it has no `size`.
- `align`: `left`, `center` or `right`, on text, shape and sticky.
- `hidden`: `true`, on a frame. The preview on Home leaves hidden elements out too.
- `stack`: `true`, on a sticky.

Order uses the stacking order the board already stores.

Rejected: numbers in `size`. An open older tab and API callers expect one of three words there. Rejected: a separate element type for the stack. It would need its own color, resize, rotate and lock.

## API v1 and MCP

12. Reads and writes gain `font_size`, `align`, `hidden` and `stack` on the kinds above. `size` stays as it is. An addition: callers of today see no change. Order is not in the API.

## Done when

- [x] Domain tests: the new fields and their limits; a locked frame can be hidden, its look cannot change; an old board reads unchanged.
- [x] Frontend tests: number and quick picks, shrinking from a larger size, alignment, order among siblings with frames below, hidden elements in search and Select all, a drop on a hidden frame, pulling a note off a stack.
- [x] Two windows and a guest: hide, show, order and a pulled note arrive at once.
- [x] A pulled note, a hidden frame and a new order each take one Undo.
- [x] `make check` and `make smoke` green; guide, API contract, `DESIGN.md` and `CHANGELOG.md` updated.

## Slices

1. `text-size-align`: Decisions 1 to 3.
2. `order`: Decisions 4 and 5.
3. `hide-frame`: Decisions 6 to 9.
4. `note-stack`: Decisions 10 and 11.

Each slice brings its part of Decision 12. All go in one PR.

## Out of scope

- Groups of elements.
- Hiding from some people only, or by the board owner alone.
- One step forward or back in the order.
- Sizes and alignment inside a part of a text; vertical alignment.
