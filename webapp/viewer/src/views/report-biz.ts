/** Business cover for the Report tab: three headline results and the PDF; the written report sits behind a disclosure. */
import "../styles/biz-misc.css";
import type { AppContext } from "../app";
import { getOverview } from "../api";
import { esc, fmtNum } from "../domain";
import { aboutHalf, aboutPct, pageHead, statCard, whole } from "../viz";
import { profitRange, wasteChange, wasteRange } from "../plain";

async function resultCards(ctx: AppContext): Promise<string> {
  const api = await ctx.api;
  if (api.kind !== "ready") return "";
  try {
    const o = await getOverview(api);
    const d = o.headline;
    const am = o.matched.find((m) => m.policy === "a_matched");
    const bm = o.matched.find((m) => m.policy === "b_matched");
    const kr = { d, a: am, b: bm, cA: o.comparisons.d_vs_a_matched, cB: o.comparisons.d_vs_b_matched };
    const waste = [wasteChange(d, am), wasteChange(d, bm)].filter((v): v is number => v !== null);
    const profit = [kr.cA?.profit_after_penalty_pct[1], kr.cB?.profit_after_penalty_pct[1]].filter((v): v is number => typeof v === "number");
    return `<div class="stat-row">
      ${waste.length ? statCard({ ico: "trash", tone: "good", big: `about ${aboutPct(...waste)}% less`, label: "Food thrown away", info: `Exact: ${wasteRange(kr)} against two common ordering rules at the same shelf availability.` }) : ""}
      ${statCard({ ico: "shelf", tone: "good", big: `${whole(d.fill_rate_pct)}%`, label: "Demand served, shelves as full", info: `Exact: ${fmtNum(d.fill_rate_pct, 1)}% of customer demand served, the same as those rules.` })}
      ${profit.length ? statCard({ ico: "coin", tone: "good", big: `about ${aboutHalf(...profit)}% more`, label: "Profit", info: `Exact: ${profitRange(kr)} after the cost of lost shoppers.` }) : ""}
    </div>`;
  } catch {
    return "";
  }
}

export async function reportCoverHtml(ctx: AppContext, pdfHref: string, dlIcon: string): Promise<string> {
  const cards = await resultCards(ctx);
  return `<div class="rc-cover">
    ${pageHead("Less food thrown away, shelves just as full", "The report in one screen: key results and the PDF.", "The written report explains the data, the method, the checks and the limits. The numbers here are rounded; the exact figures are in the info bubbles and the full report.")}
    ${cards}
    <div class="rc-cta"><a class="btn primary" href="${esc(pdfHref)}" download="freshorder-report.pdf">${dlIcon} Download the PDF report</a></div>
    <details class="more rc-full"><summary>Read the full report</summary><div class="more-body" id="rc-body"><p class="muted"><span class="spinner"></span> Loading…</p></div></details>
  </div>`;
}
