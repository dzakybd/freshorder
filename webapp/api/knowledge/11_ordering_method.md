# Ordering method in brief (for the Indonesia simulation)

The method itself is shown on real store data in the separate ordering demo (/demo, FreshRetailNet-50K from China). This note only explains the rules that the Indonesia simulation compares. It has no China numbers on purpose.

## The order level
- Cu = cost of one unit too few: the margin lost on a sale that did not happen (plus any customers who switch store).
- Co = cost of one unit too many: what a leftover unit costs (cost price minus what it fetches when sold off or thrown away).
- Critical ratio = Cu / (Cu + Co). The best order covers demand with probability equal to that ratio, so a high-margin, slow-spoiling item gets a high ratio (order generously) and a thin-margin, fast-spoiling item gets a low one.
- When the cost price rises and the shelf price does not follow, Cu shrinks and Co grows, so the ratio falls and the order level drops. The simulation's worked example shows this for a cost jump before Lebaran.

## The four rules in the simulation
- Last week's sales: order what sold in the same period last week. No view of price, shelf life or calendar.
- Fixed 95% service: always order to cover 95% of demand, whatever the cost.
- Cost-aware: set the service level from the critical ratio, using today's cost and shelf life.
- Cost-aware, with the calendar: the same, with demand lifted or lowered on known dates (Ramadan ramp, the mudik dip around Lebaran).

## Limits
Demand, margins, shelf lives, the Ramadan ramp and the mudik dip in the simulation are assumptions. It compares rules; it does not forecast a retailer's gain. A real result needs a pilot with control stores.
