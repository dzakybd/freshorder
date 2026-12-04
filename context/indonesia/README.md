# Indonesia fresh retail: verified fact base

Source material for the public page "Fresh retail in Indonesia: market analysis" (freshorder.dzaky.ai.id/indo/overview). Checked 4 Dec 2026. Rule: every number shown publicly comes from `facts.json` with `status` `verified` or `changed`, and is shown with its source and year. `dropped` items are not published.

## Files

| File | What |
|---|---|
| `facts.json` | 73 facts: 58 verified, 8 changed, 7 dropped. Each has publisher, URL, exact quote and a note. |
| `calendar_id.csv` | 112 rows, 2024 to 2027: Ramadan, Idul Fitri and its cuti bersama, Idul Adha, Natal, Tahun Baru, Imlek, all other national holidays (SKB 3 Menteri), DKI Jakarta school holidays (2025/26 and 2026/27 only), THR deadline (H-7). |
| `prices/pihps_daily_2021_2026.csv` | Daily traditional-market prices, Bank Indonesia PIHPS, 2021-01-04 to 2026-12-03, 8 commodities × national + 6 provinces. |
| `prices/wfp_monthly_2007_2026.csv` | Monthly prices, WFP via HDX, 2007 to Nov 2026, 6 commodities, national + 34 provinces. |
| `prices/SOURCES.md` | Licences, fetch method, reproducible commands; `fetch_pihps.py`, `convert.py`. |

## What changed against the earlier draft

- **Market size holds.** USD 102 bn grocery retail in 2025, traditional 73-76% (the USDA report states both), 48,158 minimarkets, 1,585 supermarkets, 244 hypermarkets in 2024: all verified. The working USDA links are the `apps.fas.usda.gov/newgainapi` ones; the `fas.usda.gov/data/gain-report` links return 403.
- **Store counts updated to Sep 2026** (Databoks, compiled from Alfamart data): Indomaret 24,646; Super Indo 283; Foodhall 49; Hero 25; Aeon 14. Alfamidi has 86 supermarket-format stores, not 85.
- **Named-chain supermarket count: 450, not ~633.** Only chains with a verified count are summed. Hypermart/Hyfresh, Transmart, Lotte and Grand Lucky have no verifiable count, so 450 is a lower bound, not a market size.
- **Food waste figures verified on the Bappenas page**, including the 62.8% vegetable loss that was previously only seen in a search snippet. The stage split comes from Databoks (secondary).
- **Ramadan price run-ups recomputed from PIHPS** (national, 2021-2026), replacing the Depok series. Curly red chili ranged from -17% to +35%, and red bird's-eye chili from -24% to +70%. Chicken rose in 5 of 6 years. The sign of the chili move is not predictable from the calendar.
- **Price gap Papua vs Jakarta** is restated as Papua vs DKI: +72% for curly red chili on 5 Oct 2026, +52% on 3 Dec 2026. The earlier +87% compared against a Java six-province mean, which isn't reproduced here.

## Dropped (do not publish)

The Depok chili series and every statistic from it, because its provenance is undocumented. Also dropped:

- Alfamart's "AI forecasting in 20,900+ stores" (page 403)
- Indomaret's +944 stores in 2025
- the MPPA store breakdown (175 stores)
- Transmart, Lotte and Grand Lucky counts
- the Jakarta pre-Eid demand projections (VOI 403, year unknown)
- e-grocery funding figures

Not re-checked and not for the public page: PPN/VAT rules, data-hosting rules, cold-chain capacity estimates.

## Caveats for the page

- PIHPS prices are **traditional-market** averages, not supermarket shelf or purchase prices.
- Several chain counts come from one Databoks list compiled from Alfamart (AMRT) data, and AMRT competes with those chains. Name the source.
- The fresh-share figures are old or partial: 20% in modern outlets (2020), 27.5% at MPPA (2021), 15.2% at Alfamidi (H1 2026, derived), 40%+ at premium chains. The only fresh-by-channel split is from 2010, and the only retail wastage benchmark is from 2005. Show the years.
- 2027 dates: 1 Ramadan (8 Feb) is an estimate, and Idul Fitri (10 Mar) is the decree date pending the isbat. Either can move by a day.
- Two of the 2025/26 DKI school-holiday rows (the Ramadan start and Idul Fitri breaks) are computed from the decree's rule, as the event text says.

## Licences

- **PIHPS (Bank Indonesia):** no open licence is published. Attribute "Sumber: Bank Indonesia, PIHPS Nasional". Publish charts and derived statistics, and link to the portal rather than re-hosting the raw CSV.
- **WFP via HDX:** CC BY-IGO. Attribute "WFP, via HDX".
- **USDA FAS GAIN:** US government work, public domain.
- **Company reports, press and Databoks:** quote the figures with attribution. Don't reproduce charts or text at length.
- **Panel Harga Pangan (Badan Pangan Nasional):** its API needs a key (401), so it wasn't used. To add it, export from https://panelharga.badanpangan.go.id in a browser.
