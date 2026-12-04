# Spec: "Fresh Ordering Console", a client deployment showcase built on open-fresh-ordering

Two corrections to the brief, found while reading the code:
- The s2change viewer is **vanilla TypeScript + Vite, not React** (`webapp/viewer/package.json`: marked, mermaid, maplibre, katex).
- s2change has **no separate Agent tab**. The routes are `report | map | database | downloads`, and `#/agent` opens a chat panel on the map (`webapp/viewer/src/router.ts`).

The spec copies both patterns: same stack, and the agent is a side panel that can be opened from any tab.

## 0. Framing and where it lives

- **Story:** "A client (4 fresh stores) sent us 97 days of hourly sales with stockout flags. We audited it, found what it hides, built forecast → order → replay around that, and handed back a console the store and the CFO can use." The data is FreshRetailNet-50K, presented as the client's extract and labelled as public data everywhere.
- **Where:** in the existing repo `/Users/dzaky.fawwaz/Documents/projects/open-fresh-ordering/`. Keep `scripts/` as the experiment and add `pipeline/` (a loader package) and `webapp/`. The README stays the method write-up, and a new `report.md` is the client-facing readout. (Open question: a new repo instead.)
- **"Today" = day 80 (2024-06-16).** That is the origin `results/order/orders.csv` already uses, so the report's order numbers match the app.

## 1. report.md narrative (s2change structure, emoji headers, TIP glossary box first)

Title: *"How much fresh demand do these 4 stores never see, and what should they order tomorrow?"* Under it: links to Console, Agent, Database, Downloads, Repo; a "story, in order" line; and a glossary (fill rate, waste/shrink, censoring, quantile, newsvendor, critical ratio, pack, shelf life, lead time, conformal).

1. **📦 The data.** FreshRetailNet-50K, revision c374e85, CC BY 4.0. Subset: city 0, stores 18/182/235/263, 647 series, 62,759 series-days, no gaps, no duplicates, hourly sums off on 12 rows. A table of what is *in* the data and what is *not*: no costs, packs, shelf lives, lead times, stock on hand or write-offs. Units are normalised, so "units" means ×10.
2. **🪤 The data trap: sales ≠ demand.**
   - Claim box: 44.7% of series-days had a stockout hour, 19.9% of store hours were out of stock, and 49.3% of series had a fully out-of-stock day.
   - The counter-intuitive proof: stockout days sell **1.07×** clean days, because busy days run out. A stockout flags high demand while hiding part of it.
   - Zero-sale days are 2.3%, and 63.2% of them had stockout hours. Intermittency is not the problem: 580 of 647 series are smooth.
   - Secondary traps, all already in README/results:
     - **(a) Scoring trap.** On stockout-free days only, the sales-trained model looks best (WAPE 27.5% vs 30.2%) because quiet days reward under-forecasting.
     - **(b) Waste-looks-good trap.** The naive rule has 0.15% waste at 72.4% fill rate. It has little waste because it runs out.
     - **(c) Feedback loop.** Ordering what you sold (a2) collapses to a 55.9% fill rate.
     - **(d) Night flags.** Up to 44% of series-days carry flags outside 06–22, and these are excluded.
     - **(e) Units.** `sale_amount` is normalised, so every money figure is a formula, not an amount.
3. **⚙️ Method built around the trap.** One subsection per step, each with "how checked":
   - Uncensoring by in-stock-hour profile.
   - LightGBM quantiles at 19 levels, sorted, then conformal recalibration.
   - Shelf-life-aware newsvendor: Cu·P(D_h>x) = Co·P(D_w<x), with the pack-neighbour choice and the shelf cap.
   - FIFO replay.
   - Equations shown with KaTeX, as in s2change.
4. **📍 Results.**
   - Uncensoring: WAPE 34.2→19.0%, bias −34.2→+1.3%, 96,045 cases. On real data it adds +26.4% to total units.
   - Forecast: WAPE 31.8% vs 35.2%, CRPS 24.4% vs 27.2%, 80% coverage 79.8% vs 74.7%. Crossing 37.7%→0.
   - Orders at day 80: 11,496 units; cap binds on 8.2%; pack rounding costs 2.1%; better-neighbour +0.08%.
   - Replay policy table.
5. **🎯 How accurate is it?**
   - Matched-fill-rate table: 94.3% fill; waste 1.49→0.99 (−34%) and 1.72→0.99 (−43%); profit +1.3% (CI 0.6–2.0) and +1.9% (1.1–3.1).
   - The oracle gap is −3.4% (CI −4.2 to −2.8).
   - Coverage by volume tercile.
6. **💼 What it means for a store and a CFO (ROI readout).** One-page readout:
   - (1) KPI definitions.
   - (2) The comparison at equal availability.
   - (3) Availability shown next to waste.
   - (4) The annualised formula: per store per year, d vs a_matched is 6,193 margin and 4,424 waste units; d vs b_matched is 8,989 and 6,422; both at an assumed price of 2.00.
   - (5) Where the gain grows: shelf life 2d +9.0%, lead time 2d +9.3%, ordering every 2 days +24.6%.
   - (6) Stock reliability: a drifting book stock costs 14.5 pts of fill rate and 24.6% of profit. Synthetic, and labelled so.
   - (7) **How a live POC would prove this**: pilot vs control stores, DiD, shadow mode first, ≥6–8 weeks.
7. **🏗️ The system.** Mermaid flow, stack table, agent, ER diagram, API table, security table. Copy s2change §7 almost verbatim in shape.
8. **🚧 Limits.** The README "Limits, in one place" list plus "this is a replay, not a pilot".

Rule for this section: any new number the app computes (per-store KPIs, simulated pilot DiD) goes into report.md **only after** WP1 writes it to `results/*/metrics.json`. The report-number check in WP4 enforces this.

## 2. Console tabs (paths: `/demo/<tab>`; the table keeps the original hash notation `#/<tab>`)

The site is two apps on one domain: `/demo/<tab>` is the ordering console below, `/indo/<page>` is the Indonesia market analysis (overview, market, calendar, prices, simulation, pilot, sources; see the `#/indonesia` row), and `/` is a landing page linking both. Old hash URLs (`/#/orders?series=3`, `/#/indonesia`) redirect to the paths and keep their query.

| Route | Shows | Priority |
|---|---|---|
| `#/overview` | ROI readout: KPI tiles (fill rate, waste %, profit, d vs matched a/b with CIs); "same fill, less waste" frontier chart; an annualising calculator (price/unit, SKUs, stores, days) that scales the `roi_extrapolation` formula linearly and says so | Must |
| `#/audit` | Data trap: stockout-hours heatmap (hour × day) per store; the 1.07× evidence; SB class counts; the list of what is missing; a toggle per series for observed vs recovered demand, with low-confidence days marked | Must |
| `#/forecast` | Series picker (store → category → SKU id); quantile fan (p05–p95, p10–p90, p50) over origins 54–95 against recovered and observed demand; crossing-before-sorting example; coverage badge | Must |
| `#/orders` | Today (day 80): order table per store (sortable: units, packs, cap binds, expected profit). Row drawer **"Why this order"**: Cu, Co, critical ratio, D_h/D_w quantiles, continuous optimum, cap, the two pack neighbours with their expected profit, and a one-sentence reason (generated from a template, no LLM); expected-profit curve | Must |
| `#/replay` | Policy table (8 policies plus matched a/b); per-series day-by-day stock/sold/waste/lost for a chosen policy pair; sensitivity grid (shelf life × margin heatmap) | Must |
| `#/replay?view=pilot` | Simulated POC: stores split into pilot (d) and control (b). Pre-period = days 55–73 with all stores on b, post-period = days 74–92. Shows DiD against the known true effect, to show the readout method and how weak 2-vs-2 stores is | Nice (high demo value) |
| `#/stock` | HMM: true/book/filtered/count trace for one series; the 4-mode table; "SYNTHETIC" banner | Nice (cheap: data exists) |
| `#/context` | What moves demand: icon cards (weekend, promotion, price cut, holiday, rain, heat) with 95% intervals; "does adding weather help the order?" (replay at matched fill rate); promotion lift per category as a dot strip. Analyst: effect, forecast and replay tables | Nice |
| `#/local` | Local calendar & climate: the official 2024 China calendar against the dataset's holiday_flag (make-up working days marked as the data trap); demand by day type; which city city 0 is, with its honesty level; city 0's weather against its closest match. Analyst: calendar sources, class and city tables | Nice |
| `/indo/*` (was `#/indonesia`) | Indonesia app, seven pages: market research and a simulation, not Indonesian sales (the console's sales data is China). Market at a glance (channel waffle, store icon rows, funnel), the 2025-2027 demand calendar, price swings and regional spread, the four ordering policies on an Indonesian calendar, the pilot plan, question chips. Reads `web/indonesia.json` (built by `make indonesia` from `context/indonesia` and `context/indonesia_sim`), not the API; a section without evidence shows "evidence pending". Analyst: every fact with its source, tables and method | Nice |
| `#/database` | Copied: schema, paged tables, export.sql, Copy URI (gated) | Must |
| agent panel (`?agent=1` on any tab) | Store-manager assistant; answers navigate tabs and select series | Must |
| `#/downloads` | metrics.json files, orders CSV, figures, ledger parquet, report PDF | Should |
| `#/report` | report.md rendered (marked + mermaid + katex) and the PDF | Must |

Labels: the data has **no product names**, so label series as `S18 · SKU 1234 · cat 3/27`. Never invent names.

## 3. Repo layout, reuse, data model, API, agent

Repo root: `/Users/dzaky.fawwaz/Documents/projects/open-fresh-ordering/`

```
scripts/                      existing; small additive flags only (see WP1)
pipeline/freshops/            cli.py (typer: load, site), db.py (write tables + reader role), load.py, explain.py, site.py
pipeline/sql/schema.sql       tables + fresh_reader role; queries.sql examples
pipeline/scripts/report_pdf.py, check_report_numbers.py
webapp/api/                   main.py results.py tools.py agent.py analyst.py knowledge/*.md evals/
webapp/viewer/                Vite TS app (views/overview|audit|forecast|orders|replay|stock|database|downloads|report.ts)
webapp/deploy/Caddyfile.fresh, deploy.sh
webapp/data/                  site export (report/, downloads.json, previews/)
report.md  Makefile  docker-compose.yml  Dockerfile  .env.example  pyproject.toml (extras: app, pipeline)
```

**What to reuse.** Source paths are under `/Users/dzaky.fawwaz/Documents/projects/solafune/change_detection/`.
- **Copy as-is, renaming only:**
  - `webapp/api/auth.py` (rename the cookie to `fo_session`).
  - `webapp/api/guard.py` (swap `ALLOWED_TABLES`).
  - `webapp/api/db.py`, `collector.py`, `knowledge.py`.
  - `webapp/api/evals/__main__.py`.
  - The viewer's `router.ts`, `unlock.ts`, `rich.ts`, `api.ts`, `brand.ts`, `mock.ts`, `views/database.ts`, `views/downloads.ts`, `views/report.ts`, `views/analyst.ts`, and `styles/{base,database,downloads,unlock,chat,report}.css`.
  - `pipeline/scripts/report_pdf.py`.
  - The Makefile targets.
- **Adapt:**
  - `explorer.py`: change the `TABLES` dict and drop the geometry handling.
  - `main.py`: keep the rate limits, auth and db endpoints; replace the domain endpoints.
  - `agent.py`: same deepagents/Gemini setup, `BUILTIN_TOOLS` off, new `SYSTEM_PROMPT`.
  - `tools.py`: keep `safe`, `readonly_sql`, `make_chart`, `make_table` and `read_context`; replace `map_action` with `ui_action`.
  - `charts.ts`: add a fan chart and a heatmap.
  - `s2cd/site.py` becomes `freshops/site.py`.
  - The deploy files.
  - `evals/cases.yaml`: same truth-by-SQL format.
- **Drop** everything about map, maplibre, GeoTIFF and PostGIS.

**Postgres tables.** Plain Postgres 16 with no PostGIS. Supabase, as for s2change.

| Table | Grain / key | Source |
|---|---|---|
| `stores` | store_id | subset.parquet |
| `series` | series_id; store_id, product_id, cat1/2/3, mean_sales, mean_demand, adi, cv2, sb_class, oos_day_share | demand.parquet + audit logic |
| `series_days` | (series_id, day); dt, sales, demand, demand_pooled, share_in, oos_hours, low_conf, discount, holiday, activity, `hours_sale real[24]`, `hours_oos smallint[24]` | subset + demand parquet (62,759 rows) |
| `forecasts` | (model, horizon, series_id, origin); y, y_obs, clean, `q real[19]` | forecast_h1..5.npz: lgbm_conf all h, ma7_rec h1 (~160k rows) |
| `orders` | (origin, series_id); ip, cu, co, critical_ratio, q_cont, q_cont_capped, cap, cap_binds, pack_lo/hi units, profit_lo/hi, order_units, packs, expected_profit, reason | order.py `--export-explain` |
| `policies` | policy; label, description, params jsonb | simulate config |
| `replay_days` | (policy, series_id, day); delivered, sold, wasted, lost, demand, on_hand_end | simulate.py `--export-ledger` (≈10 × 647 × 38 ≈ 246k rows) |
| `replay_summary` | (policy, scope = all/store_id) | aggregated from the ledger, checked against metrics.json |
| `sensitivity` | (case, policy) | simulate metrics |
| `stock_modes`, `stock_trace` | mode; (series_id, day) | stock_hmm metrics + `--export-trace` |
| `pilot_readout` | (metric) | Nice: simulated DiD |
| `run_metrics` | (step) → jsonb | every results/*/metrics.json (provenance) |

**API** (FastAPI, `/api`):
- Domain: `health`, `overview`, `audit`, `stores`, `series?store_id&cat&sort`, `series/{id}/days`, `series/{id}/forecast?model&horizon`, `orders?origin=80&store_id`, `orders/{series_id}?origin=80` (explanation), `replay/summary?scope`, `replay/series/{id}?policies=b_matched,d`, `sensitivity`, `stock`, `pilot`, `brief?store_id` (a markdown store brief built without an LLM, like s2change `/api/brief`).
- Copied: `auth/*`, `db/schema|tables/{t}|export.sql|connection|connection/uri`, `POST agent/chat` → `{answer, actions, charts, tables, tool_calls}`.

**Agent tools**, 12 typed plus guarded SQL:
- `list_stores`, `store_kpis(store_id?, policy?)`, `find_series(store_id?, category?, sort_by)`, `series_history(series_id, days)`, `forecast(series_id, origin?, horizon)`, `explain_order(series_id)`, `top_orders(store_id, by)`, `compare_policies(policies, scope)`, `sensitivity(case)`, `stock_reliability()`, `read_context(topic)`, `readonly_sql`, `ui_action(tab, series_id?, policy?)`, `make_chart`, `make_table`.
- Knowledge notes: `00_index`, `01_client_brief`, `02_data_and_traps`, `03_uncensoring`, `04_forecast`, `05_newsvendor`, `06_replay_and_roi`, `07_poc_design`.
- Prompt rules carried over from s2change: every number from a tool; state assumptions (price, cost, shelf life) on any money answer; never call the HMM result real; quote gains only at matched fill rate.

**LLM:** unchanged. `LLM_PROVIDER=google`, `GEMINI_API_KEY`, `GEMINI_MODEL`, optional `GEMINI_PROXY`/OpenRouter. Same `AGENT_DAILY_CAP`, `AGENT_RATE`, `ACCESS_CODE_HASH`, `SESSION_SECRET`. The reader role is `fresh_reader`.

## 4. Deploy (mirrors s2change)

- `webapp/deploy/Caddyfile.fresh`: a `freshorder.dzaky.ai.id { … }` block copied from `Caddyfile.s2change`.
  - `/api/*` → `127.0.0.1:8320` with a 64KB body cap.
  - `/web/*` → `webapp/data`.
  - SPA from `webapp/viewer/dist-site`.
  - Same headers. The CSP drops `server.arcgisonline.com` and keeps `cdn.simpleicons.org` only if the report uses logos.
- `webapp/deploy/deploy.sh`: copied. `APP=fresh-api`, `PORT=8320`, `uv sync --frozen --no-dev --extra app`, `npm run build:site`, restart under PM2, curl `/api/health`. The VPS holds only the reader URL.
- The loader runs from a workstation (`make load`) with the owner URL, like `s2cd run`.
- `docker-compose.yml`: `postgres:16` (native arm64, no emulation flag) plus a `loader` service; local dev only.
- CI: ruff, pytest, viewer build.

## 5. Build order

Step 0, done by the lead before fan-out (about 1h): freeze `pipeline/sql/schema.sql` and `webapp/viewer/src/types.ts` (API response shapes) plus `webapp/viewer/fixtures/api/*.json`.

| WP | Files (disjoint) | Acceptance |
|---|---|---|
| **WP1 Data and loader** | `scripts/simulate.py` (add `--export-ledger data/replay_days.parquet`), `scripts/order.py` (`--export-explain`), `scripts/stock_hmm.py` (`--export-trace`), `pipeline/freshops/**`, `pipeline/sql/queries.sql`, `tests/test_load.py` | `make load-local` fills every table. Ledger re-aggregation reproduces `results/simulate/metrics.json` waste/fill/profit for every policy to 0.01 pt. `orders` matches `orders.csv` units on all 647 rows. Existing 17 tests still pass and existing metrics.json are unchanged. |
| **WP2 API and agent** | `webapp/api/**` incl. `knowledge/`, `evals/cases.yaml`, `tests/test_api.py` | pytest against compose Postgres seeded by WP1 (fixture SQL until then). The guard rejects writes, other tables and `pg_*`. ≥90% of eval cases pass (truth by SQL). `/api/agent/chat` and `/connection/uri` are gated when `ACCESS_CODE_HASH` is set. |
| **WP3 Viewer** | `webapp/viewer/**` | `npm run typecheck && npm run build:site`. Every tab renders from fixtures with `VITE_MOCK=1`. Playwright screenshots of all routes at 1280 and 390 px. Deep links (`#/orders?series=123`) work. The agent's `ui_action` switches tab. |
| **WP4 Report and site export** | `report.md`, `pipeline/freshops/site.py`, `pipeline/scripts/report_pdf.py`, `pipeline/scripts/check_report_numbers.py`, `figures/` | Every number in report.md is found in a results/*.json (the check script passes, with an allow-list for constants such as 647 and 97). `make report-pdf` produces `webapp/data/report/fresh-report.pdf`. The Report tab renders mermaid and katex. |
| **WP5 Infra** | `Makefile`, `docker-compose.yml`, `Dockerfile`, `.env.example`, `webapp/deploy/*`, `.github/workflows/ci.yml`, `pyproject.toml` extras | `make db-up load-local api viewer` works end to end locally. `caddy validate` passes on the block. deploy.sh is idempotent (two runs back to back both report "deploy OK"). |

Only `pyproject.toml` is shared; WP5 owns it, and other WPs send it their dependency requests. The nice-to-have pilot DiD is WP1 (`pipeline/freshops/pilot.py` → `results/pilot/metrics.json`), WP2 (`/api/pilot`) and WP3 (the view), done after the must-haves.

## 6. Risks and open questions

- **Subdomain**, still a placeholder (`freshorder.dzaky.ai.id`). **Repo:** this repo or a new one? The HF Space stays as is.
- **"Today" is historical** (day 80). Should the Orders tab also offer a date picker over origins 54–91? Those would be new numbers, shown in the app but not in the report.
- **Pilot DiD on 4 stores is underpowered by design.** Present it as a demonstration of the readout method, not as evidence.
- **Money is a formula** (normalised units, assumed price 2.00). The UI must show the assumptions next to every currency figure.
- **The HMM result is synthetic** and given the true loss process, so it is a best case. It needs a permanent banner.
- **Supabase size:** roughly 250k ledger rows plus 160k forecast rows with arrays, around 100MB, which fits the free tier. Fallback: Postgres on the VPS.
- **Gemini region refusal** on the VPS: `GEMINI_PROXY` already exists as the fallback. Pin deepagents to the s2change versions in uv.lock.
- **Script changes** must be additive flags, so the README numbers stay reproducible.
- **Replay demand is recovered demand,** a model. The app should never call it "actual demand".

### Critical files for implementation
- /Users/dzaky.fawwaz/Documents/projects/open-fresh-ordering/scripts/simulate.py
- /Users/dzaky.fawwaz/Documents/projects/open-fresh-ordering/scripts/fresh_core.py
- /Users/dzaky.fawwaz/Documents/projects/solafune/change_detection/webapp/api/main.py
- /Users/dzaky.fawwaz/Documents/projects/solafune/change_detection/webapp/api/tools.py
- /Users/dzaky.fawwaz/Documents/projects/solafune/change_detection/webapp/deploy/deploy.sh