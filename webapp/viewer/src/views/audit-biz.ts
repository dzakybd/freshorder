/**
 * Business-mode "Hidden lost sales": pictogram stat cards, a day-part view of when shelves run empty, a two-series chart for
 * one item and a before/after bar for the recovery test. Every number comes from the audit and series APIs; only rounded.
 */
import { niceTicks } from "../charts";
import { dayToDate, esc, fmtInt, fmtNum, fmtShare } from "../domain";
import { icon } from "../icons";
import type { Audit, SeriesDays } from "../types";
import { aboutPct, bars, info, statCard } from "../viz";
import { iconAt, moonIcon, sunriseIcon, sunsetIcon } from "./biz-svg";

const TEXT = "#5b6b62";
const GREEN = "#16a34a";
const AMBER = "#b45309";
const HOT = "#e2531f";
const GREY = "#b6c2ba";
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const dayLabel = (i: number): string => new Date(`${dayToDate(i)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const halo = (x: number, y: number, s: string, o: { anchor?: string; color?: string; size?: number; weight?: number } = {}): string =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${o.anchor ?? "start"}" fill="${o.color ?? TEXT}" font-size="${o.size ?? 10.5}" font-weight="${o.weight ?? 600}" paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round">${esc(s)}</text>`;
const wrap = (s: string, max: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const w of s.split(" ")) {
    if (line && (line + " " + w).length > max) (out.push(line), (line = w));
    else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
};

/** "Over 4 in 10": the share rounded to tenths of the item-days, as a count out of 10. */
export const inTen = (share: number | null): number => Math.round((share ?? 0) * 10);

/* Three icon cards */

function shelfPictogram(flagged: number): string {
  const cells = Array.from({ length: 10 }, (_, i) => (i < flagged ? `<span class="au-shelf out" title="empty shelf">${icon("emptyshelf", 22)}</span>` : `<span class="au-shelf">${icon("shelf", 22)}</span>`)).join("");
  return `<div class="au-shelves" role="img" aria-label="${flagged} of 10 item-days had an empty shelf">${cells}</div>`;
}

export function statRow(au: Audit): string {
  const m = au.metrics;
  const so = m.stockout;
  const cens = m.censoring;
  const anySt = num(so["series_days_with_any_oos_hour_share"]);
  const ratio = cens.mean_sale_oos_days_vs_clean_days;
  const uplift = num(au.uncensor.real_data["uplift_total_pct"]);
  const out = inTen(anySt);
  const more = Math.round((ratio - 1) * 100);
  const aboutUp = uplift === null ? null : aboutPct(uplift);
  const cards = [
    statCard({
      ico: "emptyshelf",
      tone: "bad",
      label: "Item-days with an empty shelf",
      big: `${out} in 10`,
      visual: shelfPictogram(out),
      info: `${fmtShare(anySt)} of item-days (one item, one store, one day) had at least one empty-shelf hour. ${fmtShare(num(so["oos_hours_share_of_6_22_hours"]))} of item-hours between 06:00 and 22:00 were empty, and ${fmtShare(num(so["series_with_any_full_day_oos_share"]))} of items had a fully empty day.`,
    }),
    statCard({
      ico: "clock",
      tone: "warn",
      label: "Busy days run out first",
      big: `${more}% <small>more sold</small>`,
      visual: bars(
        [
          { label: "Other days", value: 100, text: "100", color: GREY, muted: true },
          { label: "Empty-shelf days", value: 100 * ratio, text: String(Math.round(100 * ratio)), color: "#f59e0b" },
        ],
        { aria: `Empty-shelf days sold ${more}% more than other days` },
      ),
      info: `On days with an empty-shelf hour, average sales were ${fmtNum(ratio, 2)} times those of other days. Those days carry ${fmtShare(cens.share_of_sales_on_days_with_any_oos)} of all sales.`,
    }),
    statCard({
      ico: "eye",
      tone: "good",
      label: "Real demand is above recorded sales",
      big: aboutUp === null ? "–" : `about ${aboutUp}% <small>more</small>`,
      visual: uplift === null ? "" : `<div class="au-stack" role="img" aria-label="Recorded sales plus the demand they hid"><i class="seen" style="flex:100">sold</i><i class="hidden" style="flex:${uplift.toFixed(1)}"></i></div>`,
      info: `Estimated demand is ${uplift === null ? "–" : fmtNum(uplift, 1)}% above recorded sales overall and ${fmtNum(num(au.uncensor.real_data["uplift_on_stockout_days_pct"]), 1)}% on empty-shelf days. It is an estimate, not an observation.`,
    }),
  ];
  return `<div class="stat-row au-cards">${cards.join("")}</div>`;
}

/* When shelves run empty: 24 bars grouped in day parts */

export interface HourProfile {
  byHour: number[];
  peak: number;
  top: Set<number>;
  part: string;
}

export function hourProfile(share: (number | null)[][]): HourProfile | null {
  if (!share.length) return null;
  const byHour = Array.from({ length: 24 }, (_, h) => share.reduce((a, d) => a + (d[h] ?? 0), 0) / share.length);
  const day = byHour.map((v, h) => ({ v, h })).filter((x) => x.h >= 6 && x.h < 22);
  const ranked = [...day].sort((a, b) => b.v - a.v);
  const peak = ranked[0]?.h ?? 21;
  return { byHour, peak, top: new Set(ranked.slice(0, 3).map((x) => x.h)), part: peak < 12 ? "morning" : peak < 18 ? "afternoon" : "evening" };
}

const hh = (h: number): string => `${String(h).padStart(2, "0")}:00`;

export function dayPartSvg(w: number, p: HourProfile, storeId: number): string {
  const compact = w < 480;
  const padX = 6;
  const bw = (w - padX * 2) / 24;
  const head = 30;
  const barsTop = head + 24;
  const barsH = compact ? 120 : 140;
  const axisY = barsTop + barsH;
  const h = axisY + 22;
  const max = Math.max(...p.byHour, 0.01);
  const X = (hr: number) => padX + hr * bw;
  const H = (v: number) => (v / max) * barsH;
  let s = "";
  const parts: { from: number; to: number; name: string; ico: string; night?: boolean }[] = [
    { from: 0, to: 6, name: "Night", ico: moonIcon(16), night: true },
    { from: 6, to: 12, name: "Morning", ico: sunriseIcon(16) },
    { from: 12, to: 18, name: "Afternoon", ico: icon("sun", 16) },
    { from: 18, to: 22, name: "Evening", ico: sunsetIcon(16) },
    { from: 22, to: 24, name: "", ico: moonIcon(16), night: true },
  ];
  for (const pt of parts) {
    const x0 = X(pt.from) + 1;
    const x1 = X(pt.to) - 1;
    const label = pt.name && x1 - x0 > 62;
    const iw = 16 + (label ? 5 + pt.name.length * 6 : 0);
    const ix = (x0 + x1) / 2 - iw / 2;
    s += iconAt(pt.ico, ix, 2, pt.night ? "#94a3b8" : "#475569");
    if (label) s += `<text x="${(ix + 21).toFixed(1)}" y="14.500" fill="${pt.night ? "#94a3b8" : "#334155"}" font-size="11" font-weight="650">${pt.name}</text>`;
    s += `<line x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${head - 6}" y2="${head - 6}" stroke="${pt.night ? "#e5e7eb" : "#cbd5e1"}" stroke-width="2" stroke-linecap="round"/>`;
  }
  for (let hr = 0; hr < 24; hr++) {
    const night = hr < 6 || hr >= 22;
    const hot = !night && p.top.has(hr);
    const bh = Math.max(1.5, H(p.byHour[hr] ?? 0));
    const fill = night ? "#e8ecea" : hot ? HOT : GREY;
    s += `<rect x="${(X(hr) + bw * 0.14).toFixed(1)}" y="${(axisY - bh).toFixed(1)}" width="${(bw * 0.72).toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="${fill}"><title>${hh(hr)}${night ? " (night, not counted)" : ""}: ${Math.round((p.byHour[hr] ?? 0) * 100)}% of items had an empty shelf</title></rect>`;
  }
  s += `<line x1="${padX}" x2="${w - padX}" y1="${axisY}" y2="${axisY}" stroke="#c9d3cd"/>`;
  for (const hr of [0, 6, 12, 18]) s += `<text x="${X(hr).toFixed(1)}" y="${axisY + 15}" text-anchor="${hr === 0 ? "start" : "middle"}" fill="${TEXT}" font-size="10.5">${hh(hr)}</text>`;
  const px = X(p.peak) + bw / 2;
  const py = axisY - H(p.byHour[p.peak] ?? 0);
  const right = px > w * 0.6;
  s += halo(right ? px + bw / 2 : px - bw / 2, py - 8, `emptiest around ${hh(p.peak)}`, { anchor: right ? "end" : "start", color: "#9a3412", size: 12, weight: 750 });
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Store ${storeId}: share of items with an empty shelf by hour of the day; emptiest around ${hh(p.peak)}">${s}</svg>`;
}

/* One item: two series, hidden demand shaded between them */

export function itemSvg(w: number, d: SeriesDays): string {
  const D = d.days;
  if (!D.length) return `<p class="muted empty">No data to plot.</p>`;
  const compact = w < 480;
  const m = { l: compact ? 34 : 42, r: 8, t: 14, b: 26 };
  const h = compact ? 210 : 250;
  const plotW = w - m.l - m.r;
  const plotH = h - m.t - m.b;
  const x0 = D[0]!.day;
  const x1 = D[D.length - 1]!.day;
  const n = x1 - x0 + 1;
  const dW = plotW / n;
  const X = (day: number) => m.l + (day - x0 + 0.5) * dW;
  const ticks = niceTicks(0, Math.max(1, ...D.map((x) => Math.max(x.sales, x.demand))), 3);
  const ymax = ticks[ticks.length - 1] ?? 1;
  const Y = (v: number) => m.t + plotH - (v / ymax) * plotH;
  let s = "";
  const emptyDays = D.filter((x) => x.oos_hours >= 8);
  for (const e of emptyDays) s += `<rect x="${(X(e.day) - dW / 2).toFixed(2)}" y="${m.t}" width="${Math.max(1, dW).toFixed(2)}" height="${plotH}" fill="rgb(245 158 11 / 0.17)"><title>${dayLabel(e.day)}: shelf empty for ${e.oos_hours} hours</title></rect>`;
  for (const t of ticks) {
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="${t === 0 ? "#c9d3cd" : "#edf1ee"}"/>`;
    s += `<text x="${m.l - 6}" y="${Y(t).toFixed(1)}" dy="3.5" text-anchor="end" fill="${TEXT}" font-size="10.5">${t}</text>`;
  }
  const up = D.map((x) => `${X(x.day).toFixed(1)} ${Y(Math.max(x.demand, x.sales)).toFixed(1)}`).join("L");
  const down = [...D].reverse().map((x) => `${X(x.day).toFixed(1)} ${Y(x.sales).toFixed(1)}`).join("L");
  s += `<path d="M${up}L${down}Z" fill="${GREEN}" fill-opacity="0.2"/>`;
  s += `<path d="M${D.map((x) => `${X(x.day).toFixed(1)} ${Y(Math.max(x.demand, x.sales)).toFixed(1)}`).join("L")}" fill="none" stroke="${GREEN}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="M${D.map((x) => `${X(x.day).toFixed(1)} ${Y(x.sales).toFixed(1)}`).join("L")}" fill="none" stroke="#64748b" stroke-width="1.6" stroke-linejoin="round"/>`;
  const gap = D.filter((x) => x.oos_hours >= 8).reduce<(typeof D)[number] | null>((b, x) => (!b || x.demand - x.sales > b.demand - b.sales ? x : b), null);
  if (gap) {
    const px = X(gap.day);
    const py = Y(Math.max(gap.demand, gap.sales));
    const leftSide = px > m.l + plotW * 0.45;
    const lines = wrap("Shelf empty: customers wanted more than what sold", compact ? 20 : 30);
    const tx = px + (leftSide ? -22 : 22);
    const ty = compact ? m.t + 34 : Math.max(m.t + 12, py - 6);
    s += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="none" stroke="${AMBER}" stroke-width="1.6"/>`;
    s += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${leftSide ? "end" : "start"}" fill="${AMBER}" font-size="11" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3.5">${lines.map((t, i) => `<tspan x="${tx.toFixed(1)}" dy="${i === 0 ? 0 : 13}">${esc(t)}</tspan>`).join("")}</text>`;
    const side = leftSide ? 1 : -1;
    const lx = px + side * 8;
    const a = leftSide ? "start" : "end";
    s += halo(lx, py + 14 + (lines.length - 1) * 13, compact ? "wanted" : "what customers likely wanted", { anchor: a, color: "#166534", weight: 700 });
    s += halo(lx, Y(gap.sales) + 3, "what sold", { anchor: a, color: "#475569", weight: 700 });
  }
  if (emptyDays.length) {
    s += iconAt(icon("emptyshelf", 13), m.l + 4, m.t + 2, AMBER);
    s += halo(m.l + 21, m.t + 13, compact ? "shelf empty 8h+" : "shaded: shelf empty for 8 hours or more", { color: AMBER, weight: 650 });
  }
  for (let d0 = x0; d0 <= x1; d0 += compact ? 28 : 14) s += `<text x="${X(d0).toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="${TEXT}" font-size="10.5">${esc(dayLabel(d0))}</text>`;
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="What sold against what customers likely wanted, per day, with empty-shelf days shaded">${s}</svg>`;
}

/* Recovery test: before and after */

export function recoverPanel(au: Audit): string {
  const c = au.uncensor.censored_cases;
  const pct = (v: number) => `${Math.round(v * 100)}% off`;
  return `<section class="vz-panel au-recover"><h3 class="vz-title">Our estimate lands much closer to what really sold${info(`Test: ${fmtInt(au.uncensor.n_cases)} cases with no empty shelf, with some sales hidden on purpose. Average miss as a share of what really sold: ${fmtShare(c.naive.wape)} for sales as recorded, ${fmtShare(c.series_profile.wape)} for our estimate.`)}</h3>
    <p class="au-cap">Average miss, lower is better</p>
    ${bars(
      [
        { label: "Sales as recorded", value: c.naive.wape, text: pct(c.naive.wape), color: "#94a3b8", muted: true },
        { label: "Our estimate", value: c.series_profile.wape, text: pct(c.series_profile.wape), color: GREEN },
      ],
      { max: Math.max(c.naive.wape, c.series_profile.wape) * 1.05, aria: `Average miss: ${fmtShare(c.naive.wape)} for sales as recorded, ${fmtShare(c.series_profile.wape)} for our estimate` },
    )}</section>`;
}
