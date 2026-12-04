/**
 * The store view (Business mode, Summary hero): an isometric street of the four stores with a floating pin per store,
 * a click-through inspector panel, and an inside-the-store view with one shelf per category group.
 * Every number is read from the API per store; nothing is invented. Sources are listed in `loadStores`.
 */
import "./styles/scene.css";
import type { ReadyApi } from "./api";
import { getOrders, getReplaySummary, getSeries, getStores } from "./api";
import { prefillAgent } from "./agent-bridge";
import { esc, fmtInt, fmtNum, prefersReducedMotion, q } from "./domain";
import { heatColor, roomScene, streetScene } from "./iso";
import { icon } from "./icons";
import { wasteChange } from "./plain";
import { go, hrefFor, replaceParams } from "./router";
import { aboutPct, binnedOfTen, crateRow, groupGlyph, shelfGauge } from "./viz";
import type { Orders, ReplaySummary, SeriesRow, StoreRow } from "./types";

export interface StoreData {
  id: number;
  label: string;
  nItems: number;
  series: SeriesRow[]; // GET /api/series?store_id=
  orders: Orders; // GET /api/orders?origin=80&store_id=
  itemsToOrder: number;
  packs: number;
  units: number;
  emptyShare: number; // mean of series.oos_day_share: share of item-days with an empty-shelf hour
  fill: number | null; // replay_summary scope=store, policy d
  waste: number | null;
  wasteA: number | null; // a_matched / b_matched waste in the same scope
  wasteB: number | null;
  vsA: number | null; // % change of d's waste against the matched baseline
  vsB: number | null;
  days: number;
}

const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

function shape(s: StoreRow, series: SeriesRow[], orders: Orders, replay: ReplaySummary): StoreData {
  const d = replay.policies.find((p) => p.policy === "d");
  const a = replay.policies.find((p) => p.policy === "a_matched");
  const b = replay.policies.find((p) => p.policy === "b_matched");
  return {
    id: s.store_id,
    label: s.label,
    nItems: orders.totals.n_series,
    series,
    orders,
    itemsToOrder: orders.items.filter((r) => r.order_units > 0).length,
    packs: orders.totals.total_packs,
    units: orders.totals.total_units_ordered,
    emptyShare: mean(series.map((r) => r.oos_day_share)),
    fill: d?.fill_rate_pct ?? null,
    waste: d?.waste_pct ?? null,
    wasteA: a?.waste_pct ?? null,
    wasteB: b?.waste_pct ?? null,
    vsA: d ? wasteChange(d, a) : null,
    vsB: d ? wasteChange(d, b) : null,
    days: replay.counted_days,
  };
}

/** Per store: /api/stores (label), /api/series?store_id (items, empty-shelf share), /api/orders?store_id (packs, units, items),
 *  /api/replay/summary?scope=<store> (fill rate, waste, and the matched 7-day-average and safety-stock baselines). */
export async function loadStores(api: ReadyApi): Promise<StoreData[]> {
  const stores = (await getStores(api)).slice(0, 4);
  return Promise.all(
    stores.map(async (s) => {
      const [series, orders, replay] = await Promise.all([
        getSeries(api, { store_id: s.store_id, sort: "-mean_demand", limit: 1000 }),
        getOrders(api, { origin: 80, store_id: s.store_id, limit: 1000 }),
        getReplaySummary(api, String(s.store_id)),
      ]);
      return shape(s, series.items, orders, replay);
    }),
  );
}

/* Wording */

const lessWaste = (s: StoreData): string | null => {
  const v = [s.vsA, s.vsB].filter((x): x is number => x !== null && x < 0).map((x) => Math.round(Math.abs(x))).sort((a, b) => a - b);
  if (!v.length) return null;
  return `about ${aboutPct(...v)}% less waste`;
};
/** The exact range behind the rounded pin text. */
const lessWasteExact = (s: StoreData): string => {
  const v = [s.vsA, s.vsB].filter((x): x is number => x !== null && x < 0).map((x) => Math.round(Math.abs(x))).sort((a, b) => a - b);
  return v.length ? (v[0] === v.at(-1) ? `${v[0]}%` : `${v[0]}–${v.at(-1)}%`) : "";
};
/** Ten small icons, the first `n` flagged. */
const tenIcons = (n: number, ico: string, tone: "warn" | "good" = "warn"): string =>
  `<span class="ten ${tone}" role="img" aria-label="${n} of 10">${Array.from({ length: 10 }, (_, i) => `<span class="${i < n ? "on" : ""}">${icon(ico, 16)}</span>`).join("")}</span>`;
const binnedOutOfTen = (s: StoreData): number | null => binnedOfTen(s.vsA, s.vsB);
const kpi = (ico: string, label: string, value: string, sub: string, chips = ""): string =>
  `<div class="kpi"><span class="kpi-ico">${icon(ico, 20)}</span><div class="kpi-body"><span class="kpi-label">${esc(label)}</span><b class="kpi-value num">${value}</b><span class="kpi-sub">${sub}</span>${chips ? `<span class="kpi-chips">${chips}</span>` : ""}</div></div>`;

const question = (s: StoreData): string => `What should store ${s.label} order tomorrow, and why?`;

interface Group {
  key: string;
  label: string;
  cat1: number;
  cat2: number;
  items: SeriesRow[];
  topCount: number;
  empty: number;
}

/** Category groups (cat1/cat2) present among the store's 16 busiest items, at most 12, with the empty-shelf share of every item in the group. */
function groupsOf(s: StoreData): Group[] {
  const top = s.series.slice(0, 16); // already sorted by recovered demand, busiest first
  const seen = new Map<string, number>();
  for (const r of top) seen.set(`${r.cat1}/${r.cat2}`, (seen.get(`${r.cat1}/${r.cat2}`) ?? 0) + 1);
  return [...seen.entries()]
    .map(([key, topCount]) => {
      const [c1, c2] = key.split("/").map(Number) as [number, number];
      const items = s.series.filter((r) => r.cat1 === c1 && r.cat2 === c2);
      return { key, label: `Group ${c1}`, cat1: c1, cat2: c2, items, topCount, empty: mean(items.map((r) => r.oos_day_share)) };
    })
    .sort((a, b) => b.topCount - a.topCount || b.items.length - a.items.length)
    .slice(0, 12)
    .map((g, _i, all) => (all.filter((o) => o.cat1 === g.cat1).length > 1 ? { ...g, label: `Group ${g.cat1} · ${g.cat2}` } : g));
}

export interface SceneOptions {
  store: number | null;
  inside: boolean;
}

export function mountStoreScene(host: HTMLElement, data: StoreData[], opts: SceneOptions): void {
  if (!data.length) return;
  const byId = new Map(data.map((s) => [s.id, s]));
  const totals = { packs: data.reduce((n, s) => n + s.packs, 0), units: data.reduce((n, s) => n + s.units, 0), items: data.reduce((n, s) => n + s.itemsToOrder, 0), all: data.reduce((n, s) => n + s.nItems, 0) };
  const avgEmpty = totals.all ? data.reduce((n, s) => n + s.emptyShare * s.nItems, 0) / totals.all : 0;
  const street = streetScene(data.map((s) => s.label), data.map((s) => s.id));
  let sel: number | null = opts.store !== null && byId.has(opts.store) ? opts.store : null;
  let inside = opts.inside && sel !== null;
  let shelf: string | null = null;

  host.innerHTML = `<section class="sv" aria-label="Store view" data-has-sel="${sel !== null}">
      <div class="sv-head"><div><h2>Four stores, tomorrow</h2></div><p>Tap a store.</p></div>
      <div class="sv-grid">
        <div class="sv-stage"><div class="sv-bar" id="sv-bar"></div><div class="sv-canvas" id="sv-canvas"></div><p class="sv-legend" id="sv-legend"></p></div>
        <aside class="sv-panel" id="sv-panel" aria-label="Store details"></aside>
      </div>
      <div class="sv-scrim" id="sv-scrim" hidden></div>
    </section>`;
  const root = q(host, ".sv");
  const canvas = q(host, "#sv-canvas");
  const legend = q(host, "#sv-legend");
  const bar = q(host, "#sv-bar");
  const panel = q(host, "#sv-panel");
  const scrim = q(host, "#sv-scrim");

  const sync = () => {
    replaceParams("overview", { store: sel === null ? undefined : String(sel), view: inside ? "inside" : undefined });
    root.dataset["hasSel"] = String(sel !== null);
    canvas.dataset["sel"] = sel === null ? "" : String(sel);
  };

  /** Hover and selection are classes on every element of a store (building, pin, lot ring). */
  let hovered: string | null = null;
  const mark = () => {
    for (const el of canvas.querySelectorAll<Element>("[data-store], [data-ring]")) {
      const id = (el as HTMLElement).dataset["store"] ?? (el as unknown as SVGElement).dataset["ring"];
      el.classList.toggle("is-hot", id === hovered);
      el.classList.toggle("is-sel", sel !== null && id === String(sel));
    }
  };

  const pct = (v: number) => `${fmtNum(v * 100, 0)}%`;

  /* The street */

  /** Where each pin hangs relative to its roof, in scene units: above, up-right, up-left and (the last one) below the slab, so pins sit in empty space and never cover a roof. */
  const OFFSETS: [number, number][] = [[0, -14], [74, -62], [-74, -62], [0, 148]];

  function drawStreet(): void {
    const [x, y, w, h0] = street.viewBox;
    const h = h0 + 90; // room under the slab for the last pin
    const at = (i: number): [number, number] => {
      const [ax, ay] = street.anchors[i] as [number, number];
      const [dx, dy] = OFFSETS[i] as [number, number];
      return [ax + dx, ay + dy];
    };
    const below = (i: number) => i === 3;
    const leaders = data
      .map((_, i) => {
        if (below(i)) return "";
        const [ax, ay] = street.anchors[i] as [number, number];
        const [px, py] = at(i);
        return `<g class="leader" data-ring="${data[i]?.id}"><line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}"/><circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="3.5"/></g>`;
      })
      .join("");
    canvas.className = "sv-canvas";
    canvas.style.aspectRatio = `${w.toFixed(0)} / ${h.toFixed(0)}`;
    canvas.dataset["view"] = "street";
    canvas.innerHTML = `<svg viewBox="${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" role="img" aria-label="Isometric illustration of four fresh-food stores on one street">${street.svg}${leaders}</svg>
      <div class="sv-pins">${data
        .map((s, i) => {
          const [px, py] = at(i);
          const lw = lessWaste(s);
          return `<button type="button" class="pin${below(i) ? " below" : ""}" data-store="${s.id}" style="left:${(((px - x) / w) * 100).toFixed(2)}%;top:${(((py - y) / h) * 100).toFixed(2)}%;--i:${i}" aria-pressed="${s.id === sel}" aria-label="${esc(`${s.label}: order ${s.packs} packs tomorrow${lw ? `, ${lw} (${lessWasteExact(s)})` : ""}. Open details`)}"><span class="pin-in"><span class="pin-name">${esc(s.label)}</span><b class="pin-main num">${fmtInt(s.packs)}<small> packs</small></b>${lw ? `<span class="trend good" title="${esc(lessWasteExact(s))} less waste in the replay">${esc(lw)}</span>` : ""}</span></button>`;
        })
        .join("")}</div>`;
    legend.innerHTML = "";
    mark();
  }

  /* Inside a store */

  function drawRoom(s: StoreData): void {
    const groups = groupsOf(s);
    const vals = groups.map((g) => g.empty);
    const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
    const specs = groups.map((g) => ({ key: g.key, heat: hi > lo ? (g.empty - lo) / (hi - lo) : 0.5, color: heatColor(hi > lo ? (g.empty - lo) / (hi - lo) : 0.5) }));
    const room = roomScene(specs, groups.length <= 9 ? 3 : 4);
    const [x, y, w, h] = room.viewBox;
    canvas.className = "sv-canvas";
    canvas.style.aspectRatio = `${w.toFixed(0)} / ${h.toFixed(0)}`;
    canvas.dataset["view"] = "inside";
    canvas.innerHTML = `<svg viewBox="${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" role="img" aria-label="Isometric fresh department of ${esc(s.label)} with one shelf per category group">${room.svg}</svg>
      <div class="sv-pins">${groups
        .map((g, i) => {
          const [ax, ay] = room.anchors[i] as [number, number];
          return `<button type="button" class="sh-label" data-shelf="${g.key}" style="left:${(((ax - x) / w) * 100).toFixed(2)}%;top:${(((ay - y) / h) * 100).toFixed(2)}%" aria-pressed="${g.key === shelf}" aria-label="${esc(`${g.label}: ${g.items.length} items, empty-shelf hour on ${pct(g.empty)} of item-days`)}"><span class="sh-cat">${groupGlyph(g.cat1, 16)}${esc(g.label)}</span><b class="num">${pct(g.empty)}</b></button>`;
        })
        .join("")}</div>`;
    legend.innerHTML = `<span class="lg-bar" style="background:linear-gradient(90deg,${heatColor(0)},${heatColor(0.5)},${heatColor(1)})"></span><span>Greener: shelves rarely empty. Redder: often empty.</span>`;
  }

  /* The panel */

  function panelDefault(): string {
    return `<div class="sv-ph"><div><h3>All four stores</h3></div></div>
      <div class="kpis">
        ${kpi("truck", "To order tomorrow", `${fmtInt(totals.packs)} packs`, "")}
        ${kpi("emptyshelf", "Empty shelves", `about ${Math.round(avgEmpty * 10)} in 10`, tenIcons(Math.round(avgEmpty * 10), "emptyshelf"))}
      </div>`;
  }

  function actions(s: StoreData, withOpen: boolean): string {
    return `<div class="sv-actions">
        <a class="btn primary" href="${hrefFor("orders", { store: String(s.id) })}">${icon("basket", 16)}See this store's order</a>
        ${withOpen ? `<button type="button" class="btn" data-act="inside">${icon("shelf", 16)}Open store</button>` : ""}
        <button type="button" class="btn ghost" data-act="ask">${icon("chat", 16)}Ask the assistant</button>
      </div>`;
  }

  function panelStore(s: StoreData): string {
    const n = binnedOutOfTen(s);
    const waste =
      n !== null
        ? `<div class="crate-rows"><div class="crate-line"><span>Old rules</span>${crateRow(10, 10, "saved", 20)}</div><div class="crate-line new"><span>New rule</span>${crateRow(10, n, "saved", 20)}</div></div>`
        : "";
    return `<div class="sv-ph"><div><span class="muted">${fmtInt(s.nItems)} items</span><h3>${esc(s.label)}</h3></div><button type="button" class="btn sm ghost icon" data-act="close" aria-label="Close the store panel">${icon("back", 16)}</button></div>
      <div class="kpis">
        ${kpi("truck", "To order tomorrow", `${fmtInt(s.packs)} packs`, "")}
        ${waste ? kpi("trash", "Waste", lessWaste(s) ?? "", waste) : ""}
        ${s.fill !== null ? kpi("full", "Demand served", `${fmtNum(s.fill, 0)}%`, shelfGauge(s.fill)) : ""}
        ${kpi("emptyshelf", "Empty shelves", `about ${Math.round(s.emptyShare * 10)} in 10`, tenIcons(Math.round(s.emptyShare * 10), "emptyshelf"))}
      </div>
      ${actions(s, true)}`;
  }

  function panelInside(s: StoreData): string {
    const g = groupsOf(s).find((x) => x.key === shelf);
    const head = `<div class="sv-ph"><div><span class="muted">Inside ${esc(s.label)}</span><h3>${g ? `<span class="grp-tag">${groupGlyph(g.cat1, 24)}${esc(g.label)}</span>` : "Pick a shelf"}</h3></div><button type="button" class="btn sm ghost" data-act="outside">${icon("back", 16)}All stores</button></div>`;
    if (!g) return `${head}${actions(s, false)}`;
    const orderBy = new Map(s.orders.items.map((r) => [r.series_id, r]));
    const items = [...g.items].sort((a, b) => b.mean_demand - a.mean_demand).slice(0, 3);
    return `${head}<div class="kpis">
        ${kpi("emptyshelf", "Empty shelves", `about ${Math.round(g.empty * 10)} in 10`, tenIcons(Math.round(g.empty * 10), "emptyshelf"))}
      </div>
      <ul class="sv-items">${items
        .map((r) => {
          const o = orderBy.get(r.series_id);
          return `<li><a href="${hrefFor("orders", { store: String(s.id), series: String(r.series_id) })}"><b>${groupGlyph(r.cat1, 16)} Item ${r.product_id}</b><span>${o ? `${fmtInt(o.packs)} pack${o.packs === 1 ? "" : "s"}` : ""}</span></a></li>`;
        })
        .join("")}</ul>
      ${actions(s, false)}`;
  }

  function drawPanel(): void {
    const s = sel === null ? null : (byId.get(sel) ?? null);
    panel.innerHTML = !s ? panelDefault() : inside ? panelInside(s) : panelStore(s);
    // Phones: the panel is a bottom sheet. Inside a store it opens only for a selected shelf, so the shelves stay visible.
    const open = s !== null && (!inside || shelf !== null);
    panel.classList.toggle("is-open", open);
    scrim.hidden = !open;
    bar.innerHTML = inside && s ? `<button type="button" class="btn sm" data-act="outside">${icon("back", 16)}All stores</button><span><b>${esc(s.label)}</b> · fresh department</span>` : "";
    panel.setAttribute("aria-hidden", String(!open && window.matchMedia("(max-width: 720px)").matches));
  }

  /* State changes */

  function select(id: number | null, focusPin = false): void {
    sel = id;
    if (id === null) (inside = false), (shelf = null);
    if (inside && id !== null) drawRoom(byId.get(id) as StoreData);
    else if (canvas.dataset["view"] !== "street") drawStreet();
    sync();
    drawPanel();
    if (id === null && focusPin) canvas.querySelector<HTMLElement>(".pin[aria-pressed='true']")?.focus();
    for (const p of canvas.querySelectorAll<HTMLElement>(".pin")) p.setAttribute("aria-pressed", String(p.dataset["store"] === String(id)));
    mark();
  }
  function setInside(on: boolean): void {
    inside = on;
    shelf = null;
    const s = sel === null ? null : byId.get(sel);
    if (on && s) drawRoom(s);
    else drawStreet();
    sync();
    drawPanel();
    legend.hidden = false;
  }

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>("[data-act]")?.dataset["act"];
    if (act === "close") return select(null, true);
    if (act === "inside") return setInside(true);
    if (act === "outside") return setInside(false);
    if (act === "ask") {
      const s = sel === null ? null : byId.get(sel);
      if (s) {
        prefillAgent(question(s));
        go("overview", { store: String(s.id), view: inside ? "inside" : undefined, agent: "1" });
      }
      return;
    }
    if (t.closest("#sv-scrim")) {
      if (!inside) return select(null);
      shelf = null;
      for (const g of canvas.querySelectorAll<SVGElement>(".shelf")) g.classList.remove("on");
      for (const b of canvas.querySelectorAll<HTMLElement>(".sh-label")) b.setAttribute("aria-pressed", "false");
      return drawPanel();
    }
    const shelfEl = t.closest<HTMLElement>("[data-shelf]");
    if (shelfEl && inside) {
      shelf = shelf === shelfEl.dataset["shelf"] ? null : (shelfEl.dataset["shelf"] ?? null);
      for (const b of canvas.querySelectorAll<HTMLElement>(".sh-label")) b.setAttribute("aria-pressed", String(b.dataset["shelf"] === shelf));
      for (const g of canvas.querySelectorAll<SVGElement>(".shelf")) g.classList.toggle("on", g.dataset["shelf"] === shelf);
      return drawPanel();
    }
    const st = t.closest<HTMLElement>("[data-store]");
    if (st && canvas.dataset["view"] === "street") select(sel === Number(st.dataset["store"]) ? null : Number(st.dataset["store"]));
  });

  // Hover or keyboard focus on a pin lights up its building, and the other way round.
  const hot = (id: string | null) => {
    hovered = id;
    mark();
  };
  canvas.addEventListener("pointerover", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-store]");
    hot(el?.dataset["store"] ?? null);
  });
  canvas.addEventListener("pointerleave", () => hot(null));
  canvas.addEventListener("focusin", (e) => hot((e.target as HTMLElement).closest<HTMLElement>("[data-store]")?.dataset["store"] ?? null));
  canvas.addEventListener("focusout", () => hot(null));
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sel !== null) {
      e.stopPropagation();
      select(null, true);
    }
  });
  window.matchMedia("(max-width: 720px)").addEventListener("change", drawPanel);
  if (prefersReducedMotion()) root.classList.add("calm");

  if (inside && sel !== null) drawRoom(byId.get(sel) as StoreData);
  else drawStreet();
  sync();
  drawPanel();
}
