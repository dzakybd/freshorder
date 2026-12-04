# What is in the data, and the traps

## In the data
Hourly sales, an hourly out-of-stock flag, daily discount ratio, holiday and promotion (activity) flags, observed weather, category ids. Checks: no gaps, no duplicates, no negative sales; hourly sums differ from the daily total on 12 rows.

## Not in the data (all assumed, stated and swept)
Unit costs and prices, case packs, shelf lives, lead times, delivery schedules, stock on hand, orders, write-offs, product names. Assumed base case: price 1.00, cost 0.70 (30% margin), no salvage, 60% of customers who meet an empty shelf switch store, shelf life 3 days, lead time 1 day, daily review, pack 6 units, shelf capacity 2 days of mean demand.

## Trap 1: sales are not demand
Sales = min(demand, stock). When the shelf runs empty the day's sales are censored. 44.7% of series-days had at least one stockout hour (06:00-22:00), 19.9% of store hours were out of stock, 49.3% of series had at least one fully out-of-stock day. Stockout days sell 1.07 times what clean days sell: busy days run out, so a stockout flags high demand while hiding part of it. A model trained on raw sales learns too low a level.

## Trap 2: intermittency is not the problem
Zero-sale days are 2.3%, and 63.2% of them had stockout hours. Syntetos-Boylan classes: 580 smooth, 63 erratic, 3 lumpy, 1 intermittent. The problem is censoring, not sparse demand.

## Trap 3: scoring on clean days rewards under-forecasting
On stockout-free days only, the model trained on sales looks best (WAPE 27.5% vs 30.2%), because fully in-stock days are quiet days. Decisions are scored against recovered demand instead.

## Trap 4: low waste can mean running out
The naive rule (policy a) has 0.15% waste at a 72.4% fill rate: little waste because it runs out. Always read waste next to availability; compare policies at the same fill rate.

## Trap 5: the feedback loop
Ordering what you sold (policy a2) lowers the next order after every stockout; its fill rate collapses to 55.9%. In live use the same loop appears when stockouts censor the data a model learns from, so uncensoring must run continuously. A wrong book stock ("phantom stock": the system shows stock that is not on the shelf) feeds the same loop: no order, empty shelf, zero sales read as no demand.

## Trap 6: night flags and units
Up to 44% of series-days carry stockout flags outside 06-22; those hours are not treated as censored. `sale_amount` is normalised, so every money figure is a formula, not an amount.

## Trap 7: holiday_flag marks two working days as days off
China moves working days around public holidays (make-up working days, 调休). The dataset's holiday_flag is 1 on 2024-04-28 (Sun) and 2024-05-11 (Sat), both official working days, while the third make-up day (Apr 7) is correctly 0. Demand on those days looks like a weekday, not a day off. Details: read_context('local_context').

## KPI definitions used here
- Fill rate = units sold / recovered demand. Lost sales % = 100 - fill rate.
- Waste % = units expired / (units sold + units expired), i.e. of the units that left the shelf.
- Gross margin = price x units sold + salvage x units expired - cost x (units sold + units expired). Profit after stockout penalty also subtracts, per lost unit, switch probability x one more unit of margin (0.6 x 0.30 = 0.18).
- Cycle service level (probability of no stockout in a cycle) is a different, lower number than fill rate; ask which one a client means by "service level".
