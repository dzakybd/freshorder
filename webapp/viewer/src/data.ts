import { mockMode } from "./api";
import { PATH_ROUTING } from "./router";

/**
 * Static web assets (report, downloads catalogue, previews) written by `python -m freshops.site` into webapp/data and
 * served at /web/. Resolution order: `?data=` query parameter, VITE_DATA_BASE at build time, then `/web/` (`../web/` in the hash-routed mock build).
 * In mock mode a missing asset falls back to fixtures/web/ so every tab renders without the export.
 */
function dataBase(): URL {
  const fromQuery = new URLSearchParams(location.search).get("data");
  const raw = fromQuery ?? import.meta.env.VITE_DATA_BASE ?? (PATH_ROUTING ? "/web/" : "../web/");
  return new URL(raw.endsWith("/") ? raw : `${raw}/`, location.href);
}

const base = dataBase();
export const dataUrl = (path: string): URL => new URL(path, base);

const FIXTURES = import.meta.glob<string>("../fixtures/web/**/*", { query: "?raw", import: "default" });

async function fixtureText(path: string): Promise<string | null> {
  if (!mockMode()) return null;
  const load = FIXTURES[`../fixtures/web/${path}`];
  return load ? load() : null;
}

/** Fetch a text asset; in mock mode fall back to the fixture copy. `source` says which one answered. */
export async function getText(path: string): Promise<{ text: string; source: "web" | "fixture" }> {
  try {
    const res = await fetch(dataUrl(path), { cache: "no-cache" });
    const type = res.headers.get("Content-Type") ?? "";
    // A SPA fallback answers any path with index.html: treat that as missing.
    if (res.ok && !type.includes("text/html")) return { text: await res.text(), source: "web" };
    throw new Error(`${dataUrl(path).pathname}: HTTP ${res.status}`);
  } catch (err) {
    const fx = await fixtureText(path);
    if (fx !== null) return { text: fx, source: "fixture" };
    throw err;
  }
}

export async function getJson<T>(path: string): Promise<{ data: T; source: "web" | "fixture" }> {
  const { text, source } = await getText(path);
  return { data: JSON.parse(text) as T, source };
}
