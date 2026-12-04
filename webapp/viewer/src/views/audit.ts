import type { AppContext, View } from "../app";
import type { ReadyApi } from "../api";
import { getAudit, getSeriesDays } from "../api";
import { OOS_RAMP, legendHtml, mountHeatmap, mountPlot, scaleLegend } from "../charts";
import type { Layer } from "../charts";
import { dayToDate, esc, fmtInt, fmtNum, fmtShare, q } from "../domain";
import { term } from "../glossary";
import { isBiz } from "../mode";
import { bizHead, how, means, takeaway } from "../plain";
import type { Route } from "../router";
import { replaceParams } from "../router";
import type { Audit, SbClass, SeriesDays } from "../types";
import { errorBox, fixtureNote, mountSeriesPicker, numParam, onSegment, segmented, seriesMeta, skeleton, tilesHtml, withApi } from "../ui";
import type { SeriesPicker } from "../ui";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const dayLabel = (i: number): string => new Date(`${dayToDate(i)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const CLASS_ORDER: SbClass[] = ["smooth", "erratic", "lumpy", "intermittent"];
type DemandView = "both" | "observed" | "recovered";

export async function createAudit(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page au">${skeleton(3)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;
  let picker: SeriesPicker | null = null;
  let onRouteChange: ((r: Route) => void) | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const au: Audit = await getAudit(api);
    const m = au.metrics;
    const so = m.stockout;
    const z = m.zeros;
    const cens = m.censoring;
    const classes = m.intermittency.classes;
    const nSeries = m.n_series;
    const un = au.uncensor;
    const pv = au.provenance;
    const params = pending?.params ?? new URLSearchParams();
    let store = numParam(params, "store") ?? au.heatmaps[0]?.store_id ?? pv.store_ids[0] ?? 0;
    const uplift = num(un.real_data["uplift_total_pct"]);

    const biz = isBiz();
    const anySt = num(so["series_days_with_any_oos_hour_share"]);
    const casesTable = (keys: readonly ("naive" | "pooled_profile" | "series_profile")[], plain: boolean) =>
      `<div class="table-wrap dt"><table><thead><tr><th>${plain ? "How demand is estimated" : "Method"}</th><th class="num">${plain ? "Average miss" : "WAPE"}</th>${plain ? "" : '<th class="num">Bias</th>'}</tr></thead><tbody>
            ${keys.map((k) => `<tr class="${k === "series_profile" ? "hl" : ""}"><td class="lab">${(plain ? { naive: "Sales as recorded (no recovery)", pooled_profile: "Pooled hourly profile", series_profile: "Our recovery method (used)" } : { naive: "Sales as recorded", pooled_profile: "Pooled hourly profile", series_profile: "Series hourly profile (used)" })[k]}</td><td class="num">${fmtShare(un.censored_cases[k].wape)}</td>${plain ? "" : `<td class="num">${fmtShare(un.censored_cases[k].bias)}</td>`}</tr>`).join("")}
          </tbody></table></div>`;
    const statPanels = `<section class="sec grid-3">
        <div class="panel"><h3>Stockout days sell more, not less</h3>
          <div class="big-ratio">${fmtNum(cens.mean_sale_oos_days_vs_clean_days, 2)}<small>×</small></div>
          <p class="panel-sub" style="margin-top:var(--s-2)">Mean sales on days with a stockout hour, relative to clean days. Busy days run out: a stockout flags high demand while hiding part of it. ${fmtShare(cens.share_of_sales_on_days_with_any_oos)} of all sales happened on such days.</p>
          <p class="note">${esc(cens.note)}</p></div>
        <div class="panel"><h3>Zero-sale days are rare</h3>
          <div class="big-ratio">${fmtShare(num(z["zero_sale_days_share"]))}</div>
          <p class="panel-sub" style="margin-top:var(--s-2)">of series-days sold nothing, and ${fmtShare(num(z["zero_days_with_stockout_hours_share"]))} of those had stockout hours. Intermittency is not the problem here.</p></div>
        <div class="panel"><h3>Demand classes (Syntetos–Boylan)</h3>
          <div class="bars">${CLASS_ORDER.map((c) => {
            const n = classes[c] ?? 0;
            return `<div class="row"><span>${c}</span><i style="width:${Math.max(0.5, (n / nSeries) * 100)}%"></i><span>${fmtInt(n)}</span></div>`;
          }).join("")}</div>
          <p class="note">Of ${fmtInt(nSeries)} series. Cuts: ADI ${fmtNum(num(m.intermittency["adi_cut"]), 2)}, CV² ${fmtNum(num(m.intermittency["cv2_cut"]), 2)}.</p></div>
      </section>`;
    const missingList = `<ul class="missing">${au.missing.map((x) => `<li><span class="${x.in_data ? "mark-yes" : "mark-no"}" aria-label="${x.in_data ? "in the data" : "not in the data"}">${x.in_data ? "✓" : "✕"}</span><div><b>${esc(x.item)}</b><br><span>${esc(x.how_handled)}</span></div></li>`).join("")}</ul>`;
    const upliftNote = `${uplift === null ? "–" : `${fmtNum(uplift, 1)}%`}`;

    const bizPage = `
      ${bizHead("Hidden lost sales", `Sales hide demand: ${fmtShare(anySt)} of item-days had at least one hour with an empty shelf`, `The data records what sold, hour by hour, and flags every hour a shelf was empty. When a shelf is empty, customers still come but nothing is recorded. Ordering from sales alone teaches the system to under-order.`)}
      ${fixtureNote(au)}
      ${tilesHtml(
        [
          { label: "Item-days with an empty-shelf hour", value: fmtShare(anySt), sub: "an item-day is one item, in one store, on one day", tone: "bad" },
          { label: "Daytime hours with the shelf empty", value: fmtShare(num(so["oos_hours_share_of_6_22_hours"])), sub: `of item-hours between 06:00 and 22:00 were ${term("stockout", "out of stock")}`, tone: "bad" },
          { label: "Items with a fully empty day", value: fmtShare(num(so["series_with_any_full_day_oos_share"])), sub: "had at least one day with an empty shelf all day", tone: "bad" },
        ],
        "biz-tiles",
      )}
      ${means(`<ul><li>Days when an item ran out sold <b>${fmtNum(cens.mean_sale_oos_days_vs_clean_days, 2)}×</b> as much as other days: busy days are the ones that run out, so a sold-out day understates demand.</li><li>Ordering from sales alone under-orders the items customers want most, so the shelf runs empty again.</li><li>We estimate the hidden demand and order from that instead.</li></ul>`)}

      <section class="sec panel">
        <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">When shelves ran empty (darker = more empty shelves)</h3><p>Each column is a day and each row an hour. The colour is the share of this store's items with an empty shelf. Hours outside 06:00 to 22:00 also carry flags; the analysis leaves them out.</p></div>
          ${segmented("store", au.heatmaps.map((h) => ({ value: String(h.store_id), label: `S${h.store_id}` })), String(store), "Store")}</div>
        <div id="au-heat-take"></div>
        <div class="heat" id="au-heat"></div>
        ${scaleLegend(OOS_RAMP, "0%", "100%", "Share of items with an empty shelf")}
      </section>

      <section class="sec panel">
        <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">One item: what sold against what customers likely wanted</h3><p>The estimate fills each empty-shelf hour using the item's usual pattern across the hours it was in stock. Days with too few in-stock hours to trust that are marked as less certain.</p></div>
          ${segmented("dview", [{ value: "both", label: "Both" }, { value: "observed", label: "What sold" }, { value: "recovered", label: "Estimated demand" }], "both", "Demand view")}</div>
        <div id="au-picker"></div>
        <div class="series-head" id="au-meta"></div>
        <div id="au-take" style="margin-top:var(--s-3)"></div>
        <div class="plot" id="au-series"></div>
        <div id="au-series-legend"></div>
      </section>

      <section class="sec grid-2">
        <div class="panel"><h3>Can we recover the hidden demand? We tested it.</h3>
          <p class="panel-sub">We took ${fmtInt(un.n_cases)} cases where no shelf was empty, hid some sales on purpose, and checked how close each method got to what really sold.</p>
          ${casesTable(["naive", "series_profile"], true)}
          <p class="note">Average miss: how far off the estimate is, as a share of what really sold. On the real data, the estimated demand is <b>${upliftNote}</b> higher than recorded sales. It is an estimate, not an observation.</p></div>
        <div class="panel"><h3>What we had to assume</h3>
          <p class="panel-sub">The data does not include these, so the console uses stated assumptions and tests them in the what-if results.</p>
          ${missingList}</div>
      </section>
      ${how(`${statPanels}<section class="sec panel"><h3>Recovery test, all methods</h3>${casesTable(["naive", "pooled_profile", "series_profile"], false)}</section>`)}`;

    const analystPage = `
      <div class="page-head"><span class="eyebrow">Data audit · the trap</span><h1>Sales are not demand</h1>
        <p>The extract records what sold, hour by hour, with a flag for each hour the shelf was empty. When the shelf is empty, demand still arrives and goes unrecorded. Read naively, the history teaches an ordering model to under-order.</p>
        <div class="prov"><span class="pill public">Public data: ${esc(pv.dataset)} · ${esc(pv.license.toUpperCase())}</span><span class="pill num">${fmtInt(pv.n_series)} series · ${fmtInt(pv.n_series_days)} series-days · ${pv.n_days} days</span><span class="pill num">${pv.first_date} → ${pv.last_date}</span></div>
      </div>
      ${fixtureNote(au)}
      <div class="claim" role="group" aria-label="Headline stockout figures">
        <div><b>${fmtShare(num(so["series_days_with_any_oos_hour_share"]))}</b><span>of series-days had at least one ${term("stockout")} hour</span></div>
        <div><b>${fmtShare(num(so["oos_hours_share_of_6_22_hours"]))}</b><span>of store hours (06–22) were out of stock</span></div>
        <div><b>${fmtShare(num(so["series_with_any_full_day_oos_share"]))}</b><span>of series had at least one fully out-of-stock day</span></div>
      </div>

      ${statPanels}

      <section class="sec panel">
        <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">When the shelves were empty</h3><p>Share of the store's series out of stock, for each hour of each day. Night hours (outside 06–22) carry flags too; the method excludes them.</p></div>
          ${segmented("store", au.heatmaps.map((h) => ({ value: String(h.store_id), label: `S${h.store_id}` })), String(store), "Store")}</div>
        <div class="heat" id="au-heat"></div>
        ${scaleLegend(OOS_RAMP, "0%", "100%", "Series out of stock")}
      </section>

      <section class="sec panel">
        <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">One series: observed sales against recovered demand</h3><p>Recovered demand fills each stockout hour with the series' in-stock-hour profile. Days where too few hours were in stock to trust that are marked low confidence.</p></div>
          ${segmented("dview", [{ value: "both", label: "Both" }, { value: "observed", label: "Observed" }, { value: "recovered", label: "Recovered" }], "both", "Demand view")}</div>
        <div id="au-picker"></div>
        <div class="series-head" id="au-meta"></div>
        <div class="plot" id="au-series" style="margin-top:var(--s-3)"></div>
        <div id="au-series-legend"></div>
      </section>

      <section class="sec grid-2">
        <div class="panel"><h3>Does recovery work? A test with known answers</h3>
          <p class="panel-sub">Clean days with stockouts imposed on purpose (${fmtInt(un.n_cases)} cases), then recovered and compared with the sales that really happened.</p>
          ${casesTable(["naive", "pooled_profile", "series_profile"], false)}
          <p class="note">On the real data, recovery adds <b>${uplift === null ? "–" : `${fmtNum(uplift, 1)}%`}</b> to total units${num(un.real_data["uplift_on_stockout_days_pct"]) !== null ? ` (${fmtNum(num(un.real_data["uplift_on_stockout_days_pct"]), 1)}% on stockout days)` : ""}. Recovered demand is a model, not observed demand.</p></div>
        <div class="panel"><h3>What the extract does not contain</h3>
          <p class="panel-sub">Every gap is an assumption in the console, stated and swept in the replay.</p>
          ${missingList}</div>
      </section>`;
    page.innerHTML = biz ? bizPage : analystPage;

    // Heatmap
    const heatHost = q(page, "#au-heat");
    const redrawHeat = mountHeatmap(heatHost, () => {
      const h = au.heatmaps.find((x) => x.store_id === store) ?? au.heatmaps[0];
      if (!h) return null;
      // rows = hours (0..23), columns = days
      const days = h.oos_share.length;
      const values = Array.from({ length: 24 }, (_, hr) => h.oos_share.map((d) => d[hr] ?? null));
      return {
        values,
        rowLabels: Array.from({ length: 24 }, (_, i) => (biz ? `${String(i).padStart(2, "0")}:00` : `${String(i).padStart(2, "0")}h`)),
        colLabels: Array.from({ length: days }, (_, i) => (biz ? dayLabel(i) : `d${i}`)),
        color: (v) => OOS_RAMP(v),
        rowEvery: 3,
        colEvery: heatHost.clientWidth < 600 ? 24 : 10,
        xLabel: biz ? "Date (2024)" : "Day of the extract (day 0 = 2024-03-28)",
        yLabel: biz ? "Hour of day" : "Hour",
        cellTitle: (r, c, v) =>
          biz
            ? `Store ${h.store_id}, ${dayLabel(c)}, ${String(r).padStart(2, "0")}:00: ${v === null ? "no data" : `${Math.round(v * 100)}% of items had an empty shelf`}`
            : `S${h.store_id}, day ${c}, ${String(r).padStart(2, "0")}:00: ${v === null ? "no data" : `${Math.round(v * 100)}% of series out of stock`}`,
        aria: `Stockout share by hour and day, store S${h.store_id}`,
      };
    });
    const heatTake = () => {
      const host = page.querySelector<HTMLElement>("#au-heat-take");
      const h = au.heatmaps.find((x) => x.store_id === store) ?? au.heatmaps[0];
      if (!host || !h || !h.oos_share.length) return;
      let best = 6;
      let bestV = -1;
      for (let hr = 6; hr < 22; hr++) {
        const v = h.oos_share.reduce((acc, d) => acc + (d[hr] ?? 0), 0) / h.oos_share.length;
        if (v > bestV) (best = hr), (bestV = v);
      }
      host.innerHTML = takeaway(`Store S${h.store_id}: shelves are emptiest around ${String(best).padStart(2, "0")}:00, when on average ${fmtShare(bestV, 0)} of items are out of stock. Pale cells are hours with full shelves.`);
    };
    if (biz) heatTake();
    onSegment(page, "store", (v) => {
      store = Number(v);
      if (biz) heatTake();
      replaceParams("audit", { store: String(store), series: picker?.current()?.series_id.toString() });
      redrawHeat();
    });

    // Series inspector
    let dview: DemandView = "both";
    let days: SeriesDays | null = null;
    const plotHost = q(page, "#au-series");
    const metaHost = q(page, "#au-meta");
    const redrawSeries = mountPlot(plotHost, () => {
      if (!days) return null;
      const xs = days.days.map((d) => d.day);
      const layers: Layer[] = [];
      const maxY = Math.max(1, ...days.days.map((d) => Math.max(d.sales, d.demand)));
      // Stockout hours as a strip along the bottom: height ∝ hours out of stock (of 16 store hours).
      layers.push({ kind: "bars", x: xs, y: days.days.map((d) => (d.oos_hours / 16) * maxY * 0.18), color: "rgb(220 38 38 / 0.28)", width: 0.85, titles: days.days.map((d) => `day ${d.day} (${d.dt}): ${d.oos_hours} stockout hours`) });
      if (dview !== "observed") {
        layers.push({ kind: "line", x: xs, y: days.days.map((d) => d.demand), color: "#16a34a", width: 2.2 });
        const low = days.days.filter((d) => d.low_conf);
        layers.push({ kind: "points", x: low.map((d) => d.day), y: low.map((d) => d.demand), color: "#f59e0b", r: 4.5, titles: low.map((d) => `day ${d.day}: low confidence (few in-stock hours)`) });
      }
      if (dview !== "recovered") layers.push({ kind: "line", x: xs, y: days.days.map((d) => d.sales), color: "#334155", width: 1.6, dash: dview === "both" ? "4 3" : "" });
      if (biz) {
        const gap = days.days.reduce((best, d) => (d.oos_hours > best.oos_hours ? d : best), days.days[0]!);
        if (gap.oos_hours > 0) layers.push({ kind: "note", x: gap.day, y: dview === "observed" ? gap.sales : Math.max(gap.demand, gap.sales), text: "Shelf was empty here: real demand was higher than sales", dy: -36, dx: 30 });
      }
      return { layers, height: 280, xLabel: biz ? "Day number (day 0 = 28 Mar 2024)" : "Day", yLabel: biz ? "Units of product per day" : "Units per day", aria: "Observed sales and recovered demand per day" };
    });
    const legend = () => {
      q(page, "#au-series-legend").innerHTML = biz
        ? legendHtml([
            ...(dview !== "recovered" ? [{ name: "what actually sold", color: "#334155", kind: dview === "both" ? ("dash" as const) : ("line" as const) }] : []),
            ...(dview !== "observed" ? [{ name: "estimated real demand", color: "#16a34a" }, { name: "less certain day (few in-stock hours)", color: "#f59e0b", kind: "dot" as const }] : []),
            { name: "hours the shelf was empty (bar height)", color: "rgb(220 38 38 / 0.45)", kind: "bar" },
          ])
        : legendHtml([
        ...(dview !== "recovered" ? [{ name: "observed sales", color: "#334155", kind: dview === "both" ? ("dash" as const) : ("line" as const) }] : []),
        ...(dview !== "observed" ? [{ name: "recovered demand (model)", color: "#16a34a" }, { name: "low-confidence day", color: "#f59e0b", kind: "dot" as const }] : []),
        { name: "stockout hours (bar height, of 16)", color: "rgb(220 38 38 / 0.45)", kind: "bar" },
      ]);
    };
    const loadSeries = async (id: number) => {
      plotHost.classList.add("loading");
      try {
        days = await getSeriesDays(api, id);
        const s = days.series;
        metaHost.innerHTML = `<h3>${esc(s.label)}</h3>${biz ? "" : seriesMeta(s)}${fixtureNote(days)}`;
        let sales = 0;
        let demand = 0;
        for (const d of days.days) (sales += d.sales), (demand += d.demand);
        if (biz) q(page, "#au-take").innerHTML = takeaway(`Over these ${days.days.length} days this item sold ${fmtInt(sales)} units of product, but we estimate customers wanted about ${fmtNum(demand / (sales || 1), 2)}× that. The red bars mark days the shelf ran empty.`);
        else metaHost.insertAdjacentHTML("beforeend", `<span class="pill good num">recovered ÷ observed = ${fmtNum(demand / (sales || 1), 2)}×</span>`);
        redrawSeries();
        legend();
      } catch (err) {
        plotHost.innerHTML = errorBox("Could not load the series", err);
      } finally {
        plotHost.classList.remove("loading");
      }
    };
    onSegment(page, "dview", (v) => {
      dview = v as DemandView;
      redrawSeries();
      legend();
    });
    picker = await mountSeriesPicker(q(page, "#au-picker"), api, numParam(params, "series"), (row) => {
      replaceParams("audit", { store: String(store), series: String(row.series_id) });
      void loadSeries(row.series_id);
    });
    const first = picker.current();
    if (first) void loadSeries(first.series_id);

    onRouteChange = (r) => {
      const sid = numParam(r.params, "series");
      if (sid !== null && sid !== picker?.current()?.series_id) {
        const row = picker?.set(sid);
        if (row) void loadSeries(row.series_id);
      }
    };
  }

  return {
    el,
    show(route: Route) {
      if (started) return onRouteChange?.(route);
      started = true;
      pending = route;
      void withApi(ctx, page, "audit", render);
    },
  };
}
