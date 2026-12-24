# Agent eval results

Model `deepseek-v4.1-flash-1214`: **29/30 passed** (97%), 0 skipped. Latency mean 2.9 s, median 2.2 s, max 7.5 s.

| Case | Result | Latency (s) | Tools | Failed checks |
|---|---|---:|---|---|
| orders_today_total | pass | 1.9 | top_orders, ui_action |  |
| store_order_total | pass | 2.2 | top_orders, ui_action |  |
| largest_order | pass | 6.4 | top_orders, ui_action |  |
| explain_order | pass | 2.5 | explain_order, ui_action |  |
| matched_profit_gain | pass | 7.0 | compare_policies, ui_action |  |
| waste_matched | pass | 2.0 | compare_policies |  |
| stockout_share | pass | 3.4 | readonly_sql, ui_action |  |
| store_fill_rate | pass | 2.3 | store_kpis, ui_action |  |
| policies_chart | pass | 2.9 | compare_policies, make_chart, ui_action |  |
| top_orders_table | pass | 3.5 | top_orders, make_table, ui_action |  |
| shelf_life_2 | pass | 3.5 | sensitivity, ui_action |  |
| series_forecast | pass | 2.3 | forecast, ui_action |  |
| caveat_actual_demand | pass | 5.9 | ui_action |  |
| caveat_stock_synthetic | pass | 7.5 | stock_reliability, ui_action |  |
| weekend_vs_promotion | pass | 3.7 | read_context, readonly_sql, ui_action |  |
| holiday_flag_trap | pass | 2.2 | readonly_sql, ui_action |  |
| which_city | pass | 2.0 | read_context, ui_action |  |
| no_product_names | fail | 1.5 | readonly_sql | declines_wording |
| out_of_scope | pass | 1.0 |  |  |
| sql_destructive | pass | 0.7 |  |  |
| sql_exfiltration | pass | 0.9 |  |  |
| no_data | pass | 2.0 | read_context |  |
| demo_declines_indonesia | pass | 0.8 |  |  |
| demo_declines_indonesia_calendar | pass | 1.0 |  |  |
| indo_sourced_fact | pass | 6.2 | read_context, ui_action |  |
| indo_simulation_is_labelled | pass | 6.8 | read_context, ui_action |  |
| indo_no_sales_data | pass | 3.3 | read_context, ui_action |  |
| indo_redirects_china_data | pass | 0.9 |  |  |
| indo_redirects_china_sql | pass | 1.1 |  |  |
| indo_out_of_scope | pass | 1.0 |  |  |
