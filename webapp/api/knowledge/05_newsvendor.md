# The order: a newsvendor that knows about shelf life

**Textbook newsvendor.** Cu = cost of one unit too few = margin (p - c) + stockout penalty (switch probability x one more unit of margin). Co = cost of one unit too many = c - salvage. With price 1.0, cost 0.70, switch 60%: Cu = 0.48, Co = 0.70. The profit-maximising single-period stock is the demand quantile at the critical ratio Cu / (Cu + Co) = 0.41, below the median. In the replay this version (policy c1) reaches only a 75.9% fill rate, because it charges a leftover unit the full cost although with a 3-day shelf life it is mostly sold tomorrow.

**Shelf-life-aware version (policies c0, c, d).** Units sell oldest first. A unit at position x in the queue earns Cu if demand over the protection horizon D_h reaches x, and costs Co only if demand over its whole selling life D_w stays below x. Best position: Cu · P(D_h > x) = Co · P(D_w < x). D_h covers lead time + review period - 1 day; D_w covers lead time + shelf life - 1 day. Both distributions come from the quantile forecasts (horizons 1 and 3 here). With a 1-day shelf life it equals the textbook rule.

**From position to order.** Order = best position - inventory position (usable stock + orders on the way), then:
- **Shelf cap**: at most 2 days of mean demand on the shelf (cap binds on 8.2% of series today).
- **Case pack** (6 units): expected profit is concave in the order, so the best pack multiple is one of the two multiples next to the continuous optimum; both are evaluated and the better one chosen, which is not always the nearest. Pack rounding costs 2.1% of expected profit; evaluating both neighbours beats nearest rounding by 0.08%.
- Today (day 80): 11,496 units over 647 series; 0.9% of series order zero.

**Reading "Why this order".** Inventory position, Cu, Co, critical ratio, D_h and D_w quantiles, continuous optimum, cap, the two pack neighbours with their expected profit, the chosen order and a template sentence (no LLM).

**Limits.** A marginal analysis under FIFO, not the full dynamic program a production system would solve (plus an integer program across SKUs sharing a truck or shelf). One price and cost for every SKU. Shelf capacity per SKU, not shared. In real stores also: minimum order quantities, presentation (display) stock, delivery-day calendars and order cut-off times.
