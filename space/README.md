---
title: open-fresh-ordering
emoji: 🥬
colorFrom: green
colorTo: gray
sdk: static
pinned: false
license: mit
short_description: "Fresh ordering: stockouts, shelf life, newsvendor, replay"
---

# open-fresh-ordering showcase

Forecast fresh demand as a distribution, recover the demand that stockouts hid, turn the distribution into profit-maximising store orders under case-pack, shelf-life, lead-time and shelf-capacity limits, and replay the result day by day to see what it changes in waste, availability and margin.

Seven steps on a public dataset (FreshRetailNet-50K, hourly sales of perishable SKUs with an hourly stockout flag): fetch, audit, uncensor, forecast, order, simulate and a stock-record filter. Each step shows its numbers, its figure and where it fails. The page also has a newsvendor calculator for your own price, cost, pack size and demand. It is precomputed from the repo's `metrics.json` files and calls no model.

Code: [github.com/dzakybd/open-fresh-ordering](https://github.com/dzakybd/open-fresh-ordering).

The data is public Chinese online-grocery data, not an Indonesian supermarket, and it has no costs, pack sizes or shelf lives, so those are assumptions. Gains are measured against policies written for the comparison, not against any retailer. Data: FreshRetailNet-50K, Dingdong-Inc (CC BY 4.0). Code: MIT.
