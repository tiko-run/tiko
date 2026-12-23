# Feature Specification: Lock an element in place

**Feature Branch**: `feat/element-lock`

**Created**: 2026-12-23

**Status**: Approved by the owner at G2 on 2026-12-23.

**Input**: Request: pin elements so they cannot be moved by accident. Anyone who can edit the board may unlock.

## Why

- Boards have parts that should stay put: a frame that marks a team's area, a heading, a background picture. Today a drag that starts in the wrong spot moves them, for everyone.
- Which fog does this clear: "was this always here?" What the team placed on purpose stays where they remember it.
- It is called Lock, not Pin.

## Decisions

1. **What can be locked.** Cards, frames, stickies, shapes, texts, code, images and modules. Not arrows, their free ends or reminders. An image that is still uploading cannot be locked yet.
2. **Any owner or editor locks and unlocks**, whoever set the lock. Viewers and guests cannot. The lock prevents accidents and is not a permission.
   - Rejected: only the person who locked it and the board owner. When that person is away, everyone else has to ask the owner to move a sticky.
3. **A locked element cannot be moved, resized, turned, put into or out of a frame, or deleted.** Its text, title and look cannot change either.
4. **Live content keeps working.** A card still gets its status from the tracker, a module is still used as usual (Gantt rows, for example, and the block still grows taller for them), reactions and votes still work, and arrows and reminders can be added to a locked element.
5. **A locked frame holds only itself.** Elements inside it move freely, in and out. A locked element inside an unlocked frame travels with the frame, as every element in a frame does today, and stays where it is on the board when the frame is resized. A frame that holds a locked element cannot be deleted.
6. **Selecting.** A click selects a locked element. The selection rectangle and Select all skip it. A drag that starts on it does what the same drag does on empty canvas.
   - Under the pointer a small lock shows on its corner, so a drag that does not move it explains itself. At rest nothing marks it.
7. **Lock and Unlock** are in the selection bar, the context menu and on `Mod+Shift+L`. For a locked element the bar shows a lock icon, "Locked by" with the name, and Unlock; the editing controls are hidden. Duplicate, reminders, reactions and a module's own controls stay. A mixed selection made with Shift offers Lock; moving or deleting it leaves the locked elements alone, and a toast says so on delete.
8. **The lock is a board edit.** Others see it at once, and one Undo takes it back. Undoing an older move does not shift an element locked since. Someone typing in an element when it is locked leaves the editor, and can copy what they typed. A copy starts unlocked.
9. **The server holds the lock.** An update that changes a locked element and keeps its lock is put back, as it is for elements in a running vote. An update that removes the lock is accepted. Restoring a saved copy of the board puts locked elements back too.
10. **API v1 and MCP read, set and respect the lock.** A read gives `locked`. `PATCH /elements` and MCP `update_elements` take `locked` on any element Decision 1 allows, whoever added it; the lock carries the name of the key's person. A batch that would change a locked element in a way Decision 3 forbids is refused whole with `409 element_locked`, naming the element; `arrange` too, also when it would resize a locked frame. To change a locked element, the caller unlocks it first or sends `locked: false` in the same change; a change that sends `locked: true` with other fields applies them and then locks. Removing one takes a separate unlock call, because a batch removes before it changes.

## Data

An optional `lock` in the element's `data` holds the id of the person who locked it. Absent means unlocked. Older boards read unchanged, with no migration. A `.tiko` export leaves `lock` out, since the id means nothing on another server.

## Done when

- [x] Domain tests: a move, resize, turn, text change and delete of a locked element are put back; unlocking passes; reactions and module content pass; a frame with a locked child survives a delete; an old board reads unchanged.
- [x] Frontend tests: drag, rectangle, Select all, delete, copy, Undo, and the bar for locked and mixed selections.
- [x] API tests: `locked` in reads, `409 element_locked` for change, remove and `arrange`, nothing written after a refusal; lock and unlock through both API and MCP, an unlock with a move in one change, a lock on an arrow refused.
- [x] Two windows: one person locks, the other sees it, cannot drag the element, unlocks it and drags it.
- [x] `make check` and `make smoke` green; guide, API contract and `CHANGELOG.md` updated.

## Slices

1. `element-lock`: Decisions 1 to 9.
2. `element-lock-api`: Decision 10.

Both go in one PR.

## Out of scope

- A lock that only the board owner can remove.
- Locking a whole board, or a frame together with everything in it.
