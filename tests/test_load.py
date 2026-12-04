"""Loader tests. The pure ones need numpy only; the data ones need the pipeline extra (pandas) and the cached data/,
and skip otherwise. The database test runs when FRESHOPS_TEST_DATABASE_URL points at a loaded database.

    uv run --extra pipeline --with pytest pytest tests/test_load.py
"""

import json
import os
from pathlib import Path

import pytest

from freshops.explain import reason
from freshops.kpi import Econ, summarize

ROOT = Path(__file__).resolve().parents[1]
DATA, RESULTS = ROOT / "data", ROOT / "results"


def order_row(**kw):
    r = {
        "ip": 13.93,
        "q_cont": 21.4,
        "q_cont_capped": 21.4,
        "cap": 69.65,
        "cap_binds": False,
        "pack": 6.0,
        "pack_lo_units": 18.0,
        "pack_hi_units": 24.0,
        "profit_lo": 3.534,
        "profit_hi": 3.574,
        "order_units": 24.0,
        "packs": 4,
    }
    return {**r, **kw}


# ------------------------------------------------------------------------------------------------- pure functions
def test_reason_upper_neighbour():
    s = reason(order_row())
    assert s.startswith("Order 4 packs (24 units):")
    assert "adds 21.4 units to the 13.9 on hand" in s and "does not cut it" in s
    assert "24 units earns more than 18 (3.574 vs 3.534" in s


def test_reason_cap_binds_and_nothing():
    s = reason(
        order_row(
            cap=6.6,
            cap_binds=True,
            q_cont=5.5,
            q_cont_capped=5.3,
            ip=1.3,
            pack_lo_units=0.0,
            pack_hi_units=0.0,
            order_units=0.0,
            packs=0,
        )
    )
    assert s.startswith("Order nothing:") and "leaves room for only 5.3" in s and "stop at 0 units" in s
    s = reason(order_row(q_cont=0.0, order_units=0.0, packs=0))
    assert "already reach the profit-maximising stock level" in s


def test_reason_tie_goes_to_smaller():
    s = reason(order_row(profit_lo=1.0, profit_hi=1.0, order_units=18.0, packs=3))
    assert "18 units earns the same as" in s


def test_summarize_matches_simulate_formulas():
    e = Econ(1.0, 0.7, 0.0, 0.6, 1.0)
    k = summarize(sold=90.0, wasted=10.0, lost=10.0, demand=100.0, econ=e)
    assert k["waste_pct"] == pytest.approx(10.0)
    assert k["fill_rate_pct"] == pytest.approx(90.0) and k["lost_sales_pct"] == pytest.approx(10.0)
    gm = 90 - 0.7 * 100
    assert k["gross_margin"] == pytest.approx(gm)
    assert k["profit_after_switch_penalty"] == pytest.approx(gm - 0.6 * 0.3 * 10)


def test_econ_from_simulate_metrics():
    sim = json.loads((RESULTS / "simulate" / "metrics.json").read_text())
    e = Econ.from_simulate(sim)
    assert e.stockout_penalty == pytest.approx(sim["config"]["economics"]["underage"] - (e.price - e.cost))


# ------------------------------------------------------------------------------------------- needs pandas (+ data)
@pytest.fixture(scope="module")
def pd():
    return pytest.importorskip("pandas")


@pytest.fixture(scope="module")
def frames(pd):
    if not (DATA / "subset.parquet").exists():
        pytest.skip("data/ not cached (uv run scripts/fetch.py)")
    from freshops.load import build_series

    sub, dem = pd.read_parquet(DATA / "subset.parquet"), pd.read_parquet(DATA / "demand.parquet")
    return sub, dem, build_series(sub, dem)


def test_series_labels_and_audit_classes(frames):
    _, _, series = frames
    audit = json.loads((RESULTS / "audit" / "metrics.json").read_text())
    assert len(series) == audit["n_series"]
    assert series.label.iloc[0] == "S18 · SKU 4 · cat 29/78"
    assert series.sb_class.value_counts().to_dict() == audit["intermittency"]["classes"]


def test_ledger_reproduces_simulate_metrics(frames, pd):
    if not (DATA / "replay_days.parquet").exists():
        pytest.skip("no ledger (freshops export)")
    from freshops.load import build_replay

    sim = json.loads((RESULTS / "simulate" / "metrics.json").read_text())
    days, summary = build_replay(pd.read_parquet(DATA / "replay_days.parquet"), frames[2], sim)  # raises if off
    assert len(days) == 10 * 647 * 38
    assert set(summary.scope) == {"all", "18", "182", "235", "263"}
    d = summary[(summary.scope == "all") & (summary.policy == "d")].iloc[0]
    assert d.fill_rate_pct == pytest.approx(sim["policies"]["d"]["fill_rate_pct"], abs=0.01)


def test_ledger_check_rejects_wrong_numbers(frames, pd):
    from freshops.load import check_summary

    sim = json.loads((RESULTS / "simulate" / "metrics.json").read_text())
    ref = {**sim["policies"], **sim["matched_fill_rate_to_d"]}
    rows = [
        {
            "policy": p,
            "scope": "all",
            **{k: v[k] for k in ("waste_pct", "fill_rate_pct", "lost_sales_pct", "profit_after_switch_penalty")},
        }
        for p, v in ref.items()
    ]
    ok = pd.DataFrame(rows)
    check_summary(ok, sim)
    bad = ok.copy()
    bad.loc[bad.policy == "d", "waste_pct"] += 0.02
    with pytest.raises(ValueError):
        check_summary(bad, sim)


def test_orders_export_matches_csv(pd, tmp_path):
    if not (DATA / "orders_explain.json").exists():
        pytest.skip("no order export (freshops export)")
    from freshops.load import build_orders

    o = build_orders(DATA / "orders_explain.json", RESULTS / "order" / "orders.csv")  # raises if any row differs
    assert (
        len(o) == 647
        and o.order_units.sum() == json.loads((RESULTS / "order" / "metrics.json").read_text())["result"]["total_units_ordered"]
    )
    assert ((o.order_units == o.pack_lo_units) | (o.order_units == o.pack_hi_units)).all()
    assert o.cap_binds.mean() == pytest.approx(
        json.loads((RESULTS / "order" / "metrics.json").read_text())["result"]["series_capped_by_shelf_share"]
    )
    csv = (RESULTS / "order" / "orders.csv").read_text().splitlines()
    csv[1] = csv[1].replace(",24.0,4,", ",30.0,5,")
    (tmp_path / "orders.csv").write_text("\n".join(csv) + "\n")
    with pytest.raises(ValueError):
        build_orders(DATA / "orders_explain.json", tmp_path / "orders.csv")


def test_pilot_did_recovers_a_known_effect(pd):
    """Synthetic ledger: no trends, d sells 5 more units per day in every series -> DiD equals the true effect."""
    import numpy as np

    from freshops.pilot import compute

    sid = np.arange(8)
    series = pd.DataFrame({"series_id": sid, "store_id": np.repeat([1, 2, 3, 4], 2)})
    rows = []
    for pol, extra in (("b", 0.0), ("d", 5.0)):
        for day in range(55, 93):
            for s in sid:
                sold = 80.0 + s + extra
                rows.append(
                    {
                        "policy": pol,
                        "series_id": s,
                        "day": day,
                        "sold": sold,
                        "wasted": 2.0,
                        "lost": 100.0 - sold,
                        "demand": 100.0,
                    }
                )
    sim = {"config": {"economics": {"price": 1.0, "cost": 0.7, "salvage": 0.0, "switch_prob": 0.6, "future_factor": 1.0}}}
    res = compute(pd.DataFrame(rows), series, sim, n_boot=50)
    assert res["design"]["pilot_stores"] == [1, 3] and res["design"]["control_stores"] == [2, 4]
    for r in res["rows"]:
        assert r["did"] == pytest.approx(r["true_effect"], abs=1e-9)
        assert r["did_ci_lo"] <= r["did"] + 1e-9 <= r["did_ci_hi"] + 2e-9
    fill = next(r for r in res["rows"] if r["metric"] == "fill_rate_pct")
    assert fill["true_effect"] == pytest.approx(5.0)
    assert all(abs(v) < 1e-9 for v in res["placebo_pre_period_halves"]["did"].values())


def test_local_days_mark_the_holiday_flag_trap(frames):
    from freshops.load import build_city_match, build_local_days, read_json

    path = RESULTS / "local" / "metrics.json"
    if not path.exists():
        pytest.skip("results/local not built (uv run scripts/local_context.py)")
    m = read_json(path)
    days = build_local_days(m, frames[0])
    assert len(days) == 97 and days.demand_index.tolist() == m["demand"]["recovered_demand"]["daily_index"]
    wrong = days[~days.flag_agrees]
    assert [str(d) for d in wrong.dt] == [x["date"] for x in m["flag_vs_official"]["disagreements"]]
    assert set(wrong.official) == {"makeup_workday"} and wrong.holiday_flag.all()
    apr7 = days[days.dt.astype(str) == "2024-04-07"].iloc[0]
    assert apr7.official == "makeup_workday" and not apr7.holiday_flag and apr7.flag_agrees
    cities = build_city_match(m)
    assert len(cities) == 19 and cities.sort_values("daily_rank").city.iloc[0] == m["city0_inference"]["daily"]["best"]
    assert cities.daily_first_share.sum() == pytest.approx(1.0) and cities.weekly_first_share.sum() == pytest.approx(1.0)


# -------------------------------------------------------------------------------------------------------- database
@pytest.mark.skipif(not os.environ.get("FRESHOPS_TEST_DATABASE_URL"), reason="FRESHOPS_TEST_DATABASE_URL not set")
def test_loaded_database_matches_files():
    pytest.importorskip("psycopg")
    from freshops import db

    res = db.verify(os.environ["FRESHOPS_TEST_DATABASE_URL"], ROOT)
    assert res["replay_ok"] and res["orders_ok"] and res["context_ok"] and res["local_ok"]
    assert res["orders_matching"] == 647
    assert res["rows"]["series_days"] == 62759 and res["rows"]["replay_days"] == 245860
    assert all(n > 0 for n in res["rows"].values())
