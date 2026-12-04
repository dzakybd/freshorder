/**
 * Data contract of the Indonesia page: `web/indonesia.json`, written by pipeline/freshops/indonesia.py (`make indonesia`).
 * Only facts with status verified or changed and a source link are in the file, so everything printed from `facts` has a source.
 * A section whose evidence is missing has `sections[name] === "pending"` and its block is null or empty: the page then says
 * "evidence pending" for that section and renders the rest.
 */
import { getJson } from "../data";
import { esc, fmtNum } from "../domain";

export type SectionState = "ok" | "partial" | "pending";

export interface IdFact {
  id: string;
  label: string;
  value: number | string | null;
  value_num: number | null;
  unit: string;
  year: number | string | null;
  source: string;
  url: string;
  quote: string;
  status: "verified" | "changed";
  note: string;
}

export interface IdFunnelStep {
  key: string;
  label: string;
  value: number;
  fact_ids: string[];
  derived: boolean;
}

export interface IdEvent {
  start: string;
  end: string;
  event: string;
  type: string;
  kind: string;
  source: string;
  url: string;
}

export interface IdDemandBand {
  year: number;
  ramp: { start: string; end: string; from: number; to: number };
  dip: { start: string; end: string; mult: number };
}

export interface IdCalendar {
  events: IdEvent[];
  years: number[];
  lebaran: { year: number; date: string }[];
  demand_assumed: IdDemandBand[];
  assumed_note: string;
}

export interface IdSeries {
  commodity: string;
  key: string;
  dates: string[];
  prices: number[];
  n_regions: number;
  first: string;
  last: string;
  n_obs: number;
  basis: string;
  source: string;
}

export interface IdSpread {
  commodity: string;
  key: string;
  date: string | null;
  n_regions: number | null;
  min: number;
  min_region: string;
  max: number;
  max_region: string;
  median: number | null;
  source?: string;
  basis: string;
}

export interface IdPriceOverview {
  file: string;
  commodity: string;
  key: string;
  n_regions: number;
  first: string;
  last: string;
  n_obs: number;
  basis: string;
  source: string;
}

export interface IdCostMoves {
  key: string;
  label: string;
  fact_id: string;
  moves: { year: number; pct: number }[];
}

export interface IdPolicyResult {
  waste: number;
  fill: number;
  profit: number;
  waste_range: (number | null)[];
  fill_range: (number | null)[];
  profit_range: (number | null)[];
  best_profit_share: number | null;
}

export interface IdSimCommodity {
  key: string;
  label: string;
  shelf_days: number | null;
  margin: number | null;
  cost_path: string;
  policies: Record<string, IdPolicyResult>;
}

export interface IdCrRow {
  case: string;
  price: number;
  cost: number;
  cu: number;
  co: number;
  cr: number;
  q: number;
  exp_leftover: number;
  exp_shortfall: number;
}

export interface IdSimulation {
  what_this_is: string;
  attribution: string;
  window: string;
  central: { ramadan_multiplier: number; mudik_dip: number };
  assumptions: Record<string, unknown>;
  policies: { id: string; name: string; original: string }[];
  commodities: IdSimCommodity[];
  n_scenarios: Record<string, number | null>;
  critical_ratio?: { assumptions: Record<string, unknown>; rows: IdCrRow[] };
}

export interface Indonesia {
  _fixture?: string;
  generated: string;
  accessed: string | null;
  sections: { market: SectionState; calendar: SectionState; prices: SectionState; simulation: SectionState };
  missing_inputs: string[];
  warnings: string[];
  held_back: { not_verified: number; no_source: number };
  facts: IdFact[];
  slots: Record<string, string>;
  unfilled: string[];
  funnel: IdFunnelStep[];
  calendar: IdCalendar | null;
  cost_moves: IdCostMoves[];
  prices: {
    series: IdSeries[];
    spread: IdSpread[];
    overview: IdPriceOverview[];
    sources: string[];
    ramadans: { year: number; start: string; end: string; lebaran: string }[];
  } | null;
  simulation: IdSimulation | null;
  pilot: { year: number; shadow_start: string; shadow_end: string; go_live: string } | null;
}

let cached: ReturnType<typeof getJson<Indonesia>> | null = null;
/** One fetch shared by every page of the Indonesia app; a failed load is not remembered. */
export const loadIndonesia = () => {
  cached ??= getJson<Indonesia>("indonesia.json");
  cached.catch(() => (cached = null));
  return cached;
};

/* Facts */

export const factBySlot = (d: Indonesia, slot: string): IdFact | undefined => {
  const id = d.slots[slot];
  return id ? d.facts.find((f) => f.id === id) : undefined;
};

export const factsById = (d: Indonesia, ids: string[]): IdFact[] => ids.flatMap((id) => d.facts.find((f) => f.id === id) ?? []);

const group = (n: number): string => fmtNum(n, Number.isInteger(n) ? 0 : 1);

/** A fact's value as printed: "USD 102 bn", "76%", "48,158 stores". Range strings ("73-76") stay as written. */
export function fmtFact(f: IdFact): string {
  const v = typeof f.value === "number" ? group(f.value) : String(f.value ?? "–");
  const unit = f.unit.trim();
  if (unit === "%") return `${v}%`;
  const cur = /^(USD|US\$|IDR|Rp)\s*(.*)$/i.exec(unit);
  if (cur) return `${cur[1]} ${v}${cur[2] ? ` ${cur[2]}` : ""}`;
  return unit ? `${v} ${unit}` : v;
}

/** The popover body for a fact: its value, the source as a link, the quote and any note. */
export function factPopover(f: IdFact): string {
  const when = f.year ? ` (${esc(String(f.year))})` : "";
  const quote = f.quote ? `<p>“${esc(f.quote)}”</p>` : "";
  const note = f.note ? `<p>${esc(f.note)}</p>` : "";
  const changed = f.status === "changed" ? `<p><b>Changed</b> after checking the source.</p>` : "";
  return `<p><b>${esc(f.label)}</b>: ${esc(fmtFact(f))}${when}</p>${quote}${note}${changed}<p>Source: <a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" style="color:#bbf7d0">${esc(f.source || f.url)}</a></p>`;
}

/* Calendar kinds: label, colour and the lane each is drawn in */

export interface KindMeta {
  label: string;
  color: string;
  lane: "long" | "short" | "tick";
}

export const KINDS: Record<string, KindMeta> = {
  ramadan: { label: "Ramadan", color: "#0f766e", lane: "long" },
  mudik: { label: "Mudik (travel home)", color: "#f59e0b", lane: "long" },
  school: { label: "School holiday", color: "#0284c7", lane: "long" },
  lebaran: { label: "Lebaran (Idul Fitri)", color: "#15803d", lane: "short" },
  cuti: { label: "Joint leave (cuti bersama)", color: "#86efac", lane: "short" },
  adha: { label: "Idul Adha", color: "#7c3aed", lane: "short" },
  christmas: { label: "Christmas, New Year", color: "#e11d48", lane: "short" },
  imlek: { label: "Imlek", color: "#dc2626", lane: "short" },
  thr: { label: "THR bonus due", color: "#d97706", lane: "short" },
  holiday: { label: "Other holiday", color: "#94a3b8", lane: "tick" },
  payday: { label: "Payday", color: "#64748b", lane: "tick" },
  other: { label: "Other", color: "#94a3b8", lane: "tick" },
};
export const kindMeta = (k: string): KindMeta => KINDS[k] ?? KINDS["other"]!;

/* Dates */

export const DAY = 86_400_000;
export const utc = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
export const dayNum = (iso: string): number => Math.round(utc(iso) / DAY);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = MONTHS;
/** "31 Mar 2025" */
export const longDate = (iso: string): string => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** "31 Mar" */
export const shortDate = (iso: string): string => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
export const span = (e: { start: string; end: string }): string => (e.start === e.end ? longDate(e.start) : `${longDate(e.start)} to ${longDate(e.end)}`);
