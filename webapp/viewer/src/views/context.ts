/**
 * "What moves demand" (Business) / "Demand drivers" (Analyst): weekday, holiday, weather and promotion effects measured
 * against each item's own baseline, and whether weather inputs improve the forecast and the order. Every number comes
 * from GET /api/context (results/context/metrics.json and the context_effects table); Business mode only rounds.
 */
import "../styles/biz-context.css";
import type { AppContext, View } from "../app";
import { bindAsk, showAsk } from "../agent-bridge";
import type { ReadyApi } from "../api";
import { getContext } from "../api";
import { esc, fmtNum, fmtShare, fmtSigned } from "../domain";
import { icon } from "../icons";
import { isBiz } from "../mode";
import { CONTEXT_QUESTIONS } from "../questions";
import type { Route } from "../router";
import { hrefFor } from "../router";
import type { Context, ContextEffect, WeatherForecastRow, WeatherReplayRow } from "../types";
import { errorBox, onSegment, segmented, skeleton, withApi } from "../ui";
import { groupColor, groupGlyph, groupName, info, more, pageHead, statusChip } from "../viz";

/** Short Business labels (cards ≤15 words); the full label is in the tooltip and the Analyst table. */
const SHORT: Record<string, string> = {
  dow_sat: "Saturday",
  dow_sun: "Sunday",
  weekday_public_holiday: "Public holiday on a weekday",
  promotion: "Item on promotion",
  "discount 0-10%": "Price cut up to 10%",
  "discount 10-20%": "Price cut 10-20%",
  "discount >20%": "Price cut over 20%",
  rain_moderate: "Moderate rain",
  rain_heavy: "Heavy rain",
  temp_warmer: "Warmer than usual",
  temp_colder: "Colder than usual",
};
/** The six Business cards: one concept each; a card with two factors shows both as rows. */
const BIZ_CARDS: { title: string; ico: string; factors: string[]; sub?: Record<string, string> }[] = [
  { title: "Weekend", ico: "calendar", factors: ["dow_sat", "dow_sun"], sub: { dow_sat: "Saturday", dow_sun: "Sunday" } },
  { title: "Promotion", ico: "megaphone", factors: ["promotion"] },
  { title: "Price cut", ico: "tag", factors: ["discount >20%", "discount 0-10%"], sub: { "discount >20%": "Over 20% off", "discount 0-10%": "Up to 10% off" } },
  { title: "Public holiday", ico: "flag", factors: ["weekday_public_holiday"] },
  { title: "Heavy rain", ico: "rain", factors: ["rain_heavy"] },
  { title: "Warmer day", ico: "sun", factors: ["temp_warmer"] },
];
const VARIANT_LABEL: Record<string, string> = { weather_lag: "Weather known on the order day", weather_actual: "Perfect weather forecast (upper bound)" };
const FC_KEYS = [
  ["wape_p50", "WAPE (p50)"],
  ["crps_scaled", "CRPS (scaled)"],
  ["coverage_80", "80% coverage"],
  ["coverage_90", "90% coverage"],
] as const;

const pp = (v: number, d = 2): string => fmtSigned(100 * v, d, " pp");
const ciText = (ci: [number, number], d = 1, unit = "%"): string => `${fmtSigned(ci[0], d, unit)} to ${fmtSigned(ci[1], d, unit)}`;
/** True when the in-stock-only check loses the effect the main estimate finds: shown as "least reliable". */
const fragile = (e: ContextEffect): boolean => !e.ci_includes_zero && !!e.in_stock && e.in_stock.ci95_pct[0] <= 0 && e.in_stock.ci95_pct[1] >= 0;

function effectTip(e: ContextEffect): string {
  const base = `${e.label}: ${fmtSigned(e.shift_pct, 1, "%")} against the item's own baseline (95% CI ${ciText(e.ci95_pct)}).`;
  const zero = e.ci_includes_zero ? " The interval includes zero: no clear effect." : "";
  const ins = e.in_stock ? ` In-stock days only: ${fmtSigned(e.in_stock.shift_pct, 1, "%")} (${ciText(e.in_stock.ci95_pct)}).` : "";
  return base + zero + ins;
}

/** Thin range bar: the 95% interval against a zero line, on a shared scale. */
function rangeBar(e: ContextEffect, lo: number, hi: number): string {
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const tone = e.ci_includes_zero ? "flat" : e.shift_pct > 0 ? "up" : "down";
  return `<span class="cx-range ${tone}" aria-hidden="true"><i class="cx-zero" style="left:${at(0).toFixed(1)}%"></i><i class="cx-ci" style="left:${at(e.ci95_pct[0]).toFixed(1)}%;width:${(at(e.ci95_pct[1]) - at(e.ci95_pct[0])).toFixed(1)}%"></i><i class="cx-pt" style="left:${at(e.shift_pct).toFixed(1)}%"></i></span>`;
}

const dirOf = (e: ContextEffect): "up" | "down" | "flat" => (e.ci_includes_zero ? "flat" : e.shift_pct > 0 ? "up" : "down");
const bigOf = (e: ContextEffect): string => (e.ci_includes_zero ? "No clear effect" : fmtSigned(Math.round(e.shift_pct), 0, "%"));

function effectCard(card: (typeof BIZ_CARDS)[number], effects: ContextEffect[], lo: number, hi: number): string {
  if (!effects.length) return "";
  const tip = effects.map(effectTip).join("\n");
  const weak = effects.some(fragile);
  const warn = weak ? `<span class="cx-warn" title="The effect disappears when only in-stock days are counted">${icon("alert", 14)}least reliable</span>` : "";
  const lead = effects[0]!;
  const body =
    effects.length === 1
      ? `<span class="cx-big ${dirOf(lead)}"><span class="cx-arrow">${icon(dirOf(lead), 20)}</span>${bigOf(lead)}</span>${rangeBar(lead, lo, hi)}`
      : effects
          .map((e) => `<span class="cx-sub"><span class="cx-sub-l">${esc(card.sub?.[e.factor] ?? SHORT[e.factor] ?? e.label)}</span><span class="cx-big sm ${dirOf(e)}"><span class="cx-arrow">${icon(dirOf(e), 16)}</span>${bigOf(e)}</span>${rangeBar(e, lo, hi)}</span>`)
          .join("");
  return `<div class="cx-card ${dirOf(lead)}${weak ? " weak" : ""}"><div class="cx-card-top"><span class="cx-ico">${icon(card.ico, 20)}</span><span class="cx-name">${esc(card.title)}</span>${info(tip)}</div>${body}${warn}</div>`;
}

function verdict(rows: WeatherReplayRow[]): { tone: "good" | "bad" | "warn"; word: string } {
  const matched = rows.filter((r) => r.policy === "d_matched");
  if (matched.some((r) => r.ci95.profit_after_penalty_pct[0] > 0)) return { tone: "good", word: "Yes" };
  if (matched.every((r) => r.ci95.profit_after_penalty_pct[1] <= 0)) return { tone: "bad", word: "No: orders got slightly worse" };
  return { tone: "warn", word: "No clear gain" };
}

function weatherCard(cx: Context): string {
  const rp = cx.replay;
  if (!rp) return "";
  const rows = rp.rows.filter((r) => r.policy === "d_matched");
  const v = verdict(rp.rows);
  const line = (r: WeatherReplayRow) => {
    const tip = `${VARIANT_LABEL[r.variant]}, replayed at the same fill rate (${fmtNum(rp.target_fill_rate_pct, 2)}%): food thrown away ${fmtSigned(r.waste_pp, 3, " pp")} (95% CI ${ciText(r.ci95.waste_pp, 3, "")}), profit ${fmtSigned(r.profit_after_penalty_pct, 2, "%")} (95% CI ${ciText(r.ci95.profit_after_penalty_pct, 2)}).`;
    const worse = r.profit_after_penalty_pct < 0;
    return `<div class="cx-wline"><span class="cx-wico">${icon(r.variant === "weather_lag" ? "cloud" : "eye", 20)}</span><span class="cx-wname">${esc(r.variant === "weather_lag" ? "Today's weather" : "Perfect weather forecast")}</span><span class="cx-wval ${worse ? "bad" : "good"}">${icon(worse ? "down" : "up", 14)}profit ${fmtSigned(r.profit_after_penalty_pct, 2, "%")}</span><span class="cx-wval ${r.waste_pp > 0 ? "bad" : "good"}">${icon("trash", 14)}waste ${fmtSigned(r.waste_pp, 2, " pts")}</span>${info(tip)}</div>`;
  };
  const f1 = cx.forecast.filter((f) => f.horizon === 1);
  const fcTip = f1.map((f) => `${VARIANT_LABEL[f.variant]}, next-day forecast: WAPE ${pp(f.delta.wape_p50)} (CI over days ${ciText([100 * f.delta_ci95_days.wape_p50[0], 100 * f.delta_ci95_days.wape_p50[1]], 2, "")}), CRPS ${pp(f.delta.crps_scaled)}.`).join("\n");
  const seed = cx.seed_noise_max_abs.crps_scaled;
  return `<section class="vz-panel cx-weather">
    <h3 class="vz-title">${icon("cloud", 20)}Does adding weather help the order? ${info(`${fcTip}${seed !== undefined ? `\nFor scale: refitting without weather using other random seeds moves CRPS by at most ${pp(seed, 2)}.` : ""}`)}</h3>
    <div class="cx-verdict">${statusChip(v.tone, v.tone === "good" ? "check" : "alert", v.word)}<span class="muted">${rows.every((r) => r.waste_pp > 0 && r.profit_after_penalty_pct < 0) ? "Same shelf availability, more waste, less profit." : "Compared at the same shelf availability."}</span></div>
    ${rows.map(line).join("")}
  </section>`;
}

/** Per-category spread of one factor: one dot per category group on a shared axis, the all-items value as a tick. */
function dotStrip(cx: Context, factor: string): string {
  const rows = cx.effects.filter((e) => e.factor === factor && e.group !== "all").sort((a, b) => a.shift_pct - b.shift_pct);
  const all = cx.effects.find((e) => e.factor === factor && e.group === "all");
  if (!rows.length) return "";
  const lo = Math.min(0, ...rows.map((r) => r.shift_pct)) - 3;
  const hi = Math.max(0, ...rows.map((r) => r.shift_pct)) + 3;
  const at = (v: number) => (((v - lo) / (hi - lo)) * 100).toFixed(1);
  const cat = (r: ContextEffect) => Number(r.group.replace("cat_", ""));
  const tip = (r: ContextEffect) => `${groupName(cat(r))} (${r.n_series} items): ${fmtSigned(r.shift_pct, 1, "%")}, 95% CI ${ciText(r.ci95_pct)}`;
  // Dots closer than 4% of the axis stack upwards so none hides another.
  let prev = -Infinity;
  let lift = 0;
  const dots = rows
    .map((r) => {
      const x = Number(at(r.shift_pct));
      lift = x - prev < 4 ? lift + 1 : 0;
      prev = x;
      return `<i class="cx-dot${r.ci_includes_zero ? " flat" : ""}" style="left:${x}%;transform:translateY(${-14 * lift}px);background:${groupColor(cat(r))}" title="${esc(tip(r))}"></i>`;
    })
    .join("");
  const allTick = all ? `<i class="cx-dall" style="left:${at(all.shift_pct)}%" title="${esc(`All items: ${fmtSigned(all.shift_pct, 1, "%")}`)}"><span>all ${fmtSigned(Math.round(all.shift_pct), 0, "%")}</span></i>` : "";
  const key = rows
    .slice()
    .reverse()
    .map((r) => `<span class="cx-key" title="${esc(tip(r))}">${groupGlyph(cat(r), 18)}${esc(groupName(cat(r)))} <b>${fmtSigned(Math.round(r.shift_pct), 0, "%")}</b></span>`)
    .join("");
  return `<div class="cx-strip" role="img" aria-label="${esc(rows.map(tip).join("; "))}"><div class="cx-axis"><i class="cx-zero" style="left:${at(0)}%"></i>${allTick}${dots}</div><div class="cx-axis-l"><span>${fmtSigned(Math.round(lo + 3), 0, "%")}</span><span>${fmtSigned(Math.round(hi - 3), 0, "%")}</span></div></div><div class="cx-keys">${key}</div>`;
}

function bizHtml(cx: Context): string {
  const all = cx.effects.filter((e) => e.group === "all");
  const by = new Map(all.map((e) => [e.factor, e]));
  const pick = (c: (typeof BIZ_CARDS)[number]) => c.factors.map((f) => by.get(f)).filter((e): e is ContextEffect => !!e);
  const shown = BIZ_CARDS.flatMap(pick);
  const lo = Math.min(0, ...shown.map((e) => e.ci95_pct[0]));
  const hi = Math.max(0, ...shown.map((e) => e.ci95_pct[1]));
  const f = cx.facts;
  const head = pageHead(
    "Weekends and price cuts move demand; weather barely does",
    "Change against each item's own normal day.",
    `${cx.note} Arrows show changes whose 95% interval excludes zero; the bar under each number is that interval, with the zero line. Sample: ${cx.groups[0]?.n_series ?? ""} items, ${f.first_date ?? ""} to ${f.last_date ?? ""}.`,
  );
  const conf = [
    { ico: "thermo", text: `Temperature follows the season (correlation ${fmtNum(f.corr_daily_temperature_vs_day_index ?? NaN, 2)}).` },
    { ico: "rain", text: `Heavy-rain days all fall ${f.heavy_rain_dates?.[0] ?? ""} to ${f.heavy_rain_dates?.at(-1) ?? ""}.` },
    { ico: "pin", text: "The weather looks smoothed, and the city is anonymised." },
  ];
  return `${head}
    <div class="cx-cards">${BIZ_CARDS.map((c) => effectCard(c, pick(c), lo, hi)).join("")}</div>
    ${weatherCard(cx)}
    <section class="vz-panel"><h3 class="vz-title">${icon("megaphone", 20)}Promotion lift by product group ${info("Change on promotion days against the same item's non-promotion baseline, same day, per first-level category with at least 30 items. Hover a dot for its 95% interval. Faded dots: the interval includes zero.")}</h3>${dotStrip(cx, "promotion")}</section>
    <section class="vz-panel"><h3 class="vz-title">${icon("cloud", 20)}Why weather is hard to read here ${info("Weather moves with the season and the calendar in a 97-day window, so its own effect is hard to separate. The Local calendar & climate page shows why the dataset's weather is not raw daily weather.")}</h3>
      <div class="cx-conf">${conf.map((c) => `<div class="cx-conf-i"><span class="cx-ico">${icon(c.ico, 18)}</span><span>${esc(c.text)}</span></div>`).join("")}</div>
      <a class="cx-link" href="${hrefFor("local")}">${icon("arrow", 16)}Local calendar &amp; climate</a>
    </section>
    <div class="bm-more">${more(`<ul class="plain-list">${cx.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul><p class="muted" style="font-size:var(--fs-xs)">From results/context/metrics.json (scripts/context_effects.py).</p>`, "See every number")}</div>`;
}

/* Analyst */

function effectsTable(cx: Context, group: string): string {
  const rows = cx.effects.filter((e) => e.group === group);
  const ins = group === "all";
  return `<div class="table-wrap dt"><table><thead><tr><th>Factor</th><th>Kind</th><th class="num">Shift</th><th class="num">95% CI</th><th>CI over</th><th>Model</th>${ins ? `<th class="num">In-stock days only</th>` : ""}</tr></thead><tbody>${rows
    .map(
      (e) =>
        `<tr class="${e.ci_includes_zero ? "muted-row" : ""}"><td class="lab">${esc(e.label)}${fragile(e) ? ` <span class="pill warn">fragile</span>` : ""}</td><td>${esc(e.kind)}</td><td class="num">${fmtSigned(e.shift_pct, 1, "%")}</td><td class="num">${ciText(e.ci95_pct)}</td><td>${esc(e.ci_over)}</td><td>${esc(e.model)}</td>${ins ? `<td class="num">${e.in_stock ? `${fmtSigned(e.in_stock.shift_pct, 1, "%")} <span class="ci">(${ciText(e.in_stock.ci95_pct)})</span>` : "–"}</td>` : ""}</tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function forecastTable(rows: WeatherForecastRow[]): string {
  return `<div class="table-wrap dt"><table><thead><tr><th>Horizon · weather input</th>${FC_KEYS.map(([, l]) => `<th class="num">${l}: without → with</th><th class="num">Δ (CI days · CI series)</th>`).join("")}</tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td class="lab">h=${r.horizon} · ${esc(VARIANT_LABEL[r.variant] ?? r.variant)}</td>${FC_KEYS.map(
          ([k]) =>
            `<td class="num">${fmtShare(r.base[k], 2)} → ${fmtShare(r.with_weather[k], 2)}</td><td class="num">${pp(r.delta[k])} <span class="ci">(${ciText([100 * r.delta_ci95_days[k][0], 100 * r.delta_ci95_days[k][1]], 2, "")} · ${ciText([100 * r.delta_ci95_series[k][0], 100 * r.delta_ci95_series[k][1]], 2, "")})</span></td>`,
        ).join("")}</tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function replayTable(cx: Context): string {
  const rp = cx.replay;
  if (!rp) return "";
  const base = `<tr><td class="lab">No weather (base)</td><td>d</td><td class="num">${fmtNum(rp.base.d.waste_pct, 3)}%</td><td class="num">${fmtNum(rp.base.d.fill_rate_pct, 2)}%</td><td class="num">${fmtNum(rp.base.d.profit_after_switch_penalty, 1)}</td><td class="num">–</td><td class="num">–</td></tr><tr><td class="lab">No weather (base)</td><td>d_matched</td><td class="num">${fmtNum(rp.base.d_matched.waste_pct, 3)}%</td><td class="num">${fmtNum(rp.base.d_matched.fill_rate_pct, 2)}%</td><td class="num">${fmtNum(rp.base.d_matched.profit_after_switch_penalty, 1)}</td><td class="num">–</td><td class="num">–</td></tr>`;
  return `<div class="table-wrap dt"><table><thead><tr><th>Weather input</th><th>Policy</th><th class="num">Waste</th><th class="num">Fill rate</th><th class="num">Profit after penalty</th><th class="num">Δ waste pp (95% CI)</th><th class="num">Δ profit % (95% CI)</th></tr></thead><tbody>${base}${rp.rows
    .map(
      (r) =>
        `<tr><td class="lab">${esc(VARIANT_LABEL[r.variant] ?? r.variant)}</td><td>${esc(r.policy)}</td><td class="num">${fmtNum(r.kpis.waste_pct, 3)}%</td><td class="num">${fmtNum(r.kpis.fill_rate_pct, 2)}%</td><td class="num">${fmtNum(r.kpis.profit_after_switch_penalty, 1)}</td><td class="num">${fmtSigned(r.waste_pp, 3)} <span class="ci">(${ciText(r.ci95.waste_pp, 3, "")})</span></td><td class="num">${fmtSigned(r.profit_after_penalty_pct, 2, "%")} <span class="ci">(${ciText(r.ci95.profit_after_penalty_pct, 2)})</span></td></tr>`,
    )
    .join("")}</tbody></table></div><p class="note">${esc(rp.policy)}; matched: ${esc(rp.matched)} (${fmtNum(rp.target_fill_rate_pct, 2)}%). Formula units: price 1.0, cost 0.70 per unit.</p>`;
}

function factsTable(cx: Context): string {
  const show = (v: unknown): string => (Array.isArray(v) ? v.join(", ") : typeof v === "number" ? (Number.isInteger(v) ? String(v) : fmtNum(v, 3)) : typeof v === "object" && v ? Object.entries(v).map(([k, x]) => `${k}: ${typeof x === "number" ? fmtNum(x, Number.isInteger(x) ? 0 : 3) : String(x)}`).join(" · ") : String(v));
  return `<div class="kv">${Object.entries(cx.facts)
    .map(([k, v]) => `<div><dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(show(v))}</dd></div>`)
    .join("")}</div>`;
}

function analystHtml(cx: Context, group: string): string {
  const opts = cx.groups.map((g) => ({ value: g.group, label: g.group === "all" ? `All (${g.n_series})` : `cat ${g.group.slice(4)} (${g.n_series})` }));
  return `<div class="page-head"><span class="eyebrow">Demand drivers</span><h1>What moves demand, and does weather help the forecast?</h1>
      <p>${esc(cx.note)} Model A (day-level factors) is a weighted least-squares fit with 7-day block bootstrap intervals; model B (promotion, discount) compares items within the same day with a bootstrap over series.</p></div>
    <section class="sec panel"><div class="sec-head"><div><h2>Effects against the item's own baseline</h2><p>Rows with an interval that includes zero are greyed. "Fragile": the in-stock-only check loses the effect.</p></div>${segmented("cx-group", opts, group, "Category group")}</div><div id="cx-effects">${effectsTable(cx, group)}</div></section>
    <section class="sec panel"><div class="sec-head"><div><h2>Weather in the forecast (conformal LightGBM)</h2><p>Same protocol as forecast.py, weather columns ${esc((cx.weather_columns ?? []).join(", "))} appended. The no-weather rerun ${cx.base_reproduces ? "reproduces results/forecast/metrics.json exactly" : "does not match results/forecast/metrics.json"}. Seed noise (max |Δ|): CRPS ${pp(cx.seed_noise_max_abs.crps_scaled ?? NaN, 3)}, WAPE ${pp(cx.seed_noise_max_abs.wape_p50 ?? NaN, 3)}.</p></div></div>${forecastTable(cx.forecast)}</section>
    <section class="sec panel"><div class="sec-head"><div><h2>Replay of policy d with weather inputs</h2><p>Paired bootstrap over series against the no-weather run.</p></div></div>${replayTable(cx)}</section>
    <section class="sec panel"><h2 style="font-size:var(--fs-md)">Facts and confounders</h2>${factsTable(cx)}</section>
    <section class="sec panel"><h2 style="font-size:var(--fs-md)">Takeaways (verbatim from metrics.json)</h2><ul class="plain-list">${cx.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section>`;
}

export async function createContext(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page cx">${skeleton(3)}</div>`;
  const page = el.querySelector<HTMLElement>(".page")!;
  let started = false;
  bindAsk(page, "context");

  async function render(api: ReadyApi): Promise<void> {
    const cx = await getContext(api);
    if (!cx.available) {
      page.innerHTML = `<div class="callout"><b>Not loaded yet</b><p>Run <code>uv run scripts/context_effects.py</code>, then <code>make load-local</code>.</p></div>`;
      return;
    }
    if (isBiz()) {
      page.innerHTML = bizHtml(cx);
      showAsk(page, CONTEXT_QUESTIONS);
      return;
    }
    page.innerHTML = analystHtml(cx, "all");
    showAsk(page, CONTEXT_QUESTIONS);
    onSegment(page, "cx-group", (g) => {
      try {
        page.querySelector<HTMLElement>("#cx-effects")!.innerHTML = effectsTable(cx, g);
      } catch (err) {
        page.querySelector<HTMLElement>("#cx-effects")!.innerHTML = errorBox("Could not show this group", err);
      }
    });
  }

  return {
    el,
    show(_route: Route) {
      if (started) return;
      started = true;
      void withApi(ctx, page, "context", render);
    },
  };
}
