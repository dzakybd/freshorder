import { esc } from "./domain";
import type { AgentChart } from "./types";

/**
 * Hand-rolled SVG charts (no chart library). The agent's bar/line charts are copied from s2change; `plotSvg` adds a
 * numeric x/y plot with bands (the quantile fan), lines, points, bars and reference lines; `heatmapSvg` draws the
 * stockout and sensitivity grids. Charts are drawn at the container's pixel width so text stays readable on phones.
 */

const SERIES_COLORS = ["#16a34a", "#6366f1", "#f59e0b", "#e11d48", "#0891b2", "#64748b"];

const GRID = "#e5ebe7";
const AXIS_TEXT = "#5b6b62";
const FONT = 11;

type Margin = { l: number; r: number; t: number; b: number };

function niceStep(raw: number): number {
  const exp = Math.floor(Math.log10(raw));
  const f = raw / 10 ** exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * 10 ** exp;
}

/** Round-number ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const step = niceStep((max - min) / count);
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

function fmtTick(v: number, step = 0): string {
  if (!Number.isFinite(v)) return "";
  const digits = step > 0 && step < 1 ? Math.min(4, Math.ceil(-Math.log10(step))) : Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: step > 0 && step < 1 ? digits : 0 });
}

function stepOf(ticks: number[]): number {
  return ticks.length > 1 ? (ticks[1] ?? 0) - (ticks[0] ?? 0) : 1;
}

function finite(values: (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

function wrapText(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > max) (lines.push(line), (line = word));
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function yGrid(ticks: number[], m: Margin, w: number, y: (v: number) => number, fmt?: (v: number) => string): string {
  const step = stepOf(ticks);
  return ticks
    .map((t) => {
      const py = y(t).toFixed(1);
      return `<line x1="${m.l}" x2="${w - m.r}" y1="${py}" y2="${py}" stroke="${GRID}" stroke-width="1"/><text x="${m.l - 6}" y="${py}" dy="3.5" text-anchor="end" fill="${AXIS_TEXT}" font-size="${FONT}">${esc(fmt ? fmt(t) : fmtTick(t, step))}</text>`;
    })
    .join("");
}

/** Which category indexes get an x label so labels do not collide. */
function labelIndexes(n: number, plotW: number, minGap = 48): Set<number> {
  const every = Math.max(1, Math.ceil((n * minGap) / Math.max(plotW, 1)));
  const set = new Set<number>();
  for (let i = 0; i < n; i += every) set.add(i);
  return set;
}

function legend(names: string[]): string {
  if (names.length < 2) return "";
  return `<div class="chart-legend">${names.map((n, i) => `<span><i style="background:${SERIES_COLORS[i % SERIES_COLORS.length]}"></i>${esc(n)}</span>`).join("")}</div>`;
}

function barSvg(spec: AgentChart, w: number, h: number): string {
  const m: Margin = { l: 46, r: 8, t: 14, b: 26 };
  const vals = finite(spec.series.flatMap((s) => s.y));
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = ticks[0] ?? 0;
  const hi = ticks[ticks.length - 1] ?? 1;
  const plotW = w - m.l - m.r;
  const y = (v: number) => h - m.b - ((v - lo) / (hi - lo || 1)) * (h - m.t - m.b);
  const n = spec.x.length;
  const group = plotW / Math.max(n, 1);
  const k = Math.max(spec.series.length, 1);
  const barW = Math.min(36, (group * 0.72) / k);
  const showValues = n * k <= 8;
  const labels = labelIndexes(n, plotW, 56);
  let body = yGrid(ticks, m, w, y);
  const zero = y(0).toFixed(1);
  spec.series.forEach((s, si) => {
    const color = SERIES_COLORS[si % SERIES_COLORS.length];
    s.y.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) return;
      const x0 = m.l + group * i + group / 2 - (barW * k) / 2 + barW * si;
      const top = y(v);
      const yy = Math.min(top, y(0));
      const hh = Math.max(Math.abs(y(0) - top), 1);
      body += `<rect x="${x0.toFixed(1)}" y="${yy.toFixed(1)}" width="${(barW - 2).toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="${color}"><title>${esc(`${s.name}, ${spec.x[i] ?? ""}: ${fmtTick(v)}`)}</title></rect>`;
      if (showValues) body += `<text x="${(x0 + (barW - 2) / 2).toFixed(1)}" y="${(yy - 4).toFixed(1)}" text-anchor="middle" fill="#475569" font-size="10">${esc(fmtTick(v))}</text>`;
    });
  });
  body += `<line x1="${m.l}" x2="${w - m.r}" y1="${zero}" y2="${zero}" stroke="#cbd5e1"/>`;
  spec.x.forEach((label, i) => {
    if (!labels.has(i)) return;
    body += `<text x="${(m.l + group * i + group / 2).toFixed(1)}" y="${h - 9}" text-anchor="middle" fill="${AXIS_TEXT}" font-size="10"><title>${esc(String(label))}</title>${esc(truncate(String(label), Math.max(6, Math.floor(group / 6))))}</text>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(spec.title ?? "bar chart")}">${body}</svg>`;
}

function lineSvg(spec: AgentChart, w: number, h: number): string {
  const m: Margin = { l: 46, r: 12, t: 10, b: 26 };
  const vals = finite(spec.series.flatMap((s) => s.y));
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const lo = ticks[0] ?? 0;
  const hi = ticks[ticks.length - 1] ?? 1;
  const n = spec.x.length;
  const plotW = w - m.l - m.r;
  const x = (i: number) => (n <= 1 ? m.l + plotW / 2 : m.l + (plotW * i) / (n - 1));
  const y = (v: number) => h - m.b - ((v - lo) / (hi - lo || 1)) * (h - m.t - m.b);
  const labels = labelIndexes(n, plotW, 52);
  let body = yGrid(ticks, m, w, y);
  spec.x.forEach((label, i) => {
    if (labels.has(i)) body += `<text x="${x(i).toFixed(1)}" y="${h - 9}" text-anchor="middle" fill="${AXIS_TEXT}" font-size="10">${esc(truncate(String(label), 8))}</text>`;
  });
  spec.series.forEach((s, si) => {
    const color = SERIES_COLORS[si % SERIES_COLORS.length];
    let d = "";
    let pen = false;
    s.y.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    });
    body += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    s.y.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) return;
      body += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" fill="${color}" stroke="#ffffff" stroke-width="1.5"><title>${esc(`${s.name}, ${spec.x[i] ?? ""}: ${fmtTick(v)}`)}</title></circle>`;
    });
  });
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(spec.title ?? "line chart")}">${body}</svg>`;
}

/** Inline chart for chat answers. Scales to the width of its container. */
export function chartElement(spec: AgentChart): HTMLElement {
  const root = document.createElement("figure");
  root.className = "chart";
  const hasData = spec.x.length > 0 && finite(spec.series.flatMap((s) => s.y)).length > 0;
  const svg = !hasData ? `<p class="note">No data to plot.</p>` : spec.type === "bar" ? barSvg(spec, 380, 190) : lineSvg(spec, 380, 190);
  root.innerHTML = `${spec.title ? `<figcaption>${esc(spec.title)}</figcaption>` : ""}${svg}${legend(spec.series.map((s) => s.name))}`;
  return root;
}

/* Numeric plots */

type Num = number | null;

export type Layer =
  | { kind: "band"; x: number[]; lo: Num[]; hi: Num[]; color: string; opacity?: number; name?: string }
  | { kind: "line"; x: number[]; y: Num[]; color: string; width?: number; dash?: string; name?: string; step?: boolean }
  | { kind: "points"; x: number[]; y: Num[]; color: string; r?: number; hollow?: boolean; name?: string; titles?: string[]; labels?: string[] }
  | { kind: "bars"; x: number[]; y: Num[]; color: string; name?: string; base?: number; width?: number; titles?: string[] }
  | { kind: "vline"; x: number; color: string; label?: string; dash?: string }
  | { kind: "hline"; y: number; color: string; label?: string; dash?: string }
  | { kind: "xspan"; from: number; to: number; color: string; label?: string }
  /** A callout: a dot on (x, y) joined to wrapped text offset by (dx, dy); the text flips to the left on the right half of the plot. */
  | { kind: "note"; x: number; y: number; text: string; color?: string; dx?: number; dy?: number };

export interface PlotSpec {
  layers: Layer[];
  height?: number;
  xLabel?: string;
  yLabel?: string;
  xFmt?: (v: number) => string;
  yFmt?: (v: number) => string;
  xDomain?: [number, number];
  yDomain?: [number, number];
  /** Include zero on the y axis (default true). */
  yZero?: boolean;
  aria: string;
  /** Extra x ticks to force (e.g. integer days); default nice ticks. */
  xTicks?: number[];
}

let clipSeq = 0;

export function plotSvg(spec: PlotSpec, w: number): string {
  const h = spec.height ?? 260;
  const compact = w < 480;
  const m: Margin = { l: compact ? 40 : 50, r: compact ? 10 : 16, t: 12, b: spec.xLabel ? 42 : 28 };
  const xs: number[] = [];
  const ys: number[] = [];
  for (const L of spec.layers) {
    if (L.kind === "band") (xs.push(...L.x), ys.push(...finite(L.lo), ...finite(L.hi)));
    else if (L.kind === "line" || L.kind === "points" || L.kind === "bars") {
      xs.push(...L.x);
      ys.push(...finite(L.y));
      if (L.kind === "bars") ys.push(L.base ?? 0);
    } else if (L.kind === "vline") xs.push(L.x);
    else if (L.kind === "hline") ys.push(L.y);
  }
  const [x0, x1] = spec.xDomain ?? [Math.min(...xs), Math.max(...xs)];
  const yMinRaw = spec.yZero === false ? Math.min(...ys) : Math.min(0, ...ys);
  const yt = spec.yDomain ? niceTicks(spec.yDomain[0], spec.yDomain[1]) : niceTicks(yMinRaw, Math.max(...ys));
  const ylo = spec.yDomain?.[0] ?? yt[0] ?? 0;
  const yhi = spec.yDomain?.[1] ?? yt[yt.length - 1] ?? 1;
  const plotW = w - m.l - m.r;
  const plotH = h - m.t - m.b;
  const barPad = spec.layers.some((l) => l.kind === "bars") ? 0.5 : 0;
  const xa = x0 - barPad;
  const xb = x1 + barPad;
  const x = (v: number) => m.l + ((v - xa) / (xb - xa || 1)) * plotW;
  const y = (v: number) => m.t + plotH - ((v - ylo) / (yhi - ylo || 1)) * plotH;
  const yticks = yt.filter((t) => t >= ylo - 1e-9 && t <= yhi + 1e-9);
  const clipId = `clip-${++clipSeq}`;
  let body = `<defs><clipPath id="${clipId}"><rect x="${m.l}" y="${m.t - 2}" width="${plotW}" height="${plotH + 4}"/></clipPath></defs>`;
  body += yGrid(yticks, m, w, y, spec.yFmt);
  const xticks = (spec.xTicks ?? niceTicks(x0, x1, Math.max(4, Math.floor(plotW / 70)))).filter((t) => t >= x0 - 1e-9 && t <= x1 + 1e-9);
  for (const t of xticks) body += `<text x="${x(t).toFixed(1)}" y="${m.t + plotH + 16}" text-anchor="middle" fill="${AXIS_TEXT}" font-size="${FONT}">${esc(spec.xFmt ? spec.xFmt(t) : fmtTick(t, stepOf(xticks)))}</text>`;
  body += `<line x1="${m.l}" x2="${w - m.r}" y1="${(m.t + plotH).toFixed(1)}" y2="${(m.t + plotH).toFixed(1)}" stroke="#c9d3cd"/>`;
  if (spec.xLabel) body += `<text x="${m.l + plotW / 2}" y="${h - 6}" text-anchor="middle" fill="${AXIS_TEXT}" font-size="${FONT}" font-weight="600">${esc(spec.xLabel)}</text>`;
  if (spec.yLabel) body += `<text x="${m.l}" y="${m.t - 2}" fill="${AXIS_TEXT}" font-size="${FONT}" font-weight="600" dy="-0.1em" class="ylab">${esc(spec.yLabel)}</text>`;
  const clip = `clip-path="url(#${clipId})"`;
  let inner = "";
  const path = (px: number[], py: Num[], step = false) => {
    let d = "";
    let pen = false;
    let lastY = 0;
    py.forEach((v, i) => {
      const xv = px[i];
      if (v === null || v === undefined || !Number.isFinite(v) || xv === undefined) return void (pen = false);
      if (step && pen) d += `L${x(xv).toFixed(1)} ${y(lastY).toFixed(1)}`;
      d += `${pen ? "L" : "M"}${x(xv).toFixed(1)} ${y(v).toFixed(1)}`;
      lastY = v;
      pen = true;
    });
    return d;
  };
  for (const L of spec.layers) {
    switch (L.kind) {
      case "xspan":
        inner += `<rect x="${x(L.from).toFixed(1)}" y="${m.t}" width="${Math.max(0, x(L.to) - x(L.from)).toFixed(1)}" height="${plotH}" fill="${L.color}"/>`;
        if (L.label) inner += `<text x="${(x(L.from) + 4).toFixed(1)}" y="${m.t + 12}" fill="${AXIS_TEXT}" font-size="10">${esc(L.label)}</text>`;
        break;
      case "band": {
        let d = "";
        const top: string[] = [];
        const bot: string[] = [];
        L.x.forEach((xv, i) => {
          const lo = L.lo[i];
          const hi = L.hi[i];
          if (lo === null || hi === null || lo === undefined || hi === undefined) return;
          top.push(`${x(xv).toFixed(1)} ${y(hi).toFixed(1)}`);
          bot.unshift(`${x(xv).toFixed(1)} ${y(lo).toFixed(1)}`);
        });
        if (top.length) d = `M${top.join("L")}L${bot.join("L")}Z`;
        inner += `<path d="${d}" fill="${L.color}" fill-opacity="${L.opacity ?? 0.2}" stroke="none"/>`;
        break;
      }
      case "bars": {
        const n = Math.max(1, new Set(L.x).size);
        const bw = Math.max(1, Math.min(18, (plotW / (xb - xa)) * (L.width ?? 0.7))) || plotW / n;
        L.y.forEach((v, i) => {
          const xv = L.x[i];
          if (v === null || v === undefined || xv === undefined || !Number.isFinite(v)) return;
          const b = L.base ?? 0;
          const top = Math.min(y(v), y(b));
          const hh = Math.max(Math.abs(y(v) - y(b)), v === b ? 0 : 1);
          inner += `<rect x="${(x(xv) - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="1.5" fill="${L.color}">${L.titles?.[i] ? `<title>${esc(L.titles[i] ?? "")}</title>` : ""}</rect>`;
        });
        break;
      }
      case "line":
        inner += `<path d="${path(L.x, L.y, L.step)}" fill="none" stroke="${L.color}" stroke-width="${L.width ?? 2}" ${L.dash ? `stroke-dasharray="${L.dash}"` : ""} stroke-linejoin="round" stroke-linecap="round"/>`;
        break;
      case "points":
        L.y.forEach((v, i) => {
          const xv = L.x[i];
          if (v === null || v === undefined || xv === undefined || !Number.isFinite(v)) return;
          const r = L.r ?? 3;
          inner += `<circle cx="${x(xv).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${r}" fill="${L.hollow ? "#fff" : L.color}" stroke="${L.hollow ? L.color : "#fff"}" stroke-width="${L.hollow ? 1.6 : 1.2}">${L.titles?.[i] ? `<title>${esc(L.titles[i] ?? "")}</title>` : ""}</circle>`;
          const lab = L.labels?.[i];
          const flip = x(xv) > m.l + plotW * 0.8;
          if (lab) inner += `<text x="${(x(xv) + (flip ? -(r + 4) : r + 4)).toFixed(1)}" y="${y(v).toFixed(1)}" dy="3.5" text-anchor="${flip ? "end" : "start"}" fill="${L.color}" font-size="10.5" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(lab)}</text>`;
        });
        break;
      case "vline": {
        const px = x(L.x).toFixed(1);
        inner += `<line x1="${px}" x2="${px}" y1="${m.t}" y2="${m.t + plotH}" stroke="${L.color}" stroke-width="1.4" ${L.dash ? `stroke-dasharray="${L.dash}"` : ""}/>`;
        if (L.label) {
          const right = x(L.x) > m.l + plotW * 0.75;
          inner += `<text x="${(x(L.x) + (right ? -4 : 4)).toFixed(1)}" y="${m.t + 11}" text-anchor="${right ? "end" : "start"}" fill="${L.color}" font-size="10.5" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(L.label)}</text>`;
        }
        break;
      }
      case "note": {
        const color = L.color ?? "#b45309";
        const px = x(L.x);
        const py = y(L.y);
        const right = px > m.l + plotW * 0.5;
        const tx = px + (right ? -1 : 1) * Math.abs(L.dx ?? 26);
        const lines = wrapText(L.text, compact ? 22 : 34);
        const LH = 13;
        const up = (L.dy ?? -34) < 0;
        const ty = Math.max(m.t + 10, up ? py + (L.dy ?? -34) - (lines.length - 1) * LH : py + (L.dy ?? 34) + 8);
        const lead = up ? ty + (lines.length - 1) * LH + 3 : ty - 9;
        inner += `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${lead.toFixed(1)}" stroke="${color}" stroke-width="1.2"/><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="none" stroke="${color}" stroke-width="1.6"/>`;
        inner += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${right ? "end" : "start"}" fill="${color}" font-size="11" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3.5">${lines.map((t, i) => `<tspan x="${tx.toFixed(1)}" dy="${i === 0 ? 0 : LH}">${esc(t)}</tspan>`).join("")}</text>`;
        break;
      }
      case "hline": {
        const py = y(L.y).toFixed(1);
        inner += `<line x1="${m.l}" x2="${w - m.r}" y1="${py}" y2="${py}" stroke="${L.color}" stroke-width="1.2" ${L.dash ? `stroke-dasharray="${L.dash}"` : ""}/>`;
        if (L.label) inner += `<text x="${m.l + 4}" y="${py}" dy="-4" text-anchor="start" fill="${L.color}" font-size="10.5" font-weight="650" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(L.label)}</text>`;
        break;
      }
    }
  }
  body += `<g ${clip}>${inner}</g>`;
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(spec.aria)}">${body}</svg>`;
}

export interface LegendItem {
  name: string;
  color: string;
  kind?: "line" | "band" | "dot" | "hollow" | "bar" | "dash";
}

export function legendHtml(items: LegendItem[]): string {
  return `<div class="plot-legend">${items
    .map((i) => `<span class="lg-${i.kind ?? "line"}"><i style="--c:${i.color}"></i>${esc(i.name)}</span>`)
    .join("")}</div>`;
}

/** Draw a plot into `host` at its current width, and again whenever the width changes. Returns a redraw function. */
export function mountPlot(host: HTMLElement, build: () => PlotSpec | null): () => void {
  let lastW = 0;
  const draw = (force = false) => {
    const w = Math.max(280, Math.floor(host.clientWidth || 640));
    if (!force && w === lastW) return;
    lastW = w;
    const spec = build();
    host.innerHTML = spec ? plotSvg(spec, w) : `<p class="muted empty">No data to plot.</p>`;
  };
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  draw(true);
  return () => draw(true);
}

/* Heatmaps */

/** Interpolate a sequential colour ramp (stops in 0..1). */
export function ramp(stops: string[]): (t: number) => string {
  const rgb = stops.map((s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number]);
  return (t: number) => {
    if (!Number.isFinite(t)) return "#f1f5f3";
    const u = Math.min(1, Math.max(0, t)) * (rgb.length - 1);
    const i = Math.min(rgb.length - 2, Math.floor(u));
    const f = u - i;
    const a = rgb[i] ?? [0, 0, 0];
    const b = rgb[i + 1] ?? a;
    return `rgb(${a.map((c, k) => Math.round(c + ((b[k] ?? c) - c) * f)).join(" ")})`;
  };
}

export const OOS_RAMP = ramp(["#f4f8f5", "#fde68a", "#fb923c", "#dc2626", "#7f1d1d"]);
export const GOOD_RAMP = ramp(["#f4f8f5", "#bbf7d0", "#4ade80", "#16a34a", "#14532d"]);

export interface HeatmapSpec {
  /** values[row][col] */
  values: (number | null)[][];
  rowLabels: string[];
  colLabels: string[];
  color: (v: number) => string;
  /** Label every n-th column / row (default: fit). */
  colEvery?: number;
  rowEvery?: number;
  cellTitle?: (r: number, c: number, v: number | null) => string;
  /** Show the value in each cell (small grids only). */
  showValues?: (v: number) => string;
  /** Text for cells with no value (default: blank); needs showValues. */
  nullLabel?: string;
  /** Outline one cell. */
  mark?: [number, number];
  xLabel?: string;
  yLabel?: string;
  aria: string;
  minCell?: number;
}

export function heatmapSvg(spec: HeatmapSpec, w: number): string {
  const rows = spec.values.length;
  const cols = spec.values[0]?.length ?? 0;
  const longest = Math.max(0, ...spec.rowLabels.map((l) => l.length));
  const m: Margin = { l: Math.max(spec.yLabel ? 58 : 44, longest * 6.4 + (spec.yLabel ? 26 : 10)), r: 8, t: 8, b: spec.xLabel ? 40 : 24 };
  const cw = Math.max(spec.minCell ?? 2, (w - m.l - m.r) / Math.max(cols, 1));
  const ch = spec.showValues ? Math.max(30, Math.min(44, cw * 0.55)) : Math.max(8, Math.min(14, cw * 1.6));
  const h = m.t + rows * ch + m.b;
  const W = m.l + cols * cw + m.r;
  let body = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = spec.values[r]?.[c] ?? null;
      const fill = v === null ? "#eef2ef" : spec.color(v);
      body += `<rect x="${(m.l + c * cw).toFixed(2)}" y="${(m.t + r * ch).toFixed(2)}" width="${(cw + 0.3).toFixed(2)}" height="${(ch + 0.3).toFixed(2)}" fill="${fill}">${spec.cellTitle ? `<title>${esc(spec.cellTitle(r, c, v))}</title>` : ""}</rect>`;
      if (spec.showValues && v === null && spec.nullLabel) {
        body += `<text x="${(m.l + c * cw + cw / 2).toFixed(1)}" y="${(m.t + r * ch + ch / 2).toFixed(1)}" dy="4" text-anchor="middle" font-size="12" font-weight="600" fill="#64748b" pointer-events="none">${esc(spec.nullLabel)}</text>`;
      }
      if (spec.showValues && v !== null) {
        const dark = /rgb\((\d+) (\d+) (\d+)\)/.exec(fill);
        const lum = dark ? 0.299 * Number(dark[1]) + 0.587 * Number(dark[2]) + 0.114 * Number(dark[3]) : 255;
        body += `<text x="${(m.l + c * cw + cw / 2).toFixed(1)}" y="${(m.t + r * ch + ch / 2).toFixed(1)}" dy="4" text-anchor="middle" font-size="12" font-weight="600" fill="${lum < 140 ? "#fff" : "#1f2a24"}" pointer-events="none">${esc(spec.showValues(v))}</text>`;
      }
    }
  }
  if (spec.mark) {
    const [r, c] = spec.mark;
    body += `<rect x="${(m.l + c * cw + 1).toFixed(1)}" y="${(m.t + r * ch + 1).toFixed(1)}" width="${(cw - 2).toFixed(1)}" height="${(ch - 2).toFixed(1)}" fill="none" stroke="#0f1f17" stroke-width="2" rx="2"/>`;
  }
  const rowEvery = spec.rowEvery ?? Math.max(1, Math.ceil(12 / ch));
  spec.rowLabels.forEach((l, r) => {
    if (r % rowEvery === 0) body += `<text x="${m.l - 6}" y="${(m.t + r * ch + ch / 2).toFixed(1)}" dy="3.5" text-anchor="end" font-size="10.5" fill="${AXIS_TEXT}">${esc(l)}</text>`;
  });
  const colEvery = spec.colEvery ?? Math.max(1, Math.ceil(44 / cw));
  spec.colLabels.forEach((l, c) => {
    if (c % colEvery === 0) body += `<text x="${(m.l + c * cw + cw / 2).toFixed(1)}" y="${(m.t + rows * ch + 15).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${AXIS_TEXT}">${esc(l)}</text>`;
  });
  if (spec.xLabel) body += `<text x="${m.l + (cols * cw) / 2}" y="${h - 6}" text-anchor="middle" font-size="${FONT}" font-weight="600" fill="${AXIS_TEXT}">${esc(spec.xLabel)}</text>`;
  if (spec.yLabel) body += `<text transform="translate(12 ${m.t + (rows * ch) / 2}) rotate(-90)" text-anchor="middle" font-size="${FONT}" font-weight="600" fill="${AXIS_TEXT}">${esc(spec.yLabel)}</text>`;
  return `<svg viewBox="0 0 ${W.toFixed(0)} ${h.toFixed(0)}" width="${W.toFixed(0)}" height="${h.toFixed(0)}" role="img" aria-label="${esc(spec.aria)}">${body}</svg>`;
}

export function mountHeatmap(host: HTMLElement, build: () => HeatmapSpec | null): () => void {
  let lastW = 0;
  const draw = (force = false) => {
    const w = Math.max(280, Math.floor(host.clientWidth || 640));
    if (!force && w === lastW) return;
    lastW = w;
    const spec = build();
    host.innerHTML = spec ? heatmapSvg(spec, w) : `<p class="muted empty">No data.</p>`;
  };
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  draw(true);
  return () => draw(true);
}

/** A colour scale legend bar. */
export function scaleLegend(color: (t: number) => string, lo: string, hi: string, title: string): string {
  const stops = Array.from({ length: 11 }, (_, i) => `${color(i / 10)} ${i * 10}%`).join(",");
  return `<div class="scale-legend"><span class="muted">${esc(title)}</span><span class="scale-row"><small>${esc(lo)}</small><i style="background:linear-gradient(90deg,${stops})"></i><small>${esc(hi)}</small></span></div>`;
}
