import { esc } from "./domain";
import type { AppId } from "./router";
import { go, parseLocation } from "./router";

/** Lets a view put a question in the agent panel's input without sending it. The panel may not be mounted yet, so the text waits. */
let pending: string | null = null;
let sink: ((text: string) => void) | null = null;

export function prefillAgent(text: string): void {
  if (sink) sink(text);
  else pending = text;
}

export function setPrefillSink(cb: (text: string) => void): void {
  sink = cb;
  if (pending !== null) {
    cb(pending);
    pending = null;
  }
}

/** Put a row of question chips under the page's heading. Clicking one puts the question in the agent panel and opens it; the visitor presses send. */
export function showAsk(page: HTMLElement, questions: readonly string[]): void {
  const row = `<div class="ask-row"><span>Ask the assistant</span>${questions.map((t) => `<button type="button" class="chip" data-ask="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;
  const head = page.querySelector(".page-head");
  if (head) head.insertAdjacentHTML("afterend", row);
  else page.insertAdjacentHTML("afterbegin", row);
}

export function bindAsk(root: HTMLElement, view: string, app: AppId = "demo"): void {
  root.addEventListener("click", (e) => {
    const text = (e.target as HTMLElement).closest<HTMLElement>("[data-ask]")?.dataset["ask"];
    if (!text) return;
    prefillAgent(text);
    go(view, { ...Object.fromEntries(parseLocation().params), agent: "1" }, app);
  });
}
