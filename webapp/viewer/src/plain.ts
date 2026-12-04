/**
 * Business-mode copy: plain-language names, sentence templates and small HTML blocks shared by the views.
 * Every number in a sentence comes from an API field; there is no language model and no invented figure.
 */
import { esc, fmtInt, fmtNum, fmtSigned } from "./domain";
import { term } from "./glossary";
import { icon } from "./icons";
import type { Comparison, OrderExplanation, OrderRow, PolicyId, PolicyMetrics, SeriesRow } from "./types";
import type { Tile } from "./ui";

/** The money assumption in words (the scripts' formula: price 1.0, cost 0.70 per unit). */
export const PLAIN_MONEY = "assuming each item sells for 1.00 and costs 0.70";

export const POLICY_PLAIN: Record<PolicyId, string> = {
  d: "New rule (recommended)",
  c: "Smart rule, forecast ranges",
  c0: "Smart rule, simple ranges",
  c1: "Smart rule, one day only",
  b: "Safety-stock rule",
  b_matched: "Safety-stock rule, same shelf availability",
  a: "Order the 7-day average",
  a_matched: "7-day average, same shelf availability",
  a2: "Order what the store sold",
  o: "Perfect foresight (best possible)",
};

/* Blocks */

export const bizHead = (eyebrow: string, title: string, lead = ""): string =>
  `<div class="page-head"><span class="eyebrow">${esc(eyebrow)}</span><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ""}</div>`;

export const means = (html: string): string => `<aside class="means"><b>What this means for you</b>${html}</aside>`;

export const takeaway = (html: string): string => `<p class="takeaway">${html}</p>`;

/** A collapsed section for the technical detail that Business mode moves out of the way. */
export const how = (html: string, title = "How is this calculated?", open = false): string =>
  `<details class="how"${open ? " open" : ""}><summary>${esc(title)}</summary><div class="how-body">${html}</div></details>`;

/* The three headline results */

export interface KeyResults {
  d: PolicyMetrics;
  a?: PolicyMetrics;
  b?: PolicyMetrics;
  cA?: Comparison;
  cB?: Comparison;
}

export const wasteChange = (d: PolicyMetrics, base?: PolicyMetrics): number | null => (base && base.waste_pct ? ((d.waste_pct - base.waste_pct) / base.waste_pct) * 100 : null);

function range(vals: (number | null | undefined)[], digits: number, unit: string): string {
  const v = vals.filter((x): x is number => typeof x === "number");
  if (!v.length) return "–";
  return v.map((x) => fmtSigned(x, digits, unit)).join(" to ");
}

export const wasteRange = (k: KeyResults): string => range([wasteChange(k.d, k.a), wasteChange(k.d, k.b)], 0, "%");
export const profitRange = (k: KeyResults): string => range([k.cA?.profit_after_penalty_pct[1], k.cB?.profit_after_penalty_pct[1]], 1, "%");

/** The three tiles every business page can lead with. */
export function keyTiles(k: KeyResults): Tile[] {
  return [
    { label: "Less food thrown away", value: wasteRange(k), sub: `compared with two common ordering rules at the same shelf availability`, tone: "good" },
    { label: "Shelves stay as full", value: `${fmtNum(k.d.fill_rate_pct, 1)}%`, sub: `of customer demand served (${term("fill rate")}), the same as those rules`, tone: "accent" },
    { label: "Profit", value: profitRange(k), sub: `${PLAIN_MONEY}`, tone: "good" },
  ];
}

/* Items */

export interface DemandCuts {
  low: number;
  high: number;
}

/** Terciles of recovered demand across all items, so "busy" and "slow" are relative to the other items. */
export function demandCuts(all: SeriesRow[]): DemandCuts {
  const v = all.map((s) => s.mean_demand).sort((a, b) => a - b);
  return { low: v[Math.floor(v.length / 3)] ?? 0, high: v[Math.floor((2 * v.length) / 3)] ?? 0 };
}

const speed = (s: SeriesRow, c: DemandCuts): string => (s.mean_demand >= c.high ? "Busy item" : s.mean_demand <= c.low ? "Slow item" : "Steady item");

function stockoutPhrase(s: SeriesRow): string {
  const pct = `${fmtInt(s.oos_day_share * 100)}% of days`;
  return s.oos_day_share >= 0.5 ? `often sells out (empty shelf on ${pct})` : s.oos_day_share >= 0.25 ? `sometimes sells out (empty shelf on ${pct})` : `rarely sells out (empty shelf on ${pct})`;
}

export type OrderBadge = "full" | "skip" | null;

export function orderBadge(r: Pick<OrderRow, "order_units" | "cap_binds">): OrderBadge {
  return r.order_units === 0 ? "skip" : r.cap_binds ? "full" : null;
}

export const BADGE_TEXT: Record<Exclude<OrderBadge, null>, string> = { full: "Shelf full", skip: "Skip today" };
export const badgeHtml = (b: OrderBadge): string => (b ? `<span class="badge ${b}">${BADGE_TEXT[b]}</span>` : "");

/** One plain sentence for a row of the order table. */
export function orderWhy(r: OrderRow, s: SeriesRow | undefined, cuts: DemandCuts, pack: number): string {
  const have = `${fmtInt(r.ip)} on hand or on the way`;
  const lead = s ? `${speed(s, cuts)}, ${stockoutPhrase(s)}` : "";
  const sells = r.median_demand !== null ? `typically sells about ${fmtInt(r.median_demand)} a day` : "";
  const packs = `${r.packs} pack${r.packs === 1 ? "" : "s"}`;
  let tail: string;
  if (r.order_units === 0) tail = `skip today: a whole pack of ${fmtInt(pack)} does not pay off for this item`;
  else if (r.cap_binds) tail = `shelf space limits the order to ${packs}`;
  else if (r.median_demand !== null && r.ip + r.order_units >= r.median_demand) tail = `ordering ${packs} covers a normal day with a safety margin`;
  else tail = `ordering ${packs} tops up the stock`;
  const out = [lead, have, r.order_units === 0 ? sells : "", tail].filter(Boolean).join("; ");
  return out.charAt(0).toUpperCase() + out.slice(1) + ".";
}

/** The drawer's lead sentence, from the explanation's own fields. */
export function orderWhyLong(x: OrderExplanation, cuts: DemandCuts): string {
  const s = x.series;
  const intro = `${speed(s, cuts)}: it ${stockoutPhrase(s)}${x.median_demand !== null ? ` and typically sells about ${fmtInt(x.median_demand)} a day` : ""}.`;
  const have = `You have ${fmtNum(x.ip, 0)} on hand or on the way.`;
  const packs = `${x.packs} pack${x.packs === 1 ? "" : "s"} (${fmtInt(x.order_units)} units)`;
  let act: string;
  if (x.order_units === 0 && (x.q_cont ?? 0) <= 0) act = "That already covers tomorrow, so skip today.";
  else if (x.order_units === 0) act = `Skip today: it needs only about ${fmtNum(x.q_cont_capped ?? x.q_cont ?? 0, 0)} more units, and a whole pack of ${fmtInt(x.pack)} ${x.cap_binds ? "would not fit within shelf space" : "would likely be thrown away"}.`;
  else if (x.cap_binds) act = `Ordering more would be sensible, but shelf space only fits about ${fmtNum(x.cap, 0)} units in total, so the order is held at ${packs}.`;
  else if (x.median_demand !== null && x.ip + x.order_units >= x.median_demand) act = `Ordering ${packs} covers a normal day with a safety margin.`;
  else act = `Ordering ${packs} tops up the stock.`;
  return `${intro} ${have} ${act}`;
}

/** Have / sells a day / order as three big bars on one scale, each with a concept icon. Units of product. */
export function haveSellOrderHtml(x: OrderExplanation): string {
  const rows: [string, string, number, string, string][] = [
    ["Have", "shelf", x.ip, "have", "Stock on the shelf plus stock already on the way."],
    ["Sells a day", "cart", x.median_demand ?? 0, "sell", "A typical day's sales for this item."],
    ["Order", "truck", x.order_units, "order", "Units in tomorrow's order."],
  ];
  const max = Math.max(1, ...rows.map((r) => r[2]));
  return `<div class="hso bo-hso" role="img" aria-label="${esc(rows.map(([n, , v]) => `${n}: ${fmtNum(v, 0)} units`).join(", "))}"><span class="bo-hso-cap">in units</span>${rows
    .map(([name, ico, v, cls, tip]) => `<div class="hso-row" title="${esc(tip)}"><span>${icon(ico, 18)}${esc(name)}</span><div class="hso-track"><i class="${cls}" style="width:${Math.max(1, (v / max) * 100).toFixed(1)}%"></i></div><b class="num">${fmtNum(v, 0)}</b></div>`)
    .join("")}</div>`;
}
