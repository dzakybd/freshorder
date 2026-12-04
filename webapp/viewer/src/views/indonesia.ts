/**
 * "Indonesia": what fresh ordering would look like there. Market research and a simulation, not Indonesian sales (this
 * console's sales data is from China). Reads web/indonesia.json (pipeline/freshops/indonesia.py), not the API, so it also
 * works on a static host. Each section renders on its own: a section without evidence says "evidence pending".
 * Business mode is pictures first; Analyst adds every fact with its source, the calendar table, price tables and the method.
 */
import "../styles/biz-context.css";
import "../styles/biz-misc.css";
import "../styles/indonesia.css";
import type { AppContext, View } from "../app";
import { bindAsk } from "../agent-bridge";
import type { Layer } from "../charts";
import { legendHtml, mountPlot } from "../charts";
import { esc, fmtNum, q } from "../domain";
import { isBiz } from "../mode";
import { INDONESIA_QUESTIONS } from "../questions";
import type { Route } from "../router";
import { fixtureNote, onSegment, segmented, skeleton } from "../ui";
import { info, more, pageHead, showPopover, statusChip } from "../viz";
import { mountSvg } from "./biz-svg";
import type { Pops } from "./indonesia-biz";
import {
  assumptionCards,
  commodityLabel,
  costMovesHtml,
  costMovesSvg,
  eventCard,
  eventsTable,
  factStat,
  factsTable,
  formatRows,
  freshShare,
  funnelHtml,
  lebaranShift,
  orderLevelBars,
  pendingCard,
  pilotSteps,
  policyBars,
  priceTables,
  roiSvg,
  scatterSvg,
  section,
  simTakeaway,
  simTables,
  spreadHtml,
  srcBtn,
  timelineLegend,
  timelineSvg,
  waffle,
} from "./indonesia-biz";
import type { IdCalendar, IdSeries, Indonesia } from "./indonesia-data";
import { DAY, MONTH_NAMES, dayNum, loadIndonesia, longDate } from "./indonesia-data";

const SIM_ORDER = ["daging ayam", "cabai merah", "bawang merah", "telur ayam"];
const PRICE_COLOR: Record<string, string> = { chili: "#dc2626", shallot: "#7c3aed" };

const dayLabel = (v: number): string => {
  const d = new Date(v * DAY);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
};

/* Section bodies */

function marketBody(d: Indonesia, pops: Pops): string {
  const stats = [factStat(d, pops, "grocery_total", "coin", "Grocery retail"), factStat(d, pops, "modern_grocery", "store", "Modern grocery")].join("");
  const top = [waffle(d, pops), formatRows(d, pops)].join("");
  const low = [d.funnel.length ? funnelHtml(d, pops) : "", freshShare(d, pops)].join("");
  if (!stats && !top && !low) return pendingCard("market size and store counts");
  return `${stats ? `<div class="stat-row id-stats">${stats}</div>` : ""}<div class="id-grid2">${top}</div><div class="id-grid2 id-low">${low}</div>`;
}

function calendarBody(d: Indonesia, cal: IdCalendar): string {
  return `${lebaranShift(cal)}<div class="id-tl-host" id="id-tl"></div>${timelineLegend(cal)}<div id="id-ev" class="id-ev-host" aria-live="polite"></div>${assumptionCards(d.simulation)}`;
}

function pricesBody(d: Indonesia): string {
  const p = d.prices;
  if (!p || (!p.series.length && !p.spread.length)) return pendingCard("prices", "No price file has been loaded yet.");
  const keys = ["chili", "shallot"].filter((k) => p.series.some((s) => s.key === k));
  const lines = keys.length
    ? `<div class="id-plots">${keys
        .map((k) => `<div class="id-card"><h3 class="id-card-h">${esc(commodityLabel(k, k))} <small>Rp per kg, national</small></h3><div class="plot" id="id-p-${k}"></div></div>`)
        .join("")}</div>${legendHtml([{ name: "Ramadan", color: "rgb(15 118 110 / 0.35)", kind: "band" }, { name: "Lebaran", color: "#15803d", kind: "dash" }])}`
    : pendingCard("price history", "Only a one-day regional snapshot is loaded; the time series is not.");
  const spread = spreadHtml(p.spread);
  const first = p.spread[0];
  const when = first?.date && first.n_regions ? `${longDate(first.date)}, ${first.n_regions} regions` : "";
  const attribution = `<p class="id-note">Prices are traditional-market averages, not supermarket costs. Sumber: Bank Indonesia, PIHPS Nasional (lines); ${esc(first?.source?.startsWith("WFP") ? "WFP, via HDX" : first?.source ?? "")}${when ? ` (${esc(when)})` : ""} (regions).</p>`;
  return `${lines}${spread ? `<div class="id-card"><h3 class="id-card-h">Same product, different region <small>dearest region against cheapest</small></h3>${spread}</div>` : ""}${attribution}`;
}

function simBody(d: Indonesia, pops: Pops): string {
  const sim = d.simulation;
  if (!sim) return pendingCard("simulation", "No simulation output has been loaded.");
  const keys = SIM_ORDER.filter((k) => sim.commodities.some((c) => c.key === k));
  const first = keys[0] ?? sim.commodities[0]?.key ?? "";
  const seg = segmented("id-com", sim.commodities.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)).map((c) => ({ value: c.key, label: c.label })), first, "Commodity");
  const cr = sim.critical_ratio;
  const shock = cr ? Math.round(Number(cr.assumptions["shock_pct"] ?? 0)) : 0;
  const crs = cr ? cr.rows.map((r) => fmtNum(r.cr, 2)) : [];
  const margin = cr && typeof cr.assumptions["margin_on_price"] === "number" ? `${Math.round(Number(cr.assumptions["margin_on_price"]) * 100)}% margin` : "an assumed margin";
  const crTip = `Order level: how much of the day's possible demand the order should cover. A leftover costs the buying price; a missed sale costs the margin (${margin}). When the buying price jumps and the shelf price lags, a leftover costs more, so the order level falls (critical ratio ${crs.join(", ")} across the four cases). At a frozen shelf price each sale loses money, so nothing is worth ordering. The jump size is illustrative.`;
  const moves = costMovesHtml(d, pops);
  return `<div class="id-card"><div class="id-card-top"><h3 class="id-card-h">Four ways to order, one illustrative store ${info("Each dot is an ordering rule replayed over Ramadan to two weeks after Lebaran, 200 demand paths per case, central case. Demand, margins and shelf lives are assumptions; the dates and starting prices are real. It compares rules; it does not predict a retailer's results.")}</h3>${seg}</div>
      <div id="id-sim-body"></div></div>
    ${
      cr
        ? `<div class="id-grid2"><div class="id-card"><h3 class="id-card-h">If the cost jumps ${shock ? `${shock}% (illustrative)` : ""}, the right order level drops ${info(crTip)}</h3>${orderLevelBars(cr.rows)}<p class="id-note">Order level, with a cost jump before Lebaran and the shelf price following it fully, halfway or not at all.</p></div>${moves}</div>`
        : moves
    }`;
}

function pilotBody(d: Indonesia): string {
  return `<div class="id-card">${pilotSteps(d)}<div class="id-roi-row"><div><h3 class="id-card-h">How the gain is measured</h3><p class="id-note">Ramadan changes everything for every store, so a store is never compared with its own quiet weeks. The pilot stores are compared with control stores over the same days; only the gap counts.</p></div>${roiSvg()}</div></div>`;
}

const askBody = (): string => `<div class="ask-row">${INDONESIA_QUESTIONS.map((t) => `<button type="button" class="chip" data-ask="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;

/* Analyst extras */

function inputStatus(d: Indonesia): string {
  const states = Object.entries(d.sections).map(([k, v]) => `<tr><td class="lab">${esc(k)}</td><td>${esc(v)}</td></tr>`).join("");
  const missing = d.missing_inputs.length ? `<p class="id-note">Missing inputs: ${d.missing_inputs.map((m) => `<code>${esc(m)}</code>`).join(", ")}.</p>` : "";
  const warn = d.warnings.length ? `<p class="id-note">Builder warnings: ${esc(d.warnings.join("; "))}.</p>` : "";
  const unfilled = d.unfilled.length && d.facts.length ? `<p class="id-note">Market slots without a fact: ${d.unfilled.map((s) => `<code>${esc(s)}</code>`).join(", ")}.</p>` : "";
  return `<section class="sec panel"><div class="sec-head"><div><h2>Inputs and build</h2><p>Generated ${esc(d.generated)}${d.accessed ? `; facts accessed ${esc(d.accessed)}` : ""}. Held back from the page: ${d.held_back.not_verified} not verified, ${d.held_back.no_source} without a source link. Rebuild with <code>make indonesia</code>.</p></div></div>
    <div class="table-wrap dt"><table><thead><tr><th>Section</th><th>State</th></tr></thead><tbody>${states}</tbody></table></div>${missing}${unfilled}${warn}</section>`;
}

const PILOT_METHOD = [
  "Scope: one fresh category, 5 to 10 pilot stores and matched control stores (same format, region and size band).",
  "Shadow mode from 1 Ramadan to Lebaran: the engine proposes orders each day, store managers order as usual, no one acts on the proposal. Track proposal bias, the THR window and a daily cost log.",
  "Go live after the mudik dip. KPIs: waste % of kg bought, shelf served % of demand, override rate; each against control stores over the same days.",
  "ROI = change in pilot stores minus change in control stores (difference-in-differences). Never a baseline of normal weeks against a Ramadan or mudik period.",
  "Gate before go-live: proposal bias within an agreed band, and at least two Lebarans of client history to fit on days-to-Lebaran rather than the calendar date.",
];

/* View */

export async function createIndonesia(_ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page id">${skeleton(3)}</div>`;
  const page = q(el, ".page");
  let started = false;
  bindAsk(page, "indonesia");

  function plots(d: Indonesia): void {
    for (const key of ["chili", "shallot"]) {
      const host = page.querySelector<HTMLElement>(`#id-p-${key}`);
      const s: IdSeries | undefined = d.prices?.series.filter((x) => x.key === key).sort((a, b) => b.dates.length - a.dates.length)[0];
      if (!host || !s) continue;
      const xs = s.dates.map(dayNum);
      const lo = xs[0] ?? 0;
      const hi = xs.at(-1) ?? 0;
      const layers: Layer[] = [];
      for (const r of d.prices?.ramadans ?? []) {
        const a = Math.max(lo, dayNum(r.start));
        const b = Math.min(hi, dayNum(r.end) + 1);
        if (b > a) layers.push({ kind: "xspan", from: a, to: b, color: "rgb(15 118 110 / 0.13)" });
        if (dayNum(r.lebaran) >= lo && dayNum(r.lebaran) <= hi) layers.push({ kind: "vline", x: dayNum(r.lebaran), color: "#15803d", dash: "4 3" });
      }
      layers.push({ kind: "line", x: xs, y: s.prices, color: PRICE_COLOR[key] ?? "#0f766e", width: 2.2, name: s.commodity });
      mountPlot(host, () => ({ layers, height: 180, yZero: false, xFmt: dayLabel, yFmt: (v) => `${Math.round(v / 1000)}k`, xDomain: [lo, hi], aria: `${s.commodity} price per kg, weekly, with Ramadan shaded and Lebaran marked` }));
    }
  }

  function timeline(d: Indonesia, cal: IdCalendar): void {
    const host = page.querySelector<HTMLElement>("#id-tl");
    const card = page.querySelector<HTMLElement>("#id-ev");
    if (!host || !card) return;
    const pilotYear = String(d.pilot?.year ?? cal.demand_assumed.at(-1)?.year ?? "");
    let selected: number | null = cal.events.findIndex((e) => e.kind === "ramadan" && e.start.startsWith(pilotYear));
    if (selected < 0) selected = cal.events.findIndex((e) => e.kind === "ramadan");
    if (selected < 0) selected = null;
    const show = (): void => {
      card.innerHTML = selected === null ? `<p class="muted">Tap an event to see its dates and source.</p>` : eventCard(cal, selected);
      for (const g of host.querySelectorAll<SVGElement>("[data-ev]")) g.classList.toggle("sel", Number(g.dataset["ev"]) === selected);
    };
    mountSvg(host, (w) => timelineSvg(cal, w, selected));
    show();
    const pick = (t: EventTarget | null): void => {
      const g = t instanceof Element ? t.closest<SVGElement>("[data-ev]") : null;
      if (!g) return;
      selected = Number(g.dataset["ev"]);
      show();
    };
    host.addEventListener("click", (e) => pick(e.target));
    host.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick(e.target)));
    new MutationObserver(show).observe(host, { childList: true }); // a redraw on resize rebuilds the SVG: put the highlight back
  }

  function simulation(d: Indonesia): void {
    const sim = d.simulation;
    if (!sim) return;
    const body = page.querySelector<HTMLElement>("#id-sim-body");
    const first = page.querySelector<HTMLElement>('[data-seg="id-com"] button[aria-pressed="true"]')?.dataset["value"];
    if (body && first) {
      const draw = (key: string): void => {
        const c = sim.commodities.find((x) => x.key === key);
        if (!c) return;
        body.innerHTML = `<div class="id-sc-host" id="id-sc"></div><p class="id-takeaway">${esc(simTakeaway(c))}</p>${isBiz() ? "" : `<div class="id-bars">${policyBars(c)}</div>`}<p class="id-note">${esc(`${c.label}: shelf life ${c.shelf_days ?? "?"} days, margin ${c.margin !== null ? Math.round((c.margin ?? 0) * 100) : "?"}%, cost path ${c.cost_path} (assumed).`)}</p>`;
        const host = body.querySelector<HTMLElement>("#id-sc");
        if (host) mountSvg(host, (w) => scatterSvg(c, w));
      };
      draw(first);
      onSegment(page, "id-com", draw);
    }
    for (const host of page.querySelectorAll<HTMLElement>(".id-cm-host")) {
      const moves = d.cost_moves.find((c) => c.key === host.dataset["key"])?.moves ?? [];
      mountSvg(host, (w) => costMovesSvg(moves, w));
    }
  }

  function render(d: Indonesia): void {
    const pops: Pops = new Map();
    const biz = isBiz();
    const cal = d.calendar;
    const sim = d.simulation;
    const note = d._fixture ? fixtureNote(d) : "";
    const chips = `<div class="bm-chip-row">${statusChip("warn", "flask", "Research and simulation")}${statusChip("neutral", "pin", "Indonesia · 2025 to 2027")}</div>`;
    const about = "The sales data elsewhere in this console is from China (Dingdong Maicai). There is no Indonesian sales data here. This page combines sourced market facts, the official calendar, public prices, and a simulation of ordering rules on assumed demand.";
    const head = biz
      ? pageHead("What would fresh ordering look like in Indonesia?", "Market research and a simulation, not Indonesian sales.", about)
      : `<div class="page-head"><span class="eyebrow">Indonesia</span><h1>Fresh ordering in Indonesia: market research and a simulation</h1><p>${esc(about)}</p></div>`;

    const marketSrc = d.sections.market === "pending" && !d.facts.length;
    const sections = [
      section("market", "store", "The market at a glance", "", marketBody(d, pops), marketSrc ? "" : info("Every figure has a source: tap the ⓘ next to it.")),
      section("calendar", "calendar", "When demand moves", "Ramadan, Lebaran, holidays and school breaks, 2025 to 2027.", cal ? calendarBody(d, cal) : pendingCard("the calendar", "No calendar file has been loaded yet."), info("Dates come from the official holiday decree and the government's Ramadan decisions; tap an event for its source. The demand curve is an assumption of the simulation, not a measurement. Lebaran 2027 follows the decree and can move by a day after the moon-sighting decision.")),
      section("prices", "tag", "Prices swing, and differ by region", "", pricesBody(d), d.prices?.sources.length || sim?.attribution ? srcBtn(pops, `<p>${esc([...(d.prices?.sources ?? []), sim?.attribution ?? ""].filter(Boolean).join(" · "))}</p>`, "Price sources") : ""),
      section("simulation", "flask", "What the ordering engine would do there", "The same idea as the rest of this console, moved onto an Indonesian calendar. Simulated, with assumed demand.", simBody(d, pops)),
      section("pilot", "check", "A first pilot", "", pilotBody(d)),
      section("ask", "chat", "Ask about Indonesia", "", askBody()),
    ];
    let analyst = "";
    if (!biz) {
      analyst = [
        `<section class="sec panel"><div class="sec-head"><div><h2>Market facts and sources</h2><p>${d.facts.length} fact${d.facts.length === 1 ? "" : "s"} with status verified or changed and a source link.</p></div></div>${factsTable(d)}</section>`,
        cal ? `<section class="sec panel"><div class="sec-head"><div><h2>Calendar entries</h2><p>context/indonesia/calendar_id.csv; ${esc(cal.assumed_note)}</p></div></div>${eventsTable(cal)}</section>` : "",
        d.prices ? `<section class="sec panel"><div class="sec-head"><div><h2>Prices</h2><p>Weekly national line per commodity and the latest regional spread.</p></div></div>${priceTables(d.prices, d.cost_moves)}</section>` : "",
        sim ? `<section class="sec panel"><div class="sec-head"><div><h2>Simulation</h2><p>${esc(sim.what_this_is)} Window: ${esc(sim.window)}. ${esc(sim.attribution)}</p></div></div>${simTables(sim)}</section>` : "",
        `<section class="sec panel"><div class="sec-head"><div><h2>Pilot design (proposal)</h2></div></div><ul class="plain-list">${PILOT_METHOD.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section>`,
        inputStatus(d),
      ].join("");
    }
    const sources = biz && d.facts.length ? `<div class="bm-more">${more(`<ul class="plain-list">${d.facts.map((f) => `<li>${esc(f.label)}: ${esc(String(f.value))} ${esc(f.unit)}${f.year ? ` (${esc(String(f.year))})` : ""}. <a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.source || f.url)}</a></li>`).join("")}</ul>`, "Sources for every market figure")}</div>` : "";
    page.innerHTML = `${note}${chips}${head}${sections.join("")}${sources}${analyst}`;

    if (cal) timeline(d, cal);
    plots(d);
    simulation(d);
    page.addEventListener("click", (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>(".src-btn") : null;
      const html = b ? pops.get(b.dataset["src"] ?? "") : undefined;
      if (b && html) showPopover(b, html);
    });
  }

  async function load(): Promise<void> {
    try {
      render((await loadIndonesia()).data);
    } catch (err) {
      console.error(err);
      page.innerHTML = `<div class="callout offline"><b>Indonesia data not found</b><p>${esc(err instanceof Error ? err.message : String(err))}. It is built by <code>make indonesia</code> into <code>webapp/data/indonesia.json</code>.</p></div>`;
    }
  }

  return {
    el,
    show(_route: Route) {
      if (started) return;
      started = true;
      void load();
    },
  };
}
