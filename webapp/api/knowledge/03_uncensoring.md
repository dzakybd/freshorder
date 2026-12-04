# Recovering demand hidden by stockouts

**Method.** For each series, learn the share of daily sales that falls in each hour from fully in-stock days (days 0-44 only), shrunk toward the pooled profile of all series with 10 pseudo-days. A day's demand = observed sales / (share of the profile that fell in hours that were in stock). The estimate is never below observed sales, the multiplier is capped at 4, and days with an in-stock share below 0.25 are flagged low confidence (`series_days.low_conf`).

**How it was checked, with known answers.** Real stockouts have no ground truth, so: take fully in-stock days after day 44, blank out the hours of a real stockout mask from another series-day, and compare the recovered total with the untouched one. 96,045 cases. Daily error (WAPE) 34.2% for the naive "sales = demand" to 19.0% with the series profile; bias -34.2% to +1.3%. The error grows as the in-stock share falls (38.3% WAPE below a 0.25 in-stock share).

**On the real data.** Recovery adds 26.4% to total units (750,989 to 949,292) and 56.9% on stockout days; 31.6% of series-days gain more than 20%; 3.7% are low confidence.

**Limits.** The test removes hours at random with respect to demand, which flatters the method: real stockouts happen on busy days and may have a different intraday shape. The 26.4% uplift on real data is a model output with no ground truth. Recovered demand is therefore called "recovered demand", never "actual demand".

**Why it matters for ordering.** Every downstream step (forecast target, order, replay) uses recovered demand. Without it the model learns the censored level, orders less, stocks out again: the feedback loop.
