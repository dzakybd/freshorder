# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8"]
# ///
"""Day-by-day replay of ordering policies on recovered demand, with FIFO perishable stock.

Clock: an order is decided at the end of day o and arrives at the start of day
o + lead_time; orders are placed every `review` days. Shelf life N means a unit
is sellable on its arrival day and the N-1 days after it, then written off.
Demand is the recovered daily demand from uncensor.py; forecasts come from
forecast.py (refit every 7 days on data known at the time). Needs
data/forecast_h{1..5}.npz.

Policies
  a   naive      order up to h x 7-day mean of the store's historical (censored) sales
  a2  naive      the same on the policy's OWN simulated sales, which its stockouts censor
  b   point+ss   LightGBM mean forecast + z * sigma, z = 95 % service
  c1  newsvendor textbook single-period newsvendor on LightGBM quantiles (sorted)
  c0  newsvendor shelf-life-aware, on empirical residual quantiles around a 7-day mean
  c   newsvendor shelf-life-aware, on LightGBM quantiles (sorted)
  d   newsvendor shelf-life-aware, on conformal-calibrated LightGBM quantiles
  o   oracle: knows the demand (upper bound)
  a_matched / b_matched: a and b with their parameter tuned until the fill rate equals d's (a fair waste comparison)

    uv run scripts/simulate.py
"""
import argparse
import json
import sys
from pathlib import Path
from statistics import NormalDist

import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, str(Path(__file__).parent))
from fresh_core import (UNIT_SCALE, Econ, PerishableStock, newsvendor_order,  # noqa: E402
                        perishable_newsvendor_order, quantiles_to_scenarios, round_to_pack)

FIRST_ORIGIN, COUNT_FROM, END_DAY = 47, 55, 92   # counted days 55..92 inclusive
POLICIES = ["a", "a2", "b", "c1", "c0", "c", "d", "o"]
LABEL = {"a": "a  naive, historical sales", "a2": "a2 naive, own sales", "b": "b  point + 95% safety stock",
         "c1": "c1 newsvendor, single period", "c0": "c0 shelf-aware newsvendor, empirical quantiles",
         "c": "c  shelf-aware newsvendor, LightGBM quantiles", "d": "d  shelf-aware newsvendor, conformal quantiles",
         "o": "oracle"}
ND = NormalDist()
VARIANT = {"c1": "lgbm_sorted", "c0": "ma7_rec", "c": "lgbm_sorted", "d": "lgbm_conf"}


class Data:
    def __init__(self, data_dir):
        self.dir = Path(data_dir)
        d = pd.read_parquet(self.dir / "demand.parquet")
        g = lambda c: d.pivot(index="series_id", columns="day", values=c).values  # noqa: E731
        self.series_ids = d.series_id.drop_duplicates().sort_values().to_numpy()  # row order of the pivots below
        self.D = g("demand") * UNIT_SCALE
        self.obs = g("sales") * UNIT_SCALE
        self.S, self.n_days = self.D.shape
        self._f, self._scen = {}, {}

    def f(self, h):
        if h not in self._f:
            z = np.load(self.dir / f"forecast_h{h}.npz")
            n = len(np.unique(z["origin"]))
            self._f[h] = {"z": z, "n": n, "last": int(z["origin"].max()),
                          "mean": z["mean"].reshape(n, self.S) * UNIT_SCALE,
                          "sigma": z["sigma"].reshape(n, self.S) * UNIT_SCALE,
                          "mdem": z["scale"].reshape(n, self.S) / h * UNIT_SCALE}
        return self._f[h]

    def scen(self, h, variant):
        if (h, variant) not in self._scen:
            f = self.f(h)
            self._scen[(h, variant)] = quantiles_to_scenarios(f["z"][f"Q_{variant}"].reshape(f["n"], self.S, -1) * UNIT_SCALE)
        return self._scen[(h, variant)]


def make_policy(pol, data, econ, shelf_life, lead, review, pack, cap_mult, z_b):
    h = lead + review - 1
    w = lead + shelf_life - 1                      # days a delivered unit can still be sold, counted from the decision
    h_eff = min(h, w)
    mdem = data.f(h)["mdem"]

    def cap_of(i):
        return cap_mult * h * mdem[i]

    def fn(i, d, ip, own_sales):
        cap = cap_of(i)
        if pol in ("a", "a2"):
            src = data.obs if pol == "a" else own_sales
            q = round_to_pack(np.maximum(h * src[:, d - 6:d + 1].mean(1) - ip, 0), pack)
        elif pol == "b":
            f = data.f(h)
            q = round_to_pack(np.maximum(f["mean"][i] + ND.inv_cdf(z_b) * f["sigma"][i] - ip, 0), pack)
        elif pol == "o":
            sh = np.repeat(data.D[:, d + 1:d + 1 + h_eff].sum(1)[:, None], 20, axis=1)
            sw = np.repeat(data.D[:, d + 1:d + 1 + w].sum(1)[:, None], 20, axis=1)
            return perishable_newsvendor_order(sh, sw, ip, econ, pack, cap)["q"]
        elif pol == "c1":
            return newsvendor_order(data.scen(h, VARIANT[pol])[i], ip, econ, pack, cap)["q"]
        else:
            sh, sw = data.scen(h_eff, VARIANT[pol])[i], data.scen(w, VARIANT[pol])[i]
            return perishable_newsvendor_order(sh, sw, ip, econ, pack, cap)["q"]
        return np.minimum(q, np.floor(np.maximum(cap - ip, 0) / pack) * pack)
    return fn


def make_level_policy(kind, lvl, data, pack, cap_mult=2.0):
    """Order up to a fixed level (frontier sweeps and matched-service comparisons), h = 1.
    a_mult: lvl x 7-day mean of historical sales; b_normal: mean + z(lvl) sigma; c_sorted / d_conf: quantile lvl."""
    def fn(i, d, ip, own_sales):
        if kind == "a_mult":
            tgt = lvl * data.obs[:, d - 6:d + 1].mean(1)
        elif kind == "b_normal":
            f = data.f(1)
            tgt = f["mean"][i] + ND.inv_cdf(lvl) * f["sigma"][i]
        else:
            tgt = np.quantile(data.scen(1, "lgbm_sorted" if kind == "c_sorted" else "lgbm_conf")[i], lvl, axis=1)
        q = round_to_pack(np.maximum(tgt - ip, 0), pack)
        return np.minimum(q, np.floor(np.maximum(cap_mult * data.f(1)["mdem"][i] - ip, 0) / pack) * pack)
    return fn


def replay(data, fn, shelf_life, lead, review, last_origin, ledger=None):
    """ledger: optional list; when given, one dict of (S,) arrays per counted day is appended (--export-ledger)."""
    S = data.S
    st = PerishableStock(S, shelf_life)
    pipe = {}
    own = data.obs.copy()
    tot = {k: np.zeros(S) for k in ("sold", "wasted", "lost", "dem")}
    for d in range(FIRST_ORIGIN, END_DAY + 1):
        if d > FIRST_ORIGIN:
            delivered = pipe.pop(d, np.zeros(S))
            st.receive(delivered)
            dem = data.D[:, d]
            sold = st.sell(dem)
            wasted = st.end_of_day()
            own[:, d] = sold
            if d >= COUNT_FROM:
                tot["sold"] += sold; tot["wasted"] += wasted; tot["dem"] += dem; tot["lost"] += dem - sold
                if ledger is not None:
                    ledger.append({"day": d, "delivered": np.broadcast_to(delivered, (S,)).astype(float), "sold": sold,
                                   "wasted": wasted, "lost": dem - sold, "demand": dem.astype(float), "on_hand_end": st.on_hand()})
        if d > last_origin or (d - FIRST_ORIGIN) % review or d + lead > END_DAY:
            continue
        ip = st.on_hand() + sum(pipe.values(), np.zeros(S))
        pipe[d + lead] = pipe.get(d + lead, 0) + fn(d - FIRST_ORIGIN, d, ip, own)
    return tot


def run(data, policies, shelf_life=3, margin=0.30, lead=1, review=1, pack=6.0, cap_mult=2.0,
        switch=0.6, salvage=0.0, future=1.0, z_b=0.95, price=1.0, ledgers=None):
    h = lead + review - 1
    econ = Econ(price, price * (1 - margin), salvage * price, switch, future)
    w = lead + shelf_life - 1
    last = min(END_DAY - lead, data.f(h)["last"], data.f(w)["last"], data.f(min(h, w))["last"])
    res = {}
    for pol in policies:
        fn = make_policy(pol, data, econ, shelf_life, lead, review, pack, cap_mult, z_b)
        res[pol] = replay(data, fn, shelf_life, lead, review, last, None if ledgers is None else ledgers.setdefault(pol, []))
    return res, econ


def summarize(t, econ, idx=None):
    g = (lambda k: t[k]) if idx is None else (lambda k: t[k][idx])
    sold, wasted, lost, dem = g("sold").sum(), g("wasted").sum(), g("lost").sum(), g("dem").sum()
    gm = econ.price * sold + econ.salvage * wasted - econ.cost * (sold + wasted)
    return {
        "waste_pct": float(wasted / (sold + wasted) * 100), "lost_sales_pct": float(lost / dem * 100),
        "fill_rate_pct": float(sold / dem * 100), "gross_margin": float(gm),
        "gross_margin_pct_of_sales": float(gm / (econ.price * sold) * 100),
        "profit_after_switch_penalty": float(gm - econ.stockout_penalty * lost),
        "units_sold": float(sold), "units_wasted": float(wasted),
    }


def pct(x, lo=2.5, hi=97.5):
    return np.percentile(x, [lo, 50, hi]).tolist()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/simulate")
    ap.add_argument("--boot", type=int, default=300)
    ap.add_argument("--price-per-unit", type=float, default=2.0, help="assumed average retail price per unit, for the currency extrapolation")
    ap.add_argument("--export-ledger", default=None, help="also write the day-by-day ledger of the main replays (base config, "
                    "8 policies + a_matched/b_matched, counted days) to this parquet file, e.g. data/replay_days.parquet")
    ap.add_argument("--ledger-only", action="store_true", help="with --export-ledger: stop after the ledger "
                    "(skip bootstrap, sensitivity, frontier; metrics.json and figures are not written)")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    data = Data(a.data_dir)
    base = dict(shelf_life=3, margin=0.30, lead=1, review=1, pack=6.0, cap_mult=2.0, switch=0.6, salvage=0.0)
    n_counted = END_DAY - COUNT_FROM + 1
    stores = 4

    res, econ = run(data, POLICIES, **base)
    main_m = {p: summarize(res[p], econ) for p in POLICIES}

    # matched service: scale the naive rule and tune the safety factor of b until their fill rate equals policy d's
    last1 = min(END_DAY - 1, data.f(1)["last"])
    target = main_m["d"]["fill_rate_pct"]
    matched = {}
    for key, lo, hi, name in (("a_mult", 0.5, 4.0, "a_matched"), ("b_normal", 0.5, 0.9999, "b_matched")):
        for _ in range(14):
            mid = 0.5 * (lo + hi)
            t = replay(data, make_level_policy(key, mid, data, 6.0), 3, 1, 1, last1)
            if summarize(t, econ)["fill_rate_pct"] < target:
                lo = mid
            else:
                hi = mid
        res[name] = t
        matched[name] = {"parameter": mid, "parameter_meaning": "multiplier on 7-day mean" if key == "a_mult" else "service level of normal safety stock",
                         **summarize(t, econ)}
    main_m.update({k: {kk: vv for kk, vv in v.items() if kk not in ("parameter", "parameter_meaning")} for k, v in matched.items()})

    if a.export_ledger:
        export_ledger(data, base, matched, last1, a.export_ledger)
        if a.ledger_only:
            print(json.dumps({"ledger": a.export_ledger, "policies": main_m}, indent=1))
            return

    rng = np.random.default_rng(0)
    pairs = {"d_vs_a_matched": ("d", "a_matched"), "d_vs_b_matched": ("d", "b_matched"), "d_vs_a": ("d", "a"), "d_vs_b": ("d", "b"), "d_vs_c1": ("d", "c1"), "d_vs_c": ("d", "c"), "d_vs_oracle": ("d", "o")}
    boot = {k: [] for k in pairs}
    for _ in range(a.boot):
        idx = rng.integers(0, data.S, data.S)
        s = {p: summarize(res[p], econ, idx) for p in ("a", "b", "c1", "c", "d", "o", "a_matched", "b_matched")}
        for k, (x, y) in pairs.items():
            boot[k].append([s[x]["profit_after_switch_penalty"] / s[y]["profit_after_switch_penalty"] * 100 - 100,
                            s[x]["waste_pct"] - s[y]["waste_pct"], s[x]["fill_rate_pct"] - s[y]["fill_rate_pct"],
                            s[x]["gross_margin"] / s[y]["gross_margin"] * 100 - 100])
    ci = {k: {"profit_after_penalty_pct": pct(np.array(v)[:, 0]), "waste_pp": pct(np.array(v)[:, 1]),
              "fill_rate_pp": pct(np.array(v)[:, 2]), "gross_margin_pct": pct(np.array(v)[:, 3])} for k, v in boot.items()}

    ys = 365.0 / n_counted / stores * a.price_per_unit / econ.price
    pa, pb, pd_ = main_m["a"], main_m["b"], main_m["d"]
    roi = {
        "assumptions": {"counted_days": n_counted, "stores": stores, "skus_per_store": int(data.S / stores),
                        "price_per_unit_currency": a.price_per_unit, "unit_cost_share_of_price": econ.cost / econ.price,
                        "note": "units are the dataset's normalised quantity x 10; currency amounts scale linearly with the assumed price per unit and with SKU count"},
        "per_store_per_year": {
            vs: {"gross_margin_gain": float((pd_["gross_margin"] - o["gross_margin"]) * ys),
                 "profit_after_penalty_gain": float((pd_["profit_after_switch_penalty"] - o["profit_after_switch_penalty"]) * ys),
                 "waste_units_avoided": float((o["units_wasted"] - pd_["units_wasted"]) / n_counted / stores * 365)}
            for vs, o in (("d_vs_a", pa), ("d_vs_b", pb), ("d_vs_a_matched", main_m["a_matched"]), ("d_vs_b_matched", main_m["b_matched"]))},
    }

    sens = []
    for margin in (0.20, 0.30, 0.40, 0.50):
        for N in (1, 2, 3, 5):
            r, e = run(data, ["a", "b", "c1", "d"], **{**base, "margin": margin, "shelf_life": N})
            sens.append({"margin": margin, "shelf_life": N, **{p: summarize(r[p], e) for p in ("a", "b", "c1", "d")}})
    var = []
    for name, kw in [("pack 1", dict(pack=1.0)), ("pack 12", dict(pack=12.0)), ("switch prob 0", dict(switch=0.0)),
                     ("salvage 20% of price", dict(salvage=0.2)), ("shelf cap 1.2 days", dict(cap_mult=1.2)),
                     ("b service target 90%", dict(z_b=0.90)), ("lead time 2 days", dict(lead=2)),
                     ("review every 2 days", dict(review=2))]:
        r, e = run(data, ["a", "b", "c1", "d"], **{**base, **kw})
        var.append({"case": name, **{p: summarize(r[p], e) for p in ("a", "b", "c1", "d")}})

    # frontier: waste vs fill rate as the target level moves
    front = {"b_normal": [], "c_sorted": [], "d_conf": []}
    for lvl in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98):
        for key in front:
            t = replay(data, make_level_policy(key, lvl, data, 6.0), 3, 1, 1, last1)
            s_ = summarize(t, econ)
            front[key].append({"level": lvl, "waste_pct": s_["waste_pct"], "fill_rate_pct": s_["fill_rate_pct"],
                               "profit_after_penalty": s_["profit_after_switch_penalty"]})

    m = {
        "config": {**base, "horizon_days": 1, "unit_scale": UNIT_SCALE, "counted_days": n_counted,
                   "counted_day_range": [COUNT_FROM, END_DAY], "n_series": int(data.S),
                   "economics": {"price": econ.price, "cost": econ.cost, "salvage": econ.salvage, "switch_prob": econ.switch_prob,
                                 "future_factor": econ.future_factor, "underage": econ.underage, "overage": econ.overage,
                                 "single_period_critical_ratio": econ.critical_ratio}},
        "policies": {p: {"label": LABEL[p], **main_m[p]} for p in POLICIES},
        "matched_fill_rate_to_d": matched,
        "paired_bootstrap_over_series_95ci": {"n_boot": a.boot, **ci},
        "roi_extrapolation": roi,
        "sensitivity_margin_x_shelf_life": sens,
        "sensitivity_one_factor": var,
        "frontier_shelf_life_3": front,
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2))
    print(json.dumps({k: m[k] for k in ("policies", "paired_bootstrap_over_series_95ci", "roi_extrapolation")}, indent=1))
    figures(m, out)


def export_ledger(data, base, matched, last1, path):
    """Re-run the main replays (same functions, same parameters) and record every counted day per series.

    Re-aggregating the ledger with summarize() reproduces metrics.json "policies" exactly."""
    ledgers = {}
    run(data, POLICIES, **base, ledgers=ledgers)
    for pol, v in matched.items():
        key = "a_mult" if pol == "a_matched" else "b_normal"
        replay(data, make_level_policy(key, v["parameter"], data, 6.0), 3, 1, 1, last1, ledger=ledgers.setdefault(pol, []))
    frames = []
    for pol, led in ledgers.items():
        for r in led:
            frames.append(pd.DataFrame({"policy": pol, "series_id": data.series_ids, "day": r["day"],
                                        **{k: r[k] for k in ("delivered", "sold", "wasted", "lost", "demand", "on_hand_end")}}))
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    pd.concat(frames, ignore_index=True).to_parquet(path, index=False)


def figures(m, out):
    pol = m["policies"]
    ps = ["a", "a2", "b", "c1", "c0", "c", "d", "o"]
    cols = ["#999999", "#cccccc", "#fde725", "#b5de2b", "#6ece58", "#35b779", "#31688e", "#440154"]
    fig, ax = plt.subplots(2, 2, figsize=(13, 9))
    for k, (key, title) in enumerate([("waste_pct", "Waste, % of units purchased"), ("fill_rate_pct", "Fill rate, % of demand"),
                                      ("profit_after_switch_penalty", "Profit after stockout penalty (currency units)")]):
        a_ = ax.flat[k]
        a_.bar(range(len(ps)), [pol[p][key] for p in ps], color=cols)
        a_.set_xticks(range(len(ps)), ps)
        a_.set(title=title)
        for i, p in enumerate(ps):
            a_.text(i, pol[p][key], f"{pol[p][key]:.1f}" if key != "profit_after_switch_penalty" else f"{pol[p][key] / 1000:.1f}k",
                    ha="center", va="bottom", fontsize=8)
    fr = m["frontier_shelf_life_3"]
    a_ = ax[1, 1]
    for key, c, lab in (("b_normal", "#fde725", "point + normal safety stock"), ("c_sorted", "#35b779", "LightGBM quantiles"),
                        ("d_conf", "#31688e", "conformal quantiles")):
        a_.plot([r["waste_pct"] for r in fr[key]], [r["fill_rate_pct"] for r in fr[key]], marker="o", ms=4, color=c, label=lab)
    for p, c in (("a", "#999999"), ("d", "#440154")):
        a_.plot([pol[p]["waste_pct"]], [pol[p]["fill_rate_pct"]], "s", color=c, ms=9, mec="k", label=f"policy {p}")
    a_.set(title="Frontier: order-up-to level 0.3 to 0.98", xlabel="waste, % of units purchased", ylabel="fill rate, %")
    a_.legend(frameon=False, fontsize=8)
    fig.tight_layout()
    fig.savefig(out / "policies.png", dpi=130)

    sens = m["sensitivity_margin_x_shelf_life"]
    ms = sorted({s["margin"] for s in sens})
    ns = sorted({s["shelf_life"] for s in sens})
    fig, ax = plt.subplots(1, 3, figsize=(15, 4.2))
    for a_, (title, fn) in zip(ax, [
        ("Profit after penalty, d vs a, %", lambda s: s["d"]["profit_after_switch_penalty"] / s["a"]["profit_after_switch_penalty"] * 100 - 100),
        ("Profit after penalty, (d - b) as % of d", lambda s: (s["d"]["profit_after_switch_penalty"] - s["b"]["profit_after_switch_penalty"]) / s["d"]["profit_after_switch_penalty"] * 100),
        ("Waste, d minus b, points", lambda s: s["d"]["waste_pct"] - s["b"]["waste_pct"])]):
        grid = np.array([[fn(next(s for s in sens if s["margin"] == mg and s["shelf_life"] == n)) for n in ns] for mg in ms])
        a_.imshow(grid, cmap="viridis", aspect="auto")
        a_.set_xticks(range(len(ns)), ns)
        a_.set_yticks(range(len(ms)), [f"{int(x * 100)}%" for x in ms])
        a_.set(title=title, xlabel="shelf life, days", ylabel="gross margin")
        for i in range(len(ms)):
            for j in range(len(ns)):
                a_.text(j, i, f"{grid[i, j]:.1f}", ha="center", va="center", color="w", fontsize=9)
    fig.tight_layout()
    fig.savefig(out / "sensitivity.png", dpi=130)


if __name__ == "__main__":
    main()
