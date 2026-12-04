// Screenshots of every page at 1280 and 390 px: the landing page, the ordering demo (/demo/*) and the Indonesia app (/indo/*).
// Usage: npx vite --port 5179 &   then   node scripts/screenshots.mjs [baseUrl]   (needs `make api` for the demo pages;
// VITE_MOCK=1 npx vite serves fixtures instead, with hash routes: pass the mock URL and set HASH=1).
// MODE=analyst takes the Analyst view (files get the ana- prefix); Business is the default.
// ONLY=home,indo-market limits the pages; NO_CHAT=1 opens the agent panel without asking the live assistant a question.
// Against the real API: PREFIX=real- WIDTHS=1280 SERIES=69 node scripts/screenshots.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://localhost:5179";
const OUT = new URL("../screenshots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const MODE = process.env.MODE === "analyst" ? "analyst" : "business";
const PREFIX = `${process.env.PREFIX ?? ""}${MODE === "analyst" ? "ana-" : ""}`;
const SERIES = process.env.SERIES ?? "0";
const HASH = process.env.HASH === "1";
const ROUTES = [
  ["home", "/"],
  ["overview", "/demo/overview"],
  ["audit", "/demo/audit"],
  ["forecast", "/demo/forecast"],
  ["orders", "/demo/orders"],
  ["orders-why", `/demo/orders?series=${SERIES}`],
  ["replay", "/demo/replay"],
  ["replay-series", `/demo/replay?view=series&series=${SERIES}`],
  ["replay-sensitivity", "/demo/replay?view=sensitivity"],
  ["replay-pilot", "/demo/replay?view=pilot"],
  ["stock", "/demo/stock"],
  ["context", "/demo/context"],
  ["local", "/demo/local"],
  ["database", "/demo/database"],
  ["downloads", "/demo/downloads"],
  ["report", "/demo/report"],
  ["agent", "/demo/orders?agent=1"],
  ["indo-overview", "/indo/overview"],
  ["indo-market", "/indo/market"],
  ["indo-calendar", "/indo/calendar"],
  ["indo-prices", "/indo/prices"],
  ["indo-simulation", "/indo/simulation"],
  ["indo-pilot", "/indo/pilot"],
  ["indo-sources", "/indo/sources"],
  ["indo-agent", "/indo/overview?agent=1"],
];
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [1280, 390];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

function urlFor(path) {
  const [p, q = ""] = path.split("?");
  const query = new URLSearchParams(q);
  if (MODE === "analyst") query.set("mode", "analyst");
  const qs = query.toString();
  return HASH ? `${BASE}/${qs ? `?mode=${MODE}` : ""}#${p}${qs ? `?${q}` : ""}` : `${BASE}${p}${qs ? `?${qs}` : ""}`;
}

const browser = await chromium.launch();
const errors = [];
for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w > 500 ? 800 : 844 }, deviceScaleFactor: w > 500 ? 1 : 2, isMobile: w < 500, hasTouch: w < 500 });
  for (const [name, path] of ROUTES) {
    if (only && !only.has(name)) continue;
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${name}@${w}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && errors.push(`${name}@${w} console: ${m.text()}`));
    await page.goto(urlFor(path), { waitUntil: "networkidle" });
    const isAgent = name === "agent" || name === "indo-agent";
    if (isAgent && process.env.NO_CHAT) {
      await page.waitForSelector(".chip:not([disabled])", { timeout: 10000 }).catch(() => {});
    } else if (isAgent) {
      await page.waitForSelector(".chip:not([disabled])", { timeout: 10000 }).catch(() => {});
      await page.locator(".chip").first().click().catch(() => {});
      await page.waitForSelector(".msg.assistant:not(.loading)", { timeout: Number(process.env.AGENT_TIMEOUT ?? 10000) }).catch(() => {});
    }
    await page.waitForTimeout(1500);
    const drawer = await page.$(".drawer");
    let file = `${OUT}${PREFIX}${name}-${w}.png`;
    if (drawer || isAgent) {
      await page.screenshot({ path: file });
    } else {
      // Views scroll inside .view: grow the viewport to the content height so the whole page is captured.
      const h = await page.evaluate(() => {
        const land = document.getElementById("landing");
        if (land && !land.hidden) return Math.min(9000, land.scrollHeight);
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
