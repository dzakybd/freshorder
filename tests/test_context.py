import numpy as np
import pytest

from context_effects import (
    block_counts,
    centered_mean,
    cluster_moments,
    day_of_week,
    discount_band,
    rain_band,
    solve_wls,
    temp_band,
    weather_features,
    weekday_holidays,
)


def test_centered_mean_excludes_the_day_and_masked_days():
    X = np.arange(10, dtype=float)[None, :]
    ok = np.ones_like(X, bool)
    m = centered_mean(X, ok, win=2, min_days=1)
    assert m[0, 5] == pytest.approx((3 + 4 + 6 + 7) / 4)
    ok[0, 6] = False
    m = centered_mean(X, ok, win=2, min_days=1)
    assert m[0, 5] == pytest.approx((3 + 4 + 7) / 3)


def test_centered_mean_needs_enough_days():
    X = np.ones((1, 5))
    ok = np.zeros_like(X, bool)
    ok[0, 1] = True
    m = centered_mean(X, ok, win=2, min_days=2)
    assert np.isnan(m).all()


def test_weekday_holidays_drop_weekends():
    dates = np.array(["2024-04-04", "2024-04-06", "2024-04-07", "2024-04-08"], dtype="datetime64[D]")
    assert day_of_week(dates).tolist() == [3, 5, 6, 0]
    flag = np.array([1, 1, 0, 0])
    assert weekday_holidays(dates, flag).tolist() == [True, False, False, False]


def test_bands():
    assert discount_band([1.0, 0.95, 0.85, 0.5]).tolist() == [0, 1, 2, 3]
    assert rain_band([1.0, 3.0, 9.0], 2.0, 8.0).tolist() == [0, 1, 2]
    assert temp_band([0.5, -1.5, 1.5]).tolist() == [0, 1, 2]


def test_weighted_least_squares_recovers_coefficients_and_marks_absent_regressors():
    rng = np.random.default_rng(0)
    n = 2000
    x = rng.integers(0, 2, n).astype(float)
    X = np.column_stack([np.ones(n), x, np.zeros(n)])
    y = 1.0 + 0.3 * x
    w = rng.uniform(0.5, 2.0, n)
    cl = rng.integers(0, 20, n)
    M, V = cluster_moments(X, y, w, cl, 20)
    beta = solve_wls(M, V)
    assert beta[:2] == pytest.approx([1.0, 0.3])
    assert np.isnan(beta[2])
    mult = np.zeros(20)
    mult[:5] = 2
    assert solve_wls(M, V, mult)[:2] == pytest.approx([1.0, 0.3])


def test_block_counts_resample_whole_blocks():
    rng = np.random.default_rng(1)
    for _ in range(20):
        m = block_counts(15, 7, rng)
        counts = np.array([m[0], m[7], m[14]])
        assert counts.sum() == 3
        assert m.sum() == pytest.approx(counts @ [7, 7, 1])
        assert np.all(m[:7] == m[0]) and np.all(m[7:14] == m[7])


def test_weather_lag_features_use_no_future_weather():
    rng = np.random.default_rng(2)
    W = {c: rng.uniform(0, 30, (3, 30)) for c in ("precpt", "avg_temperature", "avg_humidity", "avg_wind_level")}
    f1 = weather_features(W, [20], 1, "lag")
    W2 = {c: v.copy() for c, v in W.items()}
    for v in W2.values():
        v[:, 21:] += 100.0
    assert np.array_equal(f1, weather_features(W2, [20], 1, "lag"))
    assert not np.array_equal(weather_features(W, [20], 1, "actual"), weather_features(W2, [20], 1, "actual"))
    assert weather_features(W, [20], 2, "actual")[:, 1] == pytest.approx(W["avg_temperature"][:, 21:23].mean(1))
