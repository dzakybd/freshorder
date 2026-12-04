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
import { info } from "./viz";
import type { OrderExplanation } from "./types";

interface Step {
  ico: string;
  label: string;
  value: string;
  sub: string;
  tone: "done" | "warn" | "next";
}

const num = (v: number): string => fmtInt(v);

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
    { ico: "box", label: "Delivered", value: num(row.delivered), sub: "Units that arrived today.", tone: "done" },
    { ico: "cart", label: "Sold", value: num(row.sold), sub: `Units sold, of ${fmtInt(row.demand)} customers wanted.`, tone: "done" },
    { ico: "trash", label: "Wasted", value: row.wasted >= 0.5 ? num(row.wasted) : "none", sub: row.wasted >= 0.5 ? "Units that passed their shelf life." : "Nothing expired.", tone: row.wasted >= 0.5 ? "warn" : "done" },
    { ico: "alert", label: "Short", value: row.lost >= 0.5 ? num(row.lost) : "none", sub: row.lost >= 0.5 ? "Units wanted but not on the shelf." : "No sale missed.", tone: row.lost >= 0.5 ? "warn" : "done" },
  ];
  if (record) steps.push({ ico: "clock", label: "Empty", value: record.oos_hours ? `${record.oos_hours} h` : "0 h", sub: "Hours the shelf was empty, in the store's own record.", tone: record.oos_hours ? "warn" : "done" });
  steps.push({ ico: "clip", label: "Order", value: `${x.packs} pack${x.packs === 1 ? "" : "s"}`, sub: `${fmtInt(x.order_units)} units, arrives tomorrow.`, tone: "next" });
  const about = `Left to right: how this item's shelf went today (${when}), then the order placed now, which arrives on ${dayToDate(x.origin + 1)}. Delivered, sold, wasted and short come from the replay of the new rule, a model on past data. Empty is what the store itself recorded under its own ordering. Numbers are units of product.`;
  return `<div class="bo-jwrap"><h3>How today went ${info(about)}</h3>
    <ol class="bo-j">${steps.map((s) => `<li class="bo-step ${s.tone}" title="${esc(s.sub)}"><span class="bo-step-ico">${icon(s.ico, 16)}</span><span class="bo-step-l">${esc(s.label)}</span><b class="bo-step-v num">${esc(s.value)}</b></li>`).join("")}</ol></div>`;
}
