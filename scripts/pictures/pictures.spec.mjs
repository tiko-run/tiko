// The board drawn by PixiJS looks as the one in HTML: no differing square of 5 by 5 pixels and no
// line of text moved by a pixel (specs/072-board-renderer, Done when).
import { writeFile } from "node:fs/promises";
import * as boards from "./boards.mjs";
import { expect, shot, test } from "./board.mjs";
import { compare, linesOf } from "./compare.mjs";

const VIEWS = {
  "at 25%": { zoom: 0.25 },
  "at 50%": { zoom: 0.5 },
  "at 100%": { zoom: 1 },
  "at 100%, dark": { zoom: 1, theme: "dark" },
  "at 200%, left": { zoom: 2 },
  "at 200%, middle": { zoom: 2, x: -1200, y: -400 },
  "at 200%, right": { zoom: 2, x: -1300, y: 80 },
  "at 200%, bottom": { zoom: 2, x: 60, y: -800 },
};
// Bars and buttons lie over the board and are the same HTML in both.
const BARE =
  ".react-flow__panel, .surface-chrome, button:not(.react-flow__node *) { visibility: hidden !important } * { transition: none !important }";

for (const name of ["elements", "pile"])
  for (const [where, view] of Object.entries(VIEWS))
    test(`${name} ${where}`, async ({ board, open }, info) => {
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
      const { squares, moved, picture } = await compare(
        page,
        shots.html,
        shots.canvas,
        lines,
      );
      if (squares.length || moved.length) {
        const path = info.outputPath("html-and-canvas.png");
        await writeFile(path, Buffer.from(picture, "base64"));
        await info.attach("html-and-canvas", { path });
      }
      expect.soft(moved, "lines of text that moved").toEqual([]);
      expect(
        squares.map((s) => s.map((n) => n / 2)).slice(0, 10),
        "squares that differ",
      ).toEqual([]);
    });
