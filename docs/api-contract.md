# API contract: Fresh Ordering Console

FROZEN at Step 0. The API (WP2) serves exactly these shapes; the viewer (WP3) types them in
`webapp/viewer/src/types.ts` (the type name is given per endpoint) and develops against
`webapp/viewer/fixtures/api/<fixture>.json`. The tables behind them are in `pipeline/sql/schema.sql`.
Change any of the three only together, and tell the other packages.

## Conventions

- Base path `/api`. JSON only, except `GET /api/db/export.sql`.
- Units: quantities are **units** = the dataset's normalised `sale_amount` x 10 (`fresh_core.UNIT_SCALE`), as in
  every `results/*/metrics.json`. Money is a formula in the same units (price 1.0, cost 0.70 per unit) unless the
  field says currency, which is scaled by `assumptions.price_per_unit_currency` (2.00). The UI shows the assumptions
  next to every money figure.
- `_pct` is 0-100, `_pp` is percentage points, `_share` is 0-1. `CI3` = `[low, point, high]` of the 95% paired bootstrap.
- `day` is the 0-based day index (day 0 = 2024-03-28). "Today" = day 80 (2024-06-16). Dates are ISO `YYYY-MM-DD`.
- `demand` is always **recovered demand** (a model, `uncensor.py`), never "actual demand".
- Series label: `S{store_id} · SKU {product_id} · cat {cat1}/{cat2}`, stored in `series.label`. No product names exist.
- Every number comes from a `results/*/metrics.json` or a table; the API never invents or rounds away provenance.
  Values copied from a metrics file are served at full precision (the fixtures round to 4 decimals).
- Data provenance: FreshRetailNet-50K, public, CC BY 4.0, presented as the client's extract and labelled public.
- Errors: non-2xx bodies are `{"detail": string}` (`ApiErrorBody`). 404 unknown id, 422 bad parameter,
  429 rate limit (with `Retry-After`), 401 access code required, 503 database down or agent out of credit,
  502 agent failed.
- Fixture fields named `_fixture` mark invented placeholder values; the live API never sends `_fixture`.

## Endpoints

| Method and path | Query params | Response type | Fixture | Source |
|---|---|---|---|---|
| `GET /api/health` | | `Health` | `health` | db ping, model name |
| `GET /api/overview` | | `Overview` | `overview` | run_metrics simulate/fetch, frontier |
| `GET /api/audit` | `store_id?` (heatmaps for that store only; default all 4) | `Audit` | `audit` | run_metrics audit/uncensor/fetch, series_days |
| `GET /api/stores` | | `StoreRow[]` | `stores` | stores, replay_summary |
| `GET /api/series` | `store_id?`, `cat?` (cat1), `sort?` (`series_id`, `mean_sales`, `mean_demand`, `oos_day_share`, `adi`, `cv2`; prefix `-` for descending; default `series_id`), `limit?` (1-1000, default 100), `offset?` (default 0) | `SeriesList` | `series` | series |
| `GET /api/series/{id}/days` | `from?` (day, default 0), `to?` (day, default 96), `hours?` (bool, default false: `hours_sale`/`hours_oos` null) | `SeriesDays` | `series_days` | series_days |
| `GET /api/series/{id}/forecast` | `model?` (`lgbm_conf` default, `ma7_rec`, `lgbm_raw`), `horizon?` (1-5, default 1; `ma7_rec`/`lgbm_raw` only 1) | `SeriesForecast` | `series_forecast` | forecasts, run_metrics forecast |
| `GET /api/orders` | `origin?` (default 80), `store_id?`, `sort?` (`order_units`, `packs`, `expected_profit`, `cap_binds`, `series_id`; `-` prefix descending; default `-order_units`), `limit?` (1-1000, default 1000) | `Orders` | `orders` | orders, series, run_metrics order |
| `GET /api/orders/{series_id}` | `origin?` (default 80) | `OrderExplanation` | `order_explain` | orders, series |
| `GET /api/replay/summary` | `scope?` (`all` default, or a store id) | `ReplaySummary` | `replay_summary` | replay_summary, policies, run_metrics simulate |
| `GET /api/replay/series/{id}` | `policies?` (comma list, default `b_matched,d`, max 4) | `ReplaySeries` | `replay_series` | replay_days, policies |
| `GET /api/sensitivity` | | `Sensitivity` | `sensitivity` | sensitivity, run_metrics simulate |
| `GET /api/stock` | `series_id?` (trace for this series; default the first in `series_ids`) | `Stock` | `stock` | stock_modes, stock_trace, run_metrics stock_hmm |
| `GET /api/pilot` | | `Pilot` | `pilot` | pilot_readout, run_metrics pilot (`available: false`, `design: null`, `rows: []` until loaded) |
| `GET /api/context` | `group?` (`all` or `cat_<id>`; default every group; unknown → 404) | `Context` | `context` | context_effects, run_metrics context (`available: false` until loaded) |
| `GET /api/local` | | `Local` | `local` | local_days, city_match, city_weather, run_metrics local (`available: false` until loaded) |
| `GET /api/brief` | `store_id?` (default: all stores) | `Brief` | `brief` | orders, replay_summary; markdown from a template, no LLM |
| `GET /api/auth/status` | | `AuthState` | `auth_status` | |
| `POST /api/auth/login` | body `{"code": string}` (max 200 chars) | `AuthState` (sets cookie `fo_session`, path `/api`) | | |
| `POST /api/auth/logout` | body `{}` | `AuthState` | | |
| `GET /api/db/schema` | | `DbTable[]` | `db_schema` | information_schema |
| `GET /api/db/tables/{table}` | `page` (>=1), `size` (default 25, max 200), `sort?`, `desc?`, `column?`, `value?` | `DbPage` | `db_page` | guarded SELECT |
| `GET /api/db/export.sql` | `table?` | `application/sql` attachment `freshorder_<table or database>.sql` | | |
| `GET /api/db/connection` | | `DbConnection` | `db_connection` | |
| `GET /api/db/connection/uri` | | `{"uri": string}` (gated when `ACCESS_CODE_HASH` is set) | | |
| `POST /api/agent/chat` | body `{"app": "demo"\|"indo", "messages": [{"role": "user"\|"assistant", "content": string}]}` (`app` optional, default `"demo"`; 1-100 messages, content max 2000 chars, last one from the user; gated) | `AgentResponse` | `agent_chat`, `agent_chat_fallback` | agent |

`/api/db/tables/{table}` and the agent's `readonly_sql` accept only the 18 tables in `schema.sql` (the guard's
`ALLOWED_TABLES`), reject writes and `pg_*`, and run as `fresh_reader` (SELECT only, 5 s statement timeout).

## Response shapes

TypeScript in `webapp/viewer/src/types.ts` is authoritative; the JSON below shows the structure.

### Shared objects

```jsonc
// SeriesRow
{"series_id": 0, "label": "S18 · SKU 4 · cat 29/78", "store_id": 18, "product_id": 4, "cat1": 29, "cat2": 78, "cat3": 82,
 "mean_sales": 9.9, "mean_demand": 12.3, "adi": 1.0, "cv2": 0.2, "sb_class": "smooth", "oos_day_share": 0.4}
// PolicyMetrics  (kind: baseline | model | oracle | matched; parameter/parameter_meaning only for matched)
{"policy": "d", "label": "d  shelf-aware newsvendor, conformal quantiles", "kind": "model",
 "waste_pct": 0.99, "lost_sales_pct": 5.70, "fill_rate_pct": 94.30, "gross_margin": 103949.1, "gross_margin_pct_of_sales": 29.30,
 "profit_after_switch_penalty": 100091.4, "units_sold": 354739.2, "units_wasted": 3532.4, "parameter": null, "parameter_meaning": null}
// Comparison: each value is CI3 [low, point, high]
{"profit_after_penalty_pct": [0.62, 1.32, 2.04], "waste_pp": [-0.73, -0.50, -0.33], "fill_rate_pp": [-0.23, 0.0, 0.28], "gross_margin_pct": [0.71, 1.27, 1.91]}
// DataProvenance
{"dataset": "Dingdong-Inc/FreshRetailNet-50K", "revision": "c374e85…", "license": "cc-by-4.0", "public": true, "city_id": 0,
 "store_ids": [18, 182, 235, 263], "n_series": 647, "n_series_days": 62759, "n_days": 97, "first_date": "2024-03-28", "last_date": "2024-07-02"}
// MoneyAssumptions (from simulate roi_extrapolation.assumptions + config.unit_scale)
{"price_per_unit_currency": 2.0, "unit_cost_share_of_price": 0.7, "unit_scale": 10.0, "counted_days": 38, "stores": 4, "skus_per_store": 161, "note": "…"}
```

### `GET /api/health` → `Health`
`{"ok": true, "db": true, "model": "deepseek-…" | null}`

### `GET /api/overview` → `Overview`
```jsonc
{"today": {"day": 80, "dt": "2024-06-16"}, "provenance": DataProvenance, "assumptions": MoneyAssumptions,
 "headline": PolicyMetrics,                 // policy d
 "matched": [PolicyMetrics, PolicyMetrics], // a_matched, b_matched
 "comparisons": {"d_vs_a_matched": Comparison, "d_vs_b_matched": …, "d_vs_a": …, "d_vs_b": …, "d_vs_c1": …, "d_vs_c": …, "d_vs_oracle": …},
 "frontier": [{"curve": "b_normal" | "c_sorted" | "d_conf", "label": "…", "points": [{"level": 0.3, "waste_pct": 0.097, "fill_rate_pct": 70.47, "profit_after_penalty": 59344.5}]}],
 "roi": {"per_store_per_year": {"d_vs_a_matched": {"gross_margin_gain": 6193.08, "profit_after_penalty_gain": 6192.71, "waste_units_avoided": 4424.06}, "d_vs_b_matched": …, "d_vs_a": …, "d_vs_b": …}}}
```
The annualising calculator scales `roi.per_store_per_year` linearly in price, SKUs, stores and days, and says so.

### `GET /api/audit` → `Audit`
```jsonc
{"provenance": DataProvenance,
 "metrics": { /* results/audit/metrics.json verbatim: n_series, n_rows, gaps, zeros, stockout, censoring, intermittency, outliers */ },
 "uncensor": {"n_cases": 96045, "censored_cases": {"naive": {"wape": 0.342, "bias": -0.342}, "pooled_profile": …, "series_profile": …},
              "real_data": { /* results/uncensor/metrics.json real_data verbatim */ }},
 "missing": [{"item": "case pack", "in_data": false, "how_handled": "assumed 6 units"}],
 "heatmaps": [{"store_id": 18, "oos_share": [[0.0, …24 hours], …97 days]}]}   // share of the store's series out of stock, [day][hour]
```

### `GET /api/stores` → `StoreRow[]`
`[{"store_id": 18, "label": "S18", "city_id": 0, "n_series": 164, "kpis": {"policy": "d", "fill_rate_pct": …, "waste_pct": …, "profit_after_switch_penalty": …} | null}]`

### `GET /api/series` → `SeriesList`
`{"total": 164, "limit": 25, "offset": 0, "items": [SeriesRow]}`

### `GET /api/series/{id}/days` → `SeriesDays`
```jsonc
{"series": SeriesRow, "days": [{"day": 0, "dt": "2024-03-28", "sales": 5.0, "demand": 13.8, "demand_pooled": 10.1, "share_in": 0.36,
  "oos_hours": 10, "low_conf": false, "discount": 0.814, "holiday": false, "activity": true,
  "precpt": 1.7, "avg_temperature": 16.03, "avg_humidity": 73.48, "avg_wind_level": 1.36,
  "hours_sale": [24 numbers] | null, "hours_oos": [24 of 0/1] | null}]}
```

### `GET /api/series/{id}/forecast` → `SeriesForecast`
```jsonc
{"series": SeriesRow, "model": "lgbm_conf", "horizon": 1, "levels": [0.05, 0.1, …, 0.95], "scored_origins": [54, 95],
 "points": [{"origin": 54, "target_day": 55, "target_dt": "2024-05-22", "y": 12.1, "y_obs": 9.0, "clean": false, "q": [19 numbers]}],
 "coverage_80": 0.74,          // this series: share of y within [q10, q90] over the points
 "coverage_80_all": 0.7977,    // results/forecast/metrics.json all_days[model].coverage_80
 "crossing_example": {"origin": 72, "raw": [19], "sorted": [19]} | null}   // from lgbm_raw, horizon 1
```
Fan bands: p05-p95 = `q[0]`-`q[18]`, p10-p90 = `q[1]`-`q[17]`, p50 = `q[9]`.

### `GET /api/orders` → `Orders`
```jsonc
{"origin": 80, "dt": "2024-06-16",
 "economics": {"price": 1.0, "cost": 0.7, "salvage": 0.0, "switch_prob": 0.6, "underage_cost": 0.48, "overage_cost": 0.7,
               "single_period_critical_ratio": 0.4068, "pack_units": 6.0, "shelf_capacity_days": 2.0, "shelf_life_days": 3,
               "lead_time_days": 1, "review_period_days": 1},
 "totals": {"n_series": 647, "total_units_ordered": 11496.0, "total_packs": 1916, "expected_profit": 2579.05,
            "series_capped_share": 0.0819, "series_zero_order_share": 0.0093},   // over the filter (store_id), not just the page
 "items": [{"series_id": 0, "label": "…", "store_id": 18, "cat1": 29, "ip": 13.93, "median_demand": 21.1,
            "order_units": 24.0, "packs": 4, "cap_binds": false, "expected_profit": 3.574}]}
```

### `GET /api/orders/{series_id}` → `OrderExplanation`
```jsonc
{"series": SeriesRow, "origin": 80, "dt": "2024-06-16", "ip": 13.93, "median_demand": 21.1,
 "cu": 0.48, "co": 0.7, "critical_ratio": 0.4068, "levels": [19],
 "dh_q": [19] | null, "dw_q": [19] | null,             // D_h = demand over the protection horizon, D_w = over the selling window
 "q_cont": 21.4, "q_cont_capped": 21.4, "cap": 69.65, "cap_binds": false, "pack": 6.0,
 "neighbours": [{"units": 18.0, "packs": 3, "expected_profit": 3.534, "chosen": false}, {"units": 24.0, "packs": 4, "expected_profit": 3.574, "chosen": true}],
 "order_units": 24.0, "packs": 4, "expected_profit": 3.574,
 "reason": "Order 4 packs (24 units): …",               // template sentence, no LLM
 "curve": {"units": [0, 1, …], "expected_profit": […]} | null}
```

### `GET /api/replay/summary` → `ReplaySummary`
`{"scope": "all", "counted_days": 38, "day_range": [55, 92], "policies": [PolicyMetrics x 10], "comparisons": {ComparisonKey: Comparison}}`
(`comparisons` is `{}` for a store scope.)

### `GET /api/replay/series/{id}` → `ReplaySeries`
```jsonc
{"series": SeriesRow, "policies": [{"policy": "d", "label": "…",
  "days": [{"day": 55, "dt": "2024-05-22", "delivered": 18.0, "sold": 15.2, "wasted": 0.0, "lost": 0.0, "demand": 15.2, "on_hand_end": 2.8}],
  "totals": {"delivered": …, "sold": …, "wasted": …, "lost": …, "demand": …, "fill_rate_pct": …, "waste_pct": …}}]}
```
`fill_rate_pct = 100·sold/demand`, `waste_pct = 100·wasted/(sold+wasted)` (same definitions as `simulate.py`).

### `GET /api/sensitivity` → `Sensitivity`
```jsonc
{"base": {"margin": 0.3, "shelf_life": 3, "lead": 1, "review": 1, "pack": 6.0},
 "rows": [{"case": "pack 1", "kind": "one_factor", "policy": "d", "margin": null, "shelf_life": null, "waste_pct": …, "lost_sales_pct": …,
           "fill_rate_pct": …, "gross_margin": …, "gross_margin_pct_of_sales": …, "profit_after_switch_penalty": …, "units_sold": …, "units_wasted": …},
          {"case": "margin 0.2 · shelf life 1", "kind": "grid", "policy": "d", "margin": 0.2, "shelf_life": 1, …}]}
```

### `GET /api/stock` → `Stock`
```jsonc
{"synthetic": true, "banner": "SYNTHETIC: …", "policy": "d (…)", "corruption": { /* stock_hmm metrics corruption verbatim */ },
 "modes": [{"mode": "truth" | "book" | "book_reset" | "hmm", "label": "…", "waste_pct": …, "lost_sales_pct": …, "fill_rate_pct": …, "gross_margin": …,
            "gross_margin_pct_of_sales": …, "profit_after_switch_penalty": …, "units_sold": …, "units_wasted": …, "stock_mae_units": …}],
 "series_ids": [0, …],
 "trace": {"series": SeriesRow, "points": [{"day": 55, "true_stock": …, "book_stock": …, "filtered_stock": …, "counted_stock": … | null, "loss_units": … | null}]} | null}
```

### `GET /api/pilot` → `Pilot`
```jsonc
{"available": true, "simulated": true,
 "design": {"pilot_stores": [..2], "control_stores": [..2], "pilot_policy": "d", "control_policy": "b", "pre_days": [55, 73], "post_days": [74, 92]} | null,
 "rows": [{"metric": "waste_pct", "unit": "pp", "pilot_pre": …, "pilot_post": …, "control_pre": …, "control_post": …,
           "did": …, "did_ci_lo": …, "did_ci_hi": …, "true_effect": …, "note": … | null}],
 "note": "Simulated pilot: … underpowered by design …"}
```

### `GET /api/context` → `Context`
Shifts are in % of the item's own baseline (100 x the metrics' fraction); forecast deltas are shares (x100 = points).
```jsonc
{"available": true, "note": "Within-item comparison: …", "facts": { /* context_effects.facts verbatim */ },
 "groups": [{"group": "all", "n_series": 647, "n_series_days": 45866}, {"group": "cat_4", …}],
 "effects": [{"group": "all", "factor": "dow_sat" | "dow_sun" | "weekday_public_holiday" | "promotion" | "discount 0-10%" | "discount 10-20%"
              | "discount >20%" | "rain_moderate" | "rain_heavy" | "temp_warmer" | "temp_colder",
              "kind": "calendar" | "weather" | "promotion", "label": "…", "n_series": 647, "shift_pct": …, "ci95_pct": [lo, hi],
              "ci_includes_zero": false, "model": "A" | "B", "ci_over": "…",
              "in_stock": {"shift_pct": …, "ci95_pct": [lo, hi]} | null}],
 "weather_columns": ["precpt", …],
 "forecast": [{"horizon": 1 | 3, "variant": "weather_lag" | "weather_actual", "model": "lgbm_conf",
               "base": {"wape_p50": …, "crps_scaled": …, "coverage_80": …, "coverage_90": …}, "with_weather": {…}, "delta": {…},
               "delta_ci95_days": {"wape_p50": [lo, hi], …}, "delta_ci95_series": {…}}],
 "replay": {"target_fill_rate_pct": …, "policy": "d (…)", "matched": "…", "base": {"d": KPIs, "d_matched": KPIs},
            "rows": [{"variant": "weather_lag", "policy": "d" | "d_matched", "waste_pp": …, "fill_rate_pp": …, "profit_after_penalty_pct": …,
                      "ci95": {"waste_pp": [lo, hi], "fill_rate_pp": [lo, hi], "profit_after_penalty_pct": [lo, hi]}, "kpis": KPIs}]} | null,
 "seed_noise_max_abs": {"wape_p50": …, …}, "base_reproduces": true, "takeaways": ["…"]}
```

### `GET /api/local` → `Local`
Class shifts are in % against normal weekdays; shares (`*_first_share`, `bootstrap_share_*`) are 0-1.
```jsonc
{"available": true, "note": "The data comes from Dingdong Maicai, …", "scope": "city 0, stores 18/182/235/263, …",
 "calendar": [{"kind": "public_holiday" | "makeup_workday" | "commerce" | "school" | "weather_season", "name": "Qingming Festival",
               "start": "2024-04-04", "end": "2024-04-06", "verified": "yes", "source": "gov_2024_holidays", "source_url": "https://…", "note": "…"}],
 "days": [{"dt": "2024-03-28", "day": 0, "weekday": "Thu", "official": "workday" | "weekend" | "public_holiday" | "makeup_workday",
           "events": ["…"], "holiday_flag": false, "flag_agrees": true, "demand_index": …, "demand_index_in_stock": …}],
 "flag": {"n_days": 97, "n_agree": 95, "by_official_type": {"workday": {"n_days": 63, "n_flagged": 0}, …},
          "disagreements": [{"date": "2024-04-28", "weekday": "Sun", "official": "makeup_workday", "holiday_flag": 1, "error": "…"}],
          "all_cities_share_one_flag": true},
 "classes": [{"key": "normal_weekday" | "normal_saturday" | … | "<calendar entry name>", "n_days": 63, "shift_pct": …,
              "ci95_series_pct": [lo, hi], "ci95_blocks_pct": [lo, hi] | null, "in_stock_shift_pct": … | null, "in_stock_ci95_pct": [lo, hi] | null}],
 "city": {"verdict": "undetermined", "n_boot": 300, "separation_threshold": 0.95, "store_share": {"city0_stores": 290, "all_stores": 898},
          "daily": {"best": "Shanghai", "region_of_best": "…", "bootstrap_share_top_first": …, "bootstrap_share_region_first": …},
          "weekly": {…}, "best_score_by_region": {"daily": {"<region>": …}, "weekly": {…}},
          "plum_rain": { /* verbatim */ }, "weather_check": { /* units_and_lag_check_vs_best */ }, "lag1_autocorr_open_meteo": {"Shanghai": …},
          "ranking": [{"city": "Shanghai", "region": "…", "role": "operating" | "exited", "latitude": …, "longitude": …, "daily_rank": 1,
                       "daily_score": …, "daily_temp_r": …, "daily_precip_spearman": …, "daily_humidity_r": …, "daily_first_share": …,
                       "weekly_rank": …, "weekly_score": …, "weekly_first_share": …, "sources": "…"}]},
 "weather": {"attribution": "Weather data by Open-Meteo.com …, CC BY 4.0",
             "series": [{"city": "city 0" | "<candidate>", "source": "dataset" | "open_meteo",
                         "points": [{"dt": "2024-03-28", "temperature": …, "precipitation": …, "humidity": …}]}]},
 "takeaways": ["…"]}
```
`series` holds city 0, the best daily match and the best weekly match. Not loaded: `available: false`, empty lists, `null` objects.

### `GET /api/brief` → `Brief`
`{"markdown": "# Store S18 brief, 2024-06-16 (day 80)\n…"}`

### Auth → `AuthState`
`{"enabled": false, "authenticated": true}`. Login failure: 401 `{"detail": "That access code is not right."}`.

### Database explorer
```jsonc
// DbTable[]  (GET /api/db/schema)
[{"table": "series", "description": "…", "rows": 647, "primary_key": ["series_id"],
  "links": [{"column": "store_id", "ref_table": "stores", "ref_column": "store_id", "enforced": true}],
  "columns": [{"name": "series_id", "type": "integer"}, {"name": "q", "type": "float4[]"}]}]
// DbPage  (GET /api/db/tables/{table})
{"table": "series", "columns": [{"name": "…", "type": "…"}], "rows": [[…]], "total": 647, "page": 1, "pages": 26, "size": 25,
 "sort": null, "desc": false, "elapsed_ms": 4.2}
// DbConnection  (GET /api/db/connection)
{"postgres": "PostgreSQL 16.x", "host": "…", "port": 5432, "database": "…", "user": "fresh_reader", "uri_masked": "postgresql://fresh_reader:••••••••@…"}
```
s2change's `postgis`, `postgis_full`, `geometry` and `geojson` fields are dropped.

### `POST /api/agent/chat` → `AgentResponse`
The site has two apps, each with its own assistant (`app` in the request; a missing `app` is `"demo"`, so older clients keep working;
any other value is a 422). Each one is built and cached separately and declines what is outside its scope:

| `app` | Scope | Tools | Knowledge topics (`read_context`) |
|---|---|---|---|
| `demo` | the ordering console on the public China data (FreshRetailNet-50K). Declines Indonesia questions and points to `/indo/overview` | the 15 tools of the console: SQL, KPIs, orders, forecast, replay, `ui_action` to the demo tabs, `make_chart`, `make_table` | `client_brief`, `data_and_traps`, `uncensoring`, `forecast`, `newsvendor`, `replay_and_roi`, `poc_design`, `demand_drivers`, `local_context` |
| `indo` | Indonesia market research and simulation: sourced facts versus simulated results versus assumptions, with sources named. There is no Indonesian sales data; the ordering method itself is in the demo app. Declines China-data questions and points to `/demo/overview` | no SQL over the China database: `read_context`, `ui_action` to the pages of the Indonesia app, `make_chart`, `make_table` | `indonesia`, `ordering_method` |

The per-IP rate limit (`AGENT_RATE`) and the daily cap (`AGENT_DAILY_CAP`) are shared by both apps.

```jsonc
{"answer": "markdown text; every number from a tool result",
 "actions": [{"type": "navigate", "app": "demo", "tab": "overview" | "audit" | "forecast" | "orders" | "replay" | "stock" | "context" | "local" | "database" | "downloads" | "report",
              "series_id": 123 | null, "policy": "d" | null, "store_id": 18 | null},
             {"type": "navigate", "app": "indo", "tab": "overview" | "market" | "calendar" | "prices" | "simulation" | "pilot" | "sources",
              "series_id": null, "policy": null, "store_id": null}],
 "charts": [{"type": "bar" | "line", "title": "…", "x": ["…"], "series": [{"name": "…", "y": [1.0, null]}]}],
 "tables": [{"title": "…", "columns": ["…"], "rows": [["…", 1.0, true, null]]}],
 "tool_calls": [{"name": "top_orders", "args": {"store_id": 18, "by": "order_units"}}],
 "cached": true}   // optional: only present, as true, when the answer came from the answer cache
```
`cached` marks an answer served from the server's cache instead of a live model call; apart from that field it is identical in
shape to a live one. A single-turn question is cached per app (the key is the app plus the normalised question: lower case,
whitespace collapsed, punctuation at both ends stripped), so the same words asked in the two apps never share an answer. The
template questions each app's UI sends without typing (`webapp/viewer/src/questions.ts` = `STARTERS` in
`webapp/api/analyst.py`: 13 for `demo`, 7 for `indo`) are kept until the model, the agent code, the knowledge or the loaded
results change, free-typed ones too, up to 500 with the least recently used dropped. `python -m api.analyst warm` fills in
the missing templates of both apps. Conversations (more than one message) are never cached. Cache hits do not
use `AGENT_DAILY_CAP`; the per-IP `AGENT_RATE` still applies.

`actions` come only from the `ui_action` tool, in call order, and always belong to the app that was asked (`app` on the action;
an action without it is a demo tab). The viewer drops actions it cannot perform or that belong to the other app, and maps
`navigate` to `/<app>/<tab>`: `/demo/<tab>?series=<id>&policy=<p>&store=<id>`, or `/indo/<page>` for the Indonesia app.
