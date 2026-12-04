# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=1.26", "matplotlib>=3.8"]
# ///
"""Profit-maximising store orders from quantile forecasts (newsvendor).

For every series: build demand scenarios from the quantile forecasts of the
protection horizon h = lead_time + review_period - 1 days and of the unit's
whole selling window w = lead_time + shelf_life - 1 days, find the stock
position where the marginal unit stops paying (underage * P(D_h > x) =
overage * P(D_w < x)), subtract the inventory position (usable on hand + on
order), cap at shelf capacity, and round to a case pack by evaluating the
expected profit at the two neighbouring pack multiples. With --single-period
it uses the textbook critical-ratio quantile of D_h instead, which ignores that
a leftover unit can still be sold tomorrow.

    uv run scripts/order.py --origin 80 --pack 6 --shelf-life 3
    uv run scripts/order.py --variant lgbm_sorted --price 1 --cost 0.6 --salvage 0.1

Costs are assumptions: the dataset has none. See README.
"""
import argparse
import csv
import json
import sys
from pathlib import Path

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, str(Path(__file__).parent))
from fresh_core import (TAUS, UNIT_SCALE, Econ, expected_profit, newsvendor_order,  # noqa: E402
                        perishable_newsvendor_order, quantiles_to_scenarios, round_to_pack,
                        _marginal_profit_integral)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/order")
    ap.add_argument("--variant", default="lgbm_conf", help="quantile source in the forecast file (Q_<variant>)")
    ap.add_argument("--origin", type=int, default=80, help="decision at the end of this day index")
    ap.add_argument("--single-period", action="store_true", help="textbook newsvendor, ignores shelf life beyond the horizon")
    ap.add_argument("--lead-time", type=int, default=1)
    ap.add_argument("--review", type=int, default=1)
    ap.add_argument("--shelf-life", type=int, default=3, help="selling days per delivered unit")
    ap.add_argument("--price", type=float, default=1.0)
    ap.add_argument("--cost", type=float, default=0.70)
    ap.add_argument("--salvage", type=float, default=0.0)
    ap.add_argument("--switch-prob", type=float, default=0.6)
    ap.add_argument("--future-factor", type=float, default=1.0)
    ap.add_argument("--pack", type=float, default=6.0, help="case pack in units")
    ap.add_argument("--cap-days", type=float, default=2.0, help="shelf capacity as days of mean demand (0 = none)")
    ap.add_argument("--stock-days", type=float, default=0.4, help="demo inventory position as days of mean demand")
    ap.add_argument("--export-explain", default=None, help="also write the per-series decision details (quantiles, "
                    "optimum, cap, both pack neighbours, profit curve) to this JSON file, e.g. data/orders_explain.json")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    h = a.lead_time + a.review - 1
    w = a.lead_time + a.shelf_life - 1
    h_eff = min(h, w)

    def scenarios(hh):
        z = np.load(Path(a.data_dir) / f"forecast_h{hh}.npz")
        r = np.where(z["origin"] == a.origin)[0]
        if len(r) == 0:
            sys.exit(f"no forecasts for origin {a.origin} at h={hh}")
        return z, r, quantiles_to_scenarios(z[f"Q_{a.variant}"][r] * UNIT_SCALE, TAUS)

    z, rows, scen_h = scenarios(h_eff)
    _, _, scen_w = scenarios(w) if w != h_eff else (None, None, scen_h)
    zh = np.load(Path(a.data_dir) / f"forecast_h{h}.npz")
    mean_dem = zh["scale"][np.where(zh["origin"] == a.origin)[0]] / h * UNIT_SCALE
    q = np.quantile(scen_h, [0.1, 0.5, 0.9], axis=1).T
    econ = Econ(a.price, a.cost, a.salvage, a.switch_prob, a.future_factor)
    ip = a.stock_days * mean_dem
    cap = a.cap_days * mean_dem if a.cap_days > 0 else None

    if a.single_period:
        order = lambda pack, cap_: newsvendor_order(scen_h, ip, econ, pack=pack, cap=cap_)  # noqa: E731
        profit = lambda qq: expected_profit(ip + qq, scen_h, econ, qq)  # noqa: E731
    else:
        order = lambda pack, cap_: perishable_newsvendor_order(scen_h, scen_w, ip, econ, pack=pack, cap=cap_)  # noqa: E731
        profit = lambda qq: _marginal_profit_integral(ip, ip + qq, scen_h, scen_w, econ)  # noqa: E731
    free = order(1e-6, None)
    capped = order(1e-6, cap)
    packed = order(a.pack, cap)
    nearest = round_to_pack(capped["q"], a.pack)
    if cap is not None:
        nearest = np.minimum(nearest, np.floor(np.maximum(cap - ip, 0) / a.pack) * a.pack)
    ep_nearest = profit(nearest)

    n = len(rows)
    m = {
        "origin": a.origin, "horizon_days": h, "selling_window_days": w, "model": "single-period newsvendor" if a.single_period else "shelf-life-aware newsvendor", "variant": a.variant, "n_series": n,
        "economics": {"price": econ.price, "cost": econ.cost, "salvage": econ.salvage, "switch_prob": econ.switch_prob,
                      "future_factor": econ.future_factor, "underage_cost": econ.underage, "overage_cost": econ.overage, "single_period_critical_ratio": econ.critical_ratio},
        "constraints": {"pack_units": a.pack, "shelf_capacity_days": a.cap_days, "shelf_life_days": a.shelf_life,
                        "lead_time_days": a.lead_time, "review_period_days": a.review},
        "result": {
            "total_units_ordered": float(packed["q"].sum()),
            "total_units_ordered_no_pack_no_cap": float(free["q"].sum()),
            "series_with_zero_order_share": float((packed["q"] == 0).mean()),
            "series_capped_by_shelf_share": float(((capped["q_cont"] > capped["q_cont_capped"] + 1e-9)).mean()),
            "expected_profit_unconstrained": float(free["ep"].sum()),
            "expected_profit_capped": float(capped["ep"].sum()),
            "expected_profit_packed_neighbour_eval": float(packed["ep"].sum()),
            "expected_profit_packed_nearest_rounding": float(ep_nearest.sum()),
            "pack_rounding_loss_pct_neighbour_eval": float((1 - packed["ep"].sum() / capped["ep"].sum()) * 100),
            "pack_rounding_loss_pct_nearest_rounding": float((1 - ep_nearest.sum() / capped["ep"].sum()) * 100),
            "series_where_neighbour_eval_differs_from_nearest_share": float((np.abs(packed["q"] - nearest) > 1e-9).mean()),
        },
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2))
    with open(out / "orders.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["series_id", "inventory_position", "median_demand", "order_continuous_no_pack_no_cap", "order_units", "packs", "expected_profit"])
        for i in range(n):
            w.writerow([int(z["sid"][rows][i]), round(ip[i], 2), round(q[i, 1], 2), round(free["q_cont"][i], 2),
                        packed["q"][i], int(round(packed["q"][i] / a.pack)), round(packed["ep"][i], 3)])
    print(json.dumps(m, indent=1))
    if a.export_explain:
        export_explain(a, z, rows, h_eff, m["selling_window_days"], ip, q, cap, econ, free, capped, packed, profit, scen_h, scen_w)

    # one series, expected profit vs order
    i = int(np.argsort(mean_dem)[n // 2])
    grid = np.arange(0, np.ceil(q[i].max() * 1.5) + 1, 0.25)
    tot = lambda g: np.broadcast_to(ip[i] + g, (1, len(g)))  # noqa: E731
    def curve(g):
        if a.single_period:
            return expected_profit(tot(g), scen_h[i:i + 1], econ, np.broadcast_to(g, (1, len(g))))[0]
        return _marginal_profit_integral(ip[i:i + 1], tot(g), scen_h[i:i + 1], scen_w[i:i + 1], econ)[0]
    ep = curve(grid)
    fig, ax = plt.subplots(1, 2, figsize=(12, 4.4))
    ax[0].plot(grid, ep, color="#31688e", label="expected profit (continuous order)")
    ks = np.arange(0, grid.max() // a.pack + 1) * a.pack
    ax[0].plot(ks, curve(ks), "o", color="#fde725", mec="k", label=f"pack multiples of {a.pack:g}")
    ax[0].axvline(free["q_cont"][i], color="#35b779", ls="--", label="continuous optimum")
    ax[0].axvline(packed["q"][i], color="#440154", ls="-", lw=1.5, label="chosen order")
    if cap is not None:
        ax[0].axvline(max(cap[i] - ip[i], 0), color="#d62728", ls=":", label="shelf cap")
    ax[0].set(title=f"Series {int(z['sid'][rows][i])}: expected profit vs order", xlabel="order, units", ylabel="expected profit")
    ax[0].legend(frameon=False, fontsize=8)
    ax[1].hist(packed["q"] / np.maximum(mean_dem, 1e-9), bins=30, color="#31688e")
    ax[1].set(title="Order as a multiple of mean daily demand, all series", xlabel="order / mean demand", ylabel="series")
    fig.tight_layout()
    fig.savefig(out / "order.png", dpi=130)


def export_explain(a, z, rows, h_eff, w, ip, q, cap, econ, free, capped, packed, profit, scen_h, scen_w):
    """Per-series "why this order" numbers, from the same arrays that produced orders.csv (no recomputation of the order).

    dh_q / dw_q are the 19 forecast quantiles of demand over the protection horizon and the selling window, sorted and
    floored at 0 as quantiles_to_scenarios uses them. The pack neighbours are the two candidates the shelf-life-aware
    newsvendor compares; the curve is expected profit at every whole unit from 0 to the shelf cap (or 1.5 x the p95)."""
    def quant(hh):
        zz = z if hh == h_eff else np.load(Path(a.data_dir) / f"forecast_h{hh}.npz")
        rr = np.where(zz["origin"] == a.origin)[0]
        return np.sort(np.maximum(zz[f"Q_{a.variant}"][rr] * UNIT_SCALE, 0.0), axis=1)
    dh, dw = quant(h_eff), quant(w)
    pack = a.pack
    room = np.full(ip.shape, np.inf) if cap is None else np.maximum(cap - ip, 0.0)
    k0, kmax = np.floor(packed["q_cont_capped"] / pack), np.floor(room / pack)
    lo, hi = np.minimum(k0, kmax) * pack, np.minimum(k0 + 1, kmax) * pack
    p_lo, p_hi = profit(lo), profit(hi)
    out = []
    for i in range(len(rows)):
        top = max(cap[i] if cap is not None else 0.0, 1.5 * dh[i, -1], hi[i])
        g = np.arange(0, np.ceil(top) + 1, 1.0)
        tot = np.broadcast_to(ip[i] + g, (1, len(g)))
        if a.single_period:
            cv = expected_profit(tot, scen_h[i:i + 1], econ, np.broadcast_to(g, (1, len(g))))[0]
        else:
            cv = _marginal_profit_integral(ip[i:i + 1], tot, scen_h[i:i + 1], scen_w[i:i + 1], econ)[0]
        out.append({
            "series_id": int(z["sid"][rows][i]), "origin": a.origin, "ip": float(ip[i]), "median_demand": float(q[i, 1]),
            "cu": econ.underage, "co": econ.overage, "critical_ratio": econ.critical_ratio,
            "dh_q": dh[i].tolist(), "dw_q": dw[i].tolist(),
            "q_cont": float(free["q_cont"][i]), "q_cont_capped": float(capped["q_cont_capped"][i]),
            "cap": None if cap is None else float(cap[i]),
            "cap_binds": bool(capped["q_cont"][i] > capped["q_cont_capped"][i] + 1e-9), "pack": pack,
            "pack_lo_units": float(lo[i]), "pack_hi_units": float(hi[i]), "profit_lo": float(p_lo[i]), "profit_hi": float(p_hi[i]),
            "order_units": float(packed["q"][i]), "packs": int(round(packed["q"][i] / pack)), "expected_profit": float(packed["ep"][i]),
            "curve_units": g.tolist(), "curve_profit": cv.tolist(),
        })
    Path(a.export_explain).parent.mkdir(parents=True, exist_ok=True)
    Path(a.export_explain).write_text(json.dumps({"origin": a.origin, "variant": a.variant, "horizon_days": h_eff,
                                                  "selling_window_days": w, "rows": out}))


if __name__ == "__main__":
    main()
