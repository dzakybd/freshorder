```json
{
  "n_series": 647,
  "n_rows": 62759,
  "gaps": {
    "days_expected": 97,
    "series_with_missing_days": 0,
    "duplicate_series_days": 0,
    "nan_cells": 0,
    "negative_sales": 0,
    "hourly_sum_mismatch_rows": 12,
    "stock_count_mismatch_rows": 0
  },
  "zeros": {
    "zero_sale_days_share": 0.022594368935132808,
    "zero_days_with_stockout_hours_share": 0.6318758815232722,
    "zero_days_fully_in_stock_share": 0.36812411847672777
  },
  "stockout": {
    "series_days_with_any_oos_hour_share": 0.4473939992670374,
    "oos_hours_share_of_6_22_hours": 0.19936483213562994,
    "series_days_oos_8h_or_more_share": 0.18263515989738524,
    "series_days_oos_all_16h_share": 0.019009225768415686,
    "series_with_any_full_day_oos_share": 0.49304482225656876,
    "median_series_oos_day_share": 0.4329896907216495,
    "p90_series_oos_day_share": 0.6185567010309279
  },
  "censoring": {
    "sales_recorded_in_oos_flagged_hours_share": 0.03196730092167854,
    "share_of_sales_on_days_with_any_oos": 0.4636843165128467,
    "mean_sale_oos_days_vs_clean_days": 1.0678920449465386,
    "note": "stockout days do not sell less on average: busy days run out sooner, so a stockout flags high demand while hiding part of it"
  },
  "intermittency": {
    "adi_cut": 1.32,
    "cv2_cut": 0.49,
    "classes": {
      "smooth": 580,
      "erratic": 63,
      "lumpy": 3,
      "intermittent": 1
    },
    "median_adi": 1.0104166666666667,
    "mean_daily_sales_units_p10_p50_p90": [
      4.4441237113402074,
      7.740206185567011,
      23.909278350515464
    ],
    "series_with_mean_below_0_3": 0
  },
  "outliers": {
    "robust_z_gt_5_share": 0.005959304641565353,
    "robust_z_gt_5_rows": 374,
    "max_day_over_series_median": 47.5,
    "discount_zero_rows": 0,
    "discount_range": [
      0.32,
      1.0
    ],
    "note": "outliers are kept: promotions and holidays are real demand"
  }
}
```
