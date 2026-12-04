import "../styles/chat.css";
import type { ApiState, ChatMessage } from "../api";
import { chat, friendlyError } from "../api";
import { chartElement } from "../charts";
import { CHEVRON, LIVE_URL, esc, q } from "../domain";
import { setPrefillSink } from "../agent-bridge";
import { SUGGESTIONS } from "../questions";
import { renderRich } from "../rich";
import { isBiz } from "../mode";
import { withUnlock } from "../unlock";
import type { AppId } from "../router";
import type { AgentAction, AgentResponse, AgentTable } from "../types";

/** What the chat can ask the viewer to do. Returns an error message, or null on success. */
export interface AgentHost {
  /** Which app's assistant this panel talks to. */
  app: AppId;
  /** Open a tab, optionally with a series, policy or store selected (the agent's `ui_action` tool). */
  navigate(action: AgentAction): string | null;
  /** The app's own welcome: a title, a sentence and the questions offered as chips. The demo's are the defaults. */
  welcome?: { title: string; intro: string; questions: readonly string[] };
}

const TAB_LABEL: Record<string, string> = {
  overview: "Overview", audit: "Data audit", forecast: "Forecast", orders: "Orders", replay: "Replay", stock: "Stock", context: "Demand drivers", local: "Calendar & city", database: "Database", downloads: "Downloads", report: "Report",
};

const INDO_TAB_LABEL: Record<string, string> = { overview: "Overview", market: "Market", calendar: "Calendar", prices: "Prices", simulation: "Simulation", pilot: "Pilot", sources: "Sources" };

const SEND = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l-.02 6.52L15 12 3.38 13.88l.02 6.52Z" fill="currentColor"/></svg>`;

const BIZ_TAB_LABEL: Record<string, string> = { overview: "Summary", audit: "Hidden lost sales", forecast: "Demand outlook", orders: "Tomorrow's order", replay: "What-if results", stock: "Stock accuracy", context: "What moves demand", local: "Local calendar & climate" };

function actionLabel(a: AgentAction): string {
  const what = [a.series_id != null ? `series ${a.series_id}` : "", a.store_id != null ? `S${a.store_id}` : "", a.policy ? `policy ${a.policy}` : ""].filter(Boolean).join(", ");
  const label = a.app === "indo" ? INDO_TAB_LABEL[a.tab] : (isBiz() ? BIZ_TAB_LABEL[a.tab] : undefined) ?? TAB_LABEL[a.tab];
  return `Open ${label ?? a.tab}${what ? ` · ${what}` : ""}`;
}

function cell(v: string | number | boolean | null): { text: string; num: boolean } {
  if (typeof v === "number") return { text: v.toLocaleString("en-US", { maximumFractionDigits: 3 }), num: true };
  if (v === null || v === undefined) return { text: "—", num: false };
  return { text: String(v), num: false };
}

function tableElement(t: AgentTable): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "table-card";
  const head = t.columns.map((c) => `<th>${esc(String(c))}</th>`).join("");
  const body = t.rows
    .map((r) => `<tr>${t.columns.map((_c, i) => { const c = cell(r[i] ?? null); return `<td${c.num ? ' class="num"' : ""}>${esc(c.text)}</td>`; }).join("")}</tr>`)
    .join("");
  wrap.innerHTML = `${t.title ? `<div class="table-title">${esc(t.title)}</div>` : ""}<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  return wrap;
}

function traceElement(calls: AgentResponse["tool_calls"]): HTMLElement {
  const d = document.createElement("details");
  d.className = "trace";
  const items = calls
    .map((c) => {
      let args = "";
      try {
        args = JSON.stringify(c.args ?? {}, null, 2);
      } catch {
        args = String(c.args);
      }
      return `<li><code class="tool">${esc(c.name)}</code><pre>${esc(args)}</pre></li>`;
    })
    .join("");
  d.innerHTML = `<summary>How I got this <span>${calls.length} tool call${calls.length === 1 ? "" : "s"}</span></summary><ol>${items}</ol>`;
  return d;
}

export function mountAnalyst(root: HTMLElement, host: AgentHost, apiPromise: Promise<ApiState>): void {
  root.innerHTML = `
    <header class="chat-head">
      <div>
        <h1>${esc(host.welcome?.title ?? "Store assistant")} <span class="live-pill" id="chat-live" hidden>Live</span></h1>
        <p class="chat-sub">${host.app === "indo" ? "Answers from the sourced notes. Each answer says what is a fact, a simulation result or an assumption." : "Answers from the database. Every number comes from a tool call you can inspect."}</p>
      </div>
      <div class="chat-tools">
        <button type="button" class="btn ghost sm" id="chat-clear" hidden>New chat</button>
        <button type="button" class="btn ghost sm icon" id="chat-close" aria-label="Collapse the agent" title="Collapse">${CHEVRON}</button>
      </div>
    </header>
    <div id="chat-banner"></div>
    <div class="chat-scroll" id="chat-scroll" aria-live="polite">
      <div class="welcome" id="chat-welcome">
        <p>${host.welcome ? esc(host.welcome.intro) : isBiz() ? "Ask in plain words about tomorrow's order, lost sales or waste. The assistant answers in a few sentences, opens the page that shows the detail, and lists the steps behind every number. Money answers state their price and cost assumptions." : "Ask about today's orders, a series, or a policy. The assistant opens the tab that shows its answer and lists the tool calls behind every number. Money answers state their price and cost assumptions."}</p>
        <div class="chips" id="chat-chips">${(host.welcome?.questions ?? SUGGESTIONS).map((s) => `<button type="button" class="chip">${esc(s)}</button>`).join("")}</div>
      </div>
      <div id="chat-log"></div>
    </div>
    <form class="composer" id="chat-form" autocomplete="off">
      <textarea id="chat-input" rows="1" placeholder="Checking the agent service…" aria-label="Ask the agent" disabled></textarea>
      <button type="submit" class="send" id="chat-send" aria-label="Send" disabled>${SEND}</button>
    </form>`;

  const log = q(root, "#chat-log");
  const scroller = q(root, "#chat-scroll");
  const input = q<HTMLTextAreaElement>(root, "#chat-input");
  const send = q<HTMLButtonElement>(root, "#chat-send");
  const form = q<HTMLFormElement>(root, "#chat-form");
  const clear = q<HTMLButtonElement>(root, "#chat-clear");
  q(root, "#chat-close").addEventListener("click", () => root.dispatchEvent(new Event("chat-close", { bubbles: true })));
  const welcome = q(root, "#chat-welcome");
  const chips = [...root.querySelectorAll<HTMLButtonElement>(".chip")];
  const live = q(root, "#chat-live");

  const history: ChatMessage[] = [];
  let api: ApiState | null = null;
  let busy = false;
  let controller: AbortController | null = null;

  const scrollDown = () => requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
  const syncControls = () => {
    const on = api?.kind === "ready" && !busy;
    input.disabled = api?.kind !== "ready";
    send.disabled = !on || !input.value.trim();
    for (const c of chips) c.disabled = !on;
    live.hidden = api?.kind !== "ready";
  };

  void apiPromise.then((state) => {
    api = state;
    const banner = q(root, "#chat-banner");
    if (state.kind === "disabled") {
      const why = state.reason === "static-host" ? "This page is served as static files, so there is no agent behind it." : "The API did not answer its health check.";
      banner.innerHTML = `<div class="callout offline"><b>The live assistant runs at <a href="${LIVE_URL}" target="_blank" rel="noopener noreferrer">${LIVE_URL.replace("https://", "")}</a></b><p>${why}</p></div>`;
      input.placeholder = "Chat is unavailable on this host";
    } else {
      input.placeholder = host.welcome ? "Ask about Indonesia…" : isBiz() ? "Ask about orders, lost sales or waste…" : "Ask about orders, series or policies…";
      if (state.mock) banner.innerHTML = `<div class="callout mock"><b>Mock mode</b><p>Answers are canned fixture examples, not the live assistant.</p></div>`;
    }
    syncControls();
  });

  const addUser = (text: string) => {
    const el = document.createElement("div");
    el.className = "msg user";
    el.textContent = text;
    log.append(el);
  };

  const runAction = (a: AgentAction): string | null => {
    try {
      return host.navigate(a);
    } catch (err) {
      return err instanceof Error ? err.message : "Action failed";
    }
  };

  const renderAnswer = async (res: AgentResponse): Promise<HTMLElement> => {
    const el = document.createElement("div");
    el.className = "msg assistant";
    const body = await renderRich(res.answer || "_The agent returned no text._"); // tables, emoji and Mermaid, sanitised
    body.classList.add("md");
    el.append(body);
    for (const c of res.charts) el.append(chartElement(c));
    for (const t of res.tables) el.append(tableElement(t));
    const actions = res.actions; // already filtered to known types by api.chat
    if (actions.length) {
      const row = document.createElement("div");
      row.className = "actions";
      const note = document.createElement("div");
      note.className = "action-note";
      const buttons = actions.map((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "action";
        b.textContent = actionLabel(a);
        b.title = "Open this view again";
        b.addEventListener("click", () => exec(a, b));
        row.append(b);
        return [a, b] as const;
      });
      const exec = (a: AgentAction, b: HTMLButtonElement) => {
        const err = runAction(a);
        b.classList.toggle("failed", err !== null);
        note.textContent = err ?? "";
      };
      el.append(row, note);
      // Run once on arrival: the last navigation wins, so only that one runs.
      const lastAction = buttons.at(-1);
      if (lastAction) exec(lastAction[0], lastAction[1]);
    }
    if (res.tool_calls.length) el.append(traceElement(res.tool_calls));
    if (res.cached) {
      const note = document.createElement("div");
      note.className = "cached-note";
      note.textContent = "Instant answer, saved from an earlier question";
      el.append(note);
    }
    return el;
  };

  const ask = async (text: string) => {
    if (busy || api?.kind !== "ready") return;
    busy = true;
    welcome.hidden = true;
    clear.hidden = false;
    document.querySelector("#chat-log .msg.error")?.remove();
    addUser(text);
    history.push({ role: "user", content: text });
    const pending = document.createElement("div");
    pending.className = "msg assistant loading";
    pending.innerHTML = `<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Analyzing the data…</span>`;
    log.append(pending);
    syncControls();
    scrollDown();
    controller = new AbortController();
    const [live, signal] = [api, controller.signal];
    let timeout = 0;
    try {
      const res = await withUnlock(apiPromise, () => {
        window.clearTimeout(timeout); // the 120 s budget starts when the request does, not while the code is being typed
        timeout = window.setTimeout(() => controller?.abort(), 120_000);
        return chat(live, host.app, history.slice(-20), signal);
      });
      history.push({ role: "assistant", content: res.answer });
      const answer = await renderAnswer(res);
      pending.replaceWith(answer);
      // Long answers: keep their first lines in view instead of jumping to the end.
      if (answer.offsetHeight > scroller.clientHeight - 24) answer.scrollIntoView({ block: "start" });
      else scrollDown();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError" && !busy) return;
      history.pop();
      const el = document.createElement("div");
      el.className = "msg error";
      el.innerHTML = `<p>${esc(err instanceof DOMException && err.name === "AbortError" ? "The agent took too long to answer. Try a narrower question." : friendlyError(err, "the agent"))}</p><button type="button" class="action retry">Try again</button>`;
      el.querySelector<HTMLButtonElement>(".retry")!.addEventListener("click", () => {
        el.previousElementSibling?.remove(); // the user message gets re-added by ask()
        el.remove();
        void ask(text);
      });
      pending.replaceWith(el);
      scrollDown();
    } finally {
      window.clearTimeout(timeout);
      busy = false;
      controller = null;
      syncControls();
    }
  };

  const submit = () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    autosize();
    void ask(text);
  };
  const autosize = () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
    syncControls();
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submit();
  });
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  for (const c of chips) c.addEventListener("click", () => void ask(c.textContent ?? ""));
  // A question prefilled by another view (the store view): put it in the box, do not send it.
  setPrefillSink((text) => {
    input.value = text;
    autosize();
    input.focus({ preventScroll: true });
  });
  clear.addEventListener("click", () => {
    controller?.abort();
    busy = false;
    history.length = 0;
    log.replaceChildren();
    welcome.hidden = false;
    clear.hidden = true;
    syncControls();
  });
}
