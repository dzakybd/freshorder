# How much fresh demand do these 4 stores never see, and what should they order tomorrow?

**A client with 4 fresh stores sent 97 days of hourly sales with stockout flags. We audited the extract, found what it hides, built forecast → order → replay around that, and handed back a console the store and the CFO can use.** [Open the console](https://freshorder.dzaky.ai.id/demo/overview) · [Ask the agent](https://freshorder.dzaky.ai.id/demo/overview?agent=1) · [Explore the database](https://freshorder.dzaky.ai.id/demo/database) · [Downloads](https://freshorder.dzaky.ai.id/#/downloads) · [Repository](https://github.com/dzakybd/freshorder)

> [!NOTE]
> **Public data.** The "client's extract" is the public dataset FreshRetailNet-50K (Dingdong-Inc, CC BY 4.0), used here as if a client had sent it. No client, store or product in this report is real beyond what that dataset contains, and the data has no product names, so series are labelled by store, SKU id and category ids (for example `S18 · SKU 4 · cat 29/78`).

🧭 **The story, in order:** 📦 [the data](#-1-the-data) → 🪤 [the trap in it](#-2-the-data-trap-sales--demand) → ⚙️ [a method built around the trap](#-3-method-built-around-the-trap) → 📍 [results](#-4-results) → 🎯 [how accurate it is](#-5-how-accurate-is-it) → 💼 [what it means for a store and a CFO](#-6-what-it-means-for-a-store-and-a-cfo) → 🏗️ [the system](#-7-the-system-stack-agent-and-database) → 🚧 [limits](#-8-limits).

> [!TIP]
> **Words used in this report**
> - **Fill rate:** the share of demand that was sold. 100% minus the lost-sales rate.
> - **Waste (shrink):** units written off because they passed their shelf life, as a share of units bought.
> - **Censoring:** when an item is out of stock, sales stop but demand does not. Sales are then a censored (cut-off) view of demand.
> - **Quantile:** the 80% quantile of tomorrow's demand is the amount demand stays below 8 days out of 10.
> - **Newsvendor:** the classic rule for perishable orders: stock up to the demand quantile where the cost of one unit too few equals the cost of one unit too many.
> - **Critical ratio:** that quantile level, $C_u / (C_u + C_o)$.
> - **Pack (case pack):** the supplier's fixed unit of delivery; orders are whole packs.
> - **Shelf life:** days a unit can be sold before it is written off.
> - **Lead time:** days between placing an order and the delivery on the shelf.
> - **Conformal recalibration:** shifting each forecast quantile by an amount measured on recent held-out days, so an 80% interval really covers about 80%.

## 📦 1. The data

The client sent one extract: hourly sales per item per store, with an hourly out-of-stock flag.

| | What we got |
|---|---|
| 🗂️ Source | FreshRetailNet-50K, Hugging Face revision `c374e85`, licence **CC BY 4.0** ([Wang et al.](https://arxiv.org/abs/2505.16319), arXiv 2505.16319). Public data, used as the client's extract |
| 🌏 Origin | Dingdong Maicai, an online grocer headquartered in Shanghai, China. The 18 cities are anonymised; city 0 has 290 of the 898 stores. Its weather points to the Shanghai/Jiangsu/Zhejiang region, not to one city ([below](#-calendar-weather-and-promotions)) |
| 🏬 Stores | City 0, stores **18, 182, 235 and 263**, with 164, 160, 162 and 161 SKUs: every SKU kept |
| 📈 Series | **647** store-SKU series, **62,759** series-days |
| 📅 Days | 97 days, 2024-03-28 to 2024-07-02 (90 training days plus 7 evaluation days in the source) |
| ⏱️ Grain | Daily sales plus 24 hourly sales and 24 hourly stock flags per day; discount, holiday and activity flags |
| ✅ Quality | No missing days, no duplicate series-days, no negative sales; the hourly sums differ from the daily total on 12 rows |

**What is in the extract, and what is not.** A forecast can be built from what is there. An order cannot, until the missing columns are assumed:

| In the extract | Not in the extract (assumed here, then swept) |
|---|---|
| ✅ Daily and hourly sales | ❌ Unit costs and selling prices |
| ✅ Hourly out-of-stock flags | ❌ Case-pack sizes |
| ✅ Discount, holiday and activity flags | ❌ Shelf lives |
| ✅ Category ids (no product names) | ❌ Lead times and delivery days |
| ✅ Observed weather (no forecast) | ❌ Stock on hand, orders, write-offs |

> [!WARNING]
> **Units are normalised.** `sale_amount` is scaled by an unpublished coefficient. The scripts multiply it by 10 and call that a "unit": a typical series sells 7.7 units a day (p10 4.4, p90 23.9). Every money figure below is therefore a formula with an assumed price, not an amount.

## 🪤 2. The data trap: sales ≠ demand

> **Claim.** Almost half of the extract is censored. On 44.7% of series-days the shelf was empty for at least one hour, so the sales column understates demand exactly on the days that matter most.

<table class="kpi">
<tr>
<td align="center"><b class="bad">44.7%</b><br>of series-days had a stockout hour<br><sub>06:00 to 22:00</sub></td>
<td align="center"><b class="bad">19.9%</b><br>of store hours were out of stock<br><sub>18.3% of days lost 8 hours or more</sub></td>
<td align="center"><b class="bad">49.3%</b><br>of series had a fully empty day<br><sub>all 16 hours flagged</sub></td>
<td align="center"><b>1.07×</b><br>stockout days sell vs clean days<br><sub>busy days run out</sub></td>
</tr>
</table>

🔎 **The counter-intuitive proof.** If stockouts were random, stockout days would sell less. They sell **1.07 times** as much as clean days. Busy days run out, so a stockout flags high demand while hiding part of it. A model trained on the sales column learns a level that is too low, and learns it most on the busiest days.

![One real series-day: hourly sales stop when the shelf is flagged empty in the evening; sales stop while demand goes on, so the recovered total is well above the sold total](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/01_trap_one_day.svg)

*One real day from the extract (`pipeline/scripts/report_figures.py`): sales stop when the flag goes on, demand does not.*

📉 **It is not an intermittency problem.** Only 2.3% of series-days sold nothing, and 63.2% of those had stockout hours. By the Syntetos-Boylan classes, 580 of 647 series are smooth (63 erratic, 3 lumpy, 1 intermittent; median ADI 1.01). These items sell nearly every day; the problem is censoring, not sparse demand.

![Audit: stockout hours per day, stockout share by hour, ADI against CV², and the daily total with the stockout share](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/audit.png)

🪤 **Six more traps, each found in the results:**

- **(a) The scoring trap.** Scored only on stockout-free days, the model trained on raw sales looks best: WAPE 27.5% against 30.2% for the same model on recovered demand. Stockout-free days are quiet days, and quiet days reward a model that under-forecasts. That score is not used for any decision.
- **(b) The waste-looks-good trap.** The naive rule (7-day mean of sales) has only 0.15% waste, at a 72.4% fill rate. It wastes little because it runs out. Waste is only comparable at equal availability (section 5).
- **(c) The feedback loop.** Ordering what you sold last week (policy a2, the naive rule fed by its own sales) collapses to a 55.9% fill rate: each stockout lowers the next order.
- **(d) Night flags.** Flags outside 06:00 to 22:00 are frequent and are not used; only the 16 store hours count as censored.
- **(e) Units.** `sale_amount` is normalised, so every money figure is a formula, not an amount (section 6).
- **(f) The holiday flag.** China moves working days around public holidays (make-up working days, 调休). `holiday_flag` matches the official 2024 calendar on 95 of 97 days but marks two make-up working days as days off: **2024-04-28** (Sun) and **2024-05-11** (Sat). The third, 2024-04-07, is correctly a working day, so the flag is inconsistent, and all 18 cities share it. Demand on make-up days is +14.2% against normal weekdays (95% CI +10.4% to +18.4%), inside the normal-weekday range and below every normal Sunday: a model reading the flag treats working days as days off.

## ⚙️ 3. Method: built around the trap

![Five steps, each with the check behind it: audit, uncensor, forecast, order, replay](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/02_method.svg)

*Every number on the sketch is read from `results/*/metrics.json` (`pipeline/scripts/report_figures.py`).*

### 1️⃣ Recover the demand stockouts hid

For each series, learn the share $\pi_h$ of a day's sales that falls in hour $h$, from fully in-stock days in the first 45 days only, shrunk toward the store-wide profile $\bar\pi_h$ with $k = 10$ pseudo-days:

$$
\pi_h = \frac{n\,\hat\pi_h + k\,\bar\pi_h}{n + k}
\qquad
\hat D = \frac{S}{\sum_{h \in \text{in stock}} \pi_h}
$$

$S$ is the day's observed sales. The estimate is never below $S$, the multiplier is capped at 4, and a day whose in-stock share is below 0.25 is marked low confidence.

**How checked.** Real stockouts have no ground truth, so we made one: take fully in-stock days after the profile window, blank out the hours of a real stockout mask from another series-day, and compare the recovered total with the untouched one (96,045 cases, 5 random masks each).

### 2️⃣ Forecast a distribution, not a number

A global LightGBM model per quantile level, 19 levels from 0.05 to 0.95, refit every 7 days on data known at the time, trained on recovered demand. Independent quantile models can cross (a lower quantile above a higher one), so the levels are **sorted** (a monotone rearrangement, which can only lower pinball loss) and then **recalibrated** by split conformal on the 14 days before each block:

$$
\tilde q_\tau = q_\tau + s \cdot r_{(\lceil (n+1)\tau \rceil)},
\qquad r_i = \frac{y_i - q_\tau(x_i)}{s_i}
$$

The shift is the $\tau$ quantile of the scaled calibration residuals, so the corrected quantile covers at least $\tau$ of the held-out days.

**How checked.** Rolling-origin backtest over origins 54 to 95, 27,174 forecasts, scored against recovered demand with WAPE, bias, pinball loss, CRPS and interval coverage; the calibration days are never in the fit.

### 3️⃣ Order with a newsvendor that knows about shelf life

With price $p$, cost $c$, salvage $v$ and a penalty for a customer who switches store after a stockout, one unit too few costs $C_u = (p - c) + \text{penalty}$ and one unit too many costs $C_o = c - v$. With the assumed economics $C_u = 0.48$ and $C_o = 0.70$, so the textbook critical ratio is 0.41, *below* the median.

That textbook rule charges a leftover unit the full $C_o$. With a shelf life of several days, a unit left tonight is mostly sold tomorrow. Units are sold oldest first, so the unit at queue position $x$ earns $C_u$ if demand over the review horizon $D_h$ reaches it, and is binned only if demand over its whole life $D_w$ stays below it:

$$
C_u \, \mathbb{P}(D_h > x) = C_o \, \mathbb{P}(D_w < x)
$$

$D_h$ covers lead time plus review period minus one day; $D_w$ covers lead time plus shelf life minus one day; both come from the quantile forecasts. The order is $x^*$ minus the inventory position, capped by shelf capacity, then rounded to a pack. Expected profit is concave in the order, so the best pack multiple is one of the **two neighbours** of the continuous optimum; both are evaluated and the better one wins, which is not always the nearest.

**How checked.** Unit tests: for uniform demand the order is the critical-ratio quantile; the pack choice equals a brute-force search over 11 multiples; the shelf cap holds; with a one-day shelf life the rule equals the textbook one.

### 4️⃣ Replay day by day with FIFO ageing

Days 55 to 92 (38 days) for all 647 series, each decision made with the forecasts known at the time. The decision is taken at the end of day $o$ and delivered at the start of day $o$ + lead time; units are sold oldest first and written off at exactly their shelf life. Demand in the replay is the recovered demand.

| Assumed | Value |
|---|---|
| Economics | price 1.00, unit cost 0.70 (30% margin), no salvage; 60% of customers switch store after a stockout |
| Operations | shelf life 3 days, lead time 1 day, daily review, case pack 6, shelf capacity 2 days of mean demand |

**How checked.** Unit tests on FIFO order, write-off at the shelf life and the cap; an oracle that knows demand is the ceiling; 300 bootstrap resamples of series give the intervals.

## 📍 4. Results

### 🧩 Uncensoring

<table class="kpi">
<tr>
<td align="center"><b class="good">19.0%</b><br>error of recovered daily demand<br><sub>naive: 34.2%</sub></td>
<td align="center"><b class="good">+1.3%</b><br>bias after recovery<br><sub>naive: −34.2%</sub></td>
<td align="center"><b>96,045</b><br>test cases with known answers<br><sub>5 masks each</sub></td>
<td align="center"><b>+26.4%</b><br>demand added on the real data<br><sub>+56.9% on stockout days</sub></td>
</tr>
</table>

| In-stock share of the day | Cases | Naive WAPE | Series profile WAPE | Series profile bias |
|---|---:|---:|---:|---:|
| below 0.25 | 8,336 | 88.2% | 38.3% | +1.7% |
| 0.25 to 0.5 | 17,531 | 59.3% | 32.8% | +1.5% |
| 0.5 to 0.75 | 29,697 | 35.9% | 19.6% | +1.6% |
| 0.75 to 1 | 40,481 | 11.7% | 8.8% | +0.8% |
| **all** | **96,045** | **34.2%** | **19.0%** | **+1.3%** |

On the real extract, recovery lifts total demand from 750,989 to 949,292 units. 31.6% of series-days gain more than 20%, and 3.7% are low confidence.

![Uncensor: error by in-stock share, bias, and one series observed against recovered](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/uncensor.png)

### 📈 Forecast

| Model | WAPE (p50) | Bias (p50) | CRPS | 80% coverage | 90% coverage |
|---|---:|---:|---:|---:|---:|
| 7-day mean of sales | 36.6% | −20.2% | 29.3% | 62.7% | 71.9% |
| 7-day mean of recovered demand | 35.2% | −7.2% | 27.2% | 74.7% | 84.0% |
| LightGBM on sales | 34.2% | −19.2% | 27.1% | 66.5% | 77.7% |
| LightGBM on recovered demand, raw | 31.9% | −7.2% | 24.4% | 78.3% | 88.1% |
| **LightGBM, sorted + conformal** | **31.8%** | −8.3% | **24.4%** | **79.8%** | **89.7%** |

CRPS is a share of mean demand. 37.7% of raw forecasts had at least one crossed quantile; after sorting, 0%. For the longer windows the order rule needs, the sorted model's WAPE is 26.0, 23.8, 22.6 and 21.7% for 2 to 5 days, against 29.6, 27.1, 25.8 and 24.7% for the 7-day mean.

![Forecast: calibration curves, CRPS by model, and the worst quantile crossing](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/forecast.png)

### 🛒 Orders for "today" (day 80, 2024-06-16)

<table class="kpi">
<tr>
<td align="center"><b>11,496</b><br>units ordered across 647 series<br><sub>11,774 before packs and cap</sub></td>
<td align="center"><b>8.2%</b><br>of series hit the shelf cap<br><sub>0.9% order nothing</sub></td>
<td align="center"><b class="bad">2.1%</b><br>expected profit lost to packs of 6<br><sub>the price of whole cases</sub></td>
<td align="center"><b class="good">+0.08%</b><br>from checking both pack neighbours<br><sub>differs from nearest on 7.4%</sub></td>
</tr>
</table>

These are the orders in the console's [Orders tab](https://freshorder.dzaky.ai.id/demo/orders), where each row opens "Why this order": the costs, the critical ratio, the continuous optimum, the cap and the two pack neighbours with their expected profit.

![Order: expected profit against order quantity for one series with the pack multiples marked, and the order as a multiple of mean demand](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/order.png)

### 🔁 Replay of 8 policies

| Policy | Waste % | Fill rate % | Gross margin | Profit after penalty |
|---|---:|---:|---:|---:|
| a. naive: 7-day mean of sales | 0.15 | 72.4 | 81,477 | 62,820 |
| a2. naive on its own sales | 0.02 | 55.9 | 63,036 | 33,166 |
| b. point forecast + 95% safety stock | 1.63 | 94.0 | 101,977 | 97,917 |
| c1. textbook newsvendor | 0.10 | 75.9 | 85,504 | 69,211 |
| c0. shelf-aware newsvendor, empirical quantiles | 0.69 | 91.1 | 101,162 | 95,147 |
| c. shelf-aware newsvendor, LightGBM quantiles | 1.04 | 94.3 | 103,831 | 99,984 |
| **d. shelf-aware newsvendor, conformal quantiles** | **0.99** | **94.3** | **103,949** | **100,091** |
| oracle (knows demand) | 0.01 | 94.9 | 107,092 | 103,655 |

Currency at price 1.00 per unit, summed over 647 series and 38 days. The textbook newsvendor (c1) reaches only 75.9% fill rate: charging a leftover unit the full overage cost under-orders when the unit can still sell tomorrow.

![Replay: waste, fill rate and profit by policy, and the waste against fill-rate frontier](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/policies.png)

### 🗓️ Calendar, weather and promotions

Each item's recovered demand against its own normal days (`scripts/context_effects.py`, `scripts/local_context.py`); descriptive, not causal.

| What moves demand | Change | 95% CI |
|---|---:|---:|
| Saturday vs Monday | +22.3% | +14.5% to +29.9% |
| Sunday vs Monday | +29.2% | +19.2% to +38.1% |
| Item on promotion | +18.7% | +13.9% to +23.6% |
| Price cut over 20% | +69.9% | +56.4% to +85.0% |
| Public holiday on a weekday | +13.9% | +1.5% to +33.3% |
| Heavy rain | −3.2% | −8.1% to +7.3% |
| Day over 1 °C warmer than its fortnight | −13.6% | −23.0% to −5.2% |

- **Weekends, promotions and price cuts move demand most.** The holiday and the warm-day effects are the least reliable: on in-stock days only they shrink to +1.2% and −3.3%, with intervals that include zero.
- **Weather does not help the order.** With the weather known on the order day as extra inputs, the replay at the same fill rate (94.30%) wastes 0.072 points more and makes 0.18% less profit (95% CI −0.31% to −0.06%).
- **Holidays lift demand less than weekends:** +19.2% on public-holiday days against +28.1% on ordinary weekend days. The 618 shopping-festival run-up shows no effect (−0.1%).
- **City 0 is not identified.** Its daily weather was matched against the Open-Meteo archive for 19 candidate cities (cited Dingdong cities, plus cities it left as controls). Shanghai scores best (0.276) but Nantong is at 0.275, and Shanghai stays first in only 26% of bootstrap runs; a Shanghai/Jiangsu/Zhejiang city is first in 99% (daily) and 94% (weekly). The dataset's weather looks smoothed: day-to-day temperature anomalies have a lag-1 autocorrelation of 0.00, against 0.39 to 0.71 in the real weather of the candidates.

![The official 2024 calendar against the dataset's holiday flag, and demand by day](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/calendar_vs_flag.png)

## 🎯 5. How accurate is it?

**Compare at equal availability.** Policies a and c1 look cheap on waste because they run out. So the naive rule's multiplier and the safety-stock rule's service level were tuned until each matched d's fill rate:

| | Tuned parameter | Waste % | Fill rate % | Profit after penalty | Waste cut by d | Profit gain of d (95% CI) |
|---|---|---:|---:|---:|---:|---|
| a, scaled | ×2.61 | 1.49 | 94.3 | 98,802 | −34% | **+1.3%** (0.6 to 2.0) |
| b, tuned | 97.0% service | 1.72 | 94.3 | 98,220 | −43% | **+1.9%** (1.1 to 3.1) |
| **d** | | **0.99** | **94.3** | **100,091** | | |

![At the same fill rate, d bins less and earns more; the naive rule only looks lean because it runs out](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/03_roi_readout.svg)

🎯 **Distance to the ceiling.** The oracle knows demand; d's profit is −3.4% from it (95% CI −4.2 to −2.8). Against the unscaled safety-stock rule b, d's profit is +2.2% (1.4 to 3.3). Conformal over sorted quantiles alone (d against c) adds +0.1%.

📏 **Coverage by volume.** The 80% interval's coverage by volume tercile of series:

| Model | Low volume | Mid | High |
|---|---:|---:|---:|
| 7-day mean of recovered demand | 74.0% | 75.1% | 75.1% |
| LightGBM, sorted | 76.9% | 79.0% | 79.0% |
| LightGBM, sorted + conformal | 77.8% | 80.5% | 81.1% |

Calibration is marginal over series, not per series: the low-volume tercile stays below target.

## 💼 6. What it means for a store and a CFO

A one-page readout in the format a pilot would end with.

**1. KPIs, defined first.**

| KPI | Definition |
|---|---|
| Fill rate | units sold ÷ demand (recovered demand in the replay) |
| Waste | units written off at shelf life ÷ units bought |
| Gross margin | sales × price − units bought × cost |
| Profit after penalty | gross margin − lost units × switch probability × unit margin |

**2. The comparison, at equal availability.** d against the naive rule and the safety-stock rule, both tuned to the same 94.3% fill rate: waste 1.49% → 0.99% and 1.72% → 0.99%; profit +1.3% (0.6 to 2.0) and +1.9% (1.1 to 3.1).

**3. Availability next to waste, always.** The unscaled naive rule "wins" on waste (0.15%) by losing 27.6% of sales. A waste-only KPI rewards empty shelves.

**4. The annualised formula.** Per store per year, from the replay's 38 days:

$$
\Delta_{\text{store-year}} = \big(M_d - M_{\text{alt}}\big) \times \frac{365}{T} \times \frac{1}{N_{\text{stores}}} \times \frac{p}{p_0}
$$

$M$ is gross margin over the $T$ = 38 counted days at price $p_0$ = 1.00, and $p$ is an assumed average selling price per unit.

| d against | Gross margin gain, per store per year | Waste avoided, units per store per year |
|---|---:|---:|
| a, scaled to 94.3% fill | 6,193 | 4,424 |
| b, tuned to 94.3% fill | 8,989 | 6,422 |

*Assumed price 2.00 per unit, 161 SKUs per store, the 38 counted days repeating all year. It scales linearly with price and SKU count. The "unit" itself is unknown, so this is a formula to fill with the client's prices, not an estimate for any store. The console's [Overview](https://freshorder.dzaky.ai.id/demo/overview) has a calculator for it.*

**5. Where the gain grows.** The base case (3-day shelf life, next-day delivery, daily ordering) is the gentlest for a safety-stock rule. Profit of d over b:

| Case | b: waste % / fill % / profit | d: waste % / fill % / profit | d over b |
|---|---|---|---:|
| shelf life 1 day | 39.4 / 94.0 / −59,199 | 11.2 / 75.7 / 43,772 | b loses money |
| shelf life 2 days | 7.4 / 94.0 / 82,175 | 2.8 / 90.9 / 89,591 | **+9.0%** |
| shelf life 3 days (base) | 1.6 / 94.0 / 97,917 | 1.0 / 94.3 / 100,091 | +2.2% |
| shelf life 5 days | 0.2 / 94.0 / 101,470 | 0.2 / 94.8 / 102,926 | +1.4% |
| lead time 2 days | 6.9 / 95.4 / 86,072 | 2.7 / 93.3 / 94,052 | **+9.3%** |
| order every 2 days | 12.3 / 95.6 / 69,492 | 3.2 / 89.9 / 86,578 | **+24.6%** |

With a one-day shelf life d stops chasing availability: binning a unit costs more than missing a sale. Larger cases hurt every policy: d's fill rate is 95.5% at pack 1, 94.3% at pack 6 and 88.1% at pack 12.

![Sensitivity: profit of d over a, profit of d over b, and waste of d minus b, over margin and shelf life](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/sensitivity.png)

**6. Stock reliability (synthetic).** The extract has no stock records, so this is a demonstration on a corruption we made: on 15% of series-days, 40% of the shelf disappears unrecorded.

| Stock used for the order | Stock error, units | Fill rate % | Profit after penalty |
|---|---:|---:|---:|
| true stock | 0 | 94.3 | 100,525 |
| book stock only | 8.6 | 79.8 | 75,769 |
| book stock reset at each count | 1.17 | 93.6 | 99,338 |
| hidden-Markov filter | 1.15 | 94.0 | 99,904 |

A drifting book stock costs **14.5 points** of fill rate and **24.6%** of profit. Counts every 3 days recover almost all of it; the filter adds 0.6% over a plain reset. The filter is given the true loss process, so this is a best case. **Synthetic, and labelled so in the console.**

![Stock HMM: true, book and filtered stock for one series, and profit by stock estimate](https://raw.githubusercontent.com/dzakybd/freshorder/main/webapp/data/report/figures/stock_hmm.png)

**7. How a live POC would prove this.** A replay is not a pilot. To turn these numbers into evidence:

- **Shadow mode first.** The system proposes orders, the stores keep ordering as today; compare the proposals with what the stores did and fix the data feed and the parameters (packs, shelf lives, delivery days) before anyone acts on them.
- **Pilot vs control stores.** Pick matched stores on size, category mix, trend and baseline waste; ideally randomise within matched pairs.
- **Difference-in-differences.** The effect is the pilot's change minus the change the control stores saw anyway:

$$
\widehat{\text{DiD}} = \big(\bar y^{P}_{\text{post}} - \bar y^{P}_{\text{pre}}\big) - \big(\bar y^{C}_{\text{post}} - \bar y^{C}_{\text{pre}}\big)
$$

- **Long enough.** At least 6 to 8 weeks, to cover weekly and weather cycles; report waste with fill rate and sales, never waste alone.
- **Honest about power.** With 4 stores, a 2-versus-2 split cannot separate a gain of 1 to 2% from store-to-store noise. The console's simulated pilot shows the readout method, not evidence.

**A simulated pilot, to show the readout (not evidence).** Stores 18 and 235 switch to d, stores 182 and 263 stay on b. Pre-period days 55 to 73 (all stores on b), post-period days 74 to 92. Because it is a replay, the true effect is known, so the DiD can be checked against it:

| Metric | Pilot, pre → post | Control, pre → post | DiD (95% CI) | True effect |
|---|---|---|---|---:|
| Fill rate, pts | 94.3 → 93.9 | 94.8 → 93.6 | +0.84 (−0.66 to 2.24) | +0.48 |
| Waste, pts | 1.93 → 0.88 | 1.82 → 1.45 | −0.68 (−1.87 to 0.50) | −0.48 |
| Profit per series-day | 3.82 → 4.22 | 3.88 → 4.10 | +0.18 (−0.03 to 0.39) | +0.09 |

Every interval crosses zero, and the point estimates overshoot the true effect. Across all 6 ways to split the 4 stores 2 against 2, the fill-rate DiD runs from −0.57 to +1.32 pts while the true effect stays between +0.21 and +0.52. A placebo test on the two halves of the pre-period, where nothing changed, still shows +1.29 pts. The intervals (2000 bootstrap resamples of series within each arm) ignore store clustering, so they are too narrow if anything. A real pilot needs more stores or a longer post-period than this extract allows. *Simulated from the replay of recovered demand (`results/pilot/metrics.json`).*

## 🏗️ 7. The system: stack, agent and database

The experiment scripts (`scripts/`) produce every number above. A loader package puts them in Postgres; an API and a static viewer let a store manager or a CFO check them without installing anything.

```mermaid
flowchart LR
  X["📥 Extract<br/>public data"] --> S["🐍 scripts/<br/>5 steps"]
  S -->|"results, data"| L["🧰 freshops<br/>loader"]
  L --> DB[("🗄️ Postgres<br/>on the VPS")]
  DB --> A["⚡ FastAPI<br/>Caddy + PM2"]
  A <--> G["🤖 Agent<br/>DeepSeek"]
  V["🖥️ Console<br/>+ report"] <-->|HTTPS| A
```

| | Layer | Stack | Why |
|---|---|---|---|
| 🐍 | Experiment | Python, uv, numpy, pandas, LightGBM | Small standalone scripts, each writes a `metrics.json` and figures |
| 🧰 | Loader | `freshops` (typer, SQLAlchemy, psycopg) | Reads `data/` and `results/`, writes every table, checks the ledger against `metrics.json` |
| 🗄️ | Database | **PostgreSQL 16** on the same VPS | Plain tables, no extensions; the app reads through the `SELECT`-only role `fresh_reader` |
| ⚡ | API | FastAPI, uvicorn, slowapi, sqlglot | Typed endpoints, rate limits, SQL parsed and checked before it runs |
| 🤖 | Agent | LangChain **deepagents** on **DeepSeek** | A store-manager assistant that answers with typed tools only |
| 🖥️ | Viewer | Vite, TypeScript, marked, Mermaid, KaTeX | Static bundle; this report is rendered from the same markdown |
| 🚀 | Delivery | Caddy (TLS), PM2, GitHub Actions | One small VPS; CI runs ruff, pytest and the viewer build |

### 🤖 The store-manager agent

*Ask in plain words; it answers with numbers from the database and moves the console to the series it talks about.*

- 🧰 **Tools only:** typed tools plus a guarded SQL tool. deepagents' own planning, file, shell and sub-agent tools are switched off.
- 🔒 **Read-only by construction:** every query runs as `fresh_reader`; free SQL passes a sqlglot guard (one `SELECT`, allow-listed tables, a row limit).
- 🧾 **Shows its work:** each answer returns its tool calls, including the SQL.
- 🎯 **Honest framing:** every number comes from a tool; any money answer states its assumed price, cost and shelf life; gains are quoted only at matched fill rate; the stock-reliability result is always called synthetic.

| Kind | Tools |
|---|---|
| 📊 Numbers | `list_stores`, `store_kpis`, `find_series`, `series_history`, `forecast`, `explain_order`, `top_orders`, `compare_policies`, `sensitivity`, `stock_reliability` |
| 📚 Background | `read_context` (notes on the client brief, data traps, uncensoring, forecast, newsvendor, replay and ROI, POC design) |
| 🔎 Ad-hoc | `readonly_sql` (guarded) |
| 🖥️ Output | `ui_action` (switch tab, select a series or policy), `make_chart`, `make_table` |

```mermaid
sequenceDiagram
  autonumber
  actor U as Store manager
  participant V as Console
  participant A as FastAPI
  participant G as Agent (DeepSeek)
  participant D as Postgres (read-only)
  U->>V: "Why is tomorrow's order for this SKU so high?"
  V->>A: POST /api/agent/chat (rate-limited)
  A->>G: messages
  G->>D: explain_order, series_history (SELECT)
  D-->>G: costs, quantiles, cap, pack neighbours
  G-->>A: answer + ui_action + chart
  A-->>V: answer, actions, charts, tool calls
  V-->>U: text, Orders tab opens on that row
```

### 🗃️ The database

```mermaid
erDiagram
  stores ||--o{ series : "store_id"
  series ||--o{ series_days : "series_id"
  series ||--o{ forecasts : "series_id"
  series ||--o{ orders : "series_id"
  series ||--o{ replay_days : "series_id"
  policies ||--o{ replay_days : "policy"
  policies ||--o{ replay_summary : "policy"
  series ||--o{ stock_trace : "series_id"
  stores {
    int store_id PK
  }
  series {
    int series_id PK
    int store_id FK
    int product_id
    real mean_demand
    text sb_class
    real oos_day_share
  }
  series_days {
    int series_id PK
    int day PK
    real sales
    real demand
    bool low_conf
    real_array hours_sale
  }
  forecasts {
    text model PK
    int horizon PK
    int series_id PK
    int origin PK
    real_array q "19 quantiles"
  }
  orders {
    int origin PK
    int series_id PK
    real critical_ratio
    real order_units
    text reason
  }
  replay_days {
    text policy PK
    int series_id PK
    int day PK
    real sold
    real wasted
    real lost
  }
```

| Table | Holds | Typical question |
|---|---|---|
| `stores`, `series` | The 4 stores and 647 series with their category ids, volume, intermittency class and stockout share | *Which SKUs run out most in store 235?* |
| `series_days` | 62,759 series-days: sales, recovered demand, hourly sales and stock flags, low-confidence marks | *What did this SKU really sell last Tuesday, and what was the demand?* |
| `forecasts` | The quantile forecasts per model, horizon, series and origin | *How wide is tomorrow's 80% interval?* |
| `orders` | The day-80 orders with every term of the explanation | *Why this order?* |
| `policies`, `replay_days`, `replay_summary` | The replay ledger per policy, series and day, and its totals | *Where does d waste less than b?* |
| `sensitivity`, `stock_modes`, `stock_trace` | The sensitivity grid and the synthetic stock experiment | *What if shelf life were 2 days?* |
| `run_metrics` | Every `results/*/metrics.json`, as provenance | *Which run produced this number?* |

[Explore it live](https://freshorder.dzaky.ai.id/demo/database).

### 🔌 The API

*At `https://freshorder.dzaky.ai.id/api`; rate-limited per visitor.*

| Method and path | Returns |
|---|---|
| `GET /api/health` | `{ok, db, model}` |
| `GET /api/overview` | KPI tiles, the matched-fill comparison and the ROI formula inputs |
| `GET /api/audit` | Stockout shares, the 1.07× evidence, intermittency classes, what is missing |
| `GET /api/stores`, `GET /api/series?store_id&cat&sort` | Stores and series with their KPIs |
| `GET /api/series/{id}/days`, `GET /api/series/{id}/forecast?model&horizon` | Observed vs recovered demand; the quantile fan |
| `GET /api/orders?origin&store_id`, `GET /api/orders/{series_id}` | The order table and one order's explanation |
| `GET /api/replay/summary?scope`, `GET /api/replay/series/{id}?policies` | Policy totals; one series day by day |
| `GET /api/sensitivity`, `GET /api/stock`, `GET /api/pilot` | Sensitivity grid; synthetic stock experiment; simulated pilot |
| `GET /api/brief?store_id` | A store brief in markdown, built from the database without an LLM |
| `GET /api/db/schema`, `GET /api/db/tables/{t}`, `GET /api/db/export.sql` | Schema, paged tables, SQL dump |
| `POST /api/agent/chat {messages}` | `{answer, actions, charts, tables, tool_calls}` |

### 🔐 Security

| | Control | What it does |
|---|---|---|
| 🗄️ | Read-only role | The API and the agent connect as `fresh_reader`: `SELECT` only, read-only transactions, a statement timeout |
| 🧱 | SQL guard | `readonly_sql` passes a sqlglot check: one `SELECT`, allow-listed tables, no DDL, DML or system catalogues, a row limit |
| ⏱️ | Rate limits | Per-visitor limits on chat and table pages, and a daily cap on agent calls for the whole service |
| 🔑 | Access code | The agent and the full connection string can be gated behind an access code (hashed; session cookie) |
| 🤫 | Secrets | Keys live only in the server's `.env`, never in git; errors shown to users are generic |
| 🌐 | Transport | TLS at Caddy, HSTS, a Content-Security-Policy limited to this site, `X-Frame-Options: DENY`, a request-body cap |

## 🚧 8. Limits

- **This is a replay, not a pilot.** Every gain is measured against policies written for this report, on recovered demand, over 38 days. Section 6 says how a pilot would measure it.
- **Public data, not the client's market.** Chinese online-grocery data from one retailer in 2024. Assortment, shelf life, delivery rhythm and customer behaviour differ elsewhere; the method transfers, the numbers do not.
- **Costs, packs, shelf life and lead time are assumed.** They are swept, not measured.
- **Recovered demand is a model.** Its test blanks hours at random; the error on real stockouts, which happen on busy days, is unknown and could go either way.
- **The city is anonymised.** City 0 is likely in the Shanghai/Jiangsu/Zhejiang region, but no single city is confirmed, so local weather cannot be joined to it with confidence.
- **Short window, few stores.** 97 days, 4 stores in one city, 38 counted days in the replay; the bootstrap resamples series, so it ignores the uncertainty of the days.
- **The replay does not close the loop.** Forecasts feed on recovered demand from the extract, not on the replay's own stockouts. In production the uncensoring step has to run continuously.
- **Single-SKU decisions.** No shared shelf, truck or supplier constraints, no substitution between SKUs, no markdowns; customers take the oldest unit (FIFO is optimistic).
- **One price and cost pair for every SKU.** Real margins vary, and the gain concentrates in low-margin, short-life items.
- **The stock-reliability result is synthetic** and given the true loss process: a best case.

### References

- Wang et al., *FreshRetailNet-50K: a stockout-annotated censored demand dataset for latent demand recovery and forecasting in fresh retail*, [arXiv:2505.16319](https://arxiv.org/abs/2505.16319).
- Chernozhukov, Fernandez-Val, Galichon, *Quantile and probability curves without crossing*, Econometrica 78(3), 2010.
- Romano, Patterson, Candes, *Conformalized quantile regression*, NeurIPS 2019.
- Gneiting, Raftery, *Strictly proper scoring rules, prediction, and estimation*, JASA 102, 2007.
- Syntetos, Boylan, *The accuracy of intermittent demand estimates*, International Journal of Forecasting 21(2), 2005.
