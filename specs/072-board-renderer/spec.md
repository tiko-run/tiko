# Feature Specification: The board drawn by the GPU

**Feature Branch**: `feat/board-renderer`

**Created**: 2026-12-29

**Status**: G2 passed 2026-12-29; architecture and EGM reviews applied. Slices 1 to 3 are built, and slice 4 but its picture tests in CI. Off by default.

**Input**: Early users with big boards find a swipe and a zoom uneven, and lose the words on the way. Other whiteboards move evenly with every word readable. A prototype with 2000 elements, plans in HTML and real overlaps did the same.

## Why

- Which fog does this clear: "where was that?" People find things on a board by flying over it, and that works only if they can read on the way.
- Today every element is a tree of live HTML that the browser walks on each step. An element nobody touches costs as much as the one being edited.
- In one sentence: the board is a picture while you look at it, and live where you touch it.

## What the prototype showed

- Drawn by PixiJS on WebGL2, a step of a swipe or a zoom over 2000 elements took less than half of today's main-thread time, and none was dropped while 200 elements were dragged and 100 more moved by themselves.
- Bare HTML with nothing interactive came close in numbers and was visibly less even on a 120 Hz screen.
- A plan left in HTML stayed with the canvas to the pixel on every captured frame.
- PixiJS's fast text cannot draw emoji or joined scripts. Text laid out by the browser and painted into a picture can, and looked the same as HTML in Chrome and WebKit.
- 2000 empty boxes over the canvas, as React Flow leaves them, cost nothing when they stay put during a swipe and a noticeable part of the step when they move.

Then the proof, inside the app and with React Flow: a step of a swipe on 2000 elements takes about a third of the time it did, a step of a zoom less than a fifth, and a painted board looks the same as an HTML one. Selecting, dragging, editing and undo work.

## Decisions

### What draws what

1. **The GPU draws elements at rest:** cards, sticky notes, shapes, texts, code, frames, still pictures, and arrows with their labels. PixiJS with WebGL2.
2. **HTML stays for what is an interface:** Gantt, Calendar and any later module, reminders, moving pictures, a pile of notes, what is being voted on, a picture with something to say of its upload, an element too large for the GPU at this zoom, and the element being edited.
3. **Grips, arrow dots and the button to add a reaction exist only on the element under the pointer or selected alone.** Several selected elements stay pictures with an outline and have no grips: they are moved, styled or removed together, and one is resized after it is selected alone. They are HTML over the canvas. While an arrow is drawn, the elements near its end have their dots too. Where an arrow meets an element is computed from its size and turn.
4. **The picture is taken of the element's own HTML.** An element is laid out once as HTML; its boxes, icons and lines of text are read from the browser and painted, and then the HTML goes. So there is one look to keep, not two, and one fallback: HTML, with the grey blocks it has today, for a browser without WebGL2.

### React Flow stays

5. **React Flow remains the engine of state and gestures.** Every element keeps its wrapper there as an empty box of its size; only what is inside moves to the canvas. So selection, drag, boxes, touch, focus and everything that reads nodes work on as they are. The canvas takes the same nodes and arrows React Flow is given, with hidden frames, stand-ins, tried styles and other people's moves already in them.
6. **In motion the browser skips the HTML layer** when nothing in it is in view, and catches up when the board stops or before a press. With a module or an element selected alone in view the layer moves along, in the same frame as the canvas.
7. **A zoom, like a swipe (`live-view.ts`), tells React Flow where the board is once it ends.** What has to follow on the way (grips, the selection bar, the minimap, the percent) reads the live position.

### Stacking

8. **The order on screen is today's order:** React Flow's level, then the order of the list. Elements in a frame are above those outside, an arrow is at the level it has today, an arrow with a free end and labels are above elements.
9. **What lies on an HTML element is shown in HTML too,** between it and the rest, and so is what lies on that, arrows and labels included. Moved away, it returns to the canvas. The picture stays until the HTML is there, and many at once are made in batches.

### Text and sizes

10. **The browser lays text out once; the canvas only paints it.** Line breaks, lists, the size a sticky note picks, emoji and every script come from the same HTML and CSS as the editor, so opening an editor does not move a word.
11. **The same pass measures.** Cards, code and texts have no stored size; the pass gives it to React Flow, so arrows, frames and guides find what they read today. What is in view goes first, the rest while the board stands still. It runs again when the element's data or width, its task, or the fonts change.
12. **Text is painted at the size it has on screen.** During a zoom the picture is scaled; when the zoom stops, what is in view is painted again, sharp. Elements just off screen are painted ahead of a swipe.
13. **No grey bars at any speed or zoom.** Every element keeps a small picture that is never dropped; sharp ones are dropped first. Until an element has its first picture it is HTML. Below 20% the small picture is what is shown.
14. **Links work as links.** When the pointer comes over a link, a real one is placed there, so a click, a middle click and the browser's own menu behave as today.

### People

15. **Nothing a person can do today is lost or moved,** except Decision 17. This includes what lives on an element's box now and has to be drawn anew: search highlight and dimming, the flash of a found element, vote marks, the lift of a drag and its ghost, the lock badge, other people's selection, reactions, opacity, rotation, hidden frames, the double-click that zooms in from far out.
16. **Keyboard and screen readers.** The boxes keep the focus and today's order. Each gets a name, its type and first line: today a screen reader hears the text inside, and the box would be silent. Arrows stay focusable.
17. **The browser's find in page no longer sees text on the canvas.** Search (`Mod+K`) covers the board. Named in the release notes.

### How it lands

18. **No change in data, API, MCP or the live protocol.** This is drawing only: agents have nothing new to do, and boards need no migration.
19. **Behind a switch in Settings → Appearance, kept in this browser, off at first.** Shared boards for guests follow the default. When every line of Done when holds, the default turns around; a release later the switch goes. It is a setting like any other: no flag service, a self-hosted tiko must not ask anyone what to draw. The grey blocks and the rings stay for browsers without WebGL2.
20. **A lost graphics context comes back by itself.** If it is not back in two seconds, or is lost twice, the board goes on in HTML.
21. **`pixi.js` (MIT, about 150 KB compressed) is loaded with a board only,** not on Home or sign-in.

## Done when

- [ ] `scripts/load/zoom` on 500 and 1990 elements, both drawings, Apple M3 Max: swipe and zoom at most 4 ms of main thread a step at the median and no piece over 16 ms; with the CPU slowed four times no frame over 33 ms.
- [ ] Dragging 200 elements: no frame over 20 ms.
- [ ] No grey bars in frames captured during the fastest swipe of the bench.
- [ ] A board opens no later than with the old drawing: the time to the first painted text, median of five.
- [ ] Graphics memory on the board of 1990 stays under 300 MB at 50%, 100% and 200%.
- [ ] Picture tests of every element type, light and dark, canvas against HTML: no differing area of 5 by 5 pixels, no line of text moved by a pixel or missing, at 25%, 50%, 100% and 200%, in Chromium, Firefox and WebKit. A new CI job, run when the canvas code changes.
- [ ] Frames as shown on a 120 Hz screen: 95 of 100 within 9 ms, none over 17 ms.
- [ ] The same test on a pile of overlaps with modules, a frame with children, an arrow with a free end and a label over a module.
- [ ] By hand: two people and a guest; mouse, trackpad and touch; keyboard only; VoiceOver; Safari on a Mac and a phone.
- [ ] `make check` and `make smoke` green; guide, `DESIGN.md`, `THIRD_PARTY.md` and `CHANGELOG.md` updated.

## Slices

1. `renderer-proof` (done): cards, notes, shapes, texts and arrows as pictures inside the real board, behind `?renderer=canvas`. **Gate:** the numbers of Done when for swipe and zoom, and a try by hand on a 120 Hz screen. If it fails, stop.
2. `renderer-stacking` (done but the bench): Decisions 8 and 9, frames, labels and free ends, a click on an arrow; the bench gets a board of overlaps and a drag of 200.
3. `renderer-elements` (done but the picture tests): code, pictures, turned elements, reactions, votes, search, other people's selection; picture tests in Chromium.
4. `renderer-access` (done but the picture tests): names, keyboard, links, touch, a lost context, memory; picture tests in Firefox and WebKit; the switch in Settings.
5. `renderer-default`: on by default.
6. `renderer-cleanup`, a release later: the switch goes.

## Risks

- **A look the painter cannot read,** such as a new shadow or a gradient. The picture tests catch it; the element can stay HTML until then.
- **A pile under a module.** Much of it becomes HTML at once.
- **React Flow asks every element about each step of a drag.** Slice 1 measures it; the prototype did not have it.
- **Safari is slower at handing pictures to the GPU,** up to 1 ms each against 0.2 ms in Chrome, so they go a few per frame.

## Out of scope

- Gantt and Calendar on the canvas.
- Replacing React Flow.
- More than 2000 elements on a board.
- A new look for any element.
