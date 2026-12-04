-- Tiny seed for tests/test_api.py: a few rows per table, consistent keys, INVENTED values (tests only, never shown).
-- run_metrics is filled by the test from the real results/*/metrics.json files.
INSERT INTO stores (store_id, city_id, label, n_series) VALUES (18, 0, 'S18', 2), (182, 0, 'S182', 1);

INSERT INTO series (series_id, store_id, product_id, cat1, cat2, cat3, label, mean_sales, mean_demand, adi, cv2, sb_class, oos_day_share) VALUES
 (0, 18, 4, 29, 78, 82, 'S18 · SKU 4 · cat 29/78', 24.5, 31.5, 1.0, 0.5, 'erratic', 0.25),
 (1, 18, 7, 3, 10, 11, 'S18 · SKU 7 · cat 3/10', 5.5, 6.25, 1.0, 0.25, 'smooth', 0.5),
 (2, 182, 4, 29, 78, 82, 'S182 · SKU 4 · cat 29/78', 10.0, 12.0, 1.5, 0.75, 'lumpy', 0.75);

INSERT INTO series_days (series_id, day, dt, sales, demand, demand_pooled, share_in, oos_hours, low_conf, discount, holiday, activity, precpt, avg_temperature, avg_humidity, avg_wind_level, hours_sale, hours_oos)
SELECT s, d, DATE '2024-03-28' + d, 10 + s + d, 12 + s + d, 11 + s + d, 0.75, CASE WHEN d = 1 THEN 4 ELSE 0 END, false, 1.0, false, d = 2, 2.5, 22.0, 76.0, 1.5,
       array_fill(0.5::real, ARRAY[24]),
       CASE WHEN d = 1 THEN array_cat(array_fill(0::smallint, ARRAY[18]), array_fill(1::smallint, ARRAY[6])) ELSE array_fill(0::smallint, ARRAY[24]) END
FROM generate_series(0, 2) s, generate_series(0, 96) d;

INSERT INTO forecasts (model, horizon, series_id, origin, y, y_obs, clean, q)
SELECT 'lgbm_conf', 1, 0, o, 20, 18, o <> 80, ARRAY(SELECT (10 + i)::real FROM generate_series(0, 18) i)
FROM generate_series(53, 96) o;
INSERT INTO forecasts (model, horizon, series_id, origin, y, y_obs, clean, q) VALUES
 ('lgbm_conf', 3, 0, 80, 60, 55, true, ARRAY(SELECT (30 + 2 * i)::real FROM generate_series(0, 18) i)),
 ('lgbm_raw', 1, 0, 79, 20, 18, true, ARRAY(SELECT (10 + i)::real FROM generate_series(0, 18) i)),
 ('lgbm_raw', 1, 0, 80, 20, 18, false, ARRAY[10,11,12,13,14,15,16,17,30,18,19,20,21,22,23,24,25,26,27]::real[]);

INSERT INTO orders (origin, series_id, ip, median_demand, cu, co, critical_ratio, dh_q, dw_q, q_cont, q_cont_capped, cap, cap_binds, pack,
                    pack_lo_units, pack_hi_units, profit_lo, profit_hi, order_units, packs, expected_profit, curve_units, curve_profit, reason) VALUES
 (80, 0, 12.5, 21.0, 0.48, 0.7, 0.4068, ARRAY(SELECT (10 + i)::real FROM generate_series(0, 18) i), ARRAY(SELECT (30 + 2 * i)::real FROM generate_series(0, 18) i),
  21.5, 21.5, 63.0, false, 6, 18, 24, 3.5, 3.75, 24, 4, 3.75, ARRAY[0,6,12,18,24,30]::real[], ARRAY[0,1.5,2.5,3.5,3.75,3.25]::real[],
  'Order 4 packs (24 units): test reason.'),
 (80, 1, 2.0, 5.5, 0.48, 0.7, 0.4068, NULL, NULL, 14.0, 12.0, 14.0, true, 6, 12, 12, 1.25, 1.25, 12, 2, 1.25, NULL, NULL,
  'Order 2 packs (12 units): test reason, cut to the shelf cap.'),
 (80, 2, 8.0, 12.0, 0.48, 0.7, 0.4068, NULL, NULL, 0.0, 0.0, 24.0, false, 6, 0, 6, 0.5, 0.25, 0, 0, 0.5, NULL, NULL,
  'Order nothing: test reason.');

INSERT INTO policies (policy, label, description, kind, sort_order) VALUES
 ('a', 'a  naive, historical sales', 'test', 'baseline', 1), ('a2', 'a2 naive, own sales', 'test', 'baseline', 2),
 ('b', 'b  point + 95% safety stock', 'test', 'baseline', 3), ('c1', 'c1 newsvendor, single period', 'test', 'model', 4),
 ('c0', 'c0 shelf-aware newsvendor, empirical quantiles', 'test', 'model', 5), ('c', 'c  shelf-aware newsvendor, LightGBM quantiles', 'test', 'model', 6),
 ('d', 'd  shelf-aware newsvendor, conformal quantiles', 'test', 'model', 7), ('o', 'oracle', 'test', 'oracle', 8),
 ('a_matched', 'a  naive, multiplier tuned to d''s fill rate', 'test', 'matched', 9),
 ('b_matched', 'b  safety stock, service level tuned to d''s fill rate', 'test', 'matched', 10);

INSERT INTO replay_days (policy, series_id, day, delivered, sold, wasted, lost, demand, on_hand_end) VALUES
 ('d', 0, 55, 24, 20, 0, 0, 20, 4), ('d', 0, 56, 18, 20, 2, 2, 22, 0),
 ('b_matched', 0, 55, 30, 20, 0, 0, 20, 10), ('b_matched', 0, 56, 12, 22, 4, 0, 22, 0);

INSERT INTO replay_summary (policy, scope, waste_pct, lost_sales_pct, fill_rate_pct, gross_margin, gross_margin_pct_of_sales,
                            profit_after_switch_penalty, units_sold, units_wasted, units_lost, units_demand) VALUES
 ('d', 'all', 1.0, 5.5, 94.5, 100, 29.5, 98, 400, 4, 23, 423),
 ('d', '18', 1.25, 5.0, 95.0, 60, 29.5, 59, 240, 3, 13, 253),
 ('b_matched', '18', 1.75, 5.0, 95.0, 58, 28.5, 57, 240, 4, 13, 253),
 ('d', '182', 0.75, 6.0, 94.0, 40, 29.5, 39, 160, 1, 10, 170);

INSERT INTO sensitivity ("case", policy, kind, margin, shelf_life, waste_pct, lost_sales_pct, fill_rate_pct, gross_margin,
                         gross_margin_pct_of_sales, profit_after_switch_penalty, units_sold, units_wasted) VALUES
 ('pack 1', 'd', 'one_factor', NULL, NULL, 1, 4.5, 95.5, 100, 29, 99, 400, 4),
 ('pack 1', 'a', 'one_factor', NULL, NULL, 0.5, 27, 73, 80, 29, 60, 300, 2),
 ('margin 0.3 · shelf life 2', 'd', 'grid', 0.3, 2, 2.75, 9, 91, 90, 29, 89.5, 380, 10),
 ('margin 0.3 · shelf life 2', 'b', 'grid', 0.3, 2, 7.5, 6, 94, 85, 28, 82, 390, 30);

INSERT INTO frontier (curve, level, waste_pct, fill_rate_pct, profit_after_penalty) VALUES
 ('d_conf', 0.3, 0.0625, 69.5, 57000), ('d_conf', 0.5, 0.5, 90.0, 95000), ('b_normal', 0.3, 0.125, 70.5, 59000);

INSERT INTO stock_modes (mode, label, waste_pct, lost_sales_pct, fill_rate_pct, gross_margin, gross_margin_pct_of_sales,
                         profit_after_switch_penalty, units_sold, units_wasted, stock_mae_units) VALUES
 ('hmm', 'HMM-filtered stock', 0.8, 6, 94, 104, 29.4, 99.9, 353, 2.9, 1.15),
 ('truth', 'true stock known (best case)', 0.8, 5.7, 94.3, 104.4, 29.4, 100.5, 354.7, 2.9, 0),
 ('book', 'book stock, never corrected', 0.25, 20.25, 79.75, 89.5, 29.8, 75.75, 300, 0.75, 8.5),
 ('book_reset', 'book stock, reset at each count', 0.75, 6.5, 93.5, 103.7, 29.5, 99.3, 352, 2.7, 1.25);

INSERT INTO stock_trace (series_id, day, true_stock, book_stock, filtered_stock, counted_stock, loss_units) VALUES
 (0, 55, 10, 10, 10, 10.5, NULL), (0, 56, 6, 10, 7, NULL, 4);
