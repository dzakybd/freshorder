// Screenshots of every route at 1280 and 390 px against the mock backend.
// Usage: VITE_MOCK=1 npx vite --port 5179 &   then   node scripts/screenshots.mjs [baseUrl]
// Modes: pass a base URL with the query, e.g. http://localhost:5179/?mode=analyst (Business is the default).
// NO_CHAT=1 opens the agent panel without asking the live assistant a question.
// Against the real API: npx vite --port 5179 & (with `make api` running), then
//   PREFIX=real- WIDTHS=1280 SERIES=69 node scripts/screenshots.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://localhost:5179/";
const OUT = new URL("../screenshots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const PREFIX = process.env.PREFIX ?? "";
const SERIES = process.env.SERIES ?? "0";
const ROUTES = [
  ["overview", "#/overview"],
  ["audit", "#/audit"],
  ["forecast", "#/forecast"],
  ["orders", "#/orders"],
  ["orders-why", `#/orders?series=${SERIES}`],
  ["replay", "#/replay"],
  ["replay-series", `#/replay?view=series&series=${SERIES}`],
  ["replay-sensitivity", "#/replay?view=sensitivity"],
  ["replay-pilot", "#/replay?view=pilot"],
  ["stock", "#/stock"],
  ["indonesia", "#/indonesia"],
  ["database", "#/database"],
  ["downloads", "#/downloads"],
  ["report", "#/report"],
  ["agent", "#/orders?agent=1"],
];
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [1280, 390];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

const browser = await chromium.launch();
const errors = [];
for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w > 500 ? 800 : 844 }, deviceScaleFactor: w > 500 ? 1 : 2, isMobile: w < 500, hasTouch: w < 500 });
  for (const [name, hash] of ROUTES) {
    if (only && !only.has(name)) continue;
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${name}@${w}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && errors.push(`${name}@${w} console: ${m.text()}`));
    await page.goto(`${BASE}${hash}`, { waitUntil: "networkidle" });
    if (name === "agent" && process.env.NO_CHAT) {
      await page.waitForSelector(".chip:not([disabled])", { timeout: 10000 }).catch(() => {});
    } else if (name === "agent") {
      await page.waitForSelector(".chip:not([disabled])", { timeout: 10000 }).catch(() => {});
      await page.locator(".chip").first().click().catch(() => {});
      await page.waitForSelector(".msg.assistant:not(.loading)", { timeout: Number(process.env.AGENT_TIMEOUT ?? 10000) }).catch(() => {});
    }
    await page.waitForTimeout(1500);
    const drawer = await page.$(".drawer");
    let file = `${OUT}${PREFIX}${name}-${w}.png`;
    if (drawer || name === "agent") {
      await page.screenshot({ path: file });
    } else {
      // Views scroll inside .view: grow the viewport to the content height so the whole page is captured.
      const h = await page.evaluate(() => {
        const v = [...document.querySelectorAll(".view")].find((e) => !e.hidden);
        const top = document.querySelector("main")?.getBoundingClientRect().top ?? 0;
        return Math.min(9000, Math.ceil(top + (v?.scrollHeight ?? 800)));
      });
      await page.setViewportSize({ width: w, height: Math.max(h, w > 500 ? 800 : 844) });
      await page.waitForTimeout(500);
      await page.screenshot({ path: file });
      await page.setViewportSize({ width: w, height: w > 500 ? 800 : 844 });
    }
    console.log("saved", file.replace(OUT, "screenshots/"));
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (errors.length) {
  console.log("\nPage errors:\n" + errors.join("\n"));
  process.exitCode = 1;
}
