-- freshorder: tables for the Fresh Ordering Console, plus the read-only role fresh_reader for the API and the agent.
-- FROZEN CONTRACT (Step 0). Change only by agreement: the loader (WP1), the API (WP2) and the viewer types depend on it.
-- Idempotent: safe to apply any number of times (CREATE ... IF NOT EXISTS, guarded DO blocks, re-runnable grants).
-- Plain PostgreSQL 16+ (no extensions). The loader (`freshops load`) applies this file, then sets the reader password.
--
-- Conventions
--   * Quantities are in "units" = the dataset's normalised sale_amount x 10 (fresh_core.UNIT_SCALE), the unit every
--     results/*/metrics.json and results/order/orders.csv already uses. Money is in the same formula units
--     (price 1.0, cost 0.70 per unit unless a row says otherwise); currency figures are computed by the API from
--     roi assumptions, never stored as facts.
--   * day = 0-based day index; day 0 = 2024-03-28, day 96 = 2024-07-02. "Today" in the console is day 80 (2024-06-16).
--   * Percentages end in _pct and are 0-100; shares end in _share and are 0-1.
--   * Demand columns are RECOVERED demand (a model, uncensor.py), never "actual demand".
--   * Source: FreshRetailNet-50K (public, CC BY 4.0), city 0, stores 18/182/235/263, 647 series, 97 days.
--   * No product names exist in the data. series.label is "S18 · SKU 1234 · cat 29/78" (store, product_id, cat1/cat2).

-- Stores ----------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stores (
    store_id     integer PRIMARY KEY,
    city_id      integer NOT NULL,
    label        text    NOT NULL,                    -- 'S18'
    n_series     integer NOT NULL
);

-- Series (one store x product) ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS series (
    series_id      integer PRIMARY KEY,               -- same id as the scripts (subset.parquet series_id)
    store_id       integer NOT NULL REFERENCES stores (store_id),
    product_id     integer NOT NULL,
    cat1           integer NOT NULL,                  -- first_category_id
    cat2           integer NOT NULL,                  -- second_category_id
    cat3           integer NOT NULL,                  -- third_category_id
    label          text    NOT NULL,                  -- 'S18 · SKU 4 · cat 29/78'
    mean_sales     real,                              -- units/day, observed sales, all 97 days
    mean_demand    real,                              -- units/day, recovered demand, all 97 days
    adi            real,                              -- average inter-demand interval (Syntetos-Boylan)
    cv2            real,                              -- squared coefficient of variation of non-zero sales
    sb_class       text CHECK (sb_class IN ('smooth', 'erratic', 'lumpy', 'intermittent')),
    oos_day_share  real                               -- share of days with any out-of-stock hour in 06-22
);
CREATE INDEX IF NOT EXISTS series_store_idx ON series (store_id);
CREATE INDEX IF NOT EXISTS series_cat1_idx ON series (cat1);

-- Series-days (62,759 rows) ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS series_days (
    series_id      integer  NOT NULL REFERENCES series (series_id),
    day            smallint NOT NULL,
    dt             date     NOT NULL,
    sales          real     NOT NULL,                 -- observed sales, units
    demand         real     NOT NULL,                 -- recovered demand (series profile), units
    demand_pooled  real,                              -- recovered demand (pooled profile), units
    share_in       real,                              -- expected share of the day's demand in in-stock hours, 0-1
    oos_hours      smallint NOT NULL,                 -- out-of-stock hours in 06-22 (stock_hour6_22_cnt)
    low_conf       boolean  NOT NULL DEFAULT false,   -- share_in below the uncensoring min_share (0.25)
    discount       real,                              -- price ratio, 1.0 = no discount
    holiday        boolean  NOT NULL DEFAULT false,
    activity       boolean  NOT NULL DEFAULT false,   -- promotion flag
    precpt           real,                            -- weather of the store's day, from the extract: precipitation
    avg_temperature  real,                            -- degrees Celsius
    avg_humidity     real,                            -- percent
    avg_wind_level   real,                            -- wind level
    hours_sale     real[],                            -- 24 hourly sales, units, hour 0..23
    hours_oos      smallint[],                        -- 24 hourly flags, 1 = out of stock, hour 0..23
    PRIMARY KEY (series_id, day)
);
-- Weather columns were added after the first release: bring older databases up to date (no-op on a fresh one).
ALTER TABLE series_days ADD COLUMN IF NOT EXISTS precpt real;
ALTER TABLE series_days ADD COLUMN IF NOT EXISTS avg_temperature real;
ALTER TABLE series_days ADD COLUMN IF NOT EXISTS avg_humidity real;
ALTER TABLE series_days ADD COLUMN IF NOT EXISTS avg_wind_level real;
CREATE INDEX IF NOT EXISTS series_days_day_idx ON series_days (day);

-- Forecasts (lgbm_conf h1..5, ma7_rec h1, lgbm_raw h1 for the crossing example) ----------------------------------
CREATE TABLE IF NOT EXISTS forecasts (
    model      text     NOT NULL,                     -- 'lgbm_conf' | 'ma7_rec' | 'lgbm_raw' (npz Q_<model>)
    horizon    smallint NOT NULL,                     -- h days; the target is the sum of the h days after origin
    series_id  integer  NOT NULL REFERENCES series (series_id),
    origin     smallint NOT NULL,                     -- decision at the end of this day index
    y          real,                                  -- target: recovered demand, units
    y_obs      real,                                  -- observed sales over the same days, units
    clean      boolean,                               -- target days had no stockout hour
    q          real[]   NOT NULL,                     -- 19 quantiles, levels 0.05, 0.10, ..., 0.95, units
    PRIMARY KEY (model, horizon, series_id, origin)
);
CREATE INDEX IF NOT EXISTS forecasts_series_idx ON forecasts (series_id, model, horizon);

-- Orders (order.py --export-explain), one row per series and decision day ----------------------------------------
CREATE TABLE IF NOT EXISTS orders (
    origin           smallint NOT NULL,               -- 80 = "today"
    series_id        integer  NOT NULL REFERENCES series (series_id),
    ip               real     NOT NULL,               -- inventory position, units
    median_demand    real,                            -- p50 of demand over the protection horizon, units
    cu               real     NOT NULL,               -- underage cost per unit
    co               real     NOT NULL,               -- overage cost per unit
    critical_ratio   real     NOT NULL,               -- single-period cu / (cu + co), for reference
    dh_q             real[],                          -- 19 quantiles of demand over the protection horizon D_h, units
    dw_q             real[],                          -- 19 quantiles of demand over the selling window D_w, units
    q_cont           real,                            -- continuous optimum, no pack, no cap, units
    q_cont_capped    real,                            -- after the shelf cap, units
    cap              real,                            -- shelf cap, units (null = no cap)
    cap_binds        boolean  NOT NULL DEFAULT false,
    pack             real     NOT NULL,               -- case pack, units
    pack_lo_units    real,                            -- lower pack neighbour, units
    pack_hi_units    real,                            -- upper pack neighbour, units
    profit_lo        real,                            -- expected profit at pack_lo_units
    profit_hi        real,                            -- expected profit at pack_hi_units
    order_units      real     NOT NULL,               -- chosen order, units (matches orders.csv)
    packs            integer  NOT NULL,
    expected_profit  real     NOT NULL,               -- at the chosen order (matches orders.csv)
    curve_units      real[],                          -- expected-profit curve: order sizes, units
    curve_profit     real[],                          -- expected-profit curve: expected profit at each size
    reason           text     NOT NULL,               -- one sentence from a template, no LLM
    PRIMARY KEY (origin, series_id)
);
CREATE INDEX IF NOT EXISTS orders_series_idx ON orders (series_id);

-- Policies (simulate.py config) -----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS policies (
    policy       text PRIMARY KEY,                    -- a, a2, b, c1, c0, c, d, o, a_matched, b_matched
    label        text     NOT NULL,                   -- as in results/simulate/metrics.json
    description  text     NOT NULL,
    kind         text     NOT NULL CHECK (kind IN ('baseline', 'model', 'oracle', 'matched')),
    sort_order   smallint NOT NULL,
    params       jsonb    NOT NULL DEFAULT '{}'::jsonb
);

-- Replay ledger (simulate.py --export-ledger), counted days 55-92 -------------------------------------------------
CREATE TABLE IF NOT EXISTS replay_days (
    policy       text     NOT NULL REFERENCES policies (policy),
    series_id    integer  NOT NULL REFERENCES series (series_id),
    day          smallint NOT NULL,
    delivered    real     NOT NULL,                   -- units arriving that morning
    sold         real     NOT NULL,
    wasted       real     NOT NULL,                   -- expired at close
    lost         real     NOT NULL,                   -- recovered demand not served
    demand       real     NOT NULL,                   -- recovered demand (a model, not actual demand)
    on_hand_end  real     NOT NULL,                   -- stock after close, units
    PRIMARY KEY (policy, series_id, day)
);
CREATE INDEX IF NOT EXISTS replay_days_series_idx ON replay_days (series_id, policy);

-- Replay summary, aggregated from the ledger and checked against results/simulate/metrics.json for scope 'all' -----
CREATE TABLE IF NOT EXISTS replay_summary (
    policy                       text NOT NULL REFERENCES policies (policy),
    scope                        text NOT NULL,       -- 'all' or a store id as text ('18')
    waste_pct                    real NOT NULL,
    lost_sales_pct               real NOT NULL,
    fill_rate_pct                real NOT NULL,
    gross_margin                 real NOT NULL,
    gross_margin_pct_of_sales    real NOT NULL,
    profit_after_switch_penalty  real NOT NULL,
    units_sold                   real NOT NULL,
    units_wasted                 real NOT NULL,
    units_lost                   real,
    units_demand                 real,
    PRIMARY KEY (policy, scope)
);

-- Sensitivity (simulate metrics: one-factor cases and the margin x shelf-life grid) -------------------------------
CREATE TABLE IF NOT EXISTS sensitivity (
    "case"                       text NOT NULL,       -- 'pack 1', ... or 'margin 0.2 · shelf life 1'
    policy                       text NOT NULL,       -- a, b, c1, d
    kind                         text NOT NULL CHECK (kind IN ('one_factor', 'grid')),
    margin                       real,                -- grid only
    shelf_life                   smallint,            -- grid only
    waste_pct                    real NOT NULL,
    lost_sales_pct               real NOT NULL,
    fill_rate_pct                real NOT NULL,
    gross_margin                 real NOT NULL,
    gross_margin_pct_of_sales    real NOT NULL,
    profit_after_switch_penalty  real NOT NULL,
    units_sold                   real NOT NULL,
    units_wasted                 real NOT NULL,
    PRIMARY KEY ("case", policy)
);

-- Waste-vs-fill frontier at shelf life 3 (simulate metrics frontier_shelf_life_3) -------------------------------
CREATE TABLE IF NOT EXISTS frontier (
    curve                 text NOT NULL,              -- b_normal, c_sorted, d_conf
    level                 real NOT NULL,              -- service level / quantile level swept
    waste_pct             real NOT NULL,
    fill_rate_pct         real NOT NULL,
    profit_after_penalty  real NOT NULL,
    PRIMARY KEY (curve, level)
);

-- Stock reliability (stock_hmm.py): SYNTHETIC corruption of the book stock ---------------------------------------
CREATE TABLE IF NOT EXISTS stock_modes (
    mode                         text PRIMARY KEY,    -- truth, book, book_reset, hmm
    label                        text NOT NULL,
    waste_pct                    real NOT NULL,
    lost_sales_pct               real NOT NULL,
    fill_rate_pct                real NOT NULL,
    gross_margin                 real NOT NULL,
    gross_margin_pct_of_sales    real NOT NULL,
    profit_after_switch_penalty  real NOT NULL,
    units_sold                   real NOT NULL,
    units_wasted                 real NOT NULL,
    stock_mae_units              real NOT NULL,
    synthetic                    boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS stock_trace (
    series_id       integer  NOT NULL REFERENCES series (series_id),
    day             smallint NOT NULL,
    true_stock      real     NOT NULL,                -- simulated on-hand after close, units
    book_stock      real     NOT NULL,                -- book stock that drifts with unrecorded loss
    filtered_stock  real     NOT NULL,                -- HMM filter mean
    counted_stock   real,                             -- noisy count on count days, else null
    loss_units      real,                             -- synthetic unrecorded loss that day, else null
    PRIMARY KEY (series_id, day)
);

-- Simulated pilot readout (Nice-to-have; pipeline/freshops/pilot.py -> results/pilot/metrics.json) ----------------
CREATE TABLE IF NOT EXISTS pilot_readout (
    metric        text PRIMARY KEY,                   -- fill_rate_pct, waste_pct, profit_after_switch_penalty
    unit          text NOT NULL,                      -- 'pct' | 'pp' | 'units'
    pilot_pre     real,
    pilot_post    real,
    control_pre   real,
    control_post  real,
    did           real,                               -- (pilot_post - pilot_pre) - (control_post - control_pre)
    did_ci_lo     real,
    did_ci_hi     real,
    true_effect   real,                               -- known from the full replay, for comparison
    note          text
);

-- What moves demand (scripts/context_effects.py -> results/context/metrics.json) ----------------------------------
-- One row per (group, factor): the change in recovered demand against the series' own non-promotion baseline.
CREATE TABLE IF NOT EXISTS context_effects (
    grp                 text    NOT NULL,             -- 'all' (647 series) or 'cat_4' (first_category_id groups with >= 30 series)
    factor              text    NOT NULL,             -- dow_sat, dow_sun, weekday_public_holiday, rain_moderate, rain_heavy,
                                                      -- temp_colder, temp_warmer, promotion, 'discount 0-10%', 'discount 10-20%', 'discount >20%'
    kind                text    NOT NULL,             -- 'calendar' | 'weather' | 'promotion'
    label               text    NOT NULL,             -- plain-language name of the factor
    n_series            integer NOT NULL,
    shift_pct           double precision NOT NULL,    -- change vs the series' own baseline, % (100 x metrics shift)
    ci_lo_pct           double precision NOT NULL,    -- 95% bootstrap interval, %
    ci_hi_pct           double precision NOT NULL,
    model               text    NOT NULL,             -- 'A' day-level factors, 'B' series-level factors (same-day comparison)
    ci_over             text    NOT NULL,             -- what the bootstrap resamples: '7-day blocks of days' | 'series'
    in_stock_shift_pct  double precision,             -- robustness on in-stock days only (no recovered demand); grp 'all' only
    in_stock_ci_lo_pct  double precision,
    in_stock_ci_hi_pct  double precision,
    PRIMARY KEY (grp, factor)
);

-- Local context (scripts/local_context.py -> results/local/metrics.json) ---------------------------------------------
-- One row per day of the period: the official 2024 China calendar (State Council notice, make-up working days included)
-- against the dataset's holiday_flag, and the day's demand index against normal weekdays.
CREATE TABLE IF NOT EXISTS local_days (
    dt                     date     PRIMARY KEY,
    day                    smallint NOT NULL,         -- 0-based day index (day 0 = 2024-03-28)
    weekday                text     NOT NULL,         -- Mon..Sun
    official               text     NOT NULL,         -- workday | weekend | public_holiday | makeup_workday (调休)
    events                 text,                      -- calendar entries covering the day ('; '-joined), null on plain days
    holiday_flag           boolean  NOT NULL,         -- the dataset's holiday_flag (same for every store and city)
    flag_agrees            boolean  NOT NULL,         -- holiday_flag = (official in weekend, public_holiday)
    demand_index           double precision NOT NULL, -- recovered demand / its normal-weekday baseline (1.0 = a normal weekday)
    demand_index_in_stock  double precision NOT NULL  -- the same on observed sales, in-stock series-days only (robustness)
);

-- Daily weather, 2024-03-28..2024-07-02: dataset city 0 (mean over its stores in the raw extract) and the candidate
-- cities from the Open-Meteo archive (CC BY 4.0, context/local/weather/). The dataset's precipitation unit is unknown.
CREATE TABLE IF NOT EXISTS city_weather (
    city           text NOT NULL,                     -- 'city 0' or a candidate city
    dt             date NOT NULL,
    source         text NOT NULL,                     -- 'dataset' | 'open_meteo'
    temperature    real,                              -- degrees C (daily mean)
    precipitation  real,                              -- mm/day for open_meteo; dataset precpt, unit unknown
    humidity       real,                              -- % (daily mean)
    PRIMARY KEY (city, dt)
);

-- How well each candidate city's weather matches city 0. score = mean of temperature-anomaly r, rain Spearman and
-- humidity-anomaly r; first_share = share of 300 7-day block bootstraps in which the city ranks first.
CREATE TABLE IF NOT EXISTS city_match (
    city                   text PRIMARY KEY,
    region                 text    NOT NULL,          -- Shanghai/Jiangsu/Zhejiang, North, South coast, Southwest
    role                   text    NOT NULL,          -- 'operating' (cited Dingdong city) | 'exited' (control)
    latitude               double precision NOT NULL,
    longitude              double precision NOT NULL,
    daily_rank             smallint NOT NULL,
    daily_score            double precision NOT NULL,
    daily_temp_r           double precision NOT NULL,
    daily_precip_spearman  double precision NOT NULL,
    daily_humidity_r       double precision NOT NULL,
    daily_first_share      double precision NOT NULL, -- 0-1
    weekly_rank            smallint NOT NULL,
    weekly_score           double precision NOT NULL,
    weekly_first_share     double precision NOT NULL, -- 0-1
    sources                text    NOT NULL           -- source ids in context/local/sources.json
);

-- Provenance: every results/*/metrics.json, verbatim ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS run_metrics (
    step       text PRIMARY KEY,                      -- audit, fetch, uncensor, forecast, forecast_h2..h5, order, simulate, stock_hmm, pilot,
                                                      -- context, local, replay_by_store
    path       text        NOT NULL,                  -- 'results/audit/metrics.json'
    sha256     text        NOT NULL,
    metrics    jsonb       NOT NULL,
    loaded_at  timestamptz NOT NULL DEFAULT now()
);

-- Read-only role for the API and the agent ------------------------------------------------------------------------
-- The loader sets its password (ALTER ROLE fresh_reader PASSWORD ...) from READER_PASSWORD; the VPS holds only this URL.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'fresh_reader') THEN
        CREATE ROLE fresh_reader LOGIN;
    END IF;
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM fresh_reader;
REVOKE CREATE ON SCHEMA public FROM fresh_reader;
GRANT USAGE ON SCHEMA public TO fresh_reader;
-- Needed where CONNECT was revoked from PUBLIC (Supabase production does this).
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO fresh_reader', current_database()); END $$;
GRANT SELECT ON stores, series, series_days, forecasts, orders, policies, replay_days, replay_summary, sensitivity,
    frontier, stock_modes, stock_trace, pilot_readout, context_effects, local_days, city_weather, city_match,
    run_metrics TO fresh_reader;
ALTER ROLE fresh_reader SET statement_timeout = '5s';
ALTER ROLE fresh_reader SET default_transaction_read_only = on;

-- Supabase only (no-op on plain Postgres): keep the auto-generated REST API roles away from these tables.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON stores, series, series_days, forecasts, orders, policies, replay_days, replay_summary, sensitivity,
            frontier, stock_modes, stock_trace, pilot_readout, context_effects, local_days, city_weather, city_match,
    run_metrics FROM anon, authenticated;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    END IF;
END
$$;
