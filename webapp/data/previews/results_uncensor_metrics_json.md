```json
{
  "method": {
    "train_days_for_profile": 45,
    "shrink_k": 10.0,
    "min_share": 0.25,
    "clean_training_days_per_series_median": 24.0
  },
  "synthetic_check": {
    "what": "fully-in-stock days after the profile window, with a real stockout mask from another series-day blanked out",
    "n_cases": 96045,
    "n_censored_cases": 96045,
    "seeds": 5,
    "censored_cases": {
      "naive": {
        "wape": 0.34220820185547385,
        "bias": -0.34220820185547385
      },
      "pooled_profile": {
        "wape": 0.20324250378906578,
        "bias": 0.015524068180983612
      },
      "series_profile": {
        "wape": 0.1896122682644382,
        "bias": 0.012720699631166536
      }
    },
    "by_in_stock_share": {
      "<0.25": {
        "naive": {
          "wape": 0.8816585524888653,
          "bias": -0.8816585524888653
        },
        "pooled_profile": {
          "wape": 0.3961653122880152,
          "bias": -0.050492937095966924
        },
        "series_profile": {
          "wape": 0.38298030747197975,
          "bias": 0.017221450914768278
        },
        "n": 8336
      },
      "0.25-0.5": {
        "naive": {
          "wape": 0.5933592474565117,
          "bias": -0.5933592474565117
        },
        "pooled_profile": {
          "wape": 0.3378915449384388,
          "bias": 0.004031171897650023
        },
        "series_profile": {
          "wape": 0.3278747862037819,
          "bias": 0.015055914865407345
        },
        "n": 17531
      },
      "0.5-0.75": {
        "naive": {
          "wape": 0.35851003154077415,
          "bias": -0.35851003154077415
        },
        "pooled_profile": {
          "wape": 0.21529040952819592,
          "bias": 0.02918063433065324
        },
        "series_profile": {
          "wape": 0.1961656498181615,
          "bias": 0.015947710368560276
        },
        "n": 29697
      },
      "0.75-1 (some)": {
        "naive": {
          "wape": 0.11695411081105447,
          "bias": -0.11695411081105447
        },
        "pooled_profile": {
          "wape": 0.09905389606030528,
          "bias": 0.0233430681749857
        },
        "series_profile": {
          "wape": 0.08786626087426055,
          "bias": 0.008452981908750311
        },
        "n": 40481
      }
    }
  },
  "real_data": {
    "total_sales_units": 750989.1822970659,
    "total_recovered_units": 949292.252962644,
    "uplift_total_pct": 26.4055828419558,
    "uplift_on_stockout_days_pct": 56.94732798194624,
    "stockout_days_share": 0.4473939992670374,
    "days_with_uplift_over_20pct_share": 0.31614589142593097,
    "low_confidence_days_share_in_stock_share_below_min": 0.037333290842747655,
    "recovered_demand_p10_p50_p90_units_per_day": [
      3.000000044703484,
      10.000000149011612,
      32.00000062584877
    ]
  }
}
```
