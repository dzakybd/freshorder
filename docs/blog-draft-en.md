---
title: "Same Fill Rate, 34 to 43% Less Waste: Ordering Fresh Food When Sales Hide Demand"
date: "2026-12-04"
tags: ["forecasting", "retail", "operations-research", "evaluation"]
summary: "On 647 store-SKU series of public online-grocery data, 44.7% of series-days had a stockout hour, and recovering the hidden demand cut the error on a test with known answers from 34.2% to 19.0% WAPE. At the same 94.3% fill rate in a 38-day replay, an order rule that knows shelf life wasted 34 to 43% less than a naive or safety-stock rule and earned 1.3 to 1.9% more profit; with a 2-day shelf life or a 2-day lead time the profit gap was 9% or more, and at a 1-day shelf life the safety-stock rule lost money. Independent quantile models crossed on 37.7% of forecasts until sorted. Costs, packs and shelf lives are my assumptions."
language: en
readingTime: "20 min read"
status: draft, not published
---

## Sales Are Not Demand

Picture the fresh department manager of a supermarket. Before the doors open she has to order hundreds of items: tomatoes, cabbage, raspberries, chicken, tofu, bread. Each one has a different delivery day, a case that comes in sixes or twelves, a shelf that holds only so much, and a use-by date measured in days. She does not compute any of it. She looks at the shelf, remembers last Saturday, thinks about the weather, and types a number. The system helps by showing what sold yesterday.

Two things go wrong, in opposite directions. Order too little and the shelf is empty by late afternoon. The customer who wanted raspberries goes to another store, and some of them stay there. Order too much and the surplus is thrown away that evening, with its purchase cost. Both mistakes are invisible in the data the store keeps. Waste is a number in a report. A stockout is worse: it is missing sales, and a missing sale leaves no row. The sales history records what was sold, not what customers wanted, and the next order starts from that smaller figure.

So the problem has four parts: recover the demand the stockouts hid, forecast it as a range and not as one number, turn the range into the order that makes the most profit under real constraints, and prove with a replay that the new order changes waste and availability. I built [open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering) to measure each part on a real public dataset instead of arguing about it.

This is an experiment, not an ordering product. It asks what each step is worth, one step at a time, on one dataset: first how much demand the sales hide, then how well it can be recovered, then what a forecast, an order rule and a replay do with it. The scripts run on any data with the same columns, but the numbers describe this dataset.

**Code:** [github.com/dzakybd/open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering) (MIT) · **Demo:** [huggingface.co/spaces/dzakybd/open-fresh-ordering](https://huggingface.co/spaces/dzakybd/open-fresh-ordering)

> **TL;DR**
>
> - **Data:** FreshRetailNet-50K (CC BY 4.0), hourly sales and hourly stockout flags for perishable SKUs in Chinese online-grocery stores. I use 647 store-SKU series in 4 stores, 97 days.
> - **Sales hide demand:** 44.7% of series-days have a stockout hour. Recovering the hidden demand cuts the error on days with known answers from 34.2% WAPE to 19.0%.
> - **Quantile forecasts need a fix:** one model per quantile crosses on 37.7% of forecasts until you sort them; the sorted LightGBM beats a 7-day mean (WAPE 31.8% against 35.2%, 27,174 forecasts).
> - **Same fill rate, less waste:** at 94.3% fill rate, an order rule that understands shelf life wastes 34 to 43% less than a naive or safety-stock rule and earns 1.3 to 1.9% more. With a 2-day shelf life or a 2-day lead time the profit gap is 9% or more; at a 1-day shelf life the safety-stock rule loses money.
> - **Verification:** 17 unit tests; demand recovery scored on 96,045 cases with known answers; gains carry 95% bootstrap intervals over series.
> - **Scope:** public Chinese online-grocery data (Dingdong Maicai, one anonymised city), not a store-based supermarket. The dataset has no costs, packs, shelf lives or lead times, so all of those are my assumptions. "Demand" in the replay is itself an estimate, and gains are against rules I wrote.

## The Objection: A Better Forecast Is Enough

Fair point. Most of the error in an order is forecast error, so spend the effort on the forecaster and cover the rest with safety stock. That is what many stores do, and a good forecaster is worth having.

Three results here say it is not enough:

- **The forecaster inherits the censoring.** The same LightGBM trained on observed sales carries a bias of -19.2%, nearly the same as the 7-day mean of observed sales (-20.2%). Its error is mostly the hidden demand, not the model.
- **Safety stock buys availability with waste.** At the same fill rate, a point forecast with safety stock (tuned to a 97.0% service level) wastes 1.72% of units bought, against 0.99% for the shelf-aware order.
- **The textbook order rule backfires on a multi-day shelf life.** The textbook newsvendor reaches a fill rate of only 75.9% in my replay, because it charges tomorrow's leftover tray as waste.

So the question the experiment answers is narrower: how much of the gap is the data, how much is the forecast and how much is the order rule, measured one at a time.

## Seven Scripts, Each Tested Against Something

The source of an error decides how to fix it, so each step is run and scored on its own. Each is a standalone `uv run` script that writes `metrics.json` and figures, so every number below can be rerun and traced to a file.

| Step | Script | Question | Checked against |
|---|---|---|---|
| 1. Get the data | `fetch.py` | Which data, which licence? | the dataset card |
| 2. Audit | `audit.py` | How censored is it? | the dataset's own flags |
| 3. Recover latent demand | `uncensor.py` | Can the hidden demand be recovered? | blanked-out days with known totals |
| 4. Probabilistic forecast | `forecast.py` | Is it accurate, calibrated and consistent? | a rolling-origin backtest |
| 5. Orders | `order.py` | What order maximises profit with pack, shelf cap, lead time and review period? | unit tests, expected-profit curve |
| 6. Replay | `simulate.py` | What do the orders change in waste, availability and margin? | eight policies, bootstrap intervals |
| 7. Stock reliability | `stock_hmm.py` | Does a wrong stock record cost money? | a corruption known by construction (synthetic) |

## The Data, and What It Does Not Have

[FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) comes from Dingdong, a Chinese online grocer: 50,000 store-SKU series from 898 stores in 18 cities, 865 perishable SKUs, hourly sales over 90 training days plus 7 evaluation days (28 March to 2 July 2024), and, the part that matters here, an hourly flag for whether the item was out of stock. It was released on 5 August 2025 (revision `c374e85`) under CC BY 4.0, and I downloaded it only through `huggingface_hub`.

I took every SKU of the 4 largest stores in city 0: 647 series and 62,759 series-days, none missing. A few things to know about it before reading any number:

- **The quantity is normalised.** `sale_amount` is multiplied by an unpublished coefficient. I multiply it by 10 and call the result "units". A typical series sells 7.7 units a day. The unit itself is unknown.
- **There are no costs, prices, pack sizes, shelf lives or lead times.** They are assumptions in the scripts and are swept in the sensitivity runs. Real costs, prices, stock records, orders, write-offs and deliveries are not used.
- **It is online grocery with daily replenishment.** A store-based supermarket fresh department with walk-in customers, different packs and different delivery rhythms is not the same business.

The setup of the replay, in one place. These are the assumptions behind every number below:

| | |
|---|---|
| Subset | 4 stores, 647 series, 97 days |
| Demand | recovered daily demand; the hour profile is learned on days 0 to 44 only |
| Forecast | LightGBM global model refit every 7 days on data known at the time; lags, rolling means, weekday, discount, holiday and activity flags, category; first scored origin day 54, last day 95 |
| Calibration | the 14 days before each block, held out from the fit |
| Replay | counted days 55 to 92 (38 days); decision at the end of the day, delivery after the lead time |
| Assumed economics | price 1.00, unit cost 0.70 (30% gross margin), no salvage, 60% of customers switch store after a stockout and each switch costs one more unit margin |
| Assumed operations | shelf life 3 days, lead time 1 day, daily review, case pack 6 units, shelf capacity 2 days of mean demand |

## Is the Code Right?

A replay is only as good as its pieces, so before reading a result they are pinned by 17 unit tests, and the audit checks the data against itself (hourly sums match daily sales on all but 12 rows).

- **Newsvendor.** For uniform demand the order is the critical-ratio quantile; the optimum beats its neighbours in expected profit; the inventory position is subtracted; a longer shelf life orders more; at a one-day shelf life the shelf-aware rule equals the textbook one.
- **Pack and cap.** The order is a pack multiple and the better of the two neighbours around the profit peak, matching a brute-force search over 11 multiples; the shelf capacity holds.
- **FIFO ageing.** Stock sells oldest first, unsold stock is written off exactly at its shelf life, and sales never exceed stock or demand.
- **Forecast calibration.** Conformal recalibration takes a deliberately narrow forecaster from below 70% to 80% coverage; sorting removes crossing without hurting pinball loss.
- **A ceiling.** The oracle policy, which knows demand, earns more than every other policy, as it should.

None of this proves the numbers are the right ones for a real store. It proves the arithmetic does what it says.

## Stockouts Hide Demand on 44.7% of Series-Days

`audit.py` found no gaps or duplicates. What it found instead is the whole point of the dataset:

| | |
|---|---|
| Series-days with at least one out-of-stock hour (06:00 to 22:00) | 44.7% |
| Share of store hours flagged out of stock | 19.9% |
| Series-days out of stock 8 hours or more | 18.3% |
| Series with at least one fully out-of-stock day | 49.3% |
| Zero-sale days | 2.3%, of which 63.2% had stockout hours |
| Mean sales on stockout days over clean days | 1.07 |
| Intermittency classes | 580 smooth, 63 erratic, 3 lumpy, 1 intermittent |

Two readings. These series sell nearly every day, so the usual intermittent-demand toolbox is not what is needed. And stockout days sell a little more than clean days, not less. Busy days run out. A stockout is a signal of high demand and also the thing that hides it.

![Audit: stockout hours per day, stockout share by hour, ADI against CV², and the daily total with the stockout share.](../results/audit/audit.png)

## Recovering the Hidden Demand

The method is simple on purpose. For each series I learn what share of daily sales falls in each hour, using days with no stockout in the first 45 days. For any day, demand is estimated as observed sales divided by the share of that profile that fell in hours when the item was in stock. The estimate cannot go below what was sold, and the multiplier is capped at 4.

The real stockouts have no ground truth, so I built a test that does. Take days that were fully in stock, blank out the hours of a real stockout pattern from another series-day, and compare the recovered total with the true one. 96,045 cases:

| In-stock share of the day | Cases | Naive WAPE | Naive bias | Recovered WAPE | Recovered bias |
|---|---|---|---|---|---|
| below 0.25 | 8,336 | 88.2% | -88.2% | 38.3% | +1.7% |
| 0.25 to 0.5 | 17,531 | 59.3% | -59.3% | 32.8% | +1.5% |
| 0.5 to 0.75 | 29,697 | 35.9% | -35.9% | 19.6% | +1.6% |
| 0.75 to 1 | 40,481 | 11.7% | -11.7% | 8.8% | +0.8% |
| all | 96,045 | 34.2% | -34.2% | 19.0% | +1.3% |

![Uncensor: error by in-stock share, bias, and one series observed against recovered.](../results/uncensor/uncensor.png)

On the real data the method adds 26.4% to total sales and 56.9% on stockout days. That number has no ground truth. It is what the model says, bounded only by the test above.

## Forecasting a Range, Not a Number

Fresh ordering needs a range because the cost of being wrong is asymmetric: how wrong depends on which side. `forecast.py` runs a rolling-origin backtest of the demand over the next day, 27,174 forecasts from day 54 to day 95, with seven models. The LightGBM model is refit every 7 days on what was known then; a 14-day block before each refit is held out for calibration. The target is recovered demand.

| Model | WAPE | Bias | CRPS | 80% coverage |
|---|---|---|---|---|
| 7-day mean of observed sales, empirical quantiles | 36.6% | -20.2% | 29.3% | 62.7% |
| 7-day mean of recovered demand | 35.2% | -7.2% | 27.2% | 74.7% |
| Same weekday last week, recovered | 44.7% | -1.0% | 34.6% | 74.2% |
| LightGBM on observed sales | 34.2% | -19.2% | 27.1% | 66.5% |
| LightGBM on recovered demand, raw | 31.9% | -7.2% | 24.4% | 78.3% |
| after sorting | 31.8% | -7.2% | 24.4% | 78.3% |
| after conformal recalibration | 31.8% | -8.3% | 24.4% | 79.8% |

CRPS is approximated as twice the mean pinball loss over 19 quantile levels, as a share of mean demand.

![Forecast: calibration curves, CRPS by model, and the worst quantile crossing.](../results/forecast/forecast.png)

Three things stand out.

**Censoring costs more than the choice of model.** The same LightGBM trained on observed sales carries a bias of -19.2%, nearly the same as the 7-day mean of observed sales (-20.2%), and its 80% interval covers 66.5% of outcomes. Trained on recovered demand, WAPE falls from 34.2% to 31.8% and coverage rises to 78.3%.

**Independent quantile models cross.** One model per quantile level is the easy way to get a distribution, and 37.7% of the forecasts have a lower quantile above a higher one. The total inversion is small, 3.2% of the median, and none puts the 5% quantile above the 95%. Sorting along the level axis removes every crossing without changing the pinball loss at three decimals. It costs one line, and ordering code that takes the 95% quantile out of a crossed set gets nonsense.

**Conformal recalibration helped a little here.** The 80% interval covers 79.8% after, 78.3% before. By volume tercile it goes from 76.9, 79.0 and 79.0% to 77.8, 80.5 and 81.1%. The base model was already close to calibrated. In the unit test, where I give it a deliberately narrow forecaster, it takes 80% coverage from below 70% to 80%.

The ordering rule in the next step also needs the demand summed over the next 2 to 5 days. There, sorted LightGBM has a WAPE of 26.0, 23.8, 22.6 and 21.7% for 2, 3, 4 and 5 days, against 29.6, 27.1, 25.8 and 24.7% for the 7-day mean.

**How it was checked.** Each origin uses only data known then; the calibration days are never in the fit. I also scored on the 15,769 rows with no stockout hour, where observed sales are the truth. There the model trained on censored sales looks best (WAPE 27.5% against 30.2%), because fully in-stock days are quiet days and a forecaster that under-predicts is rewarded on them. I did not use that set for decisions.

## From a Range to an Order

Suppose the forecast is a distribution of tomorrow's demand. How many units should the store order? The textbook answer is the newsvendor. If a unit sells for p and costs c, one unit too few costs (p − c) in lost margin plus a penalty for the customers who walk away, and one too many costs c minus whatever it fetches as salvage. The best order is the demand quantile at the ratio of the first to the sum of both. With a 30% margin, nothing recovered from waste, and a 60% chance that a customer who finds an empty shelf shops elsewhere next time, that quantile is 0.41. The best order is below the median demand. The store's instinct to keep shelves full is an availability target; the profit-maximising stock for a 30%-margin, perishable item is lower than that.

**But the textbook rule is wrong for a unit with a shelf life of three days.** A tray left over tonight is mostly sold tomorrow, not thrown away. Charging it the full cost of waste makes the store under-order. In my replay this version reaches a fill rate of only 75.9%.

The fix is to ask the question about the unit at position x in the queue, with units sold oldest first. It earns a margin if tomorrow's demand reaches x. It is wasted only if demand over its whole remaining life stays below x. The best position solves `Cu * P(D_tomorrow > x) = Co * P(D_life < x)`, where Cu is the cost of one unit too few and Co the cost of one too many. Both distributions come from the forecasts, which is why `forecast.py` is run for horizons from one to five days. The order is the position minus what the store already holds and has on the way, capped by shelf capacity and rounded to a case.

Rounding is a second place where intuition fails. Expected profit is a smooth hump over the order quantity, so the best multiple of the pack is one of the two next to the peak, and not always the nearest. For the 647 series on day 80, with packs of 6, the order was the better neighbour and not the nearest on 7.4% of series, worth 0.08% of expected profit; the whole pack constraint costs 2.1% of expected profit compared with ordering any quantity.

![Order: expected profit against order quantity for one series with the pack multiples marked, and the order as a multiple of mean demand.](../results/order/order.png)

| Order example, day 80, 647 series | |
|---|---|
| Units ordered with pack and shelf cap | 11,496 |
| Units without pack or cap | 11,774 |
| Series where the shelf cap binds | 8.2% |
| Expected profit lost to pack rounding | 2.1% |

## The Replay: Same Fill Rate, Less Waste

Proof of value is a replay. `simulate.py` runs 38 days (55 to 92) for the 647 series: deliveries arrive after the lead time, stock ages oldest-first and is written off at the end of its shelf life, and demand is the recovered demand. The assumptions are the ones in the setup table: a price of 1.00, a unit cost of 0.70, no salvage, a 60% switching chance, a 3-day shelf life, daily orders with a 1-day lead time, packs of 6, and a shelf that holds 2 days of mean demand.

| Policy | Waste % | Lost sales % | Fill rate % | Gross margin | Profit after penalty |
|---|---|---|---|---|---|
| a. naive: 7-day mean of historical sales | 0.15 | 27.6 | 72.4 | 81,477 | 62,820 |
| a2. naive: 7-day mean of its own sales | 0.02 | 44.1 | 55.9 | 63,036 | 33,166 |
| b. point forecast + 95% safety stock | 1.63 | 6.0 | 94.0 | 101,977 | 97,917 |
| c1. textbook newsvendor | 0.10 | 24.1 | 75.9 | 85,504 | 69,211 |
| c0. shelf-aware, empirical quantiles | 0.69 | 8.9 | 91.1 | 101,162 | 95,147 |
| c. shelf-aware, LightGBM quantiles | 1.04 | 5.7 | 94.3 | 103,831 | 99,984 |
| d. shelf-aware, conformal quantiles | 0.99 | 5.7 | 94.3 | 103,949 | 100,091 |
| oracle | 0.01 | 5.1 | 94.9 | 107,092 | 103,655 |

![Replay: waste, fill rate and profit by policy, and the waste against fill-rate frontier.](../results/simulate/policies.png)

The first thing the table says is that waste is the wrong number to look at alone. The naive rules have almost no waste because they run out of stock: 27.6% of demand is lost under policy a, and 44.1% under a2, whose own stockouts lower its next orders (the trap a store falls into when it orders what it sold). A fair comparison needs the same availability. So I tuned a multiplier on policy a and the service level of policy b until their fill rates matched d's, 94.3%:

| Against | Waste of the alternative | Waste of d | Waste cut | Profit gain of d (95% interval) |
|---|---|---|---|---|
| a, scaled 2.61 times | 1.49% | 0.99% | 34% | +1.3% (0.6 to 2.0) |
| b, at 97.0% service | 1.72% | 0.99% | 43% | +1.9% (1.1 to 3.1) |

The intervals are from 300 bootstrap resamples of the series. This is the honest version of the headline: at equal availability, the shelf-aware newsvendor on conformal quantiles wastes a third to two-fifths less, and earns about 1 to 2% more profit. The oracle, which knows demand, earns more than d: d is 3.4% below it (95% interval 2.8 to 4.2%). The step from sorted to conformal quantiles (c to d) adds 0.1% of profit, and the interval just clears zero. That small gain is a finding too.

### Where the Gap Grows

The 3-day shelf life with daily delivery is the easiest case for a safety-stock rule. Move any of those and the gap grows:

| Case | b: waste % / fill % / profit | d: waste % / fill % / profit | d over b |
|---|---|---|---|
| shelf life 1 day | 39.4 / 94.0 / -59,199 | 11.2 / 75.7 / 43,772 | b loses money |
| shelf life 2 days | 7.4 / 94.0 / 82,175 | 2.8 / 90.9 / 89,591 | +9.0% |
| shelf life 3 days (base) | 1.6 / 94.0 / 97,917 | 1.0 / 94.3 / 100,091 | +2.2% |
| shelf life 5 days | 0.2 / 94.0 / 101,470 | 0.2 / 94.8 / 102,926 | +1.4% |
| lead time 2 days | 6.9 / 95.4 / 86,072 | 2.7 / 93.3 / 94,052 | +9.3% |
| order every 2 days | 12.3 / 95.6 / 69,492 | 3.2 / 89.9 / 86,578 | +24.6% |

With a one-day shelf life d lets the fill rate fall to 75.7%: binning a unit costs more than missing a sale, and a rule that targets 95% availability on such an item loses money. Pack size matters too: going from packs of 6 to 12 costs each policy 6.2 to 7.5 points of fill rate. The full grid over margin and shelf life is in `results/simulate/`.

![Sensitivity: profit of d over a, profit of d over b, and waste of d minus b, over margin and shelf life.](../results/simulate/sensitivity.png)

### A Figure in Money, With Its Assumptions

Take an average selling price of 2.00 per unit, 161 SKUs per store, and the 38 counted days repeating all year. Against the equal-availability alternatives, d's gross margin is higher by 6,193 (against a) and 8,989 (against b) per store per year, and it avoids 4,424 and 6,422 units of waste. These scale linearly with the price per unit I assumed and with the number of SKUs; since the unit itself is unknown the price is arbitrary. Read it as a formula.

## A Stock Record That Lies

Everything so far assumes the store knows what it has. Often it does not: breakage, theft and spoilage found late are not recorded, and the book stock drifts above the shelf. The dataset has no stock records, so this part is a demonstration on a corruption I invented, labelled synthetic everywhere.

On 15% of series-days, 40% of the shelf disappears unrecorded. A staff count (truth plus noise of one unit) comes every 3 days. A hidden-Markov filter keeps a probability over stock levels, predicts with the known flows and the loss model, and updates on each count. Orders use the filter's posterior mean.

| Stock used for the order | MAE, units | Fill rate % | Waste % | Profit after penalty |
|---|---|---|---|---|
| true stock | 0 | 94.3 | 0.81 | 100,525 |
| book stock only | 8.6 | 79.8 | 0.25 | 75,769 |
| book reset at each count | 1.17 | 93.6 | 0.76 | 99,338 |
| HMM filter | 1.15 | 94.0 | 0.81 | 99,904 |

![Stock HMM: true, book and filtered stock for one series, and profit by stock estimate.](../results/stock_hmm/stock_hmm.png)

A drifting book stock costs 24.6% of profit. Counts recover almost all of it, and the filter adds 0.6% over simply resetting at each count. The filter is given the true loss process, so this is a best case; a wrong loss rate would do worse and I did not test it. The point is narrow: stock accuracy is worth money, and when counts are cheap and precise a reset gets most of it.

## Where It Fails

- **Recovered demand (step 3).** The test blanks hours at random. Real stockouts come on busy days and may have a different shape within the day. That error is not measured. A day whose observed sales are about 70 units and whose recovered demand is about 260 (it happens in the first series I plotted) sits at the cap, and should not be read as a measurement.
- **Forecasts (step 4).** The errors include the recovery error from step 3. Calibration is marginal across series, not per series; the low-volume tercile stays under target. Weekly patterns rest on 14 weeks. Discounts and holidays are used as if known in advance.
- **Orders (step 5).** The rule treats later deliveries as sitting behind the unit, which holds under oldest-first selling. It does not solve the dynamic program across days or the integer program across SKUs that share a truck or a shelf, which is what a production system needs. Shelf capacity here is per SKU.
- **Replay (step 6).** Demand in the replay is recovered demand, itself a model. 38 days is short, and the bootstrap resamples series, not days.
- **Replay feedback.** The forecasts learn from recovered demand history from the dataset, not from the replay's own stockouts. In a real system a policy's stockouts censor the data its model learns from, which is why the uncensoring step has to run continuously.
- **Replay simplifications.** No substitution between SKUs, no customers picking the freshest unit, no markdowns before expiry, one price and cost pair for every SKU.

## What It Means in Practice

- **Measure the stockout share before trusting a sales history.** In this data 44.7% of series-days had one, and censoring cost more than the choice of forecasting model.
- **Sort quantiles before ordering from them.** Independent quantile models crossed on 37.7% of forecasts; sorting is one line and costs nothing in pinball loss.
- **Compare ordering rules at the same fill rate.** Waste alone rewards a rule that runs out of stock: the naive rule shows 0.15% waste at 72.4% fill rate.
- **Give the order rule the shelf life.** The textbook newsvendor reached a fill rate of 75.9% where the shelf-aware version reached 94.3%, and the gap to a safety-stock rule widens with a short shelf life, a longer lead time or a longer review period.
- **Know what the case pack costs.** Pack rounding took 2.1% of expected profit, and choosing the better of the two neighbouring multiples recovered a small part of it.
- **Stock accuracy is worth money.** A drifting book stock cost 24.6% of profit in the synthetic demonstration.

## Metrics and Verification

WAPE is the sum of absolute errors over the sum of demand, on the median forecast; bias is its signed version (negative means under-forecast). CRPS is the approximation above, and 80% coverage should be near 0.80. Fill rate is the share of demand served, waste is the share of bought units written off, and profit after penalty is gross margin minus the cost of customers who switch store after a stockout.

The checks, in the order they matter:

- **Known answers for the part with no ground truth.** Demand recovery is scored on 96,045 blanked-out in-stock days.
- **No peeking.** Each forecast origin uses only data known then; the calibration days are never in the fit; the hour profile is learned on days 0 to 44 only.
- **Equal availability.** Gains are quoted at matched fill rate, with 95% intervals from 300 bootstrap resamples of the series. They ignore the uncertainty of the 38 counted days.
- **Two scoring sets for forecasts.** All days (target: recovered demand) and 15,769 clean days (target: observed sales). The clean set is biased towards quiet days, so I used the first.
- **17 unit tests pass**, listed under "Is the Code Right?".

## Limits

| Limit | Why it matters | Next step |
|---|---|---|
| Public Chinese online-grocery data from one retailer in 2024 | Assortment, shelf lives, delivery rhythm and customer behaviour differ in other markets and in store-based supermarkets; no number here transfers | Rerun the scripts on data with the same columns |
| Costs, packs, shelf life and lead time are assumed | They are swept, not measured | Start from a retailer's actual costs and pack sizes |
| Recovered demand is a model | Tested on random masks, with unknown error on real stockouts | Test on stockouts with a known cause |
| 97 days, 4 stores, one city, 38 counted days | Shows how the steps behave, not a general accuracy | A longer, wider set |
| One SKU at a time | No shared shelf, truck or supplier constraints, no substitution, no promotion planning | A dynamic program over the shelf life with an integer program across SKUs; markdown before expiry as a decision |
| No time-series foundation model | I tried zero-shot Chronos-Bolt as an extra baseline; the weights download stalled in this environment, so there is no result | Add it first |
| Gains are against policies I wrote | They show where the method helps and roughly by how much under stated assumptions, not what any retailer loses today | Replay a retailer's own ordering history |
| One LightGBM per quantile | Crossing, fixed by sorting | A hierarchical or distribution-forecasting model; a replay in which the model's own stockouts censor what it learns |

## Try It

- Rerun the experiment: every script, test and result file is in [dzakybd/open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering).

```bash
uv run scripts/fetch.py --city 0 --n-stores 4
uv run scripts/audit.py
uv run scripts/uncensor.py
uv run scripts/forecast.py --h 1
for h in 2 3 4 5; do uv run scripts/forecast.py --h $h --no-figures --skip-sales-model; done
uv run scripts/order.py --origin 80 --pack 6 --shelf-life 3
uv run scripts/simulate.py
uv run scripts/stock_hmm.py
uv run --with pytest --with numpy pytest
```

- Browse the results in the [demo Space](https://huggingface.co/spaces/dzakybd/open-fresh-ordering): the numbers and figures from this post, plus a newsvendor calculator for your own price, cost, pack size and demand, in your browser with nothing to install.

![The demo Space: the results of each step and a newsvendor calculator.](space-screenshot.png)

If you plan replenishment for fresh food: which item would you test first, and which of my assumptions would break on it? I would like to know where this would and would not hold.

## References

- Wang et al., *FreshRetailNet-50K*, [arXiv:2505.16319](https://arxiv.org/abs/2505.16319). Data: Dingdong-Inc, [Hugging Face](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) (CC BY 4.0). Code: MIT.
- Chernozhukov, Fernandez-Val, Galichon, *Quantile and probability curves without crossing*, Econometrica 78(3), 2010.
- Romano, Patterson, Candes, *Conformalized quantile regression*, NeurIPS 2019.
- Gneiting, Raftery, *Strictly proper scoring rules, prediction, and estimation*, JASA 102, 2007.
- Syntetos, Boylan, *The accuracy of intermittent demand estimates*, International Journal of Forecasting 21(2), 2005.
