# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8"]
# ///
"""Recover latent daily demand on stockout days.

Method (in-stock-hour share scaling): learn each series' hourly sales profile
from fully-in-stock days of the first TRAIN_DAYS days (shrunk toward the pooled
profile), then divide each day's observed sales by the share of the profile that
fell in hours that were in stock. Observed sales are a lower bound, so the
estimate never goes below them, and the multiplier is capped.

The method is checked with a semi-synthetic test that has ground truth: take
fully-in-stock days after TRAIN_DAYS, blank out the hours of a real stockout
mask taken from another series-day, and see how well each method recovers the
untouched daily total.

    uv run scripts/uncensor.py
"""
import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

TRAIN_DAYS = 45      # profile is learned here only (no look-ahead into the backtest period)
SHRINK_K = 10.0      # pseudo-days of the pooled profile mixed into each series profile
MIN_SHARE = 0.25     # cap the multiplier at 1 / MIN_SHARE = 4x
STORE_HOURS = np.zeros(24, bool)
STORE_HOURS[6:22] = True  # the dataset's stock count covers 06:00-22:00


def censor_mask(S):
    """True where an hour is censored: flagged out of stock inside store hours."""
    return (S == 1) & STORE_HOURS[None, :]


def learn_profiles(H, S, day, sid, n_series):
    clean = (~censor_mask(S).any(1)) & (day < TRAIN_DAYS) & (H.sum(1) > 0)
    share = np.zeros_like(H, dtype=float)
    share[clean] = H[clean] / H[clean].sum(1, keepdims=True)
    pooled = share[clean].mean(0)
    sums = np.zeros((n_series, 24))
    cnt = np.zeros(n_series)
    np.add.at(sums, sid[clean], share[clean])
    np.add.at(cnt, sid[clean], 1)
    own = np.divide(sums, cnt[:, None], out=np.zeros_like(sums), where=cnt[:, None] > 0)
    prof = (cnt[:, None] * own + SHRINK_K * pooled[None, :]) / (cnt[:, None] + SHRINK_K)
    return prof / prof.sum(1, keepdims=True), pooled / pooled.sum(), cnt


def recover(obs, S, prof_rows, fallback):
    """obs: (N,), S: (N,24), prof_rows: (N,24) profile of each row's series."""
    inmask = ~censor_mask(S)
    share = (prof_rows * inmask).sum(1)
    est = obs / np.maximum(share, MIN_SHARE)
    est = np.where(share < MIN_SHARE, np.maximum(est, fallback), est)
    return np.maximum(est, obs), share


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/uncensor")
    ap.add_argument("--seeds", type=int, default=5)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    df = pd.read_parquet(Path(a.data_dir) / "subset.parquet")
    H = np.vstack(df.hours_sale.values).astype(float)
    S = np.vstack(df.hours_stock_status.values)
    day, sid = df.day.values, df.series_id.values
    n_series = sid.max() + 1
    obs = H.sum(1)

    prof, pooled, ncl = learn_profiles(H, S, day, sid, n_series)
    # fallback for (almost) fully censored days: the series' mean on its clean training days
    clean = (~censor_mask(S).any(1)) & (day < TRAIN_DAYS)
    base = pd.Series(obs[clean]).groupby(sid[clean]).mean().reindex(range(n_series))
    base = base.fillna(pd.Series(obs).groupby(sid).mean()).values
    fb = base[sid]

    est, share = recover(obs, S, prof[sid], fb)
    est_pool, _ = recover(obs, S, np.tile(pooled, (len(df), 1)), fb)

    # ---------------- semi-synthetic check with ground truth
    rng = np.random.default_rng(0)
    cm = censor_mask(S)
    masks = cm[cm.any(1)]                                # real stockout masks (N_m, 24)
    test_rows = np.where((~cm.any(1)) & (day >= TRAIN_DAYS) & (obs > 0))[0]
    rows = []
    for _ in range(a.seeds):
        mk = masks[rng.integers(0, len(masks), len(test_rows))]
        Hc = H[test_rows] * (~mk)
        Sc = np.where(mk, 1, 0)
        o = Hc.sum(1)
        truth = obs[test_rows]
        e_prof, sh = recover(o, Sc, prof[sid[test_rows]], fb[test_rows])
        e_pool, _ = recover(o, Sc, np.tile(pooled, (len(test_rows), 1)), fb[test_rows])
        rows.append(pd.DataFrame({"truth": truth, "naive": o, "series_profile": e_prof,
                                  "pooled_profile": e_pool, "share": sh}))
    syn = pd.concat(rows, ignore_index=True)
    syn["bucket"] = pd.cut(syn.share, [-0.01, 0.25, 0.5, 0.75, 0.999, 1.01],
                           labels=["<0.25", "0.25-0.5", "0.5-0.75", "0.75-1 (some)", "1 (none)"])

    def score(g):
        t = g.truth.sum()
        return {m: {"wape": float(np.abs(g[m] - g.truth).sum() / t),
                    "bias": float((g[m].sum() - t) / t)} for m in ("naive", "pooled_profile", "series_profile")}

    cens = syn[syn.share < 0.999]
    m = {
        "method": {"train_days_for_profile": TRAIN_DAYS, "shrink_k": SHRINK_K, "min_share": MIN_SHARE,
                   "clean_training_days_per_series_median": float(np.median(ncl))},
        "synthetic_check": {
            "what": "fully-in-stock days after the profile window, with a real stockout mask from another series-day blanked out",
            "n_cases": int(len(syn)), "n_censored_cases": int(len(cens)), "seeds": a.seeds,
            "censored_cases": score(cens),
            "by_in_stock_share": {str(k): {**score(g), "n": int(len(g))} for k, g in cens.groupby("bucket", observed=True)},
        },
    }
    d = df[["series_id", "store_id", "product_id", "day", "dt", "discount", "holiday_flag", "activity_flag",
            "first_category_id", "stock_hour6_22_cnt", "avg_temperature", "precpt"]].copy()
    d["sales"] = obs
    d["demand"] = est
    d["demand_pooled"] = est_pool
    d["share_in"] = share
    d.to_parquet(Path(a.data_dir) / "demand.parquet", index=False)

    so = d.stock_hour6_22_cnt > 0
    m["real_data"] = {
        "total_sales_units": float(obs.sum() * 10),
        "total_recovered_units": float(est.sum() * 10),
        "uplift_total_pct": float((est.sum() / obs.sum() - 1) * 100),
        "uplift_on_stockout_days_pct": float((est[so].sum() / obs[so].sum() - 1) * 100),
        "stockout_days_share": float(so.mean()),
        "days_with_uplift_over_20pct_share": float(((est / np.maximum(obs, 1e-9) - 1) > 0.2).mean()),
        "low_confidence_days_share_in_stock_share_below_min": float((share < MIN_SHARE).mean()),
        "recovered_demand_p10_p50_p90_units_per_day": [float(x * 10) for x in np.quantile(est, [0.1, 0.5, 0.9])],
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2))
    print(json.dumps(m, indent=1))

    # ---------------- figure
    fig, ax = plt.subplots(1, 3, figsize=(16, 4.8))
    bk = list(m["synthetic_check"]["by_in_stock_share"].keys())
    x = np.arange(len(bk))
    for k, (name, col) in enumerate([("naive", "#fde725"), ("pooled_profile", "#35b779"), ("series_profile", "#31688e")]):
        ax[0].bar(x + (k - 1) * 0.27, [m["synthetic_check"]["by_in_stock_share"][b][name]["wape"] * 100 for b in bk],
                  0.27, label=name.replace("_", " "), color=col)
    ax[0].set_xticks(x, bk)
    ax[0].set(title="Synthetic stockouts: error of daily demand (WAPE)", xlabel="share of the day's sales profile that was in stock",
              ylabel="WAPE, %")
    ax[0].legend(frameon=False)
    for k, (name, col) in enumerate([("naive", "#fde725"), ("pooled_profile", "#35b779"), ("series_profile", "#31688e")]):
        ax[1].bar(x + (k - 1) * 0.27, [m["synthetic_check"]["by_in_stock_share"][b][name]["bias"] * 100 for b in bk], 0.27, color=col)
    ax[1].axhline(0, color="k", lw=0.8)
    ax[1].set_xticks(x, bk)
    ax[1].set(title="Synthetic stockouts: bias (negative = too low)", xlabel="in-stock share", ylabel="bias, %")
    # one series with many stockouts
    cnt = d[d.stock_hour6_22_cnt > 0].groupby("series_id").size()
    s0 = cnt[(cnt > 35) & (cnt < 60)].index[0] if ((cnt > 35) & (cnt < 60)).any() else cnt.idxmax()
    g = d[d.series_id == s0]
    ax[2].bar(g.day, g.stock_hour6_22_cnt * 5, color="#dddddd", label="out-of-stock hours (x5)")
    ax[2].plot(g.day, g.sales * 10, color="#fde725", lw=2, label="observed sales")
    ax[2].plot(g.day, g.demand * 10, color="#31688e", lw=2, label="recovered demand")
    ax[2].set(title=f"One series (id {int(s0)}): observed vs recovered", xlabel="day index", ylabel="units")
    ax[2].legend(frameon=False)
    fig.tight_layout()
    fig.savefig(out / "uncensor.png", dpi=130)


if __name__ == "__main__":
    main()
