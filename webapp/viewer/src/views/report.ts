import "../styles/report.css";
import type { AppContext, View } from "../app";
import { dataUrl, getText } from "../data";
import { BLOB_URL, EXTERNAL, esc, q, prefersReducedMotion } from "../domain";
import { renderRich } from "../rich";
import { hrefFor } from "../router";
import type { Route } from "../router";
import { isBiz } from "../mode";
import { reportCoverHtml } from "./report-biz";

const ICON_DL = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2v8m-3-3 3 3 3-3M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export async function createReport(ctx: AppContext): Promise<View> {
  const el = document.createElement("div");
  el.className = "view";
  el.innerHTML = `<div class="page rp"><div class="skel-doc" role="status"><span class="sr-only">Loading the report…</span><i class="skel s-title"></i><i class="skel s-p"></i><i class="skel s-p"></i><i class="skel s-p w2"></i></div></div>`;
  const page = q(el, ".page");
  let loaded: Promise<void> | null = null;
  let cover: Promise<void> | null = null;
  let spy: IntersectionObserver | null = null;

  async function load(host: HTMLElement): Promise<void> {
    const url = dataUrl("report/report.md");
    let md: string;
    let fixture = false;
    try {
      const got = await getText("report/report.md");
      md = got.text;
      fixture = got.source === "fixture";
    } catch (err) {
      host.innerHTML = `<div class="callout error"><b>Could not load the report</b><p>${esc(err instanceof Error ? err.message : String(err))}. It is exported by <code>python -m freshops.site</code>. <a href="${BLOB_URL}report.md" target="_blank" rel="noopener noreferrer">Read it on GitHub</a>.</p></div>`;
      return;
    }
    const doc = await renderRich(md, { imageBase: new URL("./", url), figures: true });
    doc.className = "prose";
    const heads = [...doc.querySelectorAll<HTMLElement>("h2, h3")];
    const toc = heads.map((h) => `<li class="${h.tagName === "H3" ? "sub" : ""}"><a href="${hrefFor("report", { s: h.id })}" data-id="${esc(h.id)}">${esc(h.textContent ?? "")}</a></li>`).join("");
    const words = (doc.textContent ?? "").split(/\s+/).length;
    host.innerHTML = `<div class="rp-grid"><nav class="toc" aria-label="Contents"><details open><summary>Contents</summary><ol>${toc}</ol></details></nav><article class="rp-article"><div class="rp-actions" role="group" aria-label="Download the report"><span class="muted">Take the report with you</span><a class="btn sm primary" href="${dataUrl("report/freshorder-report.pdf").href}" download="freshorder-report.pdf">${ICON_DL} PDF</a><a class="btn sm" href="${dataUrl("report/freshorder-report.md").href}" download="freshorder-report.md">${ICON_DL} Markdown</a></div>${fixture ? `<div class="callout fixture" role="note" style="margin-bottom:var(--s-4)"><b>Example document</b><p>Mock mode: <code>webapp/data/report/report.md</code> was not found, so a fixture page shows how the report renders. The real report is exported by <code>python -m freshops.site</code>.</p></div>` : ""}<div class="rp-meta"><span class="muted">${Math.max(1, Math.round(words / 220))} min read</span><a class="chip" href="${BLOB_URL}report.md" target="_blank" rel="noopener noreferrer">Source on GitHub${EXTERNAL}</a></div></article></div>`;
    q(host, ".rp-article").append(doc);
    if (window.matchMedia("(max-width: 900px)").matches) q(host, ".toc details").removeAttribute("open");

    spy = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (!top) return;
        for (const a of host.querySelectorAll(".toc a")) a.classList.toggle("on", (a as HTMLElement).dataset["id"] === top.target.id);
      },
      { root: el, rootMargin: "-56px 0px -70% 0px" },
    );
    for (const h of heads) spy.observe(h);
  }

  function scrollToSection(id: string | null): void {
    if (!id) return;
    const target = page.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    target?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  /** Business mode: a one-screen cover; the written report loads only when "Read the full report" is opened. */
  async function buildCover(): Promise<void> {
    page.innerHTML = await reportCoverHtml(ctx, dataUrl("report/freshorder-report.pdf").href, ICON_DL);
    const full = q<HTMLDetailsElement>(page, "details.rc-full");
    full.addEventListener("toggle", () => {
      if (full.open) loaded ??= load(q(page, "#rc-body"));
    });
  }

  async function showCover(route: Route): Promise<void> {
    cover ??= buildCover();
    await cover;
    const id = route.params.get("s");
    if (!id) return;
    q<HTMLDetailsElement>(page, "details.rc-full").open = true;
    loaded ??= load(q(page, "#rc-body"));
    await loaded;
    scrollToSection(id);
  }

  return {
    el,
    show(route: Route) {
      if (isBiz()) return void showCover(route);
      loaded ??= load(page);
      void loaded.then(() => scrollToSection(route.params.get("s")));
    },
  };
}
