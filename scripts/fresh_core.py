"""Shared, dependency-light building blocks (numpy only).

Imported by the scripts next to it and by the tests. Everything here is
vectorised over series: arrays have shape (S,) or (S, M).

Conventions
-----------
* Demand and stock are in "units" = normalised dataset quantity x UNIT_SCALE.
* A unit received on day t with shelf life N is sellable on days t .. t+N-1
  and is written off at the end of day t+N-1.
* Orders are placed at the end of day o and arrive at the start of day o+L.
"""
from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np

UNIT_SCALE = 10.0  # 1 normalised dataset unit = 10 sellable units (assumption)
TAUS = np.round(np.arange(0.05, 0.951, 0.05), 2)  # 19 quantile levels


# ----------------------------------------------------------------- economics
@dataclass(frozen=True)
class Econ:
    """Per-unit economics. All values are assumptions, the dataset has no costs."""

    price: float = 1.0
    cost: float = 0.70           # 30 % gross margin on price
    salvage: float = 0.0         # value of a unit written off at expiry
    switch_prob: float = 0.6     # share of customers lost on a stockout (Ida post)
    future_factor: float = 1.0   # lost future margin per switching customer, in units of unit margin

    @property
    def margin(self) -> float:
        return self.price - self.cost

    @property
    def stockout_penalty(self) -> float:
        """Extra cost per unit of lost demand beyond the lost margin."""
        return self.switch_prob * self.future_factor * self.margin

    @property
    def underage(self) -> float:
        return self.margin + self.stockout_penalty

    @property
    def overage(self) -> float:
        return self.cost - self.salvage

    @property
    def critical_ratio(self) -> float:
        return self.underage / (self.underage + self.overage)


# ------------------------------------------------------------- distributions
def rearrange(q: np.ndarray) -> np.ndarray:
    """Fix quantile crossing by sorting along the last axis (monotone rearrangement)."""
    return np.sort(q, axis=-1)


def crossing_rate(q: np.ndarray) -> float:
    """Share of forecasts (rows) where at least one lower quantile exceeds a higher one."""
    return float(np.mean(np.any(np.diff(q, axis=-1) < -1e-12, axis=-1)))


def quantiles_to_scenarios(q: np.ndarray, taus: np.ndarray = TAUS, m: int = 200) -> np.ndarray:
    """Turn quantile grids (..., K) into m equally likely demand scenarios (..., m).

    The quantile function is linearly interpolated between levels and held flat
    beyond the outer levels; scenarios sit at the midpoints (i + 0.5) / m.
    """
    q = rearrange(np.maximum(np.asarray(q, dtype=float), 0.0))
    u = (np.arange(m) + 0.5) / m
    idx = np.clip(np.searchsorted(taus, u) - 1, 0, len(taus) - 2)
    w = np.clip((u - taus[idx]) / (taus[idx + 1] - taus[idx]), 0.0, 1.0)
    return q[..., idx] * (1.0 - w) + q[..., idx + 1] * w


def expected_profit(total: np.ndarray, scen: np.ndarray, econ: Econ, bought: np.ndarray) -> np.ndarray:
    """Expected profit of having `total` units available against demand scenarios.

    `bought` is the units newly ordered (their cost is incurred); stock already
    on hand is a sunk cost. total, bought: (S,) or (S, K); scen: (S, M).
    """
    total = np.asarray(total, dtype=float)
    bought = np.asarray(bought, dtype=float)
    d = scen[:, None, :] if total.ndim == 2 else scen
    t = total[..., None]
    sold = np.minimum(t, d)
    left = t - sold
    short = d - sold
    prof = econ.price * sold + econ.salvage * left - econ.stockout_penalty * short
    return prof.mean(-1) - econ.cost * bought


def newsvendor_order(
    scen: np.ndarray,
    ip: np.ndarray,
    econ: Econ,
    pack: float | np.ndarray = 1.0,
    cap: float | np.ndarray | None = None,
) -> dict:
    """Profit-maximising order for each series.

    scen: (S, M) scenarios of demand over the protection horizon.
    ip: (S,) inventory position (usable on hand + pipeline).
    pack: case-pack size; the order is a multiple of it (0 or 1 = any integer unit not enforced).
    cap: maximum total stock (shelf capacity) after delivery, same units as ip.

    Returns a dict with q (units), q_cont (unrounded optimum), cr, and expected profits.
    """
    scen = np.atleast_2d(scen)
    ip = np.broadcast_to(np.asarray(ip, dtype=float), (scen.shape[0],))
    cr = econ.critical_ratio
    q_total = np.quantile(scen, cr, axis=1)
    q_cont = np.maximum(q_total - ip, 0.0)
    room = np.full(ip.shape, np.inf) if cap is None else np.maximum(np.broadcast_to(cap, ip.shape) - ip, 0.0)
    pack = np.broadcast_to(np.asarray(pack, dtype=float), ip.shape)
    q_cont_c = np.minimum(q_cont, room)

    k0 = np.floor(q_cont_c / pack)
    kmax = np.floor(room / pack)
    cand = np.stack([np.minimum(k0, kmax), np.minimum(k0 + 1, kmax)], axis=1) * pack[:, None]
    ep = expected_profit(ip[:, None] + cand, scen, econ, cand)
    best = np.argmax(ep + np.array([1e-12, 0.0]), axis=1)  # ties -> smaller order
    q = cand[np.arange(len(ip)), best]
    return {
        "q": q,
        "q_cont": q_cont,
        "q_cont_capped": q_cont_c,
        "cr": cr,
        "ep": ep[np.arange(len(ip)), best],
        "ep_cont": expected_profit(ip + q_cont_c, scen, econ, q_cont_c),
    }


def _marginal_profit_integral(a, b, scen_h, scen_w, econ: Econ):
    """Expected profit of buying the units at positions (a, b] in the FIFO line.

    A unit at position u (units ahead of it) is sold in the horizon if demand D_h >= u,
    which earns underage = margin + stockout penalty; it is written off if the demand D_w
    over its whole shelf life stays below u, which costs overage = cost - salvage.
    Integrating the marginal value over (a, b] gives
        Cu * E[min(D_h, b) - min(D_h, a)] - Co * E[(b - D_w)+ - (a - D_w)+].
    a, b: (S,) or (S, K); scen_*: (S, M).
    """
    a, b = np.asarray(a, float), np.asarray(b, float)
    h, w = scen_h[:, None, :], scen_w[:, None, :]
    b3 = (b if b.ndim == 2 else b[:, None])[..., None]
    a3 = a[:, None, None]
    gain = (np.minimum(h, b3) - np.minimum(h, a3)).mean(-1)
    loss = (np.maximum(b3 - w, 0.0) - np.maximum(a3 - w, 0.0)).mean(-1)
    out = econ.underage * gain - econ.overage * loss
    return out if b.ndim == 2 else out[:, 0]


def perishable_newsvendor_order(scen_h, scen_w, ip, econ: Econ, pack=1.0, cap=None) -> dict:
    """Newsvendor for a perishable item with FIFO stock and shelf life of several days.

    The textbook single-period newsvendor charges the full overage cost to every unit
    left at the end of the horizon, although a unit with days of life left is usually
    sold later. Here a unit is only wasted if demand over its whole life, scen_w, stays
    below its place in the FIFO line; stockouts are judged on the horizon demand scen_h.
    The optimal position x solves Cu * P(D_h > x) = Co * P(D_w < x).
    """
    scen_h, scen_w = np.atleast_2d(scen_h), np.atleast_2d(scen_w)
    ip = np.broadcast_to(np.asarray(ip, dtype=float), (scen_h.shape[0],))
    lo, hi = np.zeros_like(ip), np.maximum(scen_h.max(1), scen_w.max(1)) * 1.05 + 1.0
    cu, co = econ.underage, econ.overage
    for _ in range(40):  # bisection on the decreasing marginal value
        mid = 0.5 * (lo + hi)
        marg = cu * (scen_h > mid[:, None]).mean(1) - co * (scen_w < mid[:, None]).mean(1)
        lo, hi = np.where(marg > 0, mid, lo), np.where(marg > 0, hi, mid)
    x_star = 0.5 * (lo + hi)
    q_cont = np.maximum(x_star - ip, 0.0)
    room = np.full(ip.shape, np.inf) if cap is None else np.maximum(np.broadcast_to(cap, ip.shape) - ip, 0.0)
    q_cont_c = np.minimum(q_cont, room)
    pack = np.broadcast_to(np.asarray(pack, dtype=float), ip.shape)
    k0 = np.floor(q_cont_c / pack)
    kmax = np.floor(room / pack)
    cand = np.stack([np.minimum(k0, kmax), np.minimum(k0 + 1, kmax)], axis=1) * pack[:, None]
    ep = _marginal_profit_integral(ip, ip[:, None] + cand, scen_h, scen_w, econ)
    best = np.argmax(ep + np.array([1e-12, 0.0]), axis=1)
    idx = np.arange(len(ip))
    return {"q": cand[idx, best], "q_cont": q_cont, "q_cont_capped": q_cont_c, "x_star": x_star, "ep": ep[idx, best],
            "ep_cont": _marginal_profit_integral(ip, ip + q_cont_c, scen_h, scen_w, econ)}


def round_to_pack(q: np.ndarray, pack: float | np.ndarray, how: str = "nearest") -> np.ndarray:
    """Plain pack rounding used by the non-optimising baselines."""
    q = np.maximum(np.asarray(q, dtype=float), 0.0)
    r = q / pack
    r = {"nearest": np.rint, "up": np.ceil, "down": np.floor}[how](r)
    return r * pack


# ------------------------------------------------------------------ inventory
class PerishableStock:
    """FIFO stock with shelf life N for S series at once.

    `stock[:, a]` holds units with `a` selling days left including today
    (a = 0 is the oldest, expiring at the end of today).
    """

    def __init__(self, n_series: int, shelf_life: int):
        self.n = shelf_life
        self.stock = np.zeros((n_series, shelf_life))

    def receive(self, qty: np.ndarray) -> None:
        self.stock[:, self.n - 1] += qty

    def on_hand(self) -> np.ndarray:
        return self.stock.sum(1)

    def sell(self, demand: np.ndarray) -> np.ndarray:
        """Serve demand oldest first; returns units sold."""
        left = demand.astype(float).copy()
        sold = np.zeros_like(left)
        for a in range(self.n):
            take = np.minimum(self.stock[:, a], left)
            self.stock[:, a] -= take
            left -= take
            sold += take
        return sold

    def end_of_day(self) -> np.ndarray:
        """Write off the units that expire today and age the rest by one day."""
        wasted = self.stock[:, 0].copy()
        self.stock[:, :-1] = self.stock[:, 1:]
        self.stock[:, -1] = 0.0
        return wasted


# ------------------------------------------------------------------- scoring
def pinball(y: np.ndarray, q: np.ndarray, taus: np.ndarray = TAUS) -> np.ndarray:
    """Pinball loss per row and level. y: (N,), q: (N, K) -> (N, K)."""
    d = y[:, None] - q
    return np.maximum(taus * d, (taus - 1.0) * d)


def crps_from_quantiles(y: np.ndarray, q: np.ndarray, taus: np.ndarray = TAUS) -> np.ndarray:
    """CRPS ~ 2 * mean pinball loss over an equally spaced level grid. Returns (N,)."""
    return 2.0 * pinball(y, q, taus).mean(1)


def wape(y: np.ndarray, f: np.ndarray) -> float:
    return float(np.abs(y - f).sum() / max(y.sum(), 1e-12))


def bias(y: np.ndarray, f: np.ndarray) -> float:
    """Signed: (sum f - sum y) / sum y. Negative = under-forecast."""
    return float((f.sum() - y.sum()) / max(y.sum(), 1e-12))


def coverage(y: np.ndarray, q: np.ndarray, lo: float, hi: float, taus: np.ndarray = TAUS) -> float:
    i, j = int(np.argmin(abs(taus - lo))), int(np.argmin(abs(taus - hi)))
    return float(np.mean((y >= q[:, i]) & (y <= q[:, j])))


def level_hit_rate(y: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Share of y <= q_tau at every level; equals tau when calibrated."""
    return (y[:, None] <= q).mean(0)


# ----------------------------------------------------------------- conformal
def conformal_shift(resid: np.ndarray, tau: float) -> float:
    """Split-conformal correction for a one-sided quantile.

    resid = (y - q_tau) / scale on a calibration set. The corrected quantile
    q_tau + shift * scale covers y with probability >= tau (finite-sample).
    """
    resid = np.sort(np.asarray(resid, dtype=float))
    n = len(resid)
    if n == 0:
        return 0.0
    k = int(np.ceil((n + 1) * tau))
    if k > n:
        return float(resid[-1])
    return float(resid[max(k, 1) - 1])


def conformalize(q: np.ndarray, scale: np.ndarray, cal_q: np.ndarray, cal_y: np.ndarray,
                 cal_scale: np.ndarray, taus: np.ndarray = TAUS) -> np.ndarray:
    """Shift every quantile level by its scaled calibration-residual quantile, then re-sort."""
    out = q.copy()
    for j, tau in enumerate(taus):
        r = (cal_y - cal_q[:, j]) / cal_scale
        out[:, j] = q[:, j] + conformal_shift(r, tau) * scale
    return rearrange(np.maximum(out, 0.0))
