/** Small building blocks shared by the console views: states, banners, tiles, segmented controls and the series picker. */
import type { ApiState, ReadyApi } from "./api";
import { friendlyError, getSeries, getStores } from "./api";
import { LIVE_URL, esc, q } from "./domain";
import { PATH_ROUTING } from "./router";
import type { SeriesRow, StoreRow } from "./types";

export const skeleton = (blocks = 3): string =>
  `<div class="skel-grid" role="status"><span class="sr-only">Loading…</span><i class="skel s-row"></i>${'<i class="skel s-block"></i>'.repeat(blocks)}</div>`;

export const errorBox = (title: string, err: unknown, what = "the API"): string =>
  `<div class="callout error"><b>${esc(title)}</b><p>${esc(friendlyError(err, what))}</p></div>`;

export function offlineBox(state: Exclude<ApiState, ReadyApi>, tab: string): string {
  const why = state.reason === "static-host" ? "This page is served as static files, so there is no API behind it." : "The API did not answer its health check.";
  return `<div class="callout offline"><b>This tab reads the live database</b><p>${why} The Report and Downloads tabs work without it.</p><p><a class="btn primary sm" href="${LIVE_URL}/demo/${tab}" target="_blank" rel="noopener noreferrer">Open freshorder.dzaky.ai.id</a> <a class="btn sm" href="${PATH_ROUTING ? `/demo/${tab}?mock` : `?mock#/demo/${tab}`}">See it with example data</a></p></div>`;
}

/** Fixture files mark invented placeholder values with `_fixture`; the live API never sends it. Say so on screen. */
export function fixtureNote(obj: unknown): string {
  const note = obj && typeof obj === "object" ? (obj as Record<string, unknown>)["_fixture"] : undefined;
  return typeof note === "string" ? `<div class="callout fixture" role="note"><b>Example values</b><p>${esc(note)}</p></div>` : "";
}

/** Run `render` with a ready API, or show why the tab cannot load. */
export async function withApi(ctx: { api: Promise<ApiState> }, host: HTMLElement, tab: string, render: (api: ReadyApi) => Promise<void>): Promise<void> {
  const api = await ctx.api;
  if (api.kind !== "ready") {
    host.innerHTML = offlineBox(api, tab);
    return;
  }
  try {
    await render(api);
  } catch (err) {
    console.error(err);
    host.innerHTML = errorBox("Could not load this tab", err);
  }
}

export interface Tile {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad" | "accent" | "plain";
  hint?: string;
}

export const tilesHtml = (tiles: Tile[], cls = ""): string =>
  `<div class="tiles ${cls}">${tiles
    .map(
      (t) =>
        `<div class="tile tone-${t.tone ?? "plain"}"${t.hint ? ` title="${esc(t.hint)}"` : ""}><span class="tile-label">${esc(t.label)}</span><b class="tile-value num">${t.value}</b>${t.sub ? `<span class="tile-sub">${t.sub}</span>` : ""}</div>`,
    )
    .join("")}</div>`;

/** A segmented control (radio-like buttons). */
export function segmented(name: string, options: { value: string; label: string }[], current: string, aria: string): string {
  return `<div class="seg" role="group" aria-label="${esc(aria)}" data-seg="${esc(name)}">${options
    .map((o) => `<button type="button" data-value="${esc(o.value)}" aria-pressed="${o.value === current}">${esc(o.label)}</button>`)
    .join("")}</div>`;
}

export function onSegment(root: HTMLElement, name: string, cb: (value: string) => void): void {
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(`[data-seg="${CSS.escape(name)}"] button`);
    if (!b) return;
    for (const x of b.parentElement?.querySelectorAll("button") ?? []) x.setAttribute("aria-pressed", String(x === b));
    cb(b.dataset["value"] ?? "");
  });
}

/* Series catalogue (all 647 rows, loaded once) */

const catalogue = new WeakMap<ReadyApi, Promise<{ stores: StoreRow[]; series: SeriesRow[] }>>();

export function loadCatalogue(api: ReadyApi): Promise<{ stores: StoreRow[]; series: SeriesRow[] }> {
  let p = catalogue.get(api);
  if (!p) {
    p = Promise.all([getStores(api), getSeries(api, { limit: 1000, sort: "series_id" })]).then(([stores, list]) => ({ stores, series: list.items }));
    p.catch(() => catalogue.delete(api));
    catalogue.set(api, p);
  }
  return p;
}

export interface SeriesPicker {
  set(id: number | null): SeriesRow | null;
  current(): SeriesRow | null;
}

/**
 * Store → category → series selects. Series are labelled `S18 · SKU 1234 · cat 3/27` (the data has no product names).
 * `onPick` fires on user changes, not on `set`.
 */
export async function mountSeriesPicker(host: HTMLElement, api: ReadyApi, initial: number | null, onPick: (row: SeriesRow) => void, opts: { filter?: (r: SeriesRow) => boolean } = {}): Promise<SeriesPicker> {
  const { stores, series: all } = await loadCatalogue(api);
  const series = opts.filter ? all.filter(opts.filter) : all;
  host.classList.add("picker");
  host.innerHTML = `<label><span>Store</span><select data-k="store"></select></label><label><span>Category</span><select data-k="cat"></select></label><label class="grow"><span>Series</span><select data-k="series"></select></label>`;
  const selStore = q<HTMLSelectElement>(host, '[data-k="store"]');
  const selCat = q<HTMLSelectElement>(host, '[data-k="cat"]');
  const selSeries = q<HTMLSelectElement>(host, '[data-k="series"]');
  const storeIds = [...new Set(series.map((s) => s.store_id))].sort((a, b) => a - b);
  const label = (id: number) => stores.find((s) => s.store_id === id)?.label ?? `S${id}`;
  selStore.innerHTML = storeIds.map((id) => `<option value="${id}">${esc(label(id))}</option>`).join("");
  let cur: SeriesRow | null = null;

  const fillCats = () => {
    const sid = Number(selStore.value);
    const cats = [...new Set(series.filter((s) => s.store_id === sid).map((s) => s.cat1))].sort((a, b) => a - b);
    selCat.innerHTML = `<option value="">All</option>${cats.map((c) => `<option value="${c}">cat ${c}</option>`).join("")}`;
  };
  const fillSeries = () => {
    const sid = Number(selStore.value);
    const cat = selCat.value === "" ? null : Number(selCat.value);
    const rows = series.filter((s) => s.store_id === sid && (cat === null || s.cat1 === cat)).sort((a, b) => b.mean_demand - a.mean_demand);
    selSeries.innerHTML = rows.map((s) => `<option value="${s.series_id}">${esc(s.label)}</option>`).join("");
  };
  const set = (id: number | null): SeriesRow | null => {
    const row = series.find((s) => s.series_id === id) ?? cur ?? series[0] ?? null;
    if (!row) return null;
    selStore.value = String(row.store_id);
    fillCats();
    selCat.value = "";
    fillSeries();
    selSeries.value = String(row.series_id);
    cur = row;
    return row;
  };
  selStore.addEventListener("change", () => {
    fillCats();
    fillSeries();
    pick();
  });
  selCat.addEventListener("change", () => {
    fillSeries();
    pick();
  });
  selSeries.addEventListener("change", () => pick());
  const pick = () => {
    const row = series.find((s) => s.series_id === Number(selSeries.value));
    if (!row) return;
    cur = row;
    onPick(row);
  };
  set(initial);
  return { set, current: () => cur };
}

/** "S18 · SKU 4 · cat 29/78" with the class and stockout share as context. */
export const seriesMeta = (s: SeriesRow): string =>
  `<span class="pill">${esc(s.sb_class)}</span><span class="pill num">mean sales ${s.mean_sales.toFixed(1)} / day</span><span class="pill num">recovered demand ${s.mean_demand.toFixed(1)} / day</span><span class="pill num">${Math.round(s.oos_day_share * 100)}% of days had a stockout hour</span>`;

export const numParam = (p: URLSearchParams, k: string): number | null => {
  const v = p.get(k);
  return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
};
