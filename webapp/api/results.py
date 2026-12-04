"""Read-side queries behind the domain endpoints: shared by the API (``api.main``) and the agent tools (``api.tools``).

Everything goes through the read-only role (``api.db``) and is deterministic: no LLM is involved. Numbers come from the
tables or from ``run_metrics`` (every results/*/metrics.json, verbatim); nothing here invents or rounds away a value.
Shapes follow docs/api-contract.md and webapp/viewer/src/types.ts.
"""

from __future__ import annotations

import threading
import time
from datetime import date, timedelta

from api import db

D0 = date(2024, 3, 28)  # day 0
TODAY = 80  # "today" in the console: the origin results/order/orders.csv uses
LEVELS_DEFAULT_N = 19
SORTED_POLICIES = ("a", "a2", "b", "c1", "c0", "c", "d", "o", "a_matched", "b_matched")
KIND = {"a": "baseline", "a2": "baseline", "b": "baseline", "c1": "model", "c0": "model", "c": "model", "d": "model",
        "o": "oracle", "a_matched": "matched", "b_matched": "matched"}  # fmt: skip
MATCHED_LABEL = {
    "a_matched": "a  naive, multiplier tuned to d's fill rate",
    "b_matched": "b  safety stock, service level tuned to d's fill rate",
}
FRONTIER_LABEL = {
    "b_normal": "b  point + safety stock, service level swept",
    "c_sorted": "c  newsvendor, LightGBM quantiles, level swept",
    "d_conf": "d  newsvendor, conformal quantiles, level swept",
}
MODE_LABEL = {
    "truth": "true stock known (best case)",
    "book": "book stock, never corrected",
    "book_reset": "book stock, reset at each count",
    "hmm": "HMM-filtered stock",
}
STOCK_BANNER = "SYNTHETIC: the book-stock errors here are simulated, not observed in the client's data."
PILOT_NOTE = (
    "Simulated pilot: 2 pilot vs 2 control stores is underpowered by design; this shows the readout method, not evidence."
)
PUBLIC_NOTE = "Public data (FreshRetailNet-50K, CC BY 4.0), presented as the client's extract."
MKEYS = ("waste_pct", "lost_sales_pct", "fill_rate_pct", "gross_margin", "gross_margin_pct_of_sales",
         "profit_after_switch_penalty", "units_sold", "units_wasted")  # fmt: skip
SERIES_COLS = ("series_id, label, store_id, product_id, cat1, cat2, cat3, mean_sales, mean_demand, adi, cv2, sb_class, "
               "oos_day_share")  # fmt: skip
SERIES_SORTS = ("series_id", "mean_sales", "mean_demand", "oos_day_share", "adi", "cv2")
ORDER_SORTS = ("order_units", "packs", "expected_profit", "cap_binds", "series_id")
FORECAST_MODELS = ("lgbm_conf", "ma7_rec", "lgbm_raw")
CACHE_TTL_S = 600


class NotFound(LookupError):
    """Unknown id (series, store, origin...): the API answers 404."""


# Small TTL cache for data that only changes when the loader runs again


_cache: dict[tuple, tuple[float, object]] = {}
_lock = threading.Lock()


def _cached(key: tuple, build):
    with _lock:
        hit = _cache.get(key)
        if hit and time.monotonic() - hit[0] < CACHE_TTL_S:
            return hit[1]
    value = build()
    with _lock:
        _cache[key] = (time.monotonic(), value)
    return value


def clear_cache() -> None:
    with _lock:
        _cache.clear()


# Helpers


def dt(day: int) -> str:
    return (D0 + timedelta(days=int(day))).isoformat()


def metrics(step: str) -> dict:
    """One results/*/metrics.json as loaded into run_metrics ({} when the step was not loaded)."""

    def build():
        rows = db.query("SELECT metrics FROM run_metrics WHERE step = :s", s=step)
        return rows[0]["metrics"] if rows else {}

    return _cached(("metrics", step), build)


def _sort_clause(sort: str | None, allowed: tuple[str, ...], default: str, prefix: str = "") -> str:
    sort = sort or default
    desc = sort.startswith("-")
    name = sort.removeprefix("-")
    if name not in allowed:
        raise ValueError(f"sort must be one of {', '.join(allowed)} (prefix - for descending).")
    return f"{prefix}{name} {'DESC' if desc else 'ASC'} NULLS LAST"


def policy_meta() -> dict[str, dict]:
    """policy -> {label, description, kind, sort_order, params} from the policies table."""
    rows = _cached(("policies",), lambda: db.query("SELECT * FROM policies ORDER BY sort_order, policy"))
    return {r["policy"]: r for r in rows}


def _label(pid: str, fallback: str | None = None) -> str:
    meta = policy_meta().get(pid)
    return meta["label"] if meta else (fallback or MATCHED_LABEL.get(pid) or pid)


def _kind(pid: str) -> str:
    meta = policy_meta().get(pid)
    return meta["kind"] if meta else KIND.get(pid, "model")


def _matched_params(pid: str) -> tuple[float | None, str | None]:
    m = metrics("simulate").get("matched_fill_rate_to_d", {}).get(pid)
    return (m.get("parameter"), m.get("parameter_meaning")) if m else (None, None)


def _policy_metrics(pid: str, values: dict, label: str | None = None) -> dict:
    parameter, meaning = _matched_params(pid)
    out = {"policy": pid, "label": _label(pid, label), "kind": _kind(pid)}
    out.update({k: values.get(k) for k in MKEYS})
    out["parameter"], out["parameter_meaning"] = parameter, meaning
    return out


def sim_policies() -> list[dict]:
    """PolicyMetrics for every policy at scope 'all', straight from results/simulate/metrics.json."""
    sim = metrics("simulate")
    out = [_policy_metrics(p, d, d.get("label")) for p, d in sim.get("policies", {}).items()]
    out += [_policy_metrics(p, d) for p, d in sim.get("matched_fill_rate_to_d", {}).items()]
    order = {p: i for i, p in enumerate(SORTED_POLICIES)}
    return sorted(out, key=lambda r: order.get(r["policy"], 99))


def comparisons() -> dict:
    boot = metrics("simulate").get("paired_bootstrap_over_series_95ci", {})
    return {k: v for k, v in boot.items() if k != "n_boot"}


def provenance() -> dict:
    fetch = metrics("fetch")
    sub = fetch.get("subset", {})
    return {
        "dataset": fetch.get("dataset"),
        "revision": fetch.get("revision"),
        "license": fetch.get("license"),
        "public": True,
        "city_id": sub.get("city_id"),
        "store_ids": sorted(sub.get("store_ids", [])),
        "n_series": sub.get("n_series"),
        "n_series_days": sub.get("n_rows"),
        "n_days": sub.get("n_days"),
        "first_date": sub.get("first_date"),
        "last_date": sub.get("last_date"),
    }


def assumptions() -> dict:
    sim = metrics("simulate")
    a = sim.get("roi_extrapolation", {}).get("assumptions", {})
    keys = ("price_per_unit_currency", "unit_cost_share_of_price", "counted_days", "stores", "skus_per_store", "note")
    out = {k: a.get(k) for k in keys}
    out["unit_scale"] = sim.get("config", {}).get("unit_scale")
    return out


def today() -> dict:
    return {"day": TODAY, "dt": dt(TODAY)}


# Overview, audit


def frontier() -> list[dict]:
    rows = db.query("SELECT curve, level, waste_pct, fill_rate_pct, profit_after_penalty FROM frontier ORDER BY curve, level")
    curves: dict[str, list] = {}
    if rows:
        for r in rows:
            curves.setdefault(r.pop("curve"), []).append(r)
    else:  # table not loaded: the same numbers from the metrics file
        curves = metrics("simulate").get("frontier_shelf_life_3", {})
    return [{"curve": c, "label": FRONTIER_LABEL.get(c, c), "points": pts} for c, pts in curves.items()]


def overview() -> dict:
    policies = {p["policy"]: p for p in sim_policies()}
    if "d" not in policies:
        raise NotFound("The replay results (results/simulate/metrics.json) are not loaded.")
    roi = metrics("simulate").get("roi_extrapolation", {})
    return {
        "today": today(),
        "provenance": provenance(),
        "assumptions": assumptions(),
        "headline": policies["d"],
        "matched": [policies[p] for p in ("a_matched", "b_matched") if p in policies],
        "comparisons": comparisons(),
        "frontier": frontier(),
        "roi": {"per_store_per_year": roi.get("per_store_per_year", {})},
    }


def missing_fields() -> list[dict]:
    """What the extract does not contain, and how each gap is handled (values from results/order/metrics.json)."""
    order = metrics("order")
    eco, oc = order.get("economics", {}), order.get("constraints", {})
    return [
        {"item": "unit cost and price", "in_data": False,
         "how_handled": f"assumed: price {eco.get('price')}, cost {eco.get('cost')} per unit (formula units)"},
        {"item": "case pack", "in_data": False, "how_handled": f"assumed {oc.get('pack_units', 0):g} units"},
        {"item": "shelf life", "in_data": False,
         "how_handled": f"assumed {oc.get('shelf_life_days')} days; sensitivity covers 1, 2, 3, 5"},
        {"item": "lead time", "in_data": False, "how_handled": f"assumed {oc.get('lead_time_days')} day"},
        {"item": "stock on hand", "in_data": False,
         "how_handled": "simulated in the replay; stock reliability tested on synthetic book stock"},
        {"item": "write-offs", "in_data": False, "how_handled": "waste is simulated by FIFO replay with the assumed shelf life"},
        {"item": "product names", "in_data": False, "how_handled": "series are labelled by store, SKU id and category ids"},
        {"item": "hourly stockout flags", "in_data": True, "how_handled": "used to recover demand in out-of-stock hours"},
    ]  # fmt: skip


def store_ids() -> list[int]:
    return [r["store_id"] for r in _cached(("stores",), lambda: db.query("SELECT store_id FROM stores ORDER BY store_id"))]


def _check_store(store_id: int | None) -> None:
    if store_id is not None and store_id not in store_ids():
        raise NotFound(f"Unknown store_id {store_id}. Stores: {', '.join(map(str, store_ids()))}.")


def heatmaps(store_id: int | None = None) -> list[dict]:
    """Share of each store's series out of stock, [day][hour], from series_days.hours_oos."""

    def build():
        rows = db.query(
            "SELECT s.store_id, d.day, h.ord::int - 1 AS hour, avg(h.v)::float8 AS share "
            "FROM series_days d JOIN series s USING (series_id) "
            "CROSS JOIN LATERAL unnest(d.hours_oos) WITH ORDINALITY AS h(v, ord) "
            "GROUP BY 1, 2, 3 ORDER BY 1, 2, 3"
        )
        n_days = (db.query("SELECT max(day)::int AS n FROM series_days")[0]["n"] or -1) + 1
        grid = {s: [[0.0] * 24 for _ in range(n_days)] for s in store_ids()}
        for r in rows:
            grid.setdefault(r["store_id"], [[0.0] * 24 for _ in range(n_days)])[r["day"]][r["hour"]] = round(r["share"], 4)
        return [{"store_id": s, "oos_share": g} for s, g in sorted(grid.items())]

    maps = _cached(("heatmaps",), build)
    return [m for m in maps if store_id is None or m["store_id"] == store_id]


def audit(store_id: int | None = None) -> dict:
    _check_store(store_id)
    uc = metrics("uncensor")
    synth = uc.get("synthetic_check", {})
    return {
        "provenance": provenance(),
        "metrics": metrics("audit"),
        "uncensor": {
            "n_cases": synth.get("n_cases"),
            "censored_cases": synth.get("censored_cases", {}),
            "real_data": uc.get("real_data", {}),
        },
        "missing": missing_fields(),
        "heatmaps": heatmaps(store_id),
    }


# Stores and series


def store_rows() -> list[dict]:
    rows = db.query(
        "SELECT st.store_id, st.label, st.city_id, st.n_series, r.fill_rate_pct, r.waste_pct, r.profit_after_switch_penalty "
        "FROM stores st LEFT JOIN replay_summary r ON r.scope = st.store_id::text AND r.policy = 'd' ORDER BY st.store_id"
    )
    out = []
    for r in rows:
        kpis = None
        if r["fill_rate_pct"] is not None:
            kpis = {"policy": "d", **{k: r[k] for k in ("fill_rate_pct", "waste_pct", "profit_after_switch_penalty")}}
        out.append({k: r[k] for k in ("store_id", "label", "city_id", "n_series")} | {"kpis": kpis})
    return out


def series_row(series_id: int) -> dict:
    rows = db.query(f"SELECT {SERIES_COLS} FROM series WHERE series_id = :s", s=int(series_id))
    if not rows:
        raise NotFound(f"Unknown series_id {series_id}.")
    return rows[0]


def series_list(store_id: int | None = None, cat: int | None = None, sort: str | None = None, limit: int = 100,
                offset: int = 0) -> dict:  # fmt: skip
    order = _sort_clause(sort, SERIES_SORTS, "series_id")
    where = "WHERE (CAST(:st AS int) IS NULL OR store_id = :st) AND (CAST(:cat AS int) IS NULL OR cat1 = :cat)"
    total = db.query(f"SELECT count(*)::int AS n FROM series {where}", st=store_id, cat=cat)[0]["n"]
    items = db.query(
        f"SELECT {SERIES_COLS} FROM series {where} ORDER BY {order}, series_id LIMIT :lim OFFSET :off",
        st=store_id, cat=cat, lim=limit, off=offset,
    )  # fmt: skip
    return {"total": total, "limit": limit, "offset": offset, "items": items}


def series_days(series_id: int, day_from: int = 0, day_to: int = 96, hours: bool = False) -> dict:
    series = series_row(series_id)
    if day_from > day_to:
        raise ValueError("from must not be after to.")
    hcols = "hours_sale, hours_oos" if hours else "NULL::real[] AS hours_sale, NULL::smallint[] AS hours_oos"
    rows = db.query(
        "SELECT day::int, dt, sales, demand, demand_pooled, share_in, oos_hours::int, low_conf, discount, holiday, activity, "
        "precpt, avg_temperature, avg_humidity, avg_wind_level, "
        f"{hcols} FROM series_days WHERE series_id = :s AND day BETWEEN :a AND :b ORDER BY day",
        s=int(series_id), a=day_from, b=day_to,
    )  # fmt: skip
    for r in rows:
        r["dt"] = r["dt"].isoformat() if hasattr(r["dt"], "isoformat") else r["dt"]
    return {"series": series, "days": rows}


# Forecasts


def levels() -> list[float]:
    return metrics("forecast").get("levels") or [round(0.05 * i, 2) for i in range(1, LEVELS_DEFAULT_N + 1)]


def _forecast_step(horizon: int) -> str:
    return "forecast" if horizon == 1 else f"forecast_h{horizon}"


def crossing_example(series_id: int) -> dict | None:
    """The lgbm_raw (h=1) origin of this series whose quantiles cross the most, raw and sorted; None if they never cross."""
    rows = db.query(
        "SELECT origin::int, q FROM forecasts WHERE model = 'lgbm_raw' AND horizon = 1 AND series_id = :s ORDER BY origin",
        s=int(series_id),
    )
    best, best_inv = None, 0.0
    for r in rows:
        q = r["q"]
        inv = sum(max(a - b, 0.0) for a, b in zip(q, q[1:], strict=False))
        if inv > best_inv:
            best, best_inv = r, inv
    return {"origin": best["origin"], "raw": best["q"], "sorted": sorted(best["q"])} if best else None


def series_forecast(series_id: int, model: str = "lgbm_conf", horizon: int = 1) -> dict:
    if model not in FORECAST_MODELS:
        raise ValueError(f"model must be one of {', '.join(FORECAST_MODELS)}.")
    if not 1 <= horizon <= 5:
        raise ValueError("horizon must be between 1 and 5.")
    if model != "lgbm_conf" and horizon != 1:
        raise ValueError(f"{model} is stored for horizon 1 only.")
    series = series_row(series_id)
    m = metrics(_forecast_step(horizon))
    rows = db.query(
        "SELECT origin::int, y, y_obs, clean, q FROM forecasts WHERE model = :m AND horizon = :h AND series_id = :s "
        "ORDER BY origin",
        m=model, h=horizon, s=int(series_id),
    )  # fmt: skip
    scored = m.get("scored_origins") or ([rows[0]["origin"], rows[-1]["origin"]] if rows else None)
    if scored:
        rows = [r for r in rows if scored[0] <= r["origin"] <= scored[1]]
    points, inside = [], []
    for r in rows:
        target = r["origin"] + horizon
        points.append({"origin": r["origin"], "target_day": target, "target_dt": dt(target), "y": r["y"], "y_obs": r["y_obs"],
                       "clean": r["clean"], "q": r["q"]})  # fmt: skip
        if r["y"] is not None and len(r["q"]) >= 18:
            inside.append(r["q"][1] <= r["y"] <= r["q"][17])
    return {
        "series": series,
        "model": model,
        "horizon": horizon,
        "levels": levels(),
        "scored_origins": scored,
        "points": points,
        "coverage_80": sum(inside) / len(inside) if inside else None,
        "coverage_80_all": m.get("all_days", {}).get(model, {}).get("coverage_80"),
        "crossing_example": crossing_example(series_id),
    }


# Orders


def economics() -> dict:
    order = metrics("order")
    eco, oc = order.get("economics", {}), order.get("constraints", {})
    keys = ("price", "cost", "salvage", "switch_prob", "underage_cost", "overage_cost", "single_period_critical_ratio")
    return {k: eco.get(k) for k in keys} | dict(oc)


def _check_origin(origin: int) -> None:
    if not db.query("SELECT 1 FROM orders WHERE origin = :o LIMIT 1", o=origin):
        have = [r["origin"] for r in db.query("SELECT DISTINCT origin::int AS origin FROM orders ORDER BY 1")]
        raise NotFound(f"No orders for origin {origin}. Origins with orders: {have}.")


def orders(origin: int = TODAY, store_id: int | None = None, sort: str | None = None, limit: int = 1000) -> dict:
    _check_store(store_id)
    _check_origin(origin)
    order = _sort_clause(sort, ORDER_SORTS, "-order_units", prefix="o.")
    where = "WHERE o.origin = :o AND (CAST(:st AS int) IS NULL OR s.store_id = :st)"
    tot = db.query(
        "SELECT count(*)::int AS n_series, sum(o.order_units::float8) AS total_units_ordered, sum(o.packs)::int AS total_packs, "
        "sum(o.expected_profit::float8) AS expected_profit, avg(o.cap_binds::int)::float8 AS series_capped_share, "
        "avg((o.order_units = 0)::int)::float8 AS series_zero_order_share "
        f"FROM orders o JOIN series s USING (series_id) {where}",
        o=origin, st=store_id,
    )[0]  # fmt: skip
    items = db.query(
        "SELECT o.series_id, s.label, s.store_id, s.cat1, o.ip, o.median_demand, o.order_units, o.packs, o.cap_binds, "
        f"o.expected_profit FROM orders o JOIN series s USING (series_id) {where} ORDER BY {order}, o.series_id LIMIT :lim",
        o=origin, st=store_id, lim=limit,
    )  # fmt: skip
    return {"origin": origin, "dt": dt(origin), "economics": economics(), "totals": tot, "items": items}


def order_explanation(series_id: int, origin: int = TODAY) -> dict:
    series = series_row(series_id)
    rows = db.query("SELECT * FROM orders WHERE origin = :o AND series_id = :s", o=origin, s=int(series_id))
    if not rows:
        raise NotFound(f"No order for series {series_id} at origin {origin}.")
    o = rows[0]
    neighbours = []
    for units, profit in ((o["pack_lo_units"], o["profit_lo"]), (o["pack_hi_units"], o["profit_hi"])):
        if units is None or any(n["units"] == units for n in neighbours):
            continue
        neighbours.append({"units": units, "packs": round(units / o["pack"]) if o["pack"] else 0, "expected_profit": profit,
                           "chosen": units == o["order_units"]})  # fmt: skip
    curve = None
    if o["curve_units"] and o["curve_profit"]:
        curve = {"units": o["curve_units"], "expected_profit": o["curve_profit"]}
    keep = ("ip", "median_demand", "cu", "co", "critical_ratio", "dh_q", "dw_q", "q_cont", "q_cont_capped", "cap", "cap_binds",
            "pack")  # fmt: skip
    return {
        "series": series, "origin": origin, "dt": dt(origin), **{k: o[k] for k in keep}, "levels": levels(),
        "neighbours": neighbours, "order_units": o["order_units"], "packs": o["packs"], "expected_profit": o["expected_profit"],
        "reason": o["reason"], "curve": curve,
    }  # fmt: skip


# Replay


def _sim_config() -> dict:
    return metrics("simulate").get("config", {})


def replay_summary(scope: str = "all") -> dict:
    cfg = _sim_config()
    if scope == "all" and metrics("simulate").get("policies"):
        policies, comps = sim_policies(), comparisons()
    else:
        if scope != "all":
            if not scope.isdigit():
                raise ValueError("scope must be 'all' or a store id.")
            _check_store(int(scope))
        rows = db.query(
            f"SELECT r.policy, {', '.join('r.' + k for k in MKEYS)} FROM replay_summary r "
            "LEFT JOIN policies p USING (policy) WHERE r.scope = :sc ORDER BY p.sort_order NULLS LAST, r.policy",
            sc=scope,
        )
        if not rows:
            raise NotFound(f"No replay summary for scope {scope!r}.")
        policies, comps = [_policy_metrics(r["policy"], r) for r in rows], {}
    return {
        "scope": scope,
        "counted_days": cfg.get("counted_days"),
        "day_range": cfg.get("counted_day_range"),
        "policies": policies,
        "comparisons": comps,
    }


def _totals(days: list[dict]) -> dict:
    t = {k: sum(d[k] for d in days) for k in ("delivered", "sold", "wasted", "lost", "demand")}
    t["fill_rate_pct"] = 100 * t["sold"] / t["demand"] if t["demand"] else None
    # simulate.py's definition: expired units over units that left the shelf (sold + expired), not over deliveries
    t["waste_pct"] = 100 * t["wasted"] / (t["sold"] + t["wasted"]) if t["sold"] + t["wasted"] else None
    return t


def replay_series(series_id: int, policies: list[str] | None = None) -> dict:
    series = series_row(series_id)
    policies = policies or ["b_matched", "d"]
    if len(policies) > 4:
        raise ValueError("At most 4 policies.")
    known = policy_meta()
    bad = [p for p in policies if p not in known]
    if bad:
        raise ValueError(f"Unknown policies {bad}. Policies: {', '.join(known)}.")
    rows = db.query(
        "SELECT policy, day::int, delivered, sold, wasted, lost, demand, on_hand_end FROM replay_days "
        "WHERE series_id = :s AND policy = ANY(:p) ORDER BY policy, day",
        s=int(series_id), p=policies,
    )  # fmt: skip
    by: dict[str, list] = {p: [] for p in policies}
    for r in rows:
        p = r.pop("policy")
        by[p].append({"day": r["day"], "dt": dt(r["day"]), **{k: r[k] for k in r if k != "day"}})
    out = [{"policy": p, "label": _label(p), "days": d, "totals": _totals(d)} for p, d in by.items()]
    return {"series": series, "policies": out}


def sensitivity() -> dict:
    cfg = _sim_config()
    sim = metrics("simulate")
    rows = db.query(
        f'SELECT "case", kind, policy, margin, shelf_life, {", ".join(MKEYS)} FROM sensitivity ORDER BY kind DESC, margin, '
        'shelf_life, "case", policy'
    )
    case_order = {c["case"]: i for i, c in enumerate(sim.get("sensitivity_one_factor", []))}
    pol_order = {p: i for i, p in enumerate(("a", "b", "c1", "d"))}
    rows.sort(key=lambda r: (r["kind"] != "one_factor", case_order.get(r["case"], 999), r["margin"] or 0,
                             r["shelf_life"] or 0, pol_order.get(r["policy"], 9)))  # fmt: skip
    base = {"margin": cfg.get("margin"), "shelf_life": cfg.get("shelf_life"), "lead": cfg.get("lead"),
            "review": cfg.get("review"), "pack": cfg.get("pack")}  # fmt: skip
    return {"base": base, "rows": rows}


# Stock reliability (synthetic) and the simulated pilot


def stock(series_id: int | None = None) -> dict:
    st = metrics("stock_hmm")
    order = {m: i for i, m in enumerate(MODE_LABEL)}
    modes = db.query(f"SELECT mode, label, {', '.join(MKEYS)}, stock_mae_units FROM stock_modes")
    modes.sort(key=lambda m: order.get(m["mode"], 9))
    ids = [r["series_id"] for r in db.query("SELECT DISTINCT series_id FROM stock_trace ORDER BY series_id")]
    trace = None
    if series_id is not None and series_id not in ids:
        raise NotFound(f"No stock trace for series {series_id}. Series with a trace: {ids[:20]}.")
    sid = series_id if series_id is not None else (ids[0] if ids else None)
    if sid is not None:
        points = db.query(
            "SELECT day::int, true_stock, book_stock, filtered_stock, counted_stock, loss_units FROM stock_trace "
            "WHERE series_id = :s ORDER BY day",
            s=sid,
        )
        trace = {"series": series_row(sid), "points": points}
    return {
        "synthetic": True,
        "banner": STOCK_BANNER,
        "policy": st.get("policy"),
        "corruption": st.get("corruption", {}),
        "modes": modes,
        "series_ids": ids,
        "trace": trace,
    }


def pilot() -> dict:
    rows = db.query("SELECT * FROM pilot_readout ORDER BY metric")
    m = metrics("pilot")
    design = m.get("design") if rows and isinstance(m.get("design"), dict) else None
    return {"available": bool(rows), "simulated": True, "design": design, "rows": rows, "note": m.get("note") or PILOT_NOTE}


# Store brief (markdown from a template, no LLM)


def _fmt(v: float, nd: int = 1) -> str:
    return f"{v:,.{nd}f}"


def brief(store_id: int | None = None) -> str:
    _check_store(store_id)
    o = orders(TODAY, store_id, "-order_units", 5)
    t = o["totals"]
    eco = o["economics"]
    who = f"Store S{store_id}" if store_id is not None else f"All {len(store_ids())} stores"
    lines = [
        f"# {who} brief, {dt(TODAY)} (day {TODAY})",
        "",
        PUBLIC_NOTE,
        "",
        "## Today's order",
        "",
        f"- Series: {t['n_series']}",
        f"- Order today: {t['total_units_ordered']:g} units in {t['total_packs']} packs of {eco.get('pack_units', 0):g}",
        f"- Shelf cap binds on {round(t['series_capped_share'] * t['n_series'])} series",
        f"- Expected profit of today's order: {_fmt(t['expected_profit'])} (formula units: price {eco.get('price')}, "
        f"cost {eco.get('cost')} per unit)",
        "",
        "| Series | Units | Packs | Expected profit |",
        "|---|---:|---:|---:|",
    ]
    lines += [f"| {i['label']} | {i['order_units']:g} | {i['packs']} | {_fmt(i['expected_profit'], 2)} |" for i in o["items"]]
    try:
        rs = replay_summary(str(store_id) if store_id is not None else "all")
    except NotFound:
        rs = None
    d = next((p for p in rs["policies"] if p["policy"] == "d"), None) if rs else None
    if d:
        lo, hi = rs["day_range"] or (None, None)
        lines += [
            "",
            f"## Replay of days {lo}-{hi} with policy d",
            "",
            f"- Fill rate {_fmt(d['fill_rate_pct'])}%, waste {_fmt(d['waste_pct'], 2)}% of units sold or expired, "
            f"profit after stockout penalty {_fmt(d['profit_after_switch_penalty'])} (formula units)",
        ]
        for key, name in (("d_vs_a_matched", "the naive rule"), ("d_vs_b_matched", "safety stock")):
            c = rs["comparisons"].get(key)
            if c:
                p, w = c["profit_after_penalty_pct"], c["waste_pp"]
                lines.append(
                    f"- Against {name} tuned to the same fill rate: profit {p[1]:+.1f}% (95% CI {p[0]:.1f} to {p[2]:.1f}), "
                    f"waste {w[1]:+.2f} pp"
                )
        lines.append("- Demand in the replay is recovered demand (a model), not actual demand.")
    return "\n".join(lines) + "\n"
