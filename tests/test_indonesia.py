"""The Indonesia page's data builder (pipeline/freshops/indonesia.py): missing inputs, the fixture, the rules for what may render.

uv run --extra pipeline --with pytest pytest tests/test_indonesia.py
"""

import json
from datetime import date
from pathlib import Path

import pytest

from freshops import indonesia as ind

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "fixtures" / "indonesia"
SIM = ROOT / "context" / "indonesia_sim"
TODAY = date(2026, 12, 4)


@pytest.fixture(scope="module")
def built():
    return ind.build(FIXTURE, SIM, TODAY)


def test_every_input_missing_gives_pending_sections_not_an_error(tmp_path):
    d = ind.build(tmp_path / "none", tmp_path / "no_sim", TODAY)
    assert d["sections"] == {"market": "pending", "calendar": "pending", "prices": "pending", "simulation": "pending"}
    assert d["facts"] == [] and d["calendar"] is None and d["prices"] is None and d["simulation"] is None and d["pilot"] is None
    assert len(d["missing_inputs"]) == 5  # facts, calendar, prices, two simulation files
    assert json.dumps(d)  # serialisable


def test_only_the_simulation_present_leaves_the_facts_sections_pending(tmp_path):
    d = ind.build(tmp_path, SIM, TODAY)
    assert d["sections"]["simulation"] == "ok" and d["sections"]["market"] == d["sections"]["calendar"] == "pending"
    # No price files yet: the regional spread comes from the price brief's PIHPS snapshot and there are no lines.
    assert d["sections"]["prices"] == "partial" and d["prices"]["series"] == []
    assert {s["basis"] for s in d["prices"]["spread"]} == {"PIHPS snapshot (price brief)"}


def test_a_broken_facts_file_is_a_warning(tmp_path):
    (tmp_path / "facts.json").write_text("{not json")
    d = ind.build(tmp_path, tmp_path, TODAY)
    assert d["sections"]["market"] == "pending" and any("not valid JSON" in w for w in d["warnings"])


def test_only_verified_or_changed_facts_with_a_link_are_written(built):
    ids = {f["id"] for f in built["facts"]}
    assert "dropped_example" not in ids and "no_link_example" not in ids
    assert built["held_back"] == {"not_verified": 1, "no_source": 1}
    assert all(f["status"] in ("verified", "changed") and f["url"].startswith("https://") for f in built["facts"])


def test_market_slots_and_the_funnel(built):
    assert built["unfilled"] == ["stores_modern_total", "stores_super_hyper", "runup_shallot", "runup_egg"]
    assert built["slots"]["stores_minimarket"] == "convenience_store_outlets"  # found by its pattern, not its id
    assert built["slots"]["grocery_total"] == "grocery_total"  # exact id
    steps = {s["key"]: s for s in built["funnel"]}
    assert steps["modern"]["value"] == 48000 + 1600 + 240 and steps["modern"]["derived"]
    assert steps["fresh_formats"]["value"] == 1840
    assert steps["chains"]["value"] == 630 and not steps["chains"]["derived"]


def test_a_range_value_gets_its_middle_as_the_number(built):
    f = next(f for f in built["facts"] if f["id"] == "traditional_share")
    assert f["value"] == "73-76" and f["value_num"] == 74.5


@pytest.mark.parametrize(
    ("raw", "want"),
    [
        (48158, 48158.0),
        ("48,158", 48158.0),
        ("12.5", 12.5),
        ("73–76", 74.5),
        ("about", None),
        (None, None),
        (True, None),
        ("1 2 3", None),
    ],
)
def test_number(raw, want):
    assert ind.number(raw) == want


def test_slots_can_be_missing_one_by_one(tmp_path):
    facts = json.loads((FIXTURE / "facts.json").read_text())
    facts["facts"] = [f for f in facts["facts"] if f["id"] != "hypermarket_outlets"]
    (tmp_path / "facts.json").write_text(json.dumps(facts))
    d = ind.build(tmp_path, tmp_path, TODAY)
    assert "stores_hypermarket" in d["unfilled"] and "stores_supermarket" not in d["unfilled"]
    assert [s["key"] for s in d["funnel"]] == ["chains"]  # a sum needs every part


def test_calendar_kinds_and_bad_rows(built):
    cal = built["calendar"]
    kinds = {e["event"]: e["kind"] for e in cal["events"]}
    assert kinds["Ramadan"] == "ramadan" and kinds["Idul Fitri"] == "lebaran" and kinds["Idul Adha"] == "adha"
    assert kinds["Cuti bersama Idul Fitri"] == "cuti" and kinds["Imlek"] == "imlek" and kinds["Natal"] == "christmas"
    assert (
        kinds["School holiday (semester)"] == "school" and kinds["Payday window"] == "payday" and kinds["Mudik window"] == "mudik"
    )
    assert any("line" in w and "calendar_id.csv" in w for w in built["warnings"])  # the broken row
    assert [e["start"] for e in cal["events"]] == sorted(e["start"] for e in cal["events"])
    assert cal["years"] == [2025, 2026, 2027]
    assert [(x["year"], x["date"]) for x in cal["lebaran"]] == [(2025, "2025-03-31"), (2026, "2026-03-21"), (2027, "2027-03-10")]


def test_assumed_demand_uses_the_simulations_central_case(built):
    by_year = {a["year"]: a for a in built["calendar"]["demand_assumed"]}
    assert by_year[2026]["ramp"] == {"start": "2026-02-19", "end": "2026-03-20", "from": 1.0, "to": 1.4}
    assert by_year[2026]["dip"] == {"start": "2026-03-21", "end": "2026-03-27", "mult": 0.6}
    assert ind.sim_assumptions(None) == (1.4, 0.6)


def test_pilot_window_is_the_next_ramadan(built):
    assert built["pilot"] == {"year": 2027, "shadow_start": "2027-02-08", "shadow_end": "2027-03-10", "go_live": "2027-03-17"}
    assert ind.build(FIXTURE, SIM, date(2025, 1, 1))["pilot"]["year"] == 2025


def test_price_lines_are_weekly_and_the_spread_uses_regions(built):
    p = built["prices"]
    assert {s["key"] for s in p["series"]} == {"chili", "shallot"}
    chili = next(s for s in p["series"] if s["key"] == "chili")
    assert len(chili["dates"]) == len(chili["prices"]) and chili["dates"] == sorted(chili["dates"])
    assert chili["n_regions"] == 3 and chili["basis"] == "mean of regions"
    spread = next(s for s in p["spread"] if s["key"] == "chili")
    assert spread["max_region"] == "Papua" and spread["min"] < spread["median"] < spread["max"] and spread["basis"] == "price csv"
    assert p["sources"] == ["Fixture, invented"]


def test_a_national_row_is_the_line_and_not_a_region(tmp_path):
    rows = ["date,commodity,region,price_idr_per_kg,source"]
    for d, vals in (("2026-01-05", (100, 50, 60, 70)), ("2026-01-12", (110, 55, 65, 75))):
        for region, v in zip(("Nasional", "A", "B", "C"), vals, strict=True):
            rows.append(f"{d},Cabai Merah Keriting,{region},{v * 1000},PIHPS")
    (tmp_path / "prices").mkdir()
    (tmp_path / "prices" / "x.csv").write_text("\n".join(rows) + "\n")
    p = ind.build(tmp_path, tmp_path, TODAY)["prices"]
    assert (
        p["series"][0]["prices"] == [100000, 110000]
        and p["series"][0]["basis"] == "national row"
        and p["series"][0]["n_regions"] == 3
    )
    assert p["spread"][0]["max_region"] == "C" and p["spread"][0]["min_region"] == "A"


def test_simulation_block_carries_the_numbers_the_page_shows():
    sim = ind.build(ROOT / "nope", SIM, TODAY)["simulation"]
    assert sim["central"] == {"ramadan_multiplier": 1.4, "mudik_dip": 0.6}
    assert "undocumented" in sim["what_this_is"] and "cost_moves" not in sim  # the Depok series is not evidence
    assert [c["cr"] for c in sim["critical_ratio"]["rows"]] == [0.286, 0.217, 0.11, 0.0]  # 0.29 -> 0.22 / 0.11 / 0
    assert sim["critical_ratio"]["assumptions"]["shock_pct"] == 44.4
    chicken = next(c for c in sim["commodities"] if c["key"] == "daging ayam")
    assert set(chicken["policies"]) == {"P1", "P2", "P3", "P4"}
    assert chicken["policies"]["P4"]["waste"] < chicken["policies"]["P2"]["waste"]  # the holiday-aware rule wastes less
    assert chicken["policies"]["P1"]["fill"] < 90 < chicken["policies"]["P4"]["fill"]
    assert sim["n_scenarios"]["cabai merah"] == 40


def test_main_writes_the_json_and_marks_a_fixture(tmp_path, capsys):
    out = tmp_path / "web" / "indonesia.json"
    ind.main(["--facts", str(FIXTURE), "--sim", str(SIM), "--out", str(out), "--today", "2026-12-04", "--fixture"])
    data = json.loads(out.read_text())
    assert "_fixture" in data and data["sections"]["market"] == "ok"
    ind.main(["--facts", str(tmp_path / "none"), "--sim", str(SIM), "--out", str(out), "--knowledge", str(tmp_path / "note.md")])
    assert "_fixture" not in json.loads(out.read_text())
    assert "missing input" in capsys.readouterr().err


@pytest.mark.parametrize(
    ("event", "kind", "want"),
    [
        ("Ramadan 1448 H: 1 Ramadan estimated (end assumes 30 days to SKB Idulfitri date)", "religious", "ramadan"),
        ("Idul Fitri 1448 H (national holiday; SKB date)", "religious", "lebaran"),
        ("Cuti bersama Idul Fitri", "religious", "cuti"),
        ("THR deadline (H-7 before Idul Fitri, Permenaker 6/2016)", "payday", "thr"),
        ("DKI Jakarta school holiday: Libur Hari Raya Idulfitri, 6 days before and after", "school", "school"),
        ("Hari Suci Nyepi Tahun Baru Saka 1949 (national holiday)", "religious", "holiday"),
        ("1 Muharam Tahun Baru Islam 1449 H (national holiday)", "religious", "holiday"),
        ("Tahun Baru Imlek 2578 Kongzili (national holiday)", "religious", "imlek"),
        ("Tahun Baru 2027 Masehi (national holiday)", "national", "christmas"),
        ("Kelahiran Yesus Kristus / Natal (national holiday)", "religious", "christmas"),
        ("Hari Lahir Pancasila (national holiday)", "national", "holiday"),
        ("Something unexpected", "other", "other"),
    ],
)
def test_classify_uses_the_event_name_not_its_note(event, kind, want):
    assert ind.classify(event, kind) == want


def test_calendar_keeps_only_2025_to_2027(tmp_path):
    (tmp_path / "calendar_id.csv").write_text(
        "date_start,date_end,event,type,source\n"
        "2024-04-10,2024-04-11,Idul Fitri 1445 H,religious,https://x.example\n"
        "2024-12-30,2025-01-02,Year end,national,https://x.example\n"
        "2028-01-01,2028-01-01,Too late,national,https://x.example\n"
    )
    cal = ind.build(tmp_path, tmp_path, TODAY)["calendar"]
    assert [e["event"] for e in cal["events"]] == ["Year end"]


def test_cost_moves_are_read_from_the_runup_facts(built):
    chili = next(c for c in built["cost_moves"] if c["key"] == "chili")
    assert chili["fact_id"] == "lebaran-runup-chili-national"
    assert [(m["year"], m["pct"]) for m in chili["moves"]] == [
        (2021, -17.2),
        (2022, -8.7),
        (2023, -0.5),
        (2024, -8.8),
        (2025, 6.4),
        (2026, 34.6),
    ]
    assert {c["key"] for c in built["cost_moves"]} == {"chili", "chicken"}


def test_real_fact_ids_fill_the_slots(tmp_path):
    ids = {
        "grocery-retail-2025": 102,
        "convenience-outlets-2024": 48158,
        "supermarket-outlets-2024": 1585,
        "hypermarket-outlets-2024": 244,
    }
    ids |= {"modern-outlets-2024": 49987, "super-hyper-outlets-2024": 1829, "named-chain-supermarkets": 450}
    facts = [
        {
            "id": i,
            "label": i,
            "value": v,
            "unit": "outlets",
            "year": 2024,
            "source": "S",
            "url": "https://x.example",
            "status": "verified",
        }
        for i, v in ids.items()
    ]
    # a look-alike that a pattern would take but an exact id must beat
    facts.append(
        {
            "id": "minimarket-duopoly-2025q3",
            "label": "x",
            "value": 44366,
            "unit": "stores",
            "year": "2025-Q3",
            "source": "S",
            "url": "https://x.example",
            "status": "verified",
        }
    )
    (tmp_path / "facts.json").write_text(json.dumps({"facts": facts}))
    d = ind.build(tmp_path, tmp_path, TODAY)
    assert d["slots"]["stores_minimarket"] == "convenience-outlets-2024"
    steps = {s["key"]: s for s in d["funnel"]}
    assert steps["modern"]["value"] == 49987 and not steps["modern"]["derived"]
    assert steps["fresh_formats"]["value"] == 1829 and steps["chains"]["value"] == 450


def test_norm_region_unifies_case_and_keeps_abbreviations():
    assert ind.norm_region("JAWA BARAT") == "Jawa Barat" == ind.norm_region("Jawa Barat")
    assert ind.norm_region("DKI JAKARTA") == "DKI Jakarta"
    assert ind.norm_region("Indonesia (national)") == "Indonesia (national)"


def test_two_price_files_never_mix(tmp_path):
    """The line comes from the file with the latest data; the spread from the file covering the most regions."""
    head = "date,commodity,region,price_idr_per_kg,source\n"
    daily = [
        f"2026-12-0{d},chili_red_curly,{r},{p},PIHPS"
        for d in (1, 2)
        for r, p in (("Indonesia (national)", 70000), ("A", 60000), ("B", 80000))
    ]
    monthly = [
        f"2026-11-15,chili_red_curly,{r},{p},WFP"
        for r, p in (("Indonesia (national, median)", 65000), *((f"R{i}", 40000 + i * 10000) for i in range(6)))
    ]
    (tmp_path / "prices").mkdir()
    (tmp_path / "prices" / "daily.csv").write_text(head + "\n".join(daily) + "\n")
    (tmp_path / "prices" / "monthly.csv").write_text(head + "\n".join(monthly) + "\n")
    p = ind.build(tmp_path, tmp_path, TODAY)["prices"]
    assert [s["last"] for s in p["series"]] == ["2026-12-02"] and p["series"][0]["source"] == "PIHPS"
    assert p["spread"][0]["source"] == "WFP" and p["spread"][0]["n_regions"] == 6
    assert {(o["file"], o["commodity"]) for o in p["overview"]} == {("daily", "chili_red_curly"), ("monthly", "chili_red_curly")}
