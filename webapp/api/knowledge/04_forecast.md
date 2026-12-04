# Probabilistic forecasts

**What is forecast.** Recovered demand summed over the next h days after a decision day (origin), h = 1 to 5, as 19 quantiles (levels 0.05, 0.10, ..., 0.95). A quantile q_tau is the amount demand stays below with probability tau. The fan in the Forecast tab: p05-p95, p10-p90 and the median p50.

**Models.** LightGBM global model, one model per quantile level, refit every 7 days on data known at the time; features: lags, rolling means, weekday, discount, holiday and activity flags, category. Baselines: 7-day mean of sales or of recovered demand with empirical residual quantiles, same weekday last week. Rolling-origin backtest, origins 54-95, 27,174 forecasts at h = 1.

**Accuracy (h = 1, against recovered demand).** LightGBM conformal: WAPE 31.8% vs 35.2% for the 7-day mean of recovered demand; CRPS 24.4% vs 27.2% of mean demand; 80% interval coverage 79.8% vs 74.7%. Trained on raw sales instead, bias is -19.2%: censoring costs more than the model choice.

**Crossing.** Independent quantile models can cross (a lower level above a higher one): 37.7% of forecasts had at least one crossing; sorting along the level axis removes all of them (0%) and can only lower pinball loss.

**Conformal recalibration.** Split-conformal on the 14 days before each block widens or narrows the intervals so they cover what they claim: 80% coverage 78.3% -> 79.8%, 90% coverage 88.1% -> 89.7%. Coverage is marginal over series, not per series: the low-volume tercile stays below target.

**Terms.** WAPE = sum|y - f| / sum y (of the median). Bias = sum(f - y) / sum y. Pinball loss scores one quantile; CRPS ~ twice the mean pinball over the 19 levels, scores the whole distribution. Coverage of the 80% interval = share of outcomes between p10 and p90 (target 80%).

**Why a distribution.** Ordering the average demand stocks out on a large share of days; the best order is a cost-based quantile, not the mean. Forecast accuracy is not the business KPI: waste, availability and margin are.
