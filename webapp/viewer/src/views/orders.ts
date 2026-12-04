import type { AppContext, View } from "../app";
import type { ReadyApi } from "../api";
import { getOrderExplain, getOrders } from "../api";
import { journeyHtml } from "../journey";
import { legendHtml, mountPlot } from "../charts";
import type { Layer } from "../charts";
import { CLOSE, FORMULA_NOTE, esc, fmtInt, fmtNum, fmtShare, prefersReducedMotion, q } from "../domain";
import { term } from "../glossary";
import { isBiz } from "../mode";
import type { DemandCuts } from "../plain";
import { PLAIN_MONEY, badgeHtml, bizHead, demandCuts, haveSellOrderHtml, how, means, orderBadge, orderWhy, orderWhyLong } from "../plain";
import type { Route } from "../router";
import { replaceParams } from "../router";
import type { OrderExplanation, OrderRow, Orders } from "../types";
import { errorBox, fixtureNote, loadCatalogue, numParam, onSegment, segmented, seriesMeta, skeleton, tilesHtml, withApi } from "../ui";

type SortKey = "label" | "store_id" | "ip" | "median_demand" | "order_units" | "packs" | "cap_binds" | "expected_profit";
const COLS: { key: SortKey; label: string; num: boolean }[] = [
  { key: "label", label: "Series", num: false },
  { key: "ip", label: "On hand + due", num: true },
  { key: "median_demand", label: "Median demand", num: true },
  { key: "order_units", label: "Order, units", num: true },
  { key: "packs", label: "Packs", num: true },
  { key: "cap_binds", label: "Shelf cap", num: false },
  { key: "expected_profit", label: "Exp. profit", num: true },
];
const BIZ_COLS: { key: SortKey | "why"; label: string; num: boolean }[] = [
  { key: "label", label: "Item", num: false },
  { key: "packs", label: "Order (packs)", num: true },
  { key: "order_units", label: "Order (units)", num: true },
  { key: "why", label: "Why", num: false },
];
const LEVEL_SHOW = [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95];

export async function createOrders(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page or">${skeleton(2)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;
  let onRouteChange: ((r: Route) => void) | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const params = pending?.params ?? new URLSearchParams();
    const { stores, series } = await loadCatalogue(api);
    const biz = isBiz();
    const cuts: DemandCuts = demandCuts(series);
    const seriesById = new Map(series.map((s) => [s.series_id, s]));
    let store: number | null = numParam(params, "store");
    let sort: { key: SortKey; desc: boolean } = { key: "order_units", desc: true };
    let data: Orders = await getOrders(api, { origin: 80, store_id: store ?? undefined, limit: 1000 });
    const e = data.economics;

    const kvHtml = `<div class="kv" role="list" aria-label="Order economics">
          <div><dt>Price / cost</dt><dd>${fmtNum(e.price, 2)} / ${fmtNum(e.cost, 2)}</dd></div>
          <div><dt>Underage cost C<sub>u</sub></dt><dd>${fmtNum(e.underage_cost, 2)}</dd></div>
          <div><dt>Overage cost C<sub>o</sub></dt><dd>${fmtNum(e.overage_cost, 2)}</dd></div>
          <div><dt>Critical ratio, one period</dt><dd>${fmtNum(e.single_period_critical_ratio, 3)}</dd></div>
          <div><dt>${term("shelf life", "Shelf life")}</dt><dd>${e.shelf_life_days} days</dd></div>
          <div><dt>Lead time / review</dt><dd>${e.lead_time_days} / ${e.review_period_days} day</dd></div>
          <div><dt>Shoppers lost on a stockout</dt><dd>${fmtShare(e.switch_prob, 0)}</dd></div>
          <div><dt>Salvage</dt><dd>${fmtNum(e.salvage, 2)}</dd></div>
        </div>`;
    const noteHtml = `<p class="note">All assumed: the extract has no costs, packs or shelf lives. Money is in ${FORMULA_NOTE}. C<sub>u</sub> is the unit margin plus a stockout penalty: the assumed share of shoppers lost on a stockout (switch probability) times one unit margin of future business. C<sub>o</sub> is the cost of a unit written off.</p>`;
    const bizHeadHtml = bizHead(`Tomorrow's order · placed on ${data.dt}`, `<span id="or-h1"></span>`, `One order for every item, in whole packs (${term("case pack", "case packs")}) of ${fmtNum(e.pack_units, 0)}, delivered the next day. Open any row to see why the order is what it is.`);
    const assumeHtml = `<section class="sec panel plain-assume"><h3>What we assumed</h3>
        <p>Each item sells for ${fmtNum(e.price, 2)} and costs ${fmtNum(e.cost, 2)}. ${fmtShare(e.switch_prob, 0)} of shoppers who find an empty shelf buy elsewhere instead. Items last ${e.shelf_life_days} days (${term("shelf life")}), an order arrives ${e.lead_time_days} day after it is placed (${term("lead time")}), and shelf space holds about ${fmtNum(e.shelf_capacity_days, 1)} days of sales.</p>
        <p class="note">The data has no real costs, pack sizes or shelf lives, so these are stated assumptions. ${PLAIN_MONEY.charAt(0).toUpperCase() + PLAIN_MONEY.slice(1)}. Items are labelled Store · SKU (product code) · category because the data has no product names.</p></section>`;
    page.innerHTML = `
      ${
        biz
          ? bizHeadHtml
          : `<div class="page-head"><span class="eyebrow">Orders · today is day ${data.origin} (${esc(data.dt)})</span><h1>What to order today</h1>
        <p>One order per series, in whole ${term("case pack", "packs")} of ${fmtNum(e.pack_units, 0)}, capped by ${fmtNum(e.shelf_capacity_days, 1)} days of shelf space. Open any row to see why the order is what it is.</p></div>`
      }
      <div id="or-fixture"></div>
      <div id="or-tiles"></div>
      ${biz ? `<div id="or-means"></div>${assumeHtml}` : `<section class="sec panel">${kvHtml}${noteHtml}</section>`}
      <section class="sec">
        <div class="toolbar">${segmented("store", [{ value: "", label: "All stores" }, ...stores.map((s) => ({ value: String(s.store_id), label: s.label }))], store === null ? "" : String(store), "Store")}<span class="grow"></span><span class="muted num" id="or-count" style="font-size:var(--fs-xs)"></span></div>
        <div class="table-wrap dt" id="or-table"></div>
      </section>
      ${biz ? how(`<section class="sec panel">${kvHtml}${noteHtml}</section>`) : ""}`;

    const tiles = () => {
      const t = data.totals;
      q(page, "#or-fixture").innerHTML = fixtureNote(data);
      if (biz) {
        q(page, "#or-h1").textContent = `Order ${fmtInt(t.total_packs)} packs (${fmtInt(t.total_units_ordered)} units) across ${fmtInt(t.n_series)} items${store !== null ? ` in S${store}` : ""}`;
        q(page, "#or-tiles").innerHTML = tilesHtml(
          [
            { label: "Order tomorrow", value: `${fmtInt(t.total_packs)} packs`, sub: `${fmtInt(t.total_units_ordered)} units of product across ${fmtInt(t.n_series)} items`, tone: "accent" },
            { label: "Expected profit from this order", value: fmtNum(t.expected_profit, 0), sub: PLAIN_MONEY, tone: "good" },
            { label: "Limited by shelf space", value: `${fmtShare(t.series_capped_share)} of items`, sub: `${fmtShare(t.series_zero_order_share)} of items need no order today (skip today)` },
          ],
          "biz-tiles",
        );
        q(page, "#or-means").innerHTML = means(`<p>Each row is one item: how many packs to order and the reason in a sentence. <b>Shelf full</b> means shelf space, not demand, limits the order. <b>Skip today</b> means a whole pack would not pay off for that item.</p><p>Nothing here is a forecast of a guaranteed result: it is what the rule recommends from today's stock and recent sales.</p>`);
        return;
      }
      q(page, "#or-tiles").innerHTML = tilesHtml([
        { label: "Units to order", value: fmtInt(t.total_units_ordered), sub: `${fmtInt(t.n_series)} series${store !== null ? ` in S${store}` : ""}`, tone: "accent" },
        { label: "Packs", value: fmtInt(t.total_packs), sub: `of ${fmtNum(e.pack_units, 0)} units` },
        { label: "Expected profit", value: fmtNum(t.expected_profit, 0), sub: FORMULA_NOTE },
        { label: "Shelf cap binds", value: fmtShare(t.series_capped_share), sub: "of series" },
        { label: "Order nothing", value: fmtShare(t.series_zero_order_share), sub: "of series: enough on hand" },
      ]);
    };

    const tableHost = q(page, "#or-table");
    const drawTable = () => {
      const rows = [...data.items].sort((a, b) => {
        const va = a[sort.key];
        const vb = b[sort.key];
        const c = typeof va === "string" && typeof vb === "string" ? va.localeCompare(vb) : Number(va ?? -Infinity) - Number(vb ?? -Infinity);
        return sort.desc ? -c : c;
      });
      const sel = numParam(new URLSearchParams(location.hash.split("?")[1] ?? ""), "series");
      const cols = biz ? BIZ_COLS : COLS;
      tableHost.innerHTML = `<table${biz ? ' class="biz-orders"' : ""}><thead><tr>${cols.map((c) => {
        if (c.key === "why") return `<th scope="col">${esc(c.label)}</th>`;
        const on = sort.key === c.key;
        return `<th scope="col" class="${c.num ? "num" : ""}" aria-sort="${on ? (sort.desc ? "descending" : "ascending") : "none"}"><button type="button" class="sort" data-sort="${c.key}">${esc(c.label)}<i aria-hidden="true">${on ? (sort.desc ? "↓" : "↑") : ""}</i></button></th>`;
      }).join("")}</tr></thead><tbody>${rows
        .map((r: OrderRow) =>
          biz
            ? `<tr class="click" data-id="${r.series_id}" tabindex="0" aria-selected="${sel === r.series_id}"><td class="lab">${esc(r.label)}</td><td class="num packs"><b>${fmtInt(r.packs)}</b></td><td class="num units">${fmtInt(r.order_units)}</td><td class="why">${badgeHtml(orderBadge(r))}${esc(orderWhy(r, seriesById.get(r.series_id), cuts, e.pack_units))}</td></tr>`
            : `<tr class="click" data-id="${r.series_id}" tabindex="0" aria-selected="${sel === r.series_id}"><td class="lab">${esc(r.label)}</td><td class="num">${fmtNum(r.ip, 1)}</td><td class="num">${fmtNum(r.median_demand, 1)}</td><td class="num"><b>${fmtInt(r.order_units)}</b></td><td class="num">${fmtInt(r.packs)}</td><td>${r.cap_binds ? '<span class="yes">binds</span>' : '<span class="muted">–</span>'}</td><td class="num">${fmtNum(r.expected_profit, 2)}</td></tr>`,
        )
        .join("")}</tbody></table>`;
      q(page, "#or-count").textContent = `${fmtInt(rows.length)} of ${fmtInt(data.totals.n_series)} ${biz ? "items" : "series"} shown · sorted by ${cols.find((c) => c.key === sort.key)?.label.toLowerCase() ?? ""}`;
    };
    tiles();
    drawTable();

    tableHost.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      const s = t.closest<HTMLElement>("[data-sort]")?.dataset["sort"] as SortKey | undefined;
      if (s) {
        sort = { key: s, desc: sort.key === s ? !sort.desc : s !== "label" };
        return drawTable();
      }
      const id = t.closest<HTMLElement>("tr[data-id]")?.dataset["id"];
      if (id) openDrawer(Number(id));
    });
    tableHost.addEventListener("keydown", (ev) => {
      const id = (ev.target as HTMLElement).closest<HTMLElement>("tr[data-id]")?.dataset["id"];
      if (id && (ev.key === "Enter" || ev.key === " ")) (ev.preventDefault(), openDrawer(Number(id)));
    });
    onSegment(page, "store", async (v) => {
      store = v === "" ? null : Number(v);
      sync(null);
      tableHost.style.opacity = "0.55";
      try {
        data = await getOrders(api, { origin: 80, store_id: store ?? undefined, limit: 1000 });
        tiles();
        drawTable();
      } catch (err) {
        tableHost.innerHTML = errorBox("Could not load the orders", err);
      } finally {
        tableHost.style.opacity = "";
      }
    });

    const sync = (series: number | null) => replaceParams("orders", { store: store === null ? undefined : String(store), series: series === null ? undefined : String(series) });

    /* "Why this order" drawer */
    let drawer: HTMLElement | null = null;
    let scrim: HTMLElement | null = null;
    let lastFocus: HTMLElement | null = null;
    const closeDrawer = () => {
      if (!drawer) return;
      const [d, s] = [drawer, scrim];
      drawer = scrim = null;
      const done = () => (d.remove(), s?.remove());
      if (prefersReducedMotion()) done();
      else (d.animate([{ opacity: 1 }, { opacity: 0, transform: window.innerWidth <= 720 ? "translateY(24px)" : "translateX(24px)" }], { duration: 140, easing: "ease-in" }).onfinish = done);
      sync(null);
      for (const tr of tableHost.querySelectorAll("tr[aria-selected]")) tr.setAttribute("aria-selected", "false");
      lastFocus?.focus();
    };
    const openDrawer = (id: number) => {
      lastFocus = document.activeElement as HTMLElement | null;
      sync(id);
      for (const tr of tableHost.querySelectorAll<HTMLElement>("tr[data-id]")) tr.setAttribute("aria-selected", String(tr.dataset["id"] === String(id)));
      if (!drawer) {
        scrim = Object.assign(document.createElement("div"), { className: "drawer-scrim" });
        scrim.addEventListener("click", closeDrawer);
        drawer = document.createElement("aside");
        drawer.className = "drawer";
        drawer.setAttribute("role", "dialog");
        drawer.setAttribute("aria-modal", "true");
        drawer.setAttribute("aria-labelledby", "why-title");
        drawer.addEventListener("keydown", (ev) => ev.key === "Escape" && closeDrawer());
        document.body.append(scrim, drawer);
      }
      const d = drawer;
      d.innerHTML = `<header><div><span class="muted">Why this order · ${biz ? `placed on ${esc(data.dt)}` : `day ${data.origin}`}</span><h2 id="why-title">Loading…</h2></div><button type="button" class="btn sm ghost icon" data-close aria-label="Close">${CLOSE}</button></header><div class="drawer-body">${skeleton(1)}</div>`;
      q(d, "[data-close]").addEventListener("click", closeDrawer);
      q<HTMLButtonElement>(d, "[data-close]").focus();
      void getOrderExplain(api, id, data.origin).then(
        (x) => drawer === d && fillDrawer(d, x, cuts, api),
        (err: unknown) => drawer === d && (q(d, ".drawer-body").innerHTML = errorBox("Could not explain this order", err)),
      );
    };

    onRouteChange = (r) => {
      const sid = numParam(r.params, "series");
      if (sid !== null) openDrawer(sid);
    };
    const initial = numParam(params, "series");
    if (initial !== null) openDrawer(initial);
  }

  return {
    el,
    show(route: Route) {
      if (started) return onRouteChange?.(route);
      started = true;
      pending = route;
      void withApi(ctx, page, "orders", render);
    },
  };
}

function fillDrawer(d: HTMLElement, x: OrderExplanation, cuts: DemandCuts, api: ReadyApi): void {
  const biz = isBiz();
  q(d, "#why-title").textContent = x.series.label;
  const lv = x.levels;
  const idx = LEVEL_SHOW.map((l) => lv.findIndex((v) => Math.abs(v - l) < 1e-6)).filter((i) => i >= 0);
  const qRow = (name: string, arr: number[] | null) => (arr ? `<tr><td class="lab">${name}</td>${idx.map((i) => `<td class="num">${fmtNum(arr[i], 1)}</td>`).join("")}</tr>` : "");
  const lo = x.neighbours[0];
  const hi = x.neighbours[1];
  const body = q(d, ".drawer-body");
  const rest = `
    <div><h3>The order</h3><div class="kv">
      <div><dt>Order</dt><dd>${fmtInt(x.order_units)} <small>units · ${x.packs} packs</small></dd></div>
      <div><dt>On hand + due</dt><dd>${fmtNum(x.ip, 1)}</dd></div>
      <div><dt>Median demand</dt><dd>${fmtNum(x.median_demand, 1)}</dd></div>
      <div><dt>Expected profit</dt><dd>${fmtNum(x.expected_profit, 3)}</dd></div>
    </div></div>
    <div><h3>How it was found</h3><div class="kv">
      <div><dt>C<sub>u</sub> / C<sub>o</sub></dt><dd>${fmtNum(x.cu, 2)} / ${fmtNum(x.co, 2)}</dd></div>
      <div><dt>Critical ratio</dt><dd>${fmtNum(x.critical_ratio, 3)}</dd></div>
      <div><dt>Continuous optimum</dt><dd>${fmtNum(x.q_cont, 1)} <small>units</small></dd></div>
      <div><dt>After shelf cap</dt><dd>${fmtNum(x.q_cont_capped, 1)}</dd></div>
      <div><dt>Shelf cap</dt><dd>${fmtNum(x.cap, 1)} <small>${x.cap_binds ? "binds" : "does not bind"}</small></dd></div>
      <div><dt>Pack</dt><dd>${fmtNum(x.pack, 0)} <small>units</small></dd></div>
    </div>
    <p class="note">The optimum solves C<sub>u</sub>·P(D<sub>h</sub> &gt; x) = C<sub>o</sub>·P(D<sub>w</sub> &lt; x): D<sub>h</sub> is demand until the next delivery can arrive, D<sub>w</sub> is demand within the shelf life. Then the order rounds to the better of the two pack neighbours.</p></div>
    ${lo && hi ? `<div><h3>The two pack neighbours</h3><div class="nbrs">${[lo, hi].map((n) => `<div class="nbr${n.chosen ? " chosen" : ""}">${n.chosen ? '<span class="tag">chosen</span>' : ""}<b>${fmtInt(n.units)} units</b><span>${n.packs} packs · expected profit ${fmtNum(n.expected_profit, 3)}</span></div>`).join("")}</div></div>` : ""}
    <div><h3>Expected profit by order size</h3><div class="plot" id="why-curve"></div>${legendHtml([{ name: "expected profit", color: "#16a34a" }, { name: "pack neighbours", color: "#0f1f17", kind: "dot" }, { name: "continuous optimum", color: "#6366f1", kind: "dash" }, ...(x.cap !== null ? [{ name: "shelf cap", color: "#dc2626", kind: "dash" as const }] : [])])}<p class="note">${FORMULA_NOTE}. The curve is flat near the top, so a pack either side costs little.</p></div>
    ${x.dh_q || x.dw_q ? `<div><h3>Demand quantiles behind it</h3><div class="table-wrap dt"><table><thead><tr><th>Window</th>${idx.map((i) => `<th class="num">p${Math.round((lv[i] ?? 0) * 100)}</th>`).join("")}</tr></thead><tbody>${qRow("D<sub>h</sub> until next delivery", x.dh_q)}${qRow("D<sub>w</sub> within shelf life", x.dw_q)}</tbody></table></div></div>` : ""}`;
  body.innerHTML = biz
    ? `${fixtureNote(x)}
    <div class="reason"><b>${esc(orderWhyLong(x, cuts))}</b><small>Written from the numbers behind this order by a fixed template; no language model.</small></div>
    <div id="why-journey"></div>
    <div><h3>At a glance</h3>${haveSellOrderHtml(x)}</div>
    <div><h3>The order</h3><p style="margin:0;color:var(--text);font-size:var(--fs-md)"><b>${x.packs} pack${x.packs === 1 ? "" : "s"} (${fmtInt(x.order_units)} units of product)</b> of ${fmtNum(x.pack, 0)} per ${term("case pack")}.</p></div>
    ${how(`<div class="series-head" style="margin:0">${seriesMeta(x.series)}</div><div class="reason">${esc(x.reason)}<small>The console's one-sentence reason, built from a template on the numbers below.</small></div>${rest}`)}`
    : `${fixtureNote(x)}
    <div class="series-head" style="margin:0">${seriesMeta(x.series)}</div>
    <div class="reason">${esc(x.reason)}<small>Sentence built from a template on the numbers below; no language model.</small></div>${rest}`;
  if (biz) {
    const host = q(body, "#why-journey");
    void journeyHtml(api, x).then((html) => {
      if (html && host.isConnected) host.innerHTML = html;
      else host.remove();
    });
  }
  const curve = x.curve;
  if (curve) {
    mountPlot(q(body, "#why-curve"), () => {
      const layers: Layer[] = [{ kind: "line", x: curve.units, y: curve.expected_profit, color: "#16a34a", width: 2.2 }];
      if (x.q_cont !== null) layers.push({ kind: "vline", x: x.q_cont, color: "#6366f1", dash: "4 3", label: `optimum ${fmtNum(x.q_cont, 1)}` });
      if (x.cap !== null && x.cap <= Math.max(...curve.units)) layers.push({ kind: "vline", x: x.cap, color: "#dc2626", dash: "2 3", label: "cap" });
      layers.push({ kind: "points", x: x.neighbours.map((n) => n.units), y: x.neighbours.map((n) => n.expected_profit), color: "#0f1f17", r: 5, labels: x.neighbours.map((n) => (n.chosen ? `${n.units} ✓` : `${n.units}`)), titles: x.neighbours.map((n) => `${n.units} units: ${fmtNum(n.expected_profit, 3)}`) });
      return { layers, height: 220, yZero: false, xLabel: "Units ordered", yLabel: "Expected profit", aria: "Expected profit by order size" };
    });
  } else q(body, "#why-curve").innerHTML = `<p class="muted">No curve stored for this series.</p>`;
}
