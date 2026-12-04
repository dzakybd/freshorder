```sql
-- Example queries for the Fresh Ordering Console database (schema: pipeline/sql/schema.sql, filled by `freshops load`).
-- Data: FreshRetailNet-50K (public, CC BY 4.0), the client's extract: city 0, 4 stores, 647 series, days 0-96.
-- Units are the dataset's normalised quantity x 10; money is in formula units (price 1.0, cost 0.70 per unit).
-- Demand columns are RECOVERED demand (a model), never actual demand.
--
--   psql "$DATABASE_URL" -f pipeline/sql/queries.sql
--
-- Block format (read by the API's database explorer): "-- N. Title", comment lines = description, SQL ending with ";".
-- All queries are read-only and run as fresh_reader.

-- 1. Policies at a glance
-- Every replayed policy over the counted days 55-92, all stores. Compare d with a_matched and b_matched: same fill rate.
SELECT p.policy, p.label, p.kind,
       round(s.fill_rate_pct::numeric, 2)               AS fill_rate_pct,
       round(s.waste_pct::numeric, 2)                   AS waste_pct,
       round(s.profit_after_switch_penalty::numeric, 0) AS profit_after_penalty
FROM replay_summary s JOIN policies p USING (policy)
WHERE s.scope = 'all'
ORDER BY p.sort_order;

-- 2. Re-aggregate the ledger
-- The replay ledger summed in SQL; matches results/simulate/metrics.json (double-precision sums).
SELECT policy,
       round((100 * sum(wasted::float8) / (sum(sold::float8) + sum(wasted::float8)))::numeric, 3) AS waste_pct,
       round((100 * sum(sold::float8) / sum(demand::float8))::numeric, 3)                         AS fill_rate_pct
FROM replay_days
GROUP BY policy
ORDER BY policy;

-- 3. Policy d per store
-- The same KPIs per store (scope = store id).
SELECT scope AS store_id, round(fill_rate_pct::numeric, 2) AS fill_rate_pct, round(waste_pct::numeric, 2) AS waste_pct,
       round(profit_after_switch_penalty::numeric, 0) AS profit_after_penalty
FROM replay_summary
WHERE policy = 'd' AND scope <> 'all'
ORDER BY scope;

-- 4. Tomorrow's largest orders
-- Orders decided at the end of day 80 ("today"), largest first, with the template reason.
SELECT s.label, o.order_units, o.packs, round(o.expected_profit::numeric, 3) AS expected_profit, o.cap_binds, o.reason
FROM orders o JOIN series s USING (series_id)
WHERE o.origin = 80
ORDER BY o.order_units DESC
LIMIT 20;

-- 5. Where the shelf cap binds
-- Series whose continuous optimum is cut by the shelf cap (2 days of mean demand), per store.
SELECT s.store_id, count(*) FILTER (WHERE o.cap_binds) AS cap_binds, count(*) AS series,
       round(100.0 * count(*) FILTER (WHERE o.cap_binds) / count(*), 1) AS cap_binds_pct
FROM orders o JOIN series s USING (series_id)
WHERE o.origin = 80
GROUP BY s.store_id
ORDER BY s.store_id;

-- 6. The data trap: stockout days sell more
-- Mean observed sales on days with and without an out-of-stock hour (06-22). Busy days run out.
SELECT oos_hours > 0 AS had_stockout, count(*) AS series_days, round(avg(sales)::numeric, 2) AS mean_sales_units,
       round(avg(demand)::numeric, 2) AS mean_recovered_demand_units
FROM series_days
GROUP BY 1
ORDER BY 1;

-- 7. Most censored series
-- Series with the highest share of days with a stockout hour, and how much demand the uncensoring adds.
SELECT label, round(oos_day_share::numeric, 3) AS oos_day_share, round(mean_sales::numeric, 1) AS mean_sales,
       round(mean_demand::numeric, 1) AS mean_recovered_demand, sb_class
FROM series
ORDER BY oos_day_share DESC
LIMIT 20;

-- 8. Forecast fan for one series
-- Conformal LightGBM, 1 day ahead: p10 / p50 / p90 against recovered demand and observed sales.
SELECT origin, round(q[2]::numeric, 1) AS p10, round(q[10]::numeric, 1) AS p50, round(q[18]::numeric, 1) AS p90,
       round(y::numeric, 1) AS recovered_demand, round(y_obs::numeric, 1) AS observed_sales
FROM forecasts
WHERE model = 'lgbm_conf' AND horizon = 1 AND series_id = 0
ORDER BY origin;

-- 9. Day-by-day replay of one series
-- Policy d against b_matched on the same recovered demand.
SELECT day, policy, delivered, round(sold::numeric, 1) AS sold, round(wasted::numeric, 1) AS wasted,
       round(lost::numeric, 1) AS lost, round(on_hand_end::numeric, 1) AS on_hand_end
FROM replay_days
WHERE series_id = 0 AND policy IN ('d', 'b_matched')
ORDER BY day, policy;

-- 10. Stock reliability (SYNTHETIC)
-- What a drifting book stock costs when orders use it. The corruption is simulated, not observed.
SELECT mode, label, round(fill_rate_pct::numeric, 2) AS fill_rate_pct, round(waste_pct::numeric, 2) AS waste_pct,
       round(profit_after_switch_penalty::numeric, 0) AS profit_after_penalty, round(stock_mae_units::numeric, 2) AS stock_mae_units
FROM stock_modes
ORDER BY profit_after_switch_penalty DESC;

-- 11. Simulated pilot readout
-- Difference-in-differences, 2 pilot vs 2 control stores, against the true effect known from the replay. Not evidence.
SELECT metric, unit, round(did::numeric, 3) AS did, round(did_ci_lo::numeric, 3) AS ci_lo, round(did_ci_hi::numeric, 3) AS ci_hi,
       round(true_effect::numeric, 3) AS true_effect
FROM pilot_readout
ORDER BY metric;

-- 12. Provenance
-- Every results/*/metrics.json, loaded verbatim with its hash.
SELECT step, path, left(sha256, 12) AS sha256_prefix, loaded_at
FROM run_metrics
ORDER BY step;
```
