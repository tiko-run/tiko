# Feature Specification: Groups of elements

**Feature Branch**: `feat/element-groups`

**Created**: 2026-12-25

**Status**: Approved by the owner at G2 on 2026-12-25.

**Input**: The last of ten points from an early user who ran a retro in tiko: put elements together so they move as one. `Mod+G` groups, `Mod+Shift+G` ungroups.

## Why

- People build small things out of several elements: a heading with notes under it, a picture with its caption, three cards with an arrow. To move one they draw a selection box again each time, and miss a piece.
- A frame does this too, but it takes room, has a border and a title, and catches whatever is dropped on it.
- Which fog does this clear: "what belongs together?"
- In one sentence: things you put together move together.

## Decisions

1. **What can be grouped.** Cards, sticky notes, shapes, texts, code and images: everything that can live in a frame. Not frames and Gantt charts: a frame already holds things together, and neither can go into a frame. Arrows need no group: they follow their ends. With a frame, a Gantt or a reminder in the selection Group is not offered.
2. **One level.** Grouping elements that are already in groups makes one new group of everything selected. There are no groups inside groups.
3. **A click selects the whole group.** So do Shift + click, a right-click and a selection box that touches any of its elements. A drag moves all of them.
4. **A click on an element of a selected group picks it alone.** It can then be moved, styled or deleted by itself and stays in the group. A double-click edits text, as today.
5. **A group is in a frame as a whole or not at all.** After a move the middle of the whole group decides, not the middle of each element. The same holds at the moment of grouping, and when one element of the group was moved alone.
6. **A locked element holds its group in place.** Moving the rest would pull the group apart. Lock on a selected group locks every element in it, Unlock frees them all. While something in it is locked, a group cannot be made or taken apart.
7. **A copy is a group of its own.** This covers Duplicate, paste and `Alt` + drag. A copy of one element out of a group is in no group.
8. **A group of one is not a group.** When the others are deleted, the last element behaves as any other.
9. **Group and Ungroup** are in the **⋯** menu of the bar, in the context menu and on the keys. A selected group shows one thin outline around all of it. At rest nothing marks a group.
10. **Align and distribute take a group as one element** when something else is selected too. With one group selected they arrange the elements inside it. Bring to front and Send to back move the group and keep the order inside.
11. **Votes, stacks and reminders work as before.** Elements in a running vote can be grouped and ungrouped. A stack in a group still gives notes, and a new note is in no group. A reminder goes along with its element.
12. **Each action is one Undo,** and others see it at once. Two people who group the same elements at the same moment get the later group.
13. **API v1 and MCP read and set groups.** A read gives `group`, the same value on every element of a group. Adding and changing elements take `group`, `null` takes an element out. Only the kinds from Decision 1 take it, and a locked element refuses the change with `409 element_locked`. A call moves exactly the elements it names: an agent that moves a group names all of them.

## Data

An optional `group` in the element's `data`: an id of up to 64 letters, digits and dashes. Absent means no group. Older boards read unchanged, with no migration. A `.tiko` export keeps groups.

The server treats `group` as it treats `lock` for elements in a running vote: it may change while their text and look may not.

Rejected: an invisible parent element. An element has one parent, and that is its frame. It would also need a second kind of nesting in the live document, the API and the export.

## Done when

- [x] Domain tests: `group` is accepted on the kinds of Decision 1 only; a locked element keeps it; an element in a vote may change it; an old board reads unchanged.
- [x] Frontend tests: click, second click, Shift, right-click and box; a drop on the edge of a frame takes all or none; a locked element inside; copies; a group left with one element; align with a group in the selection.
- [x] API tests: `group` in reads, set and cleared through API and MCP, refusals.
- [x] By hand in a browser: two windows and a guest; group, move, copy, ungroup and Undo; a group dragged in and out of a frame; a touch screen.
- [x] `make check` and `make smoke` green; guide, API contract, `DESIGN.md` and `CHANGELOG.md` updated.

## Slices

1. `element-groups`: Decisions 1 to 12.
2. `element-groups-api`: Decision 13.

Both go in one PR.

## Out of scope

- Groups inside groups.
- Resizing or turning a group as one.
- A name or a color for a group.
- Frames and Gantt charts in a group.
