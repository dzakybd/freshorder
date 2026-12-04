import type {
  AgentAction,
  AgentChart,
  AgentResponse,
  AgentTable,
  AgentToolCall,
  Audit,
  AuthState,
  Brief,
  Context,
  DbConnection,
  DbPage,
  DbTable,
  ForecastModel,
  Local,
  OrderExplanation,
  Orders,
  Overview,
  Pilot,
  ReplaySeries,
  ReplaySummary,
  SeriesDays,
  SeriesForecast,
  SeriesList,
  Sensitivity,
  Stock,
  StoreRow,
} from "./types";
import type { AppId } from "./router";
import { DEMO_ROUTES, INDO_ROUTES } from "./router";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type ReadyApi = { kind: "ready"; base: string; mock: false | string };
export type ApiState = ReadyApi | { kind: "disabled"; reason: "static-host" | "unreachable" };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryAfterSec: number | null = null,
  ) {
    super(message);
  }
}

/** Mock mode: built with VITE_MOCK=1, or `?mock` in the URL (`?mock=429` / `?mock=error` simulate chat failures). */
export function mockMode(): string | false {
  const p = new URLSearchParams(location.search);
  if (p.has("mock")) return p.get("mock") || "ok";
  return import.meta.env["VITE_MOCK"] === "1" ? "ok" : false;
}

/**
 * Decide whether the live backend is usable. Mock mode serves canned responses from fixtures/; `?api=<url>` overrides
 * the origin; on `*.github.io` (static hosting) or when `/api/health` fails the live features are disabled and the
 * views say so.
 */
export async function resolveApi(): Promise<ApiState> {
  const mock = mockMode();
  if (mock) return { kind: "ready", base: "", mock };
  const p = new URLSearchParams(location.search);
  const override = p.get("api");
  const base = (override ?? "").replace(/\/+$/, "");
  if (!override && location.hostname.endsWith(".github.io")) return { kind: "disabled", reason: "static-host" };
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(4000), headers: { Accept: "application/json" } });
    if (res.ok) return { kind: "ready", base, mock: false };
  } catch {
    // network error or timeout: fall through to disabled
  }
  return { kind: "disabled", reason: "unreachable" };
}

async function call<T>(state: ReadyApi, method: "GET" | "POST", path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (state.mock) {
    const { mockCall } = await import("./mock");
    return mockCall<T>(state.mock, method, path, body);
  }
  let res: Response;
  try {
    res = await fetch(`${state.base}${path}`, {
      method,
      credentials: "same-origin", // the access-code session cookie is scoped to /api on this origin
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("Network error", null);
  }
  if (!res.ok) {
    const retry = Number(res.headers.get("Retry-After"));
    let detail = `HTTP ${res.status}`;
    try {
      const d = ((await res.json()) as { detail?: unknown }).detail;
      if (typeof d === "string" && d) detail = d;
    } catch {
      // body was not JSON
    }
    throw new ApiError(detail, res.status, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError("The server returned an unreadable response", res.status);
  }
}

const qs = (params: Record<string, string | number | boolean | undefined | null>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

/* Access code */

export type { AuthState };

/** Whether the server has an access code at all and whether this browser holds a valid session. Mock/static hosts: open. */
export const authStatus = (s: ReadyApi): Promise<AuthState> => (s.mock ? Promise.resolve({ enabled: false, authenticated: true }) : call<AuthState>(s, "GET", "/api/auth/status"));
export const login = (s: ReadyApi, code: string) => call<AuthState>(s, "POST", "/api/auth/login", { code });
export const logout = (s: ReadyApi) => call<AuthState>(s, "POST", "/api/auth/logout", {});

/* Domain endpoints (docs/api-contract.md) */

export const getOverview = (s: ReadyApi) => call<Overview>(s, "GET", "/api/overview");
export const getAudit = (s: ReadyApi, storeId?: number) => call<Audit>(s, "GET", `/api/audit${qs({ store_id: storeId })}`);
export const getStores = (s: ReadyApi) => call<StoreRow[]>(s, "GET", "/api/stores");
export const getSeries = (s: ReadyApi, q: { store_id?: number | undefined; cat?: number | undefined; sort?: string; limit?: number; offset?: number }) =>
  call<SeriesList>(s, "GET", `/api/series${qs(q)}`);
export const getSeriesDays = (s: ReadyApi, id: number, q: { from?: number; to?: number; hours?: boolean } = {}) =>
  call<SeriesDays>(s, "GET", `/api/series/${id}/days${qs(q)}`);
export const getForecast = (s: ReadyApi, id: number, model: ForecastModel = "lgbm_conf", horizon = 1) =>
  call<SeriesForecast>(s, "GET", `/api/series/${id}/forecast${qs({ model, horizon })}`);
export const getOrders = (s: ReadyApi, q: { origin?: number; store_id?: number | undefined; sort?: string; limit?: number } = {}) =>
  call<Orders>(s, "GET", `/api/orders${qs(q)}`);
export const getOrderExplain = (s: ReadyApi, id: number, origin = 80) => call<OrderExplanation>(s, "GET", `/api/orders/${id}${qs({ origin })}`);
export const getReplaySummary = (s: ReadyApi, scope = "all") => call<ReplaySummary>(s, "GET", `/api/replay/summary${qs({ scope })}`);
export const getReplaySeries = (s: ReadyApi, id: number, policies: string[]) =>
  call<ReplaySeries>(s, "GET", `/api/replay/series/${id}${qs({ policies: policies.join(",") })}`);
export const getSensitivity = (s: ReadyApi) => call<Sensitivity>(s, "GET", "/api/sensitivity");
export const getStock = (s: ReadyApi, seriesId?: number) => call<Stock>(s, "GET", `/api/stock${qs({ series_id: seriesId })}`);
export const getPilot = (s: ReadyApi) => call<Pilot>(s, "GET", "/api/pilot");
export const getContext = (s: ReadyApi, group?: string) => call<Context>(s, "GET", `/api/context${qs({ group })}`);
export const getLocal = (s: ReadyApi) => call<Local>(s, "GET", "/api/local");
export const getBrief = (s: ReadyApi, storeId?: number) => call<Brief>(s, "GET", `/api/brief${qs({ store_id: storeId })}`);

/* Agent */

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

const PAGES: Record<AppId, readonly string[]> = { demo: DEMO_ROUTES, indo: INDO_ROUTES };

/** Defensive parse: unknown shapes degrade to an answer-only message instead of throwing in the UI. */
function normalizeResponse(raw: unknown, app: AppId): AgentResponse {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    answer: typeof r["answer"] === "string" ? r["answer"] : "",
    // Actions the viewer cannot perform are dropped here: only navigate to a known page of the app that asked.
    actions: arr<AgentAction>(r["actions"]).filter(
      (a) => a && typeof a === "object" && a.type === "navigate" && (a.app ?? "demo") === app && PAGES[app].includes(a.tab),
    ),
    charts: arr<AgentChart>(r["charts"]).filter((c) => c && Array.isArray(c.x) && Array.isArray(c.series)),
    tables: arr<AgentTable>(r["tables"]).filter((t) => t && Array.isArray(t.columns) && Array.isArray(t.rows)),
    tool_calls: arr<AgentToolCall>(r["tool_calls"]).filter((t) => t && typeof t.name === "string"),
    ...(r["cached"] === true ? { cached: true } : {}),
  };
}

/** Ask one app's assistant: the demo's knows the China data, the Indonesia app's only Indonesia. */
export async function chat(state: ReadyApi, app: AppId, messages: ChatMessage[], signal: AbortSignal): Promise<AgentResponse> {
  return normalizeResponse(await call<unknown>(state, "POST", "/api/agent/chat", { app, messages }, signal), app);
}

/* Database explorer */

export const dbSchema = (s: ReadyApi) => call<DbTable[]>(s, "GET", "/api/db/schema");
interface PageQuery {
  page: number;
  size: number;
  sort?: string | undefined;
  desc?: boolean;
  column?: string | undefined;
  value?: string | undefined;
}
export function dbPage(s: ReadyApi, table: string, q: PageQuery, signal?: AbortSignal): Promise<DbPage> {
  const p = new URLSearchParams({ page: String(q.page), size: String(q.size) });
  if (q.sort) p.set("sort", q.sort);
  if (q.desc) p.set("desc", "true");
  if (q.column !== undefined && q.value !== undefined) (p.set("column", q.column), p.set("value", q.value));
  return call<DbPage>(s, "GET", `/api/db/tables/${encodeURIComponent(table)}?${p}`, undefined, signal);
}
export const dbConnection = (s: ReadyApi) => call<DbConnection>(s, "GET", "/api/db/connection");
export const dbUri = (s: ReadyApi) => call<{ uri: string }>(s, "GET", "/api/db/connection/uri");
/** The SQL dump is a plain file download from the same origin (one table, or every table when omitted). */
export const dbExportUrl = (s: ReadyApi, table?: string) => `${s.base}/api/db/export.sql${table ? `?table=${encodeURIComponent(table)}` : ""}`;

/** Human message for a failed API call. */
export function friendlyError(err: unknown, what = "the service"): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return `${what} is getting a lot of requests.${err.retryAfterSec ? ` Please wait about ${err.retryAfterSec} seconds` : " Please wait a moment"} and try again.`;
    if (err.status === null) return `Could not reach ${what}. Check your connection and try again.`;
    if (err.status === 503) return err.message; // the server says why it is unavailable (database down, agent out of credit)
    if (err.status >= 500) return `${what} hit an error (${err.message}). Try again in a moment.`;
    return err.message;
  }
  return `Something went wrong talking to ${what}.`;
}
