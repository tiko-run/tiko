import { test as base, expect } from "@playwright/test";

export { expect };

const doc = (nodes, edges = []) => ({ version: 1, doc: { nodes, edges } });

/** `board` makes a board that goes with the test, `open` opens it in one of the two drawings. */
export const test = base.extend({
  board: async ({ request }, use) => {
    const made = [];
    await use(async (nodes, edges) => {
      const { id } = await (
        await request.post("/api/boards", { data: { name: "Pictures" } })
      ).json();
      made.push(id);
      const { nodes: n, edges: e } =
        typeof nodes === "function"
          ? await nodes(id, request)
          : { nodes, edges };
      const put = await request.put(`/api/boards/${id}`, { data: doc(n, e) });
      expect(put.status(), await put.text()).toBe(200);
      return id;
    });
    for (const id of made) await request.delete(`/api/boards/${id}`);
  },

  open: async ({ context }, use) => {
    const errors = [];
    await use(
      async (
        board,
        renderer,
        {
          x = 60,
          y = 80,
          zoom = 1,
          theme = "light",
          painted = renderer === "canvas",
        } = {},
      ) => {
        const page = await context.newPage();
        page.on("pageerror", (error) => {
          // A notice, not an error: WebKit tells of a size it will report in the next frame.
          if (!error.message.startsWith("ResizeObserver loop"))
            errors.push(error.message);
        });
        await page.addInitScript(
          ([id, view, look]) => {
            localStorage.setItem(`tiko:viewport:${id}`, JSON.stringify(view));
            localStorage.setItem("tiko.theme", look);
          },
          [board, { x, y, zoom }, theme],
        );
        await page.goto(`/?board=${board}&renderer=${renderer}`);
        await page
          .locator(".react-flow__node")
          .first()
          .waitFor({ state: "attached" });
        // Off the board, so nothing is under the pointer.
        await page.mouse.move(1398, 998);
        await still(page, painted);
        return page;
      },
    );
    expect(errors).toEqual([]);
  },
});

/** Waits until the board looks as it will stay: fonts and images are there, all is painted. */
export async function still(page, painted) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle").catch(() => {});
  if (painted) {
    // Without WebGL2 the board goes on in HTML, and would be compared with itself.
    await expect(page.locator("canvas.board-paint")).toBeAttached({
      timeout: 30_000,
    });
    await page.waitForFunction(
      () => {
        const stats = window.tikoStage.stats();
        const now = stats.idle && stats.painted > 0 ? `${stats.painted}` : "";
        const same = now && now === window.wasPainted;
        window.wasPainted = now;
        return same;
      },
      null,
      { polling: 500, timeout: 60_000 },
    );
  }
  await page.waitForTimeout(700);
}

/** A screenshot of a board that has stopped changing: two in a row are the same. */
export async function shot(page) {
  let last = await page.screenshot();
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(400);
    const next = await page.screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("The board does not stop changing");
}
