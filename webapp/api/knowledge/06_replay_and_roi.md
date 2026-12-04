# Replay, policies and the ROI formula

**Replay.** Days 55-92 (38 counted days), 647 series, FIFO ageing: units arrive the morning after the decision (lead time 1), sell oldest first, expire at the shelf life (3 days). Demand in the replay is recovered demand, a model. Forecasts at each decision use only data known then.

**Policies.** a naive (7-day mean of historical sales); a2 naive on its own sales (the feedback-loop trap); b point forecast + 95% normal safety stock; c1 textbook newsvendor; c0 shelf-aware newsvendor on empirical quantiles; c shelf-aware on LightGBM quantiles; d shelf-aware on conformal quantiles (recommended); o oracle that knows demand (a ceiling, not 0% lost sales because of pack and cap).

**Compare at equal availability.** a and c1 look cheap on waste because they run out. a_matched (a scaled 2.61 times) and b_matched (b at 97.0% service) are tuned to d's 94.3% fill rate. Against them d cuts waste 1.49% -> 0.99% (-34%) and 1.72% -> 0.99% (-43%), and earns +1.3% (95% CI 0.6 to 2.0) and +1.9% (1.1 to 3.1) profit after the stockout penalty. The 59% gap to the unscaled naive rule is that rule running out of stock, not a saving. d reaches the oracle within 3.4% (CI 2.8 to 4.2).

**Intervals.** 300 paired bootstrap resamples of series; they ignore the uncertainty of the 38 days.

**ROI formula (an illustration, not an estimate).** Assume an average price of 2.00 per unit, 161 SKUs per store, and the 38 days repeating all year. Per store per year, d vs a_matched: gross margin +6,193, waste avoided 4,424 units; d vs b_matched: +8,989 and 6,422 units. Scales linearly with the assumed price, SKUs, stores and days. The price per "unit" is arbitrary because the unit is unknown.

**Where the gain grows.** Same assumptions otherwise, d over b in profit: shelf life 2 days +9.0%, lead time 2 days +9.3%, ordering every 2 days +24.6%; at shelf life 1 day b loses money. With 1-day shelf life d lets its fill rate fall (75.7%) because binning a unit costs more than missing a sale.

**Stock reliability (SYNTHETIC).** The data has no stock records, so a corruption was made up: on 15% of series-days 40% of the shelf disappears unrecorded; a count with 1 unit of noise every 3 days. Ordering on a drifting book stock costs 14.5 points of fill rate and 24.6% of profit; resetting at counts recovers most of it; an HMM filter adds 0.6% of profit over the reset. The filter is given the true loss process, so this is a best case.

**Limits.** Replay, not a pilot. Recovered demand is a model; no substitution between SKUs; customers do not pick the freshest unit; no markdowns; one price/cost pair; gains are against policies written for this study, not the client's current process.
