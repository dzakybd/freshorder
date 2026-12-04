# Knowledge base for the ordering assistant

Short context notes the agent reads with `read_context(topic)` when a question needs background rather than numbers. Every **number** for an answer must still come from a database tool; the figures quoted here are copied from `results/*/metrics.json` and the method write-up, and only explain what the tool numbers mean.

| Topic | File | Use it for |
|---|---|---|
| `client_brief` | 01_client_brief.md | Who the client is, what the extract contains, what the console is for |
| `data_and_traps` | 02_data_and_traps.md | What is and is not in the data; the traps (sales are not demand, scoring, waste, feedback loop) |
| `uncensoring` | 03_uncensoring.md | How demand hidden by stockouts is recovered, how it was checked, its limits |
| `forecast` | 04_forecast.md | Quantile forecasts, crossing, conformal recalibration, coverage, CRPS |
| `newsvendor` | 05_newsvendor.md | Cu, Co, critical ratio, the shelf-life-aware rule, packs, shelf cap, the reason sentence |
| `replay_and_roi` | 06_replay_and_roi.md | FIFO replay, policies, matched fill rate, bootstrap intervals, the ROI formula, sensitivity, stock reliability |
| `poc_design` | 07_poc_design.md | How a live pilot would prove the gain: KPIs, control stores, difference-in-differences, pitfalls |
| `demand_drivers` | 08_demand_drivers.md | Weekend, holiday, promotion, discount and weather effects on demand; whether weather helps the forecast and the order |
| `local_context` | 09_local_context.md | Where the data comes from (Dingdong, China), the official 2024 calendar, the holiday_flag trap, which city city 0 is |
| `indonesia` | 10_indonesia.md | The Indonesia tab: sourced market facts, the 2025-2027 calendar, public prices, and a simulation of ordering rules on Indonesian dates (assumed demand; no Indonesian sales data). Written by `make indonesia` |
| `ordering_method` | 11_ordering_method.md | Indonesia assistant only: the critical ratio and the four simulated ordering rules in plain terms, without the China numbers |
