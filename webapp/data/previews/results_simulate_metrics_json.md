```json
{
  "config": {
    "shelf_life": 3,
    "margin": 0.3,
    "lead": 1,
    "review": 1,
    "pack": 6.0,
    "cap_mult": 2.0,
    "switch": 0.6,
    "salvage": 0.0,
    "horizon_days": 1,
    "unit_scale": 10.0,
    "counted_days": 38,
    "counted_day_range": [
      55,
      92
    ],
    "n_series": 647,
    "economics": {
      "price": 1.0,
      "cost": 0.7,
      "salvage": 0.0,
      "switch_prob": 0.6,
      "future_factor": 1.0,
      "underage": 0.4800000000000001,
      "overage": 0.7,
      "single_period_critical_ratio": 0.4067796610169492
    }
  },
  "policies": {
    "a": {
      "label": "a  naive, historical sales",
      "waste_pct": 0.14628130025854866,
      "lost_sales_pct": 27.55395772249752,
      "fill_rate_pct": 72.4460422775025,
      "gross_margin": 81476.7431477998,
      "gross_margin_pct_of_sales": 29.89745308285525,
      "profit_after_switch_penalty": 62819.76531542261,
      "units_sold": 272520.6823537848,
      "units_wasted": 399.2307976223801
    },
    "a2": {
      "label": "a2 naive, own sales",
      "waste_pct": 0.02151840158588564,
      "lost_sales_pct": 44.114049192297685,
      "fill_rate_pct": 55.885950807702336,
      "gross_margin": 63036.27511800299,
      "gross_margin_pct_of_sales": 29.984933876901003,
      "profit_after_switch_penalty": 33166.34332213993,
      "units_sold": 210226.49366775225,
      "units_wasted": 45.24711760382541
    },
    "b": {
      "label": "b  point + 95% safety stock",
      "waste_pct": 1.6322711484634107,
      "lost_sales_pct": 5.996393672708182,
      "fill_rate_pct": 94.00360632729185,
      "gross_margin": 101976.76729832008,
      "gross_margin_pct_of_sales": 28.838450559686237,
      "profit_after_switch_penalty": 97916.5671284338,
      "units_sold": 353613.89158984553,
      "units_wasted": 5867.714540905119
    },
    "c1": {
      "label": "c1 newsvendor, single period",
      "waste_pct": 0.09555712995892762,
      "lost_sales_pct": 24.06344246175742,
      "fill_rate_pct": 75.9365575382426,
      "gross_margin": 85504.03727111846,
      "gross_margin_pct_of_sales": 29.933046029736378,
      "profit_after_switch_penalty": 69210.51177829503,
      "units_sold": 285650.9731290835,
      "units_wasted": 273.22095372372456
    },
    "c0": {
      "label": "c0 shelf-aware newsvendor, empirical quantiles",
      "waste_pct": 0.6890099572822952,
      "lost_sales_pct": 8.8828662551035,
      "fill_rate_pct": 91.11713374489652,
      "gross_margin": 101162.14490358636,
      "gross_margin_pct_of_sales": 29.51434683121159,
      "profit_after_switch_penalty": 95147.4939239152,
      "units_sold": 342755.831535485,
      "units_wasted": 2378.006510084524
    },
    "c": {
      "label": "c  shelf-aware newsvendor, LightGBM quantiles",
      "waste_pct": 1.0394438329980806,
      "lost_sales_pct": 5.681389297039574,
      "fill_rate_pct": 94.31861070296044,
      "gross_margin": 103830.98363236219,
      "gross_margin_pct_of_sales": 29.264746772571925,
      "profit_after_switch_penalty": 99984.07513233837,
      "units_sold": 354798.8453113036,
      "units_wasted": 3726.6713728984437
    },
    "d": {
      "label": "d  shelf-aware newsvendor, conformal quantiles",
      "waste_pct": 0.9859521433204647,
      "lost_sales_pct": 5.697248613674387,
      "fill_rate_pct": 94.30275138632562,
      "gross_margin": 103949.0857889643,
      "gross_margin_pct_of_sales": 29.302961029001334,
      "profit_after_switch_penalty": 100091.43883452778,
      "units_sold": 354739.18723123305,
      "units_wasted": 3532.3862577223094
    },
    "o": {
      "label": "oracle",
      "waste_pct": 0.011954060252931827,
      "lost_sales_pct": 5.07658323421845,
      "fill_rate_pct": 94.92341676578157,
      "gross_margin": 107092.3013413464,
      "gross_margin_pct_of_sales": 29.991631157406463,
      "profit_after_switch_penalty": 103654.9112640691,
      "units_sold": 357073.9476598953,
      "units_wasted": 42.68993803170039
    }
  },
  "matched_fill_rate_to_d": {
    "a_matched": {
      "parameter": 2.613800048828125,
      "parameter_meaning": "multiplier on 7-day mean",
      "waste_pct": 1.4925080524415058,
      "lost_sales_pct": 5.6971363888638145,
      "fill_rate_pct": 94.30286361113617,
      "gross_margin": 102659.56789855231,
      "gross_margin_pct_of_sales": 28.939415047471485,
      "profit_after_switch_penalty": 98801.99693232136,
      "units_sold": 354739.6093879305,
      "units_wasted": 5374.735596895512
    },
    "b_matched": {
      "parameter": 0.9697241516113282,
      "parameter_meaning": "service level of normal safety stock",
      "waste_pct": 1.7195650956408675,
      "lost_sales_pct": 5.697020089044483,
      "fill_rate_pct": 94.30297991095553,
      "gross_margin": 102077.31389610999,
      "gross_margin_pct_of_sales": 28.77524395560523,
      "profit_after_switch_penalty": 98219.82167730156,
      "units_sold": 354740.0468736113,
      "units_wasted": 6206.714522819142
    }
  },
  "paired_bootstrap_over_series_95ci": {
    "n_boot": 300,
    "d_vs_a_matched": {
      "profit_after_penalty_pct": [
        0.6191526024152645,
        1.3162569125239827,
        2.0382287367649403
      ],
      "waste_pp": [
        -0.7286642401236338,
        -0.5043665098610235,
        -0.32604337477571893
      ],
      "fill_rate_pp": [
        -0.22553453250816916,
```
… 1,397 more lines in the file
