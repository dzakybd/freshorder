/** `/`: two cards, one line on how the apps relate. Static markup: nothing here needs the API. */
import "./styles/landing.css";
import { logoSvg } from "./brand";
import { icon } from "./icons";
import { navIcon } from "./domain";
import { PATH_ROUTING, appHref } from "./router";

const chips = (items: string[]): string => `<ul class="lp-chips">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`;
const arrow = icon("arrow", 18);

export function mountHome(): void {
  const root = document.getElementById("landing") as HTMLElement;
  root.innerHTML = `<main class="lp" id="main">
    <header class="lp-head">
      <span class="lp-logo">${logoSvg(40, "lp")}</span>
      <h1>freshorder</h1>
      <p class="lp-lede">Fresh-food ordering: a method proven on public data, then applied to a new market.</p>
    </header>
    <div class="lp-cards">
      <a class="lp-card demo" href="${appHref("demo", "overview")}">
        <span class="lp-ico">${icon("shelf", 34)}</span>
        <span class="lp-kicker">The method</span>
        <h2>Ordering demo <small>real Chinese store data</small></h2>
        <p>Tomorrow's order for every fresh item, with the reason, and a replay of how each ordering rule would have done.</p>
        ${chips(["4 stores, 647 items", "97 days of hourly sales", "8 ordering rules compared"])}
        <span class="lp-go">Open the demo${arrow}</span>
      </a>
      <span class="lp-link" aria-hidden="true"><i></i><span>same method</span><i></i></span>
      <a class="lp-card indo" href="${appHref("indo", "overview")}">
        <span class="lp-ico">${navIcon("indonesia", 34)}</span>
        <span class="lp-kicker">A new market</span>
        <h2>Indonesia market analysis <small>research and simulation</small></h2>
        <p>How big fresh retail is, when demand moves around Ramadan and Lebaran, how prices differ, and what a first pilot would look like.</p>
        ${chips(["Market and channels", "Ramadan and Lebaran calendar", "Prices by region", "Simulation and pilot"])}
        <span class="lp-go">Open the analysis${arrow}</span>
      </a>
    </div>
    <p class="lp-note">The demo proves the method on public data (FreshRetailNet-50K, CC BY 4.0). The Indonesia app applies it to a new market, with sourced facts and a simulation.</p>
    <footer class="lp-foot"><a href="https://github.com/dzakybd/freshorder" target="_blank" rel="noopener noreferrer">Source on GitHub</a></footer>
  </main>`;
  root.hidden = false;
  document.getElementById("skip")?.addEventListener("click", (e) => {
    e.preventDefault();
    document.getElementById("main")?.focus();
  });
  if (!PATH_ROUTING) window.addEventListener("hashchange", () => location.reload());
}
