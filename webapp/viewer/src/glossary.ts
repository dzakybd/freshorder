/** Dotted-underline glossary tooltips for the few terms a business reader cannot avoid. One shared tooltip, so table headers do not clip it. */
import { esc } from "./domain";

export const GLOSSARY: Record<string, string> = {
  "fill rate": "The share of customer demand that was served from the shelf. 94% means that out of every 100 units customers wanted, 94 were on the shelf.",
  waste: "Units that passed their shelf life and were thrown away, as a share of units sold plus units thrown away.",
  stockout: "A moment when an item has sold out and its shelf is empty.",
  "case pack": "The fixed number of units an item is delivered in. You order whole packs, never single units.",
  "shelf life": "How many days an item stays sellable before it has to be thrown away.",
  "lead time": "The days between placing an order and the stock arriving in the store.",
  "safety stock": "Extra stock kept on top of the expected sales, to cover a busier-than-usual day.",
  "control stores": "In a pilot, the stores that keep ordering the old way, so the pilot stores have something fair to be compared with.",
  margin: "What is left of the selling price after paying for the item.",
};

/** `<span class="term">` with the definition shown on hover, focus or tap. Unknown terms render as plain text. */
export function term(name: string, label?: string): string {
  const key = name.toLowerCase();
  const text = esc(label ?? name);
  return key in GLOSSARY ? `<span class="term" tabindex="0" data-term="${esc(key)}">${text}</span>` : text;
}

let tip: HTMLElement | null = null;

function show(el: HTMLElement): void {
  const def = GLOSSARY[el.dataset["term"] ?? ""];
  if (!def) return;
  tip ??= Object.assign(document.createElement("div"), { className: "term-tip", role: "tooltip" });
  tip.textContent = def;
  tip.style.left = "0px";
  tip.style.top = "0px";
  document.body.append(tip);
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
  const top = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

const hide = (): void => tip?.remove();

export function initTerms(): void {
  const target = (e: Event): HTMLElement | null => (e.target instanceof Element ? e.target.closest<HTMLElement>(".term") : null);
  document.addEventListener("mouseover", (e) => {
    const t = target(e);
    if (t) show(t);
  });
  document.addEventListener("mouseout", (e) => target(e) && hide());
  document.addEventListener("focusin", (e) => {
    const t = target(e);
    if (t) show(t);
  });
  document.addEventListener("focusout", (e) => target(e) && hide());
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide());
  document.addEventListener("scroll", hide, true);
}
