"""Draw the report's three SVG sketches into figures/ from the cached data and results/*.json (nothing is typed in).

    uv run --extra pipeline python pipeline/scripts/report_figures.py

* figures/01_trap_one_day.svg: one real series-day with an evening stockout; hourly sales, the flagged hours, and the
  day's observed sales against the recovered demand (data/subset.parquet, data/demand.parquet; needs `fetch.py` and
  `uncensor.py` to have run);
* figures/02_method.svg: the five steps and the check behind each (results/*/metrics.json);
* figures/03_roi_readout.svg: waste and profit at equal fill rate, with the bootstrap intervals (results/simulate).

Units follow the scripts: the dataset's normalised sale_amount times 10.
"""

from __future__ import annotations

import json
from html import escape
from pathlib import Path

OUT = Path("figures")
RESULTS = Path("results")
FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
INK, MUTED, LINE, BG = "#0f172a", "#64748b", "#cbd5e1", "#f8fafc"
TEAL, RED, AMBER, SLATE = "#0f766e", "#dc2626", "#d97706", "#94a3b8"
UNIT = 10.0  # scripts: units = sale_amount x 10


def _m(step: str, name: str = "metrics.json") -> dict:
    return json.loads((RESULTS / step / name).read_text())


def _svg(w: int, h: int, body: list[str], title: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" '
        f'aria-label="{escape(title)}" font-family="{FONT}">\n<title>{escape(title)}</title>\n'
        f'<rect width="{w}" height="{h}" fill="#ffffff"/>\n' + "\n".join(body) + "\n</svg>\n"
    )


def _t(x: float, y: float, s: str, size: int = 13, fill: str = INK, anchor: str = "start", weight: int = 400) -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" '
        f'font-weight="{weight}">{escape(s)}</text>'
    )


def trap_one_day(out: Path) -> str:
    import numpy as np
    import pandas as pd

    s = pd.read_parquet("data/subset.parquet")
    d = pd.read_parquet("data/demand.parquet")[["series_id", "day", "demand", "share_in"]]
    m = s.merge(d, on=["series_id", "day"])
    flags = np.stack(m.hours_stock_status.values)
    open_hours = flags[:, 6:22]
    n_oos = open_hours.sum(1)
    # An evening stockout: one block of 5-7 flagged hours that runs to closing, nothing flagged before it.
    tail = np.array([open_hours[i, 16 - k :].all() if 5 <= k <= 7 else False for i, k in enumerate(n_oos)])
    pick = m[tail & (m.share_in.between(0.6, 0.72))].sort_values("sale_amount", ascending=False).iloc[0]
    hours = np.asarray(pick.hours_sale, dtype=float) * UNIT
    oos = np.asarray(pick.hours_stock_status, dtype=int)
    sold, demand = float(pick.sale_amount) * UNIT, float(pick.demand) * UNIT
    label = (
        f"S{int(pick.store_id)} · SKU {int(pick.product_id)} · cat {int(pick.first_category_id)}/{int(pick.second_category_id)}"
    )
    when = pd.Timestamp(pick["dt"]).date().isoformat()

    W, H = 860, 360
    x0, y0, pw, ph = 60, 70, 560, 220
    top = max(hours.max(), 1.0) * 1.15
    bw = pw / 24
    body = [
        _t(24, 32, f"One real day: {label}, {when} (public data)", 16, weight=600),
        _t(
            24,
            54,
            "Hourly sales in units; red band = hours the shelf was flagged out of stock (06:00 to 22:00 counted)",
            12,
            MUTED,
        ),
    ]
    for hh in range(24):
        x = x0 + hh * bw
        if oos[hh] and 6 <= hh < 22:
            body.append(f'<rect x="{x:.1f}" y="{y0}" width="{bw:.1f}" height="{ph}" fill="{RED}" fill-opacity="0.12"/>')
        elif hh < 6 or hh >= 22:
            body.append(f'<rect x="{x:.1f}" y="{y0}" width="{bw:.1f}" height="{ph}" fill="{BG}"/>')
        bh = hours[hh] / top * ph
        body.append(f'<rect x="{x + 2:.1f}" y="{y0 + ph - bh:.1f}" width="{bw - 4:.1f}" height="{bh:.1f}" fill="{SLATE}"/>')
        if hh % 3 == 0:
            body.append(_t(x + bw / 2, y0 + ph + 18, f"{hh:02d}", 11, MUTED, "middle"))
    body.append(f'<line x1="{x0}" y1="{y0 + ph}" x2="{x0 + pw}" y2="{y0 + ph}" stroke="{LINE}"/>')
    first_oos = int(np.argmax(oos[6:22])) + 6
    body.append(_t(x0 + (first_oos + (22 - first_oos) / 2) * bw, y0 + 18, "out of stock", 12, RED, "middle", 600))
    body.append(_t(x0 + pw / 2, y0 + ph + 38, "hour of day", 11, MUTED, "middle"))
    # Right panel: the day's total, observed vs recovered.
    bx, bwid = 670, 56
    peak = max(sold, demand) * 1.1
    for i, (v, name, col) in enumerate([(sold, "sold", SLATE), (demand, "recovered", TEAL)]):
        bh = v / peak * ph
        x = bx + i * (bwid + 24)
        body.append(f'<rect x="{x}" y="{y0 + ph - bh:.1f}" width="{bwid}" height="{bh:.1f}" fill="{col}"/>')
        body.append(_t(x + bwid / 2, y0 + ph - bh - 8, f"{v:.0f}", 14, INK, "middle", 600))
        body.append(_t(x + bwid / 2, y0 + ph + 18, name, 12, MUTED, "middle"))
    body.append(f'<line x1="{bx - 10}" y1="{y0 + ph}" x2="{bx + 2 * bwid + 34}" y2="{y0 + ph}" stroke="{LINE}"/>')
    note = f"Recovered = sold ÷ share of this series' hourly profile in in-stock hours ({pick.share_in:.2f} here; uncensor.py)."
    body.append(_t(24, H - 14, note, 11, MUTED))
    out.write_text(
        _svg(
            W, H, body, f"Hourly sales of {label} on {when} with the out-of-stock hours, and the day's sales vs recovered demand"
        )
    )
    return f"{label}, {when}: sold {sold:.1f}, recovered {demand:.1f}, share_in {pick.share_in:.3f}"


def method(out: Path) -> str:
    audit, unc, fc, order, sim = _m("audit"), _m("uncensor"), _m("forecast"), _m("order"), _m("simulate")
    u = unc["synthetic_check"]["censored_cases"]
    a = fc["all_days"]
    d, bm = sim["policies"]["d"], sim["matched_fill_rate_to_d"]["b_matched"]
    pct = lambda v: f"{100 * v:.1f}%"  # noqa: E731
    steps = [
        (
            "1  Audit",
            "what the extract hides",
            [f"{pct(audit['stockout']['series_days_with_any_oos_hour_share'])} of series-days", "had a stockout hour"],
        ),
        (
            "2  Uncensor",
            "sales → demand",
            [f"WAPE {pct(u['naive']['wape'])} → {pct(u['series_profile']['wape'])}", "on blanked-out known days"],
        ),
        (
            "3  Forecast",
            "19 quantiles + conformal",
            [
                f"80% interval covers {pct(a['lgbm_conf']['coverage_80'])}",
                f"crossing {pct(fc['quantile_crossing']['rows_with_any_crossing_share'])} → 0",
            ],
        ),
        (
            "4  Order",
            "shelf-aware newsvendor",
            [
                f"{order['result']['total_units_ordered']:,.0f} units at day {order['origin']}",
                f"pack costs {order['result']['pack_rounding_loss_pct_neighbour_eval']:.1f}%",
            ],
        ),
        (
            "5  Replay",
            f"FIFO, {sim['config']['counted_days']} days",
            [f"fill {d['fill_rate_pct']:.1f}%, waste {d['waste_pct']:.2f}%", f"vs {bm['waste_pct']:.2f}% at equal fill"],
        ),
    ]
    W, H = 1010, 240
    bw, gap, y = 178, 20, 70
    body = [
        _t(24, 32, "Five steps, each with the check behind it", 16, weight=600),
        _t(24, 52, "Numbers from results/*/metrics.json", 12, MUTED),
    ]
    for i, (name, sub, lines) in enumerate(steps):
        x = 24 + i * (bw + gap)
        col = RED if i == 0 else TEAL
        body.append(f'<rect x="{x}" y="{y}" width="{bw}" height="150" rx="10" fill="{BG}" stroke="{col}" stroke-width="1.5"/>')
        body.append(_t(x + 12, y + 26, name, 15, col, weight=700))
        body.append(_t(x + 12, y + 46, sub, 12, MUTED))
        body.append(f'<line x1="{x + 12}" y1="{y + 62}" x2="{x + bw - 12}" y2="{y + 62}" stroke="{LINE}"/>')
        body.append(_t(x + 12, y + 84, "checked:", 11, MUTED))
        for j, ln in enumerate(lines):
            body.append(_t(x + 12, y + 104 + 18 * j, ln, 12, INK, weight=600 if j == 0 else 400))
        if i < len(steps) - 1:
            ax = x + bw + 3
            body.append(
                f'<path d="M{ax} {y + 75} l{gap - 8} 0 m-6 -5 l6 5 l-6 5" fill="none" stroke="{MUTED}" stroke-width="1.5"/>'
            )
    out.write_text(_svg(W, H, body, "Method: audit, uncensor, forecast, order and replay, with the check behind each step"))
    return "5 steps"


def roi(out: Path) -> str:
    sim = _m("simulate")
    pol, mat, boot = sim["policies"], sim["matched_fill_rate_to_d"], sim["paired_bootstrap_over_series_95ci"]
    cfg = sim["config"]
    rows = [
        ("a  naive, scaled to equal fill", mat["a_matched"], SLATE),
        ("b  safety stock, tuned to equal fill", mat["b_matched"], SLATE),
        ("d  shelf-aware newsvendor", pol["d"], TEAL),
    ]
    W, H = 900, 330
    body = [
        _t(24, 32, f"At the same fill rate ({pol['d']['fill_rate_pct']:.1f}%), d bins less and earns more", 16, weight=600),
        _t(
            24,
            52,
            f"{cfg['n_series']} series × {cfg['counted_days']} replayed days; demand = recovered demand; assumed price "
            f"{cfg['economics']['price']:.2f}, cost {cfg['economics']['cost']:.2f}",
            12,
            MUTED,
        ),
        _t(24, 90, "Waste, % of units bought", 13, weight=600),
    ]
    x0, scale = 270, 110 / max(r[1]["waste_pct"] for r in rows) * 1.6
    for i, (name, r, col) in enumerate(rows):
        y = 106 + i * 34
        body.append(_t(24, y + 16, name, 12))
        w = r["waste_pct"] * scale
        body.append(f'<rect x="{x0}" y="{y + 3}" width="{w:.1f}" height="18" rx="3" fill="{col}"/>')
        body.append(_t(x0 + w + 8, y + 17, f"{r['waste_pct']:.2f}%", 12, INK, weight=600))
    # Right: profit gain of d with the 95% bootstrap interval.
    px, pw = 590, 150
    body.append(_t(px - 40, 90, "Profit gain of d, 95% CI", 13, weight=600))
    top = max(boot[k]["profit_after_penalty_pct"][2] for k in ("d_vs_a_matched", "d_vs_b_matched")) * 1.15
    for i, k in enumerate(("d_vs_a_matched", "d_vs_b_matched")):
        lo, mid, hi = boot[k]["profit_after_penalty_pct"]
        y = 106 + i * 34
        body.append(_t(px - 40, y + 16, "vs a" if i == 0 else "vs b", 12))
        sx = lambda v: px + v / top * pw  # noqa: E731
        body.append(f'<line x1="{sx(lo):.1f}" y1="{y + 12}" x2="{sx(hi):.1f}" y2="{y + 12}" stroke="{TEAL}" stroke-width="2"/>')
        body.append(f'<circle cx="{sx(mid):.1f}" cy="{y + 12}" r="5" fill="{TEAL}"/>')
        body.append(_t(sx(hi) + 8, y + 16, f"+{mid:.1f}% ({lo:.1f} to {hi:.1f})", 12, INK, weight=600))
    body.append(f'<line x1="{px}" y1="100" x2="{px}" y2="176" stroke="{LINE}"/>')
    body.append(_t(px, 192, "0", 11, MUTED, "middle"))
    a_unscaled = pol["a"]
    body.append(f'<rect x="24" y="222" width="812" height="78" rx="8" fill="{BG}" stroke="{LINE}"/>')
    body.append(_t(40, 246, "The trap this avoids", 13, AMBER, weight=700))
    body.append(
        _t(
            40,
            268,
            f"Unscaled, the naive rule wastes only {a_unscaled['waste_pct']:.2f}% because it runs out: its fill rate is "
            f"{a_unscaled['fill_rate_pct']:.1f}%.",
            12,
        )
    )
    body.append(
        _t(40, 288, "Waste is only comparable at equal availability, so every gain here is quoted at matched fill rate.", 12)
    )
    out.write_text(
        _svg(W, H, body, "Waste and profit of policy d against the naive and safety-stock rules tuned to the same fill rate")
    )
    return "roi"


def main() -> None:
    OUT.mkdir(exist_ok=True)
    print("figures/01_trap_one_day.svg:", trap_one_day(OUT / "01_trap_one_day.svg"))
    print("figures/02_method.svg:", method(OUT / "02_method.svg"))
    print("figures/03_roi_readout.svg:", roi(OUT / "03_roi_readout.svg"))


if __name__ == "__main__":
    main()
