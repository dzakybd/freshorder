"""Simulated pilot readout: difference-in-differences on the replay ledger. A demonstration of the method, not evidence.

Design: the 4 stores are split 2 vs 2 (pilot = 1st and 3rd store by id, control = the other two). In the pre-period
(days 55-73) every store runs policy b; in the post-period (days 74-92) pilot stores run policy d and control stores
stay on b. Because the replay ran every policy on every store, the counterfactual "pilot stores stay on b" is known,
which gives the true effect to hold the DiD estimate against.

    uv run --extra pipeline python -m freshops.pilot        (writes results/pilot/metrics.json)

The post-period of the pilot stores is taken from policy d's own replay (which ran d from day 47), so the switch-over
transient is not simulated; with a 3-day shelf life and a 1-day lead time it lasts a few days at most.
"""

from __future__ import annotations

import json
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd

from .kpi import Econ, summarize

PRE, POST = (55, 73), (74, 92)
PILOT_POLICY, CONTROL_POLICY = "d", "b"
METRICS = [("fill_rate_pct", "pp"), ("waste_pct", "pp"), ("profit_per_series_day", "units")]
N_BOOT, SEED = 2000, 0


def _sums(ledger: pd.DataFrame, policy: str, days: tuple[int, int], sid: np.ndarray) -> np.ndarray:
    """(S, 4) per-series totals of sold, wasted, lost, demand for one policy over a day range, rows in `sid` order."""
    g = ledger[(ledger.policy == policy) & ledger.day.between(*days)]
    return g.groupby("series_id")[["sold", "wasted", "lost", "demand"]].sum().reindex(sid).to_numpy()


def _kpis(x: np.ndarray, n_days: int, econ: Econ) -> dict[str, float]:
    sold, wasted, lost, demand = x.sum(0)
    k = summarize(sold, wasted, lost, demand, econ)
    return {
        "fill_rate_pct": k["fill_rate_pct"],
        "waste_pct": k["waste_pct"],
        "profit_per_series_day": k["profit_after_switch_penalty"] / (len(x) * n_days),
    }


def _readout(cells: dict[str, np.ndarray], pilot: np.ndarray, n_days: int, econ: Econ) -> dict[str, dict[str, float]]:
    """cells: (S, 4) totals for pre_b, post_b, post_d; pilot: boolean mask over series."""
    pp, pq = _kpis(cells["pre_b"][pilot], n_days, econ), _kpis(cells["post_d"][pilot], n_days, econ)
    cp, cq = _kpis(cells["pre_b"][~pilot], n_days, econ), _kpis(cells["post_b"][~pilot], n_days, econ)
    cf = _kpis(cells["post_b"][pilot], n_days, econ)  # counterfactual: pilot stores stay on b
    return {
        m: {
            "pilot_pre": pp[m],
            "pilot_post": pq[m],
            "control_pre": cp[m],
            "control_post": cq[m],
            "did": (pq[m] - pp[m]) - (cq[m] - cp[m]),
            "true_effect": pq[m] - cf[m],
        }
        for m, _ in METRICS
    }


def compute(ledger: pd.DataFrame, series: pd.DataFrame, sim: dict, n_boot: int = N_BOOT, seed: int = SEED) -> dict:
    econ = Econ.from_simulate(sim)
    sid = series.series_id.to_numpy()
    store = series.store_id.to_numpy()
    stores = sorted(int(s) for s in np.unique(store))
    pilot_stores, control_stores = stores[0::2], stores[1::2]
    n_days = POST[1] - POST[0] + 1
    if PRE[1] - PRE[0] + 1 != n_days:
        raise ValueError("pre and post periods must have the same length")
    cells = {
        "pre_b": _sums(ledger, CONTROL_POLICY, PRE, sid),
        "post_b": _sums(ledger, CONTROL_POLICY, POST, sid),
        "post_d": _sums(ledger, PILOT_POLICY, POST, sid),
    }
    pilot = np.isin(store, pilot_stores)
    point = _readout(cells, pilot, n_days, econ)

    # series bootstrap within each arm (ignores store-level clustering, so it is too narrow for 2 vs 2 stores)
    rng = np.random.default_rng(seed)
    ip, ic = np.where(pilot)[0], np.where(~pilot)[0]
    boot = {m: [] for m, _ in METRICS}
    for _ in range(n_boot):
        idx = np.concatenate([rng.choice(ip, len(ip)), rng.choice(ic, len(ic))])
        r = _readout({k: v[idx] for k, v in cells.items()}, pilot[idx], n_days, econ)
        for m in boot:
            boot[m].append(r[m]["did"])

    # every 2-vs-2 split: how much the estimate moves with the choice of pilot stores
    splits = []
    for ps in combinations(stores, 2):
        r = _readout(cells, np.isin(store, ps), n_days, econ)
        splits.append(
            {"pilot_stores": list(ps), **{m: {"did": r[m]["did"], "true_effect": r[m]["true_effect"]} for m, _ in METRICS}}
        )

    # placebo: split the pre-period in two halves with no change of policy anywhere; the DiD should be near 0
    half = (PRE[0], PRE[0] + n_days // 2 - 1), (PRE[0] + n_days // 2, PRE[0] + 2 * (n_days // 2) - 1)
    a, b = _sums(ledger, CONTROL_POLICY, half[0], sid), _sums(ledger, CONTROL_POLICY, half[1], sid)
    nd = n_days // 2
    placebo = {
        m: (_kpis(b[pilot], nd, econ)[m] - _kpis(a[pilot], nd, econ)[m])
        - (_kpis(b[~pilot], nd, econ)[m] - _kpis(a[~pilot], nd, econ)[m])
        for m, _ in METRICS
    }

    note = (
        "simulated from the replay of recovered demand; pilot post-period taken from policy d's own replay "
        "(switch-over transient not simulated); CI resamples series within arms and ignores store clustering"
    )
    rows = []
    for m, unit in METRICS:
        lo, hi = np.percentile(boot[m], [2.5, 97.5])
        rows.append({"metric": m, "unit": unit, **point[m], "did_ci_lo": float(lo), "did_ci_hi": float(hi), "note": note})
    return {
        "simulated": True,
        "design": {
            "pilot_stores": pilot_stores,
            "control_stores": control_stores,
            "pilot_policy": PILOT_POLICY,
            "control_policy": CONTROL_POLICY,
            "pre_days": list(PRE),
            "post_days": list(POST),
            "assignment": "pilot = 1st and 3rd store by store id, control = 2nd and 4th",
        },
        "economics": {
            "price": econ.price,
            "cost": econ.cost,
            "salvage": econ.salvage,
            "switch_prob": econ.switch_prob,
            "future_factor": econ.future_factor,
        },
        "rows": rows,
        "bootstrap": {"n_boot": n_boot, "seed": seed, "resampling": "series within each arm"},
        "all_2_vs_2_splits": splits,
        "placebo_pre_period_halves": {"days": [list(half[0]), list(half[1])], "did": placebo},
        "note": "Simulated pilot: 2 pilot vs 2 control stores is underpowered by design; this shows the readout method, "
        "not evidence. Units are the dataset's normalised quantity x 10; profit is per series per day in formula money "
        "units (price 1.0).",
    }


def write(result: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2) + "\n")


def main() -> None:
    from .load import ROOT, build_series, read_json

    data, results = ROOT / "data", ROOT / "results"
    series = build_series(pd.read_parquet(data / "subset.parquet"), pd.read_parquet(data / "demand.parquet"))
    res = compute(pd.read_parquet(data / "replay_days.parquet"), series, read_json(results / "simulate" / "metrics.json"))
    write(res, results / "pilot" / "metrics.json")
    print(json.dumps(res["rows"], indent=1))


if __name__ == "__main__":
    main()
