# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8"]
# ///
"""Correcting noisy recorded stock with a hidden-Markov forward filter. SYNTHETIC corruption.

The dataset has no stock records, so this script corrupts the simulated stock of
the replay on purpose and checks whether a filter recovers it:

  true process   FIFO stock of policy d (simulate.py). On each series-day, with
                 probability LOSS_P, a fraction LOSS_FRAC of the shelf disappears
                 unrecorded (theft, damage, spoilage found late).
  book stock     deliveries - sales - recorded write-offs. It never sees the loss,
                 so it drifts above the truth.
  counts         every COUNT_EVERY days a staff count = truth + N(0, 1), rounded.
  filter         HMM over integer stock 0..G: predict with the known flows and the
                 loss kernel, update with the count likelihood; the posterior mean
                 is the inventory position fed to the ordering policy.

The loss model given to the filter is the true one, so this is a best case for the
filter. Nothing here is evidence about real stores. Needs data/forecast_h{1,3}.npz.

    uv run scripts/stock_hmm.py
"""
import argparse
import json
import sys
from pathlib import Path

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, str(Path(__file__).parent))
from fresh_core import Econ, PerishableStock  # noqa: E402
from simulate import COUNT_FROM, END_DAY, FIRST_ORIGIN, Data, make_policy, summarize  # noqa: E402

LOSS_P, LOSS_FRAC, COUNT_EVERY, COUNT_SD = 0.15, 0.40, 3, 1.0
MODES = ["truth", "book", "book_reset", "hmm"]


def loss_kernel(G):
    T = np.zeros((G, G))
    for s0 in range(G):
        T[s0, s0] += 1 - LOSS_P
        T[s0, int(round(s0 * (1 - LOSS_FRAC)))] += LOSS_P
    return T


def closed_loop(data, mode, seed, G, trace_series=None, losses=None):
    """losses: optional list; when given, the synthetic unrecorded loss of each day (S,) is appended (--export-trace)."""
    S = data.S
    rng = np.random.default_rng(seed)
    econ = Econ(1.0, 0.7, 0.0, 0.6)
    fn = make_policy("d", data, econ, 3, 1, 1, 6.0, 2.0, 0.95)
    last = min(END_DAY - 1, data.f(1)["last"], data.f(3)["last"])
    st = PerishableStock(S, 3)
    pipe = {}
    own = data.obs.copy()
    tot = {k: np.zeros(S) for k in ("sold", "wasted", "lost", "dem")}
    book = np.zeros(S)
    belief = np.zeros((S, G)); belief[:, 0] = 1.0
    T = loss_kernel(G)
    grid = np.arange(G)
    err = {"book": [], "book_reset": [], "hmm": []}
    trace = []
    rows = np.arange(S)[:, None]
    sid = np.arange(S)
    for d in range(FIRST_ORIGIN, END_DAY + 1):
        arrivals = np.zeros(S)
        if d > FIRST_ORIGIN:
            arrivals = pipe.pop(d, np.zeros(S))
            st.receive(arrivals)
            dem = data.D[:, d]
            sold = st.sell(dem)
            wasted = st.end_of_day()
            event = rng.random(S) < LOSS_P                   # unrecorded loss
            if losses is not None:
                losses.append(np.where(event, st.on_hand() * LOSS_FRAC, 0.0))
            st.stock *= np.where(event, 1 - LOSS_FRAC, 1.0)[:, None]
            own[:, d] = sold
            if d >= COUNT_FROM:
                tot["sold"] += sold; tot["wasted"] += wasted; tot["dem"] += dem; tot["lost"] += dem - sold
            book = np.maximum(book + arrivals - sold - wasted, 0.0)
            delta = np.rint(arrivals - sold - wasted).astype(int)
            idx = np.clip(grid[None, :] + delta[:, None], 0, G - 1)
            nb = np.zeros_like(belief)
            np.add.at(nb, (np.broadcast_to(rows, idx.shape), idx), belief)
            belief = nb @ T
        true = st.on_hand()
        counted = (d + sid) % COUNT_EVERY == 0
        count = np.maximum(np.rint(true + rng.normal(0, COUNT_SD, S)), 0)
        book_reset_now = np.where(counted, count, book)
        if mode == "book_reset":
            book = book_reset_now
        lik = np.exp(-0.5 * ((grid[None, :] - count[:, None]) / COUNT_SD) ** 2) + 1e-12
        post = belief * np.where(counted[:, None], lik, 1.0)
        belief = post / post.sum(1, keepdims=True)
        est_hmm = belief @ grid
        if d >= COUNT_FROM:
            err["book"].append(np.abs(np.maximum(book, 0) - true).mean() if mode != "book_reset" else np.nan)
            err["hmm"].append(np.abs(est_hmm - true).mean())
            err["book_reset"].append(np.abs(book_reset_now - true).mean())
        if trace_series is not None:
            trace.append([true[trace_series], book[trace_series], book_reset_now[trace_series], est_hmm[trace_series], counted[trace_series]])
        if d > last or d + 1 > END_DAY:
            continue
        pend = sum(pipe.values(), np.zeros(S))
        est = {"truth": true, "book": book, "book_reset": book_reset_now, "hmm": est_hmm}[mode]
        ip = est + pend
        pipe[d + 1] = pipe.get(d + 1, 0) + fn(d - FIRST_ORIGIN, d, ip, own)
    return tot, econ, err, np.array(trace)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/stock_hmm")
    ap.add_argument("--seeds", type=int, default=3)
    ap.add_argument("--export-trace", default=None, help="also write the per-series daily trace of the figure's run (mode hmm, "
                    "seed 0) for every series to this parquet file, e.g. data/stock_trace.parquet")
    ap.add_argument("--trace-only", action="store_true", help="with --export-trace: skip the mode runs, metrics.json and figure")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    data = Data(a.data_dir)
    G = int(np.ceil(2.0 * data.f(1)["mdem"].max())) + 40
    if a.export_trace:
        export_trace(data, G, a.export_trace)
        if a.trace_only:
            return
    res = {}
    for mode in MODES:
        runs, errs = [], []
        for seed in range(a.seeds):
            tot, econ, err, _ = closed_loop(data, mode, seed, G)
            runs.append(summarize(tot, econ))
            errs.append({k: float(np.nanmean(v)) if len(v) and not np.all(np.isnan(v)) else None for k, v in err.items()})
        res[mode] = {k: float(np.mean([r[k] for r in runs])) for k in runs[0]}
        res[mode]["stock_mae_units"] = 0.0 if mode == "truth" else float(np.mean([e[mode] for e in errs]))
        print(mode, {k: round(v, 2) for k, v in res[mode].items()}, flush=True)
    m = {
        "synthetic": True,
        "corruption": {"loss_probability_per_series_day": LOSS_P, "loss_fraction_of_shelf": LOSS_FRAC,
                       "count_every_days": COUNT_EVERY, "count_noise_sd_units": COUNT_SD,
                       "filter_knows_true_loss_model": True, "seeds": a.seeds, "grid_size": G},
        "policy": "d (shelf-aware newsvendor, conformal quantiles), shelf life 3, lead 1, pack 6",
        "modes": res,
        "note": "stock_mae_units: mean absolute error, in units per series-day, of the stock estimate that mode used for its orders, against the true on-hand stock after close, counted days only, on that mode's own trajectory",
    }
    (out / "metrics.json").write_text(json.dumps(m, indent=2))

    sid = int(np.argsort(data.f(1)["mdem"][0])[data.S // 2])
    _, _, _, tr = closed_loop(data, "hmm", 0, G, trace_series=sid)
    fig, ax = plt.subplots(1, 2, figsize=(14, 4.4))
    days = np.arange(FIRST_ORIGIN, END_DAY + 1)
    ax[0].plot(days, tr[:, 0], color="k", lw=2, label="true stock")
    ax[0].plot(days, tr[:, 1], color="#fde725", label="book stock (no counts)")
    ax[0].plot(days, tr[:, 3], color="#31688e", lw=2, label="HMM posterior mean")
    ax[0].plot(days[tr[:, 4] > 0], tr[tr[:, 4] > 0, 2], "o", color="#d62728", ms=4, label="count")
    ax[0].set(title=f"Synthetic corruption, series {sid}: stock after close", xlabel="day index", ylabel="units")
    ax[0].legend(frameon=False, fontsize=8)
    prof = [res[k]["profit_after_switch_penalty"] for k in MODES]
    ax[1].bar(range(4), prof, color=["#440154", "#fde725", "#35b779", "#31688e"])
    ax[1].set_xticks(range(4), ["true stock", "book", "book + count reset", "HMM"])
    for i, k in enumerate(MODES):
        ax[1].text(i, prof[i], f"fill {res[k]['fill_rate_pct']:.1f}%\nwaste {res[k]['waste_pct']:.1f}%", ha="center", va="bottom", fontsize=8)
    ax[1].set(title="Profit after stockout penalty when orders use each stock estimate", ylim=(min(prof) * 0.9, max(prof) * 1.05))
    fig.tight_layout()
    fig.savefig(out / "stock_hmm.png", dpi=130)


def export_trace(data, G, path):
    """Same run as the figure (mode hmm, seed 0), traced for all series. Columns per series-day: true stock after close,
    book stock (never reset in this mode), HMM posterior mean, the noisy count on count days, and the unrecorded loss."""
    import pandas as pd
    losses = []
    _, _, _, tr = closed_loop(data, "hmm", 0, G, trace_series=np.arange(data.S), losses=losses)  # (days, 5, S)
    days = np.arange(FIRST_ORIGIN, END_DAY + 1)
    loss = np.vstack([np.zeros((1, data.S)), np.array(losses)])     # no sales (and no loss) on the first day
    sid = data.series_ids
    df = pd.DataFrame({
        "series_id": np.tile(sid, len(days)), "day": np.repeat(days, data.S),
        "true_stock": tr[:, 0].ravel(), "book_stock": tr[:, 1].ravel(), "filtered_stock": tr[:, 3].ravel(),
        "counted_stock": np.where(tr[:, 4] > 0, tr[:, 2], np.nan).ravel(), "loss_units": np.where(loss > 0, loss, np.nan).ravel()})
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(path, index=False)


if __name__ == "__main__":
    main()
