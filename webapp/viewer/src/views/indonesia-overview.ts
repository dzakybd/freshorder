/**
 * The Indonesia app's overview: one headline sentence, then one card per page with the number worth remembering from it.
 * Every figure is read from `indonesia.json`; a card whose input is missing says so instead of showing a number.
 */
import { esc, fmtNum } from "../domain";
import { icon } from "../icons";
import type { IndoRouteName } from "../router";
import { indoHref } from "../router";
import type { Pops } from "./indonesia-biz";
import { commodityLabel, factsBtn, inWords } from "./indonesia-biz";
import type { IdFact, Indonesia } from "./indonesia-data";
import { factBySlot, fmtFact, shortDate } from "./indonesia-data";

/** What kind of statement a number is: the one thing a reader must not mix up on this app. */
export function kindsRow(): string {
  const k = (cls: string, ico: string, text: string, tip: string) => `<span class="id-kind ${cls}" title="${esc(tip)}">${icon(ico, 14)}${esc(text)}</span>`;
  return `<div class="id-kinds" role="note" aria-label="Three kinds of statement used on this app">${k("fact", "check", "Sourced fact", "A figure with a source link: tap the ⓘ next to it.")}${k("data", "calendar", "Official dates, public prices", "Government decrees and Bank Indonesia / WFP price series.")}${k("sim", "flask", "Simulated", "Ordering results on assumed demand: they compare rules, they do not predict a retailer's results.")}</div>`;
}

interface Card {
  page: IndoRouteName;
  ico: string;
  label: string;
  big: string;
  line: string;
  go: string;
  src?: string;
  tag?: string;
}

const dash = (v: number): string => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v))}%`;

function marketCard(d: Indonesia, pops: Pops): Card {
  const total = factBySlot(d, "grocery_total");
  const trad = factBySlot(d, "traditional_share");
  const mini = factBySlot(d, "stores_minimarket");
  const line = [trad?.value_num ? `${inWords(trad.value_num)} baskets are still bought in traditional shops and markets.` : "", mini ? `${fmtNum(mini.value_num ?? 0, 0)} minimarkets lead the modern side.` : ""].filter(Boolean).join(" ");
  const facts = [total, trad, mini].filter((f): f is IdFact => !!f);
  return {
    page: "market",
    go: "See the market",
    ico: "store",
    label: "The market",
    big: total ? fmtFact(total).replace(" billion", " bn") : "Evidence pending",
    line: line || "Market figures are still being checked against their sources.",
    src: facts.length ? factsBtn(pops, facts) : "",
  };
}

function calendarCard(d: Indonesia): Card {
  const l = d.calendar?.lebaran ?? [];
  const first = l[0];
  const last = l.at(-1);
  if (!first || !last || l.length < 2) return { page: "calendar", go: "See the calendar", ico: "calendar", label: "The calendar", big: "Evidence pending", line: "No calendar file has been loaded yet." };
  const doy = (x: { year: number; date: string }): number => Math.round((Date.UTC(x.year, Number(x.date.slice(5, 7)) - 1, Number(x.date.slice(8, 10))) - Date.UTC(x.year, 0, 1)) / 86_400_000);
  const per = Math.round((doy(first) - doy(last)) / (last.year - first.year));
  return {
    page: "calendar",
    go: "See the calendar",
    ico: "calendar",
    label: "The calendar",
    big: per > 0 ? `${per} days earlier` : "Lebaran moves",
    line: `Lebaran falls on ${l.map((x) => `${shortDate(x.date)} ${x.year}`).join(", ")}: the busiest weeks slide through the year. Ramadan builds demand, the mudik week dips it.`,
  };
}

function pricesCard(d: Indonesia, pops: Pops): Card {
  const rows = (d.prices?.spread ?? []).filter((r) => r.min > 0);
  const top = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || r.max / r.min > a.max / a.min ? r : a), null);
  const chili = d.cost_moves.find((c) => c.key === "chili");
  const ps = chili?.moves.map((m) => m.pct) ?? [];
  if (!top) return { page: "prices", go: "See the prices", ico: "tag", label: "Prices", big: "Evidence pending", line: "No price file has been loaded yet." };
  const swing = ps.length ? ` Chili moved from ${dash(Math.min(...ps))} to ${dash(Math.max(...ps))} into Lebaran, depending on the year.` : "";
  const fact = chili ? d.facts.find((f) => f.id === chili.fact_id) : undefined;
  return {
    page: "prices",
    go: "See the prices",
    ico: "tag",
    label: "Prices",
    big: `Up to ${fmtNum(top.max / top.min, 1)}×`,
    line: `The same ${commodityLabel(top.key, top.commodity).toLowerCase()} costs ${fmtNum(top.max / top.min, 1)} times more in ${top.max_region} than in ${top.min_region}.${swing}`,
    src: fact ? factsBtn(pops, [fact], "Change in the national price, week before Ramadan to Lebaran week.") : "",
  };
}

function simulationCard(d: Indonesia): Card {
  const sim = d.simulation;
  const c = sim?.commodities.find((x) => x.key === "daging ayam") ?? sim?.commodities[0];
  const p1 = c?.policies["P1"];
  const p2 = c?.policies["P2"];
  const p4 = c?.policies["P4"];
  if (!c || !p1 || !p4) return { page: "simulation", go: "See the simulation", ico: "flask", label: "The simulation", big: "Evidence pending", line: "No simulation output has been loaded." };
  const waste = p2 && p2.waste > p4.waste ? ` ${fmtNum(p4.waste, 1)}% is thrown away, against ${fmtNum(p2.waste, 1)}% for a fixed 95% rule.` : "";
  return {
    page: "simulation",
    go: "See the simulation",
    ico: "flask",
    label: "The simulation",
    big: `${Math.round(p1.fill)}% → ${Math.round(p4.fill)}%`,
    line: `Customers served for ${commodityLabel(c.key, c.label).toLowerCase()} when orders react to cost and calendar instead of last week's sales.${waste}`,
    tag: "simulated",
  };
}

function pilotCard(d: Indonesia): Card {
  const p = d.pilot;
  return {
    page: "pilot",
    go: "See the pilot plan",
    ico: "check",
    label: "A first pilot",
    big: "5 to 10 stores",
    line: p ? `Shadow mode ${shortDate(p.shadow_start)} to ${shortDate(p.shadow_end)} ${p.year}, live from ${shortDate(p.go_live)}. Gain = pilot stores minus control stores.` : "Shadow mode through Ramadan, live after the mudik dip. Gain = pilot stores minus control stores.",
    tag: "proposal",
  };
}

function sourcesCard(d: Indonesia): Card {
  const n = d.facts.length;
  return {
    page: "sources",
    go: "See the sources",
    ico: "clip",
    label: "Sources",
    big: n ? `${n} facts, each linked` : "Sources",
    line: `${d.held_back.not_verified} claims were checked and dropped. Licences and caveats are listed.`,
  };
}

/** "Indonesia's grocery retail is about USD 102 billion, and 3 in 4 baskets still go through traditional shops..." */
function headline(d: Indonesia, pops: Pops): string {
  const total = factBySlot(d, "grocery_total");
  const trad = factBySlot(d, "traditional_share");
  const parts: string[] = [];
  if (total) parts.push(`Grocery retail in Indonesia is worth about <b>${esc(fmtFact(total))}</b> a year${trad?.value_num ? `, and <b>${esc(inWords(trad.value_num))}</b> baskets still go through traditional shops` : ""}.`);
  parts.push("Ramadan and Lebaran move demand and food prices every year, on dates that slide earlier each time.");
  parts.push("This app shows how an ordering engine would handle that: what is known, what is assumed, and how a first pilot would prove it.");
  const facts = [total, trad].filter((f): f is IdFact => !!f);
  return `<div class="ov-hero"><p>${parts.join(" ")}</p>${facts.length ? factsBtn(pops, facts) : ""}</div>`;
}

const card = (c: Card): string =>
  `<article class="ov-card"><div class="ov-top"><span class="ov-ico">${icon(c.ico, 20)}</span><span class="ov-label">${esc(c.label)}</span>${c.tag ? `<span class="id-tag">${esc(c.tag)}</span>` : ""}${c.src ?? ""}</div><div class="ov-big">${esc(c.big)}</div><p class="ov-line">${esc(c.line)}</p><a class="ov-go" href="${indoHref(c.page)}">${esc(c.go)}${icon("arrow", 14)}</a></article>`;

export function overviewBody(d: Indonesia, pops: Pops): string {
  const cards = [marketCard(d, pops), calendarCard(d), pricesCard(d, pops), simulationCard(d), pilotCard(d), sourcesCard(d)];
  return `${headline(d, pops)}<div class="ov-grid">${cards.map(card).join("")}</div>`;
}
