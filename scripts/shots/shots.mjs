// Screens of a running stand in both themes, and a pixel comparison of two sets of them.
// A change to tokens or shared styles must show only the differences it means to make.
// Playwright comes from the folder it runs in, not from the repository:
//   cd "$(mktemp -d)" && npm i playwright && npx playwright install chromium
//   BASE=http://localhost:3000 PASSWORD=<admin> node <repo>/scripts/shots/shots.mjs take before
//   BASE=http://localhost:3000 PASSWORD=<admin> node <repo>/scripts/shots/shots.mjs take after
//   node <repo>/scripts/shots/shots.mjs compare before after
// The clock stands still at AT (an ISO time, now by default): give both sets the same one.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const playwright = await import(
  createRequire(join(process.cwd(), "x")).resolve("playwright")
);
const { chromium } = playwright.chromium ? playwright : playwright.default;
const BASE = process.env.BASE ?? "http://localhost:3000";
const AT = new Date(process.env.AT ?? Date.now());
const [command, first, second] = process.argv.slice(2);

const menu = (page) => page.getByRole("button", { name: "Main menu" }).click();
const settings = (section) => async (page, board) => {
  await page.goto(`${BASE}/?board=${board}&settings=${section}`);
  await page.getByRole("dialog").waitFor();
  await page.locator(".react-flow__node").first().waitFor();
};
const press = (key) => (page) => page.keyboard.press(key);

// Each starts from the first board of the list, freshly loaded.
const SCREENS = {
  board: async () => {},
  home: (page) => page.goto(BASE),
  "main-menu": menu,
  "more-tools": (page) =>
    page.getByRole("button", { name: "More tools" }).click(),
  shapes: (page) => page.getByRole("button", { name: "Shapes" }).click(),
  "add-card": (page) =>
    page.getByRole("button", { name: "Task card", exact: true }).click(),
  "right-click": (page) => page.mouse.click(1400, 480, { button: "right" }),
  note: (page) => page.locator(".react-flow__node-sticky").first().click(),
  card: (page) =>
    page
      .locator(".react-flow__node-task_card")
      .first()
      .click({ position: { x: 150, y: 8 } }),
  gantt: (page) => page.locator('button[title="Expand"]').first().click(),
  search: press("ControlOrMeta+k"),
  shortcuts: press("?"),
  share: (page) => page.getByRole("button", { name: "Share" }).first().click(),
  sync: (page) => page.getByRole("button", { name: "Sync status" }).click(),
  about: (page) => page.getByRole("button", { name: /^About/ }).click(),
  preferences: settings("preferences"),
  tracker: settings("tracker"),
  people: settings("people"),
  planning: settings("planning"),
};

async function take(dir) {
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
  });
  const failed = [];
  // Its own context for each theme: tabs of one context share the stored theme.
  const run = async (theme) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const login = await context.request.post(`${BASE}/api/auth/login`, {
      data: {
        username: process.env.LOGIN ?? "admin",
        password: process.env.PASSWORD,
      },
    });
    if (!login.ok()) throw new Error(`sign in: ${login.status()}`);
    await context.request.patch(`${BASE}/api/me/onboarding`, {
      data: { tour_seen: true },
    });
    const list = await (await context.request.get(`${BASE}/api/boards`)).json();
    const board = (list.boards ?? list)[0].id;
    await context.addInitScript((value) => {
      localStorage.setItem("tiko.theme", value);
      // Shown on every set, whatever its default is.
      localStorage.setItem(
        "tiko.focus",
        JSON.stringify({ settings: {}, visible: true }),
      );
    }, theme);

    const shoot = async ([name, open]) => {
      const page = await context.newPage();
      try {
        await page.clock.setFixedTime(AT);
        await page.goto(`${BASE}/?board=${board}`);
        await page.locator(".react-flow__node").first().waitFor();
        await page.waitForTimeout(700);
        page.setDefaultTimeout(5000);
        await open(page, board);
        await page.mouse.move(720, 890);
        // Nothing moves; the sync state and the other tabs of this run are not part of the look.
        await page.addStyleTag({
          content:
            "[class*=presence-]{display:none!important}*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}[aria-label='Sync status'] *,[aria-label='Sync status'] ~ * svg,button:disabled svg{opacity:0!important}",
        });
        await page.evaluate(() => {
          for (const text of document.querySelectorAll(
            "[aria-label='Sync status'] [role=status]",
          ))
            text.textContent = "Synced";
        });
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(dir, `${name}-${theme}.png`) });
      } catch (error) {
        failed.push(`${name}-${theme}: ${String(error).split("\n")[0]}`);
      }
      await page.close();
    };
    const left = Object.entries(SCREENS);
    const worker = async () => {
      while (left.length) await shoot(left.shift());
    };
    await Promise.all([worker(), worker()]);
  };
  await Promise.all(["light", "dark"].map(run));
  await browser.close();
  console.log(`${readdirSync(dir).length} screens in ${dir}`);
  if (failed.length) {
    console.error(`FAIL\n${failed.join("\n")}`);
    process.exitCode = 1;
  }
}

/** Prints the share of changed pixels per screen; the changed ones are red in <after>/diff. */
async function compare(before, after) {
  mkdirSync(join(after, "diff"), { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
  });
  const page = await browser.newPage();
  const url = (path) =>
    `data:image/png;base64,${readFileSync(path).toString("base64")}`;
  let changed = 0;
  for (const file of readdirSync(before).filter((f) => f.endsWith(".png"))) {
    if (!existsSync(join(after, file))) {
      console.log(`missing  ${file}`);
      changed++;
      continue;
    }
    const result = await page.evaluate(
      async ([a, b]) => {
        const load = async (src) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        };
        const [x, y] = [await load(a), await load(b)];
        if (x.width !== y.width || x.height !== y.height)
          return { share: 1, box: "size" };
        const canvas = document.createElement("canvas");
        canvas.width = x.width;
        canvas.height = x.height;
        const context = canvas.getContext("2d");
        const out = context.createImageData(x.width, x.height);
        let count = 0;
        let [left, top, right, bottom] = [x.width, x.height, 0, 0];
        for (let i = 0; i < x.data.length; i += 4) {
          const differs = [0, 1, 2].some(
            (c) => Math.abs(x.data[i + c] - y.data[i + c]) > 3,
          );
          const grey = 200 + y.data[i] * 0.2;
          out.data.set(differs ? [230, 0, 0, 255] : [grey, grey, grey, 255], i);
          if (!differs) continue;
          count++;
          const px = (i / 4) % x.width;
          const py = Math.floor(i / 4 / x.width);
          left = Math.min(left, px);
          right = Math.max(right, px);
          top = Math.min(top, py);
          bottom = Math.max(bottom, py);
        }
        context.putImageData(out, 0, 0);
        return {
          share: count / (x.width * x.height),
          box: `${left},${top} to ${right},${bottom}`,
          diff: canvas.toDataURL("image/png").split(",")[1],
        };
      },
      [url(join(before, file)), url(join(after, file))],
    );
    if (result.share === 0) continue;
    changed++;
    if (result.diff)
      writeFileSync(
        join(after, "diff", file),
        Buffer.from(result.diff, "base64"),
      );
    console.log(
      `${(result.share * 100).toFixed(3).padStart(7)}%  ${file}  ${result.box}`,
    );
  }
  await browser.close();
  console.log(changed ? `${changed} screens differ` : "no differences");
  process.exitCode = changed ? 1 : 0;
}

if (command === "take" && first) await take(first);
else if (command === "compare" && first && second) await compare(first, second);
else {
  console.error("usage: shots.mjs take <dir> | compare <before> <after>");
  process.exitCode = 2;
}
