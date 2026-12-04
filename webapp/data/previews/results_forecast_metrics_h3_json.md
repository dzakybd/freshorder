```json
{
  "horizon_days": 3,
  "n_series": 647,
  "scored_origins": [
    54,
    93
  ],
  "n_scored_rows": 25880,
  "refit_every_days": 7,
  "calibration_days": 14,
  "levels": [
    0.05,
    0.1,
    0.15,
    0.2,
    0.25,
    0.3,
    0.35,
    0.4,
    0.45,
    0.5,
    0.55,
    0.6,
    0.65,
    0.7,
    0.75,
    0.8,
    0.85,
    0.9,
    0.95
  ],
  "target": "sum of recovered demand over the next h days (uncensor.py)",
  "all_days": {
    "ma7_sales": {
      "wape_p50": 0.2970628164712033,
      "bias_p50": -0.19449876282722195,
      "pinball_scaled": 0.12111886266704773,
      "crps_scaled": 0.2422377253340955,
      "coverage_80": 0.5416537867078826,
      "coverage_90": 0.625579598145286,
      "hit_rate_p90": 0.6136398763523957
    },
    "ma7_rec": {
      "wape_p50": 0.2711115897058857,
      "bias_p50": -0.038424064191809014,
      "pinball_scaled": 0.10505569571110687,
      "crps_scaled": 0.21011139142221374,
      "coverage_80": 0.721870170015456,
      "coverage_90": 0.8055255023183926,
      "hit_rate_p90": 0.8542890262751159
    },
    "snaive_rec": {
      "wape_p50": 0.3148129898569291,
      "bias_p50": -0.01690664480261627,
      "pinball_scaled": 0.12284388287066547,
      "crps_scaled": 0.2456877657413309,
      "coverage_80": 0.7121715610510047,
      "coverage_90": 0.7954791344667697,
      "hit_rate_p90": 0.847952086553323
    },
    "lgbm_raw": {
      "wape_p50": 0.2385005601798118,
      "bias_p50": -0.042112437134425584,
      "pinball_scaled": 0.09056096322541694,
      "crps_scaled": 0.1811219264508339,
      "coverage_80": 0.7760819165378671,
      "coverage_90": 0.8763137557959815,
      "hit_rate_p90": 0.8843122102009273
    },
    "lgbm_sorted": {
      "wape_p50": 0.2379940519304761,
      "bias_p50": -0.04300657791955985,
      "pinball_scaled": 0.09045127826389057,
      "crps_scaled": 0.18090255652778114,
      "coverage_80": 0.7768933539412674,
      "coverage_90": 0.8770092735703245,
      "hit_rate_p90": 0.8847372488408037
    },
    "lgbm_conf": {
      "wape_p50": 0.23721899635480204,
      "bias_p50": -0.049525800790818184,
      "pinball_scaled": 0.09010961519986475,
      "crps_scaled": 0.18021923039972956,
      "coverage_80": 0.7969860896445131,
      "coverage_90": 0.8954791344667697,
      "hit_rate_p90": 0.8921561051004637
    },
    "lgbm_mean_L2": {
      "wape": 0.2565157320419107,
      "bias": 0.022113570895430187
    }
  },
  "clean_days_only": {
    "ma7_sales": {
      "wape_p50": 0.23024587583847833,
      "bias_p50": 0.01878487724397076,
      "pinball_scaled": 0.08877467564135891,
      "crps_scaled": 0.17754935128271782,
      "coverage_80": 0.7507957559681697,
      "coverage_90": 0.8297082228116711,
      "hit_rate_p90": 0.9049071618037136
    },
    "ma7_rec": {
      "wape_p50": 0.2902677073254628,
      "bias_p50": 0.14184683985009905,
      "pinball_scaled": 0.1128312963970534,
      "crps_scaled": 0.2256625927941068,
      "coverage_80": 0.7401856763925729,
      "coverage_90": 0.8212201591511936,
      "hit_rate_p90": 0.9710875331564987
    },
    "snaive_rec": {
      "wape_p50": 0.35629524454061945,
      "bias_p50": 0.18298884355602354,
      "pinball_scaled": 0.13784226626228552,
      "crps_scaled": 0.27568453252457104,
      "coverage_80": 0.7446949602122016,
      "coverage_90": 0.8238726790450929,
      "hit_rate_p90": 0.9637931034482758
    },
    "lgbm_raw": {
      "wape_p50": 0.25532098806440046,
      "bias_p50": 0.14754129488955972,
      "pinball_scaled": 0.09694265467843245,
      "crps_scaled": 0.19388530935686496,
      "coverage_80": 0.7474801061007957,
      "coverage_90": 0.8539787798408488,
      "hit_rate_p90": 0.9859416445623342
    },
    "lgbm_sorted": {
      "wape_p50": 0.25450338933068767,
      "bias_p50": 0.14664590861029633,
      "pinball_scaled": 0.09680487642767152,
      "crps_scaled": 0.19360975285534304,
      "coverage_80": 0.7481432360742706,
      "coverage_90": 0.8542440318302388,
      "hit_rate_p90": 0.9859416445623342
    },
    "lgbm_conf": {
      "wape_p50": 0.24982602217443026,
      "bias_p50": 0.13966959262164838,
      "pinball_scaled": 0.09561165663215282,
      "crps_scaled": 0.19122331326430558,
      "coverage_80": 0.7749336870026525,
      "coverage_90": 0.8763925729442971,
      "hit_rate_p90": 0.9876657824933687
    },
    "lgbm_mean_L2": {
      "wape": 0.31135909680869694,
      "bias": 0.23185349510512138
    },
    "n_rows": 7540
  },
  "quantile_crossing": {
    "rows_with_any_crossing_share": 0.5080370942812983,
    "rows_q05_above_q95_share": 0.0,
    "mean_total_inversion_share_of_forecast_median": 0.028929114891898814,
    "after_sorting": 0.0
  },
  "coverage_80_by_volume_tercile": {
```
… 17 more lines in the file
