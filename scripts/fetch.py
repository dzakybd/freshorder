# /// script
# requires-python = ">=3.10"
# dependencies = ["huggingface_hub>=0.24", "pyarrow>=15", "pandas>=2", "numpy>=1.26"]
# ///
"""Download FreshRetailNet-50K from Hugging Face and cache a small subset.

The subset is every SKU in the N largest stores (by SKU count) of one city,
train + eval splits joined into one 97-day daily table with the hourly columns
kept. Nothing is downloaded with curl or wget: only huggingface_hub.

    uv run scripts/fetch.py --city 0 --n-stores 4
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from huggingface_hub import HfApi, hf_hub_download

REPO = "Dingdong-Inc/FreshRetailNet-50K"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--city", type=int, default=0)
    ap.add_argument("--n-stores", type=int, default=4)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/fetch")
    a = ap.parse_args()
    data, out = Path(a.data_dir), Path(a.out)
    data.mkdir(exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)

    info = HfApi().dataset_info(REPO)
    card = {
        "dataset": REPO,
        "revision": info.sha,
        "license": info.card_data.license if info.card_data else None,
        "paper": "arXiv:2505.16319",
        "card_facts": {
            "series": 50000, "stores": 898, "cities": 18, "skus": 865,
            "train_rows": 4_500_000, "eval_rows": 350_000,
            "note": "sale_amount is globally normalised by an unpublished coefficient",
        },
    }
    print("Dataset card:", json.dumps(card, indent=1))

    paths = [hf_hub_download(REPO, f"data/{s}.parquet", repo_type="dataset", local_dir=data / "hf")
             for s in ("train", "eval")]
    keys = pq.read_table(paths[0], columns=["city_id", "store_id", "product_id"]).to_pandas()
    k = keys[keys.city_id == a.city].drop_duplicates()
    stores = k.groupby("store_id").size().sort_values(ascending=False).head(a.n_stores).index.tolist()
    frames = [pq.read_table(p, filters=[("store_id", "in", stores)]).to_pandas() for p in paths]
    df = pd.concat(frames, ignore_index=True)
    df["dt"] = pd.to_datetime(df["dt"])
    dates = np.sort(df["dt"].unique())
    df["day"] = np.searchsorted(dates, df["dt"].values)
    df["series_id"] = df.groupby(["store_id", "product_id"]).ngroup()
    df["hours_sale"] = df["hours_sale"].map(lambda x: np.asarray(x, dtype="float32"))
    df["hours_stock_status"] = df["hours_stock_status"].map(lambda x: np.asarray(x, dtype="int8"))
    df = df.sort_values(["series_id", "day"]).reset_index(drop=True)
    df.to_parquet(data / "subset.parquet", index=False)

    n_days = df.groupby("series_id").size()
    metrics = {
        **card,
        "subset": {
            "city_id": a.city, "store_ids": [int(s) for s in stores],
            "n_series": int(df.series_id.nunique()), "n_rows": int(len(df)),
            "skus_per_store": {str(int(s)): int(v) for s, v in df.groupby("store_id").product_id.nunique().items()},
            "first_date": str(pd.Timestamp(dates[0]).date()), "last_date": str(pd.Timestamp(dates[-1]).date()),
            "n_days": int(len(dates)), "days_per_series_min": int(n_days.min()), "days_per_series_max": int(n_days.max()),
            "train_days": 90, "eval_days": 7,
        },
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(json.dumps(metrics["subset"], indent=1))


if __name__ == "__main__":
    main()
