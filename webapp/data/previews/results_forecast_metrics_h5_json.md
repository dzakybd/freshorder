```json
{
  "horizon_days": 5,
  "n_series": 647,
  "scored_origins": [
    54,
    91
  ],
  "n_scored_rows": 24586,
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
      "wape_p50": 0.2788106498601129,
      "bias_p50": -0.19169538525504926,
      "pinball_scaled": 0.11500852643368137,
      "crps_scaled": 0.2300170528673627,
      "coverage_80": 0.4874318717969576,
      "coverage_90": 0.558895306271862,
      "hit_rate_p90": 0.5566582607988286
    },
    "ma7_rec": {
      "wape_p50": 0.24729132583685928,
      "bias_p50": -0.025545479899097428,
      "pinball_scaled": 0.09674572795246718,
      "crps_scaled": 0.19349145590493433,
      "coverage_80": 0.6969006751809973,
      "coverage_90": 0.7719840559668104,
      "hit_rate_p90": 0.8386886846172619
    },
    "snaive_rec": {
      "wape_p50": 0.2711225601150779,
      "bias_p50": -0.020086626865359232,
      "pinball_scaled": 0.10633565259934144,
      "crps_scaled": 0.2126713051986829,
      "coverage_80": 0.6927112991133165,
      "coverage_90": 0.7588464980069959,
      "hit_rate_p90": 0.8342959407793052
    },
    "lgbm_raw": {
      "wape_p50": 0.21738241091020152,
      "bias_p50": -0.032200972119946505,
      "pinball_scaled": 0.08226280627432414,
      "crps_scaled": 0.16452561254864834,
      "coverage_80": 0.7657610021963719,
      "coverage_90": 0.8744814121857968,
      "hit_rate_p90": 0.8781827056048157
    },
    "lgbm_sorted": {
      "wape_p50": 0.21701966718033397,
      "bias_p50": -0.0325747832415847,
      "pinball_scaled": 0.08217174213260633,
      "crps_scaled": 0.1643434842652127,
      "coverage_80": 0.7667371674936956,
      "coverage_90": 0.874806800618238,
      "hit_rate_p90": 0.8790775237940291
    },
    "lgbm_conf": {
      "wape_p50": 0.21632596318331035,
      "bias_p50": -0.037068279773129986,
      "pinball_scaled": 0.08182839506738672,
      "crps_scaled": 0.16365679013477344,
      "coverage_80": 0.7898397461970227,
      "coverage_90": 0.8942080859025462,
      "hit_rate_p90": 0.8906288131456926
    },
    "lgbm_mean_L2": {
      "wape": 0.22907872541957836,
      "bias": 0.016494789876156723
    }
  },
  "clean_days_only": {
    "ma7_sales": {
      "wape_p50": 0.22305833270729725,
      "bias_p50": 0.03384593627459095,
      "pinball_scaled": 0.08612364230147916,
      "crps_scaled": 0.1722472846029583,
      "coverage_80": 0.7206145966709347,
      "coverage_90": 0.7953905249679898,
      "hit_rate_p90": 0.9072983354673495
    },
    "ma7_rec": {
      "wape_p50": 0.2851112670846574,
      "bias_p50": 0.14550540968202624,
      "pinball_scaled": 0.1097383325056441,
      "crps_scaled": 0.2194766650112882,
      "coverage_80": 0.6934699103713188,
      "coverage_90": 0.7708066581306018,
      "hit_rate_p90": 0.9661971830985916
    },
    "snaive_rec": {
      "wape_p50": 0.3164593895087695,
      "bias_p50": 0.16496575628221774,
      "pinball_scaled": 0.12165015309258317,
      "crps_scaled": 0.24330030618516638,
      "coverage_80": 0.712932138284251,
      "coverage_90": 0.7725992317541613,
      "hit_rate_p90": 0.964404609475032
    },
    "lgbm_raw": {
      "wape_p50": 0.24986787096181948,
      "bias_p50": 0.15284715134839488,
      "pinball_scaled": 0.09427661847805596,
      "crps_scaled": 0.18855323695611195,
      "coverage_80": 0.6819462227912932,
      "coverage_90": 0.8138284250960307,
      "hit_rate_p90": 0.9800256081946223
    },
    "lgbm_sorted": {
      "wape_p50": 0.2490377032689296,
      "bias_p50": 0.15214865732263025,
      "pinball_scaled": 0.09416667222686737,
      "crps_scaled": 0.18833334445373473,
      "coverage_80": 0.6827144686299615,
      "coverage_90": 0.8138284250960307,
      "hit_rate_p90": 0.9807938540332907
    },
    "lgbm_conf": {
      "wape_p50": 0.24521559196956938,
      "bias_p50": 0.14829994029177637,
      "pinball_scaled": 0.093183894563574,
      "crps_scaled": 0.186367789127148,
      "coverage_80": 0.7070422535211267,
      "coverage_90": 0.8396927016645327,
      "hit_rate_p90": 0.9836107554417414
    },
    "lgbm_mean_L2": {
      "wape": 0.2945967225827168,
      "bias": 0.2184882871666108
    },
    "n_rows": 3905
  },
  "quantile_crossing": {
    "rows_with_any_crossing_share": 0.5666232815423412,
    "rows_q05_above_q95_share": 0.0,
    "mean_total_inversion_share_of_forecast_median": 0.02510685639453332,
    "after_sorting": 0.0
  },
  "coverage_80_by_volume_tercile": {
```
… 17 more lines in the file
