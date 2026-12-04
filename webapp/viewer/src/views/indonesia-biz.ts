/**
 * Pictures for the Indonesia page: channel waffle, store icon rows, funnel, the 2025-2027 demand timeline, regional price
 * spread, the policy scatter, the order-level bars and the pilot stepper. Everything is drawn from `indonesia.json`; a block
 * whose input is missing returns an "evidence pending" card or an empty string, never an invented number.
 */
import { esc, fmtInt, fmtNum, INFO } from "../domain";
import { icon } from "../icons";
import { bars, steps } from "../viz";
import type { BarRow } from "../viz";
import type { IdCalendar, IdCrRow, IdDemandBand, IdEvent, IdFact, IdSimCommodity, IdSimulation, IdSpread, Indonesia } from "./indonesia-data";
import { DAY, KINDS, dayNum, factBySlot, factPopover, factsById, fmtFact, kindMeta, longDate, shortDate, span, utc } from "./indonesia-data";

/** Popover bodies by id: a `.src-btn` carries `data-src`, the view opens the matching body with showPopover. */
export type Pops = Map<string, string>;

export function srcBtn(pops: Pops, html: string, label = "Source"): string {
  const id = String(pops.size);
  pops.set(id, html);
  return `<button type="button" class="src-btn" data-popover="1" data-src="${id}" aria-label="${esc(label)}">${INFO}</button>`;
}

export const factBtn = (pops: Pops, f: IdFact): string => srcBtn(pops, factPopover(f), `Source: ${f.label}`);
export const factsBtn = (pops: Pops, fs: IdFact[], intro = ""): string => srcBtn(pops, `${intro ? `<p>${esc(intro)}</p>` : ""}${fs.map(factPopover).join("")}`, "Sources");

export const pendingCard = (what: string, why = "The figures are still being checked against their sources. Nothing is shown until each has one."): string =>
  `<div class="id-pending" role="note"><span class="id-pending-ico">${icon("clock", 20)}</span><div><b>Evidence pending: ${esc(what)}</b><p>${esc(why)}</p></div></div>`;

export const section = (id: string, ico: string, title: string, lead: string, body: string, extra = ""): string =>
  `<section class="id-sec" id="id-${id}"><h2 class="id-h"><span class="id-h-ico">${icon(ico, 20)}</span>${esc(title)}${extra}</h2>${lead ? `<p class="id-lead">${esc(lead)}</p>` : ""}${body}</section>`;

/* 1. Market at a glance */

export function factStat(d: Indonesia, pops: Pops, slot: string, ico: string, label: string): string {
  const f = factBySlot(d, slot);
  if (!f) return "";
  return `<div class="stat-card neutral"><div class="stat-top"><span class="stat-ico">${icon(ico, 20)}</span><span class="stat-label">${esc(label)}</span>${factBtn(pops, f)}</div><div class="stat-big">${esc(fmtFact(f))}</div></div>`;
}

/** "3 in 4", "1 in 2" or "7 in 10": a share in words. */
export function inWords(pct: number): string {
  const q = pct / 25;
  if (Math.abs(q - Math.round(q)) < 0.14 && Math.round(q) >= 1 && Math.round(q) <= 3) return ["", "1 in 4", "1 in 2", "3 in 4"][Math.round(q)] ?? "";
  return `${Math.max(1, Math.min(9, Math.round(pct / 10)))} in 10`;
}

export function waffle(d: Indonesia, pops: Pops): string {
  const f = factBySlot(d, "traditional_share");
  const t = f?.value_num;
  if (!f || t === null || t === undefined || t <= 0 || t >= 100) return "";
  const n = Math.round(t);
  const size = 15;
  const gap = 3;
  const cells = Array.from({ length: 100 }, (_, i) => {
    const row = Math.floor(i / 10);
    const col = i % 10;
    const fromBottom = (9 - row) * 10 + col; // fill from the bottom-left, row by row
    const trad = fromBottom < n;
    return `<rect x="${col * (size + gap)}" y="${row * (size + gap)}" width="${size}" height="${size}" rx="3" fill="${trad ? "#d97706" : "#16a34a"}"/>`;
  }).join("");
  const side = 10 * size + 9 * gap;
  return `<div class="id-card"><h3 class="id-card-h">Where grocery is bought ${factBtn(pops, f)}</h3><div class="id-waffle">
    <svg viewBox="0 0 ${side} ${side}" width="${side}" height="${side}" role="img" aria-label="${esc(`${inWords(t)} of grocery sales go through traditional shops and markets; the rest through modern chains`)}">${cells}</svg>
    <ul class="id-key"><li><i style="background:#d97706"></i><span><b>${esc(inWords(t))}</b> baskets<br>shops and markets</span></li><li><i style="background:#16a34a"></i><span><b>The rest</b><br>modern chains</span></li></ul></div></div>`;
}

const FORMATS: { slot: string; label: string; ico: string; size: number }[] = [
  { slot: "stores_minimarket", label: "Minimarkets", ico: "store", size: 15 },
  { slot: "stores_supermarket", label: "Supermarkets", ico: "cart", size: 18 },
  { slot: "stores_hypermarket", label: "Hypermarkets", ico: "full", size: 21 },
];

/** One icon is 1,000 stores; the last one is cut to the fraction. */
export function formatRows(d: Indonesia, pops: Pops): string {
  const rows = FORMATS.flatMap((fm) => {
    const f = factBySlot(d, fm.slot);
    return f && f.value_num !== null && f.value_num > 0 ? [{ fm, f, n: f.value_num / 1000 }] : [];
  });
  if (!rows.length) return "";
  const out = rows
    .map(({ fm, f, n }) => {
      const whole = Math.floor(n);
      const part = n - whole;
      const one = (frac: number) => `<span class="id-ic" style="width:${fm.size}px;height:${fm.size}px"><i class="back">${icon(fm.ico, fm.size)}</i><i class="front" style="width:${(frac * 100).toFixed(0)}%">${icon(fm.ico, fm.size)}</i></span>`;
      const icons = Array.from({ length: whole }, () => one(1)).join("") + (part > 0.04 || whole === 0 ? one(Math.max(0.12, part)) : "");
      return `<div class="id-fmt"><div class="id-fmt-top"><b>${esc(fm.label)}</b><span class="num">${esc(fmtFact(f))}</span>${factBtn(pops, f)}</div><div class="id-icons" role="img" aria-label="${esc(`${fm.label}: ${fmtFact(f)}`)}">${icons}</div></div>`;
    })
    .join("");
  return `<div class="id-card"><h3 class="id-card-h">Stores by format</h3>${out}<p class="id-note">1 icon = 1,000 stores</p></div>`;
}

export function funnelHtml(d: Indonesia, pops: Pops): string {
  const pilotMid = 7.5;
  const steps = [...d.funnel.map((s) => ({ label: s.label, value: s.value, ids: s.fact_ids, derived: s.derived, plan: false })), { label: "Pilot stores (proposed)", value: pilotMid, ids: [] as string[], derived: false, plan: true }];
  if (steps.length < 2) return "";
  const lo = Math.log(Math.min(...steps.map((s) => s.value)));
  const hi = Math.log(Math.max(...steps.map((s) => s.value)));
  const w = (v: number) => (hi === lo ? 100 : 56 + (44 * (Math.log(v) - lo)) / (hi - lo));
  const body = steps
    .map((s, i) => {
      const facts = factsById(d, s.ids);
      const text = s.plan ? "5–10" : fmtInt(s.value);
      const btn = s.plan
        ? srcBtn(pops, "<p>A proposal, not a sourced figure: one category in 5 to 10 stores, with matched control stores.</p>", "About this step")
        : facts.length
          ? factsBtn(pops, facts, s.derived ? "Sum of the figures below." : "")
          : "";
      return `<div class="id-fun-step${s.plan ? " plan" : ""}" style="width:${w(s.value).toFixed(0)}%;--i:${i}"><b class="num">${esc(text)}</b><span>${esc(s.label)}</span>${btn}</div>`;
    })
    .join("");
  return `<div class="id-card"><h3 class="id-card-h">From the whole market to a first pilot</h3><div class="id-funnel" role="img" aria-label="${esc(steps.map((s) => `${s.label}: ${s.plan ? "5 to 10 stores" : fmtInt(s.value)}`).join("; "))}">${body}</div><p class="id-note">Bar widths are on a log scale.</p></div>`;
}

const FRESH: { slot: string; label: string }[] = [
  { slot: "fresh_share_alfamidi", label: "Alfamidi group" },
  { slot: "fresh_share_mppa", label: "MPPA (all formats)" },
  { slot: "fresh_share_premium", label: "Premium chains" },
];

/** Fresh as a share of a chain's sales: partial and dated figures, so each row shows its year. */
export function freshShare(d: Indonesia, pops: Pops): string {
  const rows = FRESH.flatMap((r) => {
    const f = factBySlot(d, r.slot);
    return f && f.value_num !== null ? [{ r, f }] : [];
  });
  if (!rows.length) return "";
  const body = rows
    .map(({ r, f }) => {
      const text = `${String(f.value)}%`.replace("+%", "%+");
      return `<div class="hb"><span class="hb-l">${esc(r.label)} <small class="id-yr">${esc(String(f.year ?? ""))}</small></span><span class="hb-t"><i style="width:${Math.min(100, ((f.value_num ?? 0) / 50) * 100).toFixed(1)}%;background:#16a34a"></i></span><b class="hb-v">${esc(text)} ${factBtn(pops, f)}</b></div>`;
    })
    .join("");
  return `<div class="id-card"><h3 class="id-card-h">How much of a chain's sales is fresh?</h3><div class="hbars id-fresh">${body}</div><p class="id-note">Partial figures from different years; there is no current split of fresh by channel.</p></div>`;
}

/* 2. Demand calendar */

const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const yearDays = (y: number): number => (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY;

export function lebaranShift(cal: IdCalendar): string {
  if (cal.lebaran.length < 2) return "";
  const parts = cal.lebaran.map((l) => `<span class="id-leb"><small>${l.year}</small><b>${esc(shortDate(l.date))}</b></span>`);
  const first = cal.lebaran[0]!;
  const last = cal.lebaran.at(-1)!;
  const doy = (l: { year: number; date: string }) => dayNum(l.date) - dayNum(`${l.year}-01-01`);
  const per = Math.round((doy(first) - doy(last)) / (last.year - first.year));
  return `<div class="id-shift" aria-label="Lebaran date by year"><span class="id-shift-l">${icon("calendar", 18)}Lebaran</span>${parts.join(`<span class="id-arrow">${icon("arrow", 14)}</span>`)}${per > 0 ? `<span class="id-shift-n">about ${per} days earlier each year</span>` : ""}</div>`;
}

interface Placed {
  e: IdEvent;
  i: number;
  x0: number;
  x1: number;
}

/** The three year rows as one SVG: assumed demand curve, long bands, short markers, holiday ticks, payday stripes. */
export function timelineSvg(cal: IdCalendar, w: number, selected: number | null): string {
  const compact = w < 520;
  const gutter = compact ? 30 : 44;
  const plotW = w - gutter - 4;
  const H = { demand: compact ? 40 : 46, long: 11, short: 15, tick: 7, pay: 5, month: 14 };
  let top = 4;
  const rows: string[] = [];
  for (const year of cal.years.filter((y) => y >= 2025 && y <= 2027)) {
    const a = utc(`${year}-01-01`);
    const days = yearDays(year);
    const X = (iso: string, endDay = false) => gutter + ((Math.min(Math.max(dayNum(iso) - a / DAY + (endDay ? 1 : 0), 0), days)) / days) * plotW;
    const evs: Placed[] = cal.events
      .map((e, i) => ({ e, i, x0: X(e.start), x1: X(e.end, true) }))
      .filter((p) => p.e.end >= `${year}-01-01` && p.e.start <= `${year}-12-31` && p.x1 > p.x0);
    const longs = evs.filter((p) => kindMeta(p.e.kind).lane === "long").sort((p, q) => p.x0 - q.x0);
    const subEnds: number[] = [];
    const sub = new Map<number, number>();
    for (const p of longs) {
      let r = subEnds.findIndex((end) => end + 2 <= p.x0);
      if (r < 0) r = subEnds.length;
      subEnds[r] = p.x1;
      sub.set(p.i, r);
    }
    const longRows = Math.max(1, subEnds.length);
    const longH = longRows * (H.long + 2);
    const yDemand = 0;
    const yLong = yDemand + H.demand + 4;
    const yShort = yLong + longH + 4;
    const yTick = yShort + H.short + 4;
    const yPay = yTick + H.tick + 3;
    const yMonth = yPay + H.pay + 2;
    const rowH = yMonth + H.month;
    let g = `<text x="0" y="${yDemand + H.demand / 2 + 4}" class="id-year">${year}</text>`;

    // assumed demand: ramp above the 1.0 line, dip below it
    const mid = yDemand + H.demand / 2;
    const k = (H.demand / 2 - 3) / 0.5; // px per 1.0 of multiplier, so 1.5x just fits
    g += `<line x1="${gutter}" x2="${gutter + plotW}" y1="${mid}" y2="${mid}" class="id-base"/>`;
    const band = cal.demand_assumed.find((b: IdDemandBand) => b.year === year);
    if (band) {
      const r0 = X(band.ramp.start);
      const r1 = X(band.ramp.end, true);
      g += `<path d="M${r0} ${mid}L${r1} ${mid - (band.ramp.to - 1) * k}L${r1} ${mid}Z" class="id-ramp"><title>${esc(`Assumed in the simulation: demand builds up during Ramadan (about ${Math.round((band.ramp.to - 1) * 100)}% above normal by Lebaran)`)}</title></path>`;
      const d0 = X(band.dip.start);
      const d1 = X(band.dip.end, true);
      g += `<path d="M${d0} ${mid}L${d0} ${mid + (1 - band.dip.mult) * k}L${d1} ${mid + (1 - band.dip.mult) * k}L${d1} ${mid}Z" class="id-dip"><title>${esc(`Assumed in the simulation: demand drops to ${Math.round(band.dip.mult * 100)}% of normal for the week after Lebaran (mudik)`)}</title></path>`;
    }
    const leb = cal.lebaran.find((l) => l.year === year);
    if (leb) {
      const lx = X(leb.date);
      g += `<line x1="${lx}" x2="${lx}" y1="${yDemand}" y2="${yPay + H.pay}" class="id-lebline"/><text x="${Math.min(lx + 3, gutter + plotW - 2)}" y="${yDemand + 8}" ${lx > gutter + plotW - 60 ? 'text-anchor="end" dx="-6"' : ""} class="id-leblab">Lebaran ${esc(shortDate(leb.date))}</text>`;
    }
    const hit = (p: Placed, y: number, h: number, extra = "") => {
      const wHit = Math.max(14, p.x1 - p.x0);
      const cx = (p.x0 + p.x1) / 2;
      return `<rect x="${(cx - wHit / 2).toFixed(1)}" y="${y - 2}" width="${wHit.toFixed(1)}" height="${h + 4}" fill="transparent" ${extra}/>`;
    };
    const mark = (p: Placed, y: number, h: number) => {
      const m = kindMeta(p.e.kind);
      const wd = Math.max(p.x1 - p.x0, p.e.kind === "lebaran" || p.e.kind === "adha" ? 6 : 4);
      return `<g class="id-ev${selected === p.i ? " sel" : ""}" data-ev="${p.i}" tabindex="0" role="button" aria-label="${esc(`${m.label}: ${p.e.event}, ${span(p.e)}`)}"><rect x="${p.x0.toFixed(1)}" y="${y}" width="${wd.toFixed(1)}" height="${h}" rx="${Math.min(3, h / 2)}" fill="${m.color}"><title>${esc(`${p.e.event} · ${span(p.e)}`)}</title></rect>${hit(p, y, h)}</g>`;
    };
    for (const p of longs) g += mark(p, yLong + (sub.get(p.i) ?? 0) * (H.long + 2), H.long);
    const shorts = evs.filter((p) => kindMeta(p.e.kind).lane === "short").sort((p, q) => (p.e.kind === "cuti" ? -1 : 0) - (q.e.kind === "cuti" ? -1 : 0));
    for (const p of shorts) g += mark(p, yShort, H.short);
    for (const p of evs.filter((p) => kindMeta(p.e.kind).lane === "tick" && p.e.kind !== "payday")) g += mark(p, yTick, H.tick);
    for (let m = -1; m < 12; m++) {
      const s = ymd(Date.UTC(year, m, 25));
      const e = ymd(Date.UTC(year, m + 1, 5));
      const p0 = X(s);
      const p1 = X(e, true);
      if (p1 > p0) g += `<rect x="${p0.toFixed(1)}" y="${yPay}" width="${(p1 - p0).toFixed(1)}" height="${H.pay}" rx="2" class="id-pay"/>`;
    }
    for (let m = 0; m < 12; m++) {
      const mx = X(ymd(Date.UTC(year, m, 1)));
      const nx = X(ymd(Date.UTC(year, m + 1, 1)));
      g += `<text x="${((mx + nx) / 2).toFixed(1)}" y="${yMonth + 10}" text-anchor="middle" class="id-mo">${compact ? "JFMAMJJASOND"[m] : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m]}</text>`;
    }
    rows.push(`<g transform="translate(0 ${top})">${g}</g>`);
    top += rowH + 10;
  }
  return `<svg class="id-tl" viewBox="0 0 ${w} ${top}" width="${w}" height="${top}" role="group" aria-label="Demand calendar 2025 to 2027: Ramadan, Lebaran, holidays, school breaks and the assumed demand curve">${rows.join("")}</svg>`;
}

export function timelineLegend(cal: IdCalendar): string {
  const present = new Set(cal.events.map((e) => e.kind));
  const kinds = Object.entries(KINDS).filter(([k]) => present.has(k) && k !== "payday" && k !== "other");
  const item = (color: string, label: string, cls = "") => `<span class="id-lg ${cls}"><i style="background:${color}"></i>${esc(label)}</span>`;
  return `<div class="id-legend">${kinds.map(([, m]) => item(m.color, m.label)).join("")}${item("#64748b", "Payday window (25th to 5th, assumed)", "pay")}${cal.demand_assumed.length ? `<span class="id-lg"><i class="up"></i>Demand up (assumed)</span><span class="id-lg"><i class="down"></i>Demand down (assumed)</span>` : ""}</div>`;
}

export function eventCard(cal: IdCalendar, i: number): string {
  const e = cal.events[i];
  if (!e) return "";
  const m = kindMeta(e.kind);
  const year = Number(e.start.slice(0, 4));
  const band = cal.demand_assumed.find((b) => b.year === year);
  let extra = "";
  if (band && e.kind === "ramadan") extra = `<p class="id-assume">${icon("up", 14)}Assumed in the simulation: demand builds up to about ${Math.round((band.ramp.to - 1) * 100)}% above normal by Lebaran.</p>`;
  if (band && e.kind === "lebaran") extra = `<p class="id-assume">${icon("down", 14)}Assumed in the simulation: the week after Lebaran, demand falls to about ${Math.round(band.dip.mult * 100)}% of normal as people travel home.</p>`;
  const src = e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">Source ↗</a>` : e.source ? `<span class="muted">${esc(e.source)}</span>` : "";
  const cut = e.event.search(/[:(]/);
  const title = cut > 0 ? e.event.slice(0, cut).trim() : e.event;
  const detail = cut > 0 ? `<span class="muted id-evnote">${esc(e.event.slice(cut).replace(/^:\s*/, ""))}</span>` : "";
  return `<div class="id-evcard" style="--c:${m.color}"><span class="id-evkind"><i></i>${esc(m.label)}</span><b>${esc(title)}</b><span class="muted">${esc(span(e))}</span>${detail}${extra}${src}</div>`;
}

export function assumptionCards(sim: IdSimulation | null): string {
  if (!sim) return "";
  const up = Math.round((sim.central.ramadan_multiplier - 1) * 100);
  const down = Math.round((1 - sim.central.mudik_dip) * 100);
  return `<div class="id-assumes"><div class="id-as up">${icon("up", 22)}<div><b>Ramadan lifts fresh demand</b><span>up to about ${up}% above normal by Lebaran</span></div><span class="id-tag">assumed</span></div><div class="id-as down">${icon("down", 22)}<div><b>Mudik week dips it</b><span>about ${down}% below normal for the week after Lebaran</span></div><span class="id-tag">assumed</span></div></div>`;
}

/* 3. Prices */

export const COMMODITY_LABEL: Record<string, string> = { chili: "Chili", shallot: "Shallot", egg: "Eggs", chicken: "Chicken" };
export const commodityLabel = (key: string, name: string): string => COMMODITY_LABEL[key] ?? name;

export function spreadHtml(rows: IdSpread[]): string {
  const usable = rows.filter((r) => r.min > 0 && r.max > 0);
  if (!usable.length) return "";
  const ratio = (r: IdSpread, v: number) => v / (r.median && r.median > 0 ? r.median : Math.sqrt(r.min * r.max));
  const lo = Math.min(0.55, ...usable.map((r) => ratio(r, r.min))) * 0.95;
  const hi = Math.max(...usable.map((r) => ratio(r, r.max))) * 1.04;
  const at = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  const body = usable
    .map((r) => {
      const a = ratio(r, r.min);
      const b = ratio(r, r.max);
      const when = r.date ? ` on ${longDate(r.date)}` : "";
      const tip = `${r.commodity}${when}: cheapest ${r.min_region} Rp ${fmtInt(r.min)}/kg, dearest ${r.max_region} Rp ${fmtInt(r.max)}/kg${r.n_regions ? ` (${r.n_regions} regions)` : ""}`;
      return `<div class="id-sp" title="${esc(tip)}"><span class="id-sp-l">${esc(commodityLabel(r.key, r.commodity))}</span><span class="id-sp-t"><i class="mid" style="left:${at(1)}"></i><i class="bar" style="left:${at(a)};width:calc(${at(b)} - ${at(a)})"></i><i class="dot lo" style="left:${at(a)}"></i><i class="dot hi" style="left:${at(b)}"></i></span><b class="id-sp-x">${(r.max / r.min).toFixed(1)}×</b><span class="id-sp-n"><span>${esc(r.min_region)}</span><span>${esc(r.max_region)}</span></span></div>`;
    })
    .join("");
  return `<div class="id-spread" role="img" aria-label="${esc(`Dearest region against cheapest: ${usable.map((r) => `${commodityLabel(r.key, r.commodity)} ${(r.max / r.min).toFixed(1)} times`).join(", ")}`)}">${body}<div class="id-sp-key"><span><i class="dot lo"></i>cheapest region</span><span><i class="dot hi"></i>dearest region</span><span><i class="mid"></i>typical region</span></div></div>`;
}

/* 4. Simulation */

const POLICY_COLOR: Record<string, string> = { P1: "#94a3b8", P2: "#f59e0b", P3: "#0891b2", P4: "#16a34a" };
const POLICY_SHORT: Record<string, string> = { P1: "Last week's sales", P2: "Fixed 95%", P3: "Cost-aware", P4: "Cost-aware + calendar" };
export const policyColor = (id: string): string => POLICY_COLOR[id] ?? "#64748b";

/** Waste against empty shelves for the four rules of one commodity: bottom-left is best. */
export function scatterSvg(c: IdSimCommodity, w: number): string {
  const pts = Object.entries(c.policies).map(([id, p]) => ({ id, x: p.waste, y: 100 - p.fill }));
  if (!pts.length) return "";
  const compact = w < 480;
  const m = { l: compact ? 46 : 54, r: 12, t: 12, b: 44 };
  const h = compact ? 250 : 270;
  const xMax = Math.max(2, Math.max(...pts.map((p) => p.x)) * 1.35);
  const yMax = Math.max(4, Math.max(...pts.map((p) => p.y)) * 1.2);
  const px = (v: number) => m.l + (v / xMax) * (w - m.l - m.r);
  const py = (v: number) => h - m.b - (v / yMax) * (h - m.t - m.b);
  const ticks = (max: number): number[] => {
    const step = max <= 6 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : 10;
    return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  };
  const grid =
    ticks(yMax).map((t) => `<line x1="${m.l}" x2="${w - m.r}" y1="${py(t)}" y2="${py(t)}" class="id-gl"/><text x="${m.l - 7}" y="${py(t) + 4}" text-anchor="end" class="id-ax">${t}%</text>`).join("") +
    ticks(xMax).map((t) => `<line x1="${px(t)}" x2="${px(t)}" y1="${m.t}" y2="${h - m.b}" class="id-gl"/><text x="${px(t)}" y="${h - m.b + 15}" text-anchor="middle" class="id-ax">${t}%</text>`).join("");
  // labels sit right of their dot (left near the right edge); close labels are pushed apart
  const placed = pts.map((p) => ({ ...p, cx: px(p.x), cy: py(p.y), ly: py(p.y) + 4 })).sort((a, b) => a.cy - b.cy);
  for (let i = 1; i < placed.length; i++) if (placed[i]!.ly - placed[i - 1]!.ly < 14) placed[i]!.ly = placed[i - 1]!.ly + 14;
  const dots = placed
    .map((p) => {
      const left = p.cx > w * 0.62;
      const best = p.id === "P4";
      return `<g><circle cx="${p.cx}" cy="${p.cy}" r="${best ? 9 : 7}" fill="${policyColor(p.id)}" stroke="#fff" stroke-width="2"><title>${esc(`${POLICY_SHORT[p.id] ?? p.id}: ${fmtNum(p.x, 1)}% thrown away, ${fmtNum(p.y, 1)}% of customers at an empty shelf`)}</title></circle><text x="${p.cx + (left ? -13 : 13)}" y="${p.ly}" text-anchor="${left ? "end" : "start"}" class="id-pl${best ? " best" : ""}">${esc(POLICY_SHORT[p.id] ?? p.id)}</text></g>`;
    })
    .join("");
  return `<svg class="id-sc" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(`${c.label}: food thrown away against customers meeting an empty shelf, for each ordering rule`)}">${grid}<text x="${(m.l + w - m.r) / 2}" y="${h - 6}" text-anchor="middle" class="id-axt">Food thrown away →  worse</text><text transform="translate(12 ${(m.t + h - m.b) / 2}) rotate(-90)" text-anchor="middle" class="id-axt">Empty shelves →  worse</text><text x="${m.l + 8}" y="${h - m.b - 8}" class="id-better">best: bottom left</text>${dots}</svg>`;
}

/** One sentence per commodity, from the numbers of its four rules. */
export function simTakeaway(c: IdSimCommodity): string {
  const p = c.policies;
  const p1 = p["P1"];
  const p4 = p["P4"];
  const p2 = p["P2"];
  if (!p1 || !p4) return "";
  const gap = 100 - p1.fill;
  const oneIn = gap > 0 ? Math.round(100 / gap) : 0;
  const first = oneIn ? `Ordering last week's sales leaves about 1 in ${oneIn} customers at an empty shelf.` : "";
  const second = p2 && p2.waste - p4.waste >= 1 ? ` A fixed 95% rule throws away ${fmtNum(p2.waste, 1)}% of the food; adding the calendar cuts that to ${fmtNum(p4.waste, 1)}%.` : ` Rules that look ahead (and know the calendar) keep about ${Math.round(p4.fill)}% of demand served.`;
  return first + second;
}

export function policyBars(c: IdSimCommodity): string {
  const rows = (pick: (r: IdSimCommodity["policies"][string]) => number, color: string): BarRow[] =>
    Object.entries(c.policies).map(([id, r]) => ({ label: POLICY_SHORT[id] ?? id, value: pick(r), text: `${fmtNum(pick(r), 1)}%`, color: id === "P4" ? "#16a34a" : color, muted: id !== "P4" }));
  return `<h4 class="id-sub">Empty shelves (customers who find none)</h4>${bars(rows((r) => 100 - r.fill, "#e11d48"), { aria: "Empty shelves by rule" })}<h4 class="id-sub">Food thrown away (share of kg bought)</h4>${bars(rows((r) => r.waste, "#f59e0b"), { aria: "Food thrown away by rule" })}`;
}

const CR_LABEL: Record<string, { label: string; ico: string; color: string }> = {
  "before the move": { label: "Before the jump", ico: "tag", color: "#94a3b8" },
  "shelf price follows fully": { label: "Shelf price follows", ico: "up", color: "#f59e0b" },
  "shelf price follows half": { label: "Follows halfway", ico: "swap", color: "#ea580c" },
  "shelf price frozen": { label: "Shelf price frozen", ico: "alert", color: "#dc2626" },
};

export function orderLevelBars(rows: IdCrRow[]): string {
  const data: BarRow[] = rows.map((r) => {
    const m = CR_LABEL[r.case] ?? { label: r.case, ico: "tag", color: "#94a3b8" };
    return { label: m.label, lead: `<span class="id-crico">${icon(m.ico, 16)}</span>`, value: Math.max(0.5, r.cr * 100), text: `${Math.round(r.cr * 100)}%`, color: m.color, muted: r.case === "before the move", title: `${r.case}: order level ${fmtNum(r.cr, 2)}` };
  });
  return bars(data, { max: Math.max(30, ...rows.map((r) => r.cr * 100)), aria: `Order level before the cost jump and under three shelf-price cases: ${rows.map((r) => `${Math.round(r.cr * 100)}%`).join(", ")}` });
}

export function costMovesHtml(d: Indonesia, pops: Pops): string {
  const picks = d.cost_moves.filter((c) => c.key === "chili" || c.key === "chicken");
  if (!picks.length) return "";
  const body = picks
    .map((c) => {
      const f = d.facts.find((x) => x.id === c.fact_id);
      const up = c.moves.filter((m) => m.pct > 0).length;
      return `<div class="id-cmb"><h4 class="id-sub">${esc(c.label)}: up in ${up} of ${c.moves.length} years ${f ? factBtn(pops, f) : ""}</h4><div class="id-cm-host" data-key="${esc(c.key)}"></div></div>`;
    })
    .join("");
  return `<div class="id-card"><h3 class="id-card-h">Do prices rise into Lebaran? It depends ${srcBtn(pops, "<p>Change in the national price from the week ending 30 days before Ramadan to Lebaran week. Bank Indonesia PIHPS, traditional markets (derived). The calendar shifts demand; only a cost feed tells which way cost went.</p>", "About these bars")}</h3>${body}<p class="id-note">Price change, week before Ramadan to Lebaran week. Traditional-market prices.</p></div>`;
}

export function costMovesSvg(moves: { year: number; pct: number }[], w: number): string {
  if (!moves.length) return "";
  const h = 150;
  const mid = 66;
  const k = 52 / Math.max(50, ...moves.map((m) => Math.abs(m.pct)));
  const colW = (w - 20) / moves.length;
  const bw = Math.min(46, colW * 0.6);
  const body = moves
    .map((m, i) => {
      const cx = 10 + colW * (i + 0.5);
      const hh = Math.max(2, Math.abs(m.pct) * k);
      const up = m.pct > 0;
      const y = up ? mid - hh : mid;
      return `<g><rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="4" fill="${up ? "#dc2626" : "#0d9488"}"><title>${m.year}: chili cost ${m.pct > 0 ? "+" : ""}${fmtNum(m.pct, 0)}% from 30 days before Ramadan to Lebaran week</title></rect><text x="${cx.toFixed(1)}" y="${(up ? y - 5 : y + hh + 13).toFixed(1)}" text-anchor="middle" class="id-cm-v">${up ? "+" : "−"}${Math.abs(Math.round(m.pct))}%</text><text x="${cx.toFixed(1)}" y="${h - 4}" text-anchor="middle" class="id-ax">${m.year}</text></g>`;
    })
    .join("");
  return `<svg class="id-cm" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Chili cost change from 30 days before Ramadan to Lebaran week, by year: ${moves.map((m) => `${m.year} ${m.pct > 0 ? "+" : ""}${Math.round(m.pct)}%`).join(", ")}"><line x1="10" x2="${w - 10}" y1="${mid}" y2="${mid}" class="id-base"/>${body}</svg>`;
}

/* 5. Pilot */

export function pilotSteps(d: Indonesia): string {
  const p = d.pilot;
  const win = p ? `${shortDate(p.shadow_start)} to ${shortDate(p.shadow_end)} ${p.year}` : "Ramadan";
  const live = p ? `from ${shortDate(p.go_live)} ${p.year}` : "after the Lebaran dip";
  return steps([
    { ico: "crate", text: "Pick one fresh category" },
    { ico: "store", text: "5 to 10 pilot stores, plus matching control stores" },
    { ico: "eye", text: `Shadow mode through Ramadan (${win}): daily proposals, nobody acts` },
    { ico: "truck", text: `Go live ${live}, after the mudik dip` },
    { ico: "swap", text: "Measure pilot against control" },
  ]);
}

/** Difference-in-differences in one picture: both groups feel Ramadan, only the gap after go-live counts. */
export function roiSvg(): string {
  const ctrl = "M10 70 C50 70 70 24 120 24 S190 66 230 66 S290 60 310 60";
  const pilot = "M10 74 C50 74 70 28 120 28 S190 70 230 70 S290 92 310 96";
  return `<svg class="id-roi" viewBox="0 0 320 130" role="img" aria-label="Waste over time for control and pilot stores: both rise during Ramadan; after go-live the pilot line sits lower, and that gap is the effect"><rect x="62" y="6" width="116" height="104" rx="6" fill="#0f766e" opacity=".08"/><text x="120" y="20" text-anchor="middle" class="id-ax">Ramadan</text><line x1="232" x2="232" y1="6" y2="110" class="id-lebline"/><text x="236" y="18" class="id-ax">go live</text><path d="${ctrl}" fill="none" stroke="#94a3b8" stroke-width="3" stroke-linecap="round"/><path d="${pilot}" fill="none" stroke="#16a34a" stroke-width="3" stroke-linecap="round"/><path d="M296 61 v33" stroke="#0f1f17" stroke-width="1.6"/><path d="M292 65 l4 -5 l4 5 M292 90 l4 5 l4 -5" fill="none" stroke="#0f1f17" stroke-width="1.6"/><text x="316" y="46" text-anchor="end" class="id-pl best">gap = the gain</text><text x="14" y="124" class="id-ax">control stores</text><text x="100" y="124" class="id-pl best">pilot stores</text><text x="316" y="124" text-anchor="end" class="id-ax">time →</text></svg>`;
}

/* Analyst tables */

export const table = (head: string[], rows: string[][], numFrom = 99): string =>
  `<div class="table-wrap dt"><table><thead><tr>${head.map((h, i) => `<th${i >= numFrom ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i >= numFrom ? ' class="num"' : i === 0 ? ' class="lab"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export const link = (url: string, text: string): string => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));

export function factsTable(d: Indonesia, facts: IdFact[] = d.facts): string {
  if (!facts.length) return pendingCard("market facts", "facts.json holds no verified or changed fact with a source link yet.");
  const slotOf = new Map(Object.entries(d.slots).map(([s, id]) => [id, s]));
  return table(
    ["Fact", "Value", "Year", "Status", "Slot", "Source", "Quote or note"],
    facts.map((f) => [esc(f.label), esc(fmtFact(f)), esc(String(f.year ?? "")), esc(f.status), esc(slotOf.get(f.id) ?? ""), link(f.url, f.source || f.url), esc([f.quote ? `“${f.quote}”` : "", f.note].filter(Boolean).join(" · "))]),
  );
}

export function eventsTable(cal: IdCalendar): string {
  return table(
    ["Dates", "Event", "Kind", "Type", "Source"],
    cal.events.map((e) => [esc(span(e)), esc(e.event), esc(kindMeta(e.kind).label), esc(e.type), e.url ? link(e.url, host(e.url)) : esc(e.source)]),
  );
}

export function priceTables(p: NonNullable<Indonesia["prices"]>, moves: Indonesia["cost_moves"] = []): string {
  const lines = p.overview.length
    ? table(
        ["Commodity", "File", "Basis", "Regions", "From", "To", "Rows"],
        p.overview.map((s) => [esc(s.commodity), esc(s.file), esc(s.basis), String(s.n_regions), esc(s.first), esc(s.last), fmtInt(s.n_obs)]),
        3,
      )
    : "";
  const spread = p.spread.length
    ? table(
        ["Commodity", "Date", "Cheapest", "Rp/kg", "Dearest", "Rp/kg", "Median", "Regions", "Source"],
        p.spread.map((s) => [esc(s.commodity), esc(s.date ?? ""), esc(s.min_region), fmtInt(s.min), esc(s.max_region), fmtInt(s.max), s.median ? fmtInt(s.median) : "–", String(s.n_regions ?? ""), esc(s.source ?? s.basis)]),
        3,
      )
    : "";
  const years = [...new Set(moves.flatMap((m) => m.moves.map((x) => x.year)))].sort();
  const runup = moves.length
    ? `<h4 class="id-sub">Price change, week before Ramadan to Lebaran week (%)</h4>${table(["Commodity", ...years.map(String)], moves.map((m) => [esc(m.label), ...years.map((y) => { const v = m.moves.find((x) => x.year === y)?.pct; return v === undefined ? "" : `${v > 0 ? "+" : ""}${fmtNum(v, 1)}`; })]), 1)}`
    : "";
  return `${lines}${spread}${runup}${p.sources.length ? `<p class="id-note">Sources: ${esc(p.sources.join("; "))}. Only weekly points and derived figures are published; PIHPS prices are traditional-market averages.</p>` : ""}`;
}

export function simTables(sim: IdSimulation): string {
  const names = new Map(sim.policies.map((p) => [p.id, p.name]));
  const rng = (r: (number | null)[], dg = 1) => (r[0] === null || r[0] === undefined || r[1] === null || r[1] === undefined ? "" : ` <span class="ci">(${fmtNum(r[0], dg)} to ${fmtNum(r[1], dg)})</span>`);
  const rows = sim.commodities.flatMap((c) =>
    Object.entries(c.policies).map(([id, r]) => [esc(c.label), esc(names.get(id) ?? id), `${fmtNum(r.waste, 1)}${rng(r.waste_range)}`, `${fmtNum(r.fill, 1)}${rng(r.fill_range)}`, `${fmtNum(r.profit, 0)}${rng(r.profit_range, 0)}`, r.best_profit_share === null ? "" : `${Math.round(r.best_profit_share * 100)}%`]),
  );
  const t1 = table(["Commodity", "Rule", "Thrown away %", "Demand served %", "Profit Rp k / day", "Best profit in"], rows, 2);
  const cr = sim.critical_ratio
    ? table(
        ["Case", "Shelf price", "Cost", "Cu", "Co", "Critical ratio", "Order qty", "Expected leftover", "Expected short"],
        sim.critical_ratio.rows.map((r) => [esc(r.case), fmtNum(r.price, 1), fmtNum(r.cost, 1), fmtNum(r.cu, 1), fmtNum(r.co, 1), fmtNum(r.cr, 3), fmtNum(r.q, 0), fmtNum(r.exp_leftover, 2), fmtNum(r.exp_shortfall, 2)]),
        1,
      )
    : "";
  const val = (v: unknown): string => (typeof v === "number" ? String(Number(v.toFixed(3))) : typeof v === "object" ? JSON.stringify(v) : String(v));
  const a = Object.entries(sim.assumptions)
    .map(([k, v]) => `<div><dt>${esc(k.replaceAll("_", " "))}</dt><dd>${esc(val(v))}</dd></div>`)
    .join("");
  return `<p class="id-note">Central case: Ramadan demand multiplier ${sim.central.ramadan_multiplier}, mudik dip ${sim.central.mudik_dip}. Bracketed: min to max over the sweep (${esc(Object.entries(sim.n_scenarios).map(([k, v]) => `${k} ${v}`).join(", "))} scenarios).</p>${t1}${cr}<h4 class="id-sub">Assumptions</h4><dl class="id-kv">${a}</dl>`;
}
