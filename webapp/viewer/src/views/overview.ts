import "../styles/chat.css"; // .md, for the store brief
import type { AppContext, View } from "../app";
import type { Route } from "../router";
import type { ReadyApi } from "../api";
import { getAudit, getBrief, getOverview, getStores } from "../api";
import { legendHtml, mountPlot } from "../charts";
import type { Layer } from "../charts";
import { esc, fmtCI, fmtInt, fmtNum, fmtPct, fmtSigned, fmtShare, moneyNote, policyColor, q } from "../domain";
import { term } from "../glossary";
import { isBiz } from "../mode";
import { PLAIN_MONEY, POLICY_PLAIN, how, keyTiles, means, profitRange, wasteRange } from "../plain";
import { renderRich } from "../rich";
import { loadStores, mountStoreScene } from "../store-scene";
import { go, hrefFor } from "../router";
import type { Overview, PolicyMetrics, RoiGain, StoreRow } from "../types";
import { errorBox, fixtureNote, segmented, onSegment, skeleton, tilesHtml, withApi } from "../ui";

type RoiKey = keyof Overview["roi"]["per_store_per_year"];
const ROI_LABEL: Record<RoiKey, string> = {
  d_vs_a_matched: "d vs a, matched fill rate",
  d_vs_b_matched: "d vs b, matched fill rate",
  d_vs_a: "d vs a, as run (different fill rate)",
  d_vs_b: "d vs b, as run (different fill rate)",
};
const CURVE_COLOR: Record<string, string> = { b_normal: "#6366f1", c_sorted: "#0d9488", d_conf: "#16a34a" };
const CURVE_PLAIN: Record<string, string> = { b_normal: POLICY_PLAIN.b, c_sorted: POLICY_PLAIN.c, d_conf: POLICY_PLAIN.d };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function policyRow(p: PolicyMetrics, hl = false): string {
  return `<tr class="${hl ? "hl" : ""}"><td class="lab wrap"><span class="dot" style="background:${policyColor(p.policy)}"></span>${esc(p.label)}${p.parameter_meaning ? `<div class="muted" style="font-size:11px">${esc(p.parameter_meaning)} = ${fmtNum(p.parameter, 3)}</div>` : ""}</td><td class="num">${fmtPct(p.fill_rate_pct)}</td><td class="num">${fmtPct(p.waste_pct, 2)}</td><td class="num">${fmtPct(p.gross_margin_pct_of_sales)}</td><td class="num">${fmtInt(p.profit_after_switch_penalty)}</td></tr>`;
}

export async function createOverview(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page ov">${skeleton(2)}</div>`;
  const page = q(el, ".page");
  let started = false;
  let pending: Route | null = null;

  async function render(api: ReadyApi): Promise<void> {
    const [o, stores] = await Promise.all([getOverview(api), getStores(api).catch(() => [] as StoreRow[])]);
    const d = o.headline;
    const [am, bm] = [o.matched.find((m) => m.policy === "a_matched"), o.matched.find((m) => m.policy === "b_matched")];
    const cA = o.comparisons.d_vs_a_matched;
    const cB = o.comparisons.d_vs_b_matched;
    const pv = o.provenance;
    const a = o.assumptions;
    const rel = (x: number, base: number) => (base ? ((x - base) / base) * 100 : 0);

    const biz = isBiz();
    const au = biz ? await getAudit(api).catch(() => null) : null;
    const hidden = au ? num(au.metrics.stockout["series_days_with_any_oos_hour_share"]) : null;
    const ratio = au ? num(au.metrics.censoring.mean_sale_oos_days_vs_clean_days) : null;
    const kr = { d, a: am, b: bm, cA, cB };
    const cut = wasteRange(kr).replaceAll("−", "").replaceAll("+", "");
    const frontierPanel = `<div class="panel">
          <h3>${biz ? "Shelves served against food thrown away" : "Frontier: fill rate against waste"}</h3>
          <p class="panel-sub">${biz ? "Each curve is one ordering rule run from cautious to generous. Up and to the left is better: the same shelf availability for less food thrown away." : "Each curve sweeps its service level from 0.3 to 0.98. Up and to the left is better: the same fill rate for less waste."}</p>
          <div class="plot" id="ov-frontier"></div>
          <div id="ov-frontier-legend"></div>
        </div>`;
    const matchedPanel = `<div class="panel flush">
          <div style="padding: var(--s-4) var(--s-5) var(--s-2)"><h3>${biz ? "At the same shelf availability" : "At equal availability"}</h3><p class="panel-sub" style="margin:4px 0 0">${biz ? `The two common rules, adjusted to serve the same share of demand as the new rule. Profit after the cost of lost shoppers, ${PLAIN_MONEY}.` : "Baselines tuned to d's fill rate. Profit after the switch penalty, formula units."}</p></div>
          <div class="table-wrap dt" style="box-shadow:none;border-radius:0"><table><thead><tr><th>Policy</th><th class="num">Fill</th><th class="num">Waste</th><th class="num">GM %</th><th class="num">Profit</th></tr></thead><tbody>
            ${o.matched.map((m) => policyRow(m)).join("")}${policyRow(d, true)}
          </tbody></table></div>
          <p class="note" style="padding: 0 var(--s-5) var(--s-4)"><a href="${hrefFor("replay")}">${biz ? "All the rules compared" : "All 8 policies in the replay"} →</a></p>
        </div>`;

    const bizPage = `
      <div class="page-head"><span class="eyebrow">Summary · 4 fresh stores</span>
        <h1>A smarter order rule throws away ${esc(cut)} less food and keeps shelves just as full</h1>
        <p>Fresh food is ordered from what sold, but an empty shelf cannot sell. Ordering from what customers wanted, not what sold, is what makes the difference.</p>
        <div class="prov"><span class="pill public">Public data, presented as the client's extract</span><span class="pill num">${fmtInt(pv.store_ids.length)} stores · ${fmtInt(pv.n_series)} items · ${pv.n_days} days</span></div>
      </div>
      ${fixtureNote(o)}
      <div id="ov-scene"></div>
      <ol class="story">
        <li><h3>The problem</h3><p>Stores order from what sold. But an item that sold out cannot sell more, so past sales understate what customers wanted. Ordering from them under-orders, and the shelf runs empty again.</p></li>
        <li><h3>What we found</h3><p>Sales hide demand: <b>${hidden === null ? "many" : fmtShare(hidden)}</b> of item-days had at least one hour with an empty shelf${ratio === null ? "" : `, and on those days items sold <b>${fmtNum(ratio, 2)}×</b> as much as on other days, because the busy days are the ones that run out`}. <a href="${hrefFor("audit")}">See the hidden lost sales →</a></p></li>
        <li><h3>What we changed</h3><p>A smarter order rule. For each item it forecasts a likely range of demand, not one number, then orders the amount where one more unit should earn more than it risks being thrown away, in whole packs (${term("case pack")}) and within ${term("shelf life")} and shelf space.</p></li>
      </ol>
      <section class="result-sec"><h2>The result</h2>
        ${tilesHtml(keyTiles(kr), "biz-tiles")}
        <p class="note">Replayed day by day over ${a.counted_days} days of the stores' history, against two common ordering rules (a 7-day average and a ${term("safety stock")} rule) adjusted to serve the same share of demand. The first number in each range is against the 7-day average, the second against the safety-stock rule. This is a replay on past data, not a live test.</p>
      </section>
      ${means(`<ul><li><b>Store manager:</b> less to throw away, and shelves are no emptier than today.</li><li><b>Operations director:</b> one rule for every item, with a plain reason next to every order.</li><li><b>CFO:</b> a profit gain of ${esc(profitRange(kr))}, which comes from throwing away less, not from selling more.</li></ul>`)}
      <section class="sec pilot-sec"><h2>How a store pilot would confirm it</h2>
        <ol><li><b>Shadow mode first:</b> the console computes orders but stores keep ordering as they do today.</li><li><b>Then a split:</b> some stores use the new rule while ${term("control stores")} keep the old one, for at least 6 to 8 weeks.</li><li><b>Compare the change:</b> how waste, availability and profit moved in each group over the same weeks.</li></ol>
        <a href="${hrefFor("replay", { view: "pilot" })}">See how the pilot readout would look →</a>
      </section>
      <div class="cta-row"><a class="btn primary" href="${hrefFor("orders")}">See tomorrow's order</a><button type="button" class="btn" id="ov-ask">Ask the assistant</button></div>

      <section class="sec panel" id="ov-calc"></section>

      <section class="sec panel"><h3>Store by store</h3><p class="panel-sub">The new rule's replay results for each store.</p><div id="ov-stores"></div></section>
      ${how(`<section class="sec grid-main">${frontierPanel}${matchedPanel}</section><section class="sec"><div class="panel"><div class="sec-head" style="margin-bottom:var(--s-2)"><div><h3>Store brief for today</h3><p class="panel-sub" style="margin:2px 0 0">Written from the order and replay tables by a fixed template.</p></div><select id="ov-brief-store" aria-label="Store for the brief"><option value="">All stores</option>${pv.store_ids.map((s) => `<option value="${s}">S${s}</option>`).join("")}</select></div><div id="ov-brief" class="brief md"><span class="spinner"></span></div></div></section><p class="note">Intervals are 95% paired bootstraps over series. Profit is in formula units (price 1.0, cost 0.70 per unit). Demand is recovered demand, a model, not observed demand.</p>`)}`;

    const analystPage = `
      <div class="page-head"><span class="eyebrow">ROI readout · today is day ${o.today.day} (${esc(o.today.dt)})</span>
        <h1>Same shelf availability, less waste</h1>
        <p>Policy d (a ${term("shelf life", "shelf-life")}-aware newsvendor on conformal quantiles) against the store's current rules, replayed day by day over ${a.counted_days} days for ${fmtInt(pv.n_series)} series in ${pv.store_ids.length} stores. The fair comparison tunes each baseline to d's ${term("fill rate")} first.</p>
        <div class="prov"><span class="pill public">Public data: ${esc(pv.dataset)} · ${esc(pv.license.toUpperCase())}</span><span class="pill">Presented as the client's extract</span><span class="pill num">city ${pv.city_id} · stores ${pv.store_ids.join(" · ")}</span><span class="pill num">${fmtInt(pv.n_series_days)} series-days · ${pv.first_date} → ${pv.last_date}</span></div>
      </div>
      ${fixtureNote(o)}
      <section class="sec">
        ${tilesHtml([
          { label: "Fill rate, policy d", value: fmtPct(d.fill_rate_pct), sub: "share of recovered demand served", tone: "accent" },
          { label: "Waste, policy d", value: fmtPct(d.waste_pct, 2), sub: am && bm ? `matched a ${fmtPct(am.waste_pct, 2)} · matched b ${fmtPct(bm.waste_pct, 2)}` : "of units sold or written off" },
          { label: "Profit vs a, same fill rate", value: fmtCI(cA.profit_after_penalty_pct), sub: "after the stockout switch penalty", tone: "good" },
          { label: "Profit vs b, same fill rate", value: fmtCI(cB.profit_after_penalty_pct), sub: "after the stockout switch penalty", tone: "good" },
          { label: "Waste vs a, same fill rate", value: am ? fmtSigned(rel(d.waste_pct, am.waste_pct), 0, "%") : "–", sub: `${fmtCI(cA.waste_pp, 2, " pp")}`, tone: "good" },
          { label: "Waste vs b, same fill rate", value: bm ? fmtSigned(rel(d.waste_pct, bm.waste_pct), 0, "%") : "–", sub: `${fmtCI(cB.waste_pp, 2, " pp")}`, tone: "good" },
        ])}
        <p class="note">Intervals are 95% paired bootstraps over series. Profit is in formula units (price 1.0, cost 0.70 per unit); it becomes currency only under the assumptions in the calculator below. Demand is recovered demand, a model, not observed demand.</p>
      </section>

      <section class="sec grid-main">
        ${frontierPanel}
        ${matchedPanel}
      </section>

      <section class="sec panel" id="ov-calc"></section>

      <section class="sec grid-2">
        <div class="panel"><h3>Stores</h3><p class="panel-sub">Policy d's replay KPIs per store.</p><div id="ov-stores"></div></div>
        <div class="panel"><div class="sec-head" style="margin-bottom:var(--s-2)"><div><h3>Store brief for today</h3><p class="panel-sub" style="margin:2px 0 0">Built from a template on the order and replay tables; no language model.</p></div><select id="ov-brief-store" aria-label="Store for the brief"><option value="">All stores</option>${pv.store_ids.map((s) => `<option value="${s}">S${s}</option>`).join("")}</select></div><div id="ov-brief" class="brief md"><span class="spinner"></span></div></div>
      </section>`;
    page.innerHTML = biz ? bizPage : analystPage;

    // Frontier
    const curveLayers = (): Layer[] => {
      const layers: Layer[] = [];
      for (const c of o.frontier) {
        const xs = c.points.map((p) => p.waste_pct);
        const ys = c.points.map((p) => p.fill_rate_pct);
        const color = CURVE_COLOR[c.curve] ?? "#64748b";
        layers.push({ kind: "line", x: xs, y: ys, color, width: 2 });
        layers.push({ kind: "points", x: xs, y: ys, color, r: 3, titles: c.points.map((p) => `${c.label}\nlevel ${p.level}: fill ${fmtPct(p.fill_rate_pct)}, waste ${fmtPct(p.waste_pct, 2)}, profit ${fmtInt(p.profit_after_penalty)}`) });
      }
      const marks = [...o.matched, d];
      layers.push({ kind: "hline", y: d.fill_rate_pct, color: "#94a3b8", dash: "3 3", label: biz ? `same shelf availability: ${fmtPct(d.fill_rate_pct)}` : `d's fill rate ${fmtPct(d.fill_rate_pct)}` });
      const short: Record<string, string> = { d: "New rule", a_matched: "7-day average", b_matched: "Safety stock" };
      for (const m of marks) layers.push({ kind: "points", x: [m.waste_pct], y: [m.fill_rate_pct], color: policyColor(m.policy), r: 6, labels: [biz ? (short[m.policy] ?? m.policy) : m.policy === "d" ? "d" : m.policy.replace("_matched", "")], titles: [`${biz ? (POLICY_PLAIN[m.policy] ?? m.label) : m.label}: fill ${fmtPct(m.fill_rate_pct)}, waste ${fmtPct(m.waste_pct, 2)}`] });
      return layers;
    };
    mountPlot(q(page, "#ov-frontier"), () => ({ layers: curveLayers(), height: 300, xLabel: biz ? "Food thrown away, % of units sold or thrown away" : "Waste, % of units sold or written off", yLabel: biz ? "Shelves served, % of demand" : "Fill rate, %", yZero: false, xFmt: (v) => `${fmtNum(v, 1)}%`, yFmt: (v) => `${fmtNum(v, 0)}`, aria: "Fill rate against waste for three policies as their service level is swept" }));
    q(page, "#ov-frontier-legend").innerHTML = legendHtml([...o.frontier.map((c) => ({ name: biz ? (CURVE_PLAIN[c.curve] ?? c.label) : c.label.replace(/\s+/g, " "), color: CURVE_COLOR[c.curve] ?? "#64748b" })), { name: biz ? "the three rules as replayed, at the same shelf availability" : "a, b (matched to d's fill rate) and d at the replay settings", color: "#0f1f17", kind: "dot" }]);

    // Calculator
    renderCalc(q(page, "#ov-calc"), o, biz);
    if (biz) q(page, "#ov-ask").addEventListener("click", () => go("overview", { agent: "1" }));

    // Store view (Business mode): a failure here must not take the summary down with it.
    if (biz) {
      const sceneHost = q(page, "#ov-scene");
      const initial = Number(pending?.params.get("store"));
      loadStores(api).then(
        (data) => mountStoreScene(sceneHost, data, { store: Number.isFinite(initial) && pending?.params.get("store") ? initial : null, inside: pending?.params.get("view") === "inside" }),
        (err: unknown) => {
          console.error(err);
          sceneHost.remove();
        },
      );
    }

    // Stores
    q(page, "#ov-stores").innerHTML = stores.length && biz
      ? `<div class="table-wrap dt"><table><thead><tr><th>Store</th><th class="num">Items</th><th class="num">Shelves served</th><th class="num">Food thrown away</th><th></th></tr></thead><tbody>${stores
          .map(
            (s) =>
              `<tr><td class="lab">${esc(s.label)}</td><td class="num">${fmtInt(s.n_series)}</td>${s.kpis ? `<td class="num">${fmtPct(s.kpis.fill_rate_pct)}</td><td class="num">${fmtPct(s.kpis.waste_pct, 2)}</td>` : `<td class="muted" colspan="2">not loaded yet</td>`}<td><a href="${hrefFor("orders", { store: String(s.store_id) })}">Order →</a></td></tr>`,
          )
          .join("")}</tbody></table></div><p class="note">Shelves served: share of customer demand served. Food thrown away: share of units sold or thrown away.</p>`
      : stores.length
      ? `<div class="table-wrap dt"><table><thead><tr><th>Store</th><th class="num">Series</th><th class="num">Fill (d)</th><th class="num">Waste (d)</th><th class="num">Profit (d)</th><th></th></tr></thead><tbody>${stores
          .map(
            (s) =>
              `<tr><td class="lab">${esc(s.label)}</td><td class="num">${fmtInt(s.n_series)}</td>${s.kpis ? `<td class="num">${fmtPct(s.kpis.fill_rate_pct)}</td><td class="num">${fmtPct(s.kpis.waste_pct, 2)}</td><td class="num">${fmtInt(s.kpis.profit_after_switch_penalty)}</td>` : `<td class="muted" colspan="3">not loaded yet</td>`}<td><a href="${hrefFor("orders", { store: String(s.store_id) })}">Orders →</a></td></tr>`,
          )
          .join("")}</tbody></table></div>${stores.some((s) => !s.kpis) ? `<p class="note">Per-store KPIs come from the replay ledger (<code>replay_summary</code>); they appear once the loader has run.</p>` : ""}`
      : `<p class="muted">No store list.</p>`;

    // Brief
    const briefHost = q(page, "#ov-brief");
    const loadBrief = async (store: string) => {
      briefHost.innerHTML = `<span class="spinner"></span>`;
      try {
        const b = await getBrief(api, store ? Number(store) : undefined);
        const doc = await renderRich(b.markdown);
        doc.className = "brief md";
        briefHost.replaceChildren(doc);
      } catch (err) {
        briefHost.innerHTML = errorBox("Could not load the brief", err);
      }
    };
    const sel = q<HTMLSelectElement>(page, "#ov-brief-store");
    sel.value = String(pv.store_ids[0] ?? "");
    sel.addEventListener("change", () => void loadBrief(sel.value));
    void loadBrief(sel.value);
  }

  return {
    el,
    show(route) {
      if (started) return;
      started = true;
      pending = route;
      void withApi(ctx, page, "overview", render);
    },
  };
}

/** The annualising calculator: scales `roi.per_store_per_year` linearly and says so. */
function renderCalc(host: HTMLElement, o: Overview, biz = false): void {
  if (biz) return renderCalcBiz(host, o);
  const a = o.assumptions;
  const DAYS_PER_YEAR = 365;
  const state = { key: "d_vs_b_matched" as RoiKey, price: a.price_per_unit_currency, skus: a.skus_per_store, stores: a.stores, days: DAYS_PER_YEAR };
  host.innerHTML = `
    <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">Annualising calculator</h3><p>Scales the replay's per-store yearly gain to your price, range and store count. Everything here is linear scaling of one measured number; nothing is re-simulated.</p></div>
    ${segmented("roi", (Object.keys(ROI_LABEL) as RoiKey[]).filter((k) => k in o.roi.per_store_per_year).map((k) => ({ value: k, label: k.replace("d_vs_", "vs ").replace("_matched", " matched") })), state.key, "Comparison")}</div>
    <div class="calc">
      <div>
        <div class="calc-inputs">
          <label>Price per unit (currency)<input class="input" type="number" min="0" step="0.1" data-k="price" value="${state.price}"></label>
          <label>SKUs per store<input class="input" type="number" min="1" step="1" data-k="skus" value="${state.skus}"></label>
          <label>Stores<input class="input" type="number" min="1" step="1" data-k="stores" value="${state.stores}"></label>
          <label>Days<input class="input" type="number" min="1" step="1" data-k="days" value="${state.days}"></label>
        </div>
        <p class="note"><b>Assumptions.</b></p>
        <ul class="assume">
          <li>The measured gain is per store per year at price ${fmtNum(a.price_per_unit_currency, 2)}, cost ${fmtInt(a.unit_cost_share_of_price * 100)}% of price, ${fmtInt(a.skus_per_store)} SKUs per store (from ${a.counted_days} replay days in ${a.stores} stores).</li>
          <li>Money scales linearly with price, SKUs, stores and days; waste units scale with SKUs, stores and days only.</li>
          <li>${esc(a.note)}.</li>
          <li>Quote matched comparisons: the "as run" rows compare policies at different fill rates.</li>
        </ul>
      </div>
      <div class="calc-out" id="calc-out"></div>
    </div>`;
  const out = q(host, "#calc-out");
  const draw = () => {
    const g: RoiGain = o.roi.per_store_per_year[state.key];
    const priceF = state.price / a.price_per_unit_currency;
    const scale = state.stores * (state.skus / a.skus_per_store) * (state.days / DAYS_PER_YEAR);
    const money = (v: number) => fmtInt(v * priceF * scale);
    out.innerHTML = `<div class="big">
        <div><b>${money(g.gross_margin_gain)}</b><span>gross margin gain (currency)</span></div>
        <div><b>${money(g.profit_after_penalty_gain)}</b><span>profit gain after switch penalty (currency)</span></div>
        <div><b>${fmtInt(g.waste_units_avoided * scale)}</b><span>waste units avoided</span></div>
      </div>
      <div class="formula">gain = per_store_per_year × stores × (SKUs / ${fmtInt(a.skus_per_store)}) × (days / ${DAYS_PER_YEAR}) × (price / ${fmtNum(a.price_per_unit_currency, 2)})<br>
      ${esc(ROI_LABEL[state.key])}: per store per year = ${fmtInt(g.gross_margin_gain)} margin, ${fmtInt(g.profit_after_penalty_gain)} profit, ${fmtInt(g.waste_units_avoided)} waste units<br>
      = ${fmtInt(g.gross_margin_gain)} × ${state.stores} × (${state.skus} / ${fmtInt(a.skus_per_store)}) × (${state.days} / ${DAYS_PER_YEAR}) × (${fmtNum(state.price, 2)} / ${fmtNum(a.price_per_unit_currency, 2)}) = ${money(g.gross_margin_gain)}</div>
      <p class="note">${esc(moneyNote(a))}. ${state.key.endsWith("matched") ? "Matched comparison: both policies at d's fill rate." : "<b>Not matched:</b> d also changes availability here, so part of the gain is from serving more demand."}</p>`;
  };
  host.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset["k"] as "price" | "skus" | "stores" | "days" | undefined;
    if (!k) return;
    const v = Number(t.value);
    if (Number.isFinite(v) && v >= 0) state[k] = v;
    draw();
  });
  onSegment(host, "roi", (v) => {
    state.key = v as RoiKey;
    draw();
  });
  draw();
}

/** The same linear scaling in plain words: matched comparisons only, plain inputs, the assumption in one sentence. */
function renderCalcBiz(host: HTMLElement, o: Overview): void {
  const a = o.assumptions;
  const DAYS_PER_YEAR = 365;
  const PLAIN: [RoiKey, string][] = [["d_vs_b_matched", "a safety-stock rule"], ["d_vs_a_matched", "a 7-day average rule"]];
  const state = { key: "d_vs_b_matched" as RoiKey, price: a.price_per_unit_currency, skus: a.skus_per_store, stores: a.stores, days: DAYS_PER_YEAR };
  host.innerHTML = `
    <div class="sec-head"><div><h3 style="font-size:var(--fs-md)">What could it be worth?</h3><p>Enter your own numbers. The result scales what the replay measured per store in a straight line; nothing is re-simulated.</p></div>
    <div class="toolbar" style="margin:0"><span class="muted" style="font-size:var(--fs-xs);font-weight:600">Compared with</span>${segmented("roi", PLAIN.filter(([k]) => k in o.roi.per_store_per_year).map(([value, label]) => ({ value, label })), state.key, "Comparison")}</div></div>
    <div class="calc">
      <div>
        <div class="calc-inputs">
          <label>How many stores?<input class="input" type="number" min="1" step="1" data-k="stores" value="${state.stores}"></label>
          <label>Average price of an item<input class="input" type="number" min="0" step="0.1" data-k="price" value="${state.price}"></label>
          <label>Different items per store<input class="input" type="number" min="1" step="1" data-k="skus" value="${state.skus}"></label>
          <label>Days per year<input class="input" type="number" min="1" step="1" data-k="days" value="${state.days}"></label>
        </div>
        <p class="note"><b>Assumption:</b> each item sells for the price you enter and costs ${fmtInt(a.unit_cost_share_of_price * 100)}% of that price. The starting numbers are the replay's: ${fmtNum(a.price_per_unit_currency, 2)} per item, ${fmtInt(a.skus_per_store)} items per store, ${a.stores} stores, measured over ${a.counted_days} days. The comparison is made at the same shelf availability.</p>
      </div>
      <div class="calc-out" id="calc-out"></div>
    </div>`;
  const out = q(host, "#calc-out");
  const draw = () => {
    const g: RoiGain = o.roi.per_store_per_year[state.key];
    const priceF = state.price / a.price_per_unit_currency;
    const scale = state.stores * (state.skus / a.skus_per_store) * (state.days / DAYS_PER_YEAR);
    out.innerHTML = `<div class="big">
        <div><b>${fmtInt(g.profit_after_penalty_gain * priceF * scale)}</b><span>extra profit per year (in your currency)</span></div>
        <div><b>${fmtInt(g.waste_units_avoided * scale)}</b><span>fewer units of product thrown away per year</span></div>
      </div>
      ${how(`<div class="formula">gain = per_store_per_year × stores × (items / ${fmtInt(a.skus_per_store)}) × (days / ${DAYS_PER_YEAR}) × (price / ${fmtNum(a.price_per_unit_currency, 2)})<br>${esc(ROI_LABEL[state.key])}: per store per year = ${fmtInt(g.profit_after_penalty_gain)} profit, ${fmtInt(g.waste_units_avoided)} waste units<br>${esc(moneyNote(a))}. ${esc(a.note)}.</div>`)}`;
  };
  host.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset["k"] as "price" | "skus" | "stores" | "days" | undefined;
    if (!k) return;
    const v = Number(t.value);
    if (Number.isFinite(v) && v >= 0) state[k] = v;
    draw();
  });
  onSegment(host, "roi", (v) => {
    state.key = v as RoiKey;
    draw();
  });
  draw();
}
