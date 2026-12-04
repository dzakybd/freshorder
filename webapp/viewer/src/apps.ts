/** The two apps: their header, sidebar and page titles. One bundle serves both; the path picks the app. */
import { INDONESIA_QUESTIONS } from "./questions";
import type { AppId, IndoRouteName, RouteName } from "./router";

export interface NavItem {
  route: string;
  icon: string;
  label: string;
  /** Business-mode label; Analyst mode shows `label`. */
  biz?: string;
}
export interface NavGroup {
  label: string;
  biz?: string;
  items: NavItem[];
}
export interface AppDef {
  id: AppId;
  brand: string;
  tagline: string;
  /** What the brand link announces to a screen reader. */
  brandLabel: string;
  groups: NavGroup[];
  foot: { text: string; biz?: string };
  /** The link to the other app, shown in the header and above the sidebar footer. */
  other: { id: AppId; title: string; sub: string };
  /** A different welcome in the shared agent panel (the demo keeps the panel's default). */
  welcome?: { title: string; intro: string; questions: readonly string[] };
  titles: Record<string, string>;
  bizTitles: Record<string, string>;
}

const NAME = "Fresh Ordering Console";
const IDN = "freshorder · Indonesia";

const DEMO_TITLES: Record<RouteName, string> = {
  overview: `${NAME} · 4 fresh stores, public FreshRetailNet-50K data`,
  audit: `Data audit · ${NAME}`,
  forecast: `Forecast · ${NAME}`,
  orders: `Orders for today · ${NAME}`,
  replay: `Replay · ${NAME}`,
  stock: `Stock reliability (synthetic) · ${NAME}`,
  context: `Demand drivers: calendar, weather, promotions · ${NAME}`,
  local: `Calendar and city: China 2024 · ${NAME}`,
  database: `Database · ${NAME}`,
  downloads: `Downloads · ${NAME}`,
  report: `Report · ${NAME}`,
};
const DEMO_BIZ_TITLES: Record<RouteName, string> = {
  overview: `Summary · ${NAME}`,
  audit: `Hidden lost sales · ${NAME}`,
  forecast: `Demand outlook · ${NAME}`,
  orders: `Tomorrow's order · ${NAME}`,
  replay: `What-if results · ${NAME}`,
  stock: `Stock accuracy (simulated) · ${NAME}`,
  context: `What moves demand · ${NAME}`,
  local: `Local calendar & climate · ${NAME}`,
  database: `Database · ${NAME}`,
  downloads: `Downloads · ${NAME}`,
  report: `Report · ${NAME}`,
};

const INDO_TITLES: Record<IndoRouteName, string> = {
  overview: `Fresh retail in Indonesia: market research and simulation · ${IDN}`,
  market: `Market size, channels and store formats · ${IDN}`,
  calendar: `Demand calendar: Ramadan, Lebaran, holidays · ${IDN}`,
  prices: `Food prices and regional spread · ${IDN}`,
  simulation: `Ordering simulation on Indonesian dates and prices · ${IDN}`,
  pilot: `A first pilot: plan and how ROI is measured · ${IDN}`,
  sources: `Sources, licences and what was dropped · ${IDN}`,
};
const INDO_BIZ_TITLES: Record<IndoRouteName, string> = {
  overview: `Fresh retail in Indonesia · ${IDN}`,
  market: `The market · ${IDN}`,
  calendar: `When demand moves · ${IDN}`,
  prices: `Prices · ${IDN}`,
  simulation: `What ordering would do · ${IDN}`,
  pilot: `A first pilot · ${IDN}`,
  sources: `Sources · ${IDN}`,
};

export const APPS: Record<AppId, AppDef> = {
  demo: {
    id: "demo",
    brand: "freshorder",
    tagline: NAME,
    brandLabel: `${NAME}, overview`,
    groups: [
      { label: "Store ops", biz: "Plan", items: [
        { route: "overview", icon: "overview", label: "Overview", biz: "Summary" },
        { route: "orders", icon: "orders", label: "Orders", biz: "Tomorrow's order" },
        { route: "forecast", icon: "forecast", label: "Forecast", biz: "Demand outlook" },
      ] },
      { label: "Evidence", biz: "Proof", items: [
        { route: "audit", icon: "audit", label: "Data audit", biz: "Hidden lost sales" },
        { route: "replay", icon: "replay", label: "Replay", biz: "What-if results" },
        { route: "stock", icon: "stock", label: "Stock", biz: "Stock accuracy" },
        { route: "context", icon: "context", label: "Demand drivers", biz: "What moves demand" },
        { route: "local", icon: "local", label: "Calendar & city", biz: "Local calendar & climate" },
      ] },
      { label: "Hand-over", items: [
        { route: "report", icon: "report", label: "Report" },
        { route: "database", icon: "database", label: "Database" },
        { route: "downloads", icon: "downloads", label: "Downloads" },
      ] },
    ],
    foot: {
      text: "FreshRetailNet-50K, public data (CC BY 4.0), shown as the client's extract. Units are the dataset's normalised quantity ×10.",
      biz: "Public sample data (FreshRetailNet-50K, CC BY 4.0), shown as the client's extract. Quantities are in units of product.",
    },
    other: { id: "indo", title: "Indonesia market analysis", sub: "The same method on a new market" },
    titles: DEMO_TITLES,
    bizTitles: DEMO_BIZ_TITLES,
  },
  indo: {
    id: "indo",
    brand: "freshorder · Indonesia",
    tagline: "Fresh retail in Indonesia — market research and simulation",
    brandLabel: "freshorder Indonesia, overview",
    groups: [
      { label: "Start", items: [{ route: "overview", icon: "overview", label: "Overview" }] },
      { label: "Market", items: [
        { route: "market", icon: "store", label: "Market", biz: "The market" },
        { route: "calendar", icon: "calendar", label: "Calendar", biz: "When demand moves" },
        { route: "prices", icon: "tag", label: "Prices" },
      ] },
      { label: "Ordering", items: [
        { route: "simulation", icon: "flask", label: "Simulation", biz: "What ordering would do" },
        { route: "pilot", icon: "check", label: "Pilot", biz: "A first pilot" },
      ] },
      { label: "Evidence", items: [{ route: "sources", icon: "clip", label: "Sources" }] },
    ],
    foot: { text: "Sourced market facts, the official calendar and public prices. Ordering results are simulated on assumed demand; there is no Indonesian sales data." },
    other: { id: "demo", title: "Ordering demo", sub: "Real store data from China" },
    welcome: {
      title: "Indonesia assistant",
      intro: "Ask about the market, the Ramadan and Lebaran calendar, prices, the simulation or a first pilot. Answers say whether a number is a sourced fact, a simulation result or an assumption.",
      questions: INDONESIA_QUESTIONS,
    },
    titles: INDO_TITLES,
    bizTitles: INDO_BIZ_TITLES,
  },
};
