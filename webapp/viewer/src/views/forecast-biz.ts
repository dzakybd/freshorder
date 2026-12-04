/**
 * Business-mode demand outlook: one hand-drawn chart with a weather and calendar strip aligned to the same days, a single
 * "likely range" band (the 10th to 90th percentile of the API points, never named that way on screen), a "most likely" line,
 * a TODAY marker with the days after it shaded, and amber marks for days the shelf ran empty.
 */
import { niceTicks } from "../charts";
import { dayToDate, esc, fmtNum } from "../domain";
import { icon } from "../icons";
import type { SeriesDay, SeriesDays, SeriesForecast } from "../types";
import { info, statCard } from "../viz";
import { iconAt } from "./biz-svg";

const TEXT = "#5b6b62";
const GREEN = "#16a34a";
const INK = "#14532d";
const AMBER = "#b45309";
const RAIN = "#0284c7";
/** The extract's `precpt` field per store-day: p25 1.4, median 2.1, p75 4.1, p90 8.2, max 15.3 (all 388 store-days). */
const RAIN_CUT = 4;
const CLOUD_CUT = 2;
/** `discount` is a price multiplier (1 = no discount): 0.9 or lower is "10% off or more". */
const DISCOUNT_CUT = 0.9;
const LO = 1;
const MID = 9;
const HI = 17;

const dateLabel = (day: number): string => new Date(`${dayToDate(day)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const num = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

export const hasWeather = (d: SeriesDays | null): boolean => !!d && d.days.some((x) => num(x.precpt));
type Wx = "rain" | "cloud" | "sun";
const wxOf = (p: number): Wx => (p >= RAIN_CUT ? "rain" : p >= CLOUD_CUT ? "cloud" : "sun");
const WX_COLOR: Record<Wx, string> = { rain: RAIN, cloud: "#94a3b8", sun: "#f59e0b" };
const FLAGS = [
  { key: "holiday", ico: "flag", color: "#7c3aed", word: "holiday" },
  { key: "activity", ico: "megaphone", color: "#db2777", word: "promotion" },
  { key: "discount", ico: "tag", color: "#0d9488", word: "discount" },
] as const;
type FlagKey = (typeof FLAGS)[number]["key"];
const flagged = (d: SeriesDay, k: FlagKey): boolean => (k === "discount" ? num(d.discount) && d.discount <= DISCOUNT_CUT : k === "holiday" ? d.holiday : d.activity);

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

const text = (x: number, y: number, s: string, o: { anchor?: string; color?: string; size?: number; weight?: number } = {}): string =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${o.anchor ?? "start"}" fill="${o.color ?? TEXT}" font-size="${o.size ?? 10.5}" font-weight="${o.weight ?? 600}" paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round">${esc(s)}</text>`;

/** Key for the weather and calendar strip: icons with one word each, only for rows that are drawn. */
export function stripKey(days: SeriesDays | null): string {
  if (!days || !hasWeather(days)) return "";
  const items = [`<span style="color:${RAIN}">${icon("rain", 15)}rain</span>`];
  for (const f of FLAGS) if (days.days.some((d) => flagged(d, f.key))) items.push(`<span style="color:${f.color}">${icon(f.ico, 15)}${f.word}</span>`);
  return `<div class="fc-key">${items.join("")}${info(`Weather from the extract, by day. Rain icon: the dataset's rain field is ${RAIN_CUT} or more (about the wettest quarter of days); cloud: ${CLOUD_CUT} to ${RAIN_CUT}; sun: under ${CLOUD_CUT}. Warmer days have a deeper orange tint behind the icon; hover a day for the temperature. Holiday, promotion and discount (price 10% or more below normal) come from the same extract.`, "About the weather strip")}</div>`;
}

/** The one big number: most likely demand tomorrow, with the likely range drawn as a small bar. */
export function tomorrowCard(fc: SeriesForecast): string {
  const p = fc.horizon === 1 ? fc.points.find((x) => x.origin === 80) : undefined;
  if (!p) return "";
  const lo = p.q[LO] ?? 0;
  const mid = p.q[MID] ?? 0;
  const hi = p.q[HI] ?? 0;
  const max = Math.max(hi * 1.15, 1);
  const at = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100)).toFixed(1)}%`;
  const bar = `<div class="fc-range" role="img" aria-label="Likely range ${fmtNum(lo, 0)} to ${fmtNum(hi, 0)}, most likely ${fmtNum(mid, 0)}"><i class="fc-r-band" style="left:${at(lo)};width:calc(${at(hi)} - ${at(lo)})"></i><i class="fc-r-dot" style="left:${at(mid)}"></i><span class="fc-r-lo" style="left:${at(lo)}">${fmtNum(lo, 0)}</span><span class="fc-r-hi" style="left:${at(hi)}">${fmtNum(hi, 0)}</span></div>`;
  return `<div class="stat-row fc-one">${statCard({
    ico: "calendar",
    tone: "good",
    label: "Most likely tomorrow",
    big: `${fmtNum(mid, 0)} <small>units</small>`,
    visual: bar,
    info: `Likely range ${fmtNum(lo, 0)} to ${fmtNum(hi, 0)} units. The range held on ${fc.coverage_80 === null ? "–" : fmtNum(fc.coverage_80 * 100, 1) + "%"} of scored days for this item and ${fc.coverage_80_all === null ? "–" : fmtNum(fc.coverage_80_all * 100, 1) + "%"} across all items (target 80%).`,
  })}</div>`;
}

export function bizFanSvg(w: number, fc: SeriesForecast, days: SeriesDays | null, today: number): string {
  const compact = w < 480;
  const all = fc.points;
  const P = compact ? all.filter((p) => p.target_day >= today - 19) : all;
  if (!P.length) return `<p class="muted empty">No data to plot.</p>`;
  const x0 = P[0]!.target_day;
  const x1 = P[P.length - 1]!.target_day;
  const n = x1 - x0 + 1;
  const m = { l: compact ? 32 : 44, r: compact ? 8 : 14 };
  const plotW = w - m.l - m.r;
  const dW = plotW / n;
  const X = (d: number) => m.l + (d - x0 + 0.5) * dW;
  const byDay = new Map<number, SeriesDay>((days?.days ?? []).map((d) => [d.day, d]));
  const wx = hasWeather(days);
  const flagRows = wx ? FLAGS.filter((f) => P.some((p) => { const d = byDay.get(p.target_day); return d ? flagged(d, f.key) : false; })) : [];

  const headH = 20;
  const wxH = wx ? 22 : 0;
  const flagH = 14;
  const stripsTop = headH;
  const plotTop = stripsTop + wxH + flagRows.length * flagH + (wx ? 20 : 8);
  const plotH = compact ? 200 : 236;
  const shelfRow = 15;
  const axisY = plotTop + plotH;
  const h = axisY + shelfRow + 20;

  const yTop = Math.max(...P.map((p) => p.q[HI] ?? 0), 1) * 1.08;
  const ticks = niceTicks(0, yTop, 3);
  const ymax = ticks[ticks.length - 1] ?? yTop;
  const Y = (v: number) => plotTop + plotH - Math.min(1, Math.max(0, v / ymax)) * plotH;

  let s = "";
  // after today
  const shadeX = X(today) + dW / 2;
  s += `<rect x="${shadeX.toFixed(1)}" y="${stripsTop}" width="${Math.max(0, m.l + plotW - shadeX).toFixed(1)}" height="${(axisY - stripsTop).toFixed(1)}" fill="rgb(15 31 23 / 0.045)"/>`;
  // empty-shelf days
  const empty = P.filter((p) => p.clean === false);
  for (const p of empty) s += `<rect x="${(X(p.target_day) - dW / 2).toFixed(1)}" y="${plotTop}" width="${dW.toFixed(1)}" height="${plotH}" fill="rgb(245 158 11 / 0.15)"/>`;
  // grid: three faint lines, no axis title
  for (const t of ticks) {
    if (t > ymax + 1e-9) continue;
    s += `<line x1="${m.l}" x2="${m.l + plotW}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="${t === 0 ? "#c9d3cd" : "#edf1ee"}"/>`;
    s += `<text x="${m.l - 6}" y="${Y(t).toFixed(1)}" dy="3.5" text-anchor="end" fill="${TEXT}" font-size="10.5">${t}</text>`;
  }
  s += `<text x="${m.l - 6}" y="${plotTop - 12}" text-anchor="end" fill="${TEXT}" font-size="10" font-weight="600">units</text>`;

  // weather and calendar strip
  if (wx) {
    const temps = P.map((p) => byDay.get(p.target_day)?.avg_temperature).filter(num);
    const tLo = Math.min(...temps);
    const tHi = Math.max(...temps);
    const size = Math.min(15, Math.max(8, dW - 1.5));
    const full = dW >= 11;
    s += iconAt(icon("cloud", 13), m.l - 20, stripsTop + (wxH - 13) / 2, "#64748b");
    for (const p of P) {
      const d = byDay.get(p.target_day);
      if (!d || !num(d.precpt)) continue;
      const kind = wxOf(d.precpt);
      const cx = X(p.target_day);
      const tint = num(d.avg_temperature) && tHi > tLo ? 0.02 + 0.11 * ((d.avg_temperature - tLo) / (tHi - tLo)) : 0;
      s += `<rect x="${(cx - dW / 2).toFixed(1)}" y="${stripsTop}" width="${dW.toFixed(1)}" height="${wxH - 2}" fill="rgb(249 115 22 / ${tint.toFixed(3)})"/>`;
      if (full || kind === "rain") s += iconAt(icon(kind === "rain" ? "rain" : kind === "cloud" ? "cloud" : "sun", size), cx - size / 2, stripsTop + (wxH - 2 - size) / 2, WX_COLOR[kind]);
      else s += `<circle cx="${cx.toFixed(1)}" cy="${(stripsTop + (wxH - 2) / 2).toFixed(1)}" r="1.6" fill="#cbd5e1"/>`;
    }
    flagRows.forEach((f, i) => {
      const y = stripsTop + wxH + i * flagH;
      const fs = Math.min(11, Math.max(7, dW));
      s += iconAt(icon(f.ico, 11), m.l - 18, y + 1, f.color);
      for (const p of P) {
        const d = byDay.get(p.target_day);
        if (d && flagged(d, f.key)) s += iconAt(icon(f.ico, fs), X(p.target_day) - fs / 2, y + (flagH - fs) / 2, f.color);
      }
    });
  }

  // likely range, most likely
  const lo = P.map((p) => p.q[LO] ?? null);
  const hi = P.map((p) => p.q[HI] ?? null);
  const top = P.map((p, i) => `${X(p.target_day).toFixed(1)} ${Y(hi[i] ?? 0).toFixed(1)}`);
  const bot = P.map((p, i) => `${X(p.target_day).toFixed(1)} ${Y(lo[i] ?? 0).toFixed(1)}`).reverse();
  s += `<path d="M${top.join("L")}L${bot.join("L")}Z" fill="${GREEN}" fill-opacity="0.2"/>`;
  s += `<path d="M${P.map((p) => `${X(p.target_day).toFixed(1)} ${Y(p.q[MID] ?? 0).toFixed(1)}`).join("L")}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;

  // what happened
  for (const p of P) {
    if (!num(p.y)) continue;
    const cx = X(p.target_day);
    const t = `${dateLabel(p.target_day)}: what happened ${fmtNum(p.y, 0)}${p.clean === false ? ` (the shelf ran empty, only ${fmtNum(p.y_obs, 0)} sold)` : ""}`;
    if (p.clean === false && num(p.y_obs)) {
      s += `<line x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${Y(p.y).toFixed(1)}" y2="${Y(p.y_obs).toFixed(1)}" stroke="#d97706" stroke-width="1.4"/>`;
      s += `<circle cx="${cx.toFixed(1)}" cy="${Y(p.y_obs).toFixed(1)}" r="2.6" fill="#fff" stroke="#94a3b8" stroke-width="1.5"/>`;
      s += `<circle cx="${cx.toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.4" fill="#f59e0b" stroke="#fff" stroke-width="1.2"><title>${esc(t)}</title></circle>`;
    } else s += `<circle cx="${cx.toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="2.5" fill="#0f1f17" stroke="#fff" stroke-width="1"><title>${esc(t)}</title></circle>`;
  }

  // empty-shelf marks under the axis
  if (empty.length) {
    const is = Math.min(13, Math.max(8, dW + 1));
    for (const p of empty) s += iconAt(icon("emptyshelf", is), X(p.target_day) - is / 2, axisY + 3, AMBER);
  }

  // one annotation: the empty day where sales hid the most demand
  const gap = empty.filter((p) => num(p.y) && num(p.y_obs)).reduce<(typeof empty)[number] | null>((b, p) => (!b || (p.y ?? 0) - (p.y_obs ?? 0) > (b.y ?? 0) - (b.y_obs ?? 0) ? p : b), null);
  if (gap && num(gap.y)) {
    const px = X(gap.target_day);
    const py = Y(gap.y);
    const lines = wrap(compact ? "Shelf ran empty: sales hid demand" : "Shelf ran empty: real demand was higher than sales", compact ? 20 : 30);
    const right = px > m.l + plotW * 0.5;
    const tx = compact && px > X(today) ? X(today) - 8 : px + (right ? -26 : 26);
    const ty = compact ? plotTop + 14 : Math.max(plotTop + 14, py - 28 - (lines.length - 1) * 13);
    s += `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(ty + (lines.length - 1) * 13 + 4).toFixed(1)}" stroke="${AMBER}" stroke-width="1.2"/>`;
    s += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${right || (compact && px > X(today)) ? "end" : "start"}" fill="${AMBER}" font-size="11" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3.5">${lines.map((t, i) => `<tspan x="${tx.toFixed(1)}" dy="${i === 0 ? 0 : 13}">${esc(t)}</tspan>`).join("")}</text>`;
  }

  // direct labels
  const peak = P.reduce((b, p) => ((p.q[HI] ?? 0) > (b.q[HI] ?? 0) ? p : b), P[0]!);
  const lx = Math.min(w - m.r - 34, Math.max(m.l + 34, X(peak.target_day)));
  s += text(lx, Math.max(plotTop + 10, Y(peak.q[HI] ?? 0) - 6), "likely range", { anchor: "middle", color: "#166534", weight: 700 });
  const tom = P.find((p) => p.target_day === today + 1) ?? P[P.length - 1]!;
  const mx = X(tom.target_day);
  s += `<circle cx="${mx.toFixed(1)}" cy="${Y(tom.q[MID] ?? 0).toFixed(1)}" r="5.5" fill="${INK}" stroke="#fff" stroke-width="2"/>`;
  const farRight = mx + 78 > w - m.r;
  s += text(mx + (farRight ? -9 : 9), Y(tom.q[MID] ?? 0) - 9, "most likely", { anchor: farRight ? "end" : "start", color: INK, weight: 700 });

  // header: today marker, tomorrow label, what-happened key
  const tx = X(today);
  s += `<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${headH - 2}" y2="${axisY}" stroke="${GREEN}" stroke-width="1.8"/>`;
  s += `<rect x="${(tx - 21).toFixed(1)}" y="1" width="42" height="17" rx="8.5" fill="${GREEN}"/><text x="${tx.toFixed(1)}" y="13.200" text-anchor="middle" fill="#fff" font-size="10" font-weight="800" letter-spacing=".06em">TODAY</text>`;
  s += `<text x="${(tx + 28).toFixed(1)}" y="13.500" fill="${TEXT}" font-size="10.5" font-weight="700">tomorrow and after</text>`;
  s += `<circle cx="${m.l + 4}" cy="10.500" r="2.800" fill="#0f1f17"/><text x="${m.l + 11}" y="13.500" fill="#334155" font-size="10.5" font-weight="650">${compact ? "happened" : "what happened"}</text>`;

  // x axis dates, plus a hover target per day
  const every = compact ? 7 : 7;
  for (let d = x0; d <= x1; d += every) s += `<text x="${X(d).toFixed(1)}" y="${h - 4}" text-anchor="middle" fill="${TEXT}" font-size="10.5">${esc(dateLabel(d))}</text>`;
  for (const p of P) {
    const d = byDay.get(p.target_day);
    const parts = [`${dateLabel(p.target_day)}`, `likely range ${fmtNum(p.q[LO], 0)} to ${fmtNum(p.q[HI], 0)}, most likely ${fmtNum(p.q[MID], 0)}`];
    if (num(p.y)) parts.push(`what happened ${fmtNum(p.y, 0)}${p.clean === false ? " (shelf ran empty)" : ""}`);
    if (d && num(d.precpt)) parts.push(`rain ${fmtNum(d.precpt, 1)}${num(d.avg_temperature) ? `, ${fmtNum(d.avg_temperature, 0)}°C` : ""}`);
    if (d) for (const f of FLAGS) if (flagged(d, f.key)) parts.push(f.word);
    s += `<rect x="${(X(p.target_day) - dW / 2).toFixed(1)}" y="${stripsTop}" width="${dW.toFixed(1)}" height="${(axisY - stripsTop).toFixed(1)}" fill="transparent"><title>${esc(parts.join(" · "))}</title></rect>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Demand outlook: likely range and most likely demand for each day, with the weather and what happened">${s}</svg>`;
}
