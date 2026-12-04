/**
 * Every question the UI can send to the agent without typing. The server answers each of them once and keeps the answer
 * (webapp/api/analyst.py STARTERS, per app), so a click costs no LLM call. Keep these lists equal to analyst.py:
 * tests/test_api.py reads this file and fails when they differ. The demo app's questions are the first four lists, the
 * Indonesia app's the last two.
 */

/** The welcome chips in the agent panel. */
export const SUGGESTIONS = [
  "Which items are we losing sales on?",
  "Why do we order 22 packs of S18 · SKU 300 · cat 20/50?",
  "How much waste would we save across 4 stores?",
  "What should store S18 order tomorrow?",
  "Is the new ordering rule really better than what stores do today?",
] as const;

/** The store view's "Ask the assistant" prefill, one per store label. */
export const STORE_LABELS = ["S18", "S182", "S235", "S263"] as const;
export const STORE_QUESTION = "What should store {store} order tomorrow, and why?";
export const storeQuestion = (label: string): string => STORE_QUESTION.replace("{store}", label);

/** Chips on the "What moves demand" page. */
export const CONTEXT_QUESTIONS = ["Do weekends or promotions move demand more?", "Does weather help the order?"] as const;

/** Chips on the "Calendar & city" page. */
export const LOCAL_QUESTIONS = ["Which dates does the holiday flag get wrong?", "Which city is this data from?"] as const;

/** The Indonesia app's welcome chips; every Indonesia page offers some of them. */
export const INDONESIA_QUESTIONS = [
  "What would fresh ordering look like in Indonesia?",
  "How would Ramadan and Lebaran change the orders?",
  "How should orders react when chili prices jump before Lebaran?",
  "What would a first pilot in Indonesia look like?",
] as const;

/** Chips of single Indonesia pages (prices, pilot, simulation). */
export const INDONESIA_PAGE_QUESTIONS = [
  "Why do chili prices jump before Lebaran?",
  "How big is the first pilot and how is it measured?",
  "Which ordering rule does best for chicken in the simulation?",
] as const;

const Q = INDONESIA_QUESTIONS;
const P = INDONESIA_PAGE_QUESTIONS;
/** Which of the seven questions each Indonesia page offers. */
export const INDONESIA_ASK: Record<string, readonly string[]> = {
  overview: [Q[0], Q[1], Q[2], Q[3]],
  market: [Q[0], Q[3]],
  calendar: [Q[1], Q[0]],
  prices: [P[0], Q[2], Q[1]],
  simulation: [P[2], Q[2], Q[1]],
  pilot: [P[1], Q[3]],
  sources: [Q[0]],
};
