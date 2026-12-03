# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8"]
# ///
"""Data-quality profile of the cached subset: gaps, zeros, stockouts, censoring,
intermittency (ADI / CV^2) and outliers. Writes metrics.json + audit.png.

    uv run scripts/audit.py
"""
import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ADI_CUT, CV2_CUT = 1.32, 0.49  # Syntetos-Boylan


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/audit")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    df = pd.read_parquet(Path(a.data_dir) / "subset.parquet")
    H = np.vstack(df.hours_sale.values)
    S = np.vstack(df.hours_stock_status.values)
    oos = df.stock_hour6_22_cnt.values  # out-of-stock hours between 06:00 and 22:00 (16 hours)
    y = df.sale_amount.values
    n_series = df.series_id.nunique()

    m = {"n_series": int(n_series), "n_rows": int(len(df))}

    # gaps and duplicates
    expected = df.day.max() + 1
    per = df.groupby("series_id").day.agg(["nunique", "min", "max"])
    m["gaps"] = {
        "days_expected": int(expected),
        "series_with_missing_days": int((per["nunique"] < expected).sum()),
        "duplicate_series_days": int(df.duplicated(["series_id", "day"]).sum()),
        "nan_cells": int(df[["sale_amount", "stock_hour6_22_cnt", "discount", "holiday_flag"]].isna().sum().sum()),
        "negative_sales": int((y < 0).sum()),
        "hourly_sum_mismatch_rows": int((np.abs(H.sum(1) - y) > 1e-6).sum()),
        "stock_count_mismatch_rows": int((S[:, 6:22].sum(1) != oos).sum()),
    }

    # zeros
    zero = y == 0
    m["zeros"] = {
        "zero_sale_days_share": float(zero.mean()),
        "zero_days_with_stockout_hours_share": float((zero & (oos > 0)).sum() / max(zero.sum(), 1)),
        "zero_days_fully_in_stock_share": float((zero & (oos == 0)).sum() / max(zero.sum(), 1)),
    }

    # stockout
    full_day = oos >= 16
    m["stockout"] = {
        "series_days_with_any_oos_hour_share": float((oos > 0).mean()),
        "oos_hours_share_of_6_22_hours": float(oos.mean() / 16.0),
        "series_days_oos_8h_or_more_share": float((oos >= 8).mean()),
        "series_days_oos_all_16h_share": float(full_day.mean()),
        "series_with_any_full_day_oos_share": float(df[full_day].series_id.nunique() / n_series),
        "median_series_oos_day_share": float(df.assign(o=oos > 0).groupby("series_id").o.mean().median()),
        "p90_series_oos_day_share": float(df.assign(o=oos > 0).groupby("series_id").o.mean().quantile(0.9)),
    }

    # censoring
    in_oos_hours = float((H * S).sum() / H.sum())
    m["censoring"] = {
        "sales_recorded_in_oos_flagged_hours_share": in_oos_hours,
        "share_of_sales_on_days_with_any_oos": float(y[oos > 0].sum() / y.sum()),
        "mean_sale_oos_days_vs_clean_days": float(y[oos > 0].mean() / y[oos == 0].mean()),
        "note": "stockout days do not sell less on average: busy days run out sooner, so a stockout flags high demand while hiding part of it",
    }

    # intermittency on observed sales
    g = df.groupby("series_id").sale_amount
    nz = g.apply(lambda s: (s > 0).sum())
    adi = g.size() / nz.replace(0, np.nan)
    pos_cv2 = df[df.sale_amount > 0].groupby("series_id").sale_amount.agg(lambda s: (s.std(ddof=0) / s.mean()) ** 2)
    cv2 = pos_cv2.reindex(adi.index)
    cls = np.where(adi.isna(), "no sales",
                   np.where(adi < ADI_CUT, np.where(cv2 < CV2_CUT, "smooth", "erratic"),
                            np.where(cv2 < CV2_CUT, "intermittent", "lumpy")))
    m["intermittency"] = {
        "adi_cut": ADI_CUT, "cv2_cut": CV2_CUT,
        "classes": {k: int(v) for k, v in pd.Series(cls).value_counts().items()},
        "median_adi": float(adi.median()),
        "mean_daily_sales_units_p10_p50_p90": [float(x * 10) for x in g.mean().quantile([0.1, 0.5, 0.9])],
        "series_with_mean_below_0_3": int((g.mean() < 0.3).sum()),
    }

    # outliers: robust z on observed daily sales
    med = df.groupby("series_id").sale_amount.transform("median")
    mad = df.groupby("series_id").sale_amount.transform(lambda s: np.median(np.abs(s - s.median())))
    z = (y - med) / (1.4826 * mad.clip(lower=0.05))
    m["outliers"] = {
        "robust_z_gt_5_share": float((z > 5).mean()),
        "robust_z_gt_5_rows": int((z > 5).sum()),
        "max_day_over_series_median": float((y / med.clip(lower=0.05)).max()),
        "discount_zero_rows": int((df.discount == 0).sum()),
        "discount_range": [float(df.discount.min()), float(df.discount.max())],
        "note": "outliers are kept: promotions and holidays are real demand",
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2))
    print(json.dumps(m, indent=1))

    fig, ax = plt.subplots(2, 2, figsize=(11, 8))
    ax[0, 0].hist(oos, bins=np.arange(-0.5, 17.5, 1), color="#35b779")
    ax[0, 0].set(title="Out-of-stock hours per series-day (06-22)", xlabel="hours", ylabel="series-days")
    ax[0, 1].bar(range(24), S.mean(0), color="#31688e")
    ax[0, 1].set(title="Share of series-days flagged out of stock, by hour", xlabel="hour of day", ylim=(0, 0.6))
    ok = adi.notna()
    ax[1, 0].scatter(adi[ok], cv2[ok], s=8, alpha=0.5, color="#440154")
    ax[1, 0].axvline(ADI_CUT, color="grey", lw=1)
    ax[1, 0].axhline(CV2_CUT, color="grey", lw=1)
    ax[1, 0].set(title="Intermittency of observed sales", xlabel="ADI", ylabel="CV$^2$ of non-zero sales")
    daily = df.groupby("day").agg(sales=("sale_amount", "sum"), so=("stock_hour6_22_cnt", lambda s: (s > 0).mean()))
    ax[1, 1].plot(daily.index, daily.sales * 10, color="#31688e", label="observed units sold")
    ax2 = ax[1, 1].twinx()
    ax2.plot(daily.index, daily.so, color="#fde725", label="share with stockout")
    ax[1, 1].set(title="Daily total and stockout share", xlabel="day index", ylabel="units")
    ax2.set_ylim(0, 1)
    fig.tight_layout()
    fig.savefig(out / "audit.png", dpi=130)


if __name__ == "__main__":
    main()
