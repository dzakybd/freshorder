```json
{
  "synthetic": true,
  "corruption": {
    "loss_probability_per_series_day": 0.15,
    "loss_fraction_of_shelf": 0.4,
    "count_every_days": 3,
    "count_noise_sd_units": 1.0,
    "filter_knows_true_loss_model": true,
    "seeds": 3,
    "grid_size": 381
  },
  "policy": "d (shelf-aware newsvendor, conformal quantiles), shelf life 3, lead 1, pack 6",
  "modes": {
    "truth": {
      "waste_pct": 0.8117355529091563,
      "lost_sales_pct": 5.701066513733115,
      "fill_rate_pct": 94.2989334862669,
      "gross_margin": 104385.34773266515,
      "gross_margin_pct_of_sales": 29.427134160340575,
      "profit_after_switch_penalty": 100525.11565134853,
      "units_sold": 354724.82541523245,
      "units_wasted": 2902.99984557801,
      "stock_mae_units": 0.0
    },
    "book": {
      "waste_pct": 0.2542788874212585,
      "lost_sales_pct": 20.240300443284188,
      "fill_rate_pct": 79.75969955671583,
      "gross_margin": 89473.91461929695,
      "gross_margin_pct_of_sales": 29.821535930890253,
      "profit_after_switch_penalty": 75769.06537425792,
      "units_sold": 300032.50783899677,
      "units_wasted": 765.4824748601676,
      "stock_mae_units": 8.59571043789795
    },
    "book_reset": {
      "waste_pct": 0.7609171219750172,
      "lost_sales_pct": 6.437702465374355,
      "fill_rate_pct": 93.56229753462566,
      "gross_margin": 103697.11053377915,
      "gross_margin_pct_of_sales": 29.46327193809675,
      "profit_after_switch_penalty": 99338.09708832183,
      "units_sold": 351953.81783667294,
      "units_wasted": 2698.62116746105,
      "stock_mae_units": 1.1747038787335287
    },
    "hmm": {
      "waste_pct": 0.8123664950240596,
      "lost_sales_pct": 6.048235279031313,
      "fill_rate_pct": 93.9517647209687,
      "gross_margin": 103999.4622512688,
      "gross_margin_pct_of_sales": 29.426684548792664,
      "profit_after_switch_penalty": 99904.15976650978,
      "units_sold": 353418.8787294414,
      "units_wasted": 2894.573382233734,
      "stock_mae_units": 1.1545903977335399
    }
  },
  "note": "stock_mae_units: mean absolute error, in units per series-day, of the stock estimate that mode used for its orders, against the true on-hand stock after close, counted days only, on that mode's own trajectory"
}
```
