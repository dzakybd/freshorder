```json
{
  "horizon_days": 2,
  "n_series": 647,
  "scored_origins": [
    54,
    94
  ],
  "n_scored_rows": 26527,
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
      "wape_p50": 0.31720571901103645,
      "bias_p50": -0.1960981479039278,
      "pinball_scaled": 0.12808923614729387,
      "crps_scaled": 0.2561784722945877,
      "coverage_80": 0.5749990575639914,
      "coverage_90": 0.6684510121762732,
      "hit_rate_p90": 0.6531081539563464
    },
    "ma7_rec": {
      "wape_p50": 0.29573507133912263,
      "bias_p50": -0.04607021923878802,
      "pinball_scaled": 0.1141324928329596,
      "crps_scaled": 0.22826498566591924,
      "coverage_80": 0.7329513326045162,
      "coverage_90": 0.8248576921627021,
      "hit_rate_p90": 0.861386511855845
    },
    "snaive_rec": {
      "wape_p50": 0.35470593090593405,
      "bias_p50": -0.016346150305004185,
      "pinball_scaled": 0.13791839934641398,
      "crps_scaled": 0.27583679869282796,
      "coverage_80": 0.723903946922004,
      "coverage_90": 0.8172428092132544,
      "hit_rate_p90": 0.8540355109888038
    },
    "lgbm_raw": {
      "wape_p50": 0.25971812427334584,
      "bias_p50": -0.054017298113038216,
      "pinball_scaled": 0.09939117045021717,
      "crps_scaled": 0.19878234090043434,
      "coverage_80": 0.7777735891732951,
      "coverage_90": 0.8799336525049949,
      "hit_rate_p90": 0.8874354431334113
    },
    "lgbm_sorted": {
      "wape_p50": 0.25966674195679745,
      "bias_p50": -0.05370498183548333,
      "pinball_scaled": 0.09930036441779255,
      "crps_scaled": 0.1986007288355851,
      "coverage_80": 0.7786783277415463,
      "coverage_90": 0.8800090473856825,
      "hit_rate_p90": 0.8880386021789121
    },
    "lgbm_conf": {
      "wape_p50": 0.25930740072723124,
      "bias_p50": -0.060483788808705766,
      "pinball_scaled": 0.09909043483219693,
      "crps_scaled": 0.19818086966439385,
      "coverage_80": 0.795755268217288,
      "coverage_90": 0.89674671089833,
      "hit_rate_p90": 0.8939571003128888
    },
    "lgbm_mean_L2": {
      "wape": 0.2799951664287695,
      "bias": 0.022687565899243888
    }
  },
  "clean_days_only": {
    "ma7_sales": {
      "wape_p50": 0.2495339627289454,
      "bias_p50": 0.008074270100706634,
      "pinball_scaled": 0.0951163576327074,
      "crps_scaled": 0.1902327152654148,
      "coverage_80": 0.7473997028231798,
      "coverage_90": 0.8402674591381872,
      "hit_rate_p90": 0.8984955423476969
    },
    "ma7_rec": {
      "wape_p50": 0.30325340599083533,
      "bias_p50": 0.13456061994446367,
      "pinball_scaled": 0.11716363435206252,
      "crps_scaled": 0.23432726870412499,
      "coverage_80": 0.7581723625557206,
      "coverage_90": 0.8416604754829123,
      "hit_rate_p90": 0.9692607726597325
    },
    "snaive_rec": {
      "wape_p50": 0.3853410867219418,
      "bias_p50": 0.18499829517378208,
      "pinball_scaled": 0.14936133376714394,
      "crps_scaled": 0.29872266753428783,
      "coverage_80": 0.7717310549777118,
      "coverage_90": 0.8537332838038633,
      "hit_rate_p90": 0.9634101040118871
    },
    "lgbm_raw": {
      "wape_p50": 0.26109009976098874,
      "bias_p50": 0.13300964099147672,
      "pinball_scaled": 0.10059035131508495,
      "crps_scaled": 0.2011807026301699,
      "coverage_80": 0.774331352154532,
      "coverage_90": 0.8777860326894502,
      "hit_rate_p90": 0.9840267459138187
    },
    "lgbm_sorted": {
      "wape_p50": 0.26149308621291406,
      "bias_p50": 0.1337208700876753,
      "pinball_scaled": 0.10047771877945463,
      "crps_scaled": 0.2009554375589093,
      "coverage_80": 0.774981426448737,
      "coverage_90": 0.8779717682020802,
      "hit_rate_p90": 0.9842124814264487
    },
    "lgbm_conf": {
      "wape_p50": 0.2578182362538109,
      "bias_p50": 0.12624375079855008,
      "pinball_scaled": 0.09943651275047488,
      "crps_scaled": 0.19887302550094976,
      "coverage_80": 0.7981054977711739,
      "coverage_90": 0.8973811292719168,
      "hit_rate_p90": 0.986348439821694
    },
    "lgbm_mean_L2": {
      "wape": 0.32084729266823137,
      "bias": 0.2295235756255615
    },
    "n_rows": 10768
  },
  "quantile_crossing": {
    "rows_with_any_crossing_share": 0.4712933991781958,
    "rows_q05_above_q95_share": 0.0,
    "mean_total_inversion_share_of_forecast_median": 0.026117064967871553,
    "after_sorting": 0.0
  },
  "coverage_80_by_volume_tercile": {
```
… 17 more lines in the file
