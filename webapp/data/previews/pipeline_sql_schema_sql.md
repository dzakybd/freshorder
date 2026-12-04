```sql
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
```
… 179 more lines in the file
