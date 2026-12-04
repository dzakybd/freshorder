/** Constants and formatting shared by every view. */
import type { MoneyAssumptions, PolicyId } from "./types";

export const LIVE_URL = "https://freshorder.dzaky.ai.id";
export const REPO_URL = "https://github.com/dzakybd/freshorder";
export const RAW_URL = `${REPO_URL}/raw/main/`;
export const BLOB_URL = `${REPO_URL}/blob/main/`;

/** One colour per policy, used in every chart and legend. d (the recommended policy) gets the brand green. */
export const POLICY_COLORS: Record<PolicyId, string> = {
  d: "#16a34a",
  c: "#0d9488",
  c0: "#5eead4",
  c1: "#0891b2",
  b: "#6366f1",
  b_matched: "#4f46e5",
  a: "#f59e0b",
  a_matched: "#d97706",
  a2: "#e11d48",
  o: "#64748b",
};
export const policyColor = (p: string): string => POLICY_COLORS[p as PolicyId] ?? "#94a3b8";

const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const fmtInt = (v: number): string => int.format(v);
/** Fixed decimals with thousands separators. */
export const fmtNum = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** A 0-100 percentage. */
export const fmtPct = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined || !Number.isFinite(v) ? "–" : `${fmtNum(v, digits)}%`);
/** A 0-1 share as a percentage. */
export const fmtShare = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined ? "–" : fmtPct(v * 100, digits));
/** Signed value with a real minus sign. */
export const fmtSigned = (v: number, digits = 1, unit = ""): string => {
  const r = Number(v.toFixed(digits));
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${fmtNum(Math.abs(r), digits)}${unit}`;
};
/** A 95% interval [low, point, high] as "+1.3% (0.6 to 2.0)". */
export const fmtCI = (ci: [number, number, number], digits = 1, unit = "%"): string =>
  `${fmtSigned(ci[1], digits, unit)} <span class="ci">(95% CI ${fmtSigned(ci[0], digits)} to ${fmtSigned(ci[2], digits)})</span>`;

/** The assumption line every currency figure carries. */
export const moneyNote = (a: MoneyAssumptions): string =>
  `assumed price ${fmtNum(a.price_per_unit_currency, 2)} per unit, cost ${fmtInt(a.unit_cost_share_of_price * 100)}% of price; units = normalised quantity ×${fmtInt(a.unit_scale)}`;
/** Money in the scripts' formula units (price 1.0, cost 0.70). */
export const FORMULA_NOTE = "formula units: price 1.0, cost 0.70 per unit";

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Query-selector that throws, so a markup typo fails loudly instead of as an undefined later. */
export function q<T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
}

export function qa<T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T[] {
  return [...root.querySelectorAll<T>(sel)];
}

export const prefersReducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const CHEVRON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const CLOSE = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
export const EXTERNAL = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 3H3.5A.5.5 0 0 0 3 3.5v9a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V10M9 3h4v4M13 3 7.5 8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const INFO = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4M8 4.8v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

/** Sidebar icons (24-unit grid, stroked). */
export const NAV_ICONS: Record<string, string> = {
  overview: "M4 13h6V4H4zM14 20h6v-9h-6zM14 4v3h6V4zM4 20h6v-3H4z",
  orders: "M5 7h14l-1.5 12h-11zM9 7V5a3 3 0 0 1 6 0v2",
  forecast: "M3 17c3-1 4-6 7-7s5 3 8 1 3-6 3-6M3 21h18",
  audit: "M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5M7.5 10.5h6",
  replay: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4l3 2",
  stock: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  report: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  database: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  downloads: "M12 3v12m-5-5 5 5 5-5M4 20h16",
  context: "M9 4.5a3.5 3.5 0 0 1 3.4 2.6M5.5 8a3.5 3.5 0 0 1 2-3M7 19a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 9.5a4.8 4.8 0 0 1 0 9.5z",
  local: "M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10zM12 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  indonesia: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
};
export const navIcon = (key: string, size = 16): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${NAV_ICONS[key] ?? ""}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Days are 0-based from 2024-03-28 in every table. */
const D0 = Date.UTC(2024, 2, 28);
export const dayToDate = (day: number): string => new Date(D0 + day * 86_400_000).toISOString().slice(0, 10);
