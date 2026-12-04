# What moves demand: calendar, weather, promotions

Source: `scripts/context_effects.py` -> `results/context/metrics.json`, table `context_effects` (one row per group and factor). Console tab: `context`.

## Method in two lines
Each series-day's recovered demand is compared with the same item's own average over the 7 days before and after (non-promotion days only). Day-level factors (weekday, holiday, rain, temperature) use a weighted fit with 7-day block bootstrap intervals; promotion and discount compare items on the same day with a bootstrap over series. Descriptive, not causal.

## What it found (all 647 series)
- Weekends move demand most: Saturday +22.3% and Sunday +29.2% against Monday.
- Promotions: +18.7% on promotion days. Price cuts over 20%: +69.9%; cuts up to 10%: +3.9%.
- A public holiday on a weekday: +13.9%, but the 95% interval is wide (+1.5% to +33.3%) and the in-stock-only check loses it.
- Rain: no clear effect (moderate -2.7%, heavy -3.2%; both intervals include zero).
- A day more than 1 °C warmer than its fortnight: -13.6%, but the in-stock-only check loses it (-3.3%, interval includes zero). Treat it as the least reliable effect.
- Promotion lift differs a lot by category group: from +1.4% (cat_20) to +34.9% (cat_31).

## Does weather help the order? No.
Adding the dataset's weather columns to the forecast did not improve it, and the replay at the same fill rate (94.30%) got slightly worse: with weather known on the order day, waste +0.072 pp and profit after penalty -0.18% (95% CI -0.31 to -0.06); even with a perfect weather forecast, profit -0.12%. The no-weather rerun reproduces `results/forecast/metrics.json` exactly.

## Why weather is hard to read here
Temperature tracks the season (correlation with the day index 0.99), rain comes in spells and its heavy days cluster in 2024-06-15..07-02, and only 6 holidays fall on weekdays. The dataset's weather also looks smoothed (see topic `local_context`).

## How to answer
Use readonly_sql on `context_effects` (columns grp, factor, kind, label, shift_pct, ci_lo_pct, ci_hi_pct, in_stock_shift_pct, ...; grp 'all' or 'cat_<id>') for numbers, and run_metrics step 'context' for the forecast and replay detail. Navigate to tab `context`.
