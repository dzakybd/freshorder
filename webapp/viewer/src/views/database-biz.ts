/** Business view of the Database tab: each table as a small icon card with a short purpose. */
import "../styles/biz-misc.css";
import { esc, fmtInt } from "../domain";
import { icon } from "../icons";
import type { DbTable } from "../types";

const CONCEPT: Record<string, [string, string]> = {
  stores: ["store", "The four stores"],
  series: ["shelf", "Each item in each store"],
  series_days: ["calendar", "Daily sales and stockouts per item"],
  forecasts: ["up", "Demand forecasts for coming days"],
  orders: ["cart", "Tomorrow's recommended orders"],
  policies: ["flag", "The ordering rules compared"],
  replay_days: ["clock", "Day-by-day record of each rule"],
  replay_summary: ["clip", "Results per ordering rule"],
  sensitivity: ["tag", "Results when assumptions change"],
  frontier: ["arrow", "Waste against shelf availability"],
  stock_modes: ["emptyshelf", "Simulated: results by stock method"],
  stock_trace: ["box", "Simulated: stock, day by day"],
  pilot_readout: ["megaphone", "Simulated pilot results"],
  run_metrics: ["coin", "Every saved result file"],
};

const short = (text: string): string => text.split(/\s+/).slice(0, 8).join(" ");

export function tablesOverview(tables: DbTable[]): string {
  return `<div class="dbz-grid" role="list">${tables
    .map((t) => {
      const [ico, purpose] = CONCEPT[t.table] ?? ["box", short(t.description)];
      return `<button type="button" role="listitem" class="dbz-card" data-open="${esc(t.table)}" aria-label="Open table ${esc(t.table)}"><span class="dbz-ico">${icon(ico, 20)}</span><b>${esc(t.table)}</b><span class="dbz-t">${esc(purpose)}</span><small class="num">${fmtInt(t.rows)} rows</small></button>`;
    })
    .join("")}</div>`;
}
