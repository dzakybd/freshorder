import type { AppContext, View } from "../app";
import type { ReadyApi } from "../api";
import { getPilot, getReplaySeries, getReplaySummary, getSensitivity } from "../api";
import { GOOD_RAMP, legendHtml, mountHeatmap, mountPlot, ramp, scaleLegend } from "../charts";
import type { Layer } from "../charts";
import { FORMULA_NOTE, INFO, esc, fmtCI, fmtInt, fmtNum, fmtPct, policyColor, q } from "../domain";
import { term } from "../glossary";
import { isBiz } from "../mode";
import { PLAIN_MONEY, POLICY_PLAIN, bizHead, how, keyTiles, means, takeaway, wasteRange } from "../plain";
import type { Route } from "../router";
import { replaceParams } from "../router";
import type { ComparisonKey, Pilot, PolicyId, PolicyMetrics, ReplaySeries, ReplaySummary, Sensitivity } from "../types";
import { errorBox, fixtureNote, loadCatalogue, mountSeriesPicker, numParam, onSegment, segmented, seriesMeta, skeleton, tilesHtml, withApi } from "../ui";
import type { SeriesPicker } from "../ui";

type Sub = "policies" | "series" | "sensitivity" | "pilot";
const SUBS: { value: Sub; label: string }[] = [
  { value: "policies", label: "Policies" },
  { value: "series", label: "Series ledger" },
  { value: "sensitivity", label: "Sensitivity" },
  { value: "pilot", label: "Pilot (simulated)" },
];
const BIZ_SUBS: { value: Sub; label: string }[] = [
  { value: "policies", label: "Compare rules" },
  { value: "series", label: "One item, day by day" },
  { value: "sensitivity", label: "If assumptions change" },
  { value: "pilot", label: "How we'd prove it in stores" },
];
const ALL_POLICIES: PolicyId[] = ["a", "a2", "b", "c1", "c0", "c", "d", "o", "a_matched", "b_matched"];
const COMP_LABEL: Record<ComparisonKey, string> = {
  d_vs_a_matched: "d vs a, matched fill rate",
  d_vs_b_matched: "d vs b, matched fill rate",
  d_vs_a: "d vs a, as run",
  d_vs_b: "d vs b, as run",
  d_vs_c1: "d vs c1, as run",
  d_vs_c: "d vs c, as run",
  d_vs_oracle: "d vs oracle (perfect foresight)",
};

export async function createReplay(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page rpl">${skeleton(2)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;
  let onRouteChange: ((r: Route) => void) | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const params = pending?.params ?? new URLSearchParams();
    let sub: Sub = (SUBS.find((s) => s.value === params.get("view"))?.value ?? "policies") as Sub;
    const state = { series: numParam(params, "series"), policy: (params.get("policy") as PolicyId | null) ?? null, scope: params.get("scope") ?? "all" };

    const biz = isBiz();
    let head: string;
    if (biz) {
      const r = await getReplaySummary(api, "all");
      const byId = (id: string) => r.policies.find((p) => p.policy === id);
      const d = byId("d");
      const kr = { d: d as PolicyMetrics, a: byId("a_matched"), b: byId("b_matched"), cA: r.comparisons.d_vs_a_matched, cB: r.comparisons.d_vs_b_matched };
      head = `${bizHead("What-if results", `If the stores had used the new rule, they would have thrown away ${wasteRange(kr).replaceAll("−", "").replaceAll("+", "")} less food at the same shelf availability`, `We replayed ${r.counted_days} days of the stores' history, day by day, as if each ordering rule had been in use. This is a replay on past data, not a live test.`)}
      ${d ? tilesHtml(keyTiles(kr), "biz-tiles") : ""}
      ${means(`<p>The new rule keeps shelves as full as the two common rules but orders less of what would spoil, so waste and profit both improve. The first number in each range is against a 7-day average rule, the second against a ${term("safety stock")} rule, both adjusted to the same shelf availability.</p>`)}`;
    } else
      head = `<div class="page-head"><span class="eyebrow">Replay · days 55–92</span><h1>What each ordering rule would have done</h1>
        <p>Every policy orders each morning from what it knew that day; a FIFO replay ages the stock, sells against recovered demand and writes off what passes its shelf life. Recovered demand is a model, so this is a replay, not a pilot.</p></div>`;
    const subs = biz ? BIZ_SUBS : SUBS;
    page.innerHTML = `
      ${head}
      <div class="toolbar"${biz ? ' style="margin-top:var(--s-5)"' : ""}>${segmented("sub", subs, sub, "Replay section")}</div>
      <div id="rp-body"></div>`;
    const body = q(page, "#rp-body");
    const sync = () =>
      replaceParams("replay", {
        view: sub !== "policies" ? sub : undefined,
        series: sub === "series" && state.series !== null ? String(state.series) : undefined,
        policy: sub === "series" && state.policy ? state.policy : undefined,
        scope: sub === "policies" && state.scope !== "all" ? state.scope : undefined,
      });

    const show = async () => {
      body.innerHTML = skeleton(1);
      try {
        if (sub === "policies") await policiesView(api, body, state, sync);
        else if (sub === "series") await seriesView(api, body, state, sync);
        else if (sub === "sensitivity") await sensitivityView(api, body);
        else await pilotView(api, body);
      } catch (err) {
        body.innerHTML = errorBox("Could not load this section", err);
      }
    };
    onSegment(page, "sub", (v) => {
      sub = v as Sub;
      sync();
      void show();
    });
    onRouteChange = (r) => {
      const v = (SUBS.find((s) => s.value === r.params.get("view"))?.value ?? (r.params.has("series") ? "series" : "policies")) as Sub;
      state.series = numParam(r.params, "series") ?? state.series;
      state.policy = (r.params.get("policy") as PolicyId | null) ?? state.policy;
      sub = v;
      for (const b of page.querySelectorAll<HTMLElement>('[data-seg="sub"] button')) b.setAttribute("aria-pressed", String(b.dataset["value"] === sub));
      void show();
    };
    if (sub === "policies" && params.has("series")) sub = "series";
    for (const b of page.querySelectorAll<HTMLElement>('[data-seg="sub"] button')) b.setAttribute("aria-pressed", String(b.dataset["value"] === sub));
    await show();
  }

  return {
    el,
    show(route: Route) {
      if (started) return onRouteChange?.(route);
      started = true;
      pending = route;
      void withApi(ctx, page, "replay", render);
    },
  };
}

/* Policies */

function kindBadge(p: PolicyMetrics): string {
  return `<span class="kind ${p.kind}">${p.kind}</span>`;
}

async function policiesView(api: ReadyApi, host: HTMLElement, state: { scope: string }, sync: () => void): Promise<void> {
  const { stores } = await loadCatalogue(api);
  const draw = async () => {
    const r: ReplaySummary = await getReplaySummary(api, state.scope);
    const order = (p: PolicyMetrics) => ALL_POLICIES.indexOf(p.policy);
    const pols = [...r.policies].sort((a, b) => order(a) - order(b));
    const comps = Object.entries(r.comparisons) as [ComparisonKey, NonNullable<ReplaySummary["comparisons"][ComparisonKey]>][];
    const fullHtml = `${fixtureNote(r)}
      <div class="table-wrap dt"><table><thead><tr><th>Policy</th><th>Kind</th><th class="num">Fill rate</th><th class="num">Waste</th><th class="num">Lost sales</th><th class="num">GM % of sales</th><th class="num">Profit after penalty</th><th class="num">Units wasted</th></tr></thead><tbody>
      ${pols
        .map(
          (p) =>
            `<tr class="${p.policy === "d" ? "hl" : p.kind === "matched" ? "" : ""}"><td class="lab" style="white-space:normal;min-width:220px"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(p.label)}${p.parameter_meaning ? `<div class="muted" style="font-size:11px">${esc(p.parameter_meaning)} = ${fmtNum(p.parameter, 3)}</div>` : ""}</td><td>${kindBadge(p)}</td><td class="num">${fmtPct(p.fill_rate_pct)}</td><td class="num">${fmtPct(p.waste_pct, 2)}</td><td class="num">${fmtPct(p.lost_sales_pct)}</td><td class="num">${fmtPct(p.gross_margin_pct_of_sales)}</td><td class="num">${fmtInt(p.profit_after_switch_penalty)}</td><td class="num">${fmtInt(p.units_wasted)}</td></tr>`,
        )
        .join("")}</tbody></table></div>
      <p class="note">${r.counted_days} counted days (${r.day_range[0]}–${r.day_range[1]}), scope ${state.scope === "all" ? "all stores" : `S${esc(state.scope)}`}. Money in ${FORMULA_NOTE}. Fill rate = sold ÷ recovered demand; waste = written off ÷ (sold + written off).</p>
      ${
        comps.length
          ? `<div class="sec panel flush"><div style="padding:var(--s-4) var(--s-5) var(--s-2)"><h3>Paired comparisons</h3><p class="panel-sub" style="margin:4px 0 0">95% bootstrap intervals over series. Quote the matched rows: the others compare policies at different fill rates.</p></div>
            <div class="table-wrap dt" style="box-shadow:none;border-radius:0"><table><thead><tr><th>Comparison</th><th class="num">Profit after penalty</th><th class="num">Waste</th><th class="num">Fill rate</th><th class="num">Gross margin</th></tr></thead><tbody>
            ${comps.map(([k, c]) => `<tr class="${k.endsWith("matched") ? "hl" : ""}"><td class="lab">${esc(COMP_LABEL[k] ?? k)}</td><td class="num">${fmtCI(c.profit_after_penalty_pct)}</td><td class="num">${fmtCI(c.waste_pp, 2, " pp")}</td><td class="num">${fmtCI(c.fill_rate_pp, 2, " pp")}</td><td class="num">${fmtCI(c.gross_margin_pct)}</td></tr>`).join("")}
            </tbody></table></div></div>`
          : `<p class="note">Bootstrap comparisons are computed for all stores together only.</p>`
      }`;
    if (!isBiz()) {
      q(host, "#rp-pol").innerHTML = fullHtml;
      return;
    }
    const rows = (["d", "a_matched", "b_matched", "o"] as PolicyId[]).map((id) => pols.find((p) => p.policy === id)).filter((p): p is PolicyMetrics => !!p);
    q(host, "#rp-pol").innerHTML = `${takeaway("Compare the first three rows: the same share of demand served, less food thrown away.")}
      <div class="table-wrap dt"><table><thead><tr><th>Ordering rule</th><th class="num">${term("fill rate", "Shelves served")}</th><th class="num">${term("waste", "Food thrown away")}</th><th class="num">Sales lost to empty shelves</th><th class="num">Profit</th></tr></thead><tbody>
      ${rows.map((p) => `<tr class="${p.policy === "d" ? "hl" : ""}"><td class="lab" style="white-space:normal;min-width:220px"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(POLICY_PLAIN[p.policy])}</td><td class="num">${fmtPct(p.fill_rate_pct)}</td><td class="num">${fmtPct(p.waste_pct, 2)}</td><td class="num">${fmtPct(p.lost_sales_pct)}</td><td class="num">${fmtInt(p.profit_after_switch_penalty)}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="note">${r.counted_days} days replayed (days ${r.day_range[0]}–${r.day_range[1]}), ${state.scope === "all" ? "all stores" : `store S${esc(state.scope)}`}. Profit includes the cost of shoppers lost to an empty shelf, ${PLAIN_MONEY}. Perfect foresight is a ceiling, not an option: it knows tomorrow's demand in advance.</p>
      ${how(`<p class="note" style="margin:0">Every policy in the replay, with the paired 95% intervals.</p>${fullHtml}`, "How is this calculated? (all policies and intervals)")}`;
  };
  host.innerHTML = `<div class="toolbar">${segmented("scope", [{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: String(s.store_id), label: s.label }))], state.scope, "Scope")}</div><div id="rp-pol">${skeleton(1)}</div>`;
  onSegment(host, "scope", (v) => {
    state.scope = v;
    sync();
    void draw().catch((err: unknown) => (q(host, "#rp-pol").innerHTML = errorBox("Could not load the summary", err)));
  });
  await draw();
}

/* Series ledger */

async function seriesView(api: ReadyApi, host: HTMLElement, state: { series: number | null; policy: PolicyId | null }, sync: () => void): Promise<void> {
  const biz = isBiz();
  const pair: [PolicyId, PolicyId] = ["b_matched", state.policy && state.policy !== "b_matched" ? state.policy : "d"];
  host.innerHTML = `<section class="panel">
      <div class="toolbar"><div id="rp-picker" class="grow"></div></div>
      <div class="toolbar"><label class="muted" style="font-size:var(--fs-xs);font-weight:600">Compare <select data-p="0" aria-label="First policy">${ALL_POLICIES.map((p) => `<option value="${p}"${p === pair[0] ? " selected" : ""}>${biz ? esc(POLICY_PLAIN[p]) : p}</option>`).join("")}</select></label><label class="muted" style="font-size:var(--fs-xs);font-weight:600">with <select data-p="1" aria-label="Second policy">${ALL_POLICIES.map((p) => `<option value="${p}"${p === pair[1] ? " selected" : ""}>${biz ? esc(POLICY_PLAIN[p]) : p}</option>`).join("")}</select></label></div>
      <div class="series-head" id="rp-meta"></div>
      <div id="rp-ledger"></div>
    </section>`;
  let data: ReplaySeries | null = null;
  const ledger = q(host, "#rp-ledger");
  const draw = () => {
    if (!data) return;
    const d = data;
    const maxY = Math.max(1, ...d.policies.flatMap((p) => p.days.flatMap((x) => [x.demand, x.on_hand_end, x.delivered])));
    ledger.innerHTML = `${fixtureNote(d)}<div class="grid-2">${d.policies
      .map(
        (p, i) => `<div><h3 style="font-size:var(--fs-sm);margin:var(--s-3) 0 var(--s-1)"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(biz ? POLICY_PLAIN[p.policy as PolicyId] : p.label)}</h3>
          <div class="plot" data-i="${i}"></div></div>`,
      )
      .join("")}</div>
      ${biz ? takeaway("Green bars are units sold, orange bars are sales lost to an empty shelf, red bars are units thrown away. Compare the two rules: the line is what customers likely wanted.") : ""}
      ${
        biz
          ? legendHtml([{ name: "what customers likely wanted (estimate)", color: "#0f1f17", kind: "dash" }, { name: "sold", color: "#16a34a", kind: "bar" }, { name: "stock at end of day", color: "#6366f1" }, { name: "lost sales (shelf was empty)", color: "#f59e0b", kind: "bar" }, { name: "thrown away", color: "#dc2626", kind: "bar" }])
          : legendHtml([{ name: "recovered demand (model)", color: "#0f1f17", kind: "dash" }, { name: "sold", color: "#16a34a", kind: "bar" }, { name: "stock at day end", color: "#6366f1" }, { name: "lost sales", color: "#f59e0b", kind: "bar" }, { name: "written off", color: "#dc2626", kind: "bar" }])
      }
      ${biz ? how(`<div class="table-wrap dt" style="margin:0"><table><thead><tr><th>Policy</th><th class="num">Delivered</th><th class="num">Sold</th><th class="num">Written off</th><th class="num">Lost</th><th class="num">Demand</th><th class="num">Fill rate</th><th class="num">Waste</th></tr></thead><tbody>
      ${d.policies.map((p) => `<tr><td class="lab"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(p.policy)}</td><td class="num">${fmtNum(p.totals.delivered, 1)}</td><td class="num">${fmtNum(p.totals.sold, 1)}</td><td class="num">${fmtNum(p.totals.wasted, 1)}</td><td class="num">${fmtNum(p.totals.lost, 1)}</td><td class="num">${fmtNum(p.totals.demand, 1)}</td><td class="num">${fmtPct(p.totals.fill_rate_pct)}</td><td class="num">${fmtPct(p.totals.waste_pct, 2)}</td></tr>`).join("")}
      </tbody></table></div><p class="note">Units per day for one series over the counted days. Lost and written-off units are drawn below zero so they do not hide the sales.</p>`, "How is this calculated? (totals for this item)") : `      <div class="table-wrap dt" style="margin-top:var(--s-4)"><table><thead><tr><th>Policy</th><th class="num">Delivered</th><th class="num">Sold</th><th class="num">Written off</th><th class="num">Lost</th><th class="num">Demand</th><th class="num">Fill rate</th><th class="num">Waste</th></tr></thead><tbody>
      ${d.policies.map((p) => `<tr><td class="lab"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(p.policy)}</td><td class="num">${fmtNum(p.totals.delivered, 1)}</td><td class="num">${fmtNum(p.totals.sold, 1)}</td><td class="num">${fmtNum(p.totals.wasted, 1)}</td><td class="num">${fmtNum(p.totals.lost, 1)}</td><td class="num">${fmtNum(p.totals.demand, 1)}</td><td class="num">${fmtPct(p.totals.fill_rate_pct)}</td><td class="num">${fmtPct(p.totals.waste_pct, 2)}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="note">Units per day for one series over the counted days. Lost and written-off units are drawn below zero so they do not hide the sales.</p>`}`;
    d.policies.forEach((p, i) => {
      const hostEl = q(ledger, `.plot[data-i="${i}"]`);
      mountPlot(hostEl, () => {
        const xs = p.days.map((x) => x.day);
        const layers: Layer[] = [
          { kind: "bars", x: xs, y: p.days.map((x) => x.sold), color: "rgb(22 163 74 / 0.55)", width: 0.75, titles: p.days.map((x) => `day ${x.day} (${x.dt}): delivered ${fmtNum(x.delivered, 1)}, sold ${fmtNum(x.sold, 1)}, written off ${fmtNum(x.wasted, 1)}, lost ${fmtNum(x.lost, 1)}, stock ${fmtNum(x.on_hand_end, 1)}`) },
          { kind: "bars", x: xs, y: p.days.map((x) => -x.lost), color: "#f59e0b", width: 0.75 },
          { kind: "bars", x: xs, y: p.days.map((x) => -x.wasted), base: 0, color: "#dc2626", width: 0.4 },
          { kind: "line", x: xs, y: p.days.map((x) => x.demand), color: "#0f1f17", width: 1.4, dash: "3 3" },
          { kind: "line", x: xs, y: p.days.map((x) => x.on_hand_end), color: "#6366f1", width: 2 },
        ];
        const minY = -Math.max(1, ...d.policies.flatMap((pp) => pp.days.map((x) => Math.max(x.lost, x.wasted))));
        return { layers, height: 220, yDomain: [Math.floor(minY), Math.ceil(maxY)], xLabel: "Day", aria: `Replay ledger for policy ${p.policy}` };
      });
    });
  };
  const load = async (id: number) => {
    ledger.innerHTML = skeleton(1);
    try {
      data = await getReplaySeries(api, id, pair);
      q(host, "#rp-meta").innerHTML = `<h3>${esc(data.series.label)}</h3>${biz ? "" : seriesMeta(data.series)}`;
      draw();
    } catch (err) {
      ledger.innerHTML = errorBox("Could not load the ledger", err);
    }
  };
  const picker: SeriesPicker = await mountSeriesPicker(q(host, "#rp-picker"), api, state.series, (row) => {
    state.series = row.series_id;
    sync();
    void load(row.series_id);
  });
  for (const s of host.querySelectorAll<HTMLSelectElement>("select[data-p]"))
    s.addEventListener("change", () => {
      pair[Number(s.dataset["p"])] = s.value as PolicyId;
      state.policy = pair[1];
      sync();
      const cur = picker.current();
      if (cur) void load(cur.series_id);
    });
  const cur = picker.current();
  if (cur) {
    state.series = cur.series_id;
    await load(cur.series_id);
  }
}

/* Sensitivity */

const METRIC_LABEL: Record<string, [string, string]> = {
  fill_rate_pct: ["Fill rate", "Fill rate"],
  waste_pct: ["Waste", "Waste"],
  profit_per_series_day: ["Profit per series-day", "Profit"],
};
const metricLabel = (id: string, short = false): string => METRIC_LABEL[id]?.[short ? 1 : 0] ?? id;

/** A percentage gain over a baseline means little when the baseline earns close to nothing (or loses money). */
const GAIN_MIN_BASE = 0.1;
const METRICS_PCT = (v: number): string => `${v >= 0 ? "+" : "−"}${fmtNum(Math.abs(v), 1)}%`;
type PolicyRow = { profit_after_switch_penalty: number } | undefined;
/** d against a baseline: the absolute gap, and the % only when the baseline's profit is at least GAIN_MIN_BASE of d's. */
function profitGap(d: PolicyRow, base: PolicyRow): { known: boolean; diff: number; baseProfit: number; pct: number | null } {
  if (!d || !base) return { known: false, diff: NaN, baseProfit: NaN, pct: null };
  const diff = d.profit_after_switch_penalty - base.profit_after_switch_penalty;
  const baseProfit = base.profit_after_switch_penalty;
  const ok = baseProfit > 0 && baseProfit >= GAIN_MIN_BASE * Math.abs(d.profit_after_switch_penalty);
  return { known: true, diff, baseProfit, pct: ok ? (diff / baseProfit) * 100 : null };
}

type SensMetric = "gain_b" | "gain_a" | "waste_d" | "fill_d";
async function sensitivityView(api: ReadyApi, host: HTMLElement): Promise<void> {
  const s: Sensitivity = await getSensitivity(api);
  const grid = s.rows.filter((r) => r.kind === "grid");
  const margins = [...new Set(grid.map((r) => r.margin).filter((v): v is number => v !== null))].sort((a, b) => a - b);
  const lives = [...new Set(grid.map((r) => r.shelf_life).filter((v): v is number => v !== null))].sort((a, b) => a - b);
  const cell = (pol: string, m: number, l: number) => grid.find((r) => r.policy === pol && r.margin === m && r.shelf_life === l);
  const gain = (base: string) => (m: number, l: number) => profitGap(cell("d", m, l), cell(base, m, l)).pct;
  /** Tooltip text for a profit-gain cell: the absolute gap always, and why a percentage is not shown when it is not. */
  const gainTitle = (base: string, m: number, l: number): string => {
    const g = profitGap(cell("d", m, l), cell(base, m, l));
    if (!g.known) return "–";
    const abs = `d − ${base} = ${g.diff >= 0 ? "+" : "−"}${fmtInt(Math.abs(g.diff))} (${FORMULA_NOTE})`;
    return g.pct === null ? `n/m: ${base} earns ${fmtInt(g.baseProfit)}, too little for a percentage to mean anything. ${abs}` : `${METRICS_PCT(g.pct)}; ${abs}`;
  };
  const METRICS: Record<SensMetric, { label: string; get: (m: number, l: number) => number | null; fmt: (v: number) => string; diverge?: boolean }> = {
    gain_b: { label: "d vs b: profit after penalty", get: gain("b"), fmt: METRICS_PCT },
    gain_a: { label: "d vs a: profit after penalty", get: gain("a"), fmt: METRICS_PCT },
    waste_d: { label: "d: waste, % of sold + written off", get: (m, l) => cell("d", m, l)?.waste_pct ?? null, fmt: (v) => `${fmtNum(v, 2)}%` },
    fill_d: { label: "d: fill rate", get: (m, l) => cell("d", m, l)?.fill_rate_pct ?? null, fmt: (v) => `${fmtNum(v, 1)}%` },
  };
  let metric: SensMetric = "gain_b";
  const of = s.rows.filter((r) => r.kind === "one_factor");
  const cases = [...new Set(of.map((r) => r.case))];
  const ofGet = (c: string, p: string) => of.find((r) => r.case === c && r.policy === p);
  const biz = isBiz();
  const BIZ_METRIC: Record<SensMetric, string> = { gain_b: "Profit gain vs safety-stock rule", gain_a: "Profit gain vs 7-day average", waste_d: "Food thrown away (new rule)", fill_d: "Shelves served (new rule)" };
  const noteHtml = `<p class="note">Profit gains are computed here from the stored policy results of each cell: (d − baseline) ÷ baseline, after the switch penalty, ${FORMULA_NOTE}. Baselines are as run, not matched to d's fill rate. <b>n/m</b> (not meaningful) marks cells where the baseline earns less than ${GAIN_MIN_BASE * 100}% of what d earns, or loses money: dividing by a number near zero gives a huge percentage, so hover the cell for the absolute gap instead. Colours rank the cells that have a percentage.</p>`;
  const oneFactor = `<section class="sec panel flush"><div style="padding:var(--s-4) var(--s-5) var(--s-2)"><h3>One factor at a time</h3><p class="panel-sub" style="margin:4px 0 0">Each row changes one assumption from the base case.</p></div>
      <div class="table-wrap dt" style="box-shadow:none;border-radius:0"><table><thead><tr><th>Case</th><th class="num">d fill</th><th class="num">d waste</th><th class="num">b waste</th><th class="num">d profit</th><th class="num">b profit</th><th class="num">d vs b</th></tr></thead><tbody>
      ${cases
        .map((c) => {
          const d = ofGet(c, "d");
          const b = ofGet(c, "b");
          const g = profitGap(d, b);
          return `<tr><td class="lab">${esc(c)}</td><td class="num">${fmtPct(d?.fill_rate_pct)}</td><td class="num">${fmtPct(d?.waste_pct, 2)}</td><td class="num">${fmtPct(b?.waste_pct, 2)}</td><td class="num">${fmtInt(d?.profit_after_switch_penalty ?? NaN)}</td><td class="num">${fmtInt(b?.profit_after_switch_penalty ?? NaN)}</td><td class="num"${g.known && g.pct === null ? ` title="b's profit is too small or negative for a percentage; the gap is ${fmtInt(g.diff)}"` : ""}><b>${!g.known ? "–" : g.pct === null ? "n/m" : METRICS_PCT(g.pct)}</b></td></tr>`;
        })
        .join("")}</tbody></table></div></section>`;
  host.innerHTML = `<section class="panel">
      <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">${biz ? "If shelf life or margin change" : "Shelf life × margin"}</h3><p>The whole replay re-run for each cell. The outlined cell is the base case (margin ${fmtNum(s.base.margin, 1)}, shelf life ${s.base.shelf_life} days). Shorter shelf life is where a shelf-life-aware order matters most.</p></div>
      ${segmented("smetric", (Object.keys(METRICS) as SensMetric[]).map((k) => ({ value: k, label: biz ? BIZ_METRIC[k] : METRICS[k].label.replace(": profit after penalty", " profit").replace("d: ", "d ") })), metric, "Metric")}</div>
      ${biz ? takeaway(`How much better is the new rule if items spoil sooner (columns) or earn a thinner ${term("margin")} (rows)? Each cell is a full replay with that assumption.`) : ""}
      <div class="heat" id="sn-heat"></div><div id="sn-scale"></div>
      ${biz ? "" : noteHtml}
    </section>
    ${biz ? how(noteHtml + oneFactor, "How is this calculated? (all the cases)") : oneFactor}`;
  const heatHost = q(host, "#sn-heat");
  const redraw = mountHeatmap(heatHost, () => {
    const M = METRICS[metric];
    const values = margins.map((m) => lives.map((l) => M.get(m, l)));
    const flat = values.flat().filter((v): v is number => v !== null);
    const lo = Math.min(...flat);
    const hi = Math.max(...flat);
    // Colour by rank, not value: one extreme cell (b barely profitable at shelf life 1) would wash out the rest.
    const sorted = [...flat].sort((p, q2) => p - q2);
    const rank = (v: number) => (sorted.length > 1 ? sorted.indexOf(v) / (sorted.length - 1) : 0.5);
    const color = metric === "waste_d" ? ramp(["#f4f8f5", "#fde68a", "#f97316", "#b91c1c"]) : GOOD_RAMP;
    q(host, "#sn-scale").innerHTML = scaleLegend(color, M.fmt(lo), M.fmt(hi), `${biz ? BIZ_METRIC[metric] : M.label} (colour by rank)`);
    const mi = margins.indexOf(s.base.margin);
    const li = lives.indexOf(s.base.shelf_life);
    return {
      values,
      rowLabels: margins.map((m) => (biz ? `margin ${fmtInt(m * 100)}%` : `margin ${fmtNum(m, 1)}`)),
      colLabels: lives.map((l) => `${l} day${l > 1 ? "s" : ""}`),
      color: (v) => color(rank(v)),
      showValues: M.fmt,
      rowEvery: 1,
      colEvery: 1,
      xLabel: biz ? "How long an item stays sellable (shelf life)" : "Shelf life",
      ...(mi >= 0 && li >= 0 ? { mark: [mi, li] as [number, number] } : {}),
      nullLabel: metric === "gain_a" || metric === "gain_b" ? "n/m" : "–",
      cellTitle: (r, c, v) => {
        const at = `margin ${margins[r]}, shelf life ${lives[c]} days`;
        if (metric === "gain_a" || metric === "gain_b") return `${at}: ${gainTitle(metric === "gain_b" ? "b" : "a", margins[r] ?? NaN, lives[c] ?? NaN)}`;
        return `${at}: ${v === null ? "–" : M.fmt(v)}`;
      },
      aria: `${M.label} by margin and shelf life`,
    };
  });
  onSegment(host, "smetric", (v) => {
    metric = v as SensMetric;
    redraw();
  });
}

/* Pilot */

async function pilotView(api: ReadyApi, host: HTMLElement): Promise<void> {
  const p: Pilot = await getPilot(api);
  const plainNote = `Simulated pilot: ${p.design ? `${p.design.pilot_stores.length} pilot stores against ${p.design.control_stores.length} control stores` : "a few stores per group"} is too few to be conclusive. This shows how the readout works, not evidence.`;
  const banner = `<div class="banner simulated" role="note">${INFO}<div><b>SIMULATED PILOT</b><p>${esc(isBiz() ? plainNote : p.note)}</p></div></div>`;
  if (!p.available || !p.design) {
    host.innerHTML = `${banner}<div class="callout" style="margin-top:var(--s-4)"><b>The pilot readout is not loaded yet</b><p>It is computed by <code>pipeline/freshops/pilot.py</code> into <code>results/pilot/metrics.json</code> and loaded into <code>pilot_readout</code>.</p></div>`;
    return;
  }
  const d = p.design;
  // Levels (before/after columns) of a rate are a % of sales; only changes (DiD, true effect) are percentage points.
  const unit = (u: string, v: number | null, change = false) => (v === null ? "–" : u === "pct" ? fmtPct(v, 2) : u === "pp" ? (change ? `${fmtNum(v, 2)} pp` : fmtPct(v, 2)) : fmtNum(v, 1));
  const core = `
    <section class="sec grid-main">
      <div class="panel"><h3>How a live POC would read out</h3>
        <p class="panel-sub">Difference in differences: the pilot stores' change from before to after, minus the control stores' change over the same days. The replay knows the true effect, so the readout can be checked against it.</p>
        <div class="kv">
          <div><dt>Pilot stores (policy ${esc(d.pilot_policy)})</dt><dd>${d.pilot_stores.map((s) => `S${s}`).join(", ")}</dd></div>
          <div><dt>Control stores (policy ${esc(d.control_policy)})</dt><dd>${d.control_stores.map((s) => `S${s}`).join(", ")}</dd></div>
          <div><dt>Before: all on ${esc(d.control_policy)}</dt><dd>days ${d.pre_days[0]}–${d.pre_days[1]}</dd></div>
          <div><dt>After: pilot switches</dt><dd>days ${d.post_days[0]}–${d.post_days[1]}</dd></div>
        </div>
        <div class="plot" id="pl-did" style="margin-top:var(--s-4)"></div>
        ${legendHtml([{ name: "DiD estimate with 95% CI", color: "#6366f1", kind: "dot" }, { name: "true effect (known in the replay)", color: "#16a34a", kind: "dot" }])}
      </div>
      <div class="panel"><h3>Why 2 against 2 is weak</h3>
        <ul class="assume" style="font-size:var(--fs-sm)">
          <li>Four stores give two per arm: one unusual store moves the estimate.</li>
          <li>Intervals wide enough to include zero are expected here; that is the point of the demonstration.</li>
          <li>A live POC runs shadow mode first (orders computed, not placed), then ≥ 6–8 weeks with more stores per arm.</li>
        </ul></div>
    </section>
    <section class="sec table-wrap dt"><table><thead><tr><th>Metric</th><th class="num">Pilot before</th><th class="num">Pilot after</th><th class="num">Control before</th><th class="num">Control after</th><th class="num">DiD</th><th class="num">95% CI</th><th class="num">True effect</th></tr></thead><tbody>
      ${p.rows.map((r) => `<tr><td class="lab">${esc(metricLabel(r.metric))}</td><td class="num">${unit(r.unit, r.pilot_pre)}</td><td class="num">${unit(r.unit, r.pilot_post)}</td><td class="num">${unit(r.unit, r.control_pre)}</td><td class="num">${unit(r.unit, r.control_post)}</td><td class="num"><b>${unit(r.unit, r.did, true)}</b></td><td class="num">${r.did_ci_lo === null ? "–" : `${fmtNum(r.did_ci_lo, 2)} to ${fmtNum(r.did_ci_hi, 2)}`}</td><td class="num">${unit(r.unit, r.true_effect, true)}</td></tr>`).join("")}
    </tbody></table></section>
    ${[...new Set(p.rows.map((r) => r.note).filter((n): n is string => !!n))].map((n) => `<p class="note">${esc(n)}</p>`).join("")}`;
  const biz = isBiz();
  const PLAIN_METRIC: Record<string, string> = { fill_rate_pct: "Shelves served", waste_pct: "Food thrown away", profit_per_series_day: "Profit per item per day" };
  const ba = (pre: number | null, post: number | null, u: string) => `${unit(u, pre)} → ${unit(u, post)}`;
  const bizSteps = `<section class="sec pilot-sec" style="margin-top:var(--s-4)"><h2>How we'd prove it in stores</h2>
      <ol><li><b>Shadow mode first:</b> the console computes orders but stores keep ordering as they do today.</li><li><b>Then a split:</b> ${p.design ? `stores ${d.pilot_stores.map((s) => `S${s}`).join(" and ")} use the new rule` : "some stores use the new rule"} while ${term("control stores")} ${p.design ? `(${d.control_stores.map((s) => `S${s}`).join(" and ")}) ` : ""}keep the old one, for at least 6 to 8 weeks.</li><li><b>Compare the change:</b> how shelves served, food thrown away and profit moved in each group over the same weeks. The pilot stores' change minus the control stores' change is the effect of the new rule.</li></ol>
      <p class="note" style="margin:0">Below, the same readout run on the replay, where the true effect is known. Two stores against two is too few to be conclusive, which is why a real pilot needs more stores in each group.</p></section>
      <section class="sec"><div class="table-wrap dt"><table><thead><tr><th>Measure</th><th class="num">Pilot stores (before → after)</th><th class="num">Control stores (before → after)</th><th class="num">Pilot vs control difference</th></tr></thead><tbody>
      ${p.rows.map((r) => `<tr><td class="lab">${esc(PLAIN_METRIC[r.metric] ?? r.metric)}</td><td class="num">${ba(r.pilot_pre, r.pilot_post, r.unit)}</td><td class="num">${ba(r.control_pre, r.control_post, r.unit)}</td><td class="num"><b>${unit(r.unit, r.did, true)}</b></td></tr>`).join("")}
      </tbody></table></div></section>`;
  host.innerHTML = `${banner}${fixtureNote(p)}${biz ? `${bizSteps}${how(core, "How is this calculated? (the difference-in-differences readout)")}` : core}`;
  mountPlot(q(host, "#pl-did"), () => {
    const rows = p.rows.filter((r) => r.did !== null);
    if (!rows.length) return null;
    const xs = rows.map((_, i) => i + 1);
    const layers: Layer[] = [{ kind: "hline", y: 0, color: "#94a3b8" }];
    rows.forEach((r, i) => {
      if (r.did_ci_lo !== null && r.did_ci_hi !== null) layers.push({ kind: "line", x: [i + 1, i + 1], y: [r.did_ci_lo, r.did_ci_hi], color: "#6366f1", width: 3 });
    });
    layers.push({ kind: "points", x: xs, y: rows.map((r) => r.did), color: "#6366f1", r: 6, titles: rows.map((r) => `${r.metric}: DiD ${fmtNum(r.did, 2)}`) });
    layers.push({ kind: "points", x: xs.map((x) => x + 0.12), y: rows.map((r) => r.true_effect), color: "#16a34a", r: 5, titles: rows.map((r) => `${r.metric}: true effect ${fmtNum(r.true_effect, 2)}`) });
    return { layers, height: 200, xDomain: [0.5, rows.length + 0.7], xTicks: xs, xFmt: (v) => metricLabel(rows[Math.round(v) - 1]?.metric ?? "", true), yZero: true, aria: "Difference-in-differences estimates against the true effect" };
  });
}
