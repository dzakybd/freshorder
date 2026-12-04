/**
 * Business-mode pieces of the "Tomorrow's order" route: the three stat cards, one visual row per item (crates for packs,
 * a status chip, three thin have / sells / order bars) and the drawer's one-line verdict. Every value comes from the
 * orders API; the only derived words are relative ones ("Busy" is the top third of items by recovered demand).
 */
import { esc, fmtInt, fmtNum, fmtShare } from "../domain";
import type { DemandCuts } from "../plain";
import { orderBadge } from "../plain";
import type { OrderEconomics, OrderRow, OrderTotals, SeriesRow } from "../types";
import { groupGlyph, groupName, statCard, statusChip } from "../viz";
import type { Tone } from "../viz";

const MAX_CRATES = 12;
const OFTEN_OUT = 0.5;

/** "Store 18 · item 4": the dataset has numeric ids only, so nothing here names a product. */
export function itemName(r: Pick<OrderRow, "store_id" | "label">, s?: Pick<SeriesRow, "product_id">): string {
  const pid = s?.product_id ?? /SKU (\d+)/.exec(r.label)?.[1];
  return `Store ${r.store_id}${pid === undefined ? "" : ` · item ${pid}`}`;
}

/** Round for reading: 2,579 becomes "2,600". The exact value goes in the ⓘ. */
const about = (v: number): string => fmtInt(v >= 1000 ? Math.round(v / 100) * 100 : v >= 100 ? Math.round(v / 10) * 10 : v);

export function statsHtml(t: OrderTotals, e: OrderEconomics): string {
  const capped = Math.round(t.series_capped_share * t.n_series);
  const skipped = Math.round(t.series_zero_order_share * t.n_series);
  const cards = [
    statCard({
      ico: "truck",
      tone: "good",
      big: `${fmtInt(t.total_packs)} <small>packs</small>`,
      label: "To order",
      info: `${fmtInt(t.total_units_ordered)} units across ${fmtInt(t.n_series)} items. One pack is ${fmtNum(e.pack_units, 0)} units, delivered ${e.lead_time_days} day after the order.`,
    }),
    statCard({
      ico: "full",
      tone: capped ? "warn" : "good",
      big: `${fmtInt(Math.round(t.series_capped_share * 100))}% <small>of items</small>`,
      label: "Held back",
      visual: capped ? statusChip("warn", "full", `Shelf full: ${fmtInt(capped)} items`) : statusChip("good", "check", "No item held back"),
      info: `Shelf full means the shelf, not demand, limits the order (shelf space holds about ${fmtNum(e.shelf_capacity_days, 1)} days of sales). ${fmtInt(skipped)} item${skipped === 1 ? "" : "s"} need nothing today: a whole pack would not pay off (skip today).`,
    }),
    statCard({
      ico: "coin",
      tone: "good",
      big: `about ${about(t.expected_profit)}`,
      label: "Expected profit",
      info: `${fmtNum(t.expected_profit, 0)} exactly, in the sample's money. Public sample data: ${fmtShare(e.switch_prob, 0)} of shoppers who find an empty shelf buy elsewhere.`,
    }),
  ];
  return `<div class="stat-row bo-stats">${cards.join("")}</div>`;
}

/* Status per row: one word, one colour, one icon */

interface Status {
  tone: Tone;
  ico: string;
  text: string;
}

export function rowStatus(r: Pick<OrderRow, "order_units" | "cap_binds">, s: SeriesRow | undefined, cuts: DemandCuts): Status {
  const b = orderBadge(r);
  if (b === "skip") return { tone: "neutral", ico: "check", text: "Skip today" };
  if (b === "full") return { tone: "warn", ico: "full", text: "Shelf full" };
  if (s && s.oos_day_share >= OFTEN_OUT) return { tone: "bad", ico: "emptyshelf", text: "Often runs out" };
  if (s && s.mean_demand >= cuts.high) return { tone: "accent", ico: "up", text: "Busy" };
  return { tone: "good", ico: "check", text: "Steady" };
}

/* Crates: one SVG per row, capped */

function crates(packs: number, warn: boolean): string {
  if (packs <= 0) return `<svg class="bo-crates" viewBox="0 0 19 14" width="19" height="14" aria-hidden="true"><rect x="1" y="1" width="15" height="11" rx="2.500" fill="none" stroke="#94a3b8" stroke-width="1.400" stroke-dasharray="3 2.500"/></svg>`;
  const n = Math.min(packs, MAX_CRATES);
  const fill = warn ? "#d97706" : "#16a34a";
  const body = Array.from({ length: n }, (_, i) => `<rect x="${i * 19 + 1}" y="1" width="16" height="12" rx="2.500"/><path d="M${i * 19 + 1} 7h16" stroke="#fff" stroke-opacity=".55" stroke-width="1.200"/>`).join("");
  return `<svg class="bo-crates" viewBox="0 0 ${n * 19} 14" width="${n * 19}" height="14" fill="${fill}" aria-hidden="true">${body}</svg>${packs > MAX_CRATES ? `<span class="bo-more">+${packs - MAX_CRATES}</span>` : ""}`;
}

/* Have / sells a day / order: three thin bars on one scale per row */

function miniBars(r: OrderRow): string {
  const vals: [string, number, string][] = [
    ["have", r.ip, "Have"],
    ["sell", r.median_demand ?? 0, "Sells a day"],
    ["order", r.order_units, "Order"],
  ];
  const max = Math.max(1, ...vals.map((v) => v[1]));
  const title = vals.map(([, v, n]) => `${n} ${fmtNum(v, 0)}`).join(" · ") + " (units)";
  return `<span class="bo-mini" role="img" aria-label="${esc(title)}" title="${esc(title)}">${vals.map(([c, v]) => `<i class="${c}" style="width:${Math.max(2, (v / max) * 100).toFixed(1)}%"></i>`).join("")}</span>`;
}

/** The columns' header cells that are not sortable. */
export const BAR_KEY = `<span class="bo-key"><i class="have"></i>Have<i class="sell"></i>Sells a day<i class="order"></i>Order</span>`;

export function rowHtml(r: OrderRow, s: SeriesRow | undefined, cuts: DemandCuts, selected: boolean): string {
  const st = rowStatus(r, s, cuts);
  const name = itemName(r, s);
  const packs = `${r.packs} pack${r.packs === 1 ? "" : "s"}`;
  return `<tr class="click" data-id="${r.series_id}" tabindex="0" aria-selected="${selected}" aria-label="${esc(`${name}, order ${packs}, ${st.text}`)}"><td class="bo-item" title="${esc(groupName(r.cat1))}">${groupGlyph(r.cat1, 26)}<span><b>${esc(name)}</b><small>${esc(groupName(r.cat1))}</small></span></td><td class="bo-packs" title="${esc(`${packs}, ${fmtInt(r.order_units)} units`)}"><b class="num">${fmtInt(r.packs)}</b>${crates(r.packs, orderBadge(r) === "full")}</td><td class="bo-status">${statusChip(st.tone, st.ico, st.text)}</td><td class="bo-bars">${miniBars(r)}</td></tr>`;
}

/** The drawer's one-line verdict. */
export function verdictHtml(x: { packs: number; order_units: number; cap_binds: boolean }): string {
  const p = `${x.packs} pack${x.packs === 1 ? "" : "s"}`;
  const chip = x.order_units === 0 ? statusChip("neutral", "check", "Skip today") : x.cap_binds ? statusChip("warn", "full", `Shelf full: capped at ${p}`) : statusChip("good", "truck", `Order ${p}`);
  return `<div class="bo-verdict" title="${esc(`${fmtInt(x.order_units)} units`)}">${chip}</div>`;
}
