"""The one-sentence "why this order" reason, from a template (no LLM). Every number comes from the order row itself."""

from __future__ import annotations


def _u(x: float) -> str:
    return f"{x:.1f}"


def _n(x: float) -> str:
    return f"{x:g}" if float(x).is_integer() else f"{x:.1f}"


def reason(r: dict) -> str:
    """r: one row of order.py --export-explain (ip, q_cont, q_cont_capped, cap, cap_binds, pack, pack_lo_units,
    pack_hi_units, profit_lo, profit_hi, order_units, packs)."""
    units, packs = r["order_units"], r["packs"]
    head = "Order nothing" if units == 0 else f"Order {packs} pack{'s' if packs != 1 else ''} ({_n(units)} units)"
    if r["q_cont"] <= 0:
        return f"{head}: the {_u(r['ip'])} units on hand already reach the profit-maximising stock level for tomorrow."
    first = f"the unconstrained optimum adds {_u(r['q_cont'])} units to the {_u(r['ip'])} on hand"
    if r["cap_binds"]:
        cap = f"the shelf cap ({_u(r['cap'])} units in total) leaves room for only {_u(r['q_cont_capped'])}"
    else:
        cap = "the shelf cap does not cut it"
    lo, hi = r["pack_lo_units"], r["pack_hi_units"]
    if lo == hi:
        return f"{head}: {first}, {cap}, and whole packs of {_n(r['pack'])} that fit under the cap stop at {_n(hi)} units."
    chosen_hi = units == hi
    win, lose = (hi, lo) if chosen_hi else (lo, hi)
    pw, pl = (r["profit_hi"], r["profit_lo"]) if chosen_hi else (r["profit_lo"], r["profit_hi"])
    verb = "earns more than" if pw > pl else "earns the same as (ties go to the smaller order)"
    return f"{head}: {first}, {cap}, and {_n(win)} units {verb} {_n(lose)} ({pw:.3f} vs {pl:.3f} expected profit)."
