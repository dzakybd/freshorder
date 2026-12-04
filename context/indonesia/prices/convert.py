"""Raw PIHPS JSON + WFP HDX CSV -> long-format CSVs."""

import csv
import glob
import json
import os
import re
import sys
from datetime import datetime

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
SLUG = {
    "Beras Kualitas Medium I": "rice_medium_i",
    "Daging Ayam Ras Segar": "chicken_broiler",
    "Telur Ayam Ras Segar": "egg_broiler",
    "Bawang Merah Ukuran Sedang": "shallot_medium",
    "Cabai Merah Besar": "chili_red_large",
    "Cabai Merah Keriting": "chili_red_curly",
    "Cabai Rawit Hijau": "chili_birdseye_green",
    "Cabai Rawit Merah": "chili_birdseye_red",
}
rows = []
for fn in sorted(glob.glob(f"{RAW}/pihps/*.json")):
    d = json.load(open(fn))
    reg = d["_region"]
    for r in d["data"]:
        if r["level"] != 2:
            continue
        name = r["name"].strip()
        if name not in SLUG:
            continue
        for k, v in r.items():
            if not re.match(r"\d\d/\d\d/\d{4}$", k):
                continue
            v = str(v).strip()
            if v in ("-", "", "0"):
                continue
            rows.append(
                (
                    datetime.strptime(k, "%d/%m/%Y").date().isoformat(),
                    SLUG[name],
                    reg,
                    int(v.replace(",", "")),
                    "Bank Indonesia PIHPS Nasional, traditional markets",
                )
            )
rows.sort(key=lambda x: (x[1], x[2], x[0]))
with open(f"{OUT}/pihps_daily_2021_2026.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["date", "commodity", "region", "price_idr_per_kg", "source"])
    w.writerows(rows)
print("pihps rows", len(rows))
# WFP monthly, province-level median of market prices for matching commodities, 2016+
import pandas as pd

df = pd.read_csv(f"{RAW}/hdx/wfp_food_prices_idn.csv", skiprows=[1])
keep = {
    "Chili (red, curly)": "chili_red_curly",
    "Chili (red, large)": "chili_red_large",
    "Onions (shallot, medium)": "shallot_medium",
    "Rice (medium quality)": "rice_medium",
    "Meat (chicken)": "chicken",
    "Eggs": "egg",
}
df = df[df.commodity.isin(keep) & (df.unit == "KG") & (df.pricetype == "Retail")].copy()
df["commodity"] = df.commodity.map(keep)
nat = df.groupby(["date", "commodity"]).price.median().reset_index().assign(admin1="Indonesia (national, median of markets)")
prov = df.groupby(["date", "commodity", "admin1"]).price.median().reset_index()
out = pd.concat([nat, prov]).rename(columns={"admin1": "region", "price": "price_idr_per_kg"})
out["source"] = "WFP VAM via HDX (wfp-food-prices-for-indonesia), median of market prices"
out["price_idr_per_kg"] = out.price_idr_per_kg.round(0).astype(int)
out = out[["date", "commodity", "region", "price_idr_per_kg", "source"]].sort_values(["commodity", "region", "date"])
out.to_csv(f"{OUT}/wfp_monthly_2007_2026.csv", index=False)
print("wfp rows", len(out), out.date.min(), out.date.max(), out.region.nunique())
