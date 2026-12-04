/**
 * API response shapes for the Fresh Ordering Console. FROZEN CONTRACT (Step 0): mirrors docs/api-contract.md and
 * pipeline/sql/schema.sql. Fixtures for every endpoint live in webapp/viewer/fixtures/api/*.json.
 *
 * Units: quantities are "units" = the dataset's normalised sale_amount x 10. Money is a formula in the same units
 * (price 1.0, cost 0.70 per unit) unless a field says "currency" (then scaled by MoneyAssumptions.price_per_unit_currency).
 * Fields ending in _pct are 0-100, _pp are percentage points, _share are 0-1. Demand is recovered demand (a model).
 */

/* Shared */

/** [low, point, high] of a 95% paired bootstrap interval. */
export type CI3 = [number, number, number];

export type Tab = "overview" | "audit" | "forecast" | "orders" | "replay" | "stock" | "context" | "local" | "database" | "downloads" | "report";

export type PolicyId = "a" | "a2" | "b" | "c1" | "c0" | "c" | "d" | "o" | "a_matched" | "b_matched";
export type PolicyKind = "baseline" | "model" | "oracle" | "matched";
export type SbClass = "smooth" | "erratic" | "lumpy" | "intermittent";
export type ForecastModel = "lgbm_conf" | "ma7_rec" | "lgbm_raw";

/** The 19 quantile levels 0.05..0.95 used by every q / dh_q / dw_q array. */
export type Levels = number[];

export interface Today {
  day: number; // 80
  dt: string; // "2024-06-16"
}

/** Where the data came from. Public data, presented as the client's extract but always labelled public. */
export interface DataProvenance {
  dataset: string; // "Dingdong-Inc/FreshRetailNet-50K"
  revision: string;
  license: string; // "cc-by-4.0"
  public: true;
  city_id: number;
  store_ids: number[];
  n_series: number;
  n_series_days: number;
  n_days: number;
  first_date: string;
  last_date: string;
}

/** Assumptions behind any currency figure. The UI shows these next to every money number. */
export interface MoneyAssumptions {
  price_per_unit_currency: number; // 2.0
  unit_cost_share_of_price: number; // 0.7
  unit_scale: number; // 10
  counted_days: number; // 38
  stores: number;
  skus_per_store: number;
  note: string;
}

export interface PolicyMetrics {
  policy: PolicyId;
  label: string;
  kind: PolicyKind;
  waste_pct: number;
  lost_sales_pct: number;
  fill_rate_pct: number;
  gross_margin: number;
  gross_margin_pct_of_sales: number;
  profit_after_switch_penalty: number;
  units_sold: number;
  units_wasted: number;
  /** Matched policies only: the tuned parameter and what it means. */
  parameter: number | null;
  parameter_meaning: string | null;
}

/** One paired-bootstrap comparison, e.g. d vs a_matched. Each value is [low, point, high]. */
export interface Comparison {
  profit_after_penalty_pct: CI3;
  waste_pp: CI3;
  fill_rate_pp: CI3;
  gross_margin_pct: CI3;
}
export type ComparisonKey = "d_vs_a_matched" | "d_vs_b_matched" | "d_vs_a" | "d_vs_b" | "d_vs_c1" | "d_vs_c" | "d_vs_oracle";

export interface SeriesRow {
  series_id: number;
  label: string; // "S18 · SKU 4 · cat 29/78"
  store_id: number;
  product_id: number;
  cat1: number;
  cat2: number;
  cat3: number;
  mean_sales: number;
  mean_demand: number;
  adi: number;
  cv2: number;
  sb_class: SbClass;
  oos_day_share: number;
}

/* GET /api/health */
export interface Health {
  ok: boolean;
  db: boolean;
  model: string | null;
}

/* GET /api/overview */
export interface FrontierPoint {
  level: number;
  waste_pct: number;
  fill_rate_pct: number;
  profit_after_penalty: number;
}
export interface FrontierCurve {
  curve: "b_normal" | "c_sorted" | "d_conf";
  label: string;
  points: FrontierPoint[];
}
export interface RoiGain {
  gross_margin_gain: number; // currency per store per year
  profit_after_penalty_gain: number; // currency per store per year
  waste_units_avoided: number; // units per store per year
}
export interface Overview {
  today: Today;
  provenance: DataProvenance;
  assumptions: MoneyAssumptions;
  /** Policy d (the recommended one) at the replay's counted days. */
  headline: PolicyMetrics;
  /** a_matched / b_matched: baselines tuned to d's fill rate, the fair comparison. */
  matched: PolicyMetrics[];
  comparisons: Record<ComparisonKey, Comparison>;
  frontier: FrontierCurve[];
  roi: { per_store_per_year: Record<"d_vs_a" | "d_vs_b" | "d_vs_a_matched" | "d_vs_b_matched", RoiGain> };
}

/* GET /api/audit?store_id= */
export interface StockoutHeatmap {
  store_id: number;
  /** share of the store's series out of stock, [day][hour], day 0..96, hour 0..23 */
  oos_share: number[][];
}
export interface MissingField {
  item: string; // "unit cost", "case pack", ...
  in_data: boolean;
  how_handled: string;
}
export interface Audit {
  provenance: DataProvenance;
  /** results/audit/metrics.json, verbatim. */
  metrics: Record<string, unknown> & {
    n_series: number;
    n_rows: number;
    stockout: Record<string, number>;
    censoring: { mean_sale_oos_days_vs_clean_days: number; share_of_sales_on_days_with_any_oos: number; note: string } & Record<string, unknown>;
    zeros: Record<string, number>;
    intermittency: { classes: Record<SbClass, number> } & Record<string, unknown>;
  };
  /** results/uncensor/metrics.json "synthetic_check.censored_cases" and "real_data", verbatim. */
  uncensor: {
    n_cases: number;
    censored_cases: Record<"naive" | "pooled_profile" | "series_profile", { wape: number; bias: number }>;
    real_data: Record<string, number | number[]>;
  };
  missing: MissingField[];
  heatmaps: StockoutHeatmap[];
}

/* GET /api/stores */
export interface StoreRow {
  store_id: number;
  label: string; // "S18"
  city_id: number;
  n_series: number;
  /** replay_summary scope = this store, policy d */
  kpis: { policy: "d"; fill_rate_pct: number; waste_pct: number; profit_after_switch_penalty: number } | null;
}

/* GET /api/series?store_id&cat&sort&limit&offset */
export interface SeriesList {
  total: number;
  limit: number;
  offset: number;
  items: SeriesRow[];
}

/* GET /api/series/{id}/days?from&to&hours */
export interface SeriesDay {
  day: number;
  dt: string;
  sales: number;
  demand: number;
  demand_pooled: number | null;
  share_in: number | null;
  oos_hours: number;
  low_conf: boolean;
  discount: number | null;
  holiday: boolean;
  activity: boolean;
  /** Weather of the store's day, from the extract. */
  precpt: number | null;
  avg_temperature: number | null;
  avg_humidity: number | null;
  avg_wind_level: number | null;
  /** 24 values when hours=true, else null */
  hours_sale: number[] | null;
  hours_oos: number[] | null;
}
export interface SeriesDays {
  series: SeriesRow;
  days: SeriesDay[];
}

/* GET /api/series/{id}/forecast?model&horizon */
export interface ForecastPoint {
  origin: number;
  /** last day of the target window: origin + horizon */
  target_day: number;
  target_dt: string;
  y: number | null; // recovered demand
  y_obs: number | null; // observed sales
  clean: boolean | null;
  q: number[]; // 19, aligned with levels
}
export interface SeriesForecast {
  series: SeriesRow;
  model: ForecastModel;
  horizon: number;
  levels: Levels;
  scored_origins: [number, number]; // [54, 95]
  points: ForecastPoint[];
  /** this series, scored origins only: share of y inside [q10, q90] */
  coverage_80: number | null;
  /** all series, from results/forecast/metrics.json all_days[model].coverage_80 */
  coverage_80_all: number | null;
  /** an origin where lgbm_raw quantiles cross, raw vs sorted (null if none for this series) */
  crossing_example: { origin: number; raw: number[]; sorted: number[] } | null;
}

/* GET /api/orders?origin&store_id&sort&limit */
export interface OrderRow {
  series_id: number;
  label: string;
  store_id: number;
  cat1: number;
  ip: number;
  median_demand: number | null;
  order_units: number;
  packs: number;
  cap_binds: boolean;
  expected_profit: number;
}
export interface OrderTotals {
  n_series: number;
  total_units_ordered: number;
  total_packs: number;
  expected_profit: number;
  series_capped_share: number;
  series_zero_order_share: number;
}
export interface OrderEconomics {
  price: number;
  cost: number;
  salvage: number;
  switch_prob: number;
  underage_cost: number;
  overage_cost: number;
  single_period_critical_ratio: number;
  pack_units: number;
  shelf_capacity_days: number;
  shelf_life_days: number;
  lead_time_days: number;
  review_period_days: number;
}
export interface Orders {
  origin: number;
  dt: string;
  economics: OrderEconomics;
  totals: OrderTotals;
  items: OrderRow[];
}

/* GET /api/orders/{series_id}?origin */
export interface PackNeighbour {
  units: number;
  packs: number;
  expected_profit: number;
  chosen: boolean;
}
export interface OrderExplanation {
  series: SeriesRow;
  origin: number;
  dt: string;
  ip: number;
  median_demand: number | null;
  cu: number;
  co: number;
  critical_ratio: number;
  levels: Levels;
  dh_q: number[] | null;
  dw_q: number[] | null;
  q_cont: number | null;
  q_cont_capped: number | null;
  cap: number | null;
  cap_binds: boolean;
  pack: number;
  neighbours: PackNeighbour[]; // lower then upper; one marked chosen
  order_units: number;
  packs: number;
  expected_profit: number;
  reason: string;
  curve: { units: number[]; expected_profit: number[] } | null;
}

/* GET /api/replay/summary?scope */
export interface ReplaySummary {
  scope: string; // "all" or a store id
  counted_days: number;
  day_range: [number, number];
  policies: PolicyMetrics[];
  /** scope "all" only (paired bootstrap over series); {} otherwise */
  comparisons: Partial<Record<ComparisonKey, Comparison>>;
}

/* GET /api/replay/series/{id}?policies=b_matched,d */
export interface ReplayDay {
  day: number;
  dt: string;
  delivered: number;
  sold: number;
  wasted: number;
  lost: number;
  demand: number; // recovered demand, a model
  on_hand_end: number;
}
export interface ReplayTotals {
  delivered: number;
  sold: number;
  wasted: number;
  lost: number;
  demand: number;
  fill_rate_pct: number;
  waste_pct: number;
}
export interface ReplaySeries {
  series: SeriesRow;
  policies: { policy: PolicyId; label: string; days: ReplayDay[]; totals: ReplayTotals }[];
}

/* GET /api/sensitivity */
export interface SensitivityRow {
  case: string;
  kind: "one_factor" | "grid";
  policy: "a" | "b" | "c1" | "d";
  margin: number | null;
  shelf_life: number | null;
  waste_pct: number;
  lost_sales_pct: number;
  fill_rate_pct: number;
  gross_margin: number;
  gross_margin_pct_of_sales: number;
  profit_after_switch_penalty: number;
  units_sold: number;
  units_wasted: number;
}
export interface Sensitivity {
  base: { margin: number; shelf_life: number; lead: number; review: number; pack: number };
  rows: SensitivityRow[];
}

/* GET /api/stock?series_id= */
export interface StockMode {
  mode: "truth" | "book" | "book_reset" | "hmm";
  label: string;
  waste_pct: number;
  lost_sales_pct: number;
  fill_rate_pct: number;
  gross_margin: number;
  gross_margin_pct_of_sales: number;
  profit_after_switch_penalty: number;
  units_sold: number;
  units_wasted: number;
  stock_mae_units: number;
}
export interface StockTracePoint {
  day: number;
  true_stock: number;
  book_stock: number;
  filtered_stock: number;
  counted_stock: number | null;
  loss_units: number | null;
}
export interface Stock {
  synthetic: true;
  banner: string;
  policy: string;
  /** results/stock_hmm/metrics.json "corruption", verbatim */
  corruption: Record<string, number | boolean>;
  modes: StockMode[];
  series_ids: number[]; // series with a trace
  trace: { series: SeriesRow; points: StockTracePoint[] } | null;
}

/* GET /api/pilot */
export interface PilotMetric {
  metric: string;
  unit: "pct" | "pp" | "units";
  pilot_pre: number | null;
  pilot_post: number | null;
  control_pre: number | null;
  control_post: number | null;
  did: number | null;
  did_ci_lo: number | null;
  did_ci_hi: number | null;
  true_effect: number | null;
  note: string | null;
}
export interface Pilot {
  available: boolean;
  simulated: true;
  design: {
    pilot_stores: number[];
    control_stores: number[];
    pilot_policy: "d";
    control_policy: "b";
    pre_days: [number, number];
    post_days: [number, number];
  } | null;
  rows: PilotMetric[];
  note: string;
}

/* GET /api/context?group  (results/context/metrics.json + table context_effects) */

export type ContextKind = "calendar" | "weather" | "promotion";
/** Change in recovered demand against the item's own non-promotion baseline (7 days either side), in %. */
export interface ContextEffect {
  group: string; // "all" or "cat_<first_category_id>"
  factor: string; // dow_sat, dow_sun, weekday_public_holiday, rain_moderate, rain_heavy, temp_colder, temp_warmer, promotion, "discount 0-10%", ...
  kind: ContextKind;
  label: string;
  n_series: number;
  shift_pct: number;
  ci95_pct: [number, number];
  ci_includes_zero: boolean;
  model: "A" | "B";
  ci_over: string;
  /** Robustness on in-stock days only (no recovered demand); group "all" only. */
  in_stock: { shift_pct: number; ci95_pct: [number, number] } | null;
}
/** Forecast scores as shares (0-1); deltas are with-weather minus without, in share units (x100 = points). */
export interface ForecastScores {
  wape_p50: number;
  crps_scaled: number;
  coverage_80: number;
  coverage_90: number;
}
export interface WeatherForecastRow {
  horizon: 1 | 3;
  variant: "weather_lag" | "weather_actual";
  model: "lgbm_conf";
  base: ForecastScores;
  with_weather: ForecastScores;
  delta: ForecastScores;
  delta_ci95_days: Record<keyof ForecastScores, [number, number]>;
  delta_ci95_series: Record<keyof ForecastScores, [number, number]>;
}
export interface WeatherReplayKpis {
  waste_pct: number;
  fill_rate_pct: number;
  lost_sales_pct: number;
  gross_margin: number;
  profit_after_switch_penalty: number;
}
export interface WeatherReplayRow {
  variant: "weather_lag" | "weather_actual";
  policy: "d" | "d_matched";
  waste_pp: number;
  fill_rate_pp: number;
  profit_after_penalty_pct: number;
  ci95: { waste_pp: [number, number]; fill_rate_pp: [number, number]; profit_after_penalty_pct: [number, number] };
  kpis: WeatherReplayKpis;
}
export interface Context {
  available: boolean;
  note: string;
  facts: Record<string, unknown> & { first_date?: string; last_date?: string; n_days?: number; n_series?: number; weekday_public_holidays?: string[]; heavy_rain_dates?: string[]; corr_daily_temperature_vs_day_index?: number; lag1_autocorr_daily_rain?: number };
  groups: { group: string; n_series: number; n_series_days: number }[];
  effects: ContextEffect[];
  weather_columns?: string[];
  forecast: WeatherForecastRow[];
  replay: {
    target_fill_rate_pct: number;
    policy: string;
    matched: string;
    base: { d: WeatherReplayKpis; d_matched: WeatherReplayKpis };
    rows: WeatherReplayRow[];
  } | null;
  /** Largest change from refitting the no-weather model with other random seeds (share units). */
  seed_noise_max_abs: Partial<ForecastScores>;
  /** The no-weather rerun equals results/forecast/metrics.json exactly. */
  base_reproduces: boolean | null;
  takeaways: string[];
}

/* GET /api/local  (results/local/metrics.json + tables local_days, city_match, city_weather) */

export type OfficialDay = "workday" | "weekend" | "public_holiday" | "makeup_workday";
export interface LocalDay {
  dt: string;
  day: number;
  weekday: string; // Mon..Sun
  official: OfficialDay;
  events: string[];
  holiday_flag: boolean;
  flag_agrees: boolean;
  /** Recovered demand / its normal-weekday baseline (1.0 = a normal weekday). */
  demand_index: number;
  demand_index_in_stock: number;
}
export interface LocalCalendarEntry {
  kind: string; // public_holiday | makeup_workday | commerce | school | social | climate ...
  name: string;
  start: string;
  end: string;
  verified: string; // yes | computed | [verify] ...
  source: string;
  source_url: string | null;
  note: string | null;
}
/** Demand of a day class vs normal weekdays, in % (CIs as [lo, hi] in %). */
export interface LocalClass {
  key: string; // normal_weekday, normal_saturday, ..., or a calendar entry name
  n_days: number;
  shift_pct: number;
  ci95_series_pct: [number, number];
  ci95_blocks_pct: [number, number] | null;
  in_stock_shift_pct: number | null;
  in_stock_ci95_pct: [number, number] | null;
}
export interface CityMatchRow {
  city: string;
  region: string;
  role: "operating" | "exited";
  latitude: number;
  longitude: number;
  daily_rank: number;
  daily_score: number;
  daily_temp_r: number;
  daily_precip_spearman: number;
  daily_humidity_r: number;
  daily_first_share: number; // 0-1
  weekly_rank: number;
  weekly_score: number;
  weekly_first_share: number; // 0-1
  sources: string;
}
export interface CityScale {
  best: string;
  region_of_best: string;
  bootstrap_share_top_first: number; // 0-1
  bootstrap_share_region_first: number; // 0-1
}
export interface WeatherPoint {
  dt: string;
  temperature: number | null;
  precipitation: number | null;
  humidity: number | null;
}
export interface Local {
  available: boolean;
  note: string;
  scope: string | null;
  calendar: LocalCalendarEntry[];
  days: LocalDay[];
  flag: {
    n_days: number;
    n_agree: number;
    by_official_type: Record<OfficialDay, { n_days: number; n_flagged: number }>;
    disagreements: { date: string; weekday: string; official: string; holiday_flag: number; error: string }[];
    all_cities_share_one_flag: boolean;
  } | null;
  classes: LocalClass[];
  city: {
    verdict: string;
    n_boot: number;
    separation_threshold: number;
    store_share: { city0_stores: number; all_stores: number };
    daily: CityScale;
    weekly: CityScale;
    best_score_by_region: { daily: Record<string, number>; weekly: Record<string, number> };
    plum_rain: Record<string, unknown> & { official_onset_shanghai?: string };
    weather_check: Record<string, unknown>;
    lag1_autocorr_open_meteo: Record<string, number>;
    ranking: CityMatchRow[];
  } | null;
  weather: { attribution: string; series: { city: string; source: "dataset" | "open_meteo" | null; points: WeatherPoint[] }[] } | null;
  takeaways: string[];
}

/* GET /api/brief?store_id */
export interface Brief {
  markdown: string;
}

/* Agent: POST /api/agent/chat */

export type AgentAction = {
  type: "navigate";
  /** The app the page belongs to; an action without it (an older server) is a demo page. */
  app?: "demo" | "indo";
  /** A demo tab (`Tab`) or, for `app: "indo"`, an Indonesia page (`IndoRouteName`). */
  tab: string;
  series_id?: number | null;
  policy?: PolicyId | null;
  store_id?: number | null;
};

export interface AgentChart {
  type: "bar" | "line";
  title?: string;
  x: (string | number)[];
  series: { name: string; y: (number | null)[] }[];
}

export interface AgentTable {
  title?: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

export interface AgentToolCall {
  name: string;
  args?: unknown;
}

export interface AgentResponse {
  answer: string;
  actions: AgentAction[];
  charts: AgentChart[];
  tables: AgentTable[];
  tool_calls: AgentToolCall[];
  /** Present and true when the answer came from the server's answer cache instead of a live model call. */
  cached?: boolean;
}

/* Auth: GET /api/auth/status, POST /api/auth/login|logout */
export interface AuthState {
  enabled: boolean;
  authenticated: boolean;
}

/* Database explorer (copied from s2change, geometry dropped) */

interface DbColumn {
  name: string;
  type: string;
}
interface DbLink {
  column: string;
  ref_table: string;
  ref_column: string;
  /** A real FOREIGN KEY constraint; false for a logical link (same key, not enforced). */
  enforced: boolean;
}
export interface DbTable {
  table: string;
  description: string;
  rows: number;
  primary_key: string[];
  links: DbLink[];
  columns: DbColumn[];
}
/** GET /api/db/tables/{table}: one page of rows, in column order. */
export interface DbPage {
  table: string;
  columns: DbColumn[];
  rows: unknown[][];
  total: number;
  page: number;
  pages: number;
  size: number;
  sort: string | null;
  desc: boolean;
  elapsed_ms: number;
}
export interface DbConnection {
  postgres: string;
  host: string;
  port: number;
  database: string;
  user: string;
  uri_masked: string;
}

/** Error body of every non-2xx response. */
export interface ApiErrorBody {
  detail: string;
}
