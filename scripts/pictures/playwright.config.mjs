import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  globalSetup: "./sign-in.mjs",
  outputDir: "results",
  timeout: 120_000,
  // Without a graphics card each page draws on the processor: more at once only wait longer.
  workers: Number(process.env.WORKERS ?? 2),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.BASE ?? "http://localhost:3000",
    storageState: join(tmpdir(), "tiko-pictures.json"),
    viewport: { width: 1400, height: 1000 },
    deviceScaleFactor: 2,
    contextOptions: { reducedMotion: "reduce" },
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: {
          // The colored smoothing of letters on Linux is only in HTML.
          args: [
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
            "--disable-lcd-text",
          ],
        },
      },
    },
    {
      name: "firefox",
      use: {
        browserName: "firefox",
        // On Linux without a graphics card it has WebGL only with a window: run in xvfb.
        headless: process.platform !== "linux",
      },
    },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
