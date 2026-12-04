```json
{
  "simulated": true,
  "design": {
    "pilot_stores": [
      18,
      235
    ],
    "control_stores": [
      182,
      263
    ],
    "pilot_policy": "d",
    "control_policy": "b",
    "pre_days": [
      55,
      73
    ],
    "post_days": [
      74,
      92
    ],
    "assignment": "pilot = 1st and 3rd store by store id, control = 2nd and 4th"
  },
  "economics": {
    "price": 1.0,
    "cost": 0.7,
    "salvage": 0.0,
    "switch_prob": 0.6,
    "future_factor": 1.0
  },
  "rows": [
    {
      "metric": "fill_rate_pct",
      "unit": "pp",
      "pilot_pre": 94.25472774753175,
      "pilot_post": 93.91529964679265,
      "control_pre": 94.79093940647152,
      "control_post": 93.61087100744723,
      "did": 0.8406402982851944,
      "true_effect": 0.4793137236534051,
      "did_ci_lo": -0.6643147546697865,
      "did_ci_hi": 2.2370034786584534,
      "note": "simulated from the replay of recovered demand; pilot post-period taken from policy d's own replay (switch-over transient not simulated); CI resamples series within arms and ignores store clustering"
    },
    {
      "metric": "waste_pct",
      "unit": "pp",
      "pilot_pre": 1.9288876978328207,
      "pilot_post": 0.8811493265814432,
      "control_pre": 1.819257681866878,
      "control_post": 1.4496906068487863,
      "did": -0.6781712962332858,
      "true_effect": -0.4775175303342485,
      "did_ci_lo": -1.8742251065504687,
      "did_ci_hi": 0.4958672387502915,
      "note": "simulated from the replay of recovered demand; pilot post-period taken from policy d's own replay (switch-over transient not simulated); CI resamples series within arms and ignores store clustering"
    },
    {
      "metric": "profit_per_series_day",
      "unit": "units",
      "pilot_pre": 3.821004078587994,
      "pilot_post": 4.219123275039204,
      "control_pre": 3.878195806530962,
      "control_post": 4.099355204215559,
      "did": 0.17695979876661205,
      "true_effect": 0.08703024127802461,
      "did_ci_lo": -0.02578754219769541,
      "did_ci_hi": 0.385608448266568,
      "note": "simulated from the replay of recovered demand; pilot post-period taken from policy d's own replay (switch-over transient not simulated); CI resamples series within arms and ignores store clustering"
    }
  ],
  "bootstrap": {
    "n_boot": 2000,
    "seed": 0,
    "resampling": "series within each arm"
  },
  "all_2_vs_2_splits": [
    {
      "pilot_stores": [
        18,
        182
      ],
      "fill_rate_pct": {
        "did": -0.5654628179572825,
        "true_effect": 0.4829662709492055
      },
      "waste_pct": {
        "did": -0.8193779587834769,
        "true_effect": -0.4407009056694038
      },
      "profit_per_series_day": {
        "did": 0.10318915319902233,
        "true_effect": 0.08162940253369744
      }
    },
    {
      "pilot_stores": [
        18,
        235
      ],
      "fill_rate_pct": {
        "did": 0.8406402982851944,
        "true_effect": 0.4793137236534051
      },
      "waste_pct": {
        "did": -0.6781712962332858,
        "true_effect": -0.4775175303342485
      },
      "profit_per_series_day": {
        "did": 0.17695979876661205,
        "true_effect": 0.08703024127802461
      }
    },
    {
      "pilot_stores": [
        18,
        263
      ],
      "fill_rate_pct": {
        "did": -0.01102764674988066,
        "true_effect": 0.5230444140726149
      },
      "waste_pct": {
        "did": 0.01532193458862896,
        "true_effect": -0.44909199497032704
      },
      "profit_per_series_day": {
        "did": 0.2606843387601061,
        "true_effect": 0.08912515479390759
      }
    },
    {
      "pilot_stores": [
        182,
        235
      ],
      "fill_rate_pct": {
        "did": 0.7488230944730532,
        "true_effect": 0.2147510336505576
      },
      "waste_pct": {
        "did": -0.9742559407670977,
        "true_effect": -0.5098420112081417
      },
      "profit_per_series_day": {
        "did": -0.10288590272548559,
        "true_effect": 0.06867328124071292
      }
    },
    {
      "pilot_stores": [
        182,
        263
      ],
      "fill_rate_pct": {
        "did": -0.09577089304934816,
        "true_effect": 0.26555568158244114
      },
      "waste_pct": {
        "did": -0.2796245973664988,
```
… 45 more lines in the file
