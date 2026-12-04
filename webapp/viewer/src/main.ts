import "@fontsource-variable/inter/wght.css";
import "./styles/base.css";
import "./styles/console.css";
import "./styles/business.css";
import "./styles/viz.css";
import type { AppContext, View } from "./app";
import { getOrders, getOverview, mockMode, resolveApi } from "./api";
import { logoSvg } from "./brand";
import { navIcon } from "./domain";
import { initTerms } from "./glossary";
import { fmtInt, fmtNum } from "./domain";
import { initInfo, showPopover } from "./viz";
import { getMode, isBiz, onMode, setMode } from "./mode";
import type { Route, RouteName } from "./router";
import { go, onRoute, parseHash, replaceParams } from "./router";
import { initAuth, mountAuthChip } from "./unlock";

const NAME = "Fresh Ordering Console";
const TITLES: Record<RouteName, string> = {
  overview: `${NAME} · 4 fresh stores, public FreshRetailNet-50K data`,
  audit: `Data audit · ${NAME}`,
  forecast: `Forecast · ${NAME}`,
  orders: `Orders for today · ${NAME}`,
  replay: `Replay · ${NAME}`,
  stock: `Stock reliability (synthetic) · ${NAME}`,
  context: `Demand drivers: calendar, weather, promotions · ${NAME}`,
  local: `Calendar and city: China 2024 · ${NAME}`,
  indonesia: `Indonesia: market research and simulation · ${NAME}`,
  database: `Database · ${NAME}`,
  downloads: `Downloads · ${NAME}`,
  report: `Report · ${NAME}`,
};
const BIZ_TITLES: Record<RouteName, string> = {
  overview: `Summary · ${NAME}`,
  audit: `Hidden lost sales · ${NAME}`,
  forecast: `Demand outlook · ${NAME}`,
  orders: `Tomorrow's order · ${NAME}`,
  replay: `What-if results · ${NAME}`,
  stock: `Stock accuracy (simulated) · ${NAME}`,
  context: `What moves demand · ${NAME}`,
  local: `Local calendar & climate · ${NAME}`,
  indonesia: `Indonesia: what ordering would look like · ${NAME}`,
  database: `Database · ${NAME}`,
  downloads: `Downloads · ${NAME}`,
  report: `Report · ${NAME}`,
};

/** Views load on demand; the markdown libraries (marked, Mermaid, KaTeX) stay out of the first paint. */
const LOADERS: Record<RouteName, () => Promise<(ctx: AppContext) => Promise<View>>> = {
  overview: async () => (await import("./views/overview")).createOverview,
  audit: async () => (await import("./views/audit")).createAudit,
  forecast: async () => (await import("./views/forecast")).createForecast,
  orders: async () => (await import("./views/orders")).createOrders,
  replay: async () => (await import("./views/replay")).createReplay,
  stock: async () => (await import("./views/stock")).createStock,
  context: async () => (await import("./views/context")).createContext,
  local: async () => (await import("./views/local")).createLocal,
  indonesia: async () => (await import("./views/indonesia")).createIndonesia,
  database: async () => (await import("./views/database")).createDatabase,
  downloads: async () => (await import("./views/downloads")).createDownloads,
  report: async () => (await import("./views/report")).createReport,
};

const main = document.getElementById("main") as HTMLElement;
document.getElementById("brand-logo")!.innerHTML = logoSvg(30, "hdr");
for (const i of document.querySelectorAll<HTMLElement>(".ti")) i.outerHTML = navIcon(i.dataset["icon"] ?? "");

const ctx: AppContext = { api: resolveApi() };
void initAuth(ctx.api);
mountAuthChip(document.getElementById("auth-chip") as HTMLElement, ctx.api);

if (mockMode()) {
  const strip = document.createElement("div");
  strip.className = "mock-strip";
  strip.setAttribute("role", "note");
  strip.innerHTML = `<b>Example data</b> Mock mode serves fixture files instead of the API; one example series stands in for every series.`;
  document.querySelector(".shell")?.before(strip);
}

// "Today" comes from the API when it answers; the markup carries the contract's day 80 until then.
let today: { day: number; dt: string } | null = null;
const todayChip = document.getElementById("today-chip") as HTMLElement;
const renderToday = (): void => {
  const t = today ?? { day: 80, dt: "2024-06-16" };
  todayChip.textContent = isBiz() ? `Today · ${t.dt}` : `Today · day ${t.day} · ${t.dt}`;
};
void ctx.api.then(async (api) => {
  if (api.kind !== "ready") return;
  try {
    today = (await getOverview(api)).today;
    renderToday();
  } catch {
    // keep the static text
  }
});

/* Business mode: one compact "Public data · assumptions" chip replaces the repeated disclaimers; it opens the list. */
const publicChip = document.querySelector<HTMLElement>(".public-chip");
const publicChipHtml = publicChip?.innerHTML ?? "";
let assumptionsHtml = "<p>Public data (FreshRetailNet-50K, CC BY 4.0), shown as a client's extract.</p>";
void ctx.api.then(async (api) => {
  if (api.kind !== "ready") return;
  try {
    const [o, od] = await Promise.all([getOverview(api), getOrders(api, { origin: 80, limit: 1 })]);
    const e = od.economics;
    const a = o.assumptions;
    assumptionsHtml = `<p><b>Public data, shown as a client's extract</b></p><ul>
      <li>${o.provenance.dataset}, ${o.provenance.license.toUpperCase()}: ${fmtInt(o.provenance.store_ids.length)} stores, ${fmtInt(o.provenance.n_series)} items, ${o.provenance.n_days} days.</li>
      <li>No product names in the data: items are "Store · SKU number"; groups are "Group N".</li>
      <li>Each item sells for ${fmtNum(e.price, 2)} and costs ${fmtNum(e.cost, 2)} (assumed).</li>
      <li>Pack of ${fmtNum(e.pack_units, 0)}, shelf life ${e.shelf_life_days} days, delivery ${e.lead_time_days} day (assumed).</li>
      <li>${fmtNum(e.switch_prob * 100, 0)}% of shoppers who find an empty shelf buy elsewhere (assumed).</li>
      <li>Results are a replay of ${a.counted_days} past days, not a live test.</li></ul>`;
  } catch {
    // keep the short text
  }
});
function bizChip(): void {
  if (!publicChip) return;
  if (isBiz()) {
    publicChip.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4M8 4.8v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span class="pc-text">Public data · assumptions</span>`;
    publicChip.setAttribute("role", "button");
    publicChip.tabIndex = 0;
    publicChip.dataset["popover"] = "1";
    publicChip.removeAttribute("title");
  } else {
    publicChip.innerHTML = publicChipHtml;
    publicChip.removeAttribute("role");
    publicChip.removeAttribute("tabindex");
    delete publicChip.dataset["popover"];
    publicChip.title = "FreshRetailNet-50K by Dingdong-Inc, CC BY 4.0. Presented here as the client's extract.";
  }
}
const openAssumptions = (): void => {
  if (publicChip) showPopover(publicChip, assumptionsHtml);
};
publicChip?.addEventListener("click", () => isBiz() && openAssumptions());
publicChip?.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && isBiz() && (e.preventDefault(), openAssumptions()));

/* Business / Analyst: labels carrying data-biz switch text; the views are rebuilt on a change. */
const modeSeg = document.getElementById("mode-seg") as HTMLElement;
for (const el of document.querySelectorAll<HTMLElement>("[data-biz]")) el.dataset["an"] = el.textContent ?? "";
function applyMode(): void {
  for (const el of document.querySelectorAll<HTMLElement>("[data-biz]")) el.textContent = isBiz() ? (el.dataset["biz"] ?? "") : (el.dataset["an"] ?? "");
  for (const b of modeSeg.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset["value"] === getMode()));
  renderToday();
  bizChip();
}
modeSeg.addEventListener("click", (e) => {
  const v = (e.target as HTMLElement).closest("button")?.dataset["value"];
  if (v === "business" || v === "analyst") setMode(v);
});
applyMode();
initTerms();
initInfo();

const views = new Map<RouteName, Promise<View>>();
let current: View | null = null;
let token = 0;

function viewFor(name: RouteName): Promise<View> {
  let p = views.get(name);
  if (!p) {
    p = LOADERS[name]().then(async (create) => {
      const view = await create(ctx);
      view.el.hidden = true;
      main.append(view.el);
      return view;
    });
    views.set(name, p);
    p.catch(() => views.delete(name));
  }
  return p;
}

function setNav(name: RouteName): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>(".tab")) {
    if (a.dataset["route"] === name) {
      a.setAttribute("aria-current", "page");
      if (window.matchMedia("(max-width: 900px)").matches) a.scrollIntoView({ block: "nearest", inline: "center" });
    } else a.removeAttribute("aria-current");
  }
  document.title = (isBiz() ? BIZ_TITLES : TITLES)[name];
}

/* Agent side panel: `?agent=1` on any tab. */

const panel = document.getElementById("agent-panel") as HTMLElement;
const toggle = document.getElementById("agent-toggle") as HTMLButtonElement;
let mounted: Promise<void> | null = null;

function mountPanel(): Promise<void> {
  mounted ??= import("./views/analyst").then(({ mountAnalyst }) => {
    mountAnalyst(
      panel,
      {
        navigate(a) {
          go(a.tab, {
            series: a.series_id != null ? String(a.series_id) : undefined,
            policy: a.policy ?? undefined,
            store: a.store_id != null ? String(a.store_id) : undefined,
            agent: "1",
          });
          return null;
        },
      },
      ctx.api,
    );
  });
  return mounted;
}

function setPanel(open: boolean): void {
  panel.hidden = !open;
  document.body.classList.toggle("agent-open", open);
  toggle.setAttribute("aria-pressed", String(open));
  if (open) void mountPanel();
}

function setAgentParam(open: boolean): void {
  const r = parseHash();
  const params: Record<string, string | undefined> = Object.fromEntries(r.params.entries());
  params["agent"] = open ? "1" : undefined;
  replaceParams(r.name, params);
  setPanel(open);
}

toggle.addEventListener("click", () => setAgentParam(!document.body.classList.contains("agent-open")));
panel.addEventListener("chat-close", () => setAgentParam(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !panel.hidden && window.matchMedia("(max-width: 900px)").matches) setAgentParam(false);
});

function showRoute(route: Route): void {
  const mine = ++token;
  setNav(route.name);
  setPanel(route.params.get("agent") === "1");
  viewFor(route.name)
    .then((view) => {
      if (mine !== token) return; // a newer navigation won
      if (current && current !== view) current.el.hidden = true;
      view.el.hidden = false;
      current = view;
      view.show(route);
    })
    .catch((err: unknown) => {
      console.error(err);
      if (mine !== token) return;
      main.replaceChildren(Object.assign(document.createElement("div"), { className: "page", innerHTML: `<div class="callout error"><b>This view failed to load</b><p>${err instanceof Error ? err.message : String(err)}</p><p><a href="">Reload</a></p></div>` }));
      current = null;
      views.clear();
    });
}
onRoute(showRoute);
onMode(() => {
  applyMode();
  for (const d of document.querySelectorAll(".drawer, .drawer-scrim")) d.remove();
  for (const v of views.values()) void v.then((view) => view.el.remove());
  views.clear();
  current = null;
  showRoute(parseHash());
});
