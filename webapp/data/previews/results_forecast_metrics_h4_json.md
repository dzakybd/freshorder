```json
{
  "horizon_days": 4,
  "n_series": 647,
  "scored_origins": [
    54,
    92
  ],
  "n_scored_rows": 25233,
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
      "wape_p50": 0.2853637313584491,
      "bias_p50": -0.19186288838387078,
      "pinball_scaled": 0.11723940143580969,
      "crps_scaled": 0.2344788028716194,
      "coverage_80": 0.5121864225419094,
      "coverage_90": 0.5870090754171126,
      "hit_rate_p90": 0.5811437403400309
    },
    "ma7_rec": {
      "wape_p50": 0.2576406504463076,
      "bias_p50": -0.028501944025759646,
      "pinball_scaled": 0.0999461669613785,
      "crps_scaled": 0.19989233392275702,
      "coverage_80": 0.7100225894661752,
      "coverage_90": 0.7888875678674752,
      "hit_rate_p90": 0.8470257202869258
    },
    "snaive_rec": {
      "wape_p50": 0.2907296574475491,
      "bias_p50": -0.016638289798813908,
      "pinball_scaled": 0.1137338279728831,
      "crps_scaled": 0.22746765594576623,
      "coverage_80": 0.7025720286925851,
      "coverage_90": 0.7727578964055007,
      "hit_rate_p90": 0.8408829707129553
    },
    "lgbm_raw": {
      "wape_p50": 0.22638046654458377,
      "bias_p50": -0.03261837525030767,
      "pinball_scaled": 0.08574145035527037,
      "crps_scaled": 0.17148290071054076,
      "coverage_80": 0.7694685530852455,
      "coverage_90": 0.875639044108905,
      "hit_rate_p90": 0.8816629017556374
    },
    "lgbm_sorted": {
      "wape_p50": 0.226176725491478,
      "bias_p50": -0.032978355215943056,
      "pinball_scaled": 0.08561699642090466,
      "crps_scaled": 0.17123399284180932,
      "coverage_80": 0.7700233820790235,
      "coverage_90": 0.8761542424602703,
      "hit_rate_p90": 0.8822177307494155
    },
    "lgbm_conf": {
      "wape_p50": 0.2252641032366491,
      "bias_p50": -0.038394675769393635,
      "pinball_scaled": 0.0852635423692368,
      "crps_scaled": 0.1705270847384736,
      "coverage_80": 0.7942773352356042,
      "coverage_90": 0.8975944200055483,
      "hit_rate_p90": 0.8912138865771014
    },
    "lgbm_mean_L2": {
      "wape": 0.24093176537916325,
      "bias": 0.019329210797031784
    }
  },
  "clean_days_only": {
    "ma7_sales": {
      "wape_p50": 0.22634183438548072,
      "bias_p50": 0.02906287552642845,
      "pinball_scaled": 0.08715310367825109,
      "crps_scaled": 0.1743062073565022,
      "coverage_80": 0.7339039821362114,
      "coverage_90": 0.812430219575735,
      "hit_rate_p90": 0.903237811685895
    },
    "ma7_rec": {
      "wape_p50": 0.2893168599528512,
      "bias_p50": 0.15035903613393053,
      "pinball_scaled": 0.11170995241788338,
      "crps_scaled": 0.2234199048357668,
      "coverage_80": 0.7091551916635653,
      "coverage_90": 0.7945664309639002,
      "hit_rate_p90": 0.9676218831410495
    },
    "snaive_rec": {
      "wape_p50": 0.33735615084408743,
      "bias_p50": 0.17667785189725266,
      "pinball_scaled": 0.130093969258261,
      "crps_scaled": 0.260187938516522,
      "coverage_80": 0.7268328991440268,
      "coverage_90": 0.7927056196501675,
      "hit_rate_p90": 0.9614812058057313
    },
    "lgbm_raw": {
      "wape_p50": 0.25688928197890953,
      "bias_p50": 0.15684408129064636,
      "pinball_scaled": 0.09628248575130967,
      "crps_scaled": 0.1925649715026193,
      "coverage_80": 0.7145515444733904,
      "coverage_90": 0.8366207666542612,
      "hit_rate_p90": 0.9825083736509118
    },
    "lgbm_sorted": {
      "wape_p50": 0.2563108081203504,
      "bias_p50": 0.15656514023238507,
      "pinball_scaled": 0.09613062525762257,
      "crps_scaled": 0.1922612505152451,
      "coverage_80": 0.7149237067361369,
      "coverage_90": 0.8368068477856345,
      "hit_rate_p90": 0.9826944547822851
    },
    "lgbm_conf": {
      "wape_p50": 0.2516153579885538,
      "bias_p50": 0.15135821400585286,
      "pinball_scaled": 0.09495584380525313,
      "crps_scaled": 0.18991168761050628,
      "coverage_80": 0.7484183103833272,
      "coverage_90": 0.8639746929661333,
      "hit_rate_p90": 0.9847413472273912
    },
    "lgbm_mean_L2": {
      "wape": 0.30775186739450366,
      "bias": 0.2305644967107485
    },
    "n_rows": 5374
  },
  "quantile_crossing": {
    "rows_with_any_crossing_share": 0.5390559980977292,
    "rows_q05_above_q95_share": 0.0,
    "mean_total_inversion_share_of_forecast_median": 0.02828530646990941,
    "after_sorting": 0.0
  },
  "coverage_80_by_volume_tercile": {
```
… 17 more lines in the file
