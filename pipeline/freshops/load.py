"""Build every console table from data/ and results/, as pandas DataFrames in the column order of pipeline/sql/schema.sql.

Nothing here re-runs a model. The three exports the scripts write on request are the only inputs beyond the cached data and
results/*/metrics.json:

    data/replay_days.parquet    uv run scripts/simulate.py --export-ledger data/replay_days.parquet --ledger-only
    data/orders_explain.json    uv run scripts/order.py --export-explain data/orders_explain.json
    data/stock_trace.parquet    uv run scripts/stock_hmm.py --export-trace data/stock_trace.parquet --trace-only

ensure_exports() runs them (with --out in a temporary directory, so results/ is never rewritten) when a file is missing.
Two checks guard the load: the ledger re-aggregates to the policies of results/simulate/metrics.json, and the order
export matches results/order/orders.csv on every row.
"""

from __future__ import annotations

import csv
import hashlib
import json
import logging
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from .explain import reason
from .kpi import Econ, summarize

log = logging.getLogger("freshops")

ROOT = Path(__file__).resolve().parents[2]
UNIT_SCALE = 10.0  # scripts/fresh_core.py UNIT_SCALE: 1 normalised dataset unit = 10 units
ADI_CUT, CV2_CUT = 1.32, 0.49  # scripts/audit.py (Syntetos-Boylan)
MIN_SHARE = 0.25  # scripts/uncensor.py: below this in-stock share the recovered demand is low-confidence
TOLERANCE_PT = 0.01  # acceptance: ledger KPIs equal metrics.json to 0.01 point (and 0.01 unit for money)

EXPORTS = {
    "replay_days.parquet": ["scripts/simulate.py", "--export-ledger", "{path}", "--ledger-only"],
    "orders_explain.json": ["scripts/order.py", "--export-explain", "{path}"],
    "stock_trace.parquet": ["scripts/stock_hmm.py", "--export-trace", "{path}", "--trace-only"],
}

POLICY_INFO = {  # kind and description, from the scripts/simulate.py docstring
    "a": ("baseline", "Order up to 1 day x the 7-day mean of the store's historical (censored) sales."),
    "a2": ("baseline", "The same naive rule on the policy's own simulated sales, which its own stockouts censor."),
    "b": ("baseline", "LightGBM mean forecast plus z x sigma safety stock, z for a 95% service level."),
    "c1": ("model", "Textbook single-period newsvendor on sorted LightGBM quantiles."),
    "c0": ("model", "Shelf-life-aware newsvendor on empirical residual quantiles around a 7-day mean."),
    "c": ("model", "Shelf-life-aware newsvendor on sorted LightGBM quantiles."),
    "d": ("model", "Shelf-life-aware newsvendor on conformal-calibrated LightGBM quantiles."),
    "o": ("oracle", "Oracle: knows the recovered demand in advance (upper bound)."),
    "a_matched": ("matched", "Policy a with its multiplier tuned until its fill rate equals policy d's (fair waste comparison)."),
    "b_matched": (
        "matched",
        "Policy b with its service level tuned until its fill rate equals policy d's (fair waste comparison).",
    ),
}
MATCHED_LABEL = {
    "a_matched": "a  naive, multiplier tuned to d's fill rate",
    "b_matched": "b  safety stock, service level tuned to d's fill rate",
}
VARIANT = {"c1": "lgbm_sorted", "c0": "ma7_rec", "c": "lgbm_sorted", "d": "lgbm_conf"}  # scripts/simulate.py
STOCK_MODE_LABEL = {
    "truth": "true stock known (best case)",
    "book": "book stock, never corrected",
    "book_reset": "book stock, reset at each count",
    "hmm": "HMM-filtered stock",
}
FORECASTS = [("lgbm_conf", h) for h in range(1, 6)] + [("ma7_rec", 1), ("lgbm_raw", 1)]
KPI_COLS = [
    "waste_pct",
    "lost_sales_pct",
    "fill_rate_pct",
    "gross_margin",
    "gross_margin_pct_of_sales",
    "profit_after_switch_penalty",
    "units_sold",
    "units_wasted",
]


def read_json(path: Path) -> dict:
    return json.loads(Path(path).read_text())


# ------------------------------------------------------------------------------------------------------- exports
def ensure_exports(root: Path = ROOT, rebuild: bool = False) -> None:
    """Run the scripts' export flags for missing export files (or all, with rebuild). results/ is left untouched."""
    for name, args in EXPORTS.items():
        path = root / "data" / name
        if path.exists() and not rebuild:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            cmd = ["uv", "run", "--quiet", *[a.format(path=path) for a in args], "--out", tmp]
            log.info("export: %s", " ".join(cmd))
            subprocess.run(cmd, cwd=root, check=True, stdout=subprocess.DEVNULL)


# --------------------------------------------------------------------------------------------- stores and series
def series_label(store_id: int, product_id: int, cat1: int, cat2: int) -> str:
    return f"S{store_id} · SKU {product_id} · cat {cat1}/{cat2}"


def sb_classes(sub: pd.DataFrame) -> pd.DataFrame:
    """ADI, CV^2 and Syntetos-Boylan class on observed sale_amount, exactly as scripts/audit.py."""
    g = sub.groupby("series_id").sale_amount
    nz = g.apply(lambda s: (s > 0).sum())
    adi = g.size() / nz.replace(0, np.nan)
    pos = sub[sub.sale_amount > 0].groupby("series_id").sale_amount.agg(lambda s: (s.std(ddof=0) / s.mean()) ** 2)
    cv2 = pos.reindex(adi.index)
    cls = np.where(
        adi.isna(),
        None,
        np.where(adi < ADI_CUT, np.where(cv2 < CV2_CUT, "smooth", "erratic"), np.where(cv2 < CV2_CUT, "intermittent", "lumpy")),
    )
    return pd.DataFrame({"adi": adi, "cv2": cv2, "sb_class": cls}, index=adi.index)


def build_stores(sub: pd.DataFrame) -> pd.DataFrame:
    s = sub.groupby("store_id").agg(city_id=("city_id", "first"), n_series=("series_id", "nunique")).reset_index()
    s["label"] = "S" + s.store_id.astype(str)
    return s[["store_id", "city_id", "label", "n_series"]]


def build_series(sub: pd.DataFrame, dem: pd.DataFrame) -> pd.DataFrame:
    first = sub.groupby("series_id")[
        ["store_id", "product_id", "first_category_id", "second_category_id", "third_category_id"]
    ].first()
    first.columns = ["store_id", "product_id", "cat1", "cat2", "cat3"]
    agg = dem.groupby("series_id").agg(mean_sales=("sales", "mean"), mean_demand=("demand", "mean"))
    oos = sub.assign(o=sub.stock_hour6_22_cnt > 0).groupby("series_id").o.mean().rename("oos_day_share")
    s = first.join(agg * UNIT_SCALE).join(sb_classes(sub)).join(oos).reset_index()
    s["label"] = [series_label(*r) for r in s[["store_id", "product_id", "cat1", "cat2"]].itertuples(index=False)]
    return s[
        [
            "series_id",
            "store_id",
            "product_id",
            "cat1",
            "cat2",
            "cat3",
            "label",
            "mean_sales",
            "mean_demand",
            "adi",
            "cv2",
            "sb_class",
            "oos_day_share",
        ]
    ]


def build_series_days(sub: pd.DataFrame, dem: pd.DataFrame) -> pd.DataFrame:
    weather = ["precpt", "avg_temperature", "avg_humidity", "avg_wind_level"]
    keep = ["series_id", "day", "hours_sale", "hours_stock_status", *weather]
    d = dem.drop(columns=[c for c in weather if c in dem.columns]).merge(sub[keep], on=["series_id", "day"], validate="1:1")
    d = d.sort_values(["series_id", "day"])
    return pd.DataFrame(
        {
            "series_id": d.series_id,
            "day": d.day,
            "dt": pd.to_datetime(d.dt).dt.date,
            "sales": d.sales * UNIT_SCALE,
            "demand": d.demand * UNIT_SCALE,
            "demand_pooled": d.demand_pooled * UNIT_SCALE,
            "share_in": d.share_in,
            "oos_hours": d.stock_hour6_22_cnt,
            "low_conf": d.share_in < MIN_SHARE,
            "discount": d.discount,
            "holiday": d.holiday_flag.astype(bool),
            "activity": d.activity_flag.astype(bool),
            "precpt": d.precpt,
            "avg_temperature": d.avg_temperature,
            "avg_humidity": d.avg_humidity,
            "avg_wind_level": d.avg_wind_level,
            "hours_sale": [(np.asarray(h, float) * UNIT_SCALE).tolist() for h in d.hours_sale],
            "hours_oos": [np.asarray(h, int).tolist() for h in d.hours_stock_status],
        }
    )


# ------------------------------------------------------------------------------------------------------ forecasts
def build_forecasts(data_dir: Path) -> pd.DataFrame:
    frames, cache = [], {}
    for model, h in FORECASTS:
        z = cache.setdefault(h, np.load(data_dir / f"forecast_h{h}.npz"))
        frames.append(
            pd.DataFrame(
                {
                    "model": model,
                    "horizon": h,
                    "series_id": z["sid"],
                    "origin": z["origin"],
                    "y": z["y"] * UNIT_SCALE,
                    "y_obs": z["y_obs"] * UNIT_SCALE,
                    "clean": z["clean"].astype(bool),
                    "q": list(z[f"Q_{model}"] * UNIT_SCALE),
                }
            )
        )
    return pd.concat(frames, ignore_index=True)


# --------------------------------------------------------------------------------------------------------- orders
def build_orders(explain_path: Path, orders_csv: Path) -> pd.DataFrame:
    rows = read_json(explain_path)["rows"]
    o = pd.DataFrame(rows)
    o["reason"] = [reason(r) for r in rows]
    check_orders(o, orders_csv)
    return o[
        [
            "origin",
            "series_id",
            "ip",
            "median_demand",
            "cu",
            "co",
            "critical_ratio",
            "dh_q",
            "dw_q",
            "q_cont",
            "q_cont_capped",
            "cap",
            "cap_binds",
            "pack",
            "pack_lo_units",
            "pack_hi_units",
            "profit_lo",
            "profit_hi",
            "order_units",
            "packs",
            "expected_profit",
            "curve_units",
            "curve_profit",
            "reason",
        ]
    ]


def check_orders(o: pd.DataFrame, orders_csv: Path) -> None:
    with open(orders_csv) as f:
        ref = pd.DataFrame(list(csv.DictReader(f))).astype(float)
    m = o.merge(ref, on="series_id", how="outer", suffixes=("", "_csv"), indicator=True)
    bad = (m._merge != "both") | (m.order_units != m.order_units_csv) | (m.packs != m.packs_csv)
    bad |= (m.expected_profit.round(3) - m.expected_profit_csv).abs() > 1e-9
    if bad.any() or len(o) != len(ref):
        raise ValueError(f"orders export disagrees with {orders_csv} on {int(bad.sum())} of {len(ref)} rows")
    log.info("orders: %d rows match %s (units, packs, expected profit)", len(o), orders_csv.name)


# --------------------------------------------------------------------------------------------------------- replay
def build_policies(sim: dict) -> pd.DataFrame:
    rows = []
    for i, (p, (kind, desc)) in enumerate(POLICY_INFO.items()):
        if p in sim["policies"]:
            label, params = sim["policies"][p]["label"], {"variant": VARIANT[p]} if p in VARIANT else {}
        else:
            mt = sim["matched_fill_rate_to_d"][p]
            label, params = MATCHED_LABEL[p], {"parameter": mt["parameter"], "parameter_meaning": mt["parameter_meaning"]}
        rows.append({"policy": p, "label": label, "description": desc, "kind": kind, "sort_order": i, "params": params})
    return pd.DataFrame(rows)


def build_replay(ledger: pd.DataFrame, series: pd.DataFrame, sim: dict) -> tuple[pd.DataFrame, pd.DataFrame]:
    """replay_days (the ledger as is) and replay_summary (scope 'all' and per store), checked against metrics.json."""
    econ = Econ.from_simulate(sim)
    led = ledger.merge(series[["series_id", "store_id"]], on="series_id", validate="m:1")
    rows = []
    for scope, part in [("all", led), *[(str(s), g) for s, g in led.groupby("store_id")]]:
        for p, g in part.groupby("policy", sort=False):
            sums = g[["sold", "wasted", "lost", "demand"]].sum()
            k = summarize(sums.sold, sums.wasted, sums.lost, sums.demand, econ)
            rows.append({"policy": p, "scope": scope, **k, "units_lost": float(sums.lost), "units_demand": float(sums.demand)})
    summary = pd.DataFrame(rows)
    check_summary(summary, sim)
    days = ledger[["policy", "series_id", "day", "delivered", "sold", "wasted", "lost", "demand", "on_hand_end"]]
    return days, summary


def reference_policies(sim: dict) -> dict[str, dict]:
    ref = {p: v for p, v in sim["policies"].items()}
    ref.update({p: v for p, v in sim["matched_fill_rate_to_d"].items()})
    return ref


def check_summary(summary: pd.DataFrame, sim: dict) -> None:
    ref = reference_policies(sim)
    allp = summary[summary.scope == "all"].set_index("policy")
    if set(allp.index) != set(ref):
        raise ValueError(f"ledger policies {sorted(allp.index)} != metrics.json {sorted(ref)}")
    worst = 0.0
    for p, r in ref.items():
        for k in ("waste_pct", "fill_rate_pct", "lost_sales_pct", "profit_after_switch_penalty"):
            worst = max(worst, abs(allp.at[p, k] - r[k]))
    if worst > TOLERANCE_PT:
        raise ValueError(f"ledger re-aggregation is off results/simulate/metrics.json by {worst:.4g}")
    log.info("replay: ledger reproduces metrics.json for %d policies (max abs diff %.2g)", len(ref), worst)


def write_store_metrics(summary: pd.DataFrame, sim: dict, path: Path) -> None:
    """Per-store replay KPIs (new numbers the console shows) as a results file, so the report can cite them."""
    out = {
        "source": "data/replay_days.parquet (scripts/simulate.py --export-ledger), base config of results/simulate/metrics.json",
        "counted_day_range": sim["config"]["counted_day_range"],
        "economics": sim["config"]["economics"],
        "by_store": {
            scope: {r.policy: {k: getattr(r, k) for k in [*KPI_COLS, "units_lost", "units_demand"]} for r in g.itertuples()}
            for scope, g in summary[summary.scope != "all"].groupby("scope", sort=True)
        },
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, indent=2) + "\n")


def build_sensitivity(sim: dict) -> pd.DataFrame:
    rows = []
    for c in sim["sensitivity_one_factor"]:
        rows += [
            {"case": c["case"], "policy": p, "kind": "one_factor", "margin": None, "shelf_life": None, **c[p]}
            for p in ("a", "b", "c1", "d")
        ]
    for c in sim["sensitivity_margin_x_shelf_life"]:
        case = f"margin {c['margin']:g} · shelf life {c['shelf_life']}"
        rows += [
            {"case": case, "policy": p, "kind": "grid", "margin": c["margin"], "shelf_life": c["shelf_life"], **c[p]}
            for p in ("a", "b", "c1", "d")
        ]
    return pd.DataFrame(rows)[["case", "policy", "kind", "margin", "shelf_life", *KPI_COLS]]


def build_frontier(sim: dict) -> pd.DataFrame:
    return pd.DataFrame([{"curve": c, **r} for c, pts in sim["frontier_shelf_life_3"].items() for r in pts])[
        ["curve", "level", "waste_pct", "fill_rate_pct", "profit_after_penalty"]
    ]


# ---------------------------------------------------------------------------------------------------------- stock
def build_stock_modes(hmm: dict) -> pd.DataFrame:
    rows = [{"mode": m, "label": STOCK_MODE_LABEL[m], **v, "synthetic": True} for m, v in hmm["modes"].items()]
    return pd.DataFrame(rows)[["mode", "label", *KPI_COLS, "stock_mae_units", "synthetic"]]


def build_stock_trace(path: Path) -> pd.DataFrame:
    return pd.read_parquet(path)[
        ["series_id", "day", "true_stock", "book_stock", "filtered_stock", "counted_stock", "loss_units"]
    ]


# ----------------------------------------------------------------------------------------------- pilot, provenance
def build_pilot_readout(pilot: dict) -> pd.DataFrame:
    cols = [
        "metric",
        "unit",
        "pilot_pre",
        "pilot_post",
        "control_pre",
        "control_post",
        "did",
        "did_ci_lo",
        "did_ci_hi",
        "true_effect",
        "note",
    ]
    return pd.DataFrame(pilot["rows"])[cols]


def build_run_metrics(results: Path) -> pd.DataFrame:
    rows = []
    for p in sorted(results.glob("*/metrics*.json")):
        step = p.parent.name + p.stem.removeprefix("metrics")  # metrics_h2.json -> forecast_h2
        raw = p.read_bytes()
        rows.append(
            {
                "step": step,
                "path": str(p.relative_to(results.parent)),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "metrics": json.loads(raw),
            }
        )
    return pd.DataFrame(rows)


# ------------------------------------------------------------------------------------------------------------ all
def build_all(root: Path = ROOT) -> dict[str, pd.DataFrame]:
    """Every table of schema.sql, in foreign-key order."""
    from . import pilot as pilot_mod

    data, results = root / "data", root / "results"
    sub = pd.read_parquet(data / "subset.parquet")
    dem = pd.read_parquet(data / "demand.parquet")
    sim = read_json(results / "simulate" / "metrics.json")
    ledger = pd.read_parquet(data / "replay_days.parquet")
    series = build_series(sub, dem)
    replay_days, replay_summary = build_replay(ledger, series, sim)
    write_store_metrics(replay_summary, sim, results / "replay_by_store" / "metrics.json")
    pilot_path = results / "pilot" / "metrics.json"
    if not pilot_path.exists():
        pilot_mod.write(pilot_mod.compute(ledger, series, sim), pilot_path)
    return {
        "stores": build_stores(sub),
        "series": series,
        "series_days": build_series_days(sub, dem),
        "forecasts": build_forecasts(data),
        "orders": build_orders(data / "orders_explain.json", results / "order" / "orders.csv"),
        "policies": build_policies(sim),
        "replay_days": replay_days,
        "replay_summary": replay_summary,
        "sensitivity": build_sensitivity(sim),
        "frontier": build_frontier(sim),
        "stock_modes": build_stock_modes(read_json(results / "stock_hmm" / "metrics.json")),
        "stock_trace": build_stock_trace(data / "stock_trace.parquet"),
        "pilot_readout": build_pilot_readout(read_json(pilot_path)),
        "run_metrics": build_run_metrics(results),
    }
