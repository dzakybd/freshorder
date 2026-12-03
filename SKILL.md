---
name: open-fresh-ordering
description: Forecast fresh (perishable) demand probabilistically, recover demand hidden by stockouts, compute profit-maximising store orders under case-pack, shelf-life, lead-time and shelf-capacity limits, and replay a backtest that reports waste, availability and margin. Use when asked how much a store should order of a perishable item, how much waste or lost sales a better ordering rule would change, or whether sales data understates demand because of stockouts.
---

# open-fresh-ordering

Small standalone scripts, run with `uv run`. Each one writes `metrics.json` and figures to its own folder under `results/`. The agent only orchestrates: every number comes from a script, so it can be rerun. Read `README.md` for the numbers and limits behind each step.

## Which script for which question

| Question | Script | Needs |
|---|---|---|
| Get the data | `scripts/fetch.py` | internet to the Hugging Face hub (uses `huggingface_hub`, never curl) |
| Is the data usable? How censored is it? | `scripts/audit.py` | `data/subset.parquet` |
| What would we have sold without stockouts? | `scripts/uncensor.py` | audit's input; writes `data/demand.parquet` |
| How uncertain is tomorrow's demand? | `scripts/forecast.py --h N` | `data/demand.parquet`; writes `data/forecast_hN.npz` |
| How much should this store order today? | `scripts/order.py --origin D` | forecasts for h = lead + review - 1 and h = lead + shelf life - 1 |
| What does a policy change in waste, availability, margin? | `scripts/simulate.py` | forecasts for h = 1..5 |
| Does fixing noisy recorded stock matter? (synthetic) | `scripts/stock_hmm.py` | simulate's inputs |

Full pipeline, in order:

```bash
uv run scripts/fetch.py --city 0 --n-stores 4
uv run scripts/audit.py
uv run scripts/uncensor.py
for h in 1 2 3 4 5; do uv run scripts/forecast.py --h $h --no-figures --skip-sales-model; done   # h=1 without the flags for the figure and the censored-sales comparison
uv run scripts/order.py --origin 80
uv run scripts/simulate.py
uv run scripts/stock_hmm.py
uv run --with pytest --with numpy pytest
```

## How to read the outputs

- **Units.** The dataset's sales are normalised by an unpublished coefficient. Scripts multiply by `UNIT_SCALE = 10` and call the result "units". Cost, price and pack size are assumptions in those units, not facts about any store.
- **`uncensor.py`** `synthetic_check` is the only evidence on accuracy: it blanks real stockout hours on days that were fully in stock and compares with the known total. Report that WAPE, not the uplift on real stockout days, which has no ground truth. Days with `in_stock_share < 0.25` are low confidence.
- **`forecast.py`** reports on two sets of rows: `all_days` (target = recovered demand) and `clean_days_only` (target = observed sales on days with no stockout hour). The clean-day set is biased toward quiet days, so a model trained on censored sales looks better there than it is. Prefer `all_days`; mention both.
- **Metrics.** `wape_p50` is on the median forecast. `bias_p50` is signed (negative = under-forecast). `crps_scaled` is an approximation from 19 quantiles, as a share of mean demand. `coverage_80` should be near 0.80.
- **`order.py`** returns one order per series. `order_units` is a multiple of the pack and at most the shelf capacity minus the inventory position. Use `--single-period` only to show the textbook version; it under-orders when shelf life is several days.
- **`simulate.py`** compares policies on the same recovered demand. For a fair waste comparison use `matched_fill_rate_to_d`: policies a and b with their parameter tuned until their fill rate equals policy d's. The raw `d_vs_a` gap is mostly the naive rule running out of stock. Treat `roi_extrapolation` as an illustration: it scales linearly with the assumed price per unit.
- **`stock_hmm.py`** corrupts the stock on purpose. It shows that the filter works when its loss model is right. It says nothing about real store records.

## What to check before answering

1. State that the data is public Chinese e-grocery data (FreshRetailNet-50K, CC BY 4.0), not the user's stores, and that costs are assumed.
2. If the user supplies their own costs, pack size, shelf life and lead time, pass them to `order.py` or `simulate.py` and rerun; do not reuse the numbers in `results/`.
3. Quote `paired_bootstrap_over_series_95ci` when giving a gain. It resamples series, not days, so it ignores the uncertainty of the 38 counted days.
4. Say when a result rests on recovered demand: in the replay the "true" demand is itself an estimate.

## Limits

Recovered demand is a model, not an observation. The replay feeds each policy history that its own stockouts do not censor, except policy a2. Substitution between SKUs, FIFO versus customers taking the freshest item, promotions chosen by the retailer, and supplier constraints are not modelled. One city, four stores, 97 days. See `README.md`.
