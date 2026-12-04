/**
 * Canned backend for mock mode (VITE_MOCK=1 or `?mock`): serves fixtures/api/*.json so every view can be developed and
 * demoed without the API. One example series stands in for every series id. Nothing here loads outside mock mode.
 */
import { ApiError } from "./api";

const API = import.meta.glob<unknown>("../fixtures/api/*.json", { import: "default" });

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fixture<T>(name: string): Promise<T> {
  const load = API[`../fixtures/api/${name}.json`];
  if (!load) throw new ApiError(`No mock fixture ${name}`, 404);
  return structuredClone((await load()) as T);
}

function agentKey(text: string): string {
  const t = text.toLowerCase();
  if (/order|store|s18|largest|biggest|top/.test(t)) return "agent_chat";
  return "agent_chat_fallback";
}

async function agent(mode: string, body: unknown): Promise<unknown> {
  await delay(700);
  if (mode === "429") throw new ApiError("Too Many Requests", 429, 20);
  if (mode === "error") throw new ApiError("Internal Server Error", 500);
  const b = body as { app?: string; messages?: { role: string; content: string }[] };
  if (b?.app === "indo") return fixture("agent_chat_fallback"); // the canned order answer is about the China data
  const messages = (b?.messages ?? []).filter((m) => m.role === "user");
  return fixture(agentKey(messages.at(-1)?.content ?? ""));
}

const ROUTES: [RegExp, string][] = [
  [/^\/api\/health$/, "health"],
  [/^\/api\/overview$/, "overview"],
  [/^\/api\/audit$/, "audit"],
  [/^\/api\/stores$/, "stores"],
  [/^\/api\/series$/, "series"],
  [/^\/api\/series\/\d+\/days$/, "series_days"],
  [/^\/api\/series\/\d+\/forecast$/, "series_forecast"],
  [/^\/api\/orders$/, "orders"],
  [/^\/api\/orders\/\d+$/, "order_explain"],
  [/^\/api\/replay\/summary$/, "replay_summary"],
  [/^\/api\/replay\/series\/\d+$/, "replay_series"],
  [/^\/api\/sensitivity$/, "sensitivity"],
  [/^\/api\/stock$/, "stock"],
  [/^\/api\/pilot$/, "pilot"],
  [/^\/api\/context$/, "context"],
  [/^\/api\/local$/, "local"],
  [/^\/api\/brief$/, "brief"],
  [/^\/api\/auth\/status$/, "auth_status"],
  [/^\/api\/db\/schema$/, "db_schema"],
  [/^\/api\/db\/connection$/, "db_connection"],
];

/** Same signature the real endpoints have; throws ApiError like the real client does. */
export async function mockCall<T>(mode: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const url = new URL(path, "http://mock");
  const p = url.pathname;
  if (p === "/api/agent/chat") return (await agent(mode, body)) as T;
  if (p === "/api/db/connection/uri") return { uri: "postgresql://fresh_reader:mock@localhost:5442/freshorder" } as T;
  if (p.startsWith("/api/db/tables/")) {
    await delay(150);
    return (await fixture("db_page")) as T;
  }
  const hit = ROUTES.find(([re]) => re.test(p));
  if (!hit || method !== "GET") throw new ApiError(`The mock backend has no ${method} ${p}`, 404);
  await delay(60);
  return fixture<T>(hit[1]);
}
