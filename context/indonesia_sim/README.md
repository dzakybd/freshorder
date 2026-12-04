# Indonesia simulation outputs

Two result files copied unchanged from the Indonesia readiness kit (`practice/indonesia-kit/results/`), read by `freshops.indonesia` to build `webapp/data/indonesia.json`:

| File | What it is |
|---|---|
| `sim_id_metrics.json` | Monte Carlo replay of four ordering policies (last week's sales, fixed 95% service, cost-driven critical ratio, critical ratio plus holiday uplift) for one illustrative store over Ramadan to Lebaran + 14 days, 2021-2025 cost paths. Demand, margins, shelf lives and the Ramadan ramp and mudik dip are assumptions. |
| `price_brief_metrics.json` | Public price brief: PIHPS cross-province dispersion (5 Oct 2026, traditional markets), one Depok chili series around five Ramadans, and the critical-ratio worked example. |

Nothing here is Indonesian sales data. Price source: Bank Indonesia, PIHPS Nasional (https://www.bi.go.id/hargapangan). The chili series has undocumented provenance and is used only as a cost path.
