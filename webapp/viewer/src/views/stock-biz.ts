/** Business view of "Stock accuracy": a simulated-label chip, before/after bars and a book-stock-against-reality line. */
import "../styles/biz-misc.css";
import type { Layer, PlotSpec } from "../charts";
import { esc, fmtInt, fmtNum, fmtPct } from "../domain";
import { icon } from "../icons";
import type { Stock, StockMode } from "../types";
import { aboutPct, bars, info, more, pageHead, shelfGauge, statCard, statusChip, whole } from "../viz";
import type { BarRow } from "../viz";

export const SA_COLORS = { book: "#94a3b8", real: "#16a34a", gap: "#dc2626" };

const MODE_SHORT: Record<StockMode["mode"], string> = {
  truth: "Best case",
  hmm: "Corrected",
  book_reset: "Reset at counts",
  book: "Never fixed",
};
const ORDER: StockMode["mode"][] = ["truth", "hmm", "book_reset", "book"];

const light = (ok: boolean, text: string): string => `<span class="bm-lead-ico ${ok ? "good" : "bad"}" title="${esc(text)}">${icon(ok ? "check" : "alert", 16)}</span>`;

export function stockBizHtml(st: Stock, label: (id: number) => string): string {
  const truth = st.modes.find((m) => m.mode === "truth");
  const book = st.modes.find((m) => m.mode === "book");
  const hmm = st.modes.find((m) => m.mode === "hmm");
  const lostProfit = truth && book ? ((truth.profit_after_switch_penalty - book.profit_after_switch_penalty) / Math.abs(truth.profit_after_switch_penalty)) * 100 : null;
  const head = pageHead(
    lostProfit === null ? "Wrong stock counts empty shelves and cost profit" : `Wrong stock counts empty shelves and cost about ${aboutPct(lostProfit)}% of profit`,
    "Counting stock and correcting the system's number wins it back.",
    "Orders start from the stock the system thinks is in the store. If damage, theft or miscounts are never recorded, it orders too little and the shelf runs empty. The data has no stock records, so the errors here are simulated, and the correcting method is given the true loss process, so its result is a best case.",
  );
  const modes = ORDER.map((k) => st.modes.find((m) => m.mode === k)).filter((m): m is StockMode => !!m);
  const best = truth?.profit_after_switch_penalty ?? 1;
  const fillRows: BarRow[] = modes.map((m) => {
    const ok = m.fill_rate_pct >= 90;
    return { label: MODE_SHORT[m.mode], value: m.fill_rate_pct, text: `${whole(m.fill_rate_pct)}%`, lead: light(ok, ok ? "shelves stay stocked" : "shelves run empty"), color: ok ? "#16a34a" : "#dc2626", muted: m.mode === "truth", title: `${fmtPct(m.fill_rate_pct)} of demand served` };
  });
  const profitRows: BarRow[] = modes.map((m) => {
    const pct = (m.profit_after_switch_penalty / Math.abs(best)) * 100;
    const ok = pct >= 90;
    return { label: MODE_SHORT[m.mode], value: pct, text: `${whole(pct)}%`, lead: light(ok, ok ? "profit kept" : "profit lost"), color: ok ? "#16a34a" : "#dc2626", muted: m.mode === "truth", title: `Profit ${fmtInt(m.profit_after_switch_penalty)}` };
  });
  const cards =
    truth && book && hmm
      ? `<div class="stat-row">
          ${statCard({ ico: "emptyshelf", tone: "bad", big: `${whole(book.fill_rate_pct)}%`, label: "Demand served, count never fixed", visual: shelfGauge(book.fill_rate_pct), info: `Exact: ${fmtPct(book.fill_rate_pct)} of demand served with an uncorrected count, against ${fmtPct(truth.fill_rate_pct)} with the true stock.` })}
          ${statCard({ ico: "coin", tone: "bad", big: `about ${aboutPct(lostProfit ?? 0)}% less`, label: "Profit with a wrong count", info: `Exact: ${fmtNum(lostProfit ?? 0, 1)}% less profit than ordering from the true stock.` })}
          ${statCard({ ico: "shelf", tone: "good", big: `${whole(hmm.fill_rate_pct)}%`, label: "Demand served, count corrected", visual: shelfGauge(hmm.fill_rate_pct), info: `Exact: ${fmtPct(hmm.fill_rate_pct)} when the system corrects its stock between counts.` })}
        </div>`
      : "";
  const table = `<div class="table-wrap dt"><table><thead><tr><th>How the system knows its stock</th><th class="num">Demand served</th><th class="num">Food thrown away</th><th class="num">Profit</th><th class="num">Average stock error (units)</th></tr></thead><tbody>${st.modes
    .map((m) => `<tr class="${m.mode === "hmm" ? "hl" : ""}"><td class="lab">${esc(MODE_SHORT[m.mode])}</td><td class="num">${fmtPct(m.fill_rate_pct)}</td><td class="num">${fmtPct(m.waste_pct, 2)}</td><td class="num">${fmtInt(m.profit_after_switch_penalty)}</td><td class="num">${fmtNum(m.stock_mae_units, 2)}</td></tr>`)
    .join("")}</tbody></table></div>`;
  const corruption = `<div class="kv">${Object.entries(st.corruption)
    .map(([k, v]) => `<div><dt>${esc(k.replaceAll("_", " "))}</dt><dd>${typeof v === "boolean" ? (v ? "yes" : "no") : fmtNum(v, Number.isInteger(v) ? 0 : 2)}</dd></div>`)
    .join("")}</div>`;
  return `<div class="bm-chip-row">${statusChip("warn", "flask", "Simulated")}</div>
    ${head}
    ${cards}
    <div class="bm-pair">
      <section class="vz-panel"><h3 class="vz-title">Shelves stay stocked only with a corrected count ${info("Share of customer demand served on the shelf. Best case: the true stock is known. Corrected: the system fixes its number between counts. Reset at counts: it only resets when someone counts. Never fixed: the count is never corrected.")}</h3>${bars(fillRows, { max: 100, aria: "Demand served for each way of knowing the stock" })}</section>
      <section class="vz-panel"><h3 class="vz-title">${lostProfit === null ? "A wrong count costs profit" : `A wrong count costs about ${aboutPct(lostProfit)}% of profit`} ${info("Profit as a share of the best case, the true stock. Profit includes the cost of lost shoppers.")}</h3>${bars(profitRows, { max: 100, aria: "Profit compared with the best case" })}</section>
    </div>
    <section class="vz-panel">
      <h3 class="vz-title">The system thinks the shelf is fuller than it is</h3>
      <div class="sa-picker"><div class="series-head" id="st-meta"></div>
        ${st.series_ids.length > 1 ? `<label>Item <select id="st-series">${st.series_ids.map((id) => `<option value="${id}">${esc(label(id))}</option>`).join("")}</select></label>` : ""}</div>
      <div class="plot" id="st-trace" style="margin-top:var(--s-3)"></div>
    </section>
    <div class="bm-more">${more(`<div class="bm-more">${table}</div>${corruption}<p class="muted" style="font-size:var(--fs-xs)">${esc(st.banner.replace(/^SYNTHETIC:\s*/i, ""))} From results/stock_hmm/metrics.json.</p>`, "See every number and how it is simulated")}</div>`;
}

/** Grey = what the system's book stock says, green = the real stock as estimated; the red band is the gap. */
export function stockBizPlot(st: Stock): PlotSpec | null {
  const t = st.trace;
  if (!t || !t.points.length) return null;
  const pts = t.points;
  const xs = pts.map((p) => p.day);
  const layers: Layer[] = [
    { kind: "band", x: xs, lo: pts.map((p) => Math.min(p.book_stock, p.filtered_stock)), hi: pts.map((p) => Math.max(p.book_stock, p.filtered_stock)), color: SA_COLORS.gap, opacity: 0.14 },
    { kind: "line", x: xs, y: pts.map((p) => p.book_stock), color: SA_COLORS.book, width: 2.4 },
    { kind: "line", x: xs, y: pts.map((p) => p.filtered_stock), color: SA_COLORS.real, width: 2.6 },
  ];
  const last = pts[pts.length - 1]!;
  const gap = pts.reduce((b, p) => (p.book_stock - p.filtered_stock > b.book_stock - b.filtered_stock ? p : b), pts[0]!);
  const low = pts[Math.floor(pts.length * 0.72)]!;
  layers.push({ kind: "note", x: last.day, y: last.book_stock, text: "System says", color: "#64748b", dx: -8, dy: -22 });
  layers.push({ kind: "note", x: low.day, y: low.filtered_stock, text: "Real stock (estimate)", color: "#15803d", dx: -10, dy: -34 });
  if (gap.book_stock > gap.filtered_stock) layers.push({ kind: "note", x: gap.day, y: (gap.book_stock + gap.filtered_stock) / 2, text: "The gap: stock that is not there", color: SA_COLORS.gap, dx: -10, dy: 6 });
  return { layers, height: 280, xLabel: "Day", yLabel: "Units on the shelf", aria: "Stock the system believes against the real stock, day by day" };
}
