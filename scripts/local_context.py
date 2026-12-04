# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8", "httpx>=0.27"]
# ///
"""Local context for the data's real origin: the 2024 China calendar and which city city 0 is.

FreshRetailNet-50K comes from Dingdong Maicai, an online grocer headquartered in Shanghai
(context/local/sources.json). Cities are anonymised, so this script brings the local context in
from cited sources and checks it against the data.

Part 1, holiday_flag against the official calendar
  context/local/calendar_cn_2024.csv holds the State Council 2024 holiday notice (public holidays
  and make-up working days, 调休) plus dated commerce and school events, each with a source id.
  Every day of 2024-03-28..2024-07-02 gets an official type (workday, weekend, public_holiday,
  makeup_workday); a day is officially "off" if it is a weekend or public holiday and not a
  make-up working day. The dataset's holiday_flag is compared with that, day by day.

Part 2, demand on make-up working days and named holidays
  The baseline approach of context_effects.py, with a stricter mask: each series-day's recovered
  demand is divided by the mean demand of the same series on promotion-free *normal weekdays*
  within 7 days either side (the day itself excluded). A day's index is sum(demand) / sum(baseline)
  over its promotion-free series. Normal weekdays then sit near 1.0 and weekends, holidays and
  make-up days are read against them. CIs: bootstrap over series (item sampling) and, for classes
  with many days, 7-day blocks of days. Make-up days are single days, so each is also placed in the
  distribution of normal days with the same weekday. Robustness: observed sales on in-stock
  series-days only.

Part 3, which city is city 0
  Candidate cities are the ones cited as Dingdong operating cities, plus four cities it is cited as
  having left (controls). Their coordinates come from the Open-Meteo geocoding API and their daily
  weather for the period from the Open-Meteo archive API (CC BY 4.0), cached in
  context/local/weather/. Each dataset city's daily weather (mean over its stores) is correlated
  with each candidate: temperature anomaly (vs a centred 15-day mean, so the shared seasonal
  warming does not dominate), precipitation (Spearman, since units may differ) and humidity
  anomaly. Score = mean of the three. Separation: share of 7-day block bootstraps of days in which
  the top candidate keeps first place.

    uv run scripts/local_context.py            # uses the weather cache, fetches what is missing
    uv run scripts/local_context.py --refetch  # re-download weather and coordinates
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

START, END = "2024-03-28", "2024-07-02"
CTX = Path("context/local")
WIN, MIN_BASE_DAYS, BLOCK_DAYS = 7, 4, 7
ANOM_WIN = 7  # temperature / humidity anomaly vs the centred 15-day mean
SEPARATED = 0.95  # bootstrap share needed to name a city
DAY_TYPES = ["workday", "weekend", "public_holiday", "makeup_workday"]

# (label, geocoding name, province, role, source ids). Roles: "operating" are cited as Dingdong cities;
# "exited" are cited as cities Dingdong left before 2024 (controls).
CANDIDATES = [
    ("Shanghai", "Shanghai", "Shanghai", "operating", ["dingdong_campus_2025", "dingdong_20f_fy2023"]),
    ("Beijing", "Beijing", "Beijing", "operating", ["dingdong_campus_2025"]),
    ("Shenzhen", "Shenzhen", "Guangdong", "operating", ["dingdong_campus_2025"]),
    ("Guangzhou", "Guangzhou", "Guangdong", "operating", ["dingdong_campus_2025"]),
    ("Hangzhou", "Hangzhou", "Zhejiang", "operating", ["kr_asia_dingdong"]),
    ("Nanjing", "Nanjing", "Jiangsu", "operating", ["kr_asia_dingdong"]),
    ("Suzhou", "Suzhou", "Jiangsu", "operating", ["kr_asia_dingdong", "canyin88_dingdong_wuxi"]),
    ("Shaoxing", "Shaoxing", "Zhejiang", "operating", ["kr_asia_dingdong"]),
    ("Wenzhou", "Wenzhou", "Zhejiang", "operating", ["kr_asia_dingdong"]),
    ("Huzhou", "Huzhou", "Zhejiang", "operating", ["kr_asia_dingdong"]),
    ("Taizhou (Zhejiang)", "Taizhou", "Zhejiang", "operating", ["kr_asia_dingdong"]),
    ("Taizhou (Jiangsu)", "Taizhou", "Jiangsu", "operating", ["kr_asia_dingdong"]),
    ("Wuxi", "Wuxi", "Jiangsu", "operating", ["canyin88_dingdong_wuxi"]),
    ("Changzhou", "Changzhou", "Jiangsu", "operating", ["canyin88_dingdong_wuxi"]),
    ("Nantong", "Nantong", "Jiangsu", "operating", ["canyin88_dingdong_wuxi"]),
    ("Tianjin", "Tianjin", "Tianjin", "exited", ["kr_asia_dingdong"]),
    ("Xiamen", "Xiamen", "Fujian", "exited", ["kr_asia_dingdong"]),
    ("Chengdu", "Chengdu", "Sichuan", "exited", ["kr_asia_dingdong"]),
    ("Chongqing", "Chongqing", "Chongqing", "exited", ["kr_asia_dingdong"]),
]
# Region by province (administrative geography); used to say how far the weather narrows city 0 down.
PROVINCE_REGION = {
    "Shanghai": "Shanghai/Jiangsu/Zhejiang",
    "Jiangsu": "Shanghai/Jiangsu/Zhejiang",
    "Zhejiang": "Shanghai/Jiangsu/Zhejiang",
    "Beijing": "North (Beijing/Tianjin)",
    "Tianjin": "North (Beijing/Tianjin)",
    "Guangdong": "South coast (Guangdong/Fujian)",
    "Fujian": "South coast (Guangdong/Fujian)",
    "Sichuan": "Southwest (Sichuan/Chongqing)",
    "Chongqing": "Southwest (Sichuan/Chongqing)",
}
REGION = {c[0]: PROVINCE_REGION[c[2]] for c in CANDIDATES}
OM_DAILY = ["temperature_2m_mean", "precipitation_sum", "relative_humidity_2m_mean", "wind_speed_10m_mean"]
DS_WEATHER = ["avg_temperature", "precpt", "avg_humidity", "avg_wind_level"]
ATTRIBUTION = "Weather data by Open-Meteo.com (https://open-meteo.com/), CC BY 4.0"


# ------------------------------------------------------------------ calendar (tested)
def load_calendar(path):
    """Rows of the calendar CSV, dates as numpy datetime64[D]."""
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["start"], r["end"] = np.datetime64(r["start"], "D"), np.datetime64(r["end"], "D")
        if r["end"] < r["start"]:
            raise ValueError(f"end before start: {r['name']}")
    return rows


def expand(rows, kind):
    """{date: name} for every day covered by rows of this kind."""
    out = {}
    for r in rows:
        if r["kind"] == kind:
            for d in np.arange(r["start"], r["end"] + np.timedelta64(1, "D")):
                out[d] = r["name"]
    return out


def official_day_type(dates, rows):
    """workday / weekend / public_holiday / makeup_workday for each date (make-up beats weekend)."""
    hol, mk = expand(rows, "public_holiday"), expand(rows, "makeup_workday")
    dates = np.asarray(dates, dtype="datetime64[D]")
    dow = (dates.astype(np.int64) + 3) % 7
    out = []
    for d, w in zip(dates, dow, strict=True):
        if d in mk:
            out.append("makeup_workday")
        elif d in hol:
            out.append("public_holiday")
        else:
            out.append("weekend" if w >= 5 else "workday")
    return np.array(out)


def compare_flags(dates, flag, day_type):
    """Agreement of holiday_flag (1 = off) with the official calendar, and every disagreement."""
    dates = np.asarray(dates, dtype="datetime64[D]")
    flag = np.asarray(flag).astype(int)
    off = np.isin(day_type, ["weekend", "public_holiday"]).astype(int)
    by_type = {}
    for t in DAY_TYPES:
        m = day_type == t
        by_type[t] = {"n_days": int(m.sum()), "n_flagged": int(flag[m].sum())}
    dis = [
        {
            "date": str(d),
            "weekday": WEEKDAY[(int(d.astype(np.int64)) + 3) % 7],
            "official": t,
            "holiday_flag": int(f),
            "error": "flags a working day as off" if f else "misses a day off",
        }
        for d, f, o, t in zip(dates, flag, off, day_type, strict=True)
        if f != o
    ]
    return {
        "n_days": len(dates),
        "n_agree": int((flag == off).sum()),
        "by_official_type": by_type,
        "disagreements": dis,
        "flag_equals_weekend_or_public_holiday_ignoring_makeup_days": bool(
            np.array_equal(flag, (np.isin(day_type, ["public_holiday"]) | (((dates.astype(np.int64) + 3) % 7) >= 5)).astype(int))
        ),
    }


WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


# ------------------------------------------------------------------ demand index
def day_index(Y, B, ok):
    """Per-day sum(Y) / sum(B) over cells where ok."""
    num = np.where(ok, Y, 0.0).sum(0)
    den = np.where(ok, B, 0.0).sum(0)
    return np.where(den > 0, num / np.where(den > 0, den, 1.0), np.nan)


def class_ratio(Y, B, ok, days):
    m = ok & days[None, :]
    return float(np.where(m, Y, 0).sum() / np.where(m, B, 0).sum())


def demand_on_days(P, day_type, named, n_boot, rng, value="demand", in_stock_only=False):
    from context_effects import centered_mean

    from_series = P[value].astype(float)
    S, D = from_series.shape
    act = P["activity_flag"].astype(bool)
    normal_wd = day_type == "workday"
    ok_base = ~act & normal_wd[None, :]
    if in_stock_only:
        ok_base &= P["stock_hour6_22_cnt"] == 0
    B = centered_mean(from_series, ok_base)
    ok = ~act & np.isfinite(B) & (B > 0)
    if in_stock_only:
        ok &= P["stock_hour6_22_cnt"] == 0
    idx = day_index(from_series, B, ok)
    dow = (P["dates"].astype(np.int64) + 3) % 7
    classes = {
        "normal_weekday": normal_wd,
        "normal_saturday": (day_type == "weekend") & (dow == 5),
        "normal_sunday": (day_type == "weekend") & (dow == 6),
        "normal_weekend": day_type == "weekend",
        "public_holiday_all": day_type == "public_holiday",
        "makeup_workday_all": day_type == "makeup_workday",
    }
    for name, days in named.items():
        classes[name] = days
    point = {k: class_ratio(from_series, B, ok, v) for k, v in classes.items() if v.any()}
    boots_s, boots_d = {k: [] for k in point}, {k: [] for k in point}
    for _ in range(n_boot):
        w = np.bincount(rng.integers(0, S, S), minlength=S).astype(float)[:, None]
        for k in point:
            boots_s[k].append(
                class_ratio(from_series * w, B * w, ok, classes[k]) / class_ratio(from_series * w, B * w, ok, normal_wd)
            )
        # 7-day blocks of days: shared resample for every class
        starts = np.arange(0, D, BLOCK_DAYS)
        mult = np.zeros(D)
        for s0 in starts[rng.integers(0, len(starts), len(starts))]:
            mult[s0 : s0 + BLOCK_DAYS] += 1
        Yw, Bw = from_series * mult[None, :], B * mult[None, :]
        for k in point:
            v = classes[k] & (mult > 0)
            ref = normal_wd & (mult > 0)
            boots_d[k].append(class_ratio(Yw, Bw, ok, v) / class_ratio(Yw, Bw, ok, ref) if v.any() and ref.any() else np.nan)

    def ci(x):
        x = np.asarray(x, float)
        x = x[np.isfinite(x)]
        return [float(v) - 1 for v in np.percentile(x, [2.5, 97.5])] if len(x) > 10 else [None, None]

    ref = point["normal_weekday"]
    out = {}
    for k in point:
        nd = int(classes[k].sum())
        out[k] = {
            "n_days": nd,
            "index": point[k],
            "shift_vs_normal_weekday": point[k] / ref - 1,
            "ci95_over_series": ci(boots_s[k]),
            "ci95_over_7day_blocks": ci(boots_d[k]) if nd >= 6 else "not computed (fewer than 6 days)",
        }
    per_day = []
    for t in range(D):
        if day_type[t] in ("public_holiday", "makeup_workday"):
            same = (day_type == "weekend") & (dow == dow[t]) if dow[t] >= 5 else normal_wd & (dow == dow[t])
            per_day.append(
                {
                    "date": str(P["dates"][t]),
                    "weekday": WEEKDAY[dow[t]],
                    "official": str(day_type[t]),
                    "holiday_flag": int(P["holiday_flag"][0, t]),
                    "index": float(idx[t]),
                    "shift_vs_normal_weekday": float(idx[t] / ref - 1),
                    "normal_same_weekday_type": "weekend" if dow[t] >= 5 else "workday",
                    "normal_same_weekday_index_range": [float(np.nanmin(idx[same])), float(np.nanmax(idx[same]))],
                    "normal_weekday_index_range": [float(np.nanmin(idx[normal_wd])), float(np.nanmax(idx[normal_wd]))],
                }
            )
    return {
        "classes": out,
        "per_day": per_day,
        "daily_index": [None if not np.isfinite(v) else float(v) for v in idx],
        "share_series_days_used": float(ok.mean()),
    }


# ------------------------------------------------------------------ weather / city match
def centred_mean(x, win):
    """Mean of x over the centred (2*win+1)-day window (edges use the available days)."""
    x = np.asarray(x, float)
    c = np.concatenate([[0.0], np.cumsum(x)])
    t = np.arange(len(x))
    lo, hi = np.clip(t - win, 0, len(x)), np.clip(t + win + 1, 0, len(x))
    return (c[hi] - c[lo]) / (hi - lo)


def anomaly(x, win=ANOM_WIN):
    """x minus its centred (2*win+1)-day mean."""
    return np.asarray(x, float) - centred_mean(x, win)


def rank(x):
    r = np.empty(len(x))
    order = np.argsort(x, kind="stable")
    r[order] = np.arange(len(x))
    xs = np.asarray(x)[order]
    i = 0
    while i < len(xs):  # average ties
        j = i
        while j + 1 < len(xs) and xs[j + 1] == xs[i]:
            j += 1
        r[order[i : j + 1]] = (i + j) / 2
        i = j + 1
    return r


def lag1_autocorr(x):
    x = np.asarray(x, float)
    return float(np.corrcoef(x[1:], x[:-1])[0, 1])


def wcorr(a, b, w):
    w = w / w.sum()
    ma, mb = w @ a, w @ b
    va, vb = w @ (a - ma) ** 2, w @ (b - mb) ** 2
    return float(w @ ((a - ma) * (b - mb)) / np.sqrt(va * vb)) if va > 0 and vb > 0 else np.nan


def transform(x, kind, scale):
    """Series compared at one scale. daily: temperature/humidity anomaly vs the centred 15-day mean, raw rain.
    weekly: anomaly vs the centred 31-day mean, then a centred 7-day mean (rain: 7-day mean)."""
    if scale == "daily":
        return np.asarray(x, float) if kind == "rain" else anomaly(x, ANOM_WIN)
    if scale == "weekly":
        return centred_mean(x if kind == "rain" else anomaly(x, 15), 3)
    raise ValueError(scale)


def match_scores(ds, om, w=None, scale="daily"):
    """Correlation components and score for one dataset city (ds) vs one candidate (om); w = day weights.
    Temperature and humidity: Pearson; rain: Spearman (rank), since the dataset's rain unit is unknown."""
    n = len(ds["avg_temperature"])
    w = np.ones(n) if w is None else np.asarray(w, float)
    m = w > 0
    t = wcorr(transform(ds["avg_temperature"], "t", scale)[m], transform(om["temperature_2m_mean"], "t", scale)[m], w[m])
    p = wcorr(rank(transform(ds["precpt"], "rain", scale)[m]), rank(transform(om["precipitation_sum"], "rain", scale)[m]), w[m])
    h = wcorr(transform(ds["avg_humidity"], "h", scale)[m], transform(om["relative_humidity_2m_mean"], "h", scale)[m], w[m])
    return {"temp_r": t, "precip_spearman": p, "humidity_r": h, "score": float(np.mean([t, p, h]))}


def geocode(client, name, province):
    r = client.get("https://geocoding-api.open-meteo.com/v1/search", params={"name": name, "count": 10, "language": "en"})
    r.raise_for_status()
    hits = [
        x
        for x in r.json().get("results", [])
        if x.get("country_code") == "CN" and (x.get("admin1") or "").split(" ")[0] == province
    ]
    if not hits:
        raise RuntimeError(f"no geocoding hit for {name}, {province}")
    best = max(hits, key=lambda x: x.get("population") or 0)
    return {k: best.get(k) for k in ("name", "admin1", "latitude", "longitude", "population", "id")}


def fetch_weather(refetch=False):
    import httpx

    wdir = CTX / "weather"
    wdir.mkdir(parents=True, exist_ok=True)
    out = {}
    with httpx.Client(timeout=60) as cl:
        for label, name, prov, role, src in CANDIDATES:
            f = wdir / (label.lower().replace(" ", "_").replace("(", "").replace(")", "") + ".json")
            if f.exists() and not refetch:
                out[label] = json.loads(f.read_text())
                continue
            g = geocode(cl, name, prov)
            r = cl.get(
                "https://archive-api.open-meteo.com/v1/archive",
                params={
                    "latitude": g["latitude"],
                    "longitude": g["longitude"],
                    "start_date": START,
                    "end_date": END,
                    "daily": ",".join(OM_DAILY),
                    "timezone": "Asia/Shanghai",
                },
            )
            r.raise_for_status()
            j = r.json()
            rec = {
                "label": label,
                "role": role,
                "sources": src,
                "geocode": g,
                "attribution": ATTRIBUTION,
                "request": {
                    "endpoint": "https://archive-api.open-meteo.com/v1/archive",
                    "start_date": START,
                    "end_date": END,
                    "daily": OM_DAILY,
                    "timezone": "Asia/Shanghai",
                },
                "fetched": time.strftime("%Y-%m-%d"),
                "daily_units": j["daily_units"],
                "daily": j["daily"],
            }
            f.write_text(json.dumps(rec, indent=1, ensure_ascii=False))
            out[label] = rec
            time.sleep(0.5)
    (wdir / "ATTRIBUTION.md").write_text(
        f"# Weather cache\n\n{ATTRIBUTION}. Daily values for {START}..{END} from the Open-Meteo Historical Weather API "
        "(reanalysis), city coordinates from the Open-Meteo Geocoding API (GeoNames). Fetched by scripts/local_context.py; "
        "each file records its request.\n"
    )
    return out


def dataset_city_weather(data_dir):
    import pandas as pd

    cols = ["city_id", "store_id", "dt", *DS_WEATHER]
    hf = Path(data_dir) / "hf" / "data"
    t = pd.concat([pd.read_parquet(hf / f, columns=cols) for f in ("train.parquet", "eval.parquet")])
    sd = t.drop_duplicates(["city_id", "store_id", "dt"])
    c = sd.groupby(["city_id", "dt"])[DS_WEATHER].mean()
    stores = sd.groupby("city_id").store_id.nunique()
    out = {}
    for cid in sorted(sd.city_id.unique()):
        x = c.loc[cid].sort_index()
        out[int(cid)] = {k: x[k].to_numpy(float) for k in DS_WEATHER} | {
            "dates": x.index.to_numpy().astype("datetime64[D]"),
            "n_stores": int(stores[cid]),
        }
    return out


def match_cities(dsw, omw, n_boot, rng, scales=("daily", "weekly")):
    """Per dataset city and scale: candidate ranking, first-place stability and region stability over
    7-day block bootstraps of days (the same resamples for every city, scale and candidate)."""
    labels = list(omw)
    om = {k: {c: np.array(omw[k]["daily"][c], float) for c in OM_DAILY} for k in labels}
    dates = np.array(omw[labels[0]]["daily"]["time"], dtype="datetime64[D]")
    for cid, ds in dsw.items():
        if not np.array_equal(ds["dates"], dates):
            raise RuntimeError(f"city {cid}: dates differ from the weather cache")
    D = len(dates)
    starts = np.arange(0, D, BLOCK_DAYS)
    mults = []
    for _ in range(n_boot):
        mult = np.zeros(D)
        for s0 in starts[rng.integers(0, len(starts), len(starts))]:
            mult[s0 : s0 + BLOCK_DAYS] += 1
        mults.append(mult)
    res = {}
    for cid, ds in dsw.items():
        res[cid] = {"n_stores": ds["n_stores"]}
        for sc_name in scales:
            sc = {k: match_scores(ds, om[k], scale=sc_name) for k in labels}
            ranking = sorted(labels, key=lambda k: -sc[k]["score"])
            firsts = []
            for mult in mults:
                s = {k: match_scores(ds, om[k], mult, sc_name)["score"] for k in labels}
                firsts.append(max(s, key=s.get))
            top = ranking[0]
            reg = REGION[top]
            res[cid][sc_name] = {
                "ranking": ranking,
                "scores": sc,
                "best": top,
                "region_of_best": reg,
                "bootstrap_share_top_first": sum(x == top for x in firsts) / len(firsts),
                "bootstrap_share_region_first": sum(REGION[x] == reg for x in firsts) / len(firsts),
                "bootstrap_first_place_counts": {k: firsts.count(k) for k in sorted(set(firsts), key=lambda k: -firsts.count(k))},
            }
    return res, om, dates


def level_check(ds, om):
    """Means and a lag check: correlation of temperature anomalies at day offsets -1, 0, +1."""
    a, b = anomaly(ds["avg_temperature"]), anomaly(om["temperature_2m_mean"])
    lags = {}
    for L in (-1, 0, 1):
        x, y = (a[L:], b[: len(b) - L]) if L > 0 else (a[: len(a) + L], b[-L:]) if L < 0 else (a, b)
        lags[str(L)] = float(np.corrcoef(x, y)[0, 1])
    p, q = ds["precpt"], om["precipitation_sum"]
    return {
        "dataset_mean_temperature": float(ds["avg_temperature"].mean()),
        "open_meteo_mean_temperature": float(om["temperature_2m_mean"].mean()),
        "raw_temperature_r": float(np.corrcoef(ds["avg_temperature"], om["temperature_2m_mean"])[0, 1]),
        "dataset_mean_precip": float(p.mean()),
        "open_meteo_mean_precip_mm": float(q.mean()),
        "precip_pearson_r": float(np.corrcoef(p, q)[0, 1]),
        "dataset_share_days_precip_zero": float((p == 0).mean()),
        "open_meteo_share_days_precip_below_0_1mm": float((q < 0.1).mean()),
        "dataset_mean_humidity": float(ds["avg_humidity"].mean()),
        "open_meteo_mean_humidity": float(om["relative_humidity_2m_mean"].mean()),
        "temp_anomaly_r_dataset_t_vs_open_meteo_t_minus_lag": lags,
        "lag1_autocorr_temp_anomaly_dataset": lag1_autocorr(a),
        "lag1_autocorr_temp_anomaly_open_meteo": lag1_autocorr(b),
    }


def plum_rain(dates, precip, onset="2024-06-19"):
    """Share of the period's precipitation that falls on or after the onset date."""
    precip = np.asarray(precip, float)
    m = dates >= np.datetime64(onset)
    return {
        "share_of_period_precip_from_onset": float(precip[m].sum() / precip.sum()),
        "share_of_days_from_onset": float(m.mean()),
    }


# ------------------------------------------------------------------ figures
def figures(out, dates, flag, day_type, dem, city0, om, best):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    colors = {"workday": "#d9d9d9", "weekend": "#7fa7d9", "public_holiday": "#2b5fa8", "makeup_workday": "#e0812f"}
    fig, ax = plt.subplots(2, 1, figsize=(12, 5.2), sharex=True, gridspec_kw={"height_ratios": [1, 2.2]})
    x = np.arange(len(dates))
    for i, t in enumerate(day_type):
        ax[0].bar(i, 1, color=colors[t], width=1.0, edgecolor="white", linewidth=0.3)
        if flag[i]:
            ax[0].plot(i, 0.5, "k.", ms=4)
    for t, c in colors.items():
        ax[0].bar(0, 0, color=c, label=t.replace("_", " "))
    ax[0].plot([], [], "k.", label="holiday_flag = 1")
    ax[0].set_yticks([])
    ax[0].legend(ncol=5, fontsize=8, loc="lower center", bbox_to_anchor=(0.5, 1.0), frameon=False)
    fig.suptitle(
        "Official 2024 calendar (State Council notice) vs dataset holiday_flag; bottom: demand index by day", fontsize=10
    )
    idx = np.array([np.nan if v is None else v for v in dem["daily_index"]])
    ax[1].bar(x, idx, color=[colors[t] for t in day_type], width=0.85)
    ax[1].axhline(1.0, color="k", lw=0.6)
    ax[1].set_ylabel("demand / normal-weekday baseline")
    ticks = [i for i, d in enumerate(dates) if str(d).endswith(("-01", "-15"))]
    ax[1].set_xticks(ticks, [str(dates[i])[5:] for i in ticks])
    for i, t in enumerate(day_type):
        if t == "makeup_workday":
            ax[1].annotate(str(dates[i])[5:], (i, idx[i]), xytext=(0, 4), textcoords="offset points", ha="center", fontsize=7)
    fig.tight_layout()
    fig.savefig(out / "calendar_vs_flag.png", dpi=120)
    plt.close(fig)

    fig, ax = plt.subplots(1, 2, figsize=(12, 4.8), gridspec_kw={"width_ratios": [1, 1.5]})
    r = city0["daily"]["ranking"]
    y = np.arange(len(r))[::-1]
    for off, sc_name, col in ((0.2, "daily", "#2b5fa8"), (-0.2, "weekly", "#e0812f")):
        ax[0].barh(y + off, [city0[sc_name]["scores"][k]["score"] for k in r], height=0.4, color=col, label=f"{sc_name} scale")
    short = {
        "Shanghai/Jiangsu/Zhejiang": "SH/JS/ZJ",
        "North (Beijing/Tianjin)": "north",
        "South coast (Guangdong/Fujian)": "south coast",
        "Southwest (Sichuan/Chongqing)": "southwest",
    }
    ax[0].set_yticks(y, [f"{k} [{short[REGION[k]]}]" for k in r], fontsize=7)
    ax[0].axvline(0, color="k", lw=0.5)
    ax[0].set_xlabel("match score (mean of 3 correlations)")
    ax[0].legend(fontsize=8)
    ax[0].set_title("city 0 vs candidate cities", fontsize=10)
    ax[1].plot(om["dates"], city0["ds"]["avg_temperature"], label="city 0 avg_temperature (dataset)", color="#e0812f")
    ax[1].plot(
        om["dates"], om[best]["temperature_2m_mean"], label=f"{best} temperature_2m_mean (Open-Meteo)", color="#2b5fa8", lw=1
    )
    ax2 = ax[1].twinx()
    ax2.bar(om["dates"], om[best]["precipitation_sum"], color="#2b5fa8", alpha=0.25, width=0.8)
    ax2.set_ylabel(f"{best} precipitation mm", fontsize=8)
    ax[1].set_ylabel("degrees C")
    ax[1].legend(fontsize=8, loc="upper left")
    ax[1].set_title(f"city 0 vs {best} (daily-scale best). Weather data by Open-Meteo.com", fontsize=9)
    import matplotlib.dates as mdates

    ax[1].xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))
    fig.tight_layout()
    fig.savefig(out / "city0_weather_match.png", dpi=120)
    plt.close(fig)


# ------------------------------------------------------------------ main
def pct(x):
    return f"{x * 100:+.1f}%"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/local")
    ap.add_argument("--boot", type=int, default=300)
    ap.add_argument("--refetch", action="store_true")
    ap.add_argument("--no-figures", action="store_true")
    a = ap.parse_args()
    t0 = time.time()
    rng = np.random.default_rng(7)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    from context_effects import load_panel

    cal = load_calendar(CTX / "calendar_cn_2024.csv")
    sources = json.loads((CTX / "sources.json").read_text())["sources"]
    P = load_panel(a.data_dir)
    dates = P["dates"]
    if not (P["holiday_flag"] == P["holiday_flag"][0]).all():
        raise RuntimeError("holiday_flag differs across series on a day")
    flag = P["holiday_flag"][0].astype(int)
    day_type = official_day_type(dates, cal)
    cmp = compare_flags(dates, flag, day_type)

    # every city in the full dataset carries the same flag on every day?
    import pandas as pd

    hf = pd.concat(
        [
            pd.read_parquet(Path(a.data_dir) / "hf" / "data" / f, columns=["city_id", "dt", "holiday_flag"])
            for f in ("train.parquet", "eval.parquet")
        ]
    )
    per_day = hf.groupby("dt").holiday_flag.nunique()
    cmp["all_18_cities_share_one_flag_per_day"] = bool((per_day == 1).all())

    named = {}
    for r in cal:
        if r["kind"] in ("public_holiday", "makeup_workday", "commerce", "school"):
            m = (dates >= r["start"]) & (dates <= r["end"])
            if m.any():
                named[r["name"]] = m
    run618 = (dates >= np.datetime64("2024-05-20")) & (dates <= np.datetime64("2024-06-18")) & (day_type == "workday")
    named["618 run-up, normal weekdays 2024-05-20..06-18"] = run618
    dem = demand_on_days(P, day_type, named, a.boot, rng)
    dem_rob = demand_on_days(P, day_type, named, a.boot, rng, value="sales", in_stock_only=True)

    # city match
    omw = fetch_weather(a.refetch)
    dsw = dataset_city_weather(a.data_dir)
    match, om, om_dates = match_cities(dsw, omw, a.boot, rng)
    c0 = match[0]
    sd, sw = c0["daily"], c0["weekly"]
    best = sd["best"]
    lv = level_check(dsw[0], om[best])
    lv["compared_with"] = best
    lv["lag1_autocorr_temp_anomaly_open_meteo_all_candidates"] = {
        k: lag1_autocorr(anomaly(om[k]["temperature_2m_mean"])) for k in om
    }
    same_city = sd["best"] == sw["best"] and min(sd["bootstrap_share_top_first"], sw["bootstrap_share_top_first"]) >= SEPARATED
    same_region = (
        sd["region_of_best"] == sw["region_of_best"]
        and min(sd["bootstrap_share_region_first"], sw["bootstrap_share_region_first"]) >= SEPARATED
    )
    verdict = (
        f"most consistent with {best}"
        if same_city
        else f"undetermined city; region most consistent with {sd['region_of_best']}"
        if same_region
        else "undetermined"
    )
    region_best = {}
    for sc_name in ("daily", "weekly"):
        r = c0[sc_name]
        by_reg = {}
        for k in r["ranking"]:
            by_reg.setdefault(REGION[k], max(r["scores"][k]["score"], by_reg.get(REGION[k], -9)))
        region_best[sc_name] = by_reg
    plum = {
        "official_onset_shanghai": "2024-06-19 (source cma_shanghai_meiyu_2024)",
        "city0_dataset": plum_rain(om_dates, dsw[0]["precpt"]),
        **{k: plum_rain(om_dates, om[k]["precipitation_sum"]) for k in sd["ranking"][:5]},
    }
    assignment = {
        str(cid): {
            "n_stores": r["n_stores"],
            **{
                f"{sc}_{f}": r[sc][f]
                for sc in ("daily", "weekly")
                for f in ("best", "region_of_best", "bootstrap_share_top_first", "bootstrap_share_region_first")
            },
        }
        for cid, r in match.items()
    }
    n_stores_all = sum(v["n_stores"] for v in dsw.values())

    # takeaways
    dis = cmp["disagreements"]
    ex = "; ".join(
        f"{d['date']} ({d['weekday']}, official {d['official'].replace('_', ' ')}) flag {d['holiday_flag']}" for d in dis
    )
    T = []
    T.append(
        f"holiday_flag matches the official 2024 calendar on {cmp['n_agree']} of {cmp['n_days']} days. It is 1 on every weekend "
        f"and every public holiday (Qingming Apr 4-6, Labour Day May 1-5, Dragon Boat Jun 8-10)."
    )
    mk = cmp["by_official_type"]["makeup_workday"]
    T.append(
        f"Data trap: of the {mk['n_days']} make-up working days (调休) in the period, {mk['n_flagged']} are flagged as holidays: {ex}. "
        + (
            "Correctly 0: "
            + ", ".join(d for d, t, f in zip(map(str, dates), day_type, flag, strict=True) if t == "makeup_workday" and f == 0)
            + ". So the dataset treats make-up days inconsistently; a model reading holiday_flag sees those Saturdays/Sundays as days off."
            if mk["n_flagged"] < mk["n_days"]
            else ""
        )
    )
    cl = dem["classes"]

    def line(k, label):
        c = cl[k]
        cid = c["ci95_over_7day_blocks"]
        cid_s = f"; over 7-day blocks {pct(cid[0])} to {pct(cid[1])}" if isinstance(cid, list) and cid[0] is not None else ""
        return (
            f"{label} ({c['n_days']} days): demand {pct(c['shift_vs_normal_weekday'])} vs normal weekdays "
            f"(95% CI over series {pct(c['ci95_over_series'][0])} to {pct(c['ci95_over_series'][1])}{cid_s})."
        )

    T.append(line("normal_saturday", "Normal Saturdays"))
    T.append(line("normal_sunday", "Normal Sundays"))
    T.append(line("makeup_workday_all", "Make-up working days"))
    T.append(
        line("public_holiday_all", "All public-holiday days")
        + f" Ordinary weekends: {pct(cl['normal_weekend']['shift_vs_normal_weekday'])}, so a holiday day lifts demand less than an ordinary weekend day."
    )
    for d in dem["per_day"]:
        if d["official"] == "makeup_workday":
            lo, hi = d["normal_same_weekday_index_range"]
            wlo, whi = d["normal_weekday_index_range"]
            T.append(
                f"{d['date']} ({d['weekday']}, make-up working day, flag {d['holiday_flag']}): index {d['index']:.2f}; "
                f"normal {d['weekday']}s range {lo:.2f}-{hi:.2f}, normal weekdays {wlo:.2f}-{whi:.2f}."
            )
    for k in ("Qingming Festival", "Labour Day", "Dragon Boat Festival"):
        T.append(line(k, k))
    T.append(line("618 run-up, normal weekdays 2024-05-20..06-18", "618 run-up weekdays"))
    rc = dem_rob["classes"]["makeup_workday_all"]
    T.append(
        f"Robustness (observed sales, in-stock series-days only): make-up working days {pct(rc['shift_vs_normal_weekday'])} vs normal weekdays "
        f"(CI over series {pct(rc['ci95_over_series'][0])} to {pct(rc['ci95_over_series'][1])})."
    )
    for sc_name, r in (("daily", sd), ("weekly", sw)):
        s0 = r["scores"]
        b1, b2 = r["ranking"][0], r["ranking"][1]
        T.append(
            f"City 0 weather vs {len(CANDIDATES)} candidate cities, {sc_name} scale: best {b1} (score {s0[b1]['score']:.3f}: temperature r "
            f"{s0[b1]['temp_r']:.2f}, rain Spearman {s0[b1]['precip_spearman']:.2f}, humidity r {s0[b1]['humidity_r']:.2f}), second {b2} "
            f"({s0[b2]['score']:.3f}); {b1} stays first in {r['bootstrap_share_top_first'] * 100:.0f}% of 7-day block bootstraps, a "
            f"{r['region_of_best']} city in {r['bootstrap_share_region_first'] * 100:.0f}%."
        )
    rb = region_best["daily"]
    T.append(
        "Best daily-scale score by region: " + ", ".join(f"{k} {v:.3f}" for k, v in sorted(rb.items(), key=lambda x: -x[1])) + "."
    )
    if same_city:
        T.append(
            f"City 0's weather is most consistent with {best} at both scales. This is an inference from weather, not a label in the data."
        )
    elif same_region:
        T.append(
            f"City 0 is undetermined at city level: the top candidate changes with the scale ({sd['best']} daily, {sw['best']} weekly) and "
            f"is not stable across bootstraps. The region is clear: {sd['region_of_best']} wins at both scales "
            f"({sd['bootstrap_share_region_first'] * 100:.0f}% and {sw['bootstrap_share_region_first'] * 100:.0f}% of bootstraps); "
            "north, south-coast and southwest candidates score far lower."
        )
    else:
        T.append(
            f"City 0 is undetermined at city level: the top candidate changes with the scale ({sd['best']} daily, {sw['best']} weekly) and keeps "
            f"first place in only {sd['bootstrap_share_top_first'] * 100:.0f}% / {sw['bootstrap_share_top_first'] * 100:.0f}% of bootstraps. "
            f"Region: {sd['region_of_best']} at the daily scale ({sd['bootstrap_share_region_first'] * 100:.0f}% of bootstraps) and "
            f"{sw['region_of_best']} at the weekly scale ({sw['bootstrap_share_region_first'] * 100:.0f}%); "
            f"not both at or above the {SEPARATED * 100:.0f}% bar, so the region is likely but not settled."
        )
    T.append(
        f"(inferred) City 0 holds {c0['n_stores']} of {n_stores_all} stores, the most of any city, and Dingdong is headquartered in Shanghai "
        "and says a significant portion of its revenue and GMV comes from the Yangtze River Delta (FY2023 20-F). That makes Shanghai a plausible guess, but the weather does not single it out."
    )
    T.append(
        f"The dataset's weather is not raw daily weather: day-to-day temperature anomalies have lag-1 autocorrelation "
        f"{lv['lag1_autocorr_temp_anomaly_dataset']:.2f} in city 0 vs "
        f"{min(lv['lag1_autocorr_temp_anomaly_open_meteo_all_candidates'].values()):.2f} to "
        f"{max(lv['lag1_autocorr_temp_anomaly_open_meteo_all_candidates'].values()):.2f} in the candidates' reanalysis weather, and precpt is "
        f"never zero (Open-Meteo {best}: {lv['open_meteo_share_days_precip_below_0_1mm'] * 100:.0f}% of days below 0.1 mm). It looks smoothed "
        "with independent day-level noise, which caps any day-level match."
    )
    T.append(
        f"Units: city 0 mean avg_temperature {lv['dataset_mean_temperature']:.1f} vs {best} daily mean {lv['open_meteo_mean_temperature']:.1f} C "
        f"(raw r {lv['raw_temperature_r']:.2f}), consistent with degrees C; avg_humidity {lv['dataset_mean_humidity']:.1f} vs "
        f"{lv['open_meteo_mean_humidity']:.1f}%; precpt mean {lv['dataset_mean_precip']:.2f} vs {lv['open_meteo_mean_precip_mm']:.2f} mm/day, unit unknown."
    )
    T.append(
        f"Plum rain: Shanghai's official 2024 onset was Jun 19 (CMA). {plum['city0_dataset']['share_of_period_precip_from_onset'] * 100:.0f}% of city 0's "
        f"period rain falls on Jun 19-Jul 2 ({plum['city0_dataset']['share_of_days_from_onset'] * 100:.0f}% of days) vs "
        f"{plum[best]['share_of_period_precip_from_onset'] * 100:.0f}% for {best} in Open-Meteo: the late-June wet spell is present but muted, "
        "consistent with smoothing."
    )
    others = [
        f"city {c} ({v['n_stores']} stores): {v['daily_region_of_best']} ({v['daily_bootstrap_share_region_first'] * 100:.0f}%)"
        for c, v in assignment.items()
        if c != "0"
    ]
    T.append(
        "Region of the best daily-scale match for the other dataset cities (share of bootstraps keeping that region first): "
        + "; ".join(others)
        + ". Region labels are inferences from weather."
    )

    m = {
        "method": {
            "scope": "city 0, stores 18/182/235/263, 647 series, 2024-03-28..2024-07-02 (demand); all 18 cities (flag check, weather match)",
            "calendar": "context/local/calendar_cn_2024.csv; sources in context/local/sources.json",
            "day_off_rule": "off = weekend or public holiday, unless it is a make-up working day",
            "demand_baseline": "per series: mean recovered demand on promotion-free normal weekdays within 7 days either side, day excluded, "
            f">= {MIN_BASE_DAYS} such days; day index = sum(demand)/sum(baseline) over promotion-free series-days",
            "demand_ci": "bootstrap over series; and over 7-day blocks of days for classes with >= 6 days",
            "city_match": "per dataset city: mean over its stores of daily weather; vs Open-Meteo archive daily weather at each candidate's "
            "geocoded coordinates. score = mean(Pearson r of temperature, Spearman of rain, Pearson r of humidity). daily scale: "
            "temperature/humidity anomalies vs the centred 15-day mean, raw daily rain. weekly scale: anomalies vs the centred "
            "31-day mean, then centred 7-day means (rain: 7-day mean). Separation: share of 7-day block bootstraps of days keeping "
            "the top candidate (or its region) first. A city is named only if it is first at both scales in >= 95% of bootstraps.",
            "separation_threshold": SEPARATED,
            "n_boot": a.boot,
            "weather_attribution": ATTRIBUTION,
        },
        "calendar": [
            {
                **{k: (str(v) if k in ("start", "end") else v) for k, v in r.items()},
                "source_url": sources.get(r["source"], {}).get("url"),
            }
            for r in cal
        ],
        "flag_vs_official": cmp,
        "demand": {"recovered_demand": dem, "robustness_observed_sales_in_stock_only": dem_rob},
        "city0_inference": {
            "candidates": [{"label": c[0], "role": c[3], "sources": c[4], "geocode": omw[c[0]]["geocode"]} for c in CANDIDATES],
            "regions": PROVINCE_REGION,
            "daily": {
                **{k: x for k, x in sd.items() if k != "scores"},
                "ranking": [{"city": k, "region": REGION[k], **sd["scores"][k]} for k in sd["ranking"]],
            },
            "weekly": {
                **{k: x for k, x in sw.items() if k != "scores"},
                "ranking": [{"city": k, "region": REGION[k], **sw["scores"][k]} for k in sw["ranking"]],
            },
            "best_score_by_region": region_best,
            "verdict": verdict,
            "store_share": {"city0_stores": c0["n_stores"], "all_stores": n_stores_all},
            "units_and_lag_check_vs_best": lv,
            "plum_rain": plum,
        },
        "other_cities_best_match": assignment,
        "takeaways": T,
        "runtime_seconds": round(time.time() - t0, 1),
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2, ensure_ascii=False))
    if not a.no_figures:
        om_fig = {k: om[k] for k in om} | {"dates": om_dates}
        figures(out, dates, flag, day_type, dem, {**c0, "ds": dsw[0]}, om_fig, best)
    print(json.dumps(T, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
