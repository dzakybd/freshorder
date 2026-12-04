# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas>=2", "pyarrow>=15", "numpy>=1.26", "matplotlib>=3.8", "lightgbm>=4.3", "scikit-learn>=1.4"]
# ///
"""How weather, holidays, promotions and discounts move demand, and whether weather helps the forecast.

Part 1, context effects (descriptive, within-series)
  Each series-day's recovered demand is divided by the series' own baseline: the mean recovered
  demand of the same series over the 7 days before and after (the day itself excluded), using only
  days without a promotion (activity_flag = 0). Comparing a series with itself removes item mix.
  Model A (day-level factors): weighted least squares of that ratio on weekday dummies, weekday
  public holidays, rain bands, temperature-anomaly bands, promotion and discount bands; weights =
  baseline (so the fit is a ratio of sums, dominated by volume). 95 % CIs from a 7-day block
  bootstrap over calendar days, because weather and holidays vary by day, not by series.
  Model B (series-level factors): the same ratio on one dummy per calendar day + promotion +
  discount bands, so promotion and discount are compared within the same day; CIs from a
  bootstrap over series.
  Fitted per first_category_id with at least MIN_SERIES series, and pooled ("all").

Part 2, weather in the forecast
  Re-runs forecast.py's LightGBM quantile protocol (same features, origins, 7-day refits,
  14-day split-conformal step; forecast.py's own functions) with weather columns appended:
    base             no weather (must reproduce results/forecast/metrics.json)
    weather_lag      weather of the order day (known when ordering)
    weather_actual   observed weather of the target day(s): a perfect weather forecast, an upper bound
  Scores WAPE / CRPS / coverage with paired bootstraps (over series and over target days), then
  replays policy d (shelf-aware newsvendor on conformal quantiles) with simulate.py's machinery,
  unmatched and with the order-up-to level tuned to base d's fill rate.
  Forecast files go to data/context/<variant>/forecast_h{1,3}.npz (data/ is git-ignored).

    uv run scripts/context_effects.py
    uv run scripts/context_effects.py --reuse-forecasts --boot 200
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

WIN = 7  # baseline window: 7 days before and after
MIN_BASE_DAYS = 4  # promotion-free days needed in the window for a baseline
MIN_SERIES = 30  # category groups smaller than this are not reported on their own
RATIO_CAP = 10.0  # demand / baseline is capped here (weights make this matter little)
TEMP_BAND = 1.0  # degrees C: "colder" / "warmer" than the series' surrounding fortnight
BLOCK_DAYS = 7
WEATHER = ["precpt", "avg_temperature", "avg_humidity", "avg_wind_level"]
DOW = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DISC_BANDS = ["full price", "discount 0-10%", "discount 10-20%", "discount >20%"]


# ------------------------------------------------------------------ helpers (numpy only, tested)
def centered_mean(X, ok, win=WIN, min_days=MIN_BASE_DAYS):
    """Mean of X[:, t-win .. t+win] without day t, over cells where ok. NaN if fewer than min_days such cells."""
    S, D = X.shape
    v = np.where(ok, X, 0.0)
    n = ok.astype(float)
    cv = np.concatenate([np.zeros((S, 1)), np.cumsum(v, 1)], 1)
    cn = np.concatenate([np.zeros((S, 1)), np.cumsum(n, 1)], 1)
    t = np.arange(D)
    lo, hi = np.clip(t - win, 0, D), np.clip(t + win + 1, 0, D)
    tot = cv[:, hi] - cv[:, lo] - v
    cnt = cn[:, hi] - cn[:, lo] - n
    return np.where(cnt >= min_days, tot / np.maximum(cnt, 1.0), np.nan)


def day_of_week(dates):
    """Monday = 0 for numpy datetime64 values."""
    return ((np.asarray(dates).astype("datetime64[D]").astype(np.int64) + 3) % 7).astype(int)


def weekday_holidays(dates, holiday_flag):
    """Public holidays that fall Monday-Friday: holiday_flag marks weekends and holidays together."""
    return (np.asarray(holiday_flag) == 1) & (day_of_week(dates) < 5)


def discount_band(disc):
    """0 full price (>= 0.999), 1 price 0.9-0.999, 2 price 0.8-0.9, 3 price < 0.8 (discount = price ratio)."""
    d = np.asarray(disc, float)
    return np.select([d >= 0.999, d >= 0.9, d >= 0.8], [0, 1, 2], 3)


def rain_band(p, thr_mid, thr_heavy):
    """0 below thr_mid, 1 between, 2 at or above thr_heavy."""
    p = np.asarray(p, float)
    return np.select([p >= thr_heavy, p >= thr_mid], [2, 1], 0)


def temp_band(anom, width=TEMP_BAND):
    """0 within +-width of the surrounding fortnight, 1 colder, 2 warmer."""
    a = np.asarray(anom, float)
    return np.select([a < -width, a > width], [1, 2], 0)


def one_hot(codes, n, drop_first=True):
    m = (np.asarray(codes)[:, None] == np.arange(n)[None, :]).astype(float)
    return m[:, 1:] if drop_first else m


def cluster_moments(X, y, w, cl, n_cl):
    """Per-cluster weighted normal equations X'WX (n_cl, k, k) and X'Wy (n_cl, k)."""
    k = X.shape[1]
    XtX, Xty = np.zeros((n_cl, k, k)), np.zeros((n_cl, k))
    order = np.argsort(cl, kind="stable")
    edges = np.searchsorted(cl[order], np.arange(n_cl + 1))
    for c in range(n_cl):
        r = order[edges[c] : edges[c + 1]]
        if len(r) == 0:
            continue
        Xw = X[r] * w[r, None]
        XtX[c] = X[r].T @ Xw
        Xty[c] = Xw.T @ y[r]
    return XtX, Xty


def solve_wls(XtX, Xty, mult=None):
    """Coefficients from summed cluster moments, clusters weighted by mult (bootstrap counts).
    A coefficient whose regressor has no weight in the sample is NaN."""
    mult = np.ones(len(XtX)) if mult is None else np.asarray(mult, float)
    A = np.tensordot(mult, XtX, 1)
    b = mult @ Xty
    beta = np.linalg.lstsq(A, b, rcond=None)[0]
    beta[np.diag(A) <= 1e-12] = np.nan
    return beta


def block_counts(n_units, block, rng):
    """Bootstrap multiplicities for units 0..n_units-1 resampled in consecutive blocks."""
    starts = np.arange(0, n_units, block)
    pick = rng.integers(0, len(starts), len(starts))
    m = np.zeros(n_units)
    for s in starts[pick]:
        m[s : s + block] += 1
    return m


def ci(x):
    x = np.asarray(x, float)
    x = x[np.isfinite(x)]
    return [float(v) for v in np.percentile(x, [2.5, 97.5])] if len(x) else [None, None]


def weather_features(W, origins, h, mode):
    """Weather columns for each (origin, series), origin-major like forecast.features().

    lag: the order day's weather (known when ordering); actual: the mean over the h target days
    (observed, i.e. a perfect weather forecast). Both add the temperature and rain anomaly against
    the trailing 14 days up to the origin."""
    out = []
    for o in origins:
        if mode == "lag":
            cur = [W[c][:, o] for c in WEATHER]
        elif mode == "actual":
            cur = [W[c][:, o + 1 : o + 1 + h].mean(1) for c in WEATHER]
        else:
            raise ValueError(mode)
        trail_t = W["avg_temperature"][:, max(0, o - 13) : o + 1].mean(1)
        trail_p = W["precpt"][:, max(0, o - 13) : o + 1].mean(1)
        out.append(np.column_stack(cur + [cur[1] - trail_t, cur[0] - trail_p]))
    return np.vstack(out)


# ---------------------------------------------------------------------------------- data
def load_panel(data_dir):
    import pandas as pd

    d = pd.read_parquet(Path(data_dir) / "demand.parquet")
    s = pd.read_parquet(Path(data_dir) / "subset.parquet", columns=["series_id", "day", "avg_humidity", "avg_wind_level"])
    d = d.merge(s, on=["series_id", "day"], how="left", validate="one_to_one")
    g = lambda c: d.pivot(index="series_id", columns="day", values=c).values  # noqa: E731
    dates = np.sort(d.dt.unique()).astype("datetime64[D]")
    P = {c: g(c) for c in ["demand", "sales", "discount", "holiday_flag", "activity_flag", "stock_hour6_22_cnt", *WEATHER]}
    P["store"] = d.groupby("series_id").store_id.first().values
    P["cat"] = d.groupby("series_id").first_category_id.first().values
    P["dates"] = dates
    return P


# ------------------------------------------------------------------------ part 1: effects
def context_effects(P, n_boot, rng):
    S, D = P["demand"].shape
    dates = P["dates"]
    dow = day_of_week(dates)
    hol_day = P["holiday_flag"][0]  # one flag per date, same for every store
    wk_hol = weekday_holidays(dates, hol_day)
    unflagged_weekend = (dow >= 5) & (hol_day == 0)
    flagged_weekday = wk_hol

    act = P["activity_flag"].astype(bool)
    base = centered_mean(P["demand"], ~act)
    with np.errstate(divide="ignore", invalid="ignore"):
        ratio = np.minimum(P["demand"] / base, RATIO_CAP)

    # store-day weather (identical for all series of a store on a day)
    store_day_p = np.array([P["precpt"][P["store"] == st][0] for st in np.unique(P["store"])])
    thr_mid, thr_heavy = (float(v) for v in np.percentile(store_day_p, [50, 90]))
    rb = rain_band(P["precpt"], thr_mid, thr_heavy)
    t_anom = P["avg_temperature"] - centered_mean(P["avg_temperature"], np.ones_like(act))
    tb = temp_band(t_anom)
    db = discount_band(P["discount"])

    DD = np.broadcast_to(np.arange(D), (S, D))
    SS = np.broadcast_to(np.arange(S)[:, None], (S, D))
    valid = np.isfinite(ratio) & (base > 0)

    def design_a(m):
        X = np.column_stack(
            [
                np.ones(m.sum()),
                one_hot(dow[DD[m]], 7),
                wk_hol[DD[m]].astype(float),
                one_hot(rb[m], 3),
                one_hot(tb[m], 3),
                act[m].astype(float),
                one_hot(db[m], 4),
            ]
        )
        names = [
            "intercept",
            *[f"dow_{x}" for x in DOW[1:]],
            "weekday_public_holiday",
            "rain_moderate",
            "rain_heavy",
            "temp_colder",
            "temp_warmer",
            "promotion",
            *DISC_BANDS[1:],
        ]
        return X, names

    def design_b(m):
        X = np.column_stack([one_hot(DD[m], D, drop_first=False), act[m].astype(float), one_hot(db[m], 4)])
        return X, [f"day_{i}" for i in range(D)] + ["promotion", *DISC_BANDS[1:]]

    groups = {"all": np.ones(S, bool)}
    for c, n in sorted(zip(*np.unique(P["cat"], return_counts=True), strict=True), key=lambda x: -x[1]):
        if n >= MIN_SERIES:
            groups[f"cat_{int(c)}"] = P["cat"] == c

    day_keys = ["dow_sat", "dow_sun", "weekday_public_holiday", "rain_moderate", "rain_heavy", "temp_colder", "temp_warmer"]
    ser_keys = ["promotion", *DISC_BANDS[1:]]
    out = {}
    for gname, gm in groups.items():
        m = valid & gm[:, None]
        y, w = ratio[m], base[m]
        res = {"n_series": int(gm.sum()), "n_series_days": int(m.sum()), "effects": {}}
        # model A: day-level factors, block bootstrap over days
        X, names = design_a(m)
        M, V = cluster_moments(X, y, w, DD[m], D)
        b0 = solve_wls(M, V)
        boots = np.array([solve_wls(M, V, block_counts(D, BLOCK_DAYS, rng)) for _ in range(n_boot)])
        for k in day_keys:
            j = names.index(k)
            res["effects"][k] = {"shift": float(b0[j]), "ci95": ci(boots[:, j]), "model": "A", "ci_over": "7-day blocks of days"}
        res["reference_ratio_model_a"] = float(b0[0])
        # model B: series-level factors within the same day, bootstrap over series
        X, names = design_b(m)
        sid = SS[m]
        Ms, Vs = cluster_moments(X, y, w, sid, S)
        b0 = solve_wls(Ms, Vs)
        boots = []
        members = np.where(gm)[0]
        for _ in range(n_boot):
            mult = np.zeros(S)
            np.add.at(mult, rng.choice(members, len(members)), 1)
            boots.append(solve_wls(Ms, Vs, mult)[-4:])
        boots = np.array(boots)
        for i, k in enumerate(ser_keys):
            j = names.index(k)
            share = float(w[X[:, j] > 0].sum() / w.sum())
            res["effects"][k] = {
                "shift": float(b0[j]),
                "ci95": ci(boots[:, i]),
                "model": "B",
                "ci_over": "series",
                "weight_share": share,
            }
        out[gname] = res

    # robustness: pooled model A on in-stock days only (observed sales equal demand there)
    clean = valid & (P["stock_hour6_22_cnt"] == 0)
    X, names = design_a(clean)
    M, V = cluster_moments(X, ratio[clean], base[clean], DD[clean], D)
    b0 = solve_wls(M, V)
    boots = np.array([solve_wls(M, V, block_counts(D, BLOCK_DAYS, rng)) for _ in range(n_boot)])
    robust = {
        k: {"shift": float(b0[names.index(k)]), "ci95": ci(boots[:, names.index(k)])}
        for k in [*day_keys, "promotion", *DISC_BANDS[1:]]
    }

    day_idx = np.arange(D)
    temp_mean = P["avg_temperature"].mean(0)
    rain_mean = P["precpt"].mean(0)
    facts = {
        "first_date": str(dates[0]),
        "last_date": str(dates[-1]),
        "n_days": int(D),
        "n_series": int(S),
        "n_stores": int(len(np.unique(P["store"]))),
        "weekday_public_holidays": [str(x) for x in dates[wk_hol]],
        "weekend_days_not_flagged": [str(x) for x in dates[unflagged_weekend]],
        "n_flagged_weekday_days": int(flagged_weekday.sum()),
        "rain_thresholds_precpt": {"moderate_from_p50": thr_mid, "heavy_from_p90": thr_heavy},
        "n_store_days_by_rain_band": {
            k: int((store_day_p >= lo).sum() - (store_day_p >= hi).sum())
            for k, lo, hi in (("light", -np.inf, thr_mid), ("moderate", thr_mid, thr_heavy), ("heavy", thr_heavy, np.inf))
        },
        "heavy_rain_dates": [str(x) for x in dates[(store_day_p >= thr_heavy).any(0)]],
        "temperature_anomaly_band_c": TEMP_BAND,
        "n_series_days_by_temp_band": {k: int((tb[valid] == i).sum()) for i, k in enumerate(["normal", "colder", "warmer"])},
        "corr_daily_temperature_vs_day_index": float(np.corrcoef(temp_mean, day_idx)[0, 1]),
        "corr_daily_rain_vs_day_index": float(np.corrcoef(rain_mean, day_idx)[0, 1]),
        "corr_daily_rain_vs_temperature": float(np.corrcoef(rain_mean, temp_mean)[0, 1]),
        "lag1_autocorr_daily_rain": float(np.corrcoef(rain_mean[1:], rain_mean[:-1])[0, 1]),
        "lag1_autocorr_daily_temperature_anomaly": float(
            np.corrcoef(np.nanmean(t_anom, 0)[1:], np.nanmean(t_anom, 0)[:-1])[0, 1]
        ),
        "share_series_days_with_promotion": float(act.mean()),
        "share_promotion_days_also_discounted": float((P["discount"][act] < 0.999).mean()),
        "share_series_days_with_baseline": float(valid.mean()),
        "groups_reported": {k: int(v.sum()) for k, v in groups.items()},
    }
    return {"facts": facts, "by_group": out, "robustness_in_stock_days_only_all": robust}


# ---------------------------------------------------------------------- part 2: forecast
def run_forecast(A, W, h, mode, seed=None):
    """forecast.py's block loop for lgbm_raw / lgbm_sorted / lgbm_conf, with optional weather columns."""
    import forecast as fc
    from fresh_core import TAUS, conformalize, rearrange

    S, D = A["S"], A["D"]
    last = D - 1 - h
    origins = list(range(fc.BLOCK0, last + 1))
    all_o = list(range(fc.FIRST_ORIGIN, last + 1))
    Fr, SCr, Yr, ORr = fc.features(A["rec"], A, all_o, h)
    if mode:
        Fr = np.column_stack([Fr, weather_features(W, all_o, h, mode)])
    idx = lambda lo, hi: np.where((ORr >= lo) & (ORr <= hi))[0]  # noqa: E731
    n = len(origins) * S
    raw, conf = np.zeros((n, len(TAUS))), np.zeros((n, len(TAUS)))
    scale_out, block_id = np.zeros(n), np.zeros(n, int)
    saved = dict(fc.LGB)
    if seed is not None:
        fc.LGB["random_state"] = seed
    try:
        for b in range(fc.BLOCK0, last + 1, fc.BLOCK):
            hi_o = min(b + fc.BLOCK - 1, last)
            te, tr, ca = idx(b, hi_o), idx(fc.FIRST_ORIGIN, b - fc.CAL_DAYS - h), idx(b - fc.CAL_DAYS - h + 1, b - h)
            sc_te, sc_ca, sc_tr = SCr[te] * h, SCr[ca] * h, SCr[tr] * h
            q_ca, q_te = fc.fit_predict_quantiles(Fr[tr], Yr[tr] / sc_tr, [Fr[ca], Fr[te]])
            q_ca, q_te = q_ca * sc_ca[:, None], q_te * sc_te[:, None]
            rows = slice((b - fc.BLOCK0) * S, (hi_o - fc.BLOCK0 + 1) * S)
            raw[rows] = np.maximum(q_te, 0.0)
            conf[rows] = conformalize(rearrange(q_te), sc_te, rearrange(q_ca), Yr[ca], sc_ca)
            scale_out[rows], block_id[rows] = sc_te, b
    finally:
        fc.LGB.clear()
        fc.LGB.update(saved)
    org = np.repeat(origins, S)
    y = np.concatenate([fc.hsum(A["rec"], o, h) for o in origins])
    return {
        "sid": np.tile(np.arange(S), len(origins)),
        "origin": org,
        "y": y,
        "y_obs": np.concatenate([fc.hsum(A["obs"], o, h) for o in origins]),
        "clean": np.concatenate([(A["oos"][:, o + 1 : o + 1 + h] == 0).all(1) for o in origins]),
        "scale": scale_out,
        "mean": np.zeros(n),
        "sigma": np.zeros(n),
        "block": block_id,
        "taus": TAUS,
        "Q_lgbm_raw": raw,
        "Q_lgbm_sorted": rearrange(raw),
        "Q_lgbm_conf": conf,
    }


def row_scores(y, q):
    from fresh_core import crps_from_quantiles

    return {
        "ae": np.abs(y - q[:, 9]),
        "crps": crps_from_quantiles(y, q),
        "cov80": ((y >= q[:, 1]) & (y <= q[:, 17])).astype(float),
        "cov90": ((y >= q[:, 0]) & (y <= q[:, 18])).astype(float),
    }


def agg(sc, y, mult=None, cl=None, n_cl=None):
    """WAPE, CRPS (share of demand), coverage; optionally with cluster bootstrap multiplicities."""
    if mult is None:
        return {
            "wape_p50": sc["ae"].sum() / y.sum(),
            "crps_scaled": sc["crps"].sum() / y.sum(),
            "coverage_80": sc["cov80"].mean(),
            "coverage_90": sc["cov90"].mean(),
        }
    s = lambda v: mult @ np.bincount(cl, v, n_cl)  # noqa: E731
    ny, nn = s(y), s(np.ones_like(y))
    return {
        "wape_p50": s(sc["ae"]) / ny,
        "crps_scaled": s(sc["crps"]) / ny,
        "coverage_80": s(sc["cov80"]) / nn,
        "coverage_90": s(sc["cov90"]) / nn,
    }


def compare_forecasts(fb, fv, key, n_boot, rng, score_from):
    m = fb["origin"] >= score_from
    y = fb["y"][m]
    sb, sv = row_scores(y, fb[f"Q_{key}"][m]), row_scores(y, fv[f"Q_{key}"][m])
    point_b, point_v = agg(sb, y), agg(sv, y)
    out = {
        "base": {k: float(v) for k, v in point_b.items()},
        "variant": {k: float(v) for k, v in point_v.items()},
        "delta": {k: float(point_v[k] - point_b[k]) for k in point_b},
    }
    sid, org = fb["sid"][m], fb["origin"][m] - score_from
    for name, cl, n_cl in (("series", sid, int(sid.max()) + 1), ("target_day_blocks", org, int(org.max()) + 1)):
        deltas = {k: [] for k in point_b}
        for _ in range(n_boot):
            if name == "series":
                mult = np.bincount(rng.integers(0, n_cl, n_cl), minlength=n_cl).astype(float)
            else:
                mult = block_counts(n_cl, BLOCK_DAYS, rng)
            ab, av = agg(sb, y, mult, cl, n_cl), agg(sv, y, mult, cl, n_cl)
            for k in deltas:
                deltas[k].append(av[k] - ab[k])
        out[f"delta_ci95_over_{name}"] = {k: ci(v) for k, v in deltas.items()}
    return out


def replay_variants(data_dir, dirs, n_boot, rng):
    import simulate as sim

    data = sim.Data(data_dir)
    base = dict(shelf_life=3, margin=0.30, lead=1, review=1, pack=6.0, cap_mult=2.0, switch=0.6, salvage=0.0)

    def use(dr):
        data.dir, data._f, data._scen = Path(dr), {}, {}

    res, econ = {}, None
    for v, dr in dirs.items():
        use(dr)
        r, econ = sim.run(data, ["d"], **base)
        res[v] = {"d": r["d"]}
    target = sim.summarize(res["base"]["d"], econ)["fill_rate_pct"]
    levels = {}
    for v, dr in dirs.items():
        use(dr)
        last1 = min(sim.END_DAY - 1, data.f(1)["last"])
        lo, hi = 0.3, 0.999
        for _ in range(16):
            mid = 0.5 * (lo + hi)
            t = sim.replay(data, sim.make_level_policy("d_conf", mid, data, 6.0), 3, 1, 1, last1)
            if sim.summarize(t, econ)["fill_rate_pct"] < target:
                lo = mid
            else:
                hi = mid
        res[v]["d_matched"], levels[v] = t, mid
    keys = ("waste_pct", "fill_rate_pct", "lost_sales_pct", "gross_margin", "profit_after_switch_penalty")
    out = {
        "config": {
            **base,
            "policy": "d (shelf-aware newsvendor on conformal LightGBM quantiles)",
            "matched": "order-up-to the conformal quantile level that gives base d's fill rate",
            "target_fill_rate_pct": target,
        },
        "policies": {v: {p: {k: sim.summarize(t, econ)[k] for k in keys} for p, t in r.items()} for v, r in res.items()},
        "matched_quantile_level": levels,
    }
    S = data.S
    for v in dirs:
        if v == "base":
            continue
        for p in ("d", "d_matched"):
            bs = []
            for _ in range(n_boot):
                i = rng.integers(0, S, S)
                a, b = sim.summarize(res[v][p], econ, i), sim.summarize(res["base"][p], econ, i)
                bs.append(
                    [
                        a["waste_pct"] - b["waste_pct"],
                        a["fill_rate_pct"] - b["fill_rate_pct"],
                        a["profit_after_switch_penalty"] / b["profit_after_switch_penalty"] * 100 - 100,
                    ]
                )
            bs = np.array(bs)
            a, b = out["policies"][v][p], out["policies"]["base"][p]
            out.setdefault("paired_vs_base", {}).setdefault(v, {})[p] = {
                "waste_pp": a["waste_pct"] - b["waste_pct"],
                "fill_rate_pp": a["fill_rate_pct"] - b["fill_rate_pct"],
                "profit_after_penalty_pct": a["profit_after_switch_penalty"] / b["profit_after_switch_penalty"] * 100 - 100,
                "ci95_over_series": {
                    "waste_pp": ci(bs[:, 0]),
                    "fill_rate_pp": ci(bs[:, 1]),
                    "profit_after_penalty_pct": ci(bs[:, 2]),
                },
            }
    return out


# ---------------------------------------------------------------------------- takeaways
def _fmt(e, pct=True):
    lo, hi = e["ci95"]
    s = (lambda x: f"{x * 100:+.1f}%") if pct else (lambda x: f"{x:+.2f}")
    sure = "CI excludes 0" if lo is not None and (lo > 0 or hi < 0) else "CI includes 0"
    return f"{s(e['shift'])} (95% CI {s(lo)} to {s(hi)}; {sure})"


def takeaways(m):
    t = []
    eff = m["context_effects"]["by_group"]["all"]["effects"]
    f = m["context_effects"]["facts"]
    lab = {
        "dow_sat": "Saturdays vs Mondays",
        "dow_sun": "Sundays vs Mondays",
        "weekday_public_holiday": f"weekday public holidays ({f['n_flagged_weekday_days']} days) vs normal weekdays",
        "rain_heavy": "heavy-rain days (top 10% of store-days) vs below-median rain",
        "rain_moderate": "moderate-rain days vs below-median rain",
        "temp_warmer": f"days >{TEMP_BAND:.0f} C warmer than their fortnight",
        "temp_colder": f"days >{TEMP_BAND:.0f} C colder than their fortnight",
        "promotion": "promotion days (activity_flag) vs the same item's non-promotion baseline, same day",
        "discount >20%": "price cut >20% vs full price, same day, promotion held fixed",
    }
    for k, s in lab.items():
        t.append(f"All {f['n_series']} series: {s}: demand {_fmt(eff[k])} of the series' own baseline.")
    rob = m["context_effects"]["robustness_in_stock_days_only_all"]
    for k in ("weekday_public_holiday", "temp_warmer", "rain_heavy", "promotion"):
        t.append(
            f"Robustness, in-stock days only (no recovered demand): {k.replace('_', ' ')} {_fmt(rob[k])}, "
            f"vs {eff[k]['shift'] * 100:+.1f}% on all days; in-stock days under-sample high-demand days, so both are shown."
        )
    groups = {g: r for g, r in m["context_effects"]["by_group"].items() if g != "all"}
    for k in ("promotion", "rain_heavy"):
        vals = sorted(((r["effects"][k]["shift"], g) for g, r in groups.items()))
        t.append(
            f"Across the {len(groups)} category groups with >= {MIN_SERIES} series, the {k.replace('_', ' ')} shift ranges "
            f"from {vals[0][0] * 100:+.1f}% ({vals[0][1]}) to {vals[-1][0] * 100:+.1f}% ({vals[-1][1]})."
        )
    t.append(
        f"Confounders: temperature tracks the calendar (corr with day index {f['corr_daily_temperature_vs_day_index']:.2f}), "
        f"rain is persistent (lag-1 autocorrelation {f['lag1_autocorr_daily_rain']:.2f}) and its heavy days cluster in "
        f"{f['heavy_rain_dates'][0]}..{f['heavy_rain_dates'][-1]}; only {f['n_flagged_weekday_days']} holidays fall on weekdays; "
        "the city is anonymised, so none of this transfers to another climate without new data."
    )
    fc = m["forecast_weather"]["h1"]
    for v in ("weather_lag", "weather_actual"):
        c = fc[v]["lgbm_conf"]
        d, cs, cd = c["delta"], c["delta_ci95_over_series"], c["delta_ci95_over_target_day_blocks"]
        t.append(
            f"Forecast with {v.replace('_', ' ')} (h=1, conformal): WAPE {d['wape_p50'] * 100:+.2f} pp "
            f"(CI over days {cd['wape_p50'][0] * 100:+.2f} to {cd['wape_p50'][1] * 100:+.2f}), CRPS {d['crps_scaled'] * 100:+.2f} pp "
            f"(CI over days {cd['crps_scaled'][0] * 100:+.2f} to {cd['crps_scaled'][1] * 100:+.2f}; over series "
            f"{cs['crps_scaled'][0] * 100:+.2f} to {cs['crps_scaled'][1] * 100:+.2f}), 80% coverage {d['coverage_80'] * 100:+.2f} pp."
        )
    nf = m["forecast_weather"].get("seed_noise_floor_h1")
    if nf:
        t.append(
            f"For scale: refitting the no-weather model with other random seeds moves CRPS by up to "
            f"{nf['max_abs_delta']['crps_scaled'] * 100:.2f} pp and WAPE by up to {nf['max_abs_delta']['wape_p50'] * 100:.2f} pp."
        )
    rp = m["replay"]["paired_vs_base"]
    for v in rp:
        r = rp[v]["d_matched"]
        c = r["ci95_over_series"]
        t.append(
            f"Replay at matched fill rate ({m['replay']['config']['target_fill_rate_pct']:.2f}%), {v.replace('_', ' ')} vs no weather: "
            f"waste {r['waste_pp']:+.3f} pp (CI {c['waste_pp'][0]:+.3f} to {c['waste_pp'][1]:+.3f}), profit after penalty "
            f"{r['profit_after_penalty_pct']:+.2f}% (CI {c['profit_after_penalty_pct'][0]:+.2f} to {c['profit_after_penalty_pct'][1]:+.2f})."
        )
    return t


# -------------------------------------------------------------------------------- figures
def figures(m, out):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    by = m["context_effects"]["by_group"]
    keys = [
        "dow_sat",
        "dow_sun",
        "weekday_public_holiday",
        "rain_moderate",
        "rain_heavy",
        "temp_colder",
        "temp_warmer",
        "promotion",
        *DISC_BANDS[1:],
    ]
    gs = list(by)
    fig, axs = plt.subplots(2, 6, figsize=(20, 7.5), sharey=True)
    for ax, k in zip(axs.flat, keys, strict=False):
        for i, g in enumerate(gs):
            e = by[g]["effects"][k]
            lo, hi = e["ci95"]
            col = "#440154" if g == "all" else "#31688e"
            ax.plot([lo * 100, hi * 100], [i, i], color=col, lw=2)
            ax.plot(e["shift"] * 100, i, "o", color=col, ms=5)
        ax.axvline(0, color="k", lw=0.7)
        ax.set_title(k.replace("_", " "), fontsize=10)
        ax.set_xlabel("% of own baseline")
    axs.flat[0].set_yticks(range(len(gs)), [f"{g} (n={by[g]['n_series']})" for g in gs])
    axs.flat[6].set_yticks(range(len(gs)), [f"{g} (n={by[g]['n_series']})" for g in gs])
    for ax in axs.flat[len(keys) :]:
        ax.axis("off")
    fig.suptitle("Demand shift vs the series' own baseline, 95% bootstrap CI (day factors: day blocks; promo/discount: series)")
    fig.tight_layout()
    fig.savefig(out / "context_effects.png", dpi=120)
    plt.close(fig)

    fc = m["forecast_weather"]["h1"]
    fig, axs = plt.subplots(1, 3, figsize=(15, 4))
    for ax, k in zip(axs, ("wape_p50", "crps_scaled", "coverage_80"), strict=True):
        for i, v in enumerate(("weather_lag", "weather_actual")):
            c = fc[v]["lgbm_conf"]
            for j, (cl, col) in enumerate((("series", "#31688e"), ("target_day_blocks", "#fde725"))):
                lo, hi = c[f"delta_ci95_over_{cl}"][k]
                yy = i + (j - 0.5) * 0.2
                ax.plot([lo * 100, hi * 100], [yy, yy], color=col, lw=3, label=f"CI over {cl}" if i == 0 else None)
            ax.plot(c["delta"][k] * 100, i, "ko")
        ax.axvline(0, color="k", lw=0.7)
        ax.set_yticks([0, 1], ["weather lag", "weather actual"])
        ax.set_title(f"{k}: weather minus no weather, pp")
    axs[0].legend(frameon=False, fontsize=8)
    fig.tight_layout()
    fig.savefig(out / "forecast_weather.png", dpi=120)
    plt.close(fig)


# ------------------------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--out", default="results/context")
    ap.add_argument("--boot", type=int, default=300)
    ap.add_argument("--seeds", type=int, default=2, help="extra seeds for the no-weather noise floor (h=1)")
    ap.add_argument("--reuse-forecasts", action="store_true", help="load data/context/*/forecast_h*.npz if present")
    ap.add_argument("--no-figures", action="store_true")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(0)
    t0 = time.time()

    P = load_panel(a.data_dir)
    m = {"method": __doc__.strip().split("\n\n")[1:3], "context_effects": context_effects(P, a.boot, rng)}
    print(f"part 1 done in {time.time() - t0:.0f}s", flush=True)

    import forecast as fc

    A = fc.load(a.data_dir)
    W = {c: P[c] for c in WEATHER}
    cdir = Path(a.data_dir) / "context"
    variants = {"base": None, "weather_lag": "lag", "weather_actual": "actual"}
    F = {}
    for v, mode in variants.items():
        for h in (1, 3):
            p = cdir / v / f"forecast_h{h}.npz"
            if a.reuse_forecasts and p.exists():
                F[(v, h)] = dict(np.load(p))
            else:
                F[(v, h)] = run_forecast(A, W, h, mode)
                p.parent.mkdir(parents=True, exist_ok=True)
                np.savez_compressed(p, **F[(v, h)])
            print(f"forecast {v} h={h} ready at {time.time() - t0:.0f}s", flush=True)

    fw = {}
    for h in (1, 3):
        fw[f"h{h}"] = {
            v: {
                k: compare_forecasts(F[("base", h)], F[(v, h)], k, a.boot, rng, fc.SCORE_FROM)
                for k in ("lgbm_sorted", "lgbm_conf")
            }
            for v in ("weather_lag", "weather_actual")
        }
    ref = json.loads((Path("results/forecast") / "metrics.json").read_text())["all_days"]["lgbm_conf"]
    mine = fw["h1"]["weather_lag"]["lgbm_conf"]["base"]
    fw["base_reproduces_results_forecast"] = {k: {"here": mine[k], "results_forecast": ref[k]} for k in mine}
    if a.seeds:
        deltas = []
        for s in range(1, a.seeds + 1):
            fs = run_forecast(A, W, 1, None, seed=s)
            deltas.append(compare_forecasts(F[("base", 1)], fs, "lgbm_conf", 0, rng, fc.SCORE_FROM)["delta"])
            print(f"seed {s} done at {time.time() - t0:.0f}s", flush=True)
        fw["seed_noise_floor_h1"] = {
            "what": "no-weather model refit with LightGBM random_state 1..n vs the default seed",
            "deltas": deltas,
            "max_abs_delta": {k: max(abs(d[k]) for d in deltas) for k in deltas[0]},
        }
    fw["weather_columns"] = [*WEATHER, "temp_minus_trailing14", "precpt_minus_trailing14"]
    fw["note"] = (
        "weather_actual uses the observed weather of the target day: what a perfect weather forecast would add. "
        "weather_lag uses only weather known on the order day."
    )
    m["forecast_weather"] = fw

    m["replay"] = replay_variants(a.data_dir, {v: cdir / v for v in variants}, a.boot, rng)
    m["takeaways"] = takeaways(m)
    m["runtime_seconds"] = round(time.time() - t0)
    (out / "metrics.json").write_text(json.dumps(m, indent=2))
    print(json.dumps(m["takeaways"], indent=1))
    if not a.no_figures:
        figures(m, out)


if __name__ == "__main__":
    main()
