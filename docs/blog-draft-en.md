---
title: "open-fresh-ordering: A Skill That Lets an AI Agent Forecast Fresh Demand, Order for a Store and Replay What It Changes in Waste"
date: "2026-12-05"
tags: ["ai", "agents", "forecasting", "retail", "operations-research"]
summary: "An open-source skill, in the same pattern as open-urban-analysis and open-satellite-analysis, for a problem every supermarket has: how much of each fresh item to order tomorrow. Built on a real public dataset of hourly perishable sales with stockout flags (FreshRetailNet-50K, CC BY 4.0). It recovers demand hidden by stockouts, forecasts it as a distribution, computes profit-maximising orders under pack, shelf-life, lead-time and shelf-space limits, and replays the result day by day. With the numbers, how each step was checked, where it fails, the data and licences, and the limits of public data from another country."
language: en
readingTime: "20 min read"
status: draft, not published
---

## Four Hundred Orders Before the Store Opens

Picture the fresh department manager of a supermarket. Before the doors open she has to order about 400 items: tomatoes, cabbage, raspberries, chicken, tofu, bread. Each one has a different delivery day, a case that comes in sixes or twelves, a shelf that holds only so much, and a use-by date measured in days. She does not compute any of it. She looks at the shelf, remembers last Saturday, thinks about the weather, and types a number. The system helps by showing what sold yesterday.

Two things go wrong, in opposite directions. Order too little and the shelf is empty by 5 p.m. The customer who wanted raspberries goes to another store, and some of them stay there. Order too much and the surplus is thrown away that evening, with its purchase cost. Both mistakes are invisible in the data the store keeps. Waste is a number in a report. A stockout is worse: it is missing sales, and a missing sale leaves no row. The sales history says the store sold 40 trays, when it may have wanted to sell 65. The next order is based on 40.

This is the problem that fresh-ordering systems exist to solve, and the way it is solved is more interesting than "forecast better". It has four parts: recover the demand the stockouts hid, forecast it as a range and not as one number, turn the range into the order that makes the most profit under real constraints, and prove with a replay that the new order changes waste and availability. I built [open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering) to do all four on a real public dataset, as a skill an agent can pick up: small scripts that do the computing, and instructions that tell the agent which one to use and how to read what it returns.

**Code:** [github.com/dzakybd/open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering) (MIT)

> **TL;DR**
>
> - **What it is:** a skill for an AI coding agent, made of standalone `uv run` scripts, each writing `metrics.json` and figures. It goes from a data audit to demand recovery, quantile forecasts, newsvendor orders with pack, shelf-life, lead-time and shelf-capacity limits, and a day-by-day replay with FIFO ageing.
> - **Data:** FreshRetailNet-50K (CC BY 4.0), hourly sales and hourly stockout flags for perishable SKUs in Chinese online-grocery stores. I use 647 store-SKU series in 4 stores, 97 days.
> - **What I found:** 44.7% of series-days have a stockout hour; fixing that raises the accuracy of recovered demand on days with known answers from 34.2% error to 19.0%. Quantile models cross on 37.7% of forecasts until you sort them. At the same fill rate (94.3%), an order rule that understands shelf life wastes 34 to 42% less than a naive or safety-stock rule and earns 1.3 to 1.9% more. With a one- or two-day shelf life or a two-day lead time the gap is 9% or more.
> - **The honest framing:** this is public Chinese e-grocery data, not an Indonesian supermarket. The dataset has no costs, packs, shelf lives or lead times, so all of those are my assumptions. "Demand" in the replay is itself an estimate.

## What It Is Useful For

| Who asks | The question | Script |
|---|---|---|
| Fresh managers, planners | How much of this item should this store order today, given pack size and shelf space? | `order.py` |
| Replenishment teams | If we change the ordering rule, what happens to waste, lost sales and margin? | `simulate.py` |
| Analysts | Do our sales numbers understate demand because items run out? | `audit.py`, `uncensor.py` |
| Data scientists | Do the quantile forecasts cross, and are they calibrated? | `forecast.py` |
| Store operations | What does a wrong stock record cost, and does a filter on counts fix it? | `stock_hmm.py` (synthetic) |

## How It Works, Step by Step

| Step | Script | Output |
|---|---|---|
| 1. Get the data | `fetch.py` | a cached subset and the dataset card facts |
| 2. Audit | `audit.py` | gaps, zeros, stockout share, censoring, ADI and CV², outliers |
| 3. Recover latent demand | `uncensor.py` | daily demand with stockout hours filled, plus a check against known answers |
| 4. Probabilistic forecast | `forecast.py` | 19 quantiles per series-day from seven models; WAPE, bias, pinball, CRPS, coverage, crossing |
| 5. Orders | `order.py` | newsvendor order per series with pack, shelf cap, lead time, review period, current stock |
| 6. Replay | `simulate.py` | FIFO replay of eight policies, bootstrap intervals, sensitivity, a money illustration |
| 7. Stock reliability | `stock_hmm.py` | a hidden-Markov filter on a deliberately corrupted stock record (synthetic) |

The agent reads `SKILL.md`, picks the script that matches the question, runs it and reads the output. It does not do the arithmetic. That is why every number below can be rerun and why a gain claimed in a message can be traced to a file.

## The Data

[FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) comes from Dingdong, a Chinese online grocer: 50,000 store-SKU series from 898 stores in 18 cities, 865 perishable SKUs, hourly sales over 90 training days plus 7 evaluation days (28 March to 2 July 2024), and, the part that matters here, an hourly flag for whether the item was out of stock. The licence is CC BY 4.0. I downloaded it only through `huggingface_hub`.

I took every SKU of the 4 largest stores in city 0: 647 series and 62,759 series-days, none missing. A few things to know about it before reading any number:

- **The quantity is normalised.** `sale_amount` is multiplied by an unpublished coefficient. I multiply it by 10 and call the result "units". A typical series sells 7.7 units a day. The unit itself is unknown.
- **There are no costs, prices, pack sizes, shelf lives or lead times.** They are assumptions in the scripts and are swept in the sensitivity runs.
- **It is online grocery with daily replenishment.** An Indonesian supermarket fresh department with walk-in customers, different packs and different delivery rhythms is not the same business.

## Step 1: How Much Is Hidden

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

![Audit](../results/audit/audit.png)

## Step 2: Recovering Demand

The method is simple on purpose. For each series I learn what share of daily sales falls in each hour, using days with no stockout in the first 45 days. For any day, demand is estimated as observed sales divided by the share of that profile that fell in hours when the item was in stock. The estimate cannot go below what was sold, and the multiplier is capped at 4.

The real stockouts have no ground truth, so I built a test that does. Take days that were fully in stock, blank out the hours of a real stockout pattern from another series-day, and compare the recovered total with the true one. 96,045 cases:

| In-stock share of the day | Cases | Naive WAPE | Naive bias | Recovered WAPE | Recovered bias |
|---|---|---|---|---|---|
| below 0.25 | 8,336 | 88.2% | -88.2% | 38.3% | +1.7% |
| 0.25 to 0.5 | 17,531 | 59.3% | -59.3% | 32.8% | +1.5% |
| 0.5 to 0.75 | 29,697 | 35.9% | -35.9% | 19.6% | +1.6% |
| 0.75 to 1 | 40,481 | 11.7% | -11.7% | 8.8% | +0.8% |
| all | 96,045 | 34.2% | -34.2% | 19.0% | +1.3% |

![Uncensor](../results/uncensor/uncensor.png)

On the real data the method adds 26.4% to total sales and 56.9% on stockout days. That number has no ground truth. It is what the model says, bounded only by the test above.

**Where it fails.** The test blanks hours at random. Real stockouts come on busy days and may have a different shape within the day. That error is not measured. A day whose observed sales are 70 and whose recovered demand is 260 (it happens in the first series I plotted) sits at the cap, and should not be read as a measurement.

## Step 3: Forecasting a Range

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

![Forecast](../results/forecast/forecast.png)

Three things stand out.

**Censoring costs more than the choice of model.** The same LightGBM trained on observed sales carries a bias of -19.2%, nearly the same as the 7-day mean, and its 80% interval covers 66.5% of outcomes. Trained on recovered demand, WAPE falls from 34.2% to 31.8% and coverage rises to 78.3%.

**Independent quantile models cross.** One model per quantile level is the easy way to get a distribution, and 37.7% of the forecasts have a lower quantile above a higher one. The total inversion is small, 3.2% of the median, and none puts the 5% quantile above the 95%. Sorting along the level axis removes every crossing without changing the pinball loss at three decimals. It costs one line, and ordering code that takes the 95% quantile out of a crossed set gets nonsense.

**Conformal recalibration helped a little here.** The 80% interval covers 79.8% after, 78.3% before. By volume tercile it goes from 76.9, 79.0 and 79.0% to 77.8, 80.5 and 81.1%. The base model was already close to calibrated. In the unit test, where I give it a deliberately narrow forecaster, it takes 80% coverage from below 70% to 80%.

**How it was checked.** Each origin uses only data known then; the calibration days are never in the fit. I also scored on the 15,769 rows with no stockout hour, where observed sales are the truth. There the model trained on censored sales looks best (WAPE 27.5% against 30.2%), because fully in-stock days are quiet days and a forecaster that under-predicts is rewarded on them. I did not use that set for decisions.

**Where it fails.** The errors include the recovery error from step 2. Calibration is marginal across series, not per series; the low-volume tercile stays under target. Weekly patterns rest on 14 weeks. Discounts and holidays are used as if known in advance.

## Step 4: From a Range to an Order

Suppose the forecast is a distribution of tomorrow's demand. How many units should the store order? The textbook answer is the newsvendor. If a unit sells for p and costs c, one unit too few costs (p − c) in lost margin plus a penalty for the customers who walk away, and one too many costs c minus whatever it fetches as salvage. The best order is the demand quantile at the ratio of the first to the sum of both. With a 30% margin, nothing recovered from waste, and a 60% chance that a customer who finds an empty shelf shops elsewhere next time, that quantile is 0.41. The best order is below the median demand. The stores' instinct to keep shelves full is an availability target; the profit-maximising stock for a 30%-margin, perishable item is lower than that.

**But the textbook rule is wrong for a unit with a shelf life of three days.** A tray left over tonight is mostly sold tomorrow, not thrown away. Charging it the full cost of waste makes the store under-order. In my replay this version reaches a fill rate of only 75.9%.

The fix is to ask the question about the unit at position x in the queue, with units sold oldest first. It earns a margin if tomorrow's demand reaches x. It is wasted only if demand over its whole remaining life stays below x. The best position solves Cu · P(D_tomorrow > x) = Co · P(D_life < x). Both distributions come from the forecasts, which is why `forecast.py` is run for horizons from one to five days. The order is the position minus what the store already holds and has on the way, capped by shelf capacity and rounded to a case.

Rounding is a second place where intuition fails. Expected profit is a smooth hump over the order quantity, so the best multiple of the pack is one of the two next to the peak, and not always the nearest. For the 647 series on day 80, with packs of 6, the order was the better neighbour and not the nearest on 7.4% of series, worth 0.08% of expected profit; the whole pack constraint costs 2.1% of expected profit compared with ordering any quantity.

![Order](../results/order/order.png)

| Order example, day 80, 647 series | |
|---|---|
| Units ordered with pack and shelf cap | 11,496 |
| Units without pack or cap | 11,774 |
| Series where the shelf cap binds | 8.2% |
| Expected profit lost to pack rounding | 2.1% |

**How it was checked.** Unit tests: the order is the critical-ratio quantile for uniform demand; the pack choice matches a brute-force search over 11 multiples; the cap holds; at a one-day shelf life the new rule is the textbook one.

**Where it fails.** It treats later deliveries as sitting behind the unit, which holds under oldest-first selling. It does not solve the dynamic program across days or the integer program across SKUs that share a truck or a shelf, which is what a production system needs. Shelf capacity here is per SKU.

## Step 5: Replaying It

Proof of value is a replay. `simulate.py` runs 38 days (55 to 92) for the 647 series: deliveries arrive after the lead time, stock ages oldest-first and is written off at the end of its shelf life, and demand is the recovered demand. My assumptions are a price of 1.00, a unit cost of 0.70, no salvage, a 60% switching chance (each switch costing one more unit margin), a 3-day shelf life, daily orders with a 1-day lead time, packs of 6, and a shelf that holds 2 days of mean demand.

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

![Replay](../results/simulate/policies.png)

The first thing the table says is that waste is the wrong number to look at alone. The naive rules have almost no waste because they run out of stock: 27.6% of demand is lost under policy a, and 44.1% under a2, whose own stockouts lower its next orders (the trap a store falls into when it orders what it sold). A fair comparison needs the same availability. So I tuned a multiplier on policy a and the service level of policy b until their fill rates matched d's, 94.3%:

| Against | Waste of the alternative | Waste of d | Waste cut | Profit gain of d (95% interval) |
|---|---|---|---|---|
| a, scaled 2.61 times | 1.49% | 0.99% | 34% | +1.3% (0.6 to 2.0) |
| b, at 97.0% service | 1.72% | 0.99% | 42% | +1.9% (1.1 to 3.1) |

The intervals are from 300 bootstrap resamples of the series. This is the honest version of the headline: at equal availability, the shelf-aware newsvendor on conformal quantiles wastes a third to two-fifths less, and earns about 1 to 2% more profit. The oracle, which knows demand, earns 3.4% more than d (95% interval 2.8 to 4.2%). The step from sorted to conformal quantiles (c to d) adds 0.1% of profit, and the interval just clears zero. That small gain is a finding too.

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

![Sensitivity](../results/simulate/sensitivity.png)

**A figure in money, with its assumptions.** Take an average selling price of 2.00 per unit, 161 SKUs per store, and the 38 counted days repeating all year. Against the equal-availability alternatives, d's gross margin is higher by 6,193 (against a) and 8,989 (against b) per store per year, and it avoids 4,424 and 6,422 units of waste. These scale linearly with the price per unit I assumed and with the number of SKUs; since the unit itself is unknown the price is arbitrary. Read it as a formula.

**How it was checked.** Unit tests for FIFO order, write-off at exactly the shelf life and the cap; the oracle as a ceiling; bootstrap intervals over series; agreement between the two newsvendor versions at a one-day shelf life.

**Where it fails.**

- Demand in the replay is recovered demand, itself a model. 38 days is short, and the bootstrap resamples series, not days.
- The forecasts learn from recovered demand history from the dataset, not from the replay's own stockouts. In a real system a policy's stockouts censor the data its model learns from, which is why the uncensoring step has to run continuously.
- No substitution between SKUs, no customers picking the freshest unit, no markdowns before expiry, one price and cost pair for every SKU.

## A Stock Record That Lies

Everything so far assumes the store knows what it has. Often it does not: breakage, theft and spoilage found late are not recorded, and the book stock drifts above the shelf. The dataset has no stock records, so this part is a demonstration on a corruption I invented, labelled synthetic everywhere.

On 15% of series-days, 40% of the shelf disappears unrecorded. A staff count (truth plus noise of one unit) comes every 3 days. A hidden-Markov filter keeps a probability over stock levels, predicts with the known flows and the loss model, and updates on each count. Orders use the filter's posterior mean.

| Stock used for the order | MAE, units | Fill rate % | Waste % | Profit after penalty |
|---|---|---|---|---|
| true stock | 0 | 94.3 | 0.81 | 100,525 |
| book stock only | 8.6 | 79.8 | 0.25 | 75,769 |
| book reset at each count | 1.17 | 93.6 | 0.76 | 99,338 |
| HMM filter | 1.15 | 94.0 | 0.81 | 99,904 |

![Stock HMM](../results/stock_hmm/stock_hmm.png)

A drifting book stock costs 24.6% of profit. Counts recover almost all of it, and the filter adds 0.6% over simply resetting at each count. The filter is given the true loss process, so this is a best case; a wrong loss rate would do worse and I did not test it. The point is narrow: stock accuracy is worth money, and when counts are cheap and precise a reset gets most of it.

## Limits and What I Would Improve Next

- **Not Indonesia.** One Chinese online grocer in 2024. Assortment, shelf lives, delivery rhythm and customer behaviour differ from an Indonesian supermarket. The scripts run on any data with the same columns; no number here transfers.
- **Costs, packs, shelf life and lead time are assumed.** They are swept, not measured. A real deployment starts with the retailer's actual costs and pack sizes.
- **Recovered demand is a model**, tested on random masks, with unknown error on real stockouts.
- **Small window.** 97 days, 4 stores, one city, 38 counted days.
- **One SKU at a time.** No shared shelf, truck or supplier constraints, no substitution, no promotion planning.
- **No time-series foundation model.** I tried zero-shot Chronos-Bolt as an extra baseline; the weights download stalled in this environment, so there is no result. It is the first thing I would add.
- **Gains are against policies I wrote.** They show where the method helps and roughly by how much under stated assumptions. They are not a claim about any retailer's current waste.
- **Next:** a dynamic program over the days of the shelf life with an integer program across SKUs sharing a constraint; markdown before expiry as a decision; a hierarchical or distribution-forecasting model in place of one LightGBM per quantile; and a replay in which the model's own stockouts censor what it learns.

## Try It

```bash
uv run scripts/fetch.py --city 0 --n-stores 4
uv run scripts/audit.py
uv run scripts/uncensor.py
uv run scripts/forecast.py --h 1
for h in 2 3 4 5; do uv run scripts/forecast.py --h $h --no-figures --skip-sales-model; done
uv run scripts/order.py --origin 80 --pack 6 --shelf-life 3
uv run scripts/simulate.py
uv run scripts/stock_hmm.py
```

## Data and Licences

- **FreshRetailNet-50K**, Dingdong-Inc, Hugging Face (revision `c374e85`), released 5 August 2025. CC BY 4.0. Wang et al., [arXiv:2505.16319](https://arxiv.org/abs/2505.16319).
- **Code:** MIT.

**Not used:** no real costs, prices, stock records, orders, write-offs or deliveries.

## References

- Wang et al., *FreshRetailNet-50K*, [arXiv:2505.16319](https://arxiv.org/abs/2505.16319).
- Chernozhukov, Fernandez-Val, Galichon, *Quantile and probability curves without crossing*, Econometrica 78(3), 2010.
- Romano, Patterson, Candes, *Conformalized quantile regression*, NeurIPS 2019.
- Gneiting, Raftery, *Strictly proper scoring rules, prediction, and estimation*, JASA 102, 2007.
- Syntetos, Boylan, *The accuracy of intermittent demand estimates*, International Journal of Forecasting 21(2), 2005.
- Public posts by the Ida / RELEX Fresh team on quantile crossing, likelihood training for probabilistic forecasts, and the newsvendor model for fresh orders, which describe the problems this project imitates.
