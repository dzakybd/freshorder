import type { AppContext, View } from "../app";
import type { ReadyApi } from "../api";
import { getStock } from "../api";
import { legendHtml, mountPlot } from "../charts";
import type { Layer } from "../charts";
import { FORMULA_NOTE, esc, fmtInt, fmtNum, fmtPct, q } from "../domain";
import type { Route } from "../router";
import { replaceParams } from "../router";
import type { Stock } from "../types";
import { errorBox, fixtureNote, loadCatalogue, numParam, skeleton, withApi } from "../ui";
import { isBiz } from "../mode";
import { groupTag } from "../viz";
import { stockBizHtml, stockBizPlot } from "./stock-biz";

const WARN = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17v.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const COLORS = { truth: "#0f1f17", book: "#dc2626", filtered: "#16a34a", counted: "#6366f1" };

export async function createStock(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page st">${skeleton(2)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;
  let onRouteChange: ((r: Route) => void) | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const params = pending?.params ?? new URLSearchParams();
    let st: Stock = await getStock(api, numParam(params, "series") ?? undefined);
    const { series } = await loadCatalogue(api);
    const truth = st.modes.find((m) => m.mode === "truth");
    const book = st.modes.find((m) => m.mode === "book");
    const label = (id: number) => series.find((s) => s.series_id === id)?.label ?? `series ${id}`;

    const corruptionPanel = `<div class="panel"><h3>The corruption, as simulated</h3><div class="kv">${Object.entries(st.corruption)
          .map(([k, v]) => `<div><dt>${esc(k.replaceAll("_", " "))}</dt><dd>${typeof v === "boolean" ? (v ? "yes" : "no") : fmtNum(v, Number.isInteger(v) ? 0 : 2)}</dd></div>`)
          .join("")}</div><p class="note">From results/stock_hmm/metrics.json.</p></div>`;
    const biz = isBiz();
    if (biz) page.innerHTML = fixtureNote(st) + stockBizHtml(st, (id) => {
      const r = series.find((s) => s.series_id === id);
      return r ? `Store ${r.store_id} · item ${r.product_id}` : `Item ${id}`;
    });
    else page.innerHTML = `
      <div class="banner synthetic" role="note">${WARN}<div><b>SYNTHETIC</b><p>${esc(st.banner.replace(/^SYNTHETIC:\s*/i, ""))} The filter is given the true loss process, so its result is a best case.</p></div></div>
      <div class="page-head" style="margin-top:var(--s-5)"><span class="eyebrow">Stock reliability</span><h1>What a wrong book stock costs</h1>
        <p>The extract has no stock on hand, so this tab corrupts the replay's stock on purpose: units go missing unrecorded (in a real store: damage, theft, miscounts) while the system's book stock keeps the old number. Orders computed from the wrong stock under-order exactly when the shelf is emptier than the system thinks.</p></div>
      ${fixtureNote(st)}
      <section class="sec grid-main">
        <div class="panel flush"><div style="padding:var(--s-4) var(--s-5) var(--s-2)"><h3>Four ways to know the stock</h3><p class="panel-sub" style="margin:4px 0 0">Policy ${esc(st.policy)}. Profit after switch penalty, ${FORMULA_NOTE}.</p></div>
          <div class="table-wrap dt" style="box-shadow:none;border-radius:0"><table><thead><tr><th>Stock used for ordering</th><th class="num">Fill rate</th><th class="num">Waste</th><th class="num">Profit</th><th class="num">Stock error (MAE)</th></tr></thead><tbody>
          ${st.modes.map((m) => `<tr class="${m.mode === "hmm" ? "hl" : ""}"><td class="lab">${esc(m.label)}</td><td class="num">${fmtPct(m.fill_rate_pct)}</td><td class="num">${fmtPct(m.waste_pct, 2)}</td><td class="num">${fmtInt(m.profit_after_switch_penalty)}</td><td class="num">${fmtNum(m.stock_mae_units, 2)}</td></tr>`).join("")}
          </tbody></table></div>
          ${truth && book ? `<p class="note" style="padding:0 var(--s-5) var(--s-4)">A book stock that is never corrected costs <b>${fmtNum(truth.fill_rate_pct - book.fill_rate_pct, 1)} points</b> of fill rate and <b>${fmtNum(((truth.profit_after_switch_penalty - book.profit_after_switch_penalty) / Math.abs(truth.profit_after_switch_penalty)) * 100, 1)}%</b> of profit against the true stock (differences computed from the rows above).</p>` : ""}
        </div>
        ${corruptionPanel}
      </section>
      <section class="sec panel">
        <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">One series, day by day</h3><p>The true stock, what the book says, what the filter believes, and the periodic counts it learns from.</p></div>
          ${st.series_ids.length > 1 ? `<label class="muted" style="font-size:var(--fs-xs);font-weight:600">Series <select id="st-series">${st.series_ids.map((id) => `<option value="${id}">${esc(label(id))}</option>`).join("")}</select></label>` : ""}</div>
        <div class="series-head" id="st-meta"></div>
        <div class="plot" id="st-trace" style="margin-top:var(--s-3)"></div>
        ${legendHtml([{ name: "true stock (simulated)", color: COLORS.truth }, { name: "book stock", color: COLORS.book, kind: "dash" }, { name: "filtered (HMM)", color: COLORS.filtered }, { name: "count", color: COLORS.counted, kind: "dot" }])}
      </section>`;

    const traceHost = q(page, "#st-trace");
    const meta = () => (q(page, "#st-meta").innerHTML = st.trace ? (biz ? groupTag(st.trace.series.cat1) : `<h3>${esc(st.trace.series.label)}</h3><span class="pill warn">synthetic stock</span>`) : "");
    const redraw = mountPlot(traceHost, () => {
      if (biz) return stockBizPlot(st);
      const t = st.trace;
      if (!t) return null;
      const xs = t.points.map((p) => p.day);
      const layers: Layer[] = [
        { kind: "line", x: xs, y: t.points.map((p) => p.book_stock), color: COLORS.book, width: 1.8, dash: "5 3" },
        { kind: "line", x: xs, y: t.points.map((p) => p.true_stock), color: COLORS.truth, width: 2 },
        { kind: "line", x: xs, y: t.points.map((p) => p.filtered_stock), color: COLORS.filtered, width: 2.2 },
        { kind: "points", x: xs, y: t.points.map((p) => p.counted_stock), color: COLORS.counted, r: 4, titles: t.points.map((p) => `day ${p.day}: counted ${fmtNum(p.counted_stock, 1)}`) },
      ];
      return { layers, height: 280, xLabel: "Day", yLabel: "Units on hand", aria: "True, book, filtered and counted stock for one series" };
    });
    meta();
    const sel = page.querySelector<HTMLSelectElement>("#st-series");
    if (sel && st.trace) sel.value = String(st.trace.series.series_id);
    const load = async (id: number) => {
      try {
        st = await getStock(api, id);
        replaceParams("stock", { series: String(id) });
        meta();
        redraw();
      } catch (err) {
        traceHost.innerHTML = errorBox("Could not load the trace", err);
      }
    };
    sel?.addEventListener("change", () => void load(Number(sel.value)));
    onRouteChange = (r) => {
      const id = numParam(r.params, "series");
      if (id !== null && id !== st.trace?.series.series_id) void load(id);
    };
  }

  return {
    el,
    show(route: Route) {
      if (started) return onRouteChange?.(route);
      started = true;
      pending = route;
      void withApi(ctx, page, "stock", render);
    },
  };
}
