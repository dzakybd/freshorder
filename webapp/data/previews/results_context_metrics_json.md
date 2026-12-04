```json
{
  "method": [
    "Part 1, context effects (descriptive, within-series)\n  Each series-day's recovered demand is divided by the series' own baseline: the mean recovered\n  demand of the same series over the 7 days before and after (the day itself excluded), using only\n  days without a promotion (activity_flag = 0). Comparing a series with itself removes item mix.\n  Model A (day-level factors): weighted least squares of that ratio on weekday dummies, weekday\n  public holidays, rain bands, temperature-anomaly bands, promotion and discount bands; weights =\n  baseline (so the fit is a ratio of sums, dominated by volume). 95 % CIs from a 7-day block\n  bootstrap over calendar days, because weather and holidays vary by day, not by series.\n  Model B (series-level factors): the same ratio on one dummy per calendar day + promotion +\n  discount bands, so promotion and discount are compared within the same day; CIs from a\n  bootstrap over series.\n  Fitted per first_category_id with at least MIN_SERIES series, and pooled (\"all\").",
    "Part 2, weather in the forecast\n  Re-runs forecast.py's LightGBM quantile protocol (same features, origins, 7-day refits,\n  14-day split-conformal step; forecast.py's own functions) with weather columns appended:\n    base             no weather (must reproduce results/forecast/metrics.json)\n    weather_lag      weather of the order day (known when ordering)\n    weather_actual   observed weather of the target day(s): a perfect weather forecast, an upper bound\n  Scores WAPE / CRPS / coverage with paired bootstraps (over series and over target days), then\n  replays policy d (shelf-aware newsvendor on conformal quantiles) with simulate.py's machinery,\n  unmatched and with the order-up-to level tuned to base d's fill rate.\n  Forecast files go to data/context/<variant>/forecast_h{1,3}.npz (data/ is git-ignored)."
  ],
  "context_effects": {
    "facts": {
      "first_date": "2024-03-28",
      "last_date": "2024-07-02",
      "n_days": 97,
      "n_series": 647,
      "n_stores": 4,
      "weekday_public_holidays": [
        "2024-04-04",
        "2024-04-05",
        "2024-05-01",
        "2024-05-02",
        "2024-05-03",
        "2024-06-10"
      ],
      "weekend_days_not_flagged": [
        "2024-04-07"
      ],
      "n_flagged_weekday_days": 6,
      "rain_thresholds_precpt": {
        "moderate_from_p50": 2.13315,
        "heavy_from_p90": 8.15059
      },
      "n_store_days_by_rain_band": {
        "light": 194,
        "moderate": 155,
        "heavy": 39
      },
      "heavy_rain_dates": [
        "2024-06-15",
        "2024-06-16",
        "2024-06-17",
        "2024-06-18",
        "2024-06-19",
        "2024-06-20",
        "2024-06-22",
        "2024-06-23",
        "2024-06-24",
        "2024-06-25",
        "2024-06-26",
        "2024-06-27",
        "2024-07-01",
        "2024-07-02"
      ],
      "temperature_anomaly_band_c": 1.0,
      "n_series_days_by_temp_band": {
        "normal": 41047,
        "colder": 2505,
        "warmer": 2314
      },
      "corr_daily_temperature_vs_day_index": 0.9873349384877547,
      "corr_daily_rain_vs_day_index": 0.575526712128877,
      "corr_daily_rain_vs_temperature": 0.5632361206229572,
      "lag1_autocorr_daily_rain": 0.8936159572590365,
      "lag1_autocorr_daily_temperature_anomaly": -0.0116768369817068,
      "share_series_days_with_promotion": 0.38028011918609284,
      "share_promotion_days_also_discounted": 0.9730160060336881,
      "share_series_days_with_baseline": 0.7308274510428783,
      "groups_reported": {
        "all": 647,
        "cat_4": 122,
        "cat_16": 106,
        "cat_20": 62,
        "cat_8": 56,
        "cat_21": 42,
        "cat_18": 35,
        "cat_31": 30
      }
    },
    "by_group": {
      "all": {
        "n_series": 647,
        "n_series_days": 45866,
        "effects": {
          "dow_sat": {
            "shift": 0.2226853626634646,
            "ci95": [
              0.14487153940245978,
              0.29876239723595005
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "dow_sun": {
            "shift": 0.29164074350280217,
            "ci95": [
              0.19225708151289816,
              0.3807569204054104
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "weekday_public_holiday": {
            "shift": 0.13948930737855791,
            "ci95": [
              0.014862997454723267,
              0.33320523717455897
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "rain_moderate": {
            "shift": -0.02722361721639786,
            "ci95": [
              -0.08159405632494869,
              0.010491000458583775
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "rain_heavy": {
            "shift": -0.03189846815222767,
            "ci95": [
              -0.08088494659342475,
              0.07348386399531409
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "temp_colder": {
            "shift": -0.04255146855577113,
            "ci95": [
              -0.10189123372817589,
              0.007195972842713451
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "temp_warmer": {
            "shift": -0.1356001343058991,
            "ci95": [
              -0.22975976610326374,
              -0.05249568581233608
            ],
            "model": "A",
            "ci_over": "7-day blocks of days"
          },
          "promotion": {
            "shift": 0.1867257156273971,
            "ci95": [
              0.13874295488397503,
              0.2356223777490074
            ],
            "model": "B",
            "ci_over": "series",
            "weight_share": 0.14623784717854338
          },
          "discount 0-10%": {
            "shift": 0.038838465382491694,
            "ci95": [
              0.012655074936334056,
              0.05913859530362318
            ],
            "model": "B",
            "ci_over": "series",
```
… 1,565 more lines in the file
