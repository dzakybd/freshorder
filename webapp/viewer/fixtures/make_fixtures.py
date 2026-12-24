"""Generate webapp/viewer/fixtures/api/*.json from the real data and results/ (read-only). Fake values are labelled."""
import csv
import json
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(sys.argv[1])
sys.path.insert(0, str(ROOT / "scripts"))
from fresh_core import TAUS, UNIT_SCALE, Econ, _marginal_profit_integral, perishable_newsvendor_order, quantiles_to_scenarios  # noqa: E402

OUT = ROOT / "webapp/viewer/fixtures/api"
OUT.mkdir(parents=True, exist_ok=True)
D0 = date(2024, 3, 28)
FAKE = "FIXTURE ONLY: values in this file are invented placeholders, not results. The live API serves real data."


def dt(day):
    return (D0 + timedelta(days=int(day))).isoformat()


def r(x, n=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), n)


def dump(name, obj):
    (OUT / f"{name}.json").write_text(json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


M = {k: json.loads((ROOT / f"results/{k}/metrics.json").read_text()) for k in ["audit", "fetch", "uncensor", "forecast", "order", "simulate", "stock_hmm"]}
sim, fetch = M["simulate"], M["fetch"]
sub = pd.read_parquet(ROOT / "data/subset.parquet")
dem = pd.read_parquet(ROOT / "data/demand.parquet")

# ---- series rows (same logic as audit.py) ----
g = sub.groupby("series_id")
first = g.first()
nz = g.sale_amount.apply(lambda s: (s > 0).sum())
adi = g.size() / nz.replace(0, np.nan)
cv2 = sub[sub.sale_amount > 0].groupby("series_id").sale_amount.agg(lambda s: (s.std(ddof=0) / s.mean()) ** 2).reindex(adi.index)
cls = np.where(adi < 1.32, np.where(cv2 < 0.49, "smooth", "erratic"), np.where(cv2 < 0.49, "intermittent", "lumpy"))
oos_share = g.stock_hour6_22_cnt.apply(lambda s: (s > 0).mean())
mean_dem = dem.groupby("series_id").demand.mean() * UNIT_SCALE
SERIES = {}
for i, sid in enumerate(adi.index):
    f = first.loc[sid]
    SERIES[int(sid)] = {
        "series_id": int(sid),
        "label": f"S{int(f.store_id)} · SKU {int(f.product_id)} · cat {int(f.first_category_id)}/{int(f.second_category_id)}",
        "store_id": int(f.store_id), "product_id": int(f.product_id),
        "cat1": int(f.first_category_id), "cat2": int(f.second_category_id), "cat3": int(f.third_category_id),
        "mean_sales": r(g.sale_amount.mean().loc[sid] * UNIT_SCALE, 3), "mean_demand": r(mean_dem.loc[sid], 3),
        "adi": r(adi.loc[sid]), "cv2": r(cv2.loc[sid]), "sb_class": str(cls[i]), "oos_day_share": r(oos_share.loc[sid]),
    }
assert pd.Series([s["sb_class"] for s in SERIES.values()]).value_counts().to_dict() == M["audit"]["intermittency"]["classes"]

prov = {
    "dataset": fetch["dataset"], "revision": fetch["revision"], "license": fetch["license"], "public": True,
    "city_id": fetch["subset"]["city_id"], "store_ids": sorted(fetch["subset"]["store_ids"]),
    "n_series": fetch["subset"]["n_series"], "n_series_days": fetch["subset"]["n_rows"], "n_days": fetch["subset"]["n_days"],
    "first_date": fetch["subset"]["first_date"], "last_date": fetch["subset"]["last_date"],
}
roi = sim["roi_extrapolation"]
assumptions = {k: roi["assumptions"][k] for k in ["price_per_unit_currency", "unit_cost_share_of_price", "counted_days", "stores", "skus_per_store", "note"]}
assumptions["unit_scale"] = sim["config"]["unit_scale"]

KIND = {"a": "baseline", "a2": "baseline", "b": "baseline", "c1": "model", "c0": "model", "c": "model", "d": "model", "o": "oracle"}
MATCHED_LABEL = {"a_matched": "a  naive, multiplier tuned to d's fill rate", "b_matched": "b  safety stock, service level tuned to d's fill rate"}
MKEYS = ["waste_pct", "lost_sales_pct", "fill_rate_pct", "gross_margin", "gross_margin_pct_of_sales", "profit_after_switch_penalty", "units_sold", "units_wasted"]


def pm(pid, d, label=None, kind=None):
    out = {"policy": pid, "label": label or d["label"], "kind": kind or KIND[pid]}
    out.update({k: r(d[k]) for k in MKEYS})
    out["parameter"] = r(d.get("parameter"), 6)
    out["parameter_meaning"] = d.get("parameter_meaning")
    return out


POLICIES = [pm(p, d) for p, d in sim["policies"].items()] + [pm(p, d, MATCHED_LABEL[p], "matched") for p, d in sim["matched_fill_rate_to_d"].items()]
comparisons = {k: {m: [r(x) for x in v] for m, v in c.items()} for k, c in sim["paired_bootstrap_over_series_95ci"].items() if k != "n_boot"}
FRONTIER_LABEL = {"b_normal": "b  point + safety stock, service level swept", "c_sorted": "c  newsvendor, LightGBM quantiles, level swept", "d_conf": "d  newsvendor, conformal quantiles, level swept"}

dump("health", {"ok": True, "db": True, "model": "deepseek-v4.1-flash-1214"})
dump("overview", {
    "today": {"day": 80, "dt": dt(80)}, "provenance": prov, "assumptions": assumptions,
    "headline": next(p for p in POLICIES if p["policy"] == "d"),
    "matched": [p for p in POLICIES if p["kind"] == "matched"],
    "comparisons": comparisons,
    "frontier": [{"curve": c, "label": FRONTIER_LABEL[c], "points": [{k: r(v) for k, v in pt.items()} for pt in pts]}
                 for c, pts in sim["frontier_shelf_life_3"].items()],
    "roi": {"per_store_per_year": {k: {m: r(x, 2) for m, x in v.items()} for k, v in roi["per_store_per_year"].items()}},
})

# ---- audit ----
heat = []
for store, s in sub.groupby("store_id"):
    S = np.stack(s.hours_stock_status.to_numpy()).astype(float)
    frame = pd.DataFrame(S).assign(day=s.day.to_numpy()).groupby("day").mean().sort_index()
    heat.append({"store_id": int(store), "oos_share": [[r(v, 3) for v in row] for row in frame.to_numpy()]})
oc = M["order"]["constraints"]
missing = [
    {"item": "unit cost and price", "in_data": False, "how_handled": f"assumed: price {M['order']['economics']['price']}, cost {M['order']['economics']['cost']} per unit (formula units)"},
    {"item": "case pack", "in_data": False, "how_handled": f"assumed {oc['pack_units']:g} units"},
    {"item": "shelf life", "in_data": False, "how_handled": f"assumed {oc['shelf_life_days']} days; sensitivity covers 1, 2, 3, 5"},
    {"item": "lead time", "in_data": False, "how_handled": f"assumed {oc['lead_time_days']} day"},
    {"item": "stock on hand", "in_data": False, "how_handled": "simulated in the replay; stock reliability tested on synthetic book stock"},
    {"item": "write-offs", "in_data": False, "how_handled": "waste is simulated by FIFO replay with the assumed shelf life"},
    {"item": "product names", "in_data": False, "how_handled": "series are labelled by store, SKU id and category ids"},
    {"item": "hourly stockout flags", "in_data": True, "how_handled": "used to recover demand in out-of-stock hours"},
]
uc = M["uncensor"]
dump("audit", {
    "provenance": prov, "metrics": M["audit"],
    "uncensor": {"n_cases": uc["synthetic_check"]["n_cases"], "censored_cases": uc["synthetic_check"]["censored_cases"], "real_data": uc["real_data"]},
    "missing": missing, "heatmaps": heat,
})

# ---- stores, series ----
dump("stores", [{"store_id": int(s), "label": f"S{int(s)}", "city_id": 0, "n_series": int(n), "kpis": None}
                          for s, n in sorted(fetch["subset"]["skus_per_store"].items(), key=lambda kv: int(kv[0]))])
s18 = sorted([s for s in SERIES.values() if s["store_id"] == 18], key=lambda s: -s["mean_demand"])
dump("series", {"total": len(s18), "limit": 25, "offset": 0, "items": s18[:25]})

SID = 0
sd = sub[sub.series_id == SID].sort_values("day")
dd = dem[dem.series_id == SID].set_index("day")
days = []
for _, row in sd.iterrows():
    d = dd.loc[row.day]
    days.append({
        "day": int(row.day), "dt": dt(row.day), "sales": r(row.sale_amount * UNIT_SCALE, 3), "demand": r(d.demand * UNIT_SCALE, 3),
        "demand_pooled": r(d.demand_pooled * UNIT_SCALE, 3), "share_in": r(d.share_in), "oos_hours": int(row.stock_hour6_22_cnt),
        "low_conf": bool(d.share_in < uc["method"]["min_share"]), "discount": r(row.discount), "holiday": bool(row.holiday_flag),
        "activity": bool(row.activity_flag),
        "hours_sale": [r(v * UNIT_SCALE, 3) for v in row.hours_sale], "hours_oos": [int(v) for v in row.hours_stock_status],
    })
dump("series_days", {"series": SERIES[SID], "days": days})

# ---- forecast ----
z = {h: np.load(ROOT / f"data/forecast_h{h}.npz") for h in (1, 3)}
z1 = z[1]
rows = np.where((z1["sid"] == SID) & (z1["origin"] >= 54) & (z1["origin"] <= 95))[0]
pts, inside = [], []
for i in rows:
    q = z1["Q_lgbm_conf"][i] * UNIT_SCALE
    y = z1["y"][i] * UNIT_SCALE
    pts.append({"origin": int(z1["origin"][i]), "target_day": int(z1["origin"][i]) + 1, "target_dt": dt(z1["origin"][i] + 1),
                "y": r(y, 3), "y_obs": r(z1["y_obs"][i] * UNIT_SCALE, 3), "clean": bool(z1["clean"][i]), "q": [r(v, 3) for v in q]})
    inside.append(q[1] <= y <= q[17])
raw = z1["Q_lgbm_raw"][rows] * UNIT_SCALE
cross = np.where((np.diff(raw, axis=1) < 0).any(1))[0]
ex = None
if len(cross):
    j = cross[np.argmax((np.minimum(np.diff(raw[cross], axis=1), 0)).sum(1) * -1)]
    ex = {"origin": int(z1["origin"][rows[j]]), "raw": [r(v, 3) for v in raw[j]], "sorted": [r(v, 3) for v in np.sort(raw[j])]}
dump("series_forecast", {
    "series": SERIES[SID], "model": "lgbm_conf", "horizon": 1, "levels": [r(t, 2) for t in TAUS],
    "scored_origins": M["forecast"]["scored_origins"], "points": pts, "coverage_80": r(np.mean(inside)),
    "coverage_80_all": r(M["forecast"]["all_days"]["lgbm_conf"]["coverage_80"]), "crossing_example": ex,
})

# ---- orders (exact order.py defaults, origin 80) ----
ORIGIN = 80
econ = Econ(1.0, 0.70, 0.0, 0.6, 1.0)
r1, r3 = np.where(z1["origin"] == ORIGIN)[0], np.where(z[3]["origin"] == ORIGIN)[0]
scen_h = quantiles_to_scenarios(z1["Q_lgbm_conf"][r1] * UNIT_SCALE, TAUS)
scen_w = quantiles_to_scenarios(z[3]["Q_lgbm_conf"][r3] * UNIT_SCALE, TAUS)
md = z1["scale"][r1] / 1 * UNIT_SCALE
ip, cap = 0.4 * md, 2.0 * md
free = perishable_newsvendor_order(scen_h, scen_w, ip, econ, pack=1e-6, cap=None)
capped = perishable_newsvendor_order(scen_h, scen_w, ip, econ, pack=1e-6, cap=cap)
packed = perishable_newsvendor_order(scen_h, scen_w, ip, econ, pack=6.0, cap=cap)
assert abs(packed["q"].sum() - M["order"]["result"]["total_units_ordered"]) < 1e-6
csvrows = {int(x["series_id"]): x for x in csv.DictReader(open(ROOT / "results/order/orders.csv"))}
sids = z1["sid"][r1]
items = []
for k, sid in enumerate(sids):
    c, s = csvrows[int(sid)], SERIES[int(sid)]
    assert float(c["order_units"]) == packed["q"][k]
    items.append({"series_id": int(sid), "label": s["label"], "store_id": s["store_id"], "cat1": s["cat1"],
                  "ip": float(c["inventory_position"]), "median_demand": float(c["median_demand"]), "order_units": float(c["order_units"]),
                  "packs": int(c["packs"]), "cap_binds": bool(capped["q_cont"][k] > capped["q_cont_capped"][k] + 1e-9),
                  "expected_profit": float(c["expected_profit"])})
eco = M["order"]["economics"]
economics = {"price": eco["price"], "cost": eco["cost"], "salvage": eco["salvage"], "switch_prob": eco["switch_prob"],
             "underage_cost": r(eco["underage_cost"]), "overage_cost": r(eco["overage_cost"]),
             "single_period_critical_ratio": r(eco["single_period_critical_ratio"]), **{k: v for k, v in oc.items()}}
tot = {"n_series": len(items), "total_units_ordered": M["order"]["result"]["total_units_ordered"],
       "total_packs": int(sum(i["packs"] for i in items)), "expected_profit": r(M["order"]["result"]["expected_profit_packed_neighbour_eval"], 3),
       "series_capped_share": r(M["order"]["result"]["series_capped_by_shelf_share"]),
       "series_zero_order_share": r(M["order"]["result"]["series_with_zero_order_share"])}
top = sorted(items, key=lambda i: -i["order_units"])[:25]
dump("orders", {"origin": ORIGIN, "dt": dt(ORIGIN), "economics": economics, "totals": tot, "items": top})

k = int(np.where(sids == SID)[0][0])
kk = np.floor(capped["q_cont_capped"][k] / 6.0)
kmax = np.floor(max(cap[k] - ip[k], 0) / 6.0)
cand = np.array([min(kk, kmax), min(kk + 1, kmax)]) * 6.0
ep = _marginal_profit_integral(ip[k:k + 1], ip[k:k + 1, None] + cand[None, :], scen_h[k:k + 1], scen_w[k:k + 1], econ)[0]
grid = np.arange(0, np.ceil(np.quantile(scen_h[k], 0.9) * 1.5) + 1, 1.0)
curve = _marginal_profit_integral(ip[k:k + 1], ip[k:k + 1, None] + grid[None, :], scen_h[k:k + 1], scen_w[k:k + 1], econ)[0]
chosen_units = packed["q"][k]
neigh = [{"units": float(u), "packs": int(u / 6), "expected_profit": r(e, 3), "chosen": bool(u == chosen_units)} for u, e in zip(cand, ep)]
c = csvrows[SID]
other = [n for n in neigh if not n["chosen"]]
reason = (f"Order {int(c['packs'])} packs ({float(c['order_units']):g} units): the unconstrained optimum adds {free["q_cont"][k]:.1f} units to the {ip[k]:.1f} on hand"
          + (", the shelf cap does not bind" if not items[k]["cap_binds"] else ", cut to the shelf cap")
          + (f", and {float(c['order_units']):g} units earns more than {other[0]['units']:g} ({neigh[[n['chosen'] for n in neigh].index(True)]['expected_profit']} vs {other[0]['expected_profit']})." if other else "."))
dump("order_explain", {
    "series": SERIES[SID], "origin": ORIGIN, "dt": dt(ORIGIN), "ip": r(ip[k], 3), "median_demand": float(c["median_demand"]),
    "cu": r(econ.underage), "co": r(econ.overage), "critical_ratio": r(econ.critical_ratio), "levels": [r(t, 2) for t in TAUS],
    "dh_q": [r(v, 3) for v in z1["Q_lgbm_conf"][r1][k] * UNIT_SCALE], "dw_q": [r(v, 3) for v in z[3]["Q_lgbm_conf"][r3][k] * UNIT_SCALE],
    "q_cont": r(free["q_cont"][k], 3), "q_cont_capped": r(capped["q_cont_capped"][k], 3), "cap": r(cap[k], 3), "cap_binds": items[k]["cap_binds"],
    "pack": 6.0, "neighbours": neigh, "order_units": float(c["order_units"]), "packs": int(c["packs"]), "expected_profit": float(c["expected_profit"]),
    "reason": reason, "curve": {"units": [float(x) for x in grid], "expected_profit": [r(v, 3) for v in curve]},
})

# ---- replay ----
dump("replay_summary", {"scope": "all", "counted_days": sim["config"]["counted_days"], "day_range": sim["config"]["counted_day_range"],
                        "policies": POLICIES, "comparisons": comparisons})
rng = np.random.default_rng(0)
dem_days = dd.loc[55:92, "demand"].to_numpy() * UNIT_SCALE
rp = []
for pol, lab in [("b_matched", MATCHED_LABEL["b_matched"]), ("d", sim["policies"]["d"]["label"])]:
    ds = []
    for j, day in enumerate(range(55, 93)):
        de = float(dem_days[j])
        deliv = float(np.ceil(de * rng.uniform(0.8, 1.3) / 6) * 6)
        sold = min(de, deliv)
        ds.append({"day": day, "dt": dt(day), "delivered": deliv, "sold": r(sold, 3), "wasted": r(max(deliv - de, 0) * 0.2, 3),
                   "lost": r(de - sold, 3), "demand": r(de, 3), "on_hand_end": r(max(deliv - sold, 0) * 0.8, 3)})
    T = {k: r(sum(x[k] for x in ds), 3) for k in ["delivered", "sold", "wasted", "lost", "demand"]}
    T["fill_rate_pct"] = r(100 * T["sold"] / T["demand"], 3)
    T["waste_pct"] = r(100 * T["wasted"] / T["delivered"], 3)
    rp.append({"policy": pol, "label": lab, "days": ds, "totals": T})
dump("replay_series", {"_fixture": FAKE + " (demand is the real recovered demand of series 0; delivered/sold/wasted/lost/on_hand_end are invented until simulate.py --export-ledger exists)",
                       "series": SERIES[SID], "policies": rp})

# ---- sensitivity ----
srows = []
for c_ in sim["sensitivity_one_factor"]:
    for p in ["a", "b", "c1", "d"]:
        srows.append({"case": c_["case"], "kind": "one_factor", "policy": p, "margin": None, "shelf_life": None, **{k: r(c_[p][k]) for k in MKEYS}})
for c_ in sim["sensitivity_margin_x_shelf_life"]:
    for p in ["a", "b", "c1", "d"]:
        srows.append({"case": f"margin {c_['margin']:g} · shelf life {c_['shelf_life']}", "kind": "grid", "policy": p,
                      "margin": c_["margin"], "shelf_life": c_["shelf_life"], **{k: r(c_[p][k]) for k in MKEYS}})
cf = sim["config"]
dump("sensitivity", {"base": {"margin": cf["margin"], "shelf_life": cf["shelf_life"], "lead": cf["lead"], "review": cf["review"], "pack": cf["pack"]}, "rows": srows})

# ---- stock ----
st = M["stock_hmm"]
MODE_LABEL = {"truth": "true stock known (best case)", "book": "book stock, never corrected", "book_reset": "book stock, reset at each count", "hmm": "HMM-filtered stock"}
trace = []
true_s = 20.0
for day in range(55, 93):
    loss = float(r(true_s * 0.4, 3)) if rng.random() < 0.15 else None
    true_s = max(true_s - (loss or 0) + rng.normal(0, 3), 0)
    trace.append({"day": day, "true_stock": r(true_s, 3), "book_stock": r(true_s + 5 + 0.2 * (day - 55), 3), "filtered_stock": r(true_s + rng.normal(0, 1), 3),
                  "counted_stock": r(true_s + rng.normal(0, 1), 3) if (day - 55) % 3 == 0 else None, "loss_units": loss})
dump("stock", {
    "_fixture": "modes and corruption are real (results/stock_hmm/metrics.json); trace points are invented until stock_hmm.py --export-trace exists.",
    "synthetic": True, "banner": "SYNTHETIC: the book-stock errors here are simulated, not observed in the client's data.",
    "policy": st["policy"], "corruption": st["corruption"],
    "modes": [{"mode": m, "label": MODE_LABEL[m], **{k: r(v[k]) for k in MKEYS + ["stock_mae_units"]}} for m, v in st["modes"].items()],
    "series_ids": [SID], "trace": {"series": SERIES[SID], "points": trace},
})

# ---- pilot (all fake) ----
dump("pilot", {
    "_fixture": FAKE, "available": True, "simulated": True,
    "design": {"pilot_stores": [18, 235], "control_stores": [182, 263], "pilot_policy": "d", "control_policy": "b", "pre_days": [55, 73], "post_days": [74, 92]},
    "rows": [{"metric": "waste_pct", "unit": "pp", "pilot_pre": 1.11, "pilot_post": 0.99, "control_pre": 1.11, "control_post": 1.11, "did": -0.12,
              "did_ci_lo": -0.99, "did_ci_hi": 0.75, "true_effect": -0.11, "note": "FAKE fixture row"}],
    "note": "Simulated pilot: 2 pilot vs 2 control stores is underpowered by design; this shows the readout method, not evidence.",
})

# ---- brief ----
it18 = [i for i in items if i["store_id"] == 18]
top5 = sorted(it18, key=lambda i: -i["order_units"])[:5]
md_lines = [f"# Store S18 brief, {dt(ORIGIN)} (day {ORIGIN})", "",
            "Public data (FreshRetailNet-50K, CC BY 4.0), presented as the client's extract.", "",
            f"- Series: {len(it18)}", f"- Order today: {sum(i['order_units'] for i in it18):g} units in {sum(i['packs'] for i in it18)} packs",
            f"- Shelf cap binds on {sum(i['cap_binds'] for i in it18)} series",
            f"- Expected profit of today's order: {sum(i['expected_profit'] for i in it18):.1f} (formula units: price 1.0, cost 0.70 per unit)", "",
            "| Series | Units | Packs |", "|---|---:|---:|"] + [f"| {i['label']} | {i['order_units']:g} | {i['packs']} |" for i in top5]
dump("brief", {"markdown": "\n".join(md_lines) + "\n"})

# ---- auth / db ----
dump("auth_status", {"enabled": False, "authenticated": True})
psql = ["psql", "-h", "localhost", "-p", "5442", "-d", "freshorder", "-tAF", "\t", "-c"]
cols = subprocess.run(psql + [
    "SELECT table_name, column_name, CASE WHEN data_type = 'ARRAY' THEN replace(udt_name, '_', '') || '[]' ELSE data_type END "
    "FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"], capture_output=True, text=True, check=True).stdout
pk = subprocess.run(psql + [
    "SELECT tc.table_name, kcu.column_name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu "
    "USING (constraint_name, table_schema) WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public' ORDER BY kcu.ordinal_position"],
    capture_output=True, text=True, check=True).stdout
fk = subprocess.run(psql + [
    "SELECT tc.table_name, kcu.column_name, ccu.table_name, ccu.column_name FROM information_schema.table_constraints tc "
    "JOIN information_schema.key_column_usage kcu USING (constraint_name, table_schema) "
    "JOIN information_schema.constraint_column_usage ccu USING (constraint_name, table_schema) WHERE tc.constraint_type = 'FOREIGN KEY'"],
    capture_output=True, text=True, check=True).stdout
version = subprocess.run(psql + ["SHOW server_version"], capture_output=True, text=True, check=True).stdout.strip()
C, P, F = {}, {}, {}
for line in cols.strip().splitlines():
    t, c_, ty = line.split("\t")
    C.setdefault(t, []).append({"name": c_, "type": ty})
for line in pk.strip().splitlines():
    t, c_ = line.split("\t")
    P.setdefault(t, []).append(c_)
for line in fk.strip().splitlines():
    t, c_, rt, rc = line.split("\t")
    F.setdefault(t, []).append({"column": c_, "ref_table": rt, "ref_column": rc, "enforced": True})
n_fc = sum(int((np.load(ROOT / f"data/forecast_h{h}.npz")["origin"] >= 0).sum()) for h in range(1, 6)) + 2 * len(z1["origin"])
ROWS = {"stores": 4, "series": 647, "series_days": 62759, "forecasts": n_fc, "orders": 647, "policies": 10,
        "replay_days": 10 * 647 * 38, "replay_summary": 10 * 5, "sensitivity": len(srows), "frontier": 27, "stock_modes": 4,
        "stock_trace": None, "pilot_readout": None, "run_metrics": 11}
DESC = {
    "stores": "The client's 4 stores (public FreshRetailNet-50K, city 0).",
    "series": "One row per store x SKU: category ids, label, mean sales and recovered demand, demand class, stockout share.",
    "series_days": "Daily sales, recovered demand, stockout hours and the 24 hourly values per series.",
    "forecasts": "Quantile forecasts (19 levels) per series, origin, model and horizon, with the recovered-demand target.",
    "orders": "Recommended order per series and decision day, with everything needed to explain it.",
    "policies": "The ordering policies compared in the replay.",
    "replay_days": "Day-by-day replay ledger: delivered, sold, wasted, lost, recovered demand and stock per policy and series.",
    "replay_summary": "Replay KPIs per policy, for all stores and per store.",
    "sensitivity": "Replay KPIs when one assumption changes, and over the margin x shelf-life grid.",
    "frontier": "Waste vs fill rate as the service level is swept, shelf life 3.",
    "stock_modes": "SYNTHETIC: replay KPIs when the book stock drifts, per stock-estimation mode.",
    "stock_trace": "SYNTHETIC: true, book, filtered and counted stock per series and day.",
    "pilot_readout": "SIMULATED pilot vs control difference-in-differences readout.",
    "run_metrics": "Every results/*/metrics.json, verbatim, for provenance.",
}
ORDER = list(DESC)
dump("db_schema", [{"table": t, "description": DESC[t], "rows": ROWS[t] if ROWS[t] is not None else 0, "primary_key": P.get(t, []),
                    "links": F.get(t, []), "columns": C[t]} for t in ORDER])
scol = C["series"]
page_rows = [[SERIES[sid].get(c_["name"]) for c_ in scol] for sid in sorted(SERIES)[:25]]
dump("db_page", {"table": "series", "columns": scol, "rows": page_rows, "total": 647, "page": 1, "pages": 26, "size": 25,
                 "sort": None, "desc": False, "elapsed_ms": 4.2})
dump("db_connection", {"postgres": f"PostgreSQL {version}", "host": "localhost", "port": 5442, "database": "freshorder", "user": "fresh_reader",
                       "uri_masked": "postgresql://fresh_reader:••••••••@localhost:5442/freshorder"})

# ---- agent ----
top18 = sorted(it18, key=lambda i: -i["order_units"])[:5]
dump("agent_chat", {
    "answer": (f"Store S18 orders {sum(i['order_units'] for i in it18):g} units today (day {ORIGIN}, {dt(ORIGIN)}) across {len(it18)} series. "
               f"The five largest orders are below; the largest is {top18[0]['label']} at {top18[0]['order_units']:g} units ({top18[0]['packs']} packs). "
               "Expected profit uses the assumed price 1.0 and cost 0.70 per unit. I opened the Orders tab on S18."),
    "actions": [{"type": "navigate", "tab": "orders", "store_id": 18, "series_id": top18[0]["series_id"], "policy": None}],
    "charts": [{"type": "bar", "title": "Order today, units (S18, top 5)", "x": [i["label"] for i in top18], "series": [{"name": "units", "y": [i["order_units"] for i in top18]}]}],
    "tables": [{"title": "Largest orders, S18, day 80", "columns": ["Series", "Units", "Packs", "Cap binds", "Expected profit"],
                "rows": [[i["label"], i["order_units"], i["packs"], i["cap_binds"], i["expected_profit"]] for i in top18]}],
    "tool_calls": [{"name": "top_orders", "args": {"store_id": 18, "by": "order_units"}}, {"name": "make_table", "args": {"title": "Largest orders, S18, day 80"}},
                   {"name": "ui_action", "args": {"tab": "orders", "store_id": 18, "series_id": top18[0]["series_id"]}}],
})
dump("agent_chat_fallback", {"answer": "This is the **mock agent**: canned answers stand in for the live backend. Ask what store S18 should order today to see a table, a chart and a tab switch.",
                             "actions": [], "charts": [], "tables": [], "tool_calls": []})
print("ok", sorted(p.name for p in OUT.glob("*.json")))
