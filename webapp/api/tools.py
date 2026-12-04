"""Agent tools. Each returns compact JSON; errors are returned as {"error": ...} so the model can recover.

Numbers come from the tables or run_metrics through ``api.results`` (the same code the endpoints use). Money is in the
formula units of the replay (price 1.0, cost 0.70 per unit) unless a field says currency.
"""
# ruff: noqa: E501

from __future__ import annotations

import json
from collections.abc import Callable
from decimal import Decimal
from functools import wraps
from typing import Literal

from langchain_core.tools import tool
from pydantic import BaseModel

from api import collector, db, knowledge, results
from api.guard import MAX_ROWS, SqlRejected, guard_sql

POLICY_IDS = ("a", "a2", "b", "c1", "c0", "c", "d", "o", "a_matched", "b_matched")
TOP_ORDER_SORTS = ("order_units", "packs", "expected_profit", "cap_binds")
SERIES_SORTS = ("mean_sales", "mean_demand", "oos_day_share", "adi", "cv2", "series_id")


def _json(obj) -> str:
    return json.dumps(obj, default=lambda o: float(o) if isinstance(o, Decimal) else str(o), separators=(",", ":"))


def safe(fn: Callable) -> Callable:
    """Turn expected failures into an {"error"} result the model can read, instead of crashing the run."""

    @wraps(fn)
    def run(*args, **kwargs) -> str:
        try:
            return _json(fn(*args, **kwargs))
        except (ValueError, LookupError, SqlRejected) as e:
            return _json({"error": str(e)})
        except Exception as e:  # DB errors (timeouts, bad column): report the type and first line only
            return _json({"error": f"{type(e).__name__}: {str(e).splitlines()[0][:200]}"})

    return run


def _r(v, nd: int = 4):
    """Round for the model's context only (the API serves full precision)."""
    if isinstance(v, float):
        return round(v, nd)
    if isinstance(v, list):
        return [_r(x, nd) for x in v]
    if isinstance(v, dict):
        return {k: _r(x, nd) for k, x in v.items()}
    return v


@tool
@safe
def list_stores() -> str:
    """The client's stores (S18, S182, S235, S263) with their number of series and, per store, the replay KPIs of the
    recommended policy d (fill rate %, waste % of units sold or expired, profit after stockout penalty, formula units)."""
    return _r(results.store_rows())


@tool
@safe
def store_kpis(store_id: int | None = None, policy: Literal[*POLICY_IDS] | None = None) -> str:  # type: ignore[valid-type]
    """Replay KPIs (days 55-92) per policy for one store or, without store_id, for all stores: waste %, lost sales %, fill
    rate %, gross margin, profit after stockout penalty, units sold/wasted (formula units). For all stores it also returns
    the paired-bootstrap comparisons of d against the other policies as [low, point, high] 95% CIs. Policies: a naive,
    a2 naive on own sales, b point + safety stock, c1 textbook newsvendor, c0 shelf-aware empirical, c shelf-aware LightGBM,
    d shelf-aware conformal (recommended), o oracle, a_matched / b_matched = a and b tuned to d's fill rate (the fair comparison)."""
    s = results.replay_summary(str(store_id) if store_id is not None else "all")
    if policy:
        s["policies"] = [p for p in s["policies"] if p["policy"] == policy]
        s["comparisons"] = {k: v for k, v in s["comparisons"].items() if policy in ("d", k.removeprefix("d_vs_"))}
    return _r(s)


@tool
@safe
def find_series(
    store_id: int | None = None,
    category: int | None = None,
    sort_by: Literal[*SERIES_SORTS] = "mean_demand",  # type: ignore[valid-type]
    descending: bool = True,
    n: int = 10,
) -> str:
    """Find series (one store x SKU; labelled like 'S18 · SKU 4 · cat 29/78', there are no product names) by store and
    first-level category id, sorted by mean daily sales, mean recovered demand, share of days with a stockout
    (oos_day_share), ADI or CV². Returns at most 25 series and the total count that matched."""
    out = results.series_list(store_id, category, ("-" if descending else "") + sort_by, max(1, min(int(n), 25)), 0)
    return _r(out)


@tool
@safe
def series_history(series_id: int, days: int = 14) -> str:
    """The last `days` days (max 97, ending on day 96 = 2024-07-02) of one series: observed sales, recovered demand
    (a model, not actual demand), out-of-stock hours (06-22), low-confidence flag, discount, holiday and promotion flags, and the day's weather (precipitation, temperature, humidity, wind).
    Also totals of sales and recovered demand over those days."""
    days = max(1, min(int(days), 97))
    out = results.series_days(series_id, 97 - days, 96, False)
    rows = [{k: v for k, v in d.items() if k not in ("hours_sale", "hours_oos", "demand_pooled")} for d in out["days"]]
    total = {"sales": sum(d["sales"] for d in rows), "recovered_demand": sum(d["demand"] for d in rows),
             "days_with_stockout_hours": sum(d["oos_hours"] > 0 for d in rows)}  # fmt: skip
    return _r({"series": out["series"], "totals": total, "days": rows}, 3)


@tool
@safe
def forecast(series_id: int, origin: int | None = None, horizon: int = 1) -> str:
    """The conformal LightGBM quantile forecast (lgbm_conf) of one series: recovered demand summed over the `horizon` days
    (1-5) after the decision day `origin` (54-95; default 80 = today). Returns p05, p10, p50, p90, p95, the realised
    recovered demand and observed sales, this series' 80% interval coverage over all scored origins and the all-series
    coverage from the backtest."""
    f = results.series_forecast(series_id, "lgbm_conf", int(horizon))
    origin = results.TODAY if origin is None else int(origin)
    pt = next((p for p in f["points"] if p["origin"] == origin), None)
    if pt is None:
        raise ValueError(f"No forecast at origin {origin}; scored origins are {f['scored_origins']}.")
    q = pt["q"]
    return _r({
        "series": f["series"]["label"], "origin": origin, "target_day": pt["target_day"], "target_dt": pt["target_dt"],
        "horizon_days": horizon, "p05": q[0], "p10": q[1], "p50": q[9], "p90": q[17], "p95": q[18],
        "recovered_demand": pt["y"], "observed_sales": pt["y_obs"], "target_days_had_no_stockout": pt["clean"],
        "coverage_80_this_series": f["coverage_80"], "coverage_80_all_series": f["coverage_80_all"],
    }, 3)  # fmt: skip


@tool
@safe
def explain_order(series_id: int) -> str:
    """Why today's (day 80, 2024-06-16) recommended order for one series is what it is: inventory position, Cu, Co, the
    single-period critical ratio, median demand, the continuous optimum (shelf-aware newsvendor Cu·P(D_h>x) = Co·P(D_w<x)),
    the shelf cap and whether it binds, the case pack, both pack neighbours with their expected profit, the chosen order
    and the template reason sentence."""
    e = results.order_explanation(series_id)
    e = {k: v for k, v in e.items() if k not in ("curve", "levels", "dh_q", "dw_q")}
    e["series"] = e["series"]["label"]
    return _r(e, 3)


@tool
@safe
def top_orders(
    store_id: int | None = None,
    by: Literal[*TOP_ORDER_SORTS] = "order_units",  # type: ignore[valid-type]
    n: int = 10,
) -> str:
    """Today's (day 80) recommended orders, largest first by order_units, packs, expected_profit or cap_binds, for one store
    or all stores (max 25 rows), plus the totals over the store: series, units, packs, expected profit (formula units),
    share of series where the shelf cap binds and share with a zero order."""
    o = results.orders(results.TODAY, store_id, "-" + by, max(1, min(int(n), 25)))
    return _r({"origin": o["origin"], "dt": o["dt"], "totals": o["totals"], "items": o["items"]}, 3)


@tool
@safe
def compare_policies(policies: list[Literal[*POLICY_IDS]], scope: str = "all") -> str:  # type: ignore[valid-type]
    """Replay KPIs of 2-6 policies side by side for scope 'all' or a store id ('18'), plus, for 'all', the paired-bootstrap
    comparisons of d against each of them ([low, point, high] 95% CI: profit_after_penalty_pct, waste_pp, fill_rate_pp,
    gross_margin_pct). Quote gains of d only against a_matched / b_matched (same fill rate) unless asked otherwise."""
    s = results.replay_summary(scope)
    want = set(policies)
    s["policies"] = [p for p in s["policies"] if p["policy"] in want]
    s["comparisons"] = {
        k: v for k, v in s["comparisons"].items() if k.removeprefix("d_vs_") in want or (k == "d_vs_oracle" and "o" in want)
    }
    return _r(s)


@tool
@safe
def sensitivity(case: str | None = None) -> str:
    """Replay KPIs of policies a, b, c1 and d when one assumption changes. One-factor cases: 'pack 1', 'pack 12',
    'switch prob 0', 'salvage 20% of price', 'shelf cap 1.2 days', 'b service target 90%', 'lead time 2 days',
    'review every 2 days'. Grid cases: 'margin 0.2 · shelf life 1' ... margin 0.2/0.3/0.4/0.5 x shelf life 1/2/3/5.
    Without a case, lists the case names and the base assumptions. A substring such as 'shelf life 2' matches all cells."""
    s = results.sensitivity()
    cases = list(dict.fromkeys(r["case"] for r in s["rows"]))
    if not case:
        return {"base": s["base"], "cases": cases}
    rows = [r for r in s["rows"] if r["case"] == case] or [r for r in s["rows"] if case.lower() in r["case"].lower()]
    if not rows:
        raise ValueError(f"No case {case!r}. Cases: {cases}")
    return _r({"base": s["base"], "rows": rows[:40]})


@tool
@safe
def stock_reliability() -> str:
    """SYNTHETIC experiment: replay KPIs of policy d when the order uses the true stock, a book stock that drifts with
    unrecorded loss, the book stock reset at each count, or an HMM-filtered stock; with the corruption settings. The
    corruption is made up (the data has no stock records): never present it as observed in the stores."""
    s = results.stock()
    return _r({k: s[k] for k in ("synthetic", "banner", "policy", "corruption", "modes")})


@tool
@safe
def read_context(topic: Literal[*knowledge.DEMO_TOPICS]) -> str:  # type: ignore[valid-type]
    """Background notes (markdown) for questions about meaning rather than numbers. Topics: client_brief (the stores, the
    extract, what the console is for), data_and_traps (what is and is not in the data, the traps), uncensoring (recovering
    demand hidden by stockouts), forecast (quantiles, crossing, conformal), newsvendor (Cu, Co, shelf life, packs, caps),
    replay_and_roi (FIFO replay, matched fill rate, ROI formula), poc_design (how a live pilot would prove it), demand_drivers
    (weekends, holidays, promotions, weather), local_context (the China 2024 calendar, which city). Numbers still come from
    the other tools."""
    return {"topic": topic, "text": knowledge.read(topic, "demo")}


@tool("read_context")
@safe
def read_context_indo(topic: Literal[*knowledge.INDO_TOPICS]) -> str:  # type: ignore[valid-type]
    """Background notes (markdown) for the Indonesia app. Topics: indonesia (sourced market facts with their sources, the
    2025-2027 calendar, public prices, the simulation results and the first-pilot plan; no Indonesian sales data) and
    ordering_method (the critical ratio and the four simulated ordering rules in plain terms). Every figure in an answer
    must come from these notes."""
    return {"topic": topic, "text": knowledge.read(topic, "indo")}


def _cell(v):
    """Cap one result cell for the model's context: strings at 120 characters, arrays/JSON at 1,000 characters of JSON."""
    if isinstance(v, str):
        return v[:120]
    if isinstance(v, (list, dict)) and len(text := _json(v)) > 1000:
        return text[:1000] + "...(truncated)"
    return v


@tool
@safe
def readonly_sql(query: str) -> str:
    """Run one read-only PostgreSQL SELECT (max 200 rows, 5 s). Tables: stores(store_id, city_id, label, n_series),
    series(series_id, store_id, product_id, cat1, cat2, cat3, label, mean_sales, mean_demand, adi, cv2, sb_class, oos_day_share),
    series_days(series_id, day, dt, sales, demand, demand_pooled, share_in, oos_hours, low_conf, discount, holiday, activity, precpt, avg_temperature, avg_humidity, avg_wind_level, hours_sale real[24], hours_oos smallint[24]),
    forecasts(model, horizon, series_id, origin, y, y_obs, clean, q real[19]), orders(origin, series_id, ip, median_demand, cu, co,
    critical_ratio, q_cont, q_cont_capped, cap, cap_binds, pack, pack_lo_units, pack_hi_units, profit_lo, profit_hi, order_units,
    packs, expected_profit, reason), policies(policy, label, description, kind, sort_order, params), replay_days(policy, series_id,
    day, delivered, sold, wasted, lost, demand, on_hand_end), replay_summary(policy, scope 'all' or store id text, waste_pct,
    lost_sales_pct, fill_rate_pct, gross_margin, gross_margin_pct_of_sales, profit_after_switch_penalty, units_sold, units_wasted,
    units_lost, units_demand), sensitivity("case", policy, kind, margin, shelf_life, + KPIs), frontier(curve, level, waste_pct,
    fill_rate_pct, profit_after_penalty), stock_modes, stock_trace (synthetic), pilot_readout (simulated),
    context_effects(grp, factor, kind, label, n_series, shift_pct, ci_lo_pct, ci_hi_pct, model, ci_over, in_stock_shift_pct, in_stock_ci_lo_pct, in_stock_ci_hi_pct),
    local_days(dt, day, weekday, official, events, holiday_flag, flag_agrees, demand_index, demand_index_in_stock),
    city_weather(city, dt, source, temperature, precipitation, humidity), city_match(city, region, role, latitude, longitude, daily_rank,
    daily_score, daily_temp_r, daily_precip_spearman, daily_humidity_r, daily_first_share, weekly_rank, weekly_score, weekly_first_share, sources),
    run_metrics(step, metrics jsonb).
    Quantities are units (normalised sale_amount x 10); demand columns are recovered demand. Use only when the other tools cannot answer."""
    sql = guard_sql(query)
    with db.reader().connect() as conn:
        res = conn.exec_driver_sql(sql.replace("%", "%%"))
        cols = list(res.keys())
        rows = [[_cell(v) for v in r] for r in res.fetchmany(MAX_ROWS)]
    return {"sql": sql, "columns": cols, "rows": rows}


@tool
@safe
def ui_action(
    tab: Literal[
        "overview",
        "audit",
        "forecast",
        "orders",
        "replay",
        "stock",
        "context",
        "local",
        "database",
        "downloads",
        "report",
    ],
    series_id: int | None = None,
    policy: Literal[*POLICY_IDS] | None = None,  # type: ignore[valid-type]
    store_id: int | None = None,
) -> str:
    """Switch the console the user is looking at to a tab, optionally selecting a series, a policy and a store. Tabs:
    overview (ROI readout), audit (data trap, stockout heatmap), forecast (quantile fan of a series), orders (today's orders;
    with series_id opens "why this order"), replay (policy table, day-by-day replay of a series), stock (synthetic stock
    reliability), context (what moves demand: weekends, promotions, weather), local (the 2024 China calendar, the
    holiday_flag trap, which city city 0 is), database, downloads, report. Only use ids returned by other tools."""
    if series_id is not None:
        results.series_row(series_id)
    if store_id is not None and store_id not in results.store_ids():
        raise ValueError(f"Unknown store_id {store_id}. Stores: {results.store_ids()}.")
    return {"ok": True, "action": collector.current().add_action("navigate", tab, series_id, policy, store_id)}


@tool("ui_action")
@safe
def ui_action_indo(tab: Literal[*collector.INDO_TABS]) -> str:  # type: ignore[valid-type]
    """Open a page of the Indonesia app the user is looking at. Pages: overview (what the app is, the evidence status),
    market (market size, channels, store formats), calendar (Ramadan, Lebaran and other demand dates), prices (food prices
    and regional spread), simulation (ordering rules compared on Indonesian dates and prices), pilot (a first pilot and how
    its ROI is measured), sources (sources, licences, what was dropped)."""
    return {"ok": True, "action": collector.current().add_action("navigate", tab)}


class Series(BaseModel):
    name: str
    y: list[float | None]


@tool
@safe
def make_chart(type: Literal["bar", "line"], title: str, x: list[str], series: list[Series]) -> str:
    """Show a chart next to the answer. x are category labels; each series has a name and one y value per x. Use
    numbers taken from tool results only. Units go in the title or series name."""
    return {"ok": True, "chart": collector.current().add_chart(type, title, x, [s.model_dump() for s in series])["title"]}


@tool
@safe
def make_table(title: str, columns: list[str], rows: list[list[str | float | bool | None]]) -> str:
    """Show a table next to the answer (max 100 rows). Every row needs one value per column; use numbers from tool results."""
    return {"ok": True, "table": collector.current().add_table(title, columns, rows)["title"]}


DEMO_TOOLS = [
    list_stores,
    store_kpis,
    find_series,
    series_history,
    forecast,
    explain_order,
    top_orders,
    compare_policies,
    sensitivity,
    stock_reliability,
    read_context,
    readonly_sql,
    ui_action,
    make_chart,
    make_table,
]
# The Indonesia assistant has no database tool: there is no Indonesian sales data, and the China tables are out of its scope.
INDO_TOOLS = [read_context_indo, ui_action_indo, make_chart, make_table]
TOOLS = {"demo": DEMO_TOOLS, "indo": INDO_TOOLS}
