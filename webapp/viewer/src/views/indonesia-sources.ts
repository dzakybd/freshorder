/**
 * The Indonesia app's sources page: every fact with its link, the datasets and their licences, what was checked and
 * dropped, and what to keep in mind when reading the numbers. Facts come from `indonesia.json`; the licence and dropped
 * lists restate context/indonesia/README.md and context/indonesia/prices/SOURCES.md.
 */
import { esc } from "../domain";
import { factsTable, link, pendingCard } from "./indonesia-biz";
import type { IdFact, Indonesia } from "./indonesia-data";
import { fmtFact } from "./indonesia-data";

const DATASETS: string[][] = [
  ["Market facts", "USDA FAS GAIN reports, company filings, Databoks, Bappenas and press (each fact links its page)", "Public domain (USDA); others quoted with attribution, no long excerpts", "Sizes, shares, store counts, waste"],
  ["Calendar", "Government holiday decree (SKB 3 Menteri), Kemenag Ramadan decisions, DKI Jakarta education office", "Official decrees; every event links its source", "Ramadan, Lebaran, holidays, school breaks, THR deadline"],
  ["Daily prices", "Bank Indonesia, PIHPS Nasional (bi.go.id/hargapangan)", "No open licence is published. Charts and derived figures only, credited “Sumber: Bank Indonesia, PIHPS Nasional”; the raw file is not re-hosted", "Price lines, Ramadan to Lebaran price moves"],
  ["Regional prices", "WFP VAM via the Humanitarian Data Exchange", "CC BY-IGO: credit “WFP, via HDX”", "Cheapest and dearest region"],
  ["Simulation", "This project: Monte Carlo replay of four ordering rules", "Assumed demand, margins and shelf lives; real dates and starting prices", "Ordering results"],
];

const DROPPED: { what: string; why: string }[] = [
  { what: "A chili price series from a Depok forecasting project", why: "Where the numbers came from is not documented. Every statistic built on it was removed; PIHPS replaces it." },
  { what: "Alfamart's “AI forecasting in 20,900+ stores”", why: "The source page returned 403, so the claim could not be checked." },
  { what: "Indomaret's +944 stores in 2025", why: "Not verified against a source." },
  { what: "A store breakdown for Matahari Putra Prima (175 stores)", why: "Not verified against a source." },
  { what: "Store counts for Transmart, Lotte and Grand Lucky", why: "No verifiable count. The 450 named-chain supermarkets figure sums only chains that have one, so it is a lower bound." },
  { what: "Jakarta pre-Eid demand projections", why: "The source returned 403 and its year is unknown." },
  { what: "E-grocery funding figures", why: "Not verified against a source." },
];

const CAVEATS = [
  "PIHPS prices are traditional-market averages, not supermarket shelf or purchase prices.",
  "Several chain store counts come from one Databoks list compiled from Alfamart data, and Alfamart competes with those chains.",
  "Fresh-share figures are old or partial (2020, 2021, 2026, 40%+ for premium chains). The only split of fresh by channel is from 2010 and the only retail wastage benchmark is from 2005.",
  "2027 dates: 1 Ramadan (8 Feb) is an estimate and Idul Fitri (10 Mar) is the decree date. Either can move by a day after the moon-sighting decision.",
  "Two DKI school-holiday rows (the Ramadan start and Idul Fitri breaks) are computed from the decree's rule, as the event text says.",
];

const list = (items: string[]): string => `<ul class="plain-list">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`;

/** One line per fact: what, how much, when, and the link. */
function factList(facts: IdFact[]): string {
  if (!facts.length) return pendingCard("market facts", "No verified fact with a source link has been loaded yet.");
  return `<ul class="id-facts">${facts
    .map(
      (f) =>
        `<li><span class="id-fact-l">${esc(f.label)}</span><b class="id-fact-v">${esc(fmtFact(f))}${f.year ? ` <small>${esc(String(f.year))}</small>` : ""}</b>${link(f.url, f.source || f.url)}</li>`,
    )
    .join("")}</ul>`;
}

/** Dataset, publisher, licence: long text, so rows wrap instead of a table scrolling sideways. */
const datasets = (): string =>
  `<ul class="id-sets">${DATASETS.map(([what, who, licence, used]) => `<li><b>${esc(what ?? "")}<small>${esc(used ?? "")}</small></b><span>${esc(who ?? "")}</span><span>${esc(licence ?? "")}</span></li>`).join("")}</ul>`;

const card = (title: string, body: string, note = ""): string => `<div class="id-card"><h3 class="id-card-h">${esc(title)}</h3>${note ? `<p class="id-note">${note}</p>` : ""}${body}</div>`;

export function sourcesBody(d: Indonesia, analyst: boolean): string {
  const facts = card(
    `Market facts (${d.facts.length})`,
    analyst ? factsTable(d) : factList(d.facts),
    d.accessed ? `Checked on ${esc(d.accessed)}. Only facts that were verified (or corrected after checking) and have a source link are shown.` : "Only facts that were verified and have a source link are shown.",
  );
  const sets = card("Datasets and licences", datasets());
  const dropped = card(
    `Checked and dropped (${DROPPED.length})`,
    `<ul class="id-dropped">${DROPPED.map((x) => `<li><b>${esc(x.what)}</b><span>${esc(x.why)}</span></li>`).join("")}</ul>`,
    "Nothing below appears anywhere in this app.",
  );
  const care = card("Read with care", list(CAVEATS.map(esc)));
  return `${facts}${sets}<div class="id-grid2 id-low">${dropped}${care}</div>`;
}
