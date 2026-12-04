# Indonesia: market research and a simulation

Source: `freshops.indonesia` -> `webapp/data/indonesia.json`. This file is written by the same builder
(`make indonesia`) and is not edited by hand. Console tab: `indonesia`.

## What is real and what is simulated
- This console's sales data is FreshRetailNet-50K from Dingdong Maicai in China.
  There is no Indonesian sales data here.
- Real: the market facts below (each with a source), the official calendar dates and the public prices.
- Simulated: an ordering replay for one illustrative store on Indonesian dates and prices. Demand, margins,
  shelf lives, the Ramadan ramp and the mudik dip are assumptions. It compares ordering rules;
  it does not forecast a retailer's gain.
- Say which kind of statement an answer rests on: a sourced fact, a simulation result or an assumption.

## Market facts
Evidence pending: no verified facts are loaded yet. Say so; do not quote market figures from memory.

## Calendar 2025 to 2027
Evidence pending: no calendar file is loaded yet.

## Prices
- Regional spread, Cabai Merah Keriting on 2026-10-05 (PIHPS snapshot (price brief)): cheapest Nusa Tenggara Timur 48,350, dearest Papua Barat 117,500 Rp/kg (2.4 times), 34 regions.
- Regional spread, Bawang Merah Ukuran Sedang on 2026-10-05 (PIHPS snapshot (price brief)): cheapest Nusa Tenggara Barat 22,500, dearest Papua 62,150 Rp/kg (2.8 times), 34 regions.
- Regional spread, Telur Ayam Ras Segar on 2026-10-05 (PIHPS snapshot (price brief)): cheapest Jawa Timur 24,600, dearest Maluku Utara 41,250 Rp/kg (1.7 times), 34 regions.
- Regional spread, Daging Ayam Ras Segar on 2026-10-05 (PIHPS snapshot (price brief)): cheapest Sulawesi Selatan 32,850, dearest Sumatera Barat 53,400 Rp/kg (1.6 times), 34 regions.

## Simulation (assumed demand, real dates and prices)
Monte Carlo replay of ordering policies for one illustrative store. Real: the dates and the starting prices. Assumed: demand, margins, shelf lives, the Ramadan ramp, the mudik dip and, for chili, a replayed cost path whose source is undocumented.
Window: 1 Ramadan - 30 days to Lebaran + 14 days, years 2021-2025. Sumber: Bank Indonesia, PIHPS Nasional (https://www.bi.go.id/hargapangan); curated by Ruang Data (dataruang.my.id)

Central case per commodity: thrown away (% of kg bought) / shelf served (% of demand) / profit (Rp thousand a day).
- Chili (shelf life 4 days, margin 25%, cost path a replayed chili series, source undocumented (illustrative)): Last week's sales 0.1 / 86.7 / 472; Fixed 95% service 0.3 / 97.8 / 530; Cost-aware 0.3 / 98.0 / 530; Cost-aware, with the calendar 0.0 / 98.4 / 536
- Shallot (shelf life 10 days, margin 20%, cost path flat): Last week's sales 0.0 / 87.0 / 275; Fixed 95% service 0.0 / 97.8 / 309; Cost-aware 0.0 / 97.5 / 308; Cost-aware, with the calendar 0.0 / 98.0 / 310
- Eggs (shelf life 12 days, margin 12%, cost path flat): Last week's sales 0.0 / 87.4 / 283; Fixed 95% service 0.0 / 97.9 / 317; Cost-aware 0.0 / 96.5 / 312; Cost-aware, with the calendar 0.0 / 97.2 / 314
- Chicken (shelf life 2 days, margin 15%, cost path flat): Last week's sales 1.5 / 83.1 / 395; Fixed 95% service 5.5 / 97.9 / 341; Cost-aware 3.7 / 96.4 / 392; Cost-aware, with the calendar 2.4 / 97.1 / 433

Order level (critical ratio) in an illustrative 44.4% cost jump before Lebaran, margin 25% on the shelf price:
- before the move: 0.29
- shelf price follows fully: 0.22
- shelf price follows half: 0.11
- shelf price frozen: 0.00

## First pilot (a proposal, not a result)
One category, 5 to 10 stores plus matched control stores, shadow mode (daily proposals, no action) through Ramadan,
live after the Lebaran dip. ROI is the change in waste and empty shelves in pilot stores minus the same change
in control stores (difference-in-differences), never a normal-weeks baseline against a Ramadan period.

## How to answer
Quote sourced facts with their source names; mark simulation numbers as simulated and assumptions as assumptions.
If a section above says pending, say the evidence is not loaded yet.
