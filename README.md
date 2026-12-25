# freshorder

Fresh ordering for 4 stores, end to end: an audit of what the sales data hides, a forecast → order → replay method built around it, and a console that a store manager and a CFO can use. The data is the public [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) dataset (CC BY 4.0), presented as a client's extract and labelled public everywhere.

## Start here

| What | Where |
|---|---|
| Client readout (the story, results, ROI, limits) | [`report.md`](report.md); PDF printed by `make report-pdf` to `webapp/data/report/freshorder-report.pdf` |
| Console: two apps on one domain. Ordering demo `/demo/<page>` (overview, data audit, forecast, today's orders, replay, stock, report, database, downloads, agent panel); Indonesia market analysis `/indo/<page>` (overview, market, calendar, prices, simulation, pilot, sources). `/` is a landing page | was live at `freshorder.dzaky.ai.id` until 2026-12-25 ([backup and how to bring it back](backup/README.md)); run it locally as below |
| Method write-up (every script, check and number) | this README, from [What each script answers](#what-each-script-answers) down |

### Run it locally

Needs `uv`, Node (tested with 26) and Homebrew `postgresql` (no Docker; `docker-compose.yml` is an alternative for machines that have it).

```bash
make setup         # uv sync --all-extras, npm ci in webapp/viewer
# data/ (git-ignored) must hold the script outputs. Run the pipeline below once, plus the loader's exports:
#   uv run scripts/simulate.py --export-ledger data/replay_days.parquet --ledger-only
#   uv run scripts/order.py --origin 80 --pack 6 --shelf-life 3 --export-explain data/orders_explain.json
#   uv run scripts/stock_hmm.py --export-trace data/stock_trace.parquet --trace-only
make load-local    # initdb/start .pgdata on port 5442, apply pipeline/sql/schema.sql, load every table, verify
make api           # FastAPI on 127.0.0.1:8320 as the read-only role fresh_reader
make viewer        # Vite dev server; proxies /api to :8320 and serves webapp/data at /web/
make report-pdf    # site export (webapp/data) + the Report tab printed to PDF
make check         # ruff, pytest, viewer type-check + build
```

The agent panel needs `SUMOPOD_API_KEY` in the environment or in `.env` (copy `.env.example`; `.env` is git-ignored). Agent evals run against a live API with `cd webapp && EVAL_API_URL=http://127.0.0.1:8320 uv run --project .. --extra app python -m api.evals` (start the API with `AGENT_RATE=100/minute` for them). Each app (`/demo`, `/indo`) has its own assistant, selected by `app` in the chat request. The agent's answers to the questions the UI can send without typing are cached on disk (`.cache/agent_starters.json`); `uv run --extra app python -m api.analyst warm` (with `PYTHONPATH=webapp`, from the repo root) fills in the missing ones, paced by `AGENT_WARM_PAUSE` seconds (default 12), and `webapp/deploy/deploy.sh` runs it in the background after each deploy. Stop the database with `make db-down`.

---

# Method write-up (open-fresh-ordering)

Forecast fresh demand as a distribution, recover the demand that stockouts hid, turn the distribution into profit-maximising store orders under case-pack, shelf-life, lead-time and shelf-capacity limits, and replay the result day by day to see what it changes in waste, availability and margin.

This is an experiment with reproducible scripts, not an installable tool: it measures what each step of fresh ordering is worth on one public dataset. The scripts are small, standalone and run with `uv run`; each writes a `metrics.json` and figures, so every number below can be rerun. They run on any data with the same columns, but the results describe this dataset. MIT licence.

**Code:** [github.com/dzakybd/open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering) · **Demo:** [huggingface.co/spaces/dzakybd/open-fresh-ordering](https://huggingface.co/spaces/dzakybd/open-fresh-ordering) (a static page built from the results in `results/`, with a newsvendor calculator; no install)

> **TL;DR**
>
> - **Data:** [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) (CC BY 4.0): hourly sales of perishable SKUs in Chinese online-grocery stores, with an hourly stockout flag. I use all 161 SKUs of each of 4 stores in one city: 647 series, 97 days.
> - **What it shows:** 44.7% of series-days had at least one stockout hour. Recovering the hidden demand moves the daily error of a stockout day from 34.2% to 19.0% on a test with known answers. LightGBM quantile models cross on 37.7% of forecasts, sorting fixes that, and conformal recalibration moves 80% interval coverage from 78.3% to 79.8%. A newsvendor that knows a unit has several days of shelf life earns 1.3 to 1.9% more profit than a naive or safety-stock rule at the same fill rate, and cuts waste by 34 to 43%. When shelf life is one or two days, or lead time is two days, the gap is far larger.
> - **Honest framing:** the data is public Chinese online-grocery data from one retailer (Dingdong Maicai), not a store-based supermarket. It has no costs, no pack sizes and no shelf lives, so all of those are assumptions, stated and swept. "True demand" in the replay is itself an estimate.
> - **What it is not:** a forecast of what a retailer would save. Gains are measured against policies I wrote.

## What each script answers

| Question | Script |
|---|---|
| How much of this item should a store order today, with this pack size and shelf space? | `order.py` |
| If the ordering rule changed, what happens to waste, lost sales and margin? | `simulate.py` |
| Do sales understate demand because items run out? By how much? | `audit.py`, `uncensor.py` |
| Are the quantile forecasts consistent and calibrated, or do they cross and under-cover? | `forecast.py` |
| Does a wrong book stock cost money, and does a filter on counts fix it? | `stock_hmm.py` (synthetic) |
| What moves demand (weekday, holiday, rain, heat, promotion, discount), and does weather help the forecast and the order? | `context_effects.py` |
| Does the holiday flag match the official 2024 China calendar, and which city is city 0? | `local_context.py` |

## How it works, step by step

| Step | Script | Output |
|---|---|---|
| 1. Get the data | `fetch.py` | cached subset in `data/` (gitignored), dataset card facts |
| 2. Audit | `audit.py` | gaps, zeros, stockout share, censoring, ADI / CV², outliers |
| 3. Recover latent demand | `uncensor.py` | daily demand with stockout hours filled by the in-stock-hour share, and a ground-truth check |
| 4. Probabilistic forecast | `forecast.py` | 19 quantiles per series-day from seven models, WAPE, bias, pinball, CRPS, coverage, crossing rate |
| 5. Orders | `order.py` | newsvendor order per series with pack rounding, shelf cap, lead time, review period, current stock |
| 6. Replay | `simulate.py` | FIFO ageing replay of eight policies, bootstrap intervals, sensitivity, ROI illustration |
| 7. Stock reliability (synthetic) | `stock_hmm.py` | hidden-Markov filter on a deliberately corrupted stock record |

```bash
git clone <this repo> && cd open-fresh-ordering
uv run scripts/fetch.py --city 0 --n-stores 4        # downloads about 115 MB from the Hugging Face hub, once
uv run scripts/audit.py
uv run scripts/uncensor.py
uv run scripts/forecast.py --h 1                     # about 2 min on a laptop CPU
for h in 2 3 4 5; do uv run scripts/forecast.py --h $h --no-figures --skip-sales-model; done
uv run scripts/order.py --origin 80 --pack 6 --shelf-life 3
uv run scripts/simulate.py                           # about 30 s
uv run scripts/stock_hmm.py                          # about 1 min
uv run --with pytest --with numpy pytest             # 17 tests
```

The forecast files for horizons 2 to 5 exist because the ordering rule needs the distribution of demand over a unit's whole selling window, not only over tomorrow (see step 5).

## Data used

- **FreshRetailNet-50K**, Dingdong-Inc, Hugging Face revision `c374e85975c82816c495acfa904cc55ab14a47d3`. 50,000 store-SKU series, 898 stores in 18 cities, 865 perishable SKUs, 90 training days plus 7 evaluation days (2024-03-28 to 2024-07-02), hourly sales and hourly out-of-stock flags, plus discount, holiday and activity flags and weather. Released 5 August 2025. **Licence: CC BY 4.0** (read from the dataset card by `fetch.py`, also recorded in `results/fetch/metrics.json`). Paper: Wang et al., [arXiv:2505.16319](https://arxiv.org/abs/2505.16319). Downloaded only with `huggingface_hub`.
- **Where it comes from.** Dingdong Maicai (叮咚买菜), an online grocer headquartered in Shanghai, China. The 18 cities are anonymised (`city_id` 0-17, no coordinates). City 0 has 290 of the 898 stores. Matching its daily weather against the Open-Meteo archive for 19 candidate cities narrows it to the Shanghai/Jiangsu/Zhejiang region (first in 99% of daily bootstrap runs, 94% of weekly ones), not to one city: Shanghai scores best day by day (0.276) but Nantong is at 0.275. The dataset's weather looks smoothed, which caps the match (`local_context.py`, `results/local/metrics.json`).
- **Calendar trap.** `holiday_flag` matches the official 2024 calendar (State Council notice) on 95 of 97 days, but marks the make-up working days 2024-04-28 and 2024-05-11 as days off.
- **My subset:** city 0, the 4 stores with the most SKUs (store ids 18, 182, 235, 263; 164, 160, 162 and 161 SKUs), every SKU kept. 647 series, 62,759 series-days, none missing.
- **Units.** `sale_amount` is "after global normalization (multiplied by a specific coefficient)", so the real unit is unknown. The scripts multiply by 10 and call that "units"; a typical series sells 7.7 units a day (p10 4.4, p90 23.9). Every cost, price and pack size below is stated in those units.

**Not in the data:** unit costs, selling prices, pack sizes, shelf lives, lead times, delivery schedules, stock on hand, orders or write-offs. They are assumptions in this repo; the sensitivity runs show what moves when they change.

## Experimental setup

| | |
|---|---|
| Subset | 4 stores, 647 series, 97 days (day index 0 to 96) |
| Demand | recovered daily demand from `uncensor.py`; the profile is learned on days 0 to 44 only |
| Forecast | LightGBM global model, refit every 7 days on data known at the time; features are lags, rolling means, weekday, discount, holiday and activity flags, category; no weather (the dataset has only observed weather, not a forecast); first scored origin is day 54, last is day 95 |
| Calibration | the 14 days before each block, held out from the fit |
| Replay | counted days 55 to 92 (38 days); decision at the end of day o, delivery at the start of day o + lead time |
| Assumed economics | price 1.00, unit cost 0.70 (30% gross margin), no salvage, 60% of customers switch store after a stockout and each switch costs one more unit margin |
| Assumed operations | shelf life 3 days, lead time 1 day, daily review, case pack 6 units, shelf capacity 2 days of mean demand |

## Results at a glance

| Step | Question | Result | Checked against |
|---|---|---|---|
| Audit | How much is censored? | 44.7% of series-days have a stockout hour; 19.9% of store hours are out of stock; 49.3% of series have at least one fully out-of-stock day | the dataset's own flags (hourly sums match daily sales on all but 12 rows) |
| Uncensor | Can hidden demand be recovered? | on blanked-out in-stock days WAPE 34.2% (naive) to 19.0%, bias -34.2% to +1.3% | known totals, semi-synthetic |
| Forecast | Is the model better, and calibrated? | WAPE 31.8% vs 35.2% (7-day mean); CRPS 24.4% vs 27.2%; 80% interval covers 79.8% vs 74.7% | rolling-origin backtest, 27,174 forecasts |
| Crossing | Do independent quantile models cross? | 37.7% of forecasts; 0% after sorting | the data |
| Order | Does pack rounding cost money? | 2.1% of expected profit; evaluating both neighbouring packs beats nearest rounding by 0.08% | expected-profit curve, tests |
| Replay | What changes versus a rule with the same fill rate? | waste 1.49% to 0.99% (-34%) and profit +1.3% versus the naive rule; waste 1.72% to 0.99% (-43%) and profit +1.9% versus point forecast plus safety stock | 300 bootstrap resamples of series |
| Stock | Does a wrong book stock cost money? (synthetic) | fill rate 79.8% on book stock, 93.6% when counts reset it, 94.0% with the filter, 94.3% with the true stock | corruption known by construction |

## 1. Audit: how much of the sales data is censored

`audit.py` profiles the 647 series. There are no gaps or duplicates and no negative sales. The hourly sums differ from the daily total on 12 rows.

| | |
|---|---|
| Series-days with at least one out-of-stock hour (06:00 to 22:00) | 44.7% |
| Share of store hours flagged out of stock | 19.9% |
| Series-days out of stock 8 hours or more | 18.3% |
| Series-days out of stock all 16 hours | 1.9% |
| Series with at least one fully out-of-stock day | 49.3% |
| Median series: share of days with a stockout | 43.3% (p90 61.9%) |
| Zero-sale days | 2.3%, of which 63.2% had stockout hours |
| Sales recorded in hours flagged out of stock | 3.2% |
| Mean sales on stockout days over clean days | 1.07 |
| Intermittency (Syntetos-Boylan) | 580 smooth, 63 erratic, 3 lumpy, 1 intermittent; median ADI 1.01 |
| Robust z > 5 days | 0.6% (374 rows), largest 47.5 times the series median |

![Audit: stockout hours per day, stockout share by hour, ADI against CV², and the daily total with the stockout share.](results/audit/audit.png)

**What it means.** These series sell almost every day, so the problem is not intermittency, it is censoring. Stockout days sell slightly more than clean days (1.07 times), not less: busy days run out. A stockout therefore flags high demand while hiding part of it, and a model trained on raw sales learns the wrong level.

**How it was checked:** the audit reads the dataset's own flags, so the checks are internal (hourly sums, flag counts agree with the stock count on every row). There is no outside source for how real the flags are. **Failure analysis and limits:** the out-of-stock flag is an hourly status from the retailer's system. I treat only hours 06:00 to 22:00 as censored; the flags at night (up to 44% of series-days) are not used. Outliers are kept because promotions and holidays are real demand.

## 2. Recovering demand hidden by stockouts

For each series, `uncensor.py` learns the share of daily sales that falls in each hour from fully-in-stock days (first 45 days only), shrunk toward the pooled profile with 10 pseudo-days. A day's demand is then its observed sales divided by the share of the profile that fell in hours that were in stock. The estimate is never below observed sales and the multiplier is capped at 4. Days with an in-stock share below 0.25 are marked low confidence.

**How it was checked, with known answers.** Real stockouts have no ground truth, so I made one: take fully-in-stock days after day 44, blank out the hours of a real stockout mask from another series-day, and compare the recovered total with the untouched one (96,045 cases, 5 random masks each).

| In-stock share of the day | Cases | Naive WAPE | Naive bias | Pooled profile WAPE | Series profile WAPE | Series profile bias |
|---|---|---|---|---|---|---|
| below 0.25 | 8,336 | 88.2% | -88.2% | 39.6% | 38.3% | +1.7% |
| 0.25 to 0.5 | 17,531 | 59.3% | -59.3% | 33.8% | 32.8% | +1.5% |
| 0.5 to 0.75 | 29,697 | 35.9% | -35.9% | 21.5% | 19.6% | +1.6% |
| 0.75 to 1 | 40,481 | 11.7% | -11.7% | 9.9% | 8.8% | +0.8% |
| all | 96,045 | 34.2% | -34.2% | 20.3% | 19.0% | +1.3% |

![Uncensor: error by in-stock share, bias, and one series observed against recovered.](results/uncensor/uncensor.png)

**On the real data:** the method adds 26.4% to total sales (750,989 to 949,292 units) and 56.9% on stockout days. 31.6% of series-days gain more than 20%, and 3.7% are low confidence.

**Failure analysis and limits.** The test removes hours at random with respect to demand, and the profile is estimated on the same kind of days, so it flatters the method. Real stockouts happen on busy days and may have a different intraday shape; that error is not measured and could go either way. The 26.4% uplift on real data is a model output with no ground truth. One series in the figure (id 0) shows the cap at work: a day whose observed sales of about 70 units become about 260. A single estimate like that should not be read on its own.

## 3. Probabilistic forecasts: crossing, calibration, conformal

`forecast.py` runs a rolling-origin backtest of the demand over the next `h` days (here `h = 1`). Origins 54 to 95, 647 series, 27,174 forecasts. Seven models, all scored against recovered demand:

| Model | WAPE (p50) | Bias (p50) | Pinball | CRPS | 80% coverage | 90% coverage |
|---|---|---|---|---|---|---|
| `ma7_sales`: 7-day mean of observed sales, empirical residual quantiles | 36.6% | -20.2% | 14.6% | 29.3% | 62.7% | 71.9% |
| `ma7_rec`: the same on recovered demand | 35.2% | -7.2% | 13.6% | 27.2% | 74.7% | 84.0% |
| `snaive_rec`: same weekday last week, recovered | 44.7% | -1.0% | 17.3% | 34.6% | 74.2% | 83.7% |
| `lgbm_sales`: LightGBM trained on observed sales | 34.2% | -19.2% | 13.6% | 27.1% | 66.5% | 77.7% |
| `lgbm_raw`: LightGBM, one model per level, recovered demand | 31.9% | -7.2% | 12.2% | 24.4% | 78.3% | 88.1% |
| `lgbm_sorted`: after sorting | 31.8% | -7.2% | 12.2% | 24.4% | 78.3% | 88.1% |
| `lgbm_conf`: after split-conformal recalibration | 31.8% | -8.3% | 12.2% | 24.4% | 79.8% | 89.7% |

Pinball and CRPS are shares of mean demand; CRPS is approximated as twice the mean pinball loss over the 19 levels 0.05 to 0.95. The LightGBM mean model, used by the point-forecast policy, has WAPE 36.4% and bias +4.2%.

![Forecast: calibration curves, CRPS by model, and the worst quantile crossing.](results/forecast/forecast.png)

**Three findings.**

1. **Censoring costs more than the model choice.** Training on observed sales gives a bias of -19.2% against recovered demand, close to the 7-day mean's -20.2%. The same LightGBM on recovered demand has WAPE 31.8% against 34.2% and 80% coverage of 78.3% against 66.5%.
2. **Independent quantile models do cross.** 37.7% of forecasts have at least one lower quantile above a higher one; the inversions add up to 3.2% of the median forecast. None has the 5% quantile above the 95% one. Sorting along the level axis removes every crossing and does not change pinball loss at three decimals (it can only lower it; the test checks that).
3. **Conformal recalibration is small here.** The 80% interval covers 79.8% (78.3% before) and the 90% interval 89.7% (88.1%). By volume tercile, 80% coverage goes 76.9, 79.0, 79.0% to 77.8, 80.5, 81.1%. The raw model was already close; the correction matters most where the base model is far off, as the unit test with a deliberately narrow forecaster shows (coverage 0.8 restored from below 0.7).

**Longer horizons** (sum of the next 2 to 5 days) are needed by the ordering rule: LightGBM sorted has WAPE of 26.0, 23.8, 22.6 and 21.7% for 2, 3, 4 and 5 days, against 29.6, 27.1, 25.8 and 24.7% for the 7-day mean (`results/forecast/metrics_h*.json`).

**How it was checked.** Rolling origin with the model refit every 7 days on data known then; the calibration days are never in the fit; the target at each origin is not in the features. I also scored on days with no stockout hour (15,769 rows), where observed sales are the truth. There `lgbm_sales` looks best (WAPE 27.5% against 30.2%), because fully in-stock days are quiet days and a model that under-predicts is rewarded on them. I do not use that set for decisions.

**Failure analysis and limits.** The target is recovered demand, so these errors include the recovery error from step 2. Calibration is marginal over series, not per series: the low-volume tercile stays below the target coverage. Weekly seasonality rests on 14 weeks of data. The discount and holiday flags are used as if known in advance. The model never sees prices, only the discount.

## 4. Orders: a newsvendor that knows about shelf life

`order.py` turns a quantile forecast into an order for each series.

**The textbook model.** With selling price p, unit cost c, salvage s and a penalty for each lost unit beyond the lost margin (the chance a customer switches store times the margin they would have brought), the cost of one unit too few is Cu = (p - c) + penalty and of one too many is Co = c - s. The profit-maximising stock is the demand quantile at Cu / (Cu + Co). With my costs Cu = 0.48, Co = 0.70, so the quantile is 0.41, below the median. For a 30% margin and no salvage, the best single-period stock is lower than expected demand, which surprises people who think in availability targets.

**Why I do not use it as it is.** With a shelf life of three days, a unit left over tonight is mostly sold tomorrow, not binned. Charging it the full overage cost under-orders. In the replay this textbook version (`c1`) reaches only 75.9% fill rate against 94.3% for the version below.

**The shelf-life-aware version.** Units are sold oldest first. A unit at position x in that queue earns Cu if horizon demand D_h reaches x, and costs Co only if demand over its whole life D_w stays below x. The best position solves Cu * P(D_h > x) = Co * P(D_w < x), where D_h covers the lead time plus review period minus one day and D_w covers lead time plus shelf life minus one day. Both distributions come from the quantile forecasts (`forecast.py --h` for each). The order is that position minus the inventory position (usable stock plus orders on the way), capped by shelf capacity and rounded to a pack.

**Pack rounding.** Expected profit is concave in the order, so the best pack multiple is one of the two multiples next to the continuous optimum. `order.py` evaluates both and picks the better, which is not always the nearest one.

Example run, origin day 80, all 647 series, conformal quantiles, pack 6, shelf capacity 2 days, inventory position 0.4 days of mean demand:

| | |
|---|---|
| Units ordered (packs, cap, rounding applied) | 11,496 |
| Units ordered without pack or cap | 11,774 |
| Series where the shelf cap binds | 8.2% |
| Series with a zero order | 0.9% |
| Expected profit lost to pack rounding | 2.1% |
| Series where the better neighbour is not the nearest pack | 7.4% |
| Expected profit, both neighbours vs nearest rounding | 2,579.1 vs 2,577.0 (+0.08%) |

![Order: expected profit against order quantity for one series with the pack multiples marked, and the order as a multiple of mean demand.](results/order/order.png)

**How it was checked:** unit tests (`tests/test_core.py`) confirm that the order is the critical-ratio quantile for uniform demand, that the pack choice equals a brute-force search over 11 multiples, that the shelf cap holds, and that with a one-day shelf life the rule equals the textbook one. **Limits:** the rule is a marginal analysis under FIFO and treats later deliveries as sitting behind the unit; it does not solve the full dynamic program that a production system would (a dynamic program plus an integer program across SKUs sharing a truck or a shelf). Shelf capacity is applied per SKU, not shared between SKUs.

## 5. Replay: what the orders do to waste, availability and margin

`simulate.py` replays days 55 to 92 for the 647 series with FIFO ageing. Demand is the recovered demand. Forecasts for each decision are the ones made with data known then.

| Policy | Waste, % of units bought | Lost sales, % | Fill rate, % | Gross margin | Margin, % of sales | Profit after stockout penalty |
|---|---|---|---|---|---|---|
| a. naive: 7-day mean of historical sales | 0.15 | 27.6 | 72.4 | 81,477 | 29.9 | 62,820 |
| a2. naive: 7-day mean of its own sales | 0.02 | 44.1 | 55.9 | 63,036 | 30.0 | 33,166 |
| b. point forecast + 95% safety stock | 1.63 | 6.0 | 94.0 | 101,977 | 28.8 | 97,917 |
| c1. textbook newsvendor, LightGBM quantiles | 0.10 | 24.1 | 75.9 | 85,504 | 29.9 | 69,211 |
| c0. shelf-aware newsvendor, empirical quantiles | 0.69 | 8.9 | 91.1 | 101,162 | 29.5 | 95,147 |
| c. shelf-aware newsvendor, LightGBM quantiles | 1.04 | 5.7 | 94.3 | 103,831 | 29.3 | 99,984 |
| d. shelf-aware newsvendor, conformal quantiles | 0.99 | 5.7 | 94.3 | 103,949 | 29.3 | 100,091 |
| oracle (knows demand) | 0.01 | 5.1 | 94.9 | 107,092 | 30.0 | 103,655 |

Currency units at price 1.00 per unit, summed over 647 series and 38 days. The oracle is not 0% lost sales because the shelf cap and pack size limit what it can hold.

![Replay: waste, fill rate and profit by policy, and the waste against fill-rate frontier.](results/simulate/policies.png)

**Read the comparison at equal availability.** Policies a and c1 look cheap on waste because they run out of stock. The fair question is how much waste each needs to reach the same fill rate. I tuned a multiplier on policy a and the service level of policy b until their fill rate matched policy d's (94.3%):

| | Parameter | Waste % | Fill rate % | Gross margin | Profit after penalty | Waste cut by d | Profit gain of d, 95% CI |
|---|---|---|---|---|---|---|---|
| a, scaled 2.61 times | 2.61 | 1.49 | 94.3 | 102,660 | 98,802 | 34% | +1.3% (0.6 to 2.0) |
| b at 97.0% service | 0.97 | 1.72 | 94.3 | 102,077 | 98,220 | 43% | +1.9% (1.1 to 3.1) |
| d | | 0.99 | 94.3 | 103,949 | 100,091 | | |

The intervals come from 300 bootstrap resamples of the 647 series. Policy d against the unscaled b: waste -0.64 points (-1.00 to -0.36), profit +2.2% (1.4 to 3.3). Against the unscaled naive rule a, profit is 59% higher (56 to 63), but that gap is the naive rule running out of stock and should not be quoted as a saving. Against the single-period newsvendor c1 it is 45% higher. Conformal over sorted quantiles (d against c): profit +0.1% (0.01 to 0.21).

**Where the gain is larger.** Everything above uses a 3-day shelf life and daily delivery, the gentlest case for a safety-stock rule. Sensitivity, same assumptions otherwise (waste % / fill rate % / profit after penalty):

| Case | b: point + safety stock | d: shelf-aware newsvendor | d over b, profit |
|---|---|---|---|
| shelf life 1 day | 39.4 / 94.0 / -59,199 | 11.2 / 75.7 / 43,772 | b loses money |
| shelf life 2 days | 7.4 / 94.0 / 82,175 | 2.8 / 90.9 / 89,591 | +9.0% |
| shelf life 3 days (base) | 1.6 / 94.0 / 97,917 | 1.0 / 94.3 / 100,091 | +2.2% |
| shelf life 5 days | 0.2 / 94.0 / 101,470 | 0.2 / 94.8 / 102,926 | +1.4% |
| lead time 2 days | 6.9 / 95.4 / 86,072 | 2.7 / 93.3 / 94,052 | +9.3% |
| order every 2 days | 12.3 / 95.6 / 69,492 | 3.2 / 89.9 / 86,578 | +24.6% |

With one-day shelf life d does not chase availability: its fill rate falls to 75.7%, because the cost of binning a unit exceeds the cost of missing a sale. The full grid over margin (20, 30, 40, 50%) and shelf life (1, 2, 3, 5 days), and the one-factor runs (pack 1 and 12, no switching penalty, 20% salvage, tighter shelf, b service target 90%), are in `results/simulate/metrics.json` and `sensitivity.png`. In every cell with a positive profit for b at shelf life 2 or more, d is ahead by 1.4% to 24.9%. Going from pack 6 to pack 12 costs every policy 6.2 to 7.5 points of fill rate (d: 95.5% at pack 1, 94.3% at pack 6, 88.1% at pack 12).

![Sensitivity: profit of d over a, profit of d over b, and waste of d minus b, over margin and shelf life.](results/simulate/sensitivity.png)

**An illustration in money, with assumptions stated.** Assuming an average selling price of 2.00 per unit, 161 SKUs per store, and the 38 counted days repeating all year, policy d against the equal-availability alternatives:

| Against | Gross margin gain, per store per year | Waste avoided, units per store per year |
|---|---|---|
| a scaled to 94.3% fill | 6,193 | 4,424 |
| b at 97.0% service | 8,989 | 6,422 |

These scale linearly with the assumed price per unit and with the number of SKUs. A price of 2.00 per "unit" is arbitrary because the unit itself is unknown. Treat the table as a formula, not an estimate for any store.

**How it was checked.** Unit tests cover FIFO order, write-off at exactly the shelf life and the cap; the oracle is a ceiling that d reaches within 3.4% (profit -3.4%, 95% CI -4.2 to -2.8); a bootstrap over series gives the intervals; the textbook rule agrees with the shelf-aware one at a one-day shelf life.

**Failure analysis and limits.**

- Demand in the replay is recovered demand, which is a model; any policy that fits that model's quirks looks good. The 38 counted days are a short window, and the bootstrap resamples series, so it ignores the uncertainty of the days.
- Policy a2 (naive on its own sales) shows the self-reinforcing trap: its fill rate drops to 55.9% because every stockout lowers the next order. It is shown for that reason, not as a baseline to beat.
- The forecasts feed on recovered demand history from the dataset, not from the replay's own stockouts, so the replay does not capture the loop in which a policy's stockouts censor the data its model learns from. In production this loop needs the uncensoring step to run continuously.
- No substitution between SKUs, customers do not pick the freshest unit (FIFO is optimistic), no markdowns before expiry, and the cap is applied per SKU.
- The newsvendor's price and cost are one pair for every SKU. Real margins vary and the gain is concentrated in low-margin, short-life items.

## 6. Stock reliability: a hidden-Markov filter on a synthetic corruption

The dataset has no stock records, so this step is a demonstration on a corruption I made up, and says nothing about real stores. In the replay of policy d, on 15% of series-days 40% of the shelf disappears without being recorded. The book stock (deliveries minus sales minus recorded write-offs) never learns that. A staff count (truth plus noise of one unit) is available every 3 days. The filter keeps a probability over integer stock levels, predicts with the known flows and the loss model, and updates on each count. The posterior mean replaces the stock in the order. Three seeds.

| Stock used for the order | MAE of the estimate, units | Fill rate % | Waste % | Profit after penalty |
|---|---|---|---|---|
| true stock | 0 | 94.3 | 0.81 | 100,525 |
| book stock only | 8.6 | 79.8 | 0.25 | 75,769 |
| book stock reset at each count | 1.17 | 93.6 | 0.76 | 99,338 |
| HMM filter | 1.15 | 94.0 | 0.81 | 99,904 |

![Stock HMM: true, book and filtered stock for one series, and profit by stock estimate.](results/stock_hmm/stock_hmm.png)

A drifting book stock costs 14.5 points of fill rate and 24.6% of profit (75,769 against 100,525). Counts recover almost all of it; the filter adds 0.6% of profit over simply resetting at counts (99,904 against 99,338). **Limits:** the filter is given the true loss process, so this is a best case. A model with the wrong loss rate would do worse, and I did not test that. The gain over the simple reset is small because counts come every 3 days and are precise.

## Limits, in one place

- **One Chinese online grocer.** This is online-grocery data from one retailer (Dingdong Maicai) in 2024, in one anonymised city. Assortment, shelf life, delivery rhythm and customer behaviour differ in other markets and in store-based supermarkets. The scripts run on any data with the same columns, but no number here transfers.
- **Costs, packs, shelf life and lead time are assumed.** They are swept, not measured.
- **Recovered demand is a model.** Its test uses random masks; its real-stockout error is unknown.
- **Short window, few stores.** 97 days, 4 stores in one city, 38 counted days in the replay.
- **Single-SKU decisions.** No shared shelf, truck or supplier constraints, no substitution, no promotions chosen by the optimiser.
- **No time-series foundation model.** I tried zero-shot Chronos-Bolt as an extra baseline, but the weights download stalled in this environment, so there is no result and the script is not included. It would be the first thing to add.
- **Gains are against policies I wrote.** They show where the method helps and by roughly how much under stated assumptions, not what a retailer's current process loses.

## Layout

```
scripts/                 fetch, audit, uncensor, forecast, order, simulate, stock_hmm, fresh_core, context_effects, local_context
tests/                   test_core.py (17 tests: newsvendor math, pack rounding, FIFO ageing, conformal coverage, crossing), test_load.py, test_api.py
results/                 metrics.json and figures from the runs described here
context/local/           2024 China holiday calendar, its sources, and the Open-Meteo weather cache for the city match
docs/                    write-up drafts, console spec and API contract
report.md                client readout, rendered by the console's Report tab
pipeline/                freshops loader (load, export, pilot, site), sql/schema.sql, report scripts
webapp/                  api/ (FastAPI + agent), viewer/ (Vite TS console), deploy/, data/ (site export)
space/                   Hugging Face static Space: build.py packs results/ into space/data, index.html is the page
data/                    gitignored cache
```

## References

- Wang et al., *FreshRetailNet-50K: a stockout-annotated censored demand dataset for latent demand recovery and forecasting in fresh retail*, [arXiv:2505.16319](https://arxiv.org/abs/2505.16319).
- Chernozhukov, Fernandez-Val, Galichon, *Quantile and probability curves without crossing*, Econometrica 78(3), 2010.
- Romano, Patterson, Candes, *Conformalized quantile regression*, NeurIPS 2019.
- Gneiting, Raftery, *Strictly proper scoring rules, prediction, and estimation*, JASA 102, 2007 (CRPS and pinball loss).
- Syntetos, Boylan, *The accuracy of intermittent demand estimates*, International Journal of Forecasting 21(2), 2005 (ADI / CV² classes).

## Licence

MIT, see `LICENSE`. The dataset keeps its own licence, CC BY 4.0, with attribution to Dingdong-Inc.
