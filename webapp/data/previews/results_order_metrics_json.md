```json
{
  "origin": 80,
  "horizon_days": 1,
  "selling_window_days": 3,
  "model": "shelf-life-aware newsvendor",
  "variant": "lgbm_conf",
  "n_series": 647,
  "economics": {
    "price": 1.0,
    "cost": 0.7,
    "salvage": 0.0,
    "switch_prob": 0.6,
    "future_factor": 1.0,
    "underage_cost": 0.4800000000000001,
    "overage_cost": 0.7,
    "single_period_critical_ratio": 0.4067796610169492
  },
  "constraints": {
    "pack_units": 6.0,
    "shelf_capacity_days": 2.0,
    "shelf_life_days": 3,
    "lead_time_days": 1,
    "review_period_days": 1
  },
  "result": {
    "total_units_ordered": 11496.0,
    "total_units_ordered_no_pack_no_cap": 11773.564292,
    "series_with_zero_order_share": 0.00927357032457496,
    "series_capped_by_shelf_share": 0.08191653786707882,
    "expected_profit_unconstrained": 2642.020942464391,
    "expected_profit_capped": 2634.35804120316,
    "expected_profit_packed_neighbour_eval": 2579.0531150338056,
    "expected_profit_packed_nearest_rounding": 2577.0164076860265,
    "pack_rounding_loss_pct_neighbour_eval": 2.099370142719692,
    "pack_rounding_loss_pct_nearest_rounding": 2.176683374859123,
    "series_where_neighbour_eval_differs_from_nearest_share": 0.07418856259659969
  }
}
```
