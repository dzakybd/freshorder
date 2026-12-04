/**
 * Business-mode pieces of "What-if results": picture-first replacements for the tables and heatmaps.
 * Every figure is read from the API payloads; helpers only round for reading (aboutPct, whole).
 */
import "../styles/biz-replay.css";
import { esc, fmtNum } from "../domain";
import { icon } from "../icons";
import { POLICY_PLAIN, wasteChange, wasteRange } from "../plain";
import type { PolicyId, PolicyMetrics, Pilot, ReplayDay, ReplaySeries, ReplaySummary, Sensitivity, SensitivityRow } from "../types";
import { aboutPct, bars, crateRow, groupTag, info, more, pageHead, shelfGauge, statusChip, steps, whole } from "../viz";

const OLD_NAME: Partial<Record<PolicyId, string>> = { a_matched: "7-day average rule", b_matched: "Safety-stock rule" };
const oldName = (id: PolicyId): string => OLD_NAME[id] ?? POLICY_PLAIN[id];

/** Draw `build(width)` into `host` now and whenever the host width changes. */
function mountSized(host: HTMLElement, build: (w: number) => string): void {
  let last = 0;
  const draw = () => {
    const w = Math.max(280, Math.floor(host.clientWidth || 640));
    if (w === last) return;
    last = w;
    host.innerHTML = build(w);
  };
  new ResizeObserver(draw).observe(host);
  draw();
}

/* Page head */

export function replayHead(r: ReplaySummary): string {
  const by = (id: string) => r.policies.find((p) => p.policy === id);
  const d = by("d");
  const ch = [wasteChange(d as PolicyMetrics, by("a_matched")), wasteChange(d as PolicyMetrics, by("b_matched"))].filter((v): v is number => v !== null);
  const range = d ? wasteRange({ d, ...(by("a_matched") ? { a: by("a_matched") as PolicyMetrics } : {}), ...(by("b_matched") ? { b: by("b_matched") as PolicyMetrics } : {}) }) : "";
  const title = ch.length ? `Same full shelves, about ${aboutPct(...ch)}% less waste` : "Same full shelves, less waste";
  return pageHead(title, `Replay of ${r.counted_days} past days: new rule against two common rules.`, range ? `Food thrown away, new rule against the 7-day average rule and the safety-stock rule at the same shelf fullness: ${range.replaceAll("−", "-")}.` : "");
}

/* Compare rules */

const crates = (newW: number, oldW: number): number => {
  const n = Math.round((newW / oldW) * 10);
  return newW < oldW ? Math.min(9, Math.max(0, n)) : Math.min(10, n);
};

export function compareBiz(r: ReplaySummary, detail: string): string {
  const by = (id: string) => r.policies.find((p) => p.policy === id);
  const d = by("d");
  if (!d) return `<p class="muted">No results for this scope.</p>`;
  const blocks = (["a_matched", "b_matched"] as PolicyId[])
    .map((id) => by(id))
    .filter((p): p is PolicyMetrics => !!p && p.waste_pct > 0)
    .map((p) => {
      const ch = wasteChange(d, p) ?? 0;
      const less = ch < 0 ? `About ${aboutPct(ch)}% less waste` : "No less waste";
      return `<div class="rp-pair"><h3 class="rp-pair-h"><span>Old rule: ${esc(oldName(p.policy))}</span><span class="rp-cut ${ch < 0 ? "good" : ""}">${esc(less)}${info(`Waste: ${fmtNum(p.waste_pct, 2)}% with the old rule, ${fmtNum(d.waste_pct, 2)}% with the new rule (${fmtNum(ch, 1)}%).`, "Exact figures")}</span></h3>
        <div class="crate-rows"><div class="crate-line"><span>Old rule</span>${crateRow(10, 10)}</div><div class="crate-line new"><span>New rule</span>${crateRow(10, crates(d.waste_pct, p.waste_pct))}</div></div></div>`;
    })
    .join("");
  return `<section class="vz-panel rp-panel"><h2 class="vz-title">Waste at the same shelf fullness: old rule vs new rule ${info("Each row is 10 crates: the food the old rule throws away. Crossed grey crates are still thrown away with the new rule; dashed green ones are saved.", "How to read this")}</h2>
      <div class="rp-shelf"><div class="rp-shelf-g">${shelfGauge(d.fill_rate_pct, `${whole(d.fill_rate_pct)} of every 100 wanted units served, same for both rules`)}</div><div class="rp-shelf-t"><b>${whole(d.fill_rate_pct)}%</b><span>of demand served</span>${statusChip("good", "check", "Same for both rules")}</div></div>
      <div class="rp-pairs">${blocks}</div>
    </section>
    ${more(detail, "See all numbers")}`;
}

/* One item, day by day */

const shortDate = (dt: string): string => {
  const t = new Date(`${dt}T00:00:00`);
  return Number.isNaN(t.getTime()) ? dt : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

export const itemHead = (s: ReplaySeries["series"]): string => `<div class="rp-item">${groupTag(s.cat1)}<h3>Store S${s.store_id} · Item ${s.product_id}</h3></div>`;

const BIN = "#dc2626";
const OUT = "#f59e0b";

function ledgerSvg(oldD: ReplayDay[], newD: ReplayDay[], oldLabel: string, w: number): string {
  const small = w < 520;
  const padL = small ? 76 : 80;
  const padR = 6;
  const titleH = 22;
  const barH = small ? 56 : 78;
  const stripH = 36;
  const gap = 14;
  const axisH = 20;
  const laneH = titleH + barH + stripH;
  const H = 2 * laneH + gap + axisH;
  const n = Math.max(1, oldD.length);
  const colW = (w - padL - padR) / n;
  const barW = Math.max(2, colW * 0.72);
  const maxSold = Math.max(1e-9, ...oldD.map((x) => x.sold), ...newD.map((x) => x.sold));
  const maxWaste = Math.max(1e-9, ...oldD.map((x) => x.wasted), ...newD.map((x) => x.wasted));
  const cx = (i: number) => padL + (i + 0.5) * colW;
  const lane = (days: ReplayDay[], k: number, title: string, color: string): string => {
    const top = k * (laneH + gap);
    const base = top + titleH + barH;
    const parts = [`<text x="${padL}" y="${top + 14}" font-size="12.5" font-weight="750" fill="${color}">${esc(title)}</text>`, `<path d="M${padL} ${base + 0.5}H${w - padR}" stroke="#cbd5d0" stroke-width="1"/>`];
    days.forEach((x, i) => {
      const h = (x.sold / maxSold) * barH;
      const tip = `${shortDate(x.dt)}: sold ${fmtNum(x.sold, 1)}${x.wasted > 0.05 ? `, thrown away ${fmtNum(x.wasted, 1)}` : ""}${x.lost > 0.05 ? `, ran out (missed ${fmtNum(x.lost, 1)})` : ""}`;
      parts.push(`<rect x="${(cx(i) - barW / 2).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="#cfd8d3"><title>${esc(tip)}</title></rect>`);
      if (x.wasted > 0.05) {
        const r = 3 + 4 * Math.sqrt(x.wasted / maxWaste);
        parts.push(`<circle cx="${cx(i).toFixed(1)}" cy="${base + 12}" r="${r.toFixed(1)}" fill="${BIN}"><title>${esc(tip)}</title></circle>`);
      }
      if (x.lost > 0.05) {
        const px = cx(i);
        const py = base + 28;
        parts.push(`<path d="M${px.toFixed(1)} ${py - 5}L${(px + 5).toFixed(1)} ${py + 4}H${(px - 5).toFixed(1)}z" fill="${OUT}"><title>${esc(tip)}</title></path>`);
      }
    });
    parts.push(`<text x="${padL - 8}" y="${base + 16}" font-size="${small ? 10 : 10.5}" font-weight="700" text-anchor="end" fill="#b91c1c">thrown away</text>`, `<text x="${padL - 8}" y="${base + 31}" font-size="${small ? 10 : 10.5}" font-weight="700" text-anchor="end" fill="#b45309">ran out</text>`);
    return parts.join("");
  };
  const axisY = H - 5;
  const first = oldD[0];
  const last = oldD[oldD.length - 1];
  const mid = oldD[Math.floor(oldD.length / 2)];
  const axis = first && last && mid ? `<text x="${padL}" y="${axisY}" font-size="10.5" fill="#5a6b61">${esc(shortDate(first.dt))}</text><text x="${(padL + (w - padR)) / 2}" y="${axisY}" font-size="10.5" text-anchor="middle" fill="#5a6b61">${esc(shortDate(mid.dt))}</text><text x="${w - padR}" y="${axisY}" font-size="10.5" text-anchor="end" fill="#5a6b61">${esc(shortDate(last.dt))}</text>` : "";
  return `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="Units sold each day under the old rule and the new rule, with days of thrown-away food and days the shelf ran out marked">${lane(oldD, 0, `Old rule: ${oldLabel}`, "#475569")}${lane(newD, 1, "New rule", "#15803d")}${axis}</svg>`;
}

export function seriesChartBiz(host: HTMLElement, data: ReplaySeries, oldId: PolicyId): void {
  const o = data.policies.find((p) => p.policy === oldId);
  const nw = data.policies.find((p) => p.policy === "d");
  if (!o || !nw) {
    host.innerHTML = `<p class="muted empty">No data for this item.</p>`;
    return;
  }
  const ow = o.totals.wasted;
  const nwW = nw.totals.wasted;
  const title = ow < 0.05 && nwW < 0.05 ? "Neither rule throws food away on this item" : nwW < ow * 0.95 ? "The new rule bins less on the same days" : nwW > ow * 1.05 ? "The new rule bins more on this item" : "Both rules bin about the same on this item";
  const big = Math.max(ow, nwW);
  const crateOld = big > 0 ? Math.round((ow / big) * 10) : 0;
  const crateNew = big > 0 ? Math.round((nwW / big) * 10) : 0;
  const outDays = (days: ReplayDay[]) => days.filter((x) => x.lost > 0.05).length;
  const dOld = outDays(o.days);
  const dNew = outDays(nw.days);
  const cut = ow > 0 && nwW < ow ? `About ${aboutPct((1 - nwW / ow) * 100)}% less thrown away` : "";
  const day = (v: number) => `${v} day${v === 1 ? "" : "s"}`;
  host.innerHTML = `<section class="vz-panel rp-panel"><h2 class="vz-title">${esc(title)} ${info("Grey bars are units sold each day. Red dots mark days food was thrown away, amber triangles mark days the shelf ran out. Hover a day for the units.", "How to read this")}</h2>
      <div class="rp-chart" id="rp-svg"></div></section>
    <div class="rp-sum">
      <section class="vz-panel rp-panel"><h3 class="vz-title">Food thrown away ${info(`Old rule: ${fmtNum(ow, 1)} units, new rule: ${fmtNum(nwW, 1)} units over the replayed days. The worse rule is drawn as 10 crates.`, "Exact figures")}</h3>
        ${big > 0 ? `<div class="crate-rows"><div class="crate-line"><span>Old rule</span>${crateRow(10, crateOld, "kept")}</div><div class="crate-line new"><span>New rule</span>${crateRow(10, crateNew, "kept")}</div></div>${cut ? `<p class="rp-cut good">${statusChip("good", "check", cut)}</p>` : ""}` : `<p>${statusChip("good", "check", "Nothing thrown away")}</p>`}</section>
      <section class="vz-panel rp-panel"><h3 class="vz-title">Days the shelf ran out</h3>
        ${dOld + dNew > 0 ? bars([{ label: "Old rule", value: dOld, text: day(dOld), muted: true }, { label: "New rule", value: dNew, text: day(dNew), color: OUT }], { max: Math.max(1, dOld, dNew), aria: `Days the shelf ran out: old rule ${day(dOld)}, new rule ${day(dNew)}` }) : `<p>${statusChip("good", "check", "Never ran out")}</p>`}</section>
    </div>`;
  mountSized(host.querySelector<HTMLElement>("#rp-svg") ?? host, (w) => ledgerSvg(o.days, nw.days, oldName(oldId).replace(" rule", ""), w));
}

/* If assumptions change */

type Gap = (d: SensitivityRow | undefined, base: SensitivityRow | undefined) => number | null;

interface Scenario {
  ico: string;
  name: string;
  pct: number;
}

export function scenariosBiz(s: Sensitivity, gap: Gap, detail: string): string {
  const grid = s.rows.filter((r) => r.kind === "grid" && r.margin === s.base.margin);
  const one = s.rows.filter((r) => r.kind === "one_factor");
  const pair = (rows: SensitivityRow[]) => gap(rows.find((r) => r.policy === "d"), rows.find((r) => r.policy === "b"));
  const base = pair(grid.filter((r) => r.shelf_life === s.base.shelf_life));
  const out: Scenario[] = [];
  const lives = [...new Set(grid.map((r) => r.shelf_life).filter((v): v is number => v !== null && v < s.base.shelf_life))].sort((a, b) => b - a);
  for (const l of lives) {
    const pct = pair(grid.filter((r) => r.shelf_life === l));
    if (pct !== null) {
      out.push({ ico: "clock", name: `Short shelf life (${l} days)`, pct });
      break;
    }
  }
  const lead = one.filter((r) => r.case.startsWith("lead time"));
  const leadDays = /(\d+) day/.exec(lead[0]?.case ?? "")?.[1];
  const leadPct = lead.length ? pair(lead) : null;
  if (leadPct !== null) out.push({ ico: "truck", name: `Slow delivery${leadDays ? ` (${leadDays} days)` : ""}`, pct: leadPct });
  const rev = one.filter((r) => r.case.startsWith("review every"));
  const revDays = /(\d+) day/.exec(rev[0]?.case ?? "")?.[1];
  const revPct = rev.length ? pair(rev) : null;
  if (revPct !== null) out.push({ ico: "calendar", name: revDays ? `Ordering every ${revDays} days` : "Ordering less often", pct: revPct });
  const max = Math.max(1, base ?? 0, ...out.map((o) => o.pct));
  const cards = out
    .map((o) => {
      const chip = base !== null && o.pct >= base * 1.5 ? statusChip("good", "up", "Helps more than usual") : statusChip("neutral", "check", "About as usual");
      return `<article class="rp-card"><div class="rp-card-top"><span class="stat-ico">${icon(o.ico, 20)}</span><h3>${esc(o.name)}</h3></div>
        <div class="rp-big">+${whole(o.pct)}%<small> profit</small></div>
        ${bars([{ label: "This case", value: o.pct, text: `+${whole(o.pct)}%`, color: "#16a34a" }, ...(base !== null ? [{ label: "Usual case", value: base, text: `+${whole(base)}%`, muted: true }] : [])], { max, aria: `Profit gain ${whole(o.pct)}%${base !== null ? `, usual case ${whole(base)}%` : ""}` })}
        <div>${chip}</div></article>`;
    })
    .join("");
  if (!cards) return more(detail, "See the full grid");
  return `<section class="vz-panel rp-panel"><h2 class="vz-title">Where the new rule helps most ${info(`Extra profit of the new rule over the safety-stock rule when one assumption changes. Each case is a full replay. The usual case is ${base !== null ? `+${fmtNum(base, 1)}%` : "the base case"}.`, "How to read this")}</h2>
      <p class="rp-sub">Extra profit compared with the safety-stock rule</p><div class="rp-cards">${cards}</div></section>
    ${more(detail, "See the full grid")}`;
}

/* How we'd prove it in stores */

function pilotSvg(m: Pilot["rows"][number], pre: number, post: number, w: number): string {
  const small = w < 520;
  const padL = small ? 34 : 44;
  const padR = small ? 8 : 150;
  const top = 26;
  const H = small ? 230 : 260;
  const bot = H - 34;
  const vals = [m.pilot_pre, m.pilot_post, m.control_pre, m.control_post].filter((v): v is number => v !== null);
  const maxV = Math.max(1, Math.ceil(Math.max(...vals) * 1.1));
  const y = (v: number) => bot - (v / maxV) * (bot - top);
  const right = w - padR;
  const mid = (padL + right) / 2;
  const x0 = (padL + mid) / 2;
  const x1 = (mid + right) / 2;
  const ticks = maxV <= 5 ? Array.from({ length: maxV + 1 }, (_, i) => i) : [0, maxV / 2, maxV];
  const grid = ticks.map((v) => `<path d="M${padL} ${y(v).toFixed(1)}H${right}" stroke="#e2e9e4"/><text x="${padL - 6}" y="${(y(v) + 4).toFixed(1)}" font-size="10.5" text-anchor="end" fill="#5a6b61">${fmtNum(v, 1)}%</text>`).join("");
  const line = (a: number, b: number, color: string, wd: number, label: string, endTxt: string, dy: number) =>
    `<path d="M${x0} ${y(a).toFixed(1)}L${x1} ${y(b).toFixed(1)}" stroke="${color}" stroke-width="${wd}" stroke-linecap="round" fill="none"/><circle cx="${x0}" cy="${y(a).toFixed(1)}" r="5" fill="${color}"/><circle cx="${x1}" cy="${y(b).toFixed(1)}" r="5.5" fill="${color}"/>
     <text x="${small ? right - 4 : x1 + 10}" y="${(y(b) + dy).toFixed(1)}" font-size="12" font-weight="750" text-anchor="${small ? "end" : "start"}" fill="${color}">${esc(label)}</text><text x="${small ? right - 4 : x1 + 10}" y="${(y(b) + dy + 14).toFixed(1)}" font-size="11" text-anchor="${small ? "end" : "start"}" fill="#475569">${esc(endTxt)}</text>`;
  const pp = m.pilot_pre ?? 0;
  const pq = m.pilot_post ?? 0;
  const cp = m.control_pre ?? 0;
  const cq = m.control_post ?? 0;
  // Pilot ends below control: put its label under the dot and the control label above it, so the two never overlap.
  const pilotBelow = pq <= cq;
  return `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="Food thrown away before and after the switch: pilot stores ${fmtNum(pp, 1)}% to ${fmtNum(pq, 1)}%, control stores ${fmtNum(cp, 1)}% to ${fmtNum(cq, 1)}%">
    ${grid}
    <rect x="${mid}" y="${top - 14}" width="${right - mid}" height="${bot - top + 14}" rx="6" fill="#16a34a" opacity=".1"/>
    <text x="${mid + 8}" y="${top - 1}" font-size="11" font-weight="700" fill="#166534">After the switch</text>
    <text x="${x0}" y="${H - 10}" font-size="11" text-anchor="middle" fill="#5a6b61">Before (${pre} days)</text><text x="${x1}" y="${H - 10}" font-size="11" text-anchor="middle" fill="#5a6b61">After (${post} days)</text>
    ${line(cp, cq, "#94a3b8", 3, "Control stores", `${fmtNum(cp, 1)}% to ${fmtNum(cq, 1)}%`, pilotBelow ? (small ? -22 : -20) : small ? 22 : 8)}
    ${line(pp, pq, "#16a34a", 4, "Pilot stores", `${fmtNum(pp, 1)}% to ${fmtNum(pq, 1)}%`, pilotBelow ? (small ? 22 : 8) : small ? -22 : -20)}
  </svg>`;
}

export function pilotBiz(host: HTMLElement, p: Pilot, plainNote: string, detail: string): void {
  const d = p.design;
  const m = p.rows.find((r) => r.metric === "waste_pct");
  const stepsHtml = steps([
    { ico: "eye", text: "Shadow mode first" },
    { ico: "store", text: "Split stores in two groups" },
    { ico: "calendar", text: "Run 6 to 8 weeks" },
    { ico: "check", text: "Compare the two groups" },
  ]);
  const chip = `<p class="rp-simchip">${statusChip("warn", "alert", "Simulated example, too few stores")}${info(plainNote, "About this example")}</p>`;
  let chart = "";
  if (d && m && m.pilot_pre !== null && m.pilot_post !== null && m.control_pre !== null && m.control_post !== null && m.did !== null) {
    const extraPts = Math.abs(m.did);
    const title = m.did < 0 ? "Waste fell faster in the pilot stores" : m.did > 0 ? "Waste fell faster in the control stores" : "Waste moved the same in both groups";
    const days = (r: [number, number]) => r[1] - r[0] + 1;
    chart = `<section class="vz-panel rp-panel"><h2 class="vz-title">${esc(title)} ${info(`Food thrown away, as a share of sold plus thrown away. The extra change in the pilot stores over the control stores is ${fmtNum(m.did, 2)} points${m.did_ci_lo !== null && m.did_ci_hi !== null ? ` (95% range ${fmtNum(m.did_ci_lo, 2)} to ${fmtNum(m.did_ci_hi, 2)})` : ""}.`, "Exact figures")}</h2>
      <div class="rp-pilot"><div class="rp-chart" id="rp-pilot"></div>
      <div class="rp-diff"><div class="rp-big">${fmtNum(extraPts, 1)} points<small> extra drop vs control stores</small></div></div></div></section>`;
    host.innerHTML = `${chip}${chart}<section class="vz-panel rp-panel"><h2 class="vz-title">The plan</h2>${stepsHtml}</section>${more(detail, "See all numbers")}`;
    mountSized(host.querySelector<HTMLElement>("#rp-pilot") ?? host, (w) => pilotSvg(m, days(d.pre_days), days(d.post_days), w));
    return;
  }
  host.innerHTML = `${chip}<section class="vz-panel rp-panel"><h2 class="vz-title">The plan</h2>${stepsHtml}</section>${p.available ? more(detail, "See all numbers") : ""}`;
}
