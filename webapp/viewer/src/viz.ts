/**
 * Visual building blocks for Business mode: icons for concepts, neutral group glyphs, crate pictograms, a shelf gauge,
 * direct-labelled bars and dumbbells, status chips and the small "ⓘ" popover. Everything is drawn from numbers the API
 * returns; helpers only round for reading (`aboutPct`, `whole`) and never change a value.
 *
 * The dataset has numeric ids only (no product or category names), so a first-level category is "Group N" with a colour
 * and a generic fresh-produce crate glyph. Nothing here names a fruit, vegetable or meat.
 */
import { esc, fmtNum } from "./domain";
import { icon } from "./icons";

export type Tone = "good" | "warn" | "bad" | "neutral" | "accent";

/* Rounding for reading */

/** A magnitude rounded to the nearest `step` (default 5): -34 and -43 give "about 40". */
export const aboutPct = (...vals: number[]): number => {
  const m = vals.reduce((s, v) => s + Math.abs(v), 0) / Math.max(1, vals.length);
  // One value: show it whole (42.7 -> 43), never nudge it up to the next 5. Several: their mean to the nearest 5.
  if (vals.length === 1) return Math.max(1, Math.round(m));
  return Math.max(1, Math.round(m / 5) * 5);
};
export const whole = (v: number): string => `${Math.round(v)}`;
/** Nearest half, for small gains such as 1.3 to 1.9 -> 1.5. */
export const aboutHalf = (...vals: number[]): number => Math.round((vals.reduce((s, v) => s + Math.abs(v), 0) / Math.max(1, vals.length)) * 2) / 2;

/** For every 10 crates the old rules bin, how many the new rule bins, from the waste changes in % (negative = less waste). */
export const binnedOfTen = (...changes: (number | null | undefined)[]): number | null => {
  const v = changes.filter((x): x is number => typeof x === "number");
  return v.length ? Math.max(1, Math.min(10, Math.round(10 * (1 + v.reduce((a, b) => a + b, 0) / v.length / 100)))) : null;
};

/* Page head: one headline, at most one short line, optional ⓘ */

export const pageHead = (title: string, sub = "", infoText = ""): string =>
  `<div class="page-head vz-head"><h1>${title}</h1>${sub || infoText ? `<p>${esc(sub)}${infoText ? ` ${info(infoText)}` : ""}</p>` : ""}</div>`;

/* ⓘ popover (one shared bubble; hover, focus or tap) */

export const info = (text: string, label = "More about this"): string =>
  `<button type="button" class="info" aria-label="${esc(label)}" data-info="${esc(text)}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4M8 4.8v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>`;

let pop: HTMLElement | null = null;
let popFor: HTMLElement | null = null;

function closePop(): void {
  pop?.remove();
  popFor?.setAttribute("aria-expanded", "false");
  popFor = null;
}

function openPop(el: HTMLElement, html?: string): void {
  const text = el.dataset["info"] ?? "";
  if (!text && !html) return;
  pop ??= Object.assign(document.createElement("div"), { className: "info-pop", role: "tooltip" });
  if (html) pop.innerHTML = html;
  else pop.replaceChildren(...text.split("\n").map((t) => Object.assign(document.createElement("p"), { textContent: t })));
  pop.style.left = "0px";
  pop.style.top = "0px";
  document.body.append(pop);
  const r = el.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  pop.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)}px`;
  pop.style.top = `${r.bottom + 8 + h <= window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
  popFor = el;
  el.setAttribute("aria-expanded", "true");
}

/** Open the shared popover on any element with custom HTML (the header's "Public data · assumptions" chip). */
export const showPopover = (el: HTMLElement, html: string): void => (popFor === el ? closePop() : openPop(el, html));

export function initInfo(): void {
  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>(".info") : null;
    if (t) {
      e.preventDefault();
      if (popFor === t) closePop();
      else openPop(t);
    } else if (!(e.target instanceof Element && e.target.closest(".info-pop,[data-popover]"))) closePop();
  });
  document.addEventListener("mouseover", (e) => {
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>(".info") : null;
    if (t && window.matchMedia("(hover: hover)").matches) openPop(t);
  });
  document.addEventListener("mouseout", (e) => {
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>(".info") : null;
    if (t && popFor === t && window.matchMedia("(hover: hover)").matches) closePop();
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && closePop());
  document.addEventListener("scroll", closePop, true);
}

/** A "Learn more" disclosure for text that must exist but should not compete with the picture. */
export const more = (html: string, label = "Learn more"): string => `<details class="more"><summary>${esc(label)}</summary><div class="more-body">${html}</div></details>`;

/* Status chip: colour + icon + word */

export const statusChip = (tone: Tone, ico: string, text: string): string => `<span class="vz-chip ${tone}">${icon(ico, 14)}${esc(text)}</span>`;

/* Groups: a neutral colour and crate glyph per first-level category id */

const GROUP_COLORS = ["#0d9488", "#6366f1", "#d97706", "#e11d48", "#0284c7", "#8b5cf6", "#65a30d", "#ea580c", "#0891b2", "#a21caf"];
export const groupColor = (cat1: number): string => GROUP_COLORS[Math.abs(cat1) % GROUP_COLORS.length] ?? "#64748b";
export const groupName = (cat1: number): string => `Group ${cat1}`;

/** Generic produce crate with a leaf sprig, tinted by group. Not a specific fruit, vegetable or meat. */
export function groupGlyph(cat1: number, size = 26): string {
  const c = groupColor(cat1);
  return `<svg class="grp-glyph" viewBox="0 0 28 28" width="${size}" height="${size}" aria-hidden="true"><path d="M14 10C13 5 16 2.5 21 2.5c.4 5-2.6 7.500-7 7.500z" fill="${c}" opacity=".55"/><rect x="2.5" y="10" width="23" height="15.500" rx="3.200" fill="${c}"/><path d="M2.500 15.200h23M2.500 20.300h23" stroke="#fff" stroke-opacity=".5" stroke-width="1.400"/></svg>`;
}
export const groupTag = (cat1: number, size = 22): string => `<span class="grp-tag">${groupGlyph(cat1, size)}<span>${esc(groupName(cat1))}</span></span>`;

/* Crate pictogram: kept, thrown away (grey, crossed) or avoided (dashed outline) */

type CrateState = "kept" | "thrown" | "saved";
function crate(state: CrateState, size: number): string {
  const body =
    state === "kept"
      ? `<rect x="2" y="8" width="24" height="16" rx="3" fill="#16a34a"/><path d="M2 13.300h24M2 18.700h24" stroke="#fff" stroke-opacity=".5" stroke-width="1.300"/>`
      : state === "thrown"
        ? `<rect x="2" y="8" width="24" height="16" rx="3" fill="#94a3b8"/><path d="M9 12.500l10 8M19 12.500l-10 8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`
        : `<rect x="3" y="9" width="22" height="14" rx="3" fill="none" stroke="#16a34a" stroke-width="1.800" stroke-dasharray="3 3"/><path d="M10 16l3 3 6-6" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<svg class="crate ${state}" viewBox="0 0 28 28" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
}

/** One row of `total` crates: the first `thrown` are binned, the rest are `rest` ("saved" or "kept"). */
export function crateRow(total: number, thrown: number, rest: CrateState = "saved", size = 26): string {
  const t = Math.max(0, Math.min(total, Math.round(thrown)));
  return `<span class="crate-row" role="img" aria-label="${t} of ${total} crates thrown away">${Array.from({ length: total }, (_, i) => crate(i < t ? "thrown" : rest, size)).join("")}</span>`;
}

/* Shelf gauge: ten slots on a shelf board, filled to `pct` */

export function shelfGauge(pct: number, label = ""): string {
  const slot = 22;
  const gap = 4;
  const w = 10 * slot + 9 * gap;
  const p = Math.max(0, Math.min(100, pct)) / 10;
  const slots = Array.from({ length: 10 }, (_, i) => {
    const x = i * (slot + gap);
    const f = Math.max(0, Math.min(1, p - i));
    return `<rect x="${x}" y="4" width="${slot}" height="30" rx="4" fill="#e2e9e4"/>${f > 0 ? `<rect x="${x}" y="${(4 + 30 * (1 - f)).toFixed(1)}" width="${slot}" height="${(30 * f).toFixed(1)}" rx="4" fill="#16a34a"/>` : ""}`;
  }).join("");
  return `<svg class="shelf-gauge" viewBox="0 0 ${w} 42" width="100%" height="42" preserveAspectRatio="xMinYMid meet" role="img" aria-label="${esc(label || `${Math.round(pct)} of every 100 wanted units served`)}">${slots}<rect x="0" y="36" width="${w}" height="5" rx="2.500" fill="#475569"/></svg>`;
}

/* Cards */

export interface StatCard {
  ico: string;
  tone?: Tone;
  /** The one big thing: a short phrase or number. */
  big: string;
  /** One line under it. */
  label: string;
  visual?: string;
  info?: string;
}

export const statCard = (c: StatCard): string =>
  `<div class="stat-card ${c.tone ?? "neutral"}"><div class="stat-top"><span class="stat-ico">${icon(c.ico, 20)}</span><span class="stat-label">${esc(c.label)}</span>${c.info ? info(c.info) : ""}</div><div class="stat-big">${c.big}</div>${c.visual ? `<div class="stat-visual">${c.visual}</div>` : ""}</div>`;

/* Direct-labelled horizontal bars: the highlighted bar is coloured, the rest grey */

export interface BarRow {
  label: string;
  value: number;
  /** Text printed at the end of the bar. */
  text?: string;
  color?: string;
  muted?: boolean;
  /** Left-hand HTML (an icon or glyph) shown before the label. */
  lead?: string;
  title?: string;
}

export function bars(rows: BarRow[], opts: { max?: number; aria?: string } = {}): string {
  const max = opts.max ?? Math.max(1e-9, ...rows.map((r) => r.value));
  return `<div class="hbars" role="img" aria-label="${esc(opts.aria ?? rows.map((r) => `${r.label}: ${r.text ?? fmtNum(r.value, 1)}`).join(", "))}">${rows
    .map(
      (r) =>
        `<div class="hb${r.muted ? " muted" : ""}"${r.title ? ` title="${esc(r.title)}"` : ""}><span class="hb-l">${r.lead ?? ""}${esc(r.label)}</span><span class="hb-t"><i style="width:${Math.max(1.5, (r.value / max) * 100).toFixed(1)}%;background:${r.color ?? (r.muted ? "#b6c2ba" : "#16a34a")}"></i></span><b class="hb-v">${esc(r.text ?? fmtNum(r.value, 1))}</b></div>`,
    )
    .join("")}</div>`;
}

/* Dumbbell: two dots per row on one shared scale, joined by a bar; the gap is the message */

export interface DumbbellRow {
  label: string;
  a: number;
  b: number;
  title?: string;
}

export function dumbbells(rows: DumbbellRow[], opts: { aLabel: string; bLabel: string; aColor?: string; bColor?: string; fmt?: (v: number) => string; aria?: string }): string {
  const ac = opts.aColor ?? "#94a3b8";
  const bc = opts.bColor ?? "#16a34a";
  const fmt = opts.fmt ?? ((v: number) => fmtNum(v, 1));
  const max = Math.max(1e-9, ...rows.flatMap((r) => [r.a, r.b])) * 1.08;
  const at = (v: number) => `${((v / max) * 100).toFixed(1)}%`;
  return `<div class="dumbbells" role="img" aria-label="${esc(opts.aria ?? `${opts.aLabel} against ${opts.bLabel}`)}"><div class="db-key"><span><i style="background:${ac}"></i>${esc(opts.aLabel)}</span><span><i style="background:${bc}"></i>${esc(opts.bLabel)}</span></div>${rows
    .map((r) => {
      const [lo, hi] = r.a < r.b ? [r.a, r.b] : [r.b, r.a];
      return `<div class="db-row"${r.title ? ` title="${esc(r.title)}"` : ""}><span class="db-l">${esc(r.label)}</span><span class="db-t"><i class="db-bar" style="left:${at(lo)};width:calc(${at(hi)} - ${at(lo)})"></i><i class="db-dot" style="left:${at(r.a)};background:${ac}"></i><i class="db-dot" style="left:${at(r.b)};background:${bc}"></i></span><span class="db-v"><s style="color:${ac}">${esc(fmt(r.a))}</s><b style="color:${bc}">${esc(fmt(r.b))}</b></span></div>`;
    })
    .join("")}</div>`;
}

/* A short step row with icons (for "how it works" and the pilot plan) */

export const steps = (items: { ico: string; text: string }[]): string =>
  `<ol class="vz-steps">${items.map((s, i) => `<li><span class="vz-step-ico">${icon(s.ico, 22)}</span><span class="vz-step-n">${i + 1}</span><span>${esc(s.text)}</span></li>`).join("")}</ol>`;
