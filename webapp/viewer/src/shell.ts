import type { AppContext, View } from "./app";
import type { AppDef } from "./apps";
import { APPS } from "./apps";
import { getOrders, getOverview, mockMode, resolveApi } from "./api";
import { logoSvg } from "./brand";
import { NAV_ICONS, esc, navIcon } from "./domain";
import { initTerms } from "./glossary";
import { fmtInt, fmtNum } from "./domain";
import { icon } from "./icons";
import { initInfo, showPopover } from "./viz";
import { getMode, isBiz, onMode, setMode } from "./mode";
import type { AppId, IndoRouteName, Route, RouteName } from "./router";
import { appHref, go, interceptLinks, onRoute, parseLocation, replaceParams, visit } from "./router";
import { initAuth, mountAuthChip } from "./unlock";

/** Views load on demand; the markdown libraries (marked, Mermaid, KaTeX) stay out of the first paint. */
type Loader = () => Promise<(ctx: AppContext) => Promise<View>>;
const DEMO_LOADERS: Record<RouteName, Loader> = {
  overview: async () => (await import("./views/overview")).createOverview,
  audit: async () => (await import("./views/audit")).createAudit,
  forecast: async () => (await import("./views/forecast")).createForecast,
  orders: async () => (await import("./views/orders")).createOrders,
  replay: async () => (await import("./views/replay")).createReplay,
  stock: async () => (await import("./views/stock")).createStock,
  context: async () => (await import("./views/context")).createContext,
  local: async () => (await import("./views/local")).createLocal,
  database: async () => (await import("./views/database")).createDatabase,
  downloads: async () => (await import("./views/downloads")).createDownloads,
  report: async () => (await import("./views/report")).createReport,
};
const indoLoader = (name: IndoRouteName): Loader => async () => (await import("./views/indonesia")).indoPage(name);
const INDO_LOADERS: Record<IndoRouteName, Loader> = {
  overview: indoLoader("overview"),
  market: indoLoader("market"),
  calendar: indoLoader("calendar"),
  prices: indoLoader("prices"),
  simulation: indoLoader("simulation"),
  pilot: indoLoader("pilot"),
  sources: indoLoader("sources"),
};

const glyph = (key: string): string => (NAV_ICONS[key] ? navIcon(key) : icon(key, 16));
const SWAP = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const biz = (v: string | undefined): string => (v ? ` data-biz="${esc(v)}"` : "");

/** Sidebar and header links of one app, built from apps.ts. */
function renderChrome(app: AppDef): void {
  document.getElementById("brand-logo")!.innerHTML = logoSvg(30, "hdr");
  const brand = document.getElementById("brand") as HTMLAnchorElement;
  brand.href = appHref(app.id, "overview");
  brand.setAttribute("aria-label", app.brandLabel);
  document.getElementById("brand-name")!.textContent = app.brand;
  document.getElementById("brand-sub")!.textContent = app.tagline;
  const other = app.other;
  const sw = document.getElementById("app-switch") as HTMLAnchorElement;
  sw.href = appHref(other.id, "overview");
  sw.innerHTML = `${esc(other.title)}${SWAP}`;
  sw.title = other.sub;
  for (const el of document.querySelectorAll<HTMLElement>("[data-app]")) if (el.dataset["app"] !== app.id) el.remove();
  const groups = app.groups
    .map(
      (g) =>
        `<div class="side-group"><span class="side-label"${biz(g.biz)}>${esc(g.label)}</span>${g.items
          .map((i) => `<a class="tab" href="${appHref(app.id, i.route)}" data-route="${i.route}"><i class="ti" data-icon="${i.icon}"></i><span${biz(i.biz)}>${esc(i.label)}</span></a>`)
          .join("")}</div>`,
    )
    .join("");
  const sideOther = `<div class="side-group side-other"><span class="side-label">Also on freshorder</span><a class="tab side-switch" href="${appHref(other.id, "overview")}"><i class="ti" data-icon="${other.id === "indo" ? "indonesia" : "overview"}"></i><b>${esc(other.title)}</b><small>${esc(other.sub)}</small></a></div>`;
  (document.getElementById("side") as HTMLElement).innerHTML = `${groups}${sideOther}<p class="side-foot"${biz(app.foot.biz)}>${esc(app.foot.text)}</p>`;
  for (const i of document.querySelectorAll<HTMLElement>(".ti")) i.outerHTML = glyph(i.dataset["icon"] ?? "");
}

export function boot(appId: AppId): void {
  const APP = APPS[appId];
  const LOADERS: Record<string, Loader> = appId === "demo" ? DEMO_LOADERS : INDO_LOADERS;
  document.getElementById("app")!.hidden = false;
  document.documentElement.dataset["app"] = appId;
  renderChrome(APP);
  interceptLinks(appId);
  document.getElementById("skip")?.addEventListener("click", (e) => {
    e.preventDefault();
    document.getElementById("main")?.focus();
  });

  const main = document.getElementById("main") as HTMLElement;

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
  const todayChip = document.getElementById("today-chip"); // the demo's data is "as of" one day; the Indonesia app has no such day
  const renderToday = (): void => {
    if (!todayChip) return;
    const t = today ?? { day: 80, dt: "2024-06-16" };
    todayChip.textContent = isBiz() ? `Today · ${t.dt}` : `Today · day ${t.day} · ${t.dt}`;
  };
  if (appId === "demo") void ctx.api.then(async (api) => {
    if (api.kind !== "ready") return;
    try {
      today = (await getOverview(api)).today;
      renderToday();
    } catch {
      // keep the static text
    }
  });

  /* Business mode: one compact "Public data · assumptions" chip replaces the repeated disclaimers; it opens the list. */
  const publicChip = appId === "demo" ? document.querySelector<HTMLElement>(".public-chip") : null;
  const publicChipHtml = publicChip?.innerHTML ?? "";
  let assumptionsHtml = "<p>Public data (FreshRetailNet-50K, CC BY 4.0), shown as a client's extract.</p>";
  if (publicChip) void ctx.api.then(async (api) => {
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

  const views = new Map<string, Promise<View>>();
  let current: View | null = null;
  let token = 0;

  function viewFor(name: string): Promise<View> {
    let p = views.get(name);
    if (!p) {
      p = (LOADERS[name] ?? LOADERS["overview"]!)().then(async (create) => {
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

  function setNav(name: string): void {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".tab")) {
      if (a.dataset["route"] === name) {
        a.setAttribute("aria-current", "page");
        if (window.matchMedia("(max-width: 900px)").matches) a.scrollIntoView({ block: "nearest", inline: "center" });
      } else a.removeAttribute("aria-current");
    }
    document.title = (isBiz() ? APP.bizTitles : APP.titles)[name] ?? APP.titles["overview"] ?? "freshorder";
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
          welcome: APP.welcome,
          navigate(a) {
            const params = {
              series: a.series_id != null ? String(a.series_id) : undefined,
              policy: a.policy ?? undefined,
              store: a.store_id != null ? String(a.store_id) : undefined,
              agent: "1",
            };
            // The agent speaks in the console's tabs: "indonesia" is the other app, every other tab is in the demo.
            const target: AppId = a.tab === "indonesia" ? "indo" : "demo";
            if (target === appId) go(a.tab === "indonesia" ? "overview" : a.tab, params, appId);
            else visit(appHref(target, a.tab === "indonesia" ? "overview" : a.tab, params));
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
    const r = parseLocation();
    const params: Record<string, string | undefined> = Object.fromEntries(r.params.entries());
    params["agent"] = open ? "1" : undefined;
    replaceParams(r.name, params, appId);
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
  onRoute((r) => {
    if (r.app !== appId) return location.reload(); // another app has its own header and sidebar
    showRoute(r);
  });
  onMode(() => {
    applyMode();
    for (const d of document.querySelectorAll(".drawer, .drawer-scrim")) d.remove();
    for (const v of views.values()) void v.then((view) => view.el.remove());
    views.clear();
    current = null;
    showRoute(parseLocation());
  });
}
