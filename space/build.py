"""Pack the precomputed run results into space/data for the Hugging Face Space.

Every number comes from a results/*/metrics.json, so nothing is retyped. The seven steps are fetch, audit, uncensor,
forecast, order, simulate and stock_hmm; the page also gets the equal-fill-rate comparison, the sensitivity tables
and the defaults of the newsvendor calculator.

Usage: python space/build.py
"""

import json
import shutil
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
RESULTS = REPO / "results"
DATA = REPO / "space" / "data"


def load(path):
    return json.loads((RESULTS / path).read_text())


def pct(x, d=1):
    """A 0-1 share as a percentage string."""
    return f"{x * 100:.{d}f}%"


def pp(x, d=1):
    """A value already in percent."""
    return f"{x:.{d}f}%"


def signed(x, d=1):
    return f"{x:+.{d}f}%"


def n(x):
    return f"{x:,.0f}"


def step(sid, title, script, question, stats, table, image, caption, note, limits):
    return {
        "id": sid,
        "title": title,
        "script": script,
        "question": question,
        "stats": stats,
        "table": table,
        "image": image,
        "caption": caption,
        "note": note,
        "limits": limits,
    }


def s_fetch():
    m = load("fetch/metrics.json")
    c, s = m["card_facts"], m["subset"]
    return step(
        "fetch",
        "1. Fetch",
        "fetch.py",
        "Which data, and what is in it?",
        [
            [
                n(s["n_series"]),
                f"store-SKU series in {len(s['store_ids'])} stores of one city",
            ],
            [str(s["n_days"]), f"days, {s['first_date']} to {s['last_date']}"],
            [n(s["n_rows"]), "series-days, none missing"],
            [
                m["license"].upper().replace("-", " "),
                "licence, read from the dataset card",
            ],
        ],
        {
            "head": ["", ""],
            "rows": [
                ["dataset", f"{m['dataset']} (revision {m['revision'][:7]})"],
                [
                    "full dataset",
                    f"{n(c['series'])} series · {c['stores']} stores in {c['cities']} cities · {c['skus']} perishable SKUs",
                ],
                [
                    "subset",
                    f"city {s['city_id']}, stores {', '.join(str(i) for i in s['store_ids'])}, every SKU kept",
                ],
                [
                    "SKUs per store",
                    " · ".join(str(v) for v in s["skus_per_store"].values()),
                ],
                ["train / evaluation days", f"{s['train_days']} / {s['eval_days']}"],
            ],
        },
        None,
        "",
        "Hourly sales and an hourly out-of-stock flag for perishable SKUs of a Chinese online grocer. "
        f"In the data, {c['note']}, so the real unit is unknown; the scripts multiply it by 10 and call that a unit.",
        "It has no costs, prices, pack sizes, shelf lives, lead times, stock on hand, orders or write-offs. "
        "Those are assumptions in this repo, stated and swept.",
    )


def s_audit():
    m = load("audit/metrics.json")
    st, ce, zr, it, ga = (
        m["stockout"],
        m["censoring"],
        m["zeros"],
        m["intermittency"],
        m["gaps"],
    )
    cl = it["classes"]
    return step(
        "audit",
        "2. Audit",
        "audit.py",
        "How much of the sales data is censored?",
        [
            [
                pct(st["series_days_with_any_oos_hour_share"]),
                "of series-days have at least one stockout hour",
            ],
            [
                pct(st["oos_hours_share_of_6_22_hours"]),
                "of store hours (06:00 to 22:00) flagged out of stock",
            ],
            [
                pct(st["series_with_any_full_day_oos_share"]),
                "of series have a fully out-of-stock day",
            ],
            [
                f"{ce['mean_sale_oos_days_vs_clean_days']:.2f}x",
                "sales on stockout days over clean days: busy days run out",
            ],
        ],
        {
            "head": ["", ""],
            "rows": [
                [
                    "out of stock 8 hours or more",
                    pct(st["series_days_oos_8h_or_more_share"]),
                ],
                ["out of stock all 16 hours", pct(st["series_days_oos_all_16h_share"])],
                [
                    "zero-sale days",
                    f"{pct(zr['zero_sale_days_share'])}, of which {pct(zr['zero_days_with_stockout_hours_share'])} had stockout hours",
                ],
                [
                    "sales recorded in hours flagged out",
                    pct(ce["sales_recorded_in_oos_flagged_hours_share"]),
                ],
                [
                    "intermittency",
                    f"{cl['smooth']} smooth · {cl['erratic']} erratic · {cl['lumpy']} lumpy · {cl['intermittent']} intermittent",
                ],
                [
                    "hourly sums differ from daily total",
                    f"{ga['hourly_sum_mismatch_rows']} rows",
                ],
            ],
        },
        "audit/audit.png",
        "Stockout hours per day, stockout share by hour, ADI against CV2, daily total with stockout share",
        "These series sell almost every day, so the problem is not intermittency, it is censoring. A stockout flags "
        "high demand while hiding part of it, and a model trained on raw sales learns the wrong level.",
        "The audit reads the dataset's own flags, so the checks are internal; there is no outside source for how real "
        "the flags are. Only hours 06:00 to 22:00 are treated as censored. Outliers are kept because promotions and "
        "holidays are real demand.",
    )


def s_uncensor():
    m = load("uncensor/metrics.json")
    sc, r = m["synthetic_check"], m["real_data"]
    c = sc["censored_cases"]
    rows = []
    for k, label in [
        ("<0.25", "below 0.25"),
        ("0.25-0.5", "0.25 to 0.5"),
        ("0.5-0.75", "0.5 to 0.75"),
        ("0.75-1 (some)", "0.75 to 1"),
    ]:
        b = sc["by_in_stock_share"][k]
        rows.append(
            [
                label,
                f"{n(b['n'])} cases · naive {pct(b['naive']['wape'])} -> {pct(b['series_profile']['wape'])} WAPE",
            ]
        )
    rows.append(
        [
            "all",
            (
                f"{n(sc['n_cases'])} cases · naive {pct(c['naive']['wape'])} -> {pct(c['series_profile']['wape'])} WAPE · "
                f"bias {signed(c['naive']['bias'] * 100)} -> {signed(c['series_profile']['bias'] * 100)}"
            ),
        ]
    )
    return step(
        "uncensor",
        "3. Uncensor",
        "uncensor.py",
        "Can the demand hidden by stockouts be recovered?",
        [
            [
                f"{pct(c['naive']['wape'])} -> {pct(c['series_profile']['wape'])}",
                "WAPE of a stockout day's demand, naive to recovered",
            ],
            [
                f"{signed(c['naive']['bias'] * 100)} -> {signed(c['series_profile']['bias'] * 100)}",
                "bias, on blanked-out days with known answers",
            ],
            [
                pp(r["uplift_total_pct"]),
                f"added to total sales on the real data ({n(r['total_sales_units'])} to {n(r['total_recovered_units'])} units)",
            ],
            [
                pp(r["uplift_on_stockout_days_pct"]),
                "added on stockout days; a model output, no ground truth",
            ],
        ],
        {
            "head": ["In-stock share of the day", "Error of the day's demand total"],
            "rows": rows,
        },
        "uncensor/uncensor.png",
        "Error by in-stock share, bias, and one series observed against recovered",
        "For each series the share of daily sales that falls in each hour is learned from fully-in-stock days of the "
        f"first {m['method']['train_days_for_profile']} days, shrunk toward the pooled profile. A day's demand is its "
        "observed sales divided by the share of the profile that fell in hours that were in stock; never below "
        "observed sales, multiplier capped at 4. The check blanks out the hours of a real stockout mask from another "
        "series-day on fully-in-stock days and compares totals.",
        "The test removes hours at random with respect to demand, which flatters the method. Real stockouts happen "
        "on busy days and may have a different intraday shape; that error is not measured and could go either way. "
        f"{pct(r['low_confidence_days_share_in_stock_share_below_min'])} of series-days are low confidence.",
    )


def s_forecast():
    m = load("forecast/metrics.json")
    a, q, ter = (
        m["all_days"],
        m["quantile_crossing"],
        m["coverage_80_by_volume_tercile"],
    )
    names = [
        ("ma7_sales", "7-day mean of observed sales"),
        ("ma7_rec", "7-day mean of recovered demand"),
        ("snaive_rec", "same weekday last week, recovered"),
        ("lgbm_sales", "LightGBM on observed sales"),
        ("lgbm_raw", "LightGBM on recovered demand"),
        ("lgbm_sorted", "LightGBM, sorted"),
        ("lgbm_conf", "LightGBM, sorted + conformal"),
    ]
    rows = [
        [
            label,
            (
                f"WAPE {pct(a[k]['wape_p50'])} · bias {signed(a[k]['bias_p50'] * 100)} · CRPS {pct(a[k]['crps_scaled'])} · "
                f"80% cov. {pct(a[k]['coverage_80'])}"
            ),
        ]
        for k, label in names
    ]
    hz = []
    for h in (2, 3, 4, 5):
        x = load(f"forecast/metrics_h{h}.json")["all_days"]
        hz.append(
            f"{h} days: {pct(x['lgbm_sorted']['wape_p50'])} vs {pct(x['ma7_rec']['wape_p50'])}"
        )
    return step(
        "forecast",
        "4. Forecast",
        "forecast.py",
        "Is the forecast better, consistent and calibrated?",
        [
            [
                pct(q["rows_with_any_crossing_share"]),
                f"of forecasts have crossing quantiles; {pct(q['after_sorting'])} after sorting",
            ],
            [
                f"{pct(a['lgbm_sales']['bias_p50'])}",
                "bias when trained on observed (censored) sales",
            ],
            [
                f"{pct(a['lgbm_raw']['coverage_80'])} -> {pct(a['lgbm_conf']['coverage_80'])}",
                "80% interval coverage, before and after conformal",
            ],
            [
                f"{pct(a['lgbm_conf']['wape_p50'])} vs {pct(a['ma7_rec']['wape_p50'])}",
                "WAPE of LightGBM against the 7-day mean",
            ],
        ],
        {
            "head": [
                f"Model ({n(m['n_scored_rows'])} forecasts, next day)",
                "Scores against recovered demand",
            ],
            "rows": rows,
        },
        "forecast/forecast.png",
        "Calibration curves, CRPS by model, and the worst quantile crossing",
        "Rolling-origin backtest, origins "
        f"{m['scored_origins'][0]} to {m['scored_origins'][1]}, model refit every {m['refit_every_days']} days on data "
        f"known then, {m['calibration_days']} calibration days held out from each fit. Longer horizons (sum of the "
        "next 2 to 5 days), WAPE of LightGBM sorted against the 7-day mean: "
        + "; ".join(hz)
        + ". The ordering rule "
        "needs those because it works on the demand over a unit's whole selling window.",
        "The target is recovered demand, so these errors include the recovery error of step 3. Conformal "
        f"recalibration is small here: 80% coverage by volume tercile moves from {pct(ter['lgbm_sorted']['low'])}, "
        f"{pct(ter['lgbm_sorted']['mid'])}, {pct(ter['lgbm_sorted']['high'])} to {pct(ter['lgbm_conf']['low'])}, "
        f"{pct(ter['lgbm_conf']['mid'])}, {pct(ter['lgbm_conf']['high'])}; the low-volume tercile stays under target. "
        "Weekly seasonality rests on 14 weeks. Discount and holiday flags are used as if known in advance.",
    )


def s_order():
    m = load("order/metrics.json")
    e, c, r = m["economics"], m["constraints"], m["result"]
    return step(
        "order",
        "5. Order",
        "order.py",
        "How many units should this store order, with a pack size and a shelf?",
        [
            [
                f"{e['single_period_critical_ratio']:.2f}",
                f"textbook critical ratio: Cu {e['underage_cost']:.2f} / (Cu + Co {e['overage_cost']:.2f}), below the median",
            ],
            [
                pct(r["pack_rounding_loss_pct_neighbour_eval"] / 100),
                f"of expected profit lost to pack rounding (pack {c['pack_units']:.0f})",
            ],
            [
                pct(r["series_where_neighbour_eval_differs_from_nearest_share"]),
                "of series where the better pack is not the nearest one",
            ],
            [
                pct(r["series_capped_by_shelf_share"]),
                f"of series where the shelf cap ({c['shelf_capacity_days']:.0f} days of mean demand) binds",
            ],
        ],
        {
            "head": [
                f"Example run, origin day {m['origin']}, {m['n_series']} series",
                "",
            ],
            "rows": [
                ["units ordered (packs, cap applied)", n(r["total_units_ordered"])],
                [
                    "units without pack or cap",
                    n(r["total_units_ordered_no_pack_no_cap"]),
                ],
                ["series with a zero order", pct(r["series_with_zero_order_share"])],
                [
                    "expected profit, better neighbour vs nearest rounding",
                    f"{r['expected_profit_packed_neighbour_eval']:,.1f} vs {r['expected_profit_packed_nearest_rounding']:,.1f}",
                ],
                [
                    "shelf life · lead time · review",
                    f"{c['shelf_life_days']} · {c['lead_time_days']} · {c['review_period_days']} days",
                ],
            ],
        },
        "order/order.png",
        "Expected profit against order quantity with the pack multiples marked, and the order as a multiple of mean demand",
        "Units are sold oldest first. A unit at position x in that queue earns the underage cost if demand over the "
        "lead time plus review period reaches x, and costs the overage cost only if demand over its whole life stays "
        "below x. The order is the position that balances the two, minus usable stock and orders on the way, capped by "
        "shelf capacity and rounded to a pack: expected profit is concave, so the best multiple is one of the two next "
        "to the optimum, not always the nearest.",
        "Marginal analysis under FIFO; it does not solve the dynamic program across days or the integer program across "
        "SKUs that share a truck or a shelf, which a production system would. Shelf capacity is per SKU. "
        "The calculator below is the single-period textbook version.",
    )


def policy_rows(m):
    p = m["policies"]
    order = ["a", "a2", "b", "c1", "c0", "c", "d", "o"]
    return [
        [
            p[k]["label"],
            f"{p[k]['waste_pct']:.2f}",
            f"{p[k]['lost_sales_pct']:.1f}",
            f"{p[k]['fill_rate_pct']:.1f}",
            n(p[k]["gross_margin"]),
            n(p[k]["profit_after_switch_penalty"]),
        ]
        for k in order
    ]


def s_simulate():
    m = load("simulate/metrics.json")
    p, mt, bs, cfg = (
        m["policies"],
        m["matched_fill_rate_to_d"],
        m["paired_bootstrap_over_series_95ci"],
        m["config"],
    )
    d = p["d"]

    def cut(alt):
        return (1 - d["waste_pct"] / alt["waste_pct"]) * 100

    def gain(key):
        lo, mid, hi = bs[key]["profit_after_penalty_pct"]
        return f"{signed(mid)} ({lo:.1f} to {hi:.1f})"

    matched = [
        {
            "against": f"a, naive rule scaled {mt['a_matched']['parameter']:.2f} times",
            "waste_alt": pp(mt["a_matched"]["waste_pct"], 2),
            "waste_d": pp(d["waste_pct"], 2),
            "cut": pp(cut(mt["a_matched"])),
            "gain": gain("d_vs_a_matched"),
        },
        {
            "against": f"b, safety stock at {mt['b_matched']['parameter'] * 100:.1f}% service",
            "waste_alt": pp(mt["b_matched"]["waste_pct"], 2),
            "waste_d": pp(d["waste_pct"], 2),
            "cut": pp(cut(mt["b_matched"])),
            "gain": gain("d_vs_b_matched"),
        },
    ]
    base_margin = cfg["margin"]
    cells = {
        (x["margin"], x["shelf_life"]): x for x in m["sensitivity_margin_x_shelf_life"]
    }
    one = {x["case"]: x for x in m["sensitivity_one_factor"]}

    def cmp_row(label, x):
        b, dd = x["b"], x["d"]
        g = (
            "b loses money"
            if b["profit_after_switch_penalty"] <= 0
            else signed(
                (
                    dd["profit_after_switch_penalty"] / b["profit_after_switch_penalty"]
                    - 1
                )
                * 100
            )
        )
        f = lambda z: (
            f"{z['waste_pct']:.1f} / {z['fill_rate_pct']:.1f} / {n(z['profit_after_switch_penalty'])}"
        )
        return [label, f(b), f(dd), g]

    shelf_rows = [
        cmp_row(
            f"shelf life {sl} day{'s' if sl > 1 else ''}"
            + (" (base)" if sl == cfg["shelf_life"] else ""),
            cells[(base_margin, sl)],
        )
        for sl in sorted({k[1] for k in cells})
    ]
    other_rows = [
        cmp_row(c, one[c]) for c in ("lead time 2 days", "review every 2 days")
    ]
    pack_rows = [
        [
            c,
            f"{one[c]['d']['fill_rate_pct']:.1f}",
            f"{one[c]['b']['fill_rate_pct']:.1f}",
        ]
        for c in ("pack 1", "pack 12")
    ] + [
        [
            f"pack {cfg['pack']:.0f} (base)",
            f"{d['fill_rate_pct']:.1f}",
            f"{p['b']['fill_rate_pct']:.1f}",
        ]
    ]

    margins = sorted({k[0] for k in cells})
    shelves = sorted({k[1] for k in cells})
    grid = []
    for mg in margins:
        row = [f"{mg * 100:.0f}% margin"]
        for sl in shelves:
            x = cells[(mg, sl)]
            bp, dp = (
                x["b"]["profit_after_switch_penalty"],
                x["d"]["profit_after_switch_penalty"],
            )
            row.append("b loses money" if bp <= 0 else signed((dp / bp - 1) * 100))
        grid.append(row)

    roi = m["roi_extrapolation"]
    ra, rb = (
        roi["per_store_per_year"]["d_vs_a_matched"],
        roi["per_store_per_year"]["d_vs_b_matched"],
    )
    ass = roi["assumptions"]
    d_o = bs["d_vs_oracle"]["profit_after_penalty_pct"]
    d_c = bs["d_vs_c"]["profit_after_penalty_pct"]
    d_a = bs["d_vs_a"]["profit_after_penalty_pct"]
    return {
        "id": "simulate",
        "title": "6. Simulate",
        "script": "simulate.py",
        "question": "What does the order do to waste, availability and margin?",
        "assumptions": [
            [
                "price / unit cost",
                f"{cfg['economics']['price']:.2f} / {cfg['economics']['cost']:.2f} ({cfg['margin'] * 100:.0f}% margin), no salvage",
            ],
            [
                "stockout switching",
                f"{cfg['switch'] * 100:.0f}% of customers switch store, each costing one more unit margin",
            ],
            [
                "operations",
                f"shelf life {cfg['shelf_life']} days · lead time {cfg['lead']} day · review {cfg['review']} day · pack {cfg['pack']:.0f}",
            ],
            ["shelf capacity", f"{cfg['cap_mult']:.0f} days of mean demand"],
            [
                "window",
                f"{cfg['counted_days']} counted days ({cfg['counted_day_range'][0]} to {cfg['counted_day_range'][1]}), {cfg['n_series']} series",
            ],
        ],
        "stats": [
            [
                f"{d['fill_rate_pct']:.1f}%",
                "fill rate of policy d, the shelf-aware newsvendor on conformal quantiles",
            ],
            [
                f"{pp(cut(mt['a_matched']))} / {pp(cut(mt['b_matched']))}",
                "less waste than the naive / safety-stock rule at the same fill rate",
            ],
            [
                f"{signed(bs['d_vs_a_matched']['profit_after_penalty_pct'][1])} / {signed(bs['d_vs_b_matched']['profit_after_penalty_pct'][1])}",
                "profit after stockout penalty, same comparison",
            ],
            [signed(d_o[1]), "profit against an oracle that knows demand"],
        ],
        "table": {
            "head": [
                "Policy",
                "Waste %",
                "Lost sales %",
                "Fill rate %",
                "Gross margin",
                "Profit after penalty",
            ],
            "rows": policy_rows(m),
        },
        "policy_note": f"Currency units at price {cfg['economics']['price']:.2f} per unit, summed over {cfg['n_series']} series and {cfg['counted_days']} days. "
        "Policies a and c1 look cheap on waste because they run out of stock; the oracle is not at 0% lost sales because the shelf cap and pack size limit what it can hold.",
        "matched_fill": f"{d['fill_rate_pct']:.1f}",
        "matched": matched,
        "matched_note": "A multiplier on policy a and the service level of policy b were tuned until their fill rate matched policy d's. "
        f"Intervals are {bs['n_boot']} bootstrap resamples of the {cfg['n_series']} series.",
        "extra": [
            [
                "d against the unscaled safety-stock rule b",
                f"waste {bs['d_vs_b']['waste_pp'][1]:+.2f} points ({bs['d_vs_b']['waste_pp'][0]:+.2f} to {bs['d_vs_b']['waste_pp'][2]:+.2f}), profit {signed(bs['d_vs_b']['profit_after_penalty_pct'][1])}",
            ],
            [
                "d against the unscaled naive rule a",
                f"profit {d_a[1]:.0f}% higher, but that gap is the naive rule running out of stock; do not quote it as a saving",
            ],
            [
                "d against the oracle (knows demand)",
                f"profit {signed(d_o[1])} ({d_o[0]:.1f} to {d_o[2]:.1f})",
            ],
            [
                "conformal over sorted quantiles (d against c)",
                f"profit {signed(d_c[1])} ({d_c[0]:.2f} to {d_c[2]:.2f}): small, interval just clears zero",
            ],
        ],
        "shelf_head": [
            "Case",
            "b: waste % / fill % / profit",
            "d: waste % / fill % / profit",
            "d over b, profit",
        ],
        "shelf_rows": shelf_rows + other_rows,
        "pack_head": ["Pack size", "Fill rate % of d", "Fill rate % of b"],
        "pack_rows": pack_rows,
        "grid_head": ["Profit of d over b"]
        + [f"shelf life {s} day{'s' if s > 1 else ''}" for s in shelves],
        "grid_rows": grid,
        "image": "simulate/policies.png",
        "caption": "Waste, fill rate and profit by policy, and the waste against fill-rate frontier",
        "image2": "simulate/sensitivity.png",
        "caption2": "Sensitivity: profit of d over a, over b, and waste of d minus b, over margin and shelf life",
        "roi": {
            "assumptions": f"price {ass['price_per_unit_currency']:.2f} per unit, {ass['skus_per_store']} SKUs per store, the {ass['counted_days']} counted days repeating all year",
            "rows": [
                [
                    "a scaled to the same fill rate",
                    n(ra["gross_margin_gain"]),
                    n(ra["waste_units_avoided"]),
                ],
                [
                    "b at the same fill rate",
                    n(rb["gross_margin_gain"]),
                    n(rb["waste_units_avoided"]),
                ],
            ],
            "note": "These scale linearly with the assumed price per unit and the number of SKUs, and the unit itself is unknown. Read it as a formula, not an estimate for any store.",
        },
        "limits": "Demand in the replay is recovered demand, itself a model, and any policy that fits that model's quirks looks good. "
        f"{cfg['counted_days']} counted days is a short window and the bootstrap resamples series, not days. Forecasts learn from the "
        "dataset's recovered history, not from the replay's own stockouts, so the loop in which a policy's stockouts censor what its model learns "
        "is not captured. No substitution between SKUs, FIFO is optimistic, no markdowns before expiry, one price and cost pair for every SKU.",
        "note": "FIFO ageing replay of eight policies; deliveries arrive after the lead time and stock is written off at the end of its shelf life. "
        f"Policy a2 (naive on its own sales) shows the self-reinforcing trap: fill rate {p['a2']['fill_rate_pct']:.1f}% because every stockout lowers the next order.",
        "headline": {
            "fill": f"{d['fill_rate_pct']:.1f}",
            "cut_a": pp(cut(mt["a_matched"])),
            "cut_b": pp(cut(mt["b_matched"])),
        },
    }


def s_stock():
    m = load("stock_hmm/metrics.json")
    md, co = m["modes"], m["corruption"]
    labels = [
        ("truth", "true stock"),
        ("book", "book stock only"),
        ("book_reset", "book stock reset at each count"),
        ("hmm", "HMM filter"),
    ]
    rows = [
        [
            lbl,
            f"MAE {md[k]['stock_mae_units']:.2f} units · fill {md[k]['fill_rate_pct']:.1f}% · waste {md[k]['waste_pct']:.2f}% · profit {n(md[k]['profit_after_switch_penalty'])}",
        ]
        for k, lbl in labels
    ]
    t, b, r, h = (
        md[k]["profit_after_switch_penalty"]
        for k in ("truth", "book", "book_reset", "hmm")
    )
    return step(
        "stock_hmm",
        "7. Stock HMM",
        "stock_hmm.py",
        "Does a wrong book stock cost money? (synthetic)",
        [
            [
                f"{md['book']['fill_rate_pct']:.1f}%",
                f"fill rate on book stock, against {md['truth']['fill_rate_pct']:.1f}% with the true stock",
            ],
            [pct((t - b) / t), "of profit lost to a drifting book stock"],
            [
                f"{md['book_reset']['fill_rate_pct']:.1f}% / {md['hmm']['fill_rate_pct']:.1f}%",
                "fill rate with a reset at counts / with the filter",
            ],
            [
                signed((h / r - 1) * 100),
                "profit of the filter over simply resetting at counts",
            ],
        ],
        {"head": ["Stock used for the order", "Mean of 3 seeds"], "rows": rows},
        "stock_hmm/stock_hmm.png",
        "True, book and filtered stock for one series, and profit by stock estimate",
        f"Synthetic by construction: on {pct(co['loss_probability_per_series_day'], 0)} of series-days "
        f"{pct(co['loss_fraction_of_shelf'], 0)} of the shelf disappears unrecorded, and a staff count (truth plus noise "
        f"of {co['count_noise_sd_units']:.0f} unit) comes every {co['count_every_days']} days. The filter keeps a "
        "probability over stock levels, predicts with the known flows and the loss model, and updates on each count.",
        "The dataset has no stock records, so this says nothing about real stores. The filter is given the true loss "
        "process, so this is a best case; a wrong loss rate would do worse and was not tested. The gain over a simple "
        "reset is small because counts are frequent and precise.",
    )


IMAGES = [
    "audit/audit.png",
    "uncensor/uncensor.png",
    "forecast/forecast.png",
    "order/order.png",
    "simulate/policies.png",
    "simulate/sensitivity.png",
    "stock_hmm/stock_hmm.png",
]


def calculator():
    o = load("order/metrics.json")
    a = load("audit/metrics.json")
    f = load("forecast/metrics.json")
    e, c = o["economics"], o["constraints"]
    mean = a["intermittency"]["mean_daily_sales_units_p10_p50_p90"][1]
    wape = f["all_days"]["lgbm_conf"]["wape_p50"]
    return {
        "price": e["price"],
        "cost": e["cost"],
        "salvage": e["salvage"],
        "switch": e["switch_prob"],
        "pack": c["pack_units"],
        "mean": round(mean, 1),
        "sd": round(mean * wape, 1),
        "wape": wape,
    }


def limits(fetch, sim_cfg):
    sub = fetch["subset"]
    return [
        [
            "One Chinese online grocer.",
            (
                "Dingdong Maicai in 2024, one anonymised city. Assortment, shelf life, delivery rhythm and customer behaviour differ "
                "in other markets. The scripts run on any data with the same columns, but no number here transfers."
            ),
        ],
        [
            "Costs, packs, shelf life and lead time are assumed.",
            "The dataset has none of them. They are swept in the sensitivity runs, not measured.",
        ],
        [
            "Recovered demand is a model.",
            "Its test uses random masks; its error on real stockouts is unknown, and the replay treats it as the truth.",
        ],
        [
            "Short window, few stores.",
            f"{sub['n_days']} days, {len(sub['store_ids'])} stores in one city, {sim_cfg['counted_days']} counted days in the replay.",
        ],
        [
            "Single-SKU decisions.",
            "No shared shelf, truck or supplier constraints, no substitution, no promotions chosen by the optimiser.",
        ],
        [
            "No time-series foundation model.",
            "A zero-shot Chronos-Bolt baseline was tried but the weights download stalled, so there is no result and the script is not included.",
        ],
        [
            "Gains are against policies I wrote.",
            "They show where the method helps and by roughly how much under stated assumptions, not what a retailer's current process loses.",
        ],
        [
            "The stock step is synthetic.",
            "The corruption is invented and the filter knows it, so it says nothing about real stores.",
        ],
    ]


def main():
    fetch = load("fetch/metrics.json")
    sim = s_simulate()
    index = {
        "dataset": {
            "name": fetch["dataset"],
            "revision": fetch["revision"],
            "license": fetch["license"],
            "paper": fetch["paper"],
        },
        "headline": sim["headline"],
        "steps": [
            s_fetch(),
            s_audit(),
            s_uncensor(),
            s_forecast(),
            s_order(),
            sim,
            s_stock(),
        ],
        "calculator": calculator(),
        "limits": limits(fetch, load("simulate/metrics.json")["config"]),
    }
    shutil.rmtree(DATA, ignore_errors=True)
    for src in IMAGES:
        dest = DATA / src
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(RESULTS / src, dest)
    (DATA / "index.json").write_text(
        json.dumps(index, indent=2, ensure_ascii=False, allow_nan=False)
    )
    total = sum(p.stat().st_size for p in DATA.rglob("*") if p.is_file())
    print(
        f"packed {len(index['steps'])} steps and {len(IMAGES)} figures into {DATA} ({total / 1e6:.1f} MB)"
    )


if __name__ == "__main__":
    main()
