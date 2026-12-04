/**
 * "Order journey" in the Business-mode order drawer: a horizontal stepper for one item, built only from fields the API
 * returns. The first four steps are today's row of the replay ledger for the new rule (`/api/replay/series/{id}`), the
 * empty-shelf hours are the store's own record (`/api/series/{id}/days`), and the last step is today's order
 * (`/api/orders/{id}`). A step whose data is missing is dropped, not filled in.
 */
import type { ReadyApi } from "./api";
import { getReplaySeries, getSeriesDays } from "./api";
import { dayToDate, esc, fmtInt } from "./domain";
import { icon } from "./icons";
import type { OrderExplanation } from "./types";

interface Step {
  ico: string;
  label: string;
  value: string;
  sub: string;
  tone: "done" | "warn" | "next";
}

const units = (v: number): string => `${fmtInt(v)} unit${Math.round(v) === 1 ? "" : "s"}`;

export async function journeyHtml(api: ReadyApi, x: OrderExplanation): Promise<string | null> {
  const [replay, days] = await Promise.all([
    getReplaySeries(api, x.series.series_id, ["d"]).catch(() => null),
    getSeriesDays(api, x.series.series_id, { from: x.origin, to: x.origin }).catch(() => null),
  ]);
  const row = replay?.policies.find((p) => p.policy === "d")?.days.find((d) => d.day === x.origin);
  if (!row) return null;
  const record = days?.days.find((d) => d.day === x.origin);
  const when = dayToDate(x.origin);
  const steps: Step[] = [
    { ico: "box", label: "Delivered", value: units(row.delivered), sub: "arrived today", tone: "done" },
    { ico: "cart", label: "Sold", value: units(row.sold), sub: `of ${fmtInt(row.demand)} customers wanted`, tone: "done" },
    { ico: "trash", label: "Thrown away", value: row.wasted >= 0.5 ? units(row.wasted) : "none", sub: row.wasted >= 0.5 ? "passed its shelf life" : "nothing expired", tone: row.wasted >= 0.5 ? "warn" : "done" },
    { ico: "alert", label: "Ran short", value: row.lost >= 0.5 ? units(row.lost) : "none", sub: row.lost >= 0.5 ? "wanted, not on the shelf" : "no sale missed", tone: row.lost >= 0.5 ? "warn" : "done" },
  ];
  if (record) steps.push({ ico: "clock", label: "Shelf empty", value: record.oos_hours ? `${record.oos_hours} h` : "no hours", sub: "in the store's own record", tone: record.oos_hours ? "warn" : "done" });
  steps.push({ ico: "clip", label: "Order placed", value: `${x.packs} pack${x.packs === 1 ? "" : "s"}`, sub: `${fmtInt(x.order_units)} units, arrives tomorrow`, tone: "next" });
  return `<div class="journey-wrap"><h3>Order journey</h3>
    <ol class="journey">${steps.map((s) => `<li class="step ${s.tone}"><span class="step-ico">${icon(s.ico, 18)}</span><b>${esc(s.label)}</b><span class="step-val num">${esc(s.value)}</span><small>${esc(s.sub)}</small></li>`).join("")}</ol>
    <p class="note">Left to right: how this item's shelf went today (${esc(when)}), then the order placed now, which arrives on ${esc(dayToDate(x.origin + 1))}. Delivered, sold, thrown away and ran short come from the replay of the new rule, a model on past data. Shelf empty is what the store itself recorded under its own ordering.</p></div>`;
}
