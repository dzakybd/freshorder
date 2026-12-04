# Client brief

**The situation.** A client with 4 fresh-food stores (S18, S182, S235, S263, all in one city) sent 97 days of hourly sales with hourly stockout flags, 2024-03-28 to 2024-07-02. We audited it, found what it hides, built forecast -> order -> replay around that, and handed back this console for the store teams and the finance lead.

**The data is public.** The extract is FreshRetailNet-50K (Dingdong-Inc, Hugging Face, CC BY 4.0), city 0, the 4 stores with the most SKUs. It is presented as the client's extract, and is labelled public everywhere. It is Chinese online-grocery data, so no number transfers to another retailer.

**What one row is.** A series is one store x one SKU: 647 series (164, 160, 162 and 161 per store), 62,759 series-days, none missing. There are no product names: series are labelled `S18 · SKU 4 · cat 29/78` (store, SKU id, first/second category id).

**Units.** `sale_amount` is normalised by an unpublished coefficient. Everything here multiplies it by 10 and calls that "units"; the real unit is unknown. Money is a formula in those units (price 1.0, cost 0.70 per unit).

**"Today"** is day 80, 2024-06-16: the decision day of the order table. The replay counts days 55 to 92 (38 days).

**What the console answers.**
- Overview: what the recommended ordering rule (policy d) changes at the same availability, and an annualising formula.
- Audit: how much the stockouts hide (the data trap).
- Forecast: the quantile forecast of any series against recovered demand.
- Orders: what each series should order today and why.
- Replay: how each policy would have done on days 55-92, per series and per store.
- Stock: a synthetic test of what a wrong book stock costs.
