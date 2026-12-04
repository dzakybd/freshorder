import "../styles/report.css"; // .prose, for the document preview
import "../styles/downloads.css";
import type { AppContext, View } from "../app";
import { dataUrl, getJson, getText } from "../data";
import { BLOB_URL, RAW_URL, REPO_URL, esc, prefersReducedMotion, q } from "../domain";
import { renderRich } from "../rich";
import { hrefFor } from "../router";
import { isBiz } from "../mode";
import { info, more, pageHead } from "../viz";
import "../styles/biz-misc.css";

/** webapp/data/downloads.json, written by `python -m freshops.site` from the files themselves (sizes, previews, samples). */
type Kind = "json" | "csv" | "image" | "parquet" | "pdf" | "text" | "markdown" | "report";
interface Item {
  /** Repository path; downloads come from GitHub raw unless `href` is set. */
  path: string;
  /** A file under webapp/data (served at /web/), e.g. the report PDF. */
  href?: string;
  title: string;
  desc: string;
  size: string;
  kind: Kind;
  image?: string;
  facts?: [string, string][];
  sample?: { columns: string[]; rows: string[][] };
  document?: string;
}
interface Catalogue {
  groups: { title: string; blurb: string; items: Item[] }[];
}

const FORMAT: Partial<Record<Kind, string>> = { json: "JSON", csv: "CSV", parquet: "Parquet", pdf: "PDF", markdown: "Markdown", report: "Markdown" };
const format = (i: Item) => FORMAT[i.kind] ?? (i.path.split(".").pop() ?? "").toUpperCase();
const DL = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2v8m-3-3 3 3 3-3M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** The preview inside a card: the rendered image, the table list, or the start of the document. */
function thumb(i: Item): string {
  if (i.image) return `<img src="${dataUrl(i.image).href}" alt="" loading="lazy" decoding="async">`;
  return `<div class="dl-doc" aria-hidden="true"><b>${esc(i.title)}</b><i></i><i></i><i class="w2"></i><i></i><i class="w3"></i></div>`;
}

function action(i: Item): string {
  if (i.kind === "report") return `<a class="btn sm" href="${hrefFor("report")}">Open the Report tab</a>`;
  if (i.kind === "markdown") return `<a class="btn sm" href="${esc(BLOB_URL + i.path)}" target="_blank" rel="noopener noreferrer">View on GitHub</a>`;
  return `<a class="btn sm primary" href="${esc(i.href ? dataUrl(i.href).href : RAW_URL + i.path)}" download>${DL} Download</a>`;
}

function card(i: Item, key: string): string {
  const previewable = i.kind !== "report";
  const media = `<span class="dl-media${i.image ? " img" : ""}">${thumb(i)}${previewable ? '<span class="dl-zoom">Preview</span>' : ""}</span>`;
  return `<article class="card dl-card">
    ${previewable ? `<button type="button" class="dl-open" data-key="${key}" aria-label="Preview ${esc(i.title)}">${media}</button>` : `<a class="dl-open" href="${hrefFor("report")}" aria-label="Open the Report tab">${media}</a>`}
    <div class="dl-top"><h3 class="mono">${esc(i.title)}</h3><span class="pill">${format(i)}</span></div>
    <p>${esc(i.desc)}</p>
    <div class="dl-foot"><span class="muted num">${esc(i.size)}</span>${action(i)}</div>
  </article>`;
}

async function previewBody(i: Item): Promise<HTMLElement> {
  const box = document.createElement("div");
  box.className = "dl-pv-body";
  const facts = i.facts?.length ? `<dl class="dl-facts">${i.facts.map(([k, v]) => `<div${v.length > 60 ? ' class="wide"' : ""}><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : "";
  const sample = i.sample?.rows.length
    ? `<h3>First rows</h3><div class="table-wrap"><table><thead><tr>${i.sample.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${i.sample.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : "";
  box.innerHTML = `${i.image ? `<img class="dl-pv-img" src="${dataUrl(i.image).href}" alt="Preview of ${esc(i.title)}">` : ""}${facts}${sample}`;
  if (i.document) {
    const docPath = i.document;
    const doc = await getText(docPath).then(
      (r) => renderRich(r.text, { imageBase: dataUrl(docPath) }),
      (err: unknown) => Object.assign(document.createElement("p"), { textContent: `Could not load the document (${err instanceof Error ? err.message : String(err)}).` }),
    );
    doc.classList.add("prose");
    box.append(doc);
  }
  return box;
}

/** Images fade in once decoded instead of popping in line by line. */
function fadeInImages(root: ParentNode): void {
  for (const img of root.querySelectorAll<HTMLImageElement>(".dl-media img, .dl-pv-img")) {
    if (img.complete && img.naturalWidth) img.classList.add("ready");
    else img.addEventListener("load", () => img.classList.add("ready"), { once: true });
  }
}

function openPreview(i: Item): void {
  const dlg = document.createElement("dialog");
  dlg.className = "dl-pv";
  dlg.setAttribute("aria-labelledby", "dl-pv-title");
  dlg.innerHTML = `<header><div><h2 id="dl-pv-title" class="mono">${esc(i.title)}</h2><span class="muted">${format(i)} · ${esc(i.size)}</span></div><div class="dl-pv-act">${action(i)}<button type="button" class="btn sm ghost" data-close aria-label="Close">Close</button></div></header><div class="dl-pv-scroll"><p class="muted"><span class="spinner"></span> Loading…</p></div>`;
  const scroll = q(dlg, ".dl-pv-scroll");
  const close = () => {
    if (prefersReducedMotion() || dlg.classList.contains("closing")) return dlg.close();
    dlg.classList.add("closing");
    setTimeout(() => dlg.close(), 120);
  };
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-close]") || e.target === dlg) close();
  });
  document.body.append(dlg);
  dlg.showModal();
  previewBody(i).then(
    (b) => (scroll.replaceChildren(b), fadeInImages(b)),
    (err: unknown) => (scroll.innerHTML = `<div class="callout error"><b>Preview failed</b><p>${esc(err instanceof Error ? err.message : String(err))}</p></div>`),
  );
}

/* Business view: one icon card per file, a short line, one button. */
const GLYPH: Record<string, string> = {
  sheet: `<path d="M5 3h14v18H5zM5 9h14M5 15h14M11 9v12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
  doc: `<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`,
  data: `<path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.600 3-8 3-8-1.300-8-3zM4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
  img: `<path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M16 9.500h.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`,
};
const glyphOf = (i: Item): string => (i.kind === "csv" ? "sheet" : i.kind === "image" ? "img" : i.kind === "json" || i.kind === "parquet" || i.kind === "text" ? "data" : "doc");
const fileIcon = (g: string, size = 22): string => `<span class="dz-ico ${g}"><svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${GLYPH[g]}</svg></span>`;

/** The first clause of a description, at most 8 words (cut at a comma). The full text goes in the ⓘ. */
function shortDesc(desc: string): string {
  const sentence = (desc.split(/;|\. /)[0] ?? desc).replace(/\.$/, "");
  let out = "";
  for (const chunk of sentence.split(/(?<=[,:]) /)) {
    const next = out ? `${out} ${chunk}` : chunk;
    if (next.split(/\s+/).length > 8 && out.split(/\s+/).length >= 3) break;
    out = next;
  }
  return out.replace(/[,:]$/, "").split(/\s+/).slice(0, 8).join(" ");
}

function bizCard(i: Item, key: string): string {
  const short = shortDesc(i.desc);
  const note = short.length < i.desc.replace(/\.$/, "").length ? info(i.desc, "About this file") : "";
  const g = glyphOf(i);
  const lead = i.image
    ? `<button type="button" class="dz-thumb dz-open" data-key="${key}" aria-label="Preview ${esc(i.title)}"><img src="${dataUrl(i.image).href}" alt="" loading="lazy" decoding="async"></button>`
    : fileIcon(g);
  return `<article class="dz-card">${lead}<div class="dz-text"><span class="dz-name"><button type="button" class="dz-open" data-key="${key}" aria-label="Preview ${esc(i.title)}"><b>${esc(i.title)}</b></button></span><span>${esc(short)}${note}</span></div><div class="dz-foot"><span class="num">${format(i)} · ${esc(i.size)}</span>${action(i)}</div></article>`;
}

const SECTION_ORDER = ["Documents", "Orders", "Figures", "Database"];

function bizBody(cat: Catalogue, register: (key: string, i: Item) => void): string {
  const pdf = cat.groups.flatMap((g) => g.items).find((i) => i.kind === "pdf");
  const feature = pdf
    ? `<div class="dz-feature">${fileIcon("doc", 28).replace("dz-ico doc", "dz-ico pdf")}<div><h2>The report</h2><p>${esc(shortDesc(pdf.desc))} · ${esc(pdf.size)}</p></div>${action(pdf)}</div>`
    : "";
  const rank = (t: string) => (SECTION_ORDER.includes(t) ? SECTION_ORDER.indexOf(t) : SECTION_ORDER.length);
  const groups = cat.groups.map((g, gi) => ({ g, gi })).sort((a, b) => rank(a.g.title) - rank(b.g.title));
  return (
    feature +
    groups
      .map(({ g, gi }) => {
        const cards = g.items
          .map((i, ii) => {
            const key = `${gi}.${ii}`;
            register(key, i);
            return i === pdf ? "" : bizCard(i, key);
          })
          .join("");
        const grid = `<div class="dz-grid">${cards}</div>`;
        const head = `${esc(g.title)}${g.blurb ? ` ${info(g.blurb, "About this group")}` : ""}`;
        return g.items.every((i) => i.kind === "json") ? `<section class="dz-sec">${more(grid, g.title)}</section>` : `<section class="dz-sec"><h2>${head}</h2>${grid}</section>`;
      })
      .join("")
  );
}

export async function createDownloads(_ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  const biz = isBiz();
  el.innerHTML = `<div class="page dl">
    ${biz ? pageHead("Take the results with you", "Tap a file to preview it, or download it.", "Files come from the public repository github.com/dzakybd/freshorder, except the report PDF, which this site serves itself. The source data is public too (FreshRetailNet-50K, CC BY 4.0).") : `<div class="page-head"><span class="eyebrow">Hand-over</span><h1>Take the results with you</h1><p>Every metrics file, today's orders, the figures and the report. Click a card to preview it. Files are downloaded from the public repository <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">github.com/dzakybd/freshorder</a>, except the report PDF, which this site serves itself. The source data is public too (FreshRetailNet-50K, CC BY 4.0).</p></div>`}
    <div id="dl-body"><div class="dl-skel" role="status"><span class="sr-only">Loading the file list…</span>${'<div class="card"><i class="skel s-img"></i><i class="skel s-t"></i><i class="skel s-l"></i></div>'.repeat(6)}</div></div></div>`;
  const body = q(el, "#dl-body");
  const items = new Map<string, Item>();
  let loaded = false;

  async function load(): Promise<void> {
    let cat: Catalogue;
    let fixture = false;
    try {
      const got = await getJson<Catalogue>("downloads.json");
      cat = got.data;
      fixture = got.source === "fixture";
    } catch (err) {
      body.innerHTML = `<div class="callout error"><b>Could not load the file list</b><p>${esc(err instanceof Error ? err.message : String(err))}. It is exported by <code>python -m freshops.site</code>.</p></div>`;
      return;
    }
    body.innerHTML = (fixture ? `<div class="callout fixture" role="note"><b>Example catalogue</b><p>Mock mode: <code>webapp/data/downloads.json</code> was not found, so a fixture list of the repository's result files is shown.</p></div>` : "") + (biz ? bizBody(cat, (k, i) => items.set(k, i)) : cat.groups
      .map(
        (g, gi) =>
          `<section><h2>${esc(g.title)}</h2>${g.blurb ? `<p class="blurb">${esc(g.blurb)}</p>` : ""}<div class="dl-grid">${g.items
            .map((i, ii) => {
              const key = `${gi}.${ii}`;
              items.set(key, i);
              return card(i, key);
            })
            .join("")}</div></section>`,
      )
      .join(""));
    fadeInImages(body);
  }

  el.addEventListener("click", (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>("button.dl-open, button.dz-open")?.dataset["key"];
    const item = key ? items.get(key) : undefined;
    if (item) openPreview(item);
  });

  return {
    el,
    show() {
      if (loaded) return;
      loaded = true;
      void load();
    },
  };
}
