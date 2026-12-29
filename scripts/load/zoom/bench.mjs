// Zoom bench: opens each board, zooms and pans it, and prints one JSON line per scenario.
//   near   zoom between 50% and about 20%, so elements enter the screen and leave it
//   cross  zoom through the 20% where elements turn into blocks and back
//   pan    trackpad swipes that slow down like a hand's, at 50%
// `max` is the longest frame in ms, `slow` the frames over 33 ms, `settle` the longest frame in
// the second after the gesture, `open` ms until the first text. `work` is the longest piece of
// work on the main thread in ms and `over8` how many took over 8 ms, a frame at 120 Hz: a bench
// runs at 60 Hz and does not see those as slow frames, a hand feels them as cogs. Exits with 1
// when a frame, of the gesture or of the second after it, is over LIMIT (33 ms) or the work of a pan over WORK (20 ms).
// Playwright comes from the folder it runs in, not from the repository:
//   cd "$(mktemp -d)" && npm i playwright && npx playwright install chromium
//   BASE=http://localhost:3000 PASSWORD=<admin> node <repo>/scripts/load/zoom/bench.mjs '<seed.py output>'
// CHANNEL=chrome takes the installed Chrome, CPU=4 slows the CPU down four times.
import { createRequire } from "node:module";
import { join } from "node:path";

const playwright = await import(
  createRequire(join(process.cwd(), "x")).resolve("playwright")
);
const { chromium } = playwright.chromium ? playwright : playwright.default;
const BASE = process.env.BASE ?? "http://localhost:3000";
const LIMIT = Number(process.env.LIMIT ?? 33);
const WORK = Number(process.env.WORK ?? 20);
// Two frames at 60 Hz are 33.3 ms, and the clock is not exact.
const SLACK = 0.7;
const CPU = Number(process.env.CPU ?? 1);
const boards = JSON.parse(process.argv[2]);

// Zoom at the start, events per direction, wheel step. Every gesture ends where it began.
const SCENARIOS = {
  near: { zoom: 0.5, turn: 20, step: 5, low: [0.2, 0.35] },
  cross: { zoom: 0.5, turn: 30, step: 7, low: [0, 0.2] },
  pan: { zoom: 0.5, pan: true },
};
const EVENTS = 120;
// xyflow zooms ten times faster by the same wheel on a Mac, where Ctrl + wheel is a pinch.
const WHEEL = process.platform === "darwin" ? 1 : 10;
// Whole numbers: tiko takes a fractional vertical step for a mouse wheel and zooms.
const SWIPES = [
  [0, 90],
  [60, 60],
  [90, 0],
  [0, -60],
  [-90, 20],
  [0, 90],
].flatMap(([x, y]) =>
  Array.from({ length: 34 }, (_, i) => [
    Math.round(x * 0.93 ** i),
    Math.round(y * 0.93 ** i),
  ]),
);

const browser = await chromium.launch({
  channel: process.env.CHANNEL,
  args: ["--enable-gpu", "--ignore-gpu-blocklist"],
});
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 2,
});
const login = await context.request.post(`${BASE}/api/auth/login`, {
  data: { username: "admin", password: process.env.PASSWORD },
});
if (!login.ok()) throw new Error(`sign in failed: ${login.status()}`);

const record = (page) =>
  page.evaluate(() => {
    window.__gaps = [];
    window.__on = true;
    let last = performance.now();
    const tick = (now) => {
      window.__gaps.push(now - last);
      last = now;
      if (window.__on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const recorded = (page) =>
  page.evaluate(() => {
    window.__on = false;
    return window.__gaps.slice(1);
  });

const viewOf = (page) =>
  page.evaluate(() => {
    const { a, e, f } = new DOMMatrix(
      document.querySelector(".react-flow__viewport").style.transform,
    );
    return { zoom: a, x: e, y: f };
  });
const zoomOf = async (page) => (await viewOf(page)).zoom;

let failed = false;
for (const [name, id] of Object.entries(boards)) {
  for (const [scenario, { zoom, turn, step, pan, low: range }] of Object.entries(
    SCENARIOS,
  )) {
    const page = await context.newPage();
    await page.addInitScript(
      ([key, view]) => {
        localStorage.setItem("tiko.wheel", "scroll");
        localStorage.setItem(key, view);
      },
      [`tiko:viewport:${id}`, JSON.stringify({ x: 20, y: 80, zoom })],
    );
    const from = Date.now();
    await page.goto(`${BASE}/?board=${id}`);
    await page.getByText("Text 3", { exact: false }).first().waitFor();
    const open = Date.now() - from;
    // Long enough for the cards of a big board to be sized (canvas/detail.ts).
    await page.waitForTimeout(2500);
    const tour = page.locator(".driver-popover-close-btn");
    if (await tour.count()) {
      await tour.click();
      await page.waitForTimeout(500);
    }
    const cdp = await context.newCDPSession(page);
    if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
    const events = [];
    cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value));
    await cdp.send("Tracing.start", {
      transferMode: "ReportEvents",
      traceConfig: { includedCategories: ["devtools.timeline", "toplevel"] },
    });
    const before = await viewOf(page);
    await record(page);
    let low = zoom;
    const steps = pan
      ? SWIPES
      : Array.from({ length: EVENTS }, (_, i) => [
          0,
          (Math.floor(i / turn) % 2 ? -step : step) * WHEEL,
        ]);
    for (const [i, [deltaX, deltaY]] of steps.entries()) {
      // Not awaited: a hand does not wait for the page either.
      cdp
        .send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: 600,
          y: 400,
          deltaX,
          deltaY,
          modifiers: pan ? 0 : 2,
        })
        .catch(() => {});
      await page.waitForTimeout(pan ? 8 : 16);
      if (!pan && i % 10 === 9) low = Math.min(low, await zoomOf(page));
    }
    const gaps = await recorded(page);
    const traced = new Promise((done) =>
      cdp.once("Tracing.tracingComplete", done),
    );
    await cdp.send("Tracing.end");
    await traced;
    const main = events.find((event) => event.name === "FunctionCall");
    const work = events
      .filter(
        ({ name, ph, pid, tid }) =>
          name === "ThreadControllerImpl::RunTask" &&
          ph === "X" &&
          pid === main?.pid &&
          tid === main?.tid,
      )
      .map((event) => event.dur / 1000);
    if (!work.length) throw new Error("the trace has no main thread");
    await record(page);
    await page.waitForTimeout(1000);
    const after = await recorded(page);
    // A tour or a dialog over the board would swallow the wheel and pass with perfect frames.
    if (range && (low < range[0] || low > range[1]))
      throw new Error(`${scenario} zoomed out to ${low}, not to ${range}`);
    const now = await viewOf(page);
    if (pan && now.zoom !== zoom) throw new Error("a swipe zoomed the board");
    // The swipes do not add up to zero, so a board that took them is elsewhere.
    if (pan && Math.hypot(now.x - before.x, now.y - before.y) < 100)
      throw new Error("the board did not move");
    const total = gaps.reduce((a, b) => a + b, 0);
    const max = Math.max(...gaps);
    const settle = Math.max(...after);
    const longest = Math.max(...work);
    if (Math.max(max, settle) > LIMIT + SLACK || (pan && longest > WORK)) failed = true;
    console.log(
      JSON.stringify({
        board: name,
        scenario,
        fps: Math.round((gaps.length / total) * 1000),
        max: Math.round(max),
        slow: gaps.filter((gap) => gap > LIMIT + SLACK).length,
        work: Math.round(longest),
        over8: work.filter((ms) => ms > 8).length,
        settle: Math.round(settle),
        open,
        low: Number(low.toFixed(2)),
        dom: await page.evaluate(
          () => document.querySelectorAll(".react-flow *").length,
        ),
      }),
    );
    await page.close();
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
