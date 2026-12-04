import type { AppContext, View } from "../app";
import type { ReadyApi } from "../api";
import { getForecast } from "../api";
import { legendHtml, mountPlot } from "../charts";
import type { Layer } from "../charts";
import { esc, fmtNum, fmtShare, q } from "../domain";
import { isBiz } from "../mode";
import { bizHead, how, means, takeaway } from "../plain";
import type { Route } from "../router";
import { replaceParams } from "../router";
import type { ForecastModel, SeriesForecast } from "../types";
import { errorBox, fixtureNote, mountSeriesPicker, numParam, onSegment, segmented, seriesMeta, skeleton, tilesHtml, withApi } from "../ui";
import type { SeriesPicker } from "../ui";

const MODELS: { value: ForecastModel; label: string }[] = [
  { value: "lgbm_conf", label: "LightGBM + conformal" },
  { value: "ma7_rec", label: "7-day mean (recovered)" },
  { value: "lgbm_raw", label: "LightGBM, unsorted" },
];
const TODAY = 80;
const FAN = "#16a34a";

export async function createForecast(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page fc">${skeleton(2)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;
  let picker: SeriesPicker | null = null;
  let onRouteChange: ((r: Route) => void) | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const params = pending?.params ?? new URLSearchParams();
    let model: ForecastModel = (MODELS.find((m) => m.value === params.get("model"))?.value ?? "lgbm_conf") as ForecastModel;
    let horizon = Math.min(5, Math.max(1, numParam(params, "h") ?? 1));
    let fc: SeriesForecast | null = null;

    const biz = isBiz();
    const modelBar = `<div class="toolbar">${segmented("model", MODELS, model, "Model")}<span class="grow"></span><label class="muted" style="font-size:var(--fs-xs);font-weight:600">Horizon <select id="fc-h" aria-label="Horizon in days">${[1, 2, 3, 4, 5].map((h) => `<option value="${h}"${h === horizon ? " selected" : ""}>${h} day${h > 1 ? "s" : ""}</option>`).join("")}</select></label></div>`;
    const sidePanels = `<section class="sec grid-2">
        <div class="panel"><h3>${biz ? "How often is the range right?" : "Calibration"}</h3><p class="panel-sub">An 80% interval should contain the outcome 80% of the time.</p><div id="fc-cov"></div></div>
        <div class="panel"><h3>Why the quantiles are sorted</h3><p class="panel-sub">Separate quantile models can cross: a higher level predicting less than a lower one. Sorting the 19 values fixes it without changing their set.</p><div class="plot" id="fc-cross"></div><div id="fc-cross-legend"></div></div>
      </section>`;
    const fanLegend = biz
      ? legendHtml([
          { name: "very likely range (9 days in 10)", color: FAN, kind: "band" },
          { name: "likely range (8 days in 10)", color: "#15803d", kind: "band" },
          { name: "most likely", color: "#14532d" },
          { name: "estimated real demand", color: "#0f1f17", kind: "dot" },
          { name: "what actually sold", color: "#dc2626", kind: "hollow" },
        ])
      : legendHtml([
          { name: "p05–p95", color: FAN, kind: "band" },
          { name: "p10–p90", color: "#15803d", kind: "band" },
          { name: "median (p50)", color: "#14532d" },
          { name: "recovered demand (model)", color: "#0f1f17", kind: "dot" },
          { name: "observed sales", color: "#dc2626", kind: "hollow" },
        ]);
    page.innerHTML = biz
      ? `${bizHead("Demand outlook", "We forecast a likely range of demand, not a single number", "Orders need to cover a normal day without leaving too much to be thrown away. A range shows how sure we are: a narrow band means a predictable item, a wide band means a risky one.")}
      <div id="fc-tiles"></div>
      ${means(`<p>For each item, the order is set inside this range: higher where running out costs more than throwing a unit away, lower where it costs less. Pick any item below to see how its forecast compared with what happened.</p>`)}
      <section class="sec panel">
        <h3 style="font-size:var(--fs-md)">What we expected against what happened, for one item</h3>
        <div id="fc-picker" style="margin-top:var(--s-3)"></div>
        <div class="series-head" id="fc-meta"></div>
        <div id="fc-fixture"></div>
        <div id="fc-take" style="margin-top:var(--s-3)"></div>
        <div class="plot" id="fc-fan"></div>
        ${fanLegend}
        <p class="note" id="fc-note"></p>
      </section>
      ${how(`${modelBar}${sidePanels}`, "How is this calculated? (compare forecast methods)")}`
      : `
      <div class="page-head"><span class="eyebrow">Forecast</span><h1>Demand as a range, not a number</h1>
        <p>For every series and day the model gives 19 quantiles of recovered demand. Ordering needs the whole range: the order sits at the quantile where an extra unit's expected margin equals its expected waste.</p></div>
      <section class="panel">
        ${modelBar}
        <div id="fc-picker"></div>
        <div class="series-head" id="fc-meta"></div>
        <div id="fc-fixture"></div>
        <div class="plot" id="fc-fan" style="margin-top:var(--s-3)"></div>
        ${fanLegend}
        <p class="note" id="fc-note"></p>
      </section>
      ${sidePanels}`;

    const hSel = q<HTMLSelectElement>(page, "#fc-h");
    const syncH = () => {
      hSel.disabled = model !== "lgbm_conf";
      if (hSel.disabled) (horizon = 1), (hSel.value = "1");
    };
    syncH();

    const fanHost = q(page, "#fc-fan");
    const redrawFan = mountPlot(fanHost, () => {
      if (!fc || !fc.points.length) return null;
      const P = fc.points;
      const xs = P.map((p) => p.target_day);
      const qa = (i: number) => P.map((p) => p.q[i] ?? null);
      const layers: Layer[] = [
        { kind: "xspan", from: TODAY + 0.5, to: Math.max(...xs) + 0.5, color: "rgb(15 31 23 / 0.035)" },
        { kind: "band", x: xs, lo: qa(0), hi: qa(18), color: FAN, opacity: 0.14 },
        { kind: "band", x: xs, lo: qa(1), hi: qa(17), color: "#15803d", opacity: 0.2 },
        { kind: "line", x: xs, y: qa(9), color: "#14532d", width: 2 },
        { kind: "points", x: xs, y: P.map((p) => p.y_obs), color: "#dc2626", r: 3.6, hollow: true, titles: P.map((p) => `day ${p.target_day}: observed sales ${fmtNum(p.y_obs, 1)}${p.clean === false ? " (stockout day)" : ""}`) },
        { kind: "points", x: xs, y: P.map((p) => p.y), color: "#0f1f17", r: 2.4, titles: P.map((p) => `day ${p.target_day} (${p.target_dt}), origin ${p.origin}: recovered demand ${fmtNum(p.y, 1)}, median ${fmtNum(p.q[9], 1)}, p10–p90 ${fmtNum(p.q[1], 1)}–${fmtNum(p.q[17], 1)}`) },
        { kind: "vline", x: TODAY, color: "#16a34a", label: biz ? "today" : "today, day 80", dash: "4 3" },
      ];
      if (biz) {
        const gap = P.filter((p) => p.clean === false && p.y !== null && p.y_obs !== null).reduce<(typeof P)[number] | null>((best, p) => (best === null || (p.y ?? 0) - (p.y_obs ?? 0) > (best.y ?? 0) - (best.y_obs ?? 0) ? p : best), null);
        if (gap && gap.y_obs !== null) layers.push({ kind: "note", x: gap.target_day, y: gap.y_obs, text: "Shelf was empty here: real demand was higher than sales", dy: -70, dx: 30 });
      }
      return { layers, height: 320, xLabel: biz ? `Day (each forecast made ${fc.horizon} day${fc.horizon > 1 ? "s" : ""} ahead)` : `Target day (forecast made ${fc.horizon} day${fc.horizon > 1 ? "s" : ""} before)`, yLabel: biz ? "Units of product per day" : "Units per day", aria: "Quantile fan chart against recovered demand and observed sales" };
    });

    const crossHost = q(page, "#fc-cross");
    const redrawCross = mountPlot(crossHost, () => {
      const c = fc?.crossing_example;
      if (!c || !fc) return null;
      const lv = fc.levels.map((l) => l * 100);
      return {
        layers: [
          { kind: "line", x: lv, y: c.raw, color: "#dc2626", width: 1.8, dash: "4 3" },
          { kind: "points", x: lv, y: c.raw, color: "#dc2626", r: 3, hollow: true },
          { kind: "line", x: lv, y: c.sorted, color: "#16a34a", width: 2.2 },
        ],
        height: 220,
        yZero: false,
        xLabel: "Quantile level, %",
        yLabel: "Units",
        xTicks: [5, 25, 50, 75, 95],
        aria: "Raw and sorted quantiles for one forecast",
      };
    });

    const renderSide = () => {
      if (!fc) return;
      if (biz) {
        const next = fc.horizon === 1 ? fc.points.find((p) => p.origin === TODAY) : undefined;
        q(page, "#fc-tiles").innerHTML = tilesHtml(
          [
            { label: "Tomorrow, most likely", value: next ? `${fmtNum(next.q[9], 0)} units` : "–", sub: next ? `likely range ${fmtNum(next.q[1], 0)} to ${fmtNum(next.q[17], 0)} units for ${esc(fc.series.label)}` : "no forecast for tomorrow stored for this item", tone: "accent" },
            { label: "Range holds, this item", value: fmtShare(fc.coverage_80), sub: "of scored days landed inside the likely range (target 80%)", tone: "good" },
            { label: "Range holds, all items", value: fmtShare(fc.coverage_80_all), sub: "of days across every item landed inside the likely range (target 80%)", tone: "good" },
          ],
          "biz-tiles",
        );
        q(page, "#fc-take").innerHTML = takeaway("The dark band is where demand lands about 8 days in 10. Red circles below the band are days the shelf ran empty, so sales understate real demand.");
      }
      const cov = fc.coverage_80;
      const all = fc.coverage_80_all;
      const tone = (v: number | null) => (v === null ? "" : Math.abs(v - 0.8) <= 0.05 ? "good" : "warn");
      q(page, "#fc-cov").innerHTML = `<div class="tiles" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <div class="tile tone-${tone(cov) === "good" ? "good" : "plain"}"><span class="tile-label">This series</span><b class="tile-value num">${fmtShare(cov)}</b><span class="tile-sub">of scored days inside p10–p90</span></div>
        <div class="tile tone-${tone(all) === "good" ? "good" : "plain"}"><span class="tile-label">All ${esc(MODELS.find((m) => m.value === fc!.model)?.label ?? fc!.model)}</span><b class="tile-value num">${fmtShare(all)}</b><span class="tile-sub">across every series (results/forecast)</span></div></div>
        <p class="note">Target 80%. Scored origins ${fc.scored_origins[0]}–${fc.scored_origins[1]}. One series has only ${fc.points.length} scored days, so its coverage moves in steps of ${fmtShare(1 / Math.max(1, fc.points.length))}.</p>`;
      const c = fc.crossing_example;
      q(page, "#fc-cross-legend").innerHTML = c
        ? `${legendHtml([{ name: "raw LightGBM quantiles", color: "#dc2626", kind: "dash" }, { name: "after sorting", color: "#16a34a" }])}<p class="note">Origin ${c.origin}, this series.</p>`
        : `<p class="note">The unsorted model does not cross for this series. Pick another series to see an example.</p>`;
      redrawCross();
    };

    const load = async (id: number) => {
      fanHost.classList.add("loading");
      try {
        fc = await getForecast(api, id, model, horizon);
        q(page, "#fc-meta").innerHTML = `<h3>${esc(fc.series.label)}</h3>${biz ? "" : seriesMeta(fc.series)}`;
        q(page, "#fc-fixture").innerHTML = fixtureNote(fc);
        q(page, "#fc-note").textContent = biz ? `Each point is the forecast for one day, made ${fc.horizon} day${fc.horizon > 1 ? "s" : ""} earlier. The shaded area right of "today" is after the order date.` : `${MODELS.find((m) => m.value === fc!.model)?.label ?? fc.model}, horizon ${fc.horizon}. Each point is the forecast for one target day made at its origin; the shaded area right of day 80 is after "today". Observed sales below recovered demand mark stockout days.`;
        redrawFan();
        renderSide();
      } catch (err) {
        fanHost.innerHTML = errorBox("Could not load the forecast", err);
      } finally {
        fanHost.classList.remove("loading");
      }
    };
    const sync = () => replaceParams("forecast", { series: picker?.current()?.series_id.toString(), model: model !== "lgbm_conf" ? model : undefined, h: horizon !== 1 ? String(horizon) : undefined });

    onSegment(page, "model", (v) => {
      model = v as ForecastModel;
      syncH();
      sync();
      const s = picker?.current();
      if (s) void load(s.series_id);
    });
    hSel.addEventListener("change", () => {
      horizon = Number(hSel.value);
      sync();
      const s = picker?.current();
      if (s) void load(s.series_id);
    });
    picker = await mountSeriesPicker(q(page, "#fc-picker"), api, numParam(params, "series"), (row) => {
      sync();
      void load(row.series_id);
    });
    const first = picker.current();
    if (first) void load(first.series_id);
    onRouteChange = (r) => {
      const sid = numParam(r.params, "series");
      if (sid !== null && sid !== picker?.current()?.series_id) {
        const row = picker?.set(sid);
        if (row) void load(row.series_id);
      }
    };
  }

  return {
    el,
    show(route: Route) {
      if (started) return onRouteChange?.(route);
      started = true;
      pending = route;
      void withApi(ctx, page, "forecast", render);
    },
  };
}
