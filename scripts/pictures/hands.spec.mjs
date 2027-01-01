// What a picture must not lose of a live element, and the way back to HTML.
import { card, note, shape, text } from "./boards.mjs";
import { compare, linesOf } from "./compare.mjs";
import { expect, shot, still, test } from "./board.mjs";

const box = (page, id) =>
  page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox();
const arrows = (page) => page.locator(".react-flow__edge");

/** Draws an arrow from the right dot of `from` to a point of the page. */
async function draw(page, from, to) {
  const start = await box(page, from);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  const dot = page.locator(`[data-id="${from}"] .react-flow__handle-right`);
  await expect(dot).toBeAttached();
  const { x, y } = await dot.boundingBox();
  await page.mouse.move(x + 3, y + 3);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up();
}

const lose = (page) =>
  page.evaluate(() => {
    const canvas = document.querySelector("canvas.board-paint");
    // PixiJS takes WebGL 1 where 2 cannot be made.
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    window.lost = gl.getExtension("WEBGL_lose_context");
    window.lost.loseContext();
  });

for (const target of [
  text("t", 600, 100),
  note("t", 600, 30),
  shape("t", 600, 30, { shape: "ellipse" }),
  card("t", 600, 30, "DEMO-1"),
])
  test(`an arrow let go near a ${target.type} holds to it`, async ({
    board,
    open,
  }) => {
    const page = await open(
      await board([note("a", 100, 30), target]),
      "canvas",
    );
    const end = await box(page, "t");
    await draw(page, "a", { x: end.x - 12, y: end.y + end.height / 2 });
    await expect(arrows(page)).toHaveCount(1);
    // A free end would be an element of its own.
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
  });

test("an arrow made by another person is there", async ({ board, open }) => {
  const id = await board([note("a", 100, 30), text("t", 600, 100)]);
  const seen = await open(id, "canvas");
  const other = await open(id, "html");
  const end = await box(other, "t");
  await draw(other, "a", { x: end.x, y: end.y + end.height / 2 });
  await expect(arrows(other)).toHaveCount(1);
  await expect
    .poll(() => seen.evaluate(() => window.tikoStage.stats().drawnArrows))
    .toBe(1);
});

test("arrows hold to texts of any size", async ({ board, open }) => {
  const nodes = Array.from({ length: 24 }, (_, i) =>
    text(
      `t${i}`,
      (i % 6) * 220,
      Math.floor(i / 6) * 220,
      { font: 9 + i },
      { width: 120 + i * 3.3 },
    ),
  );
  const edges = nodes
    .slice(1)
    .map(({ id }, i) => ({ id: `e${i}`, source: `t${i}`, target: id }));
  const id = await board(nodes, edges);
  const page = await open(id, "canvas");
  await expect(arrows(page)).toHaveCount(edges.length);
  // Each ends where it does in HTML.
  const html = await shot(await open(id, "html"));
  const { squares, moved, missing } = await compare(
    page,
    html,
    await shot(page),
    await linesOf(page),
  );
  expect([squares, moved, missing]).toEqual([[], [], []]);
});

test("a screen reader hears the type and the text", async ({ board, open }) => {
  const page = await open(
    await board(async (_, request) => {
      const { me } = await (await request.get("/api/auth/status")).json();
      const liked = { [`reaction:${me.id}`]: ["like"] };
      return {
        nodes: [
          note("a", 100, 30, { text: "Ship it", ...liked }),
          shape("b", 400, 30, { text: "" }),
        ],
        edges: [],
      };
    }),
    "canvas",
  );
  await expect(page.locator('[data-id="a"]')).toHaveAttribute(
    "aria-label",
    /^Sticky note: Ship it/,
  );
  await expect(page.locator('[data-id="b"]')).toHaveAttribute(
    "aria-label",
    "Shape",
  );
  // In hand it is HTML, and its text speaks for itself: it may change.
  await page.locator('[data-id="a"]').click();
  await expect(page.locator('[data-id="a"]')).not.toHaveAttribute("aria-label");
  await page.mouse.click(700, 700);
  await expect(page.locator('[data-id="a"]')).toHaveAttribute(
    "aria-label",
    /^Sticky note: Ship it/,
  );
});

test("a lost graphics context comes back, and the second loss leads to HTML", async ({
  board,
  open,
}) => {
  const page = await open(
    await board([note("a", 100, 30), note("b", 500, 30)]),
    "canvas",
  );
  const before = await shot(page);
  await lose(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.lost.restoreContext());
  await still(page, true);
  const { squares } = await compare(page, before, await shot(page), []);
  expect(squares, "drawn as before").toEqual([]);
  await lose(page);
  await expect(page.locator("canvas.board-paint")).toHaveCount(0);
  await expect(page.locator('[data-id="a"]')).toContainText("Note a");
  // The canvas is gone: nothing may follow the size of the board for it.
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.waitForTimeout(500);
});

test("a context lost in the middle of a drag leaves the arrow on the note", async ({
  board,
  open,
}) => {
  const id = await board(
    [note("a", 100, 30), note("b", 600, 30)],
    [
      {
        id: "e",
        source: "a",
        target: "b",
        sourceHandle: "r",
        targetHandle: "l",
      },
    ],
  );
  const page = await open(id, "canvas");
  const { x, y } = await box(page, "a");
  await page.mouse.move(x + 100, y + 100);
  await page.mouse.down();
  await page.mouse.move(x + 100, y + 200, { steps: 8 });
  await lose(page);
  await expect(page.locator("canvas.board-paint")).toHaveCount(0, {
    timeout: 5000,
  });
  await page.mouse.move(x + 100, y + 260, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const line = (p) => p.locator(".react-flow__edge-path").getAttribute("d");
  const moved = await box(page, "a");
  expect(moved.y).toBeGreaterThan(y + 100);
  expect(await line(page)).toBe(await line(await open(id, "html")));
});

test("a browser where WebGL does not start shows HTML", async ({
  board,
  context,
  open,
}) => {
  await context.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return kind.startsWith("webgl")
        ? null
        : getContext.call(this, kind, ...rest);
    };
  });
  // Not waited for as a canvas: there must be none.
  const page = await open(await board([note("a", 100, 30)]), "canvas", {
    painted: false,
  });
  await expect
    .poll(() => page.evaluate(() => window.tikoStage?.failed()))
    .toBe(true);
  await expect(page.locator("canvas.board-paint")).toHaveCount(0);
  await expect(page.locator('[data-id="a"]')).toContainText("Note a");
});
