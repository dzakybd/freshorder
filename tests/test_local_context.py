from pathlib import Path

import numpy as np
import pytest

from local_context import (
    anomaly,
    compare_flags,
    day_index,
    expand,
    load_calendar,
    match_scores,
    official_day_type,
    rank,
)

CAL = Path(__file__).resolve().parents[1] / "context" / "local" / "calendar_cn_2024.csv"


def days(*s):
    return np.array(s, dtype="datetime64[D]")


@pytest.fixture(scope="module")
def cal():
    return load_calendar(CAL)


def test_calendar_matches_the_state_council_notice(cal):
    hol, mk = expand(cal, "public_holiday"), expand(cal, "makeup_workday")
    assert sorted(str(d) for d in hol) == [
        "2024-04-04",
        "2024-04-05",
        "2024-04-06",
        "2024-05-01",
        "2024-05-02",
        "2024-05-03",
        "2024-05-04",
        "2024-05-05",
        "2024-06-08",
        "2024-06-09",
        "2024-06-10",
    ]
    assert sorted(str(d) for d in mk) == ["2024-04-07", "2024-04-28", "2024-05-11"]
    assert all(r["source"] and r["verified"] for r in cal)


def test_load_calendar_rejects_reversed_ranges(tmp_path):
    p = tmp_path / "c.csv"
    p.write_text("kind,name,start,end,source,verified,note\npublic_holiday,x,2024-05-05,2024-05-01,s,yes,\n")
    with pytest.raises(ValueError):
        load_calendar(p)


def test_official_day_type_make_up_day_beats_weekend(cal):
    d = days("2024-04-04", "2024-04-06", "2024-04-07", "2024-04-08", "2024-04-13", "2024-05-11")
    assert official_day_type(d, cal).tolist() == [
        "public_holiday",
        "public_holiday",
        "makeup_workday",
        "workday",
        "weekend",
        "makeup_workday",
    ]


def test_compare_flags_lists_each_disagreement(cal):
    d = days("2024-04-06", "2024-04-07", "2024-04-08", "2024-04-28", "2024-05-01")
    t = official_day_type(d, cal)
    r = compare_flags(d, [1, 0, 0, 1, 0], t)
    assert r["n_agree"] == 3
    assert [(x["date"], x["error"]) for x in r["disagreements"]] == [
        ("2024-04-28", "flags a working day as off"),
        ("2024-05-01", "misses a day off"),
    ]
    assert r["by_official_type"]["makeup_workday"] == {"n_days": 2, "n_flagged": 1}


def test_day_index_is_ratio_of_sums_over_ok_cells():
    Y = np.array([[2.0, 3.0], [4.0, 9.0]])
    B = np.array([[1.0, 1.0], [2.0, 3.0]])
    ok = np.array([[True, True], [True, False]])
    assert day_index(Y, B, ok).tolist() == pytest.approx([6 / 3, 3.0])


def test_rank_averages_ties_and_anomaly_removes_a_linear_trend():
    assert rank([3.0, 1.0, 1.0, 2.0]).tolist() == [3.0, 0.5, 0.5, 2.0]
    a = anomaly(np.arange(40, dtype=float), win=7)
    assert a[7:-7] == pytest.approx(0.0)


def test_match_scores_prefers_the_true_city():
    rng = np.random.default_rng(1)
    n = 97
    t = np.linspace(15, 28, n) + rng.normal(0, 2, n)
    p = rng.gamma(0.5, 6, n)
    h = 75 + rng.normal(0, 6, n)
    ds = {"avg_temperature": t + 1.5, "precpt": np.sqrt(p) + 0.3, "avg_humidity": h - 4}  # other units and offsets
    same = {"temperature_2m_mean": t, "precipitation_sum": p, "relative_humidity_2m_mean": h}
    other = {
        "temperature_2m_mean": np.linspace(15, 28, n) + rng.normal(0, 2, n),
        "precipitation_sum": rng.gamma(0.5, 6, n),
        "relative_humidity_2m_mean": 75 + rng.normal(0, 6, n),
    }
    for scale in ("daily", "weekly"):
        good, bad = match_scores(ds, same, scale=scale), match_scores(ds, other, scale=scale)
        assert good["score"] > 0.9 > bad["score"]
