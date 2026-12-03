# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8", "lightgbm>=4.3", "scikit-learn>=1.4"]
# ///
"""Rolling-origin backtest of probabilistic daily demand forecasts.

Models (all scored on the same rows, against recovered demand and against
clean in-stock days):
  ma7_sales     7-day mean of observed (censored) sales + empirical residual quantiles. The common practice.
  ma7_rec       the same on recovered demand
  snaive_rec    same weekday last week on recovered demand + empirical residual quantiles
  lgbm_sales    LightGBM quantile regression trained on observed sales (shows what censoring costs)
  lgbm_raw      LightGBM quantile regression on recovered demand, one model per level (can cross)
  lgbm_sorted   the same after monotone rearrangement (sorting)
  lgbm_conf     the same after split-conformal recalibration on the 14 days before each block

The model is refit every 7 days on data known at that time; recalibration uses
the 14 days just before the block, which the model has not been fitted on.
Writes data/forecast_h{h}.npz for simulate.py and results/forecast/metrics.json.

    uv run scripts/forecast.py --h 1
    uv run scripts/forecast.py --h 2 --no-figures
"""
import argparse
import json
import sys
from pathlib import Path

import lightgbm as lgb
import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, str(Path(__file__).parent))
from fresh_core import (TAUS, bias, conformalize, coverage, crossing_rate, crps_from_quantiles,  # noqa: E402
                        level_hit_rate, pinball, rearrange, wape)

FIRST_ORIGIN = 14      # need two weeks of history for features
BLOCK0 = 47            # first refit block; origins 47..53 are warm-up for the replay, not scored
SCORE_FROM = 54        # first scored origin (target day 55)
BLOCK = 7
CAL_DAYS = 14
LGB = dict(n_estimators=150, learning_rate=0.05, num_leaves=15, min_child_samples=40,
           subsample=0.8, subsample_freq=1, colsample_bytree=0.8, verbose=-1, n_jobs=2)


def load(data_dir):
    d = pd.read_parquet(Path(data_dir) / "demand.parquet")
    D = d.day.max() + 1
    S = d.series_id.max() + 1
    g = lambda c: d.pivot(index="series_id", columns="day", values=c).values  # noqa: E731
    return {
        "rec": g("demand"), "obs": g("sales"), "disc": g("discount"), "hol": g("holiday_flag"),
        "act": g("activity_flag"), "oos": g("stock_hour6_22_cnt"),
        "cat": d.groupby("series_id").first_category_id.first().values, "S": S, "D": D,
    }


def hsum(x, o, h):
    return x[:, o + 1:o + 1 + h].sum(1)


def features(X, A, origins, h):
    """Feature matrix, scale and target for each (origin, series). Rows are origin-major."""
    S = X.shape[0]
    F, SC, Y, OR = [], [], [], []
    for o in origins:
        w = X[:, max(0, o - 27):o + 1]
        scale = np.maximum(w.mean(1), 0.02)
        lags = np.stack([X[:, o - j] for j in range(7)], 1) / scale[:, None]
        m7 = X[:, o - 6:o + 1].mean(1) / scale
        m14 = X[:, o - 13:o + 1].mean(1) / scale
        sd14 = X[:, o - 13:o + 1].std(1) / scale
        sn = np.stack([X[:, o + k - 7] for k in range(1, h + 1)], 1).mean(1) / scale
        tgt = slice(o + 1, o + 1 + h)
        cal = np.column_stack([
            np.full(S, (o + 1) % 7), A["disc"][:, tgt].mean(1), A["hol"][:, tgt].mean(1),
            A["act"][:, tgt].mean(1), np.log(scale), A["cat"],
        ])
        F.append(np.column_stack([lags, m7, m14, sd14, sn, cal]))
        SC.append(scale)
        OR.append(np.full(S, o))
        if o + h < X.shape[1]:
            Y.append(hsum(X, o, h))
        else:
            Y.append(np.full(S, np.nan))
    return np.vstack(F), np.concatenate(SC), np.concatenate(Y), np.concatenate(OR)


def fit_predict_quantiles(Ftr, ytr, Fte_list):
    """One LightGBM model per level. Returns a list of (N_i, K) arrays, one per matrix in Fte_list."""
    outs = [np.zeros((len(f), len(TAUS))) for f in Fte_list]
    for j, tau in enumerate(TAUS):
        m = lgb.LGBMRegressor(objective="quantile", alpha=float(tau), **LGB).fit(Ftr, ytr)
        for o, f in zip(outs, Fte_list):
            o[:, j] = m.predict(f)
    return outs


def empirical_quantile_baseline(X_feat, X_target, origins, h, kind):
    """Point forecast from X_feat + residual quantiles of the last 28 errors against X_target."""
    S, D = X_feat.shape

    def point(o):
        if kind == "ma7":
            return X_feat[:, o - 6:o + 1].mean(1) * h
        return np.stack([X_feat[:, o + k - 7] for k in range(1, h + 1)], 1).sum(1)

    pts = {o: point(o) for o in range(8, D - 1)}
    ys = {o: hsum(X_target, o, h) for o in range(8, D - h)}
    out = []
    for o in origins:
        ts = [t for t in range(max(8, o - h - 27), o - h + 1)]
        res = np.stack([ys[t] - pts[t] for t in ts], 1)            # (S, n)
        qs = np.quantile(res, TAUS, axis=1).T                      # (S, K)
        out.append(np.maximum(pts[o][:, None] + qs, 0.0))
    return np.vstack(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/forecast")
    ap.add_argument("--h", type=int, default=1, help="horizon in days (sum of the next h days)")
    ap.add_argument("--no-figures", action="store_true")
    ap.add_argument("--skip-sales-model", action="store_true", help="skip the censored-sales LightGBM (only needed for the h=1 comparison)")
    a = ap.parse_args()
    h = a.h
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    A = load(a.data_dir)
    S, D = A["S"], A["D"]
    last = D - 1 - h
    origins = list(range(BLOCK0, last + 1))

    # Features for every origin we may need (training rows + prediction rows)
    all_o = list(range(FIRST_ORIGIN, last + 1))
    Fr, SCr, Yr, ORr = features(A["rec"], A, all_o, h)
    Fs, SCs, Ys, _ = features(A["obs"], A, all_o, h)
    n_o = len(all_o)
    idx = lambda lo, hi: np.where((ORr >= lo) & (ORr <= hi))[0]  # noqa: E731

    keys = ["lgbm_raw", "lgbm_conf", "lgbm_sales"]
    pred = {k: np.zeros((len(origins) * S, len(TAUS))) for k in keys}
    mean = np.zeros(len(origins) * S)
    sigma = np.zeros(len(origins) * S)
    scale_out = np.zeros(len(origins) * S)
    block_id = np.zeros(len(origins) * S, int)

    for b in range(BLOCK0, last + 1, BLOCK):
        hi_o = min(b + BLOCK - 1, last)
        te = idx(b, hi_o)
        tr = idx(FIRST_ORIGIN, b - CAL_DAYS - h)            # targets finished before the calibration window
        ca = idx(b - CAL_DAYS - h + 1, b - h)               # targets finished by day b, not used for fitting
        sc_te, sc_ca, sc_tr = SCr[te] * h, SCr[ca] * h, SCr[tr] * h

        q_ca, q_te = fit_predict_quantiles(Fr[tr], Yr[tr] / sc_tr, [Fr[ca], Fr[te]])
        q_ca, q_te = q_ca * sc_ca[:, None], q_te * sc_te[:, None]
        conf = conformalize(rearrange(q_te), sc_te, rearrange(q_ca), Yr[ca], sc_ca)

        if a.skip_sales_model:
            qs_te = q_te
        else:
            (qs_te,) = fit_predict_quantiles(Fs[idx(FIRST_ORIGIN, b - h)], Ys[idx(FIRST_ORIGIN, b - h)] / (SCs[idx(FIRST_ORIGIN, b - h)] * h), [Fs[te]])
            qs_te = qs_te * (SCs[te] * h)[:, None]

        mm = lgb.LGBMRegressor(objective="regression", **LGB).fit(Fr[tr], Yr[tr] / sc_tr)
        m_te, m_ca = mm.predict(Fr[te]) * sc_te, mm.predict(Fr[ca]) * sc_ca
        res = ((Yr[ca] - m_ca) / sc_ca).reshape(-1, S)       # (n_cal_origins, S) scaled residuals
        sig_rel = np.maximum(np.sqrt((res ** 2).mean(0)), 0.1)
        sg = np.tile(sig_rel, len(te) // S) * sc_te

        rows = slice((b - BLOCK0) * S, (hi_o - BLOCK0 + 1) * S)
        pred["lgbm_raw"][rows] = np.maximum(q_te, 0.0)
        pred["lgbm_conf"][rows] = conf
        pred["lgbm_sales"][rows] = np.maximum(rearrange(qs_te), 0.0)
        mean[rows], sigma[rows], scale_out[rows] = np.maximum(m_te, 0.0), sg, sc_te
        block_id[rows] = b
        print(f"block {b}-{hi_o}: train rows {len(tr)}, cal rows {len(ca)}", flush=True)

    pred["lgbm_sorted"] = rearrange(pred["lgbm_raw"])
    pred["ma7_sales"] = empirical_quantile_baseline(A["obs"], A["obs"], origins, h, "ma7")
    pred["ma7_rec"] = empirical_quantile_baseline(A["rec"], A["rec"], origins, h, "ma7")
    pred["snaive_rec"] = empirical_quantile_baseline(A["rec"], A["rec"], origins, h, "snaive")

    # truth
    org = np.repeat(origins, S)
    sid = np.tile(np.arange(S), len(origins))
    y = np.concatenate([hsum(A["rec"], o, h) for o in origins])
    y_obs = np.concatenate([hsum(A["obs"], o, h) for o in origins])
    clean = np.concatenate([(A["oos"][:, o + 1:o + 1 + h] == 0).all(1) for o in origins])
    np.savez_compressed(Path(a.data_dir) / f"forecast_h{h}.npz", sid=sid, origin=org, y=y, y_obs=y_obs, clean=clean,
                        scale=scale_out, mean=mean, sigma=sigma, block=block_id, taus=TAUS,
                        **{f"Q_{k}": v for k, v in pred.items()})

    # ------------------------------------------------------------ metrics
    scored = org >= SCORE_FROM
    names = ["ma7_sales", "ma7_rec", "snaive_rec", "lgbm_sales", "lgbm_raw", "lgbm_sorted", "lgbm_conf"]
    if a.skip_sales_model:
        names.remove("lgbm_sales")

    def evaluate(mask):
        res = {}
        for n in names:
            q = pred[n][mask]
            yy = y[mask]
            res[n] = {
                "wape_p50": wape(yy, q[:, 9]), "bias_p50": bias(yy, q[:, 9]),
                "pinball_scaled": float(pinball(yy, q).mean() / yy.mean()),
                "crps_scaled": float(crps_from_quantiles(yy, q).sum() / yy.sum()),
                "coverage_80": coverage(yy, q, 0.10, 0.90), "coverage_90": coverage(yy, q, 0.05, 0.95),
                "hit_rate_p90": float(level_hit_rate(yy, q)[17]),
            }
        res["lgbm_mean_L2"] = {"wape": wape(y[mask], mean[mask]), "bias": bias(y[mask], mean[mask])}
        return res

    m = {
        "horizon_days": h, "n_series": int(S), "scored_origins": [SCORE_FROM, int(last)], "n_scored_rows": int(scored.sum()),
        "refit_every_days": BLOCK, "calibration_days": CAL_DAYS, "levels": TAUS.tolist(),
        "target": "sum of recovered demand over the next h days (uncensor.py)",
        "all_days": evaluate(scored),
        "clean_days_only": {**evaluate(scored & clean), "n_rows": int((scored & clean).sum())},
    }
    raw = pred["lgbm_raw"][scored]
    inv = np.maximum(-np.diff(raw, axis=1), 0).sum(1)
    m["quantile_crossing"] = {
        "rows_with_any_crossing_share": crossing_rate(raw),
        "rows_q05_above_q95_share": float(np.mean(raw[:, 0] > raw[:, -1])),
        "mean_total_inversion_share_of_forecast_median": float(inv.sum() / np.maximum(raw[:, 9], 1e-9).sum()),
        "after_sorting": crossing_rate(rearrange(raw)),
    }
    vol = pd.qcut(scale_out[scored], 3, labels=["low", "mid", "high"])
    m["coverage_80_by_volume_tercile"] = {
        n: {str(t): coverage(y[scored][vol == t], pred[n][scored][vol == t], 0.1, 0.9) for t in ["low", "mid", "high"]}
        for n in ["lgbm_sorted", "lgbm_conf", "ma7_rec"]}
    (out / f"metrics_h{h}.json" if h != 1 else out / "metrics.json").write_text(json.dumps(m, indent=2))
    print(json.dumps({k: m[k] for k in ("all_days", "quantile_crossing")}, indent=1))

    if a.no_figures:
        return
    fig, ax = plt.subplots(1, 3, figsize=(17, 4.8))
    cols = {"ma7_sales": "#999999", "ma7_rec": "#fde725", "snaive_rec": "#b5de2b", "lgbm_sales": "#6ece58",
            "lgbm_sorted": "#31688e", "lgbm_conf": "#440154"}
    for n, c in cols.items():
        ax[0].plot(TAUS, level_hit_rate(y[scored], pred[n][scored]), marker="o", ms=3, color=c, label=n)
    ax[0].plot([0, 1], [0, 1], "k--", lw=0.8)
    ax[0].set(title="Calibration: share of outcomes below each quantile", xlabel="quantile level", ylabel="observed share")
    ax[0].legend(frameon=False, fontsize=8)
    ns = list(cols)
    ax[1].bar(range(len(ns)), [m["all_days"][n]["crps_scaled"] * 100 for n in ns], color=[cols[n] for n in ns])
    ax[1].set_xticks(range(len(ns)), ns, rotation=35, ha="right")
    ax[1].set(title="CRPS (approx. from 19 quantiles), % of mean demand", ylabel="%")
    # a crossing example
    cr_idx = np.where(scored)[0][np.argmax(inv)]
    ax[2].plot(TAUS, pred["lgbm_raw"][cr_idx], marker="o", color="#d62728", label="raw, one model per level")
    ax[2].plot(TAUS, pred["lgbm_sorted"][cr_idx], color="#31688e", label="after sorting")
    ax[2].axhline(y[cr_idx], color="k", ls=":", label="outcome")
    ax[2].set(title="Worst quantile crossing in the backtest", xlabel="quantile level", ylabel="units / 10")
    ax[2].legend(frameon=False)
    fig.tight_layout()
    fig.savefig(out / "forecast.png", dpi=130)


if __name__ == "__main__":
    main()
