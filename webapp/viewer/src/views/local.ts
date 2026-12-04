/**
 * "Local calendar & climate" (Business) / "Calendar & city" (Analyst): the official 2024 China calendar against the
 * dataset's holiday_flag, demand by day type, and how far the weather narrows down which city city 0 is. Every number
 * comes from GET /api/local (results/local/metrics.json and the tables local_days, city_match, city_weather); Business
 * mode only rounds.
 */
import "../styles/biz-context.css";
import type { AppContext, View } from "../app";
import { bindAsk, showAsk } from "../agent-bridge";
import type { ReadyApi } from "../api";
import { getLocal } from "../api";
import type { Layer } from "../charts";
import { legendHtml, mountPlot } from "../charts";
import { dayToDate, esc, fmtNum, fmtSigned, q } from "../domain";
import { icon } from "../icons";
import { isBiz } from "../mode";
import { LOCAL_QUESTIONS } from "../questions";
import type { Route } from "../router";
import type { Local, LocalClass, LocalDay, OfficialDay } from "../types";
import { skeleton, withApi } from "../ui";
import type { BarRow } from "../viz";
import { bars, info, more, pageHead, statCard, statusChip } from "../viz";

const OFFICIAL_LABEL: Record<OfficialDay, string> = {
  workday: "Working day",
  weekend: "Weekend",
  public_holiday: "Public holiday",
  makeup_workday: "Make-up working day",
};
const OFFICIAL_KINDS = new Set(["public_holiday", "makeup_workday"]);
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WX = { city0: "#0f766e", match: "#94a3b8", rain0: "#0ea5e9", rainM: "#cbd5e1" };

/** Plain names for the class keys of results/local/metrics.json; calendar entry names are shown as they are. */
const CLASS_LABEL: Record<string, string> = {
  normal_weekday: "Normal weekday",
  normal_saturday: "Normal Saturday",
  normal_sunday: "Normal Sunday",
  normal_weekend: "Normal weekend day",
  public_holiday_all: "Public-holiday days",
  makeup_workday_all: "Make-up working days",
};
const classLabel = (k: string): string => CLASS_LABEL[k] ?? k;
const pct0 = (v: number): string => fmtSigned(Math.round(v), 0, "%");
const ciText = (ci: [number, number] | null, d = 1): string => (ci ? `${fmtSigned(ci[0], d, "%")} to ${fmtSigned(ci[1], d, "%")}` : "–");
const share = (v: number): string => `${Math.round(v * 100)}%`;

function dayTip(d: LocalDay, cls: Map<string, LocalClass>): string {
  const ev = d.events.length ? ` · ${d.events.join("; ")}` : "";
  const own = d.events.map((e) => cls.get(e)).find((c) => c && c.n_days === 1);
  const dem = own ? ` · demand ${fmtSigned(own.shift_pct, 1, "%")} vs normal weekdays` : "";
  const flag = `dataset flag: ${d.holiday_flag ? "day off" : "working day"}${d.flag_agrees ? "" : " (wrong)"}`;
  return `${d.weekday} ${d.dt} · ${OFFICIAL_LABEL[d.official]} · ${flag}${dem}${ev}`;
}

/** Month grids (Monday first) over the period; days outside it are faded. */
function calendarStrip(lc: Local): string {
  const cls = new Map(lc.classes.map((c) => [c.key, c]));
  const byDate = new Map(lc.days.map((d) => [d.dt, d]));
  const kind = new Map(lc.calendar.map((c) => [c.name, c.kind]));
  const first = lc.days[0]!.dt;
  const last = lc.days.at(-1)!.dt;
  const months: { y: number; m: number }[] = [];
  for (let y = Number(first.slice(0, 4)), m = Number(first.slice(5, 7)) - 1; `${y}-${String(m + 1).padStart(2, "0")}` <= last.slice(0, 7); m === 11 ? (y++, (m = 0)) : m++) months.push({ y, m });
  const grid = ({ y, m }: { y: number; m: number }) => {
    const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
    const slots: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: n }, (_, i) => `${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`)];
    while (slots.length % 7) slots.push(null);
    const cells = WD.map((w) => `<span class="lc-wd">${w[0]}</span>`);
    for (let wk = 0; wk < slots.length; wk += 7) {
      const week = slots.slice(wk, wk + 7);
      if (!week.some((iso) => iso && byDate.has(iso))) continue; // only weeks that touch the period
      for (const iso of week) {
        const d = iso ? byDate.get(iso) : undefined;
        if (!iso) cells.push(`<span class="lc-d pad"></span>`);
        else if (!d) cells.push(`<span class="lc-d out" aria-hidden="true">${Number(iso.slice(8))}</span>`);
        else {
          const marks = `${d.holiday_flag ? `<i class="lc-flag"></i>` : ""}${d.events.some((e) => !OFFICIAL_KINDS.has(kind.get(e) ?? "")) ? `<i class="lc-ev"></i>` : ""}`;
          cells.push(`<span class="lc-d ${d.official}${d.flag_agrees ? "" : " wrong"}" title="${esc(dayTip(d, cls))}">${Number(iso.slice(8))}${marks}</span>`);
        }
      }
    }
    return `<div class="lc-month"><b>${MONTHS[m]} ${y}</b><div class="lc-grid">${cells.join("")}</div></div>`;
  };
  const legend = `<div class="lc-legend">
      <span><i class="lc-d workday"></i>Working day</span><span><i class="lc-d weekend"></i>Weekend</span>
      <span><i class="lc-d public_holiday"></i>Public holiday</span><span><i class="lc-d makeup_workday"></i>Make-up working day</span>
      <span><i class="lc-sw-flag"></i>Dataset says day off</span><span><i class="lc-sw-ev"></i>Dated event (618, exams, …)</span>
      <span><i class="lc-d wrong"></i>Dataset flag is wrong</span></div>`;
  return `<div class="lc-cal" role="img" aria-label="${esc(`Calendar ${first} to ${last}: official day types against the dataset's holiday flag`)}">${months.map(grid).join("")}</div>${legend}`;
}

function trapRow(lc: Local): string {
  const cls = new Map(lc.classes.map((c) => [c.key, c]));
  const wrong = lc.days.filter((d) => !d.flag_agrees);
  return `<div class="lc-trap">${wrong
    .map((d) => {
      const own = d.events.map((e) => cls.get(e)).find((c) => c && c.n_days === 1);
      const dem = own ? `Demand ${pct0(own.shift_pct)}: weekday-like.` : "";
      return `<div class="lc-trap-i" title="${esc(dayTip(d, cls))}"><span class="lc-d makeup_workday wrong">${Number(d.dt.slice(8))}</span><b>${esc(`${d.weekday} ${Number(d.dt.slice(8))} ${MONTHS[Number(d.dt.slice(5, 7)) - 1]}: official working day`)}</b><span>${esc(`Dataset says day off. ${dem}`)}</span></div>`;
    })
    .join("")}</div>`;
}

const DAY_TYPE_ROWS: { key: string; label?: string; color: string }[] = [
  { key: "normal_weekday", color: "#cbd5e1" },
  { key: "makeup_workday_all", color: "#f59e0b" },
  { key: "Qingming Festival", label: "Qingming", color: "#16a34a" },
  { key: "Dragon Boat Festival", label: "Dragon Boat", color: "#16a34a" },
  { key: "Labour Day", color: "#16a34a" },
  { key: "normal_saturday", color: "#64748b" },
  { key: "normal_sunday", color: "#64748b" },
];

function dayTypeBars(lc: Local): string {
  const cls = new Map(lc.classes.map((c) => [c.key, c]));
  const rows: BarRow[] = DAY_TYPE_ROWS.flatMap((r) => {
    const c = cls.get(r.key);
    if (!c) return [];
    return [{ label: r.label ?? classLabel(r.key), value: Math.max(0, c.shift_pct), text: r.key === "normal_weekday" ? "base" : pct0(c.shift_pct), color: r.color, muted: r.key === "normal_weekday", title: `${classLabel(r.key)} (${c.n_days} days): ${fmtSigned(c.shift_pct, 1, "%")} vs normal weekdays, 95% CI ${ciText(c.ci95_series_pct)}` }];
  });
  return bars(rows, { aria: "Demand by day type against normal weekdays" });
}

function cityPanel(lc: Local): string {
  const c = lc.city;
  if (!c) return "";
  const undetermined = c.verdict === "undetermined";
  const regions = Object.entries(c.best_score_by_region.daily).sort((a, b) => b[1] - a[1]);
  const top = c.ranking.slice(0, 5);
  const lag = Object.values(c.lag1_autocorr_open_meteo);
  const wc = c.weather_check as Record<string, number>;
  const why = `City 0's day-to-day temperature swings have a lag-1 autocorrelation of ${fmtNum(wc["lag1_autocorr_temp_anomaly_dataset"] ?? NaN, 2)}; real weather in the candidate cities has ${fmtNum(Math.min(...lag), 2)} to ${fmtNum(Math.max(...lag), 2)}. Its rain is never exactly zero (share of zero-rain days ${share(wc["dataset_share_days_precip_zero"] ?? NaN)}). The data's weather looks smoothed with day-level noise added, which caps any city match.`;
  const tip = `${lc.note} City 0's daily weather was matched against ${c.ranking.length} candidate cities (cited Dingdong cities plus cities it left, as controls). Score = mean of three correlations (temperature, rain, humidity). A city is named only if it ranks first in at least ${share(c.separation_threshold)} of ${c.n_boot} bootstrap runs. (inferred) City 0 holds ${c.store_share.city0_stores} of ${c.store_share.all_stores} stores and Dingdong is headquartered in Shanghai: a plausible guess, not a confirmed one.`;
  const regionRows: BarRow[] = regions.map(([r, v], i) => ({ label: r.startsWith("Shanghai/") ? "Shanghai area" : r.replace(/ \(.*\)/, ""), value: Math.max(0, v), text: fmtNum(v, 2), color: i === 0 ? "#0f766e" : "#cbd5e1", muted: i > 0, title: `${r}: best daily match score ${fmtNum(v, 3)}` }));
  const cityRows: BarRow[] = top.map((r, i) => ({ label: r.city, value: Math.max(0, r.daily_score), text: `${fmtNum(r.daily_score, 3)} · ${share(r.daily_first_share)} first`, color: i === 0 ? "#0f766e" : "#94a3b8", muted: i > 0, title: `${r.city} (${r.region}): score ${fmtNum(r.daily_score, 3)}; first in ${share(r.daily_first_share)} of bootstrap runs` }));
  return `<section class="vz-panel"><h3 class="vz-title">${icon("pin", 20)}Which city is city 0? ${info(tip)}</h3>
    <div class="lc-city">
      <div>
        <div class="lc-verdict">${statusChip(undetermined ? "warn" : "good", undetermined ? "alert" : "check", undetermined ? "No single city" : "Identified")}${statusChip("neutral", "pin", "China")}</div>
        <div class="lc-region">Likely the ${esc(c.daily.region_of_best)} region</div>
        <p class="lc-sub">${esc(`First in ${share(c.daily.bootstrap_share_region_first)} of daily and ${share(c.weekly.bootstrap_share_region_first)} of weekly runs.`)}</p>
        <div class="lc-why"><span class="cx-ico">${icon("cloud", 18)}</span><span>The data's weather looks smoothed, so no city stands out.</span>${info(why)}</div>
      </div>
      <div>
        <h4>Best weather match by region</h4>${bars(regionRows, { aria: "Best daily weather match score by region" })}
        <h4 style="margin-top:var(--s-4)">Closest cities, day by day</h4>${bars(cityRows, { aria: "Top five candidate cities by daily match score" })}
      </div>
    </div></section>`;
}

function weatherPlots(page: HTMLElement, lc: Local): void {
  const w = lc.weather;
  const host = page.querySelector<HTMLElement>("#lc-temp");
  const rainHost = page.querySelector<HTMLElement>("#lc-rain");
  if (!w || !host || !rainHost) return;
  const city0 = w.series.find((s) => s.source === "dataset");
  const match = w.series.find((s) => s.city === lc.city?.daily.best);
  if (!city0 || !match) return;
  const dayOf = new Map(lc.days.map((d) => [d.dt, d.day]));
  const xs = (pts: typeof city0.points) => pts.map((p) => dayOf.get(p.dt) ?? NaN);
  const onset = lc.calendar.find((c) => /plum-rain/i.test(c.name));
  const onsetDay = onset ? dayOf.get(onset.start) : undefined;
  const xFmt = (v: number) => {
    const d = dayToDate(v);
    return `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
  };
  const vline: Layer[] = onsetDay !== undefined ? [{ kind: "vline", x: onsetDay, color: "#6366f1", dash: "4 3", label: "plum rain" }] : [];
  mountPlot(host, () => ({
    layers: [
      ...vline,
      { kind: "line", x: xs(match.points), y: match.points.map((p) => p.temperature), color: WX.match, width: 1.8, name: match.city },
      { kind: "line", x: xs(city0.points), y: city0.points.map((p) => p.temperature), color: WX.city0, width: 2.4, name: "city 0" },
    ],
    height: 220,
    yZero: false,
    xFmt,
    yFmt: (v) => `${fmtNum(v, 0)}°`,
    yLabel: "°C",
    aria: `Daily mean temperature: city 0 (dataset) against ${match.city} (Open-Meteo)`,
  }));
  mountPlot(rainHost, () => ({
    layers: [
      ...vline,
      { kind: "bars", x: xs(match.points), y: match.points.map((p) => p.precipitation), color: WX.rainM, name: match.city, titles: match.points.map((p) => `${p.dt} ${match.city}: ${fmtNum(p.precipitation, 1)} mm`) },
      { kind: "line", x: xs(city0.points), y: city0.points.map((p) => p.precipitation), color: WX.rain0, width: 2, name: "city 0" },
    ],
    height: 160,
    xFmt,
    yLabel: "rain",
    aria: `Daily rain: city 0 (dataset, unit unknown) against ${match.city} (Open-Meteo, mm)`,
  }));
}

function bizHtml(lc: Local): string {
  const f = lc.flag!;
  const cls = new Map(lc.classes.map((c) => [c.key, c]));
  const mk = cls.get("makeup_workday_all");
  const hol = cls.get("public_holiday_all");
  const wkd = cls.get("normal_weekend");
  const head = pageHead(
    "The data's holiday flag marks two working days as days off",
    "Official 2024 China calendar against the data, day by day.",
    `${lc.note} China moves working days around public holidays (make-up working days, 调休). The flag is shared by all 18 cities, so every store gets the same error.`,
  );
  const cards = `<div class="stat-row">
      ${statCard({ ico: "check", tone: "good", big: `${f.n_agree} of ${f.n_days}`, label: "Days where the flag matches", info: `The dataset's holiday_flag is 1 on every weekend (${f.by_official_type.weekend.n_flagged} of ${f.by_official_type.weekend.n_days}) and every public-holiday day (${f.by_official_type.public_holiday.n_flagged} of ${f.by_official_type.public_holiday.n_days}), and on ${f.by_official_type.makeup_workday.n_flagged} of ${f.by_official_type.makeup_workday.n_days} make-up working days.` })}
      ${mk ? statCard({ ico: "swap", tone: "warn", big: pct0(mk.shift_pct), label: "Make-up working days: demand like a weekday", info: `Make-up working days (${mk.n_days}): demand ${fmtSigned(mk.shift_pct, 1, "%")} vs normal weekdays (95% CI ${ciText(mk.ci95_series_pct)}). Normal Sundays: ${fmtSigned(cls.get("normal_sunday")?.shift_pct ?? NaN, 1, "%")}.` }) : ""}
      ${hol && wkd ? statCard({ ico: "flag", tone: "neutral", big: `${pct0(hol.shift_pct)} <small>vs ${pct0(wkd.shift_pct)}</small>`, label: "Holiday days lift demand less than weekends", info: `Public-holiday days (${hol.n_days}): ${fmtSigned(hol.shift_pct, 1, "%")} (95% CI ${ciText(hol.ci95_series_pct)}). Normal weekend days (${wkd.n_days}): ${fmtSigned(wkd.shift_pct, 1, "%")} (95% CI ${ciText(wkd.ci95_series_pct)}).` }) : ""}
    </div>`;
  const r618 = lc.classes.find((c) => c.key.startsWith("618 run-up"));
  const wxAttr = lc.weather?.attribution ?? "";
  return `<div class="bm-chip-row">${statusChip("neutral", "pin", "Dingdong Maicai · China · 2024")}</div>
    ${head}
    <section class="vz-panel"><h3 class="vz-title">${icon("calendar", 20)}Official calendar vs the data's flag ${info("Colours: the official day type from the State Council's 2024 holiday notice. Dot: the dataset says the day is off. Red ring: the dataset's flag disagrees with the official calendar. Hover a day for details.")}</h3>
      ${calendarStrip(lc)}
      ${trapRow(lc)}
    </section>
    ${cards}
    <section class="vz-panel"><h3 class="vz-title">${icon("basket", 20)}Demand by day type ${info(`Recovered demand against normal weekdays, promotion-free items only. Hover a bar for its 95% interval.${r618 ? ` 618 run-up weekdays (${r618.n_days}): ${fmtSigned(r618.shift_pct, 1, "%")} (95% CI ${ciText(r618.ci95_series_pct)}), no effect.` : ""}`)}</h3>${dayTypeBars(lc)}</section>
    ${cityPanel(lc)}
    <section class="vz-panel lc-wx"><h3 class="vz-title">${icon("thermo", 20)}City 0's weather against its closest match ${info(`City 0: the dataset's daily values (mean over its stores). Match: the Open-Meteo archive for the best daily match. The dashed line marks Shanghai's official plum-rain onset. The dataset's rain unit is unknown. ${wxAttr}.`)}</h3>
      <div class="plot" id="lc-temp"></div>
      <div class="plot" id="lc-rain"></div>
      ${legendHtml([{ name: "city 0 (dataset)", color: WX.city0 }, { name: `${lc.city?.daily.best ?? ""} (Open-Meteo)`, color: WX.match }, { name: "rain, city 0", color: WX.rain0 }, { name: `rain, ${lc.city?.daily.best ?? ""}`, color: WX.rainM, kind: "bar" }])}
      <p class="lc-attr">${esc(wxAttr)}</p>
    </section>
    <div class="bm-more">${more(`<ul class="plain-list">${lc.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul><p class="muted" style="font-size:var(--fs-xs)">From results/local/metrics.json (scripts/local_context.py).</p>`, "See every number")}</div>`;
}

/* Analyst */

function analystHtml(lc: Local): string {
  const f = lc.flag!;
  const c = lc.city!;
  const calRows = lc.calendar
    .map((e) => `<tr><td class="lab">${esc(e.name)}</td><td>${esc(e.kind)}</td><td>${esc(e.start)}${e.end !== e.start ? ` – ${esc(e.end)}` : ""}</td><td>${esc(e.verified)}</td><td>${e.source_url ? `<a href="${esc(e.source_url)}" target="_blank" rel="noopener">${esc(e.source)}</a>` : esc(e.source)}</td><td>${esc(e.note ?? "")}</td></tr>`)
    .join("");
  const flagRows = (Object.entries(f.by_official_type) as [OfficialDay, { n_days: number; n_flagged: number }][])
    .map(([k, v]) => `<tr><td class="lab">${esc(OFFICIAL_LABEL[k])}</td><td class="num">${v.n_days}</td><td class="num">${v.n_flagged}</td></tr>`)
    .join("");
  const clsRows = lc.classes
    .map((k) => `<tr><td class="lab">${esc(classLabel(k.key))}</td><td class="num">${k.n_days}</td><td class="num">${fmtSigned(k.shift_pct, 1, "%")}</td><td class="num">${ciText(k.ci95_series_pct)}</td><td class="num">${ciText(k.ci95_blocks_pct)}</td><td class="num">${k.in_stock_shift_pct === null ? "–" : fmtSigned(k.in_stock_shift_pct, 1, "%")} <span class="ci">(${ciText(k.in_stock_ci95_pct)})</span></td></tr>`)
    .join("");
  const cityRows = c.ranking
    .map((r) => `<tr class="${r.daily_rank === 1 ? "hl" : ""}"><td class="lab">${esc(r.city)}</td><td>${esc(r.region)}</td><td>${esc(r.role)}</td><td class="num">${r.daily_rank}</td><td class="num">${fmtNum(r.daily_score, 3)}</td><td class="num">${fmtNum(r.daily_temp_r, 2)} · ${fmtNum(r.daily_precip_spearman, 2)} · ${fmtNum(r.daily_humidity_r, 2)}</td><td class="num">${share(r.daily_first_share)}</td><td class="num">${r.weekly_rank}</td><td class="num">${fmtNum(r.weekly_score, 3)}</td><td class="num">${share(r.weekly_first_share)}</td></tr>`)
    .join("");
  const show = (v: unknown): string => (typeof v === "number" ? fmtNum(v, Number.isInteger(v) ? 0 : 3) : typeof v === "object" && v ? Object.entries(v).map(([k, x]) => `${k}: ${typeof x === "number" ? fmtNum(x, 3) : String(x)}`).join(" · ") : String(v));
  const kv = (o: Record<string, unknown>) => `<div class="kv">${Object.entries(o).map(([k, v]) => `<div><dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(show(v))}</dd></div>`).join("")}</div>`;
  return `<div class="page-head"><span class="eyebrow">Calendar &amp; city</span><h1>The official 2024 China calendar, the holiday_flag trap and city 0</h1>
      <p>${esc(lc.note)} Scope: ${esc(lc.scope ?? "")}.</p></div>
    <section class="sec panel"><div class="sec-head"><div><h2>Calendar entries and sources</h2><p>context/local/calendar_cn_2024.csv; "verified" says how each date was checked.</p></div></div>
      <div class="table-wrap dt"><table><thead><tr><th>Entry</th><th>Kind</th><th>Dates</th><th>Verified</th><th>Source</th><th>Note</th></tr></thead><tbody>${calRows}</tbody></table></div></section>
    <section class="sec panel"><div class="sec-head"><div><h2>holiday_flag against the official day type</h2><p>${f.n_agree} of ${f.n_days} days agree; all 18 cities share one flag per day: ${f.all_cities_share_one_flag ? "yes" : "no"}. Disagreements: ${esc(f.disagreements.map((d) => `${d.date} (${d.weekday}, ${d.official}, flag ${d.holiday_flag})`).join("; "))}.</p></div></div>
      <div class="table-wrap dt"><table><thead><tr><th>Official day type</th><th class="num">Days</th><th class="num">Flagged off</th></tr></thead><tbody>${flagRows}</tbody></table></div></section>
    <section class="sec panel"><div class="sec-head"><div><h2>Demand by day class vs normal weekdays</h2><p>Recovered demand / its normal-weekday baseline (7 days either side, promotion-free). CIs: bootstrap over series and over 7-day blocks (classes with enough days). Last column: observed sales on in-stock series-days only.</p></div></div>
      <div class="table-wrap dt"><table><thead><tr><th>Class</th><th class="num">Days</th><th class="num">Shift</th><th class="num">95% CI series</th><th class="num">95% CI 7-day blocks</th><th class="num">In-stock only</th></tr></thead><tbody>${clsRows}</tbody></table></div></section>
    <section class="sec panel"><div class="sec-head"><div><h2>City 0 against ${c.ranking.length} candidate cities: ${esc(c.verdict)}</h2><p>Score = mean of temperature-anomaly r, rain Spearman and humidity-anomaly r. First = share of ${c.n_boot} 7-day block bootstraps with the city ranked first (bar: ${share(c.separation_threshold)}). Daily best ${esc(c.daily.best)} (${share(c.daily.bootstrap_share_top_first)}; region ${share(c.daily.bootstrap_share_region_first)}); weekly best ${esc(c.weekly.best)} (${share(c.weekly.bootstrap_share_top_first)}; region ${share(c.weekly.bootstrap_share_region_first)}).</p></div></div>
      <div class="table-wrap dt"><table><thead><tr><th>City</th><th>Region</th><th>Role</th><th class="num">Daily rank</th><th class="num">Daily score</th><th class="num">r temp · ρ rain · r hum</th><th class="num">First (daily)</th><th class="num">Weekly rank</th><th class="num">Weekly score</th><th class="num">First (weekly)</th></tr></thead><tbody>${cityRows}</tbody></table></div></section>
    <section class="sec panel"><h2 style="font-size:var(--fs-md)">Weather checks against the best daily match</h2>${kv(c.weather_check)}<h3 style="font-size:var(--fs-sm);margin-top:var(--s-4)">Plum rain</h3>${kv(c.plum_rain)}</section>
    <section class="sec panel lc-wx"><h2 style="font-size:var(--fs-md)">Daily weather: city 0 against ${esc(c.daily.best)}</h2><div class="plot" id="lc-temp"></div><div class="plot" id="lc-rain"></div>
      ${legendHtml([{ name: "city 0 (dataset)", color: WX.city0 }, { name: `${c.daily.best} (Open-Meteo)`, color: WX.match }, { name: "rain, city 0 (unit unknown)", color: WX.rain0 }, { name: `rain, ${c.daily.best} (mm)`, color: WX.rainM, kind: "bar" }])}
      <p class="lc-attr">${esc(lc.weather?.attribution ?? "")}</p></section>
    <section class="sec panel"><h2 style="font-size:var(--fs-md)">Takeaways (verbatim from metrics.json)</h2><ul class="plain-list">${lc.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section>`;
}

export async function createLocal(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page cx lc">${skeleton(3)}</div>`;
  const page = q(el, ".page");
  let started = false;
  bindAsk(page, "local");

  async function render(api: ReadyApi): Promise<void> {
    const lc = await getLocal(api);
    if (!lc.available || !lc.flag || !lc.city) {
      page.innerHTML = `<div class="callout"><b>Not loaded yet</b><p>Run <code>uv run scripts/local_context.py</code>, then <code>make load-local</code>.</p></div>`;
      return;
    }
    page.innerHTML = isBiz() ? bizHtml(lc) : analystHtml(lc);
    showAsk(page, LOCAL_QUESTIONS);
    weatherPlots(page, lc);
  }

  return {
    el,
    show(_route: Route) {
      if (started) return;
      started = true;
      void withApi(ctx, page, "local", render);
    },
  };
}
