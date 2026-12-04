# How a live pilot (POC) would prove the gain

The replay estimates the gain on history. A client decides on a live pilot. The readout should be one page:

1. **KPI definitions agreed before go-live**: fill rate or availability (and how measured), waste (units or value, of purchases or of sales), gross margin, profit; the baseline period.
2. **Pilot vs control with difference-in-differences (DiD)** and an interval: DiD = (pilot after - pilot before) - (control after - control before). It removes what moved all stores anyway (season, weather, a waste-scanning campaign). A plain before/after in pilot stores overstates or understates the effect.
3. **Availability and sales next to waste**: waste can fall because a store under-orders.
4. **Adoption**: share of recommendations followed, override rate; report effect against adoption.
5. **Annualised value** with stated assumptions (price, SKUs, stores, days).
6. **Risks.**

**Design, from weakest to strongest.** Before/after only; DiD with matched control stores; randomised or matched store pairs; within-store split across items (watch spillover); synthetic control when stores are few.

**Practicalities.** Shadow mode first (recommendations computed but not used, compared with the store's own orders) to catch missing constraints and data feed timing. Run at least 6-8 weeks to cover weekly cycles and weather several times. Avoid straddling big holidays unless controls absorb them.

**Pitfalls.** Recorded waste can rise when real waste falls (staff scan more carefully); mix shifts between categories; novelty effects; contamination through shared staff or supply; small samples: store-level waste is noisy, so use a store-day or store-week panel with store effects and report an interval.

**With 4 stores.** 2 pilot vs 2 control stores is underpowered by design: the simulated pilot in the console shows the readout method, not evidence. A real decision needs more stores or a longer window.
