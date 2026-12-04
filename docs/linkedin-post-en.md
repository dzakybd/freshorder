A fresh department manager orders around 400 items before the store opens, mostly from memory of last Saturday. When an item sells out at 5 p.m., the system records 40 sold. It does not record the 25 that customers wanted. Tomorrow's order starts from 40.

To see how much that matters I ran an experiment, open-fresh-ordering, on a public dataset: hourly sales and stockout flags for perishables in Chinese online-grocery stores (FreshRetailNet-50K, CC BY 4.0). 647 store-SKU series, 97 days.

What I found:

- 44.7% of series-days had at least one stockout hour. Recovering the hidden demand cut the daily error on a ground-truth test from 34.2% to 19.0%.
- One LightGBM model per quantile gave crossing quantiles on 37.7% of forecasts. Sorting fixed it. Conformal recalibration moved 80% interval coverage from 78.3% to 79.8%.
- A textbook newsvendor under-orders when an item lasts several days. Letting a unit be sold on later days fixed that. At the same 94.3% fill rate it wasted 34 to 43% less than a naive or safety-stock rule and earned 1.3 to 1.9% more. With a one- or two-day shelf life or a two-day lead time the gap was 9% or more.

What it does not show: this is Chinese online grocery (Dingdong Maicai, one anonymised city), not a store-based supermarket. Costs, pack sizes and shelf lives are my assumptions, and I swept them. "True demand" in the replay is itself an estimate, over 38 days and 4 stores.

It is an experiment, not a tool: small `uv run` scripts that write metrics and figures, so each number can be rerun. MIT.

github.com/dzakybd/open-fresh-ordering

#forecasting #retail #supplychain #machinelearning
