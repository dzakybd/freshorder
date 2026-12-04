/**
 * Router for two apps on one origin: `/` (landing), `/demo/<page>` (ordering console) and `/indo/<page>` (Indonesia
 * market analysis). Paths use the History API; the mock build (VITE_MOCK=1) keeps the same paths in the hash
 * (`#/demo/orders`) because it is served from any static host. Old hash links (`/#/orders?series=3`, `/#/indonesia`,
 * `/#/agent`) are redirected to the new paths with their query kept.
 */

export const DEMO_ROUTES = ["overview", "audit", "forecast", "orders", "replay", "stock", "context", "local", "database", "downloads", "report"] as const;
export const INDO_ROUTES = ["overview", "market", "calendar", "prices", "simulation", "pilot", "sources"] as const;
export type RouteName = (typeof DEMO_ROUTES)[number];
export type IndoRouteName = (typeof INDO_ROUTES)[number];
export type AppId = "demo" | "indo";

/** Path routing everywhere except the mock build, whose host may not rewrite unknown paths to index.html. */
export const PATH_ROUTING = import.meta.env["VITE_MOCK"] !== "1";

export interface Route {
  app: AppId | "home";
  name: string;
  params: URLSearchParams;
}

const PAGES: Record<AppId, readonly string[]> = { demo: DEMO_ROUTES, indo: INDO_ROUTES };
export const DEFAULT_PAGE = "overview";
/** Query keys that belong to the session, not to a page: they ride along on every navigation. */
const KEPT = ["mode", "mock", "data", "api"] as const;
/** There is no Agent tab: `/agent` opens the overview with the agent panel (`?agent=1` works on every page). */
const AGENT_ALIASES = new Set(["agent", "analyst"]);

export const isRoute = (s: string): s is RouteName => (DEMO_ROUTES as readonly string[]).includes(s);
const isApp = (s: string): s is AppId => s === "demo" || s === "indo";

/** Split "/demo/orders?x=1" or "demo/orders" into segments and query. */
function split(raw: string): { segs: string[]; query: URLSearchParams } {
  const [path = "", query = ""] = raw.replace(/^[#/]+/, "").split("?");
  return { segs: path.split("/").filter(Boolean), query: new URLSearchParams(query) };
}

/** An old hash route (`#/orders?series=3`, `#/indonesia`, `#/agent`) as a new route, or null when it is not one. */
function legacyRoute(raw: string): Route | null {
  const { segs, query } = split(raw);
  const first = segs[0] ?? "";
  if (AGENT_ALIASES.has(first)) {
    query.set("agent", "1");
    return { app: "demo", name: DEFAULT_PAGE, params: query };
  }
  if (first === "indonesia") return { app: "indo", name: DEFAULT_PAGE, params: query };
  if (isRoute(first)) return { app: "demo", name: first, params: query };
  return null;
}

function fromSegments(segs: string[], query: URLSearchParams): Route {
  const [a = "", page = ""] = segs;
  if (!isApp(a)) return { app: "home", name: "", params: query };
  return { app: a, name: PAGES[a].includes(page) ? page : DEFAULT_PAGE, params: query };
}

/** The route the address bar shows. */
export function parseLocation(): Route {
  if (PATH_ROUTING) return fromSegments(split(location.pathname).segs, new URLSearchParams(location.search));
  const { segs, query } = split(location.hash);
  const first = segs[0] ?? "";
  if (isApp(first)) return fromSegments(segs, query);
  return legacyRoute(location.hash.slice(1)) ?? { app: "home", name: "", params: query };
}

const kept = (): URLSearchParams => {
  const src = new URLSearchParams(location.search);
  const out = new URLSearchParams();
  for (const k of KEPT) if (src.has(k)) out.set(k, src.get(k) ?? "");
  return out;
};

function build(path: string, params?: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") q.set(k, v);
  const s = q.toString();
  return PATH_ROUTING ? `${path}${s ? `?${s}` : ""}` : `#${path}${s ? `?${s}` : ""}`;
}

export const appHref = (app: AppId, name: string, params?: Record<string, string | undefined>): string => build(`/${app}/${name}`, params);
export const hrefFor = (name: RouteName, params?: Record<string, string | undefined>): string => appHref("demo", name, params);
export const indoHref = (name: IndoRouteName, params?: Record<string, string | undefined>): string => appHref("indo", name, params);
export const homeHref = (): string => build("/");

/** The agent panel's state rides along on every in-view URL update. */
const keepAgent = (params: Record<string, string | undefined>): Record<string, string | undefined> =>
  "agent" in params ? params : { ...params, agent: parseLocation().params.get("agent") === "1" ? "1" : undefined };

/** Add the session keys (?mode, ?mock, ?data, ?api) the target does not already carry. */
function withKept(href: string): string {
  const k = kept();
  if (![...k.keys()].length) return href;
  const [path = "", query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  for (const [key, v] of k) if (!q.has(key)) q.set(key, v);
  return PATH_ROUTING ? `${path}?${q}` : href;
}

/** Update the address without adding a history entry or re-running the router (in-view state like the selected series). */
export function replaceParams(name: string, params: Record<string, string | undefined>, app: AppId = "demo"): void {
  const href = withKept(appHref(app, name, keepAgent(params)));
  history.replaceState(null, "", PATH_ROUTING ? href : `${location.pathname}${location.search}${href}`);
}

const EVENT = "fo-route";
const notify = (): void => void window.dispatchEvent(new Event(EVENT));

/** Open a href built by `hrefFor`/`appHref`: adds a history entry and runs the router. */
export function open(href: string): void {
  if (PATH_ROUTING) {
    history.pushState(null, "", withKept(href));
    notify();
  } else location.hash = href.slice(1);
}

/** Leave this page for another app (a full page load) keeping the session keys. */
export function visit(href: string): void {
  if (PATH_ROUTING) location.assign(withKept(href));
  else {
    location.hash = href.slice(1);
    location.reload();
  }
}

/** Navigate (adds a history entry, runs the router). */
export function go(name: string, params: Record<string, string | undefined> = {}, app: AppId = "demo"): void {
  open(appHref(app, name, keepAgent(params)));
}

export function onRoute(cb: (r: Route) => void): void {
  window.addEventListener(PATH_ROUTING ? "popstate" : "hashchange", () => cb(parseLocation()));
  window.addEventListener(EVENT, () => cb(parseLocation()));
  cb(parseLocation());
}

/**
 * Before anything renders: send an old hash URL to its new path, and `/demo` or `/demo/nope` to a real page.
 * Uses replaceState, so Back does not return to the old URL.
 */
export function canonicalize(): Route {
  if (!PATH_ROUTING) return parseLocation();
  const { pathname, search, hash } = location;
  const old = pathname === "/" || pathname === "/index.html" ? legacyRoute(hash.slice(1)) : null;
  if (old) {
    for (const [k, v] of new URLSearchParams(search)) if (!old.params.has(k)) old.params.set(k, v);
    const q = old.params.toString();
    history.replaceState(null, "", `/${old.app}/${old.name}${q ? `?${q}` : ""}`);
    return old;
  }
  const route = parseLocation();
  if (route.app !== "home" && pathname !== `/${route.app}/${route.name}`) history.replaceState(null, "", `/${route.app}/${route.name}${search}`);
  return route;
}

/**
 * Plain links to a page of the app that is open become in-page navigation (no reload). Links to the other app, the
 * landing page, `target=_blank` links and modified clicks keep their normal behaviour.
 */
export function interceptLinks(app: AppId): void {
  if (!PATH_ROUTING) return;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin) return;
    if (!a.pathname.startsWith(`/${app}/`)) return;
    e.preventDefault();
    history.pushState(null, "", withKept(`${a.pathname}${a.search}`));
    notify();
  });
}
