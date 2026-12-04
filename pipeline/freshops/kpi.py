"""Replay KPIs from summed units, the same formulas as scripts/simulate.py summarize(). numpy only."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Econ:
    """Per-unit economics of the replay (assumptions; the data has no costs). Read from results/simulate/metrics.json."""

    price: float = 1.0
    cost: float = 0.70
    salvage: float = 0.0
    switch_prob: float = 0.6
    future_factor: float = 1.0

    @property
    def stockout_penalty(self) -> float:
        return self.switch_prob * self.future_factor * (self.price - self.cost)

    @classmethod
    def from_simulate(cls, metrics: dict) -> Econ:
        e = metrics["config"]["economics"]
        return cls(e["price"], e["cost"], e["salvage"], e["switch_prob"], e["future_factor"])


def summarize(sold: float, wasted: float, lost: float, demand: float, econ: Econ) -> dict[str, float]:
    """KPIs of one policy over a scope; inputs are unit totals. Keys match results/simulate/metrics.json policies."""
    gm = econ.price * sold + econ.salvage * wasted - econ.cost * (sold + wasted)
    return {
        "waste_pct": float(wasted / (sold + wasted) * 100),
        "lost_sales_pct": float(lost / demand * 100),
        "fill_rate_pct": float(sold / demand * 100),
        "gross_margin": float(gm),
        "gross_margin_pct_of_sales": float(gm / (econ.price * sold) * 100),
        "profit_after_switch_penalty": float(gm - econ.stockout_penalty * lost),
        "units_sold": float(sold),
        "units_wasted": float(wasted),
    }
