import numpy as np
import pytest

from fresh_core import (TAUS, Econ, PerishableStock, conformal_shift, conformalize, coverage, crossing_rate,
                        expected_profit, newsvendor_order, perishable_newsvendor_order, pinball,
                        quantiles_to_scenarios, rearrange, round_to_pack)


def uniform_scen(n_series=1, hi=100.0, m=2000):
    return np.tile((np.arange(m) + 0.5) / m * hi, (n_series, 1))


# ------------------------------------------------------------- newsvendor math
def test_critical_ratio_formula():
    e = Econ(price=1.0, cost=0.7, salvage=0.0, switch_prob=0.6, future_factor=1.0)
    cu = 0.3 + 0.6 * 0.3
    co = 0.7
    assert e.underage == pytest.approx(cu)
    assert e.overage == pytest.approx(co)
    assert e.critical_ratio == pytest.approx(cu / (cu + co))


def test_newsvendor_uniform_demand_hits_critical_ratio_quantile():
    e = Econ(1.0, 0.6, 0.1, 0.0)           # CR = 0.4 / (0.4 + 0.5) = 0.444
    r = newsvendor_order(uniform_scen(hi=100.0), np.zeros(1), e, pack=1e-6)
    assert r["q"][0] == pytest.approx(100.0 * e.critical_ratio, abs=0.2)


def test_optimum_beats_neighbours_in_expected_profit():
    rng = np.random.default_rng(1)
    scen = rng.gamma(9, 2, size=(1, 3000))
    e = Econ(1.0, 0.7, 0.0, 0.6)
    q_star = newsvendor_order(scen, np.zeros(1), e, pack=1e-6)["q"][0]
    prof = lambda q: expected_profit(np.array([q]), scen, e, np.array([q]))[0]  # noqa: E731
    assert prof(q_star) >= prof(q_star + 2) and prof(q_star) >= prof(q_star - 2)


def test_inventory_position_is_subtracted():
    e = Econ(1.0, 0.6, 0.0, 0.0)
    scen = uniform_scen(2, 100.0)
    r = newsvendor_order(scen, np.array([0.0, 20.0]), e, pack=1e-6)
    assert r["q"][0] - r["q"][1] == pytest.approx(20.0, abs=0.2)
    assert newsvendor_order(scen, np.array([200.0, 200.0]), e, pack=1e-6)["q"].tolist() == [0.0, 0.0]


# ---------------------------------------------------------------- pack rounding
def test_order_is_a_pack_multiple_and_best_of_neighbours():
    rng = np.random.default_rng(2)
    scen = rng.gamma(6, 2, size=(50, 400))
    ip = rng.uniform(0, 8, 50)
    e = Econ(1.0, 0.7, 0.0, 0.6)
    pack = 6.0
    r = newsvendor_order(scen, ip, e, pack=pack)
    assert np.allclose(r["q"] % pack, 0.0)
    # brute force over every multiple up to 10 packs
    ks = np.arange(0, 11) * pack
    best = np.array([ks[np.argmax(expected_profit(ip[i] + ks, scen[i:i + 1], e, ks))] for i in range(50)])
    assert np.array_equal(r["q"], best)


def test_neighbour_evaluation_can_differ_from_nearest_rounding():
    # Cheap overage, costly underage: the optimum rounds up even when closer to the lower pack.
    scen = np.tile(np.array([[1.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0]]), 1)
    e = Econ(price=1.0, cost=0.1, salvage=0.0, switch_prob=0.0)
    r = newsvendor_order(scen, np.zeros(1), e, pack=4.0)
    nearest = round_to_pack(r["q_cont"], 4.0)
    assert r["q_cont"][0] == pytest.approx(5.0, abs=0.01)
    assert nearest[0] == 4.0 and r["q"][0] == 8.0


def test_shelf_capacity_caps_the_order():
    e = Econ(1.0, 0.3, 0.0, 0.6)
    r = newsvendor_order(uniform_scen(hi=100.0), np.array([10.0]), e, pack=5.0, cap=np.array([40.0]))
    assert r["q"][0] <= 30.0 and r["q"][0] % 5 == 0
    assert newsvendor_order(uniform_scen(hi=100.0), np.array([50.0]), e, pack=5.0, cap=np.array([40.0]))["q"][0] == 0.0


def test_round_to_pack_modes():
    assert round_to_pack(np.array([7.0]), 6.0, "nearest")[0] == 6.0
    assert round_to_pack(np.array([7.0]), 6.0, "up")[0] == 12.0
    assert round_to_pack(np.array([7.0]), 6.0, "down")[0] == 6.0


# ------------------------------------------------------- shelf-life-aware version
def test_shelf_life_one_equals_single_period():
    rng = np.random.default_rng(3)
    scen = rng.gamma(8, 2, size=(5, 500))
    e = Econ(1.0, 0.7, 0.0, 0.6)
    a = perishable_newsvendor_order(scen, scen, np.zeros(5), e, pack=1e-6)["x_star"]
    b = np.quantile(scen, e.critical_ratio, axis=1)
    assert np.allclose(a, b, rtol=0.02)


def test_longer_shelf_life_orders_more():
    rng = np.random.default_rng(4)
    sh = rng.gamma(8, 2, size=(5, 500))
    sw = sh + rng.gamma(8, 2, size=(5, 500)) + rng.gamma(8, 2, size=(5, 500))
    e = Econ(1.0, 0.7, 0.0, 0.6)
    short = perishable_newsvendor_order(sh, sh, np.zeros(5), e, pack=1e-6)["q"]
    long = perishable_newsvendor_order(sh, sw, np.zeros(5), e, pack=1e-6)["q"]
    assert np.all(long > short)


# ------------------------------------------------------------------ FIFO ageing
def test_fifo_sells_oldest_first_and_writes_off_after_n_days():
    st = PerishableStock(1, 3)
    st.receive(np.array([10.0]))                  # day 0, sellable days 0, 1, 2
    assert st.sell(np.array([4.0]))[0] == 4.0
    assert st.end_of_day()[0] == 0.0              # day 0 over, 6 left
    st.receive(np.array([10.0]))                  # day 1 batch, sellable days 1, 2, 3
    assert st.sell(np.array([5.0]))[0] == 5.0     # takes 5 of the old 6 (FIFO)
    assert st.stock[0].tolist() == [0.0, 1.0, 10.0]
    assert st.end_of_day()[0] == 0.0
    assert st.sell(np.array([0.0]))[0] == 0.0
    wasted = st.end_of_day()[0]                   # day 2 over: the last old unit expires
    assert wasted == 1.0
    assert st.on_hand()[0] == 10.0


def test_unsold_stock_is_wasted_exactly_at_shelf_life():
    st = PerishableStock(1, 2)
    st.receive(np.array([7.0]))
    assert st.end_of_day()[0] == 0.0
    assert st.end_of_day()[0] == 7.0
    assert st.on_hand()[0] == 0.0


def test_sales_never_exceed_stock_or_demand():
    st = PerishableStock(3, 3)
    st.receive(np.array([5.0, 0.0, 20.0]))
    sold = st.sell(np.array([8.0, 3.0, 4.0]))
    assert sold.tolist() == [5.0, 0.0, 4.0]


# ----------------------------------------------------------------------- conformal
def test_conformal_shift_finite_sample_rank():
    r = np.arange(1, 11, dtype=float)             # n = 10
    assert conformal_shift(r, 0.5) == 6.0         # ceil(11 * 0.5) = 6
    assert conformal_shift(r, 0.95) == 10.0       # ceil(10.45) = 11 > n -> max


def test_conformal_restores_coverage_of_a_biased_quantile_forecast():
    rng = np.random.default_rng(5)
    n = 20000
    scale = rng.uniform(0.5, 5, n)
    y = scale * rng.gamma(4, 0.25, n)
    # forecaster that is too narrow: 0.8 * the true quantile at every level
    true_q = np.stack([scale * np.quantile(rng.gamma(4, 0.25, 200000), t) for t in TAUS], 1)
    bad = 0.7 * true_q
    cal, test = slice(0, n // 2), slice(n // 2, n)
    before = coverage(y[test], bad[test], 0.1, 0.9)
    fixed = conformalize(bad[test], scale[test], bad[cal], y[cal], scale[cal])
    after = coverage(y[test], fixed, 0.1, 0.9)
    assert before < 0.7
    assert after == pytest.approx(0.8, abs=0.03)


# ------------------------------------------------------------ crossing and scoring
def test_sorting_removes_crossing_and_does_not_hurt_pinball():
    rng = np.random.default_rng(6)
    base = np.linspace(5, 15, len(TAUS))
    q = base + rng.normal(0, 1.5, (4000, len(TAUS)))
    y = rng.gamma(10, 1, 4000)
    assert crossing_rate(q) > 0.5
    s = rearrange(q)
    assert crossing_rate(s) == 0.0
    assert pinball(y, s).mean() <= pinball(y, q).mean() + 1e-12


def test_quantiles_to_scenarios_roundtrip():
    q = np.array([np.linspace(2, 40, len(TAUS))])
    sc = quantiles_to_scenarios(q)
    assert sc.shape == (1, 200)
    assert np.quantile(sc[0], 0.5) == pytest.approx(np.interp(0.5, TAUS, q[0]), rel=0.03)
    assert np.all(np.diff(sc[0]) >= 0)
