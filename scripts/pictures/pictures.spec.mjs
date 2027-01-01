// The board drawn by PixiJS looks as the one in HTML: no differing square of 5 by 5 pixels, no
// line of text moved by a pixel or missing (specs/072-board-renderer, Done when).
import { writeFile } from "node:fs/promises";
import * as boards from "./boards.mjs";
import { expect, shot, test } from "./board.mjs";
import { compare, linesOf } from "./compare.mjs";

const VIEWS = {
  "at 25%": { zoom: 0.25 },
  "at 50%": { zoom: 0.5 },
  "at 100%": { zoom: 1 },
  "at 200%, left": { zoom: 2 },
  "at 200%, middle": { zoom: 2, x: -1200, y: -400 },
  "at 200%, right": { zoom: 2, x: -1300, y: 80 },
  "at 200%, bottom": { zoom: 2, x: 60, y: -800 },
};
// Bars and buttons lie over the board and are the same HTML in both.
const BARE =
  ".react-flow__panel, .surface-chrome, button:not(.react-flow__node *) { visibility: hidden !important } * { transition: none !important }";

for (const name of ["elements", "pile"])
  for (const [where, at] of Object.entries(VIEWS))
    for (const theme of ["light", "dark"])
      test(`${name} ${where}, ${theme}`, async ({ board, open }, info) => {
        const view = { ...at, theme };
        const id = await board(boards[name]);
        const shots = {};
        let lines = [];
        for (const renderer of ["html", "canvas"]) {
          const page = await open(id, renderer, view);
          await page.addStyleTag({ content: BARE });
          shots[renderer] = await shot(page);
          if (renderer === "html") lines = await linesOf(page);
          await page.close();
        }
        const page = await open(id, "html");
        const { squares, moved, missing, picture } = await compare(
          page,
          shots.html,
          shots.canvas,
          lines,
        );
        if (squares.length || moved.length || missing.length) {
          const path = info.outputPath("html-and-canvas.png");
          await writeFile(path, Buffer.from(picture, "base64"));
          await info.attach("html-and-canvas", { path });
        }
        expect.soft(moved, "lines of text that moved").toEqual([]);
        expect.soft(missing, "lines of text that are not there").toEqual([]);
        expect(
          squares.map((s) => s.map((n) => n / 2)).slice(0, 10),
          "squares that differ",
        ).toEqual([]);
      });

// The comparison itself: what it must not let through.
for (const zoom of [0.25, 0.5, 1])
  test(`a missing line and a small mark are noticed at ${zoom * 100}%`, async ({
    board,
    open,
  }) => {
    const page = await open(await board(boards.elements), "html", { zoom });
    await page.addStyleTag({ content: BARE });
    const before = await shot(page);
    const lines = await linesOf(page);
    const same = await compare(page, before, before, lines);
    expect([same.squares, same.moved, same.missing]).toEqual([[], [], []]);
    // Between the squares of a grid of five.
    await page.addStyleTag({
      content:
        "body::after { content: ''; position: fixed; z-index: 9999; left: 691px; top: 991px; width: 3px; height: 3px; background: #f0f } .react-flow__node-sticky * { color: transparent !important }",
    });
    const { squares, missing } = await compare(
      page,
      before,
      await shot(page),
      lines,
    );
    expect(squares).toContainEqual([1382, 1982]);
    expect(missing.length).toBeGreaterThan(0);
  });
