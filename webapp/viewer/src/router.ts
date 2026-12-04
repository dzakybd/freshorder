/** Hash router: `#/orders?series=123&agent=1`. Every route is deep-linkable and works on any static host. */

const ROUTES = ["overview", "audit", "forecast", "orders", "replay", "stock", "context", "local", "indonesia", "database", "downloads", "report"] as const;
/** There is no Agent tab: `#/agent` opens the overview with the agent panel (`?agent=1` works on every tab). */
const AGENT_ALIASES = new Set(["agent", "analyst"]);
export type RouteName = (typeof ROUTES)[number];

export interface Route {
  name: RouteName;
  params: URLSearchParams;
}

export const isRoute = (s: string): s is RouteName => (ROUTES as readonly string[]).includes(s);

export function parseHash(hash = location.hash): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [path = "", query = ""] = raw.split("?");
  const first = path.split("/")[0] ?? "";
  const params = new URLSearchParams(query);
  if (AGENT_ALIASES.has(first)) {
    params.set("agent", "1");
    return { name: "overview", params };
  }
  const name = ROUTES.find((r) => r === first) ?? "overview";
  return { name, params };
}

export function hrefFor(name: RouteName, params?: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") q.set(k, v);
  const s = q.toString();
  return `#/${name}${s ? `?${s}` : ""}`;
}

/** The agent panel's state rides along on every in-view URL update. */
const keepAgent = (params: Record<string, string | undefined>): Record<string, string | undefined> =>
  "agent" in params ? params : { ...params, agent: parseHash().params.get("agent") === "1" ? "1" : undefined };

/** Update the hash without adding a history entry or re-running the router (used for in-view state like the selected series). */
export function replaceParams(name: RouteName, params: Record<string, string | undefined>): void {
  history.replaceState(null, "", `${location.pathname}${location.search}${hrefFor(name, keepAgent(params))}`);
}

/** Navigate (adds a history entry, runs the router). */
export function go(name: RouteName, params: Record<string, string | undefined> = {}): void {
  location.hash = hrefFor(name, keepAgent(params));
}

export function onRoute(cb: (r: Route) => void): void {
  window.addEventListener("hashchange", () => cb(parseHash()));
  cb(parseHash());
}
