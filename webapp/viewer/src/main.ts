import "@fontsource-variable/inter/wght.css";
import "./styles/base.css";
import "./styles/console.css";
import type { AppContext, View } from "./app";
import { getOverview, mockMode, resolveApi } from "./api";
import { logoSvg } from "./brand";
import { navIcon } from "./domain";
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
void ctx.api.then(async (api) => {
  if (api.kind !== "ready") return;
  try {
    const o = await getOverview(api);
    document.getElementById("today-chip")!.textContent = `Today · day ${o.today.day} · ${o.today.dt}`;
  } catch {
    // keep the static text
  }
});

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
  document.title = TITLES[name];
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

onRoute((route: Route) => {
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
});
