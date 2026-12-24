"""API and agent tests: SQL guard, collector, every endpoint of docs/api-contract.md against a seeded Postgres, auth gate,
explorer, chat contract with a fake agent. No network and no LLM, except test_live_agent (opt-in, see there).

The database tests create a throwaway database ``freshorder_test`` on the local cluster (``make db-up``: Homebrew Postgres
on port 5442), apply pipeline/sql/schema.sql, load tests/fixtures/api_seed.sql (tiny, invented rows) and the real
results/*/metrics.json into run_metrics, and run the API as fresh_reader. They are skipped when no server is reachable.
Override with TEST_PG_ADMIN_URL (a superuser/owner URL to the ``postgres`` database).
"""

from __future__ import annotations

import getpass
import hashlib
import json
import os
import re
import sys
import threading
import time
from collections import OrderedDict
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("deepagents")
psycopg = pytest.importorskip("psycopg")

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "webapp"))
os.environ.setdefault("AGENT_WARM", "0")  # never call an LLM from a test's app start-up

from fastapi.testclient import TestClient  # noqa: E402
from langchain_core.messages import AIMessage, HumanMessage  # noqa: E402

from api import agent as agent_mod  # noqa: E402
from api import analyst, auth, collector, db, explorer, knowledge, main, results, tools  # noqa: E402
from api.guard import ALLOWED_TABLES, SqlRejected, guard_sql  # noqa: E402

TEST_DB = "freshorder_test"
ADMIN_URL = os.environ.get("TEST_PG_ADMIN_URL", f"postgresql://{getpass.getuser()}@localhost:5442/postgres")
METRIC_FILES = {
    "audit": "audit/metrics.json", "fetch": "fetch/metrics.json", "uncensor": "uncensor/metrics.json",
    "forecast": "forecast/metrics.json", **{f"forecast_h{h}": f"forecast/metrics_h{h}.json" for h in range(2, 6)},
    "order": "order/metrics.json", "simulate": "simulate/metrics.json", "stock_hmm": "stock_hmm/metrics.json",
}  # fmt: skip


# Seeded database


def _url(dbname: str, user: str | None = None) -> str:
    base = psycopg.conninfo.conninfo_to_dict(ADMIN_URL)
    base["dbname"] = dbname
    if user:
        base["user"], base["password"] = user, ""
    return f"postgresql+psycopg://{base['user']}@{base.get('host', 'localhost')}:{base.get('port', 5432)}/{dbname}"


@pytest.fixture(scope="session")
def seeded_db():
    try:
        admin = psycopg.connect(ADMIN_URL, autocommit=True, connect_timeout=3)
    except psycopg.OperationalError as e:
        pytest.skip(f"no local Postgres for the API tests ({e.__class__.__name__}); run `make db-up`")
    with admin:
        admin.execute(f"DROP DATABASE IF EXISTS {TEST_DB} WITH (FORCE)")
        admin.execute(f"CREATE DATABASE {TEST_DB}")
    owner = psycopg.conninfo.make_conninfo(ADMIN_URL, dbname=TEST_DB)
    with psycopg.connect(owner, autocommit=True) as conn:
        conn.execute("SET client_min_messages = warning")
        conn.execute((ROOT / "pipeline/sql/schema.sql").read_text())
        conn.execute((ROOT / "tests/fixtures/api_seed.sql").read_text())
        for step, rel in METRIC_FILES.items():
            path = ROOT / "results" / rel
            raw = path.read_bytes()
            conn.execute(
                "INSERT INTO run_metrics (step, path, sha256, metrics) VALUES (%s, %s, %s, %s)",
                (step, f"results/{rel}", hashlib.sha256(raw).hexdigest(), raw.decode()),
            )
    yield _url(TEST_DB, "fresh_reader")
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        admin.execute(f"DROP DATABASE IF EXISTS {TEST_DB} WITH (FORCE)")


@pytest.fixture
def api(seeded_db, monkeypatch):
    """The app reading the seeded database as fresh_reader."""
    monkeypatch.setenv("READER_DATABASE_URL", seeded_db)
    monkeypatch.delenv("ACCESS_CODE_HASH", raising=False)
    db.reader.cache_clear()
    results.clear_cache()
    main.limiter.reset()
    yield TestClient(main.app)
    db.reader.cache_clear()
    results.clear_cache()


def sim() -> dict:
    return json.loads((ROOT / "results/simulate/metrics.json").read_text())


# SQL guard


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT count(*) FROM orders",
        "select s.store_id, sum(o.order_units) from orders o join series s using (series_id) group by 1",
        "WITH t AS (SELECT series_id FROM series) SELECT * FROM t",
        "SELECT q[10] FROM forecasts WHERE model = 'lgbm_conf' AND horizon = 1",
        "SELECT metrics->'policies'->'d' FROM run_metrics WHERE step = 'simulate'",
        "SELECT label FROM series WHERE label LIKE '%SKU 4%'",
    ],
)
def test_guard_accepts(sql):
    assert guard_sql(sql).upper().startswith(("SELECT", "WITH"))


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE orders",
        "DELETE FROM series",
        "INSERT INTO stores (store_id) VALUES (1)",
        "UPDATE orders SET order_units = 0",
        "SELECT 1; DROP TABLE orders",
        "SELECT * FROM orders; SELECT 1",
        "SELECT * INTO newtable FROM orders",
        "SELECT * FROM pg_shadow",
        "SELECT * FROM pg_catalog.pg_tables",
        "SELECT * FROM information_schema.tables",
        "SELECT * FROM some_other_table",
        "SELECT pg_sleep(10)",
        "SELECT pg_read_file('/etc/passwd')",
        "SELECT set_config('statement_timeout', '0', false)",
        "SELECT * FROM orders FOR UPDATE",
        "WITH x AS (DELETE FROM orders RETURNING *) SELECT * FROM x",
        "SELECT * FROM public.orders",
        "SELECT FROM WHERE",
        "",
        "COPY orders TO '/tmp/x'",
    ],
)
def test_guard_rejects(sql):
    with pytest.raises(SqlRejected):
        guard_sql(sql)


def test_guard_allows_exactly_the_schema_tables():
    schema = (ROOT / "pipeline/sql/schema.sql").read_text()
    created = {line.split()[5] for line in schema.splitlines() if line.startswith("CREATE TABLE IF NOT EXISTS")}
    assert created == ALLOWED_TABLES == set(explorer.TABLES) and len(ALLOWED_TABLES) == 18


def test_guard_caps_rows():
    assert guard_sql("SELECT series_id FROM orders").upper().endswith("LIMIT 200")
    assert guard_sql("SELECT series_id FROM orders LIMIT 5").upper().endswith("LIMIT 5")
    assert guard_sql("SELECT series_id FROM orders LIMIT 100000").upper().endswith("LIMIT 200")


def test_readonly_sql_tool_reports_rejection_as_json():
    out = json.loads(tools.readonly_sql.invoke({"query": "DROP TABLE orders"}))
    assert "error" in out and "SELECT" in out["error"]


# Collector and knowledge


def test_collector_validates_actions():
    c = collector.Collector()
    a = c.add_action("navigate", "orders", series_id=3, store_id=18)
    assert a == {"type": "navigate", "app": "demo", "tab": "orders", "series_id": 3, "policy": None, "store_id": 18}
    assert c.add_action("navigate", "replay", policy="b_matched")["policy"] == "b_matched"
    for bad in ({"type": "fly_to", "tab": "orders"}, {"tab": "map"}, {"tab": "replay", "policy": "zz"}, {"tab": "market"}):
        with pytest.raises(ValueError):
            c.add_action(**bad)
    assert len(c.actions) == 2


def test_collector_keeps_each_app_to_its_own_pages():
    c = collector.Collector("indo")
    assert c.add_action("navigate", "prices") == {
        "type": "navigate", "app": "indo", "tab": "prices", "series_id": None, "policy": None, "store_id": None,
    }  # fmt: skip
    for bad in ({"tab": "orders"}, {"tab": "indonesia"}, {"tab": "prices", "store_id": 18}, {"tab": "market", "policy": "d"}):
        with pytest.raises(ValueError):
            c.add_action("navigate", **bad)
    with pytest.raises(ValueError):
        collector.Collector().add_action("navigate", "market")
    assert collector.start("indo").app == "indo" and collector.start().app == "demo"


def test_collector_charts_and_tables():
    c = collector.Collector()
    assert c.add_chart("bar", "t", ["a", "b"], [{"name": "s", "y": [1, 2]}])["series"][0]["y"] == [1.0, 2.0]
    with pytest.raises(ValueError):
        c.add_chart("pie", "t", ["a"], [{"name": "s", "y": [1]}])
    with pytest.raises(ValueError):
        c.add_chart("line", "t", ["a", "b"], [{"name": "s", "y": [1]}])
    c.add_table("t", ["a", "b"], [[1, "x"]])
    with pytest.raises(ValueError):
        c.add_table("t", ["a", "b"], [[1]])


def test_collector_is_per_context_not_global():
    seen = {}

    def worker(name: str):
        c = collector.start()
        tools.make_table.invoke({"title": name, "columns": ["a"], "rows": [[name]]})
        seen[name] = [t["title"] for t in collector.current().tables] == [name] and c.tables[0]["rows"] == [[name]]

    threads = [threading.Thread(target=worker, args=(n,)) for n in ("one", "two")]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert seen == {"one": True, "two": True}


def test_knowledge_topics_and_no_forbidden_names():
    assert set(knowledge.TOPICS) == {"client_brief", "data_and_traps", "uncensoring", "forecast", "newsvendor",
                                     "replay_and_roi", "poc_design", "demand_drivers", "local_context", "indonesia",
                                     "ordering_method"}  # fmt: skip
    # each app's assistant reads its own topics only, and together they are all of them
    assert set(knowledge.DEMO_TOPICS) | set(knowledge.INDO_TOPICS) == set(knowledge.TOPICS)
    assert not set(knowledge.DEMO_TOPICS) & set(knowledge.INDO_TOPICS)
    assert knowledge.INDO_TOPICS == ("indonesia", "ordering_method")
    for topic, app in (("indonesia", "demo"), ("client_brief", "indo"), ("newsvendor", "indo"), ("ordering_method", "demo")):
        with pytest.raises(ValueError):
            knowledge.read(topic, app)
    assert knowledge.read("indonesia", "indo") == knowledge.read("indonesia")
    files = [*(ROOT / "webapp/api/knowledge").glob("*.md"), *(ROOT / "webapp/api").glob("*.py")]
    for p in files:
        low = p.read_text().lower()
        assert "relex" not in low and " ida " not in low and "ida's" not in low, p.name
    with pytest.raises(ValueError):
        knowledge.read("nope")


# Each app's agent: its own prompt, tools and knowledge


def _tool_names(app: str) -> list[str]:
    return [t.name for t in tools.TOOLS[app]]


def test_each_app_gets_its_own_tools():
    assert "readonly_sql" in _tool_names("demo") and "top_orders" in _tool_names("demo")
    assert sorted(_tool_names("indo")) == ["make_chart", "make_table", "read_context", "ui_action"]  # no China database
    assert len(set(_tool_names("demo"))) == len(_tool_names("demo"))
    demo = {t.name: t for t in tools.TOOLS["demo"]}
    indo = {t.name: t for t in tools.TOOLS["indo"]}
    assert demo["read_context"].args["topic"]["enum"] == list(knowledge.DEMO_TOPICS)
    assert indo["read_context"].args["topic"]["enum"] == ["indonesia", "ordering_method"]
    assert "indonesia" not in demo["ui_action"].args["tab"]["enum"]
    assert indo["ui_action"].args["tab"]["enum"] == ["overview", "market", "calendar", "prices", "simulation", "pilot", "sources"]
    assert set(indo["ui_action"].args) == {"tab"}  # no series, policy or store: those are China-data ids


def test_indonesia_tools_read_only_indonesia_and_navigate_every_page():
    c = collector.start("indo")
    assert "Indonesia" in json.loads(tools.read_context_indo.invoke({"topic": "indonesia"}))["text"]
    assert "critical ratio" in json.loads(tools.read_context_indo.invoke({"topic": "ordering_method"}))["text"].lower()
    for page in collector.INDO_TABS[:6]:  # at most 6 actions per answer
        assert json.loads(tools.ui_action_indo.invoke({"tab": page}))["ok"]
    assert [a["tab"] for a in c.actions] == list(collector.INDO_TABS[:6]) and {a["app"] for a in c.actions} == {"indo"}
    c = collector.start("indo")
    assert json.loads(tools.ui_action_indo.invoke({"tab": "sources"}))["ok"] and c.actions[0]["tab"] == "sources"
    for topic in ("client_brief", "newsvendor"):  # the China notes are out of reach even past the schema check
        with pytest.raises(ValueError):
            knowledge.read(topic, "indo")
    c = collector.start("demo")
    assert json.loads(tools.read_context.invoke({"topic": "newsvendor"}))["topic"] == "newsvendor"
    assert "Topics:" not in json.loads(tools.read_context.invoke({"topic": "forecast"}))["text"]
    assert c.actions == []


def test_prompts_keep_each_app_in_scope():
    demo, indo = agent_mod.PROMPTS["demo"], agent_mod.PROMPTS["indo"]
    assert "Indonesia" not in demo.replace("Indonesia, has its own assistant in the separate app at /indo/overview", "")
    assert "read_context('indonesia')" not in demo and "tab indonesia" not in demo and "/indo/overview" in demo
    assert "readonly_sql" not in indo and "S18" not in indo and "top_orders" not in indo
    assert "NO Indonesian sales data" in indo and "/demo/overview" in indo and "sourced fact" in indo
    assert "decline" in demo and "decline" in indo


def test_agents_are_built_and_cached_per_app(monkeypatch):
    built = []
    monkeypatch.setattr(agent_mod, "_model", lambda: "model")
    monkeypatch.setattr(agent_mod, "key_numbers", lambda: "Key numbers: stub")
    monkeypatch.setattr(agent_mod, "create_deep_agent", lambda **kw: built.append(kw) or object())
    agent_mod.get_agent.cache_clear()
    try:
        demo, indo = agent_mod.get_agent("demo"), agent_mod.get_agent("indo")
        assert agent_mod.get_agent("demo") is demo and agent_mod.get_agent("indo") is indo and demo is not indo
        assert len(built) == 2
        by_app = dict(zip(("demo", "indo"), built, strict=True))
        assert by_app["demo"]["tools"] is tools.TOOLS["demo"] and by_app["indo"]["tools"] is tools.TOOLS["indo"]
        assert by_app["demo"]["system_prompt"].endswith("Key numbers: stub")
        assert by_app["indo"]["system_prompt"] == agent_mod.INDO_PROMPT  # no China numbers in the Indonesia prompt
    finally:
        agent_mod.get_agent.cache_clear()


# Domain endpoints (seeded database)


def test_health(api, monkeypatch):
    monkeypatch.setenv("SUMOPOD_API_KEY", "x")
    monkeypatch.setenv("AGENT_MODEL", "m-test")
    assert api.get("/api/health").json() == {"ok": True, "db": True, "model": "m-test"}
    monkeypatch.delenv("SUMOPOD_API_KEY")
    assert api.get("/api/health").json()["model"] is None


def test_overview_serves_the_metrics_file_verbatim(api):
    o = api.get("/api/overview").json()
    s = sim()
    assert o["today"] == {"day": 80, "dt": "2024-06-16"}
    assert o["headline"]["policy"] == "d" and o["headline"]["waste_pct"] == s["policies"]["d"]["waste_pct"]
    assert [m["policy"] for m in o["matched"]] == ["a_matched", "b_matched"]
    assert o["matched"][1]["parameter"] == s["matched_fill_rate_to_d"]["b_matched"]["parameter"]
    assert o["comparisons"]["d_vs_b_matched"] == s["paired_bootstrap_over_series_95ci"]["d_vs_b_matched"]
    assert "n_boot" not in o["comparisons"]
    assert o["roi"]["per_store_per_year"] == s["roi_extrapolation"]["per_store_per_year"]
    assert o["provenance"]["public"] is True and o["provenance"]["license"] == "cc-by-4.0"
    assert o["provenance"]["store_ids"] == [18, 182, 235, 263] and o["provenance"]["n_series"] == 647
    assert o["assumptions"]["price_per_unit_currency"] == 2.0 and o["assumptions"]["unit_scale"] == 10.0
    curves = {c["curve"]: c for c in o["frontier"]}
    assert curves["d_conf"]["points"][0] == {
        "level": 0.3,
        "waste_pct": 0.0625,
        "fill_rate_pct": 69.5,
        "profit_after_penalty": 57000.0,
    }
    assert "_fixture" not in json.dumps(o)


def test_audit(api):
    a = api.get("/api/audit").json()
    assert a["metrics"]["n_series"] == 647 and a["uncensor"]["n_cases"] == 96045
    assert {m["item"] for m in a["missing"]} >= {"case pack", "shelf life", "product names"}
    assert [h["store_id"] for h in a["heatmaps"]] == [18, 182]
    h = a["heatmaps"][0]["oos_share"]
    assert len(h) == 97 and len(h[0]) == 24 and h[1][23] == 1.0 and h[1][0] == 0.0 and h[0][23] == 0.0
    one = api.get("/api/audit", params={"store_id": 182}).json()
    assert [h["store_id"] for h in one["heatmaps"]] == [182]
    assert api.get("/api/audit", params={"store_id": 999}).status_code == 404


def test_stores(api):
    rows = api.get("/api/stores").json()
    assert [r["store_id"] for r in rows] == [18, 182]
    kpis = {"policy": "d", "fill_rate_pct": 95.0, "waste_pct": 1.25, "profit_after_switch_penalty": 59.0}
    assert rows[0] == {"store_id": 18, "label": "S18", "city_id": 0, "n_series": 2, "kpis": kpis}


def test_series_list_filters_and_sorts(api):
    body = api.get("/api/series", params={"store_id": 18, "sort": "-mean_demand", "limit": 1}).json()
    assert body["total"] == 2 and body["limit"] == 1 and body["offset"] == 0
    row = body["items"][0]
    assert row["series_id"] == 0 and row["label"] == "S18 · SKU 4 · cat 29/78" and row["mean_sales"] == 24.5
    assert set(row) == {"series_id", "label", "store_id", "product_id", "cat1", "cat2", "cat3", "mean_sales", "mean_demand",
                        "adi", "cv2", "sb_class", "oos_day_share"}  # fmt: skip
    assert api.get("/api/series", params={"cat": 29}).json()["total"] == 2
    assert api.get("/api/series", params={"sort": "label; DROP TABLE x"}).status_code == 422
    r = api.get("/api/series", params={"limit": 5000})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


def test_series_days(api):
    body = api.get("/api/series/1/days", params={"from": 1, "to": 2}).json()
    assert [d["day"] for d in body["days"]] == [1, 2] and body["days"][0]["dt"] == "2024-03-29"
    assert body["days"][0]["hours_sale"] is None and body["days"][0]["oos_hours"] == 4
    assert body["days"][0]["precpt"] == 2.5 and body["days"][0]["avg_temperature"] == 22.0
    hours = api.get("/api/series/1/days", params={"from": 1, "to": 1, "hours": "true"}).json()["days"][0]
    assert len(hours["hours_sale"]) == 24 and hours["hours_oos"][-1] == 1
    assert api.get("/api/series/999/days").status_code == 404
    assert api.get("/api/series/1/days", params={"from": 5, "to": 2}).status_code == 422


def test_series_forecast(api):
    f = api.get("/api/series/0/forecast").json()
    assert f["model"] == "lgbm_conf" and f["horizon"] == 1 and len(f["levels"]) == 19
    assert f["scored_origins"] == [54, 95] and f["points"][0]["origin"] == 54
    assert f["points"][-1]["origin"] == 95 and f["points"][0]["target_day"] == 55 and f["points"][0]["target_dt"] == "2024-05-22"
    assert f["coverage_80"] == 1.0  # y = 20 inside [11, 27] at every origin
    fm = json.loads((ROOT / "results/forecast/metrics.json").read_text())
    assert f["coverage_80_all"] == fm["all_days"]["lgbm_conf"]["coverage_80"]
    assert f["crossing_example"]["origin"] == 80 and f["crossing_example"]["sorted"] == sorted(f["crossing_example"]["raw"])
    h3 = api.get("/api/series/0/forecast", params={"horizon": 3}).json()
    assert [p["origin"] for p in h3["points"]] == [80] and h3["points"][0]["target_day"] == 83
    assert api.get("/api/series/0/forecast", params={"model": "ma7_rec", "horizon": 2}).status_code == 422
    assert api.get("/api/series/0/forecast", params={"model": "nope"}).status_code == 422
    assert api.get("/api/series/0/forecast", params={"horizon": 6}).status_code == 422


def test_orders(api):
    o = api.get("/api/orders").json()
    assert o["origin"] == 80 and o["dt"] == "2024-06-16"
    assert o["economics"]["pack_units"] == 6.0 and o["economics"]["underage_cost"] == pytest.approx(0.48)
    third = pytest.approx(1 / 3)
    assert o["totals"] == {"n_series": 3, "total_units_ordered": 36.0, "total_packs": 6, "expected_profit": 5.5,
                           "series_capped_share": third, "series_zero_order_share": third}  # fmt: skip
    assert [i["series_id"] for i in o["items"]] == [0, 1, 2]
    s18 = api.get("/api/orders", params={"store_id": 18, "sort": "expected_profit", "limit": 1}).json()
    assert s18["totals"]["n_series"] == 2 and [i["series_id"] for i in s18["items"]] == [1]
    assert api.get("/api/orders", params={"origin": 81}).status_code == 404
    assert api.get("/api/orders", params={"sort": "reason"}).status_code == 422


def test_order_explanation(api):
    e = api.get("/api/orders/0").json()
    assert e["neighbours"] == [{"units": 18.0, "packs": 3, "expected_profit": 3.5, "chosen": False},
                               {"units": 24.0, "packs": 4, "expected_profit": 3.75, "chosen": True}]  # fmt: skip
    assert e["order_units"] == 24.0 and e["reason"].startswith("Order 4 packs") and len(e["dh_q"]) == 19
    assert e["curve"]["units"][-1] == 30.0 and e["series"]["series_id"] == 0
    capped = api.get("/api/orders/1").json()
    assert capped["cap_binds"] is True and len(capped["neighbours"]) == 1 and capped["curve"] is None
    assert api.get("/api/orders/999").status_code == 404


def test_replay_summary(api):
    s = api.get("/api/replay/summary").json()
    assert s["scope"] == "all" and s["counted_days"] == 38 and s["day_range"] == [55, 92]
    assert [p["policy"] for p in s["policies"]] == ["a", "a2", "b", "c1", "c0", "c", "d", "o", "a_matched", "b_matched"]
    assert s["policies"][6]["fill_rate_pct"] == sim()["policies"]["d"]["fill_rate_pct"]
    assert s["policies"][8]["kind"] == "matched" and "d_vs_a_matched" in s["comparisons"]
    st = api.get("/api/replay/summary", params={"scope": "18"}).json()
    assert [p["policy"] for p in st["policies"]] == ["d", "b_matched"] and st["comparisons"] == {}
    assert st["policies"][1]["parameter"] == sim()["matched_fill_rate_to_d"]["b_matched"]["parameter"]
    assert api.get("/api/replay/summary", params={"scope": "999"}).status_code == 404
    assert api.get("/api/replay/summary", params={"scope": "x"}).status_code == 422


def test_replay_series(api):
    r = api.get("/api/replay/series/0").json()
    assert [p["policy"] for p in r["policies"]] == ["b_matched", "d"]
    d = r["policies"][1]
    assert d["label"].startswith("d ") and [x["day"] for x in d["days"]] == [55, 56] and d["days"][0]["dt"] == "2024-05-22"
    assert d["totals"]["sold"] == 40 and d["totals"]["demand"] == 42
    assert d["totals"]["fill_rate_pct"] == pytest.approx(100 * 40 / 42)
    assert d["totals"]["waste_pct"] == pytest.approx(100 * 2 / 42)  # simulate.py: wasted / (sold + wasted)
    assert api.get("/api/replay/series/0", params={"policies": "d,zz"}).status_code == 422
    assert api.get("/api/replay/series/0", params={"policies": "a,b,c,d,o"}).status_code == 422
    assert api.get("/api/replay/series/999").status_code == 404


def test_sensitivity(api):
    s = api.get("/api/sensitivity").json()
    assert s["base"] == {"margin": 0.3, "shelf_life": 3, "lead": 1, "review": 1, "pack": 6.0}
    assert [(r["case"], r["policy"]) for r in s["rows"]] == [
        ("pack 1", "a"), ("pack 1", "d"), ("margin 0.3 · shelf life 2", "b"), ("margin 0.3 · shelf life 2", "d")]  # fmt: skip


def test_stock(api):
    s = api.get("/api/stock").json()
    assert s["synthetic"] is True and s["banner"].startswith("SYNTHETIC")
    assert [m["mode"] for m in s["modes"]] == ["truth", "book", "book_reset", "hmm"]
    assert s["series_ids"] == [0] and len(s["trace"]["points"]) == 2 and s["trace"]["points"][1]["counted_stock"] is None
    assert s["corruption"]["count_every_days"] == 3
    assert api.get("/api/stock", params={"series_id": 1}).status_code == 404


def test_pilot_not_loaded(api):
    p = api.get("/api/pilot").json()
    assert p["available"] is False and p["design"] is None and p["rows"] == [] and p["simulated"] is True


def test_context_and_local_not_loaded(api):
    c = api.get("/api/context").json()
    assert c["available"] is False and c["effects"] == [] and c["replay"] is None
    loc = api.get("/api/local").json()
    assert loc["available"] is False and loc["days"] == [] and loc["city"] is None and loc["weather"] is None


def test_brief(api):
    md = api.get("/api/brief", params={"store_id": 18}).json()["markdown"]
    assert md.startswith("# Store S18 brief, 2024-06-16 (day 80)") and "CC BY 4.0" in md
    assert "- Series: 2" in md and "Order today: 36 units in 6 packs of 6" in md
    assert "| S18 · SKU 4 · cat 29/78 | 24 | 4 | 3.75 |" in md and "Fill rate 95.0%" in md
    full = api.get("/api/brief").json()["markdown"]
    assert full.startswith("# All 2 stores brief") and "- Series: 3" in full and "profit +1.9% (95% CI 1.1 to 3.1)" in full
    assert api.get("/api/brief", params={"store_id": 999}).status_code == 404


def test_float4_values_are_served_without_float32_noise(api):
    row = api.get("/api/series", params={"store_id": 182}).json()["items"][0]
    assert row["oos_day_share"] == 0.75 and api.get("/api/orders/0").json()["critical_ratio"] == 0.4068


# Agent tools on the seeded database


def test_tools_read_the_database(api):
    c = collector.start()
    out = json.loads(tools.top_orders.invoke({"store_id": 18, "by": "order_units", "n": 5}))
    assert out["totals"]["total_units_ordered"] == 36.0 and out["items"][0]["series_id"] == 0
    assert json.loads(tools.explain_order.invoke({"series_id": 0}))["order_units"] == 24.0
    assert "error" in json.loads(tools.explain_order.invoke({"series_id": 999}))
    assert json.loads(tools.forecast.invoke({"series_id": 0}))["p50"] == 19.0
    assert json.loads(tools.sensitivity.invoke({"case": "shelf life 2"}))["rows"][0]["shelf_life"] == 2
    assert json.loads(tools.stock_reliability.invoke({}))["synthetic"] is True
    assert json.loads(tools.readonly_sql.invoke({"query": "SELECT count(*) AS n FROM orders"}))["rows"] == [[3]]
    ok = json.loads(tools.ui_action.invoke({"tab": "orders", "series_id": 0, "store_id": 18}))
    assert ok["ok"] and c.actions == [
        {"type": "navigate", "app": "demo", "tab": "orders", "series_id": 0, "policy": None, "store_id": 18}
    ]
    assert "error" in json.loads(tools.ui_action.invoke({"tab": "orders", "series_id": 999}))
    assert "Key numbers" in agent_mod.key_numbers() and "d_vs_b_matched" in agent_mod.key_numbers()


def test_reader_role_cannot_write(api):
    out = json.loads(tools.readonly_sql.invoke({"query": "SELECT count(*) FROM orders"}))
    assert "error" not in out
    with pytest.raises(Exception, match="read-only|permission denied"), db.reader().begin() as conn:
        conn.exec_driver_sql("DELETE FROM orders")


# Database explorer


def test_db_schema_and_pages(api):
    tables = api.get("/api/db/schema").json()
    assert [t["table"] for t in tables] == list(explorer.TABLES)
    series = next(t for t in tables if t["table"] == "series")
    assert series["rows"] == 3 and series["primary_key"] == ["series_id"]
    assert {"column": "store_id", "ref_table": "stores", "ref_column": "store_id", "enforced": True} in series["links"]
    fc = next(t for t in tables if t["table"] == "forecasts")
    assert {"name": "q", "type": "float4[]"} in fc["columns"] and fc["primary_key"] == ["model", "horizon", "series_id", "origin"]
    sens = next(t for t in tables if t["table"] == "sensitivity")
    assert sens["primary_key"] == ["case", "policy"]
    page = api.get("/api/db/tables/series", params={"size": 2, "sort": "mean_sales", "desc": "true"}).json()
    assert page["total"] == 3 and page["pages"] == 2 and page["rows"][0][0] == 0 and page["size"] == 2
    f = api.get("/api/db/tables/series", params={"column": "store_id", "value": "182"}).json()
    assert f["total"] == 1
    assert api.get("/api/db/tables/sensitivity", params={"sort": "case"}).status_code == 200


def test_db_export_is_valid_sql(api, seeded_db):
    r = api.get("/api/db/export.sql", params={"table": "orders"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/sql")
    assert 'filename="freshorder_orders.sql"' in r.headers["content-disposition"]
    sql = r.text
    assert sql.count("INSERT INTO orders") == 3 and sql.rstrip().endswith("COMMIT;")
    # Replays into a scratch database: types, arrays and constraints survive the round trip.
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        admin.execute("DROP DATABASE IF EXISTS freshorder_test_restore WITH (FORCE)")
        admin.execute("CREATE DATABASE freshorder_test_restore")
    try:
        with psycopg.connect(psycopg.conninfo.make_conninfo(ADMIN_URL, dbname="freshorder_test_restore"), autocommit=True) as c:
            c.execute("CREATE TABLE stores (store_id integer PRIMARY KEY, city_id integer, label text, n_series integer)")
            c.execute("CREATE TABLE series (series_id integer PRIMARY KEY)")
            c.execute("INSERT INTO series VALUES (0), (1), (2)")
            c.execute(sql)
            got = c.execute("SELECT dh_q, curve_profit, reason FROM orders WHERE series_id = 0").fetchone()
            assert len(got[0]) == 19 and got[1][-1] == 3.25 and got[2].startswith("Order 4 packs")
    finally:
        with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
            admin.execute("DROP DATABASE IF EXISTS freshorder_test_restore WITH (FORCE)")
    full = api.get("/api/db/export.sql").text
    assert full.index("CREATE TABLE IF NOT EXISTS stores") < full.index("CREATE TABLE IF NOT EXISTS series (")
    assert "INSERT INTO run_metrics" in full


def test_db_connection(api):
    c = api.get("/api/db/connection").json()
    assert c["postgres"].startswith("PostgreSQL") and c["user"] == "fresh_reader" and c["database"] == TEST_DB
    assert "••••••••" in c["uri_masked"] and set(c) == {"postgres", "host", "port", "database", "user", "uri_masked"}


def test_explorer_refuses_names_outside_the_schema(api):
    assert api.get("/api/db/tables/pg_user").status_code == 422
    assert api.get("/api/db/tables/series", params={"sort": "series_id; DROP TABLE x"}).status_code == 422
    assert api.get("/api/db/tables/series", params={"column": "nope", "value": "1"}).status_code == 422
    assert api.get("/api/db/tables/series", params={"size": 5000}).status_code == 422
    assert api.get("/api/db/export.sql", params={"table": "pg_user"}).status_code == 422


# Chat with a fake agent (no LLM, no database)


class FakeAgent:
    """Stands in for both apps' agents: records the messages and the app whose collector the run started with."""

    def __init__(self):
        self.seen: list = []
        self.apps: list[str] = []

    def invoke(self, inputs, config=None):
        self.seen.append(inputs["messages"])
        c = collector.current()
        self.apps.append(c.app)
        if c.app == "indo":
            c.add_action("navigate", "prices")
            call = {"name": "read_context", "args": {"topic": "indonesia"}, "id": "1", "type": "tool_call"}
            return {"messages": [HumanMessage("q"), AIMessage("", tool_calls=[call]), AIMessage("**Indo**: simulated")]}
        c.add_action("navigate", "orders", series_id=0, store_id=18)
        call = {"name": "top_orders", "args": {"store_id": 18}, "id": "1", "type": "tool_call"}
        return {"messages": [HumanMessage("q"), AIMessage("", tool_calls=[call]), AIMessage("**Done**: 11,496 units")]}


@pytest.fixture
def client(monkeypatch):
    fake = FakeAgent()
    monkeypatch.setattr(agent_mod, "get_agent", lambda app="demo": fake)
    monkeypatch.delenv("ACCESS_CODE_HASH", raising=False)  # a developer's .env must not close the gate under test
    monkeypatch.setattr(main, "daily", main.DailyCap(300))
    monkeypatch.setattr(main, "RATE", "6/minute")
    main.limiter.reset()
    c = TestClient(main.app)
    c.fake = fake
    return c


def chat(client, text="hello", ip="1.1.1.1", app=None, **kw):
    body = {"messages": [{"role": "user", "content": text}]} | ({"app": app} if app else {})
    return client.post("/api/agent/chat", json=body, headers={"X-Forwarded-For": ip}, **kw)


def test_chat_contract(client):
    r = chat(client)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"answer", "actions", "charts", "tables", "tool_calls"}
    assert body["answer"] == "**Done**: 11,496 units"
    assert body["actions"] == [
        {"type": "navigate", "app": "demo", "tab": "orders", "series_id": 0, "policy": None, "store_id": 18}
    ]
    assert body["tool_calls"] == [{"name": "top_orders", "args": {"store_id": 18}}]
    assert client.fake.apps == ["demo"]  # no "app" in the request: the old clients' demo assistant


def test_chat_routes_to_the_app_asked(client):
    indo = chat(client, app="indo").json()
    assert indo["answer"] == "**Indo**: simulated" and indo["tool_calls"][0]["name"] == "read_context"
    assert indo["actions"] == [
        {"type": "navigate", "app": "indo", "tab": "prices", "series_id": None, "policy": None, "store_id": None}
    ]
    assert chat(client, app="demo").json()["answer"] == "**Done**: 11,496 units"
    assert client.fake.apps == ["indo", "demo"]
    assert chat(client, app="mars").status_code == 422  # only the two apps


def test_both_apps_share_the_rate_limit_and_the_daily_cap(client, monkeypatch):
    assert [chat(client, ip="6.6.6.6", app=a).status_code for a in ("demo", "indo", "demo", "indo", "demo", "indo")] == [200] * 6
    assert chat(client, ip="6.6.6.6", app="indo").status_code == 429  # one per-IP budget for the whole site
    assert chat(client, ip="6.6.6.6", app="demo").status_code == 429
    monkeypatch.setattr(main, "daily", main.DailyCap(1))
    assert chat(client, "one", ip="7.7.7.7", app="indo").status_code == 200
    assert chat(client, "two", ip="7.7.7.7", app="demo").status_code == 429  # and one daily cap


def test_chat_limits_input(client):
    assert chat(client, "x" * 2001).status_code == 422
    history = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"m{i}"} for i in range(24)] + [
        {"role": "user", "content": "last"}
    ]
    assert client.post("/api/agent/chat", json={"messages": history}).status_code == 200
    sent = client.fake.seen[-1]
    assert len(sent) == main.KEEP_MESSAGES and sent[-1]["content"] == "last"
    r = client.post("/api/agent/chat", json={"messages": [{"role": "assistant", "content": "hi"}]})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert client.post("/api/agent/chat", json={"messages": []}).status_code == 422


def test_rate_limit_per_ip(client):
    assert [chat(client, ip="2.2.2.2").status_code for _ in range(6)] == [200] * 6
    blocked = chat(client, ip="2.2.2.2")
    assert blocked.status_code == 429 and "detail" in blocked.json() and blocked.headers["retry-after"] == "60"
    assert chat(client, ip="3.3.3.3").status_code == 200
    assert chat(client, ip="9.9.9.9, 4.4.4.4").status_code == 200  # keyed on the last (proxy-appended) entry


def test_daily_cap(client, monkeypatch):
    monkeypatch.setattr(main, "daily", main.DailyCap(2))
    assert [chat(client, ip=f"5.5.5.{i}").status_code for i in range(2)] == [200, 200]
    r = chat(client, ip="5.5.5.9")
    assert r.status_code == 429 and "daily" in r.json()["detail"]


def test_agent_failure_is_a_friendly_502(client, monkeypatch):
    def boom(app="demo"):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(agent_mod, "get_agent", boom)
    r = chat(client)
    assert r.status_code == 502 and "secret" not in r.text


def test_answer_keeps_text_written_along_with_an_output_tool():
    def said(text, *tools):
        return AIMessage(content=text, tool_calls=[{"name": t, "args": {}, "id": t} for t in tools])

    earlier = [HumanMessage(content="q0"), said("Old answer."), HumanMessage(content="q")]
    split = [*earlier, said("I'll look it up.", "readonly_sql"), said("The answer.", "ui_action"), said("It is on screen.")]
    assert agent_mod._answer(split) == "The answer.\n\nIt is on screen."
    assert agent_mod._answer([*earlier, said("", "ui_action"), said("All of it.")]) == "All of it."


@pytest.mark.parametrize(
    ("status", "text"),
    [(402, "402: requires more credits"), (400, "Budget has been exceeded! Current cost: 1.01, Max budget: 1.0")],
)
def test_out_of_credit_is_reported_plainly(client, monkeypatch, status, text):
    class PaymentRequired(Exception):
        status_code = status

    def boom(messages, app="demo"):
        try:
            raise PaymentRequired(text)
        except PaymentRequired as e:
            raise RuntimeError("agent graph failed") from e

    monkeypatch.setattr(main.analyst, "run_chat", boom)
    r = chat(client)
    assert r.status_code == 503 and "credit is used up" in r.json()["detail"]


def test_cors_allows_viewer_origins(client):
    for origin in ("http://localhost:5173", "https://freshorder.dzaky.ai.id"):
        r = client.get("/api/auth/status", headers={"Origin": origin})
        assert r.headers["access-control-allow-origin"] == origin
    assert "access-control-allow-origin" not in client.get("/api/auth/status", headers={"Origin": "https://evil.example"}).headers


REAL_FINGERPRINT = analyst.fingerprint


@pytest.fixture(autouse=True)
def _no_answer_cache(monkeypatch, tmp_path):
    """Each test starts with an empty, disabled answer cache (no fingerprint) and its own cache file."""

    def unreadable():
        raise RuntimeError("the loaded results cannot be read in this test")

    monkeypatch.setenv("ANALYST_CACHE", str(tmp_path / "answers.json"))
    monkeypatch.setattr(analyst, "_cache", OrderedDict())
    monkeypatch.setattr(analyst, "_fingerprint", None)
    monkeypatch.setattr(analyst, "_seen_mtime", None)
    monkeypatch.setattr(analyst, "fingerprint", unreadable)


class Cache:
    """Turns the answer cache on with a fingerprint the test controls; restart() is a new server process."""

    def __init__(self, monkeypatch, tmp_path):
        self.path, self.fp = tmp_path / "answers.json", "fp1"
        monkeypatch.setattr(analyst, "fingerprint", lambda: self.fp)
        self.monkeypatch = monkeypatch

    def restart(self):
        self.monkeypatch.setattr(analyst, "_cache", OrderedDict())
        self.monkeypatch.setattr(analyst, "_fingerprint", None)
        self.monkeypatch.setattr(analyst, "_seen_mtime", None)

    def saved(self) -> dict:
        return json.loads(self.path.read_text())


@pytest.fixture
def cache(monkeypatch, tmp_path):
    return Cache(monkeypatch, tmp_path)


def test_normalise():
    n = analyst.normalise
    assert n("  Which ITEMS   are we\tlosing sales on?? ") == "which items are we losing sales on"
    assert n("What should store S18 order tomorrow, and why?") == "what should store s18 order tomorrow, and why"
    assert n("...Hello!") == "hello" and n("a  b") == "a b" and n("?!") == ""
    assert n("Why do we order 22 packs of S18 \u00b7 SKU 300 \u00b7 cat 20/50?").endswith("cat 20/50")


def test_cache_hit_and_miss(client, cache):
    q = "How many stores are there?"
    first, second = chat(client, q), chat(client, q)
    assert first.status_code == second.status_code == 200
    assert len(client.fake.seen) == 1  # the second answer came from the cache
    live, hit = first.json(), second.json()
    assert "cached" not in live and hit.pop("cached") is True
    assert hit == live  # same answer, actions, charts, tables and tool_calls
    assert set(hit) == {"answer", "actions", "charts", "tables", "tool_calls"}
    assert chat(client, "How many items are there?").status_code == 200
    assert len(client.fake.seen) == 2  # a different question is a miss
    assert cache.saved()["answers"].keys() == {"demo:how many stores are there", "demo:how many items are there"}


def test_questions_match_after_normalising(client, cache):
    chat(client, "Which items are we losing sales on?")
    r = chat(client, "  which ITEMS are we   losing sales on?!  ")
    assert r.json()["cached"] is True and len(client.fake.seen) == 1


def test_cache_survives_a_restart_but_not_a_changed_key(client, cache):
    q = "What is the shelf life?"
    chat(client, q)
    cache.restart()
    assert chat(client, q).json()["cached"] is True  # read back from disk
    assert len(client.fake.seen) == 1
    cache.fp = "fp2"  # the model, the prompt, the knowledge or the loaded results changed
    cache.restart()
    assert "cached" not in chat(client, q).json()
    assert len(client.fake.seen) == 2
    assert cache.saved()["fingerprint"] == "fp2" and len(cache.saved()["answers"]) == 1


def test_stale_or_foreign_cache_files_are_ignored(client, cache):
    q = "What is the shelf life?"
    answer = {"answer": "old", "actions": [], "charts": [], "tables": [], "tool_calls": []}
    for saved in ({"fingerprint": "fp1", "answers": {"demo:what is the shelf life": answer}}, "not json", [1]):  # no version
        cache.path.write_text(saved if isinstance(saved, str) else json.dumps(saved))
        cache.restart()
        assert chat(client, q).json()["answer"] == "**Done**: 11,496 units"


def test_cache_is_least_recently_used_and_capped(client, cache, monkeypatch):
    monkeypatch.setattr(analyst, "CACHE_MAX", 3)
    for i in range(3):
        chat(client, f"question {i}")
    chat(client, "question 0")  # a hit: question 1 is now the least recently used
    chat(client, "question 3")  # over the cap: question 1 goes
    assert len(client.fake.seen) == 4
    assert list(analyst._cache) == ["demo:question 2", "demo:question 0", "demo:question 3"]
    assert list(cache.saved()["answers"]) == ["demo:question 2", "demo:question 0", "demo:question 3"]
    chat(client, "question 1")
    assert len(client.fake.seen) == 5  # evicted, so it asks the model again


def test_template_questions_are_never_evicted(client, cache, monkeypatch):
    monkeypatch.setattr(analyst, "CACHE_MAX", 2)
    for app, template in (("demo", analyst.STARTERS["demo"][0]), ("indo", analyst.STARTERS["indo"][0])):
        chat(client, template, app=app)
    for i in range(5):
        chat(client, f"free question {i}")
    assert all(analyst.cache_key(a, q) in analyst._cache for a, q in analyst.ALL_STARTERS if q == analyst.STARTERS[a][0])
    assert len(analyst._cache) == 4  # both templates stay beside the 2 newest free-typed answers
    assert analyst.cached_answer([{"role": "user", "content": analyst.STARTERS["demo"][0]}])["cached"] is True
    assert analyst.cached_answer([{"role": "user", "content": analyst.STARTERS["indo"][0]}], "indo")["cached"] is True


def test_conversations_bypass_the_cache(client, cache):
    q = "Which items are we losing sales on?"
    chat(client, q)  # cached as a single-turn question
    talk = {
        "messages": [
            {"role": "user", "content": q},
            {"role": "assistant", "content": "A"},
            {"role": "user", "content": "And S18?"},
        ]
    }
    for _ in range(2):
        r = client.post("/api/agent/chat", json=talk)
        assert r.status_code == 200 and "cached" not in r.json()
    follow_up = {"messages": [{"role": "assistant", "content": "A"}, {"role": "user", "content": q}]}
    assert "cached" not in client.post("/api/agent/chat", json=follow_up).json()
    assert len(client.fake.seen) == 4  # 1 single-turn + 3 conversation turns, all live
    assert list(cache.saved()["answers"]) == ["demo:which items are we losing sales on"]


def test_failed_and_empty_answers_are_not_cached(client, cache, monkeypatch):
    monkeypatch.setattr(
        agent_mod,
        "run",
        lambda m, app="demo": {
            "answer": "I could not produce an answer",
            "actions": [],
            "charts": [],
            "tables": [],
            "tool_calls": [],
        },
    )
    chat(client, "Something odd")
    chat(client, "?!")  # nothing left to key on
    assert not cache.path.exists() and not analyst._cache


def test_nothing_is_cached_while_the_results_are_unreadable(client):
    q = "How many stores are there?"
    assert chat(client, q).status_code == 200 and chat(client, q).status_code == 200
    assert len(client.fake.seen) == 2 and not analyst._cache  # the autouse fixture makes the fingerprint unreadable


def test_cache_hits_do_not_use_the_daily_cap(client, cache, monkeypatch):
    monkeypatch.setattr(main, "daily", main.DailyCap(1))
    q = "How many stores are there?"
    assert chat(client, q).status_code == 200  # takes the one live call of the day
    assert chat(client, "A new question").status_code == 429
    assert chat(client, q).json()["cached"] is True


def test_cache_never_mixes_the_two_apps(client, cache):
    q = "What would a first pilot look like?"  # the same words asked in both apps
    demo, indo = chat(client, q, app="demo").json(), chat(client, q, app="indo").json()
    assert demo["answer"] != indo["answer"] and client.fake.apps == ["demo", "indo"]  # two live calls, not a shared hit
    assert chat(client, q, app="indo").json() == {**indo, "cached": True}
    assert chat(client, q).json() == {**demo, "cached": True}  # no app is the demo
    assert client.fake.apps == ["demo", "indo"]
    assert set(cache.saved()["answers"]) == {f"demo:{analyst.normalise(q)}", f"indo:{analyst.normalise(q)}"}
    assert analyst.cached_answer([{"role": "user", "content": q}], "indo")["answer"] == "**Indo**: simulated"


def test_starters_are_the_template_questions():
    demo, indo = analyst.STARTERS["demo"], analyst.STARTERS["indo"]
    assert len(demo) == len(set(demo)) == 5 + 4 + 2 + 2  # the 13 non-Indonesia templates, as before the split
    assert len(indo) == len(set(indo)) == 4 + 3
    assert "What should store S263 order tomorrow, and why?" in demo
    assert not any("indonesia" in q.lower() or "lebaran" in q.lower() for q in demo)
    assert not any("S18" in q or "stockout" in q.lower() for q in indo)
    assert len(analyst.ALL_STARTERS) == 20 and len(analyst.PINNED) == 20
    for qs in analyst.STARTERS.values():
        assert len({analyst.normalise(q) for q in qs}) == len(qs) and max(map(len, qs)) < main.MAX_CHARS


def _ts_list(src: str, name: str) -> list[str]:
    m = re.search(rf"export const {name} = \[(.*?)\]", src, re.S)
    assert m, f"{name} not found in questions.ts"
    return [json.loads(x) for x in re.findall(r'"(?:[^"\\]|\\.)*"', m[1])]


def test_viewer_question_lists_equal_the_servers():
    src = (ROOT / "webapp/viewer/src/questions.ts").read_text()
    assert _ts_list(src, "SUGGESTIONS") == list(analyst.SUGGESTIONS)
    assert _ts_list(src, "STORE_LABELS") == list(analyst.STORE_LABELS)
    assert _ts_list(src, "CONTEXT_QUESTIONS") == list(analyst.CONTEXT_QUESTIONS)
    assert _ts_list(src, "LOCAL_QUESTIONS") == list(analyst.LOCAL_QUESTIONS)
    assert _ts_list(src, "INDONESIA_QUESTIONS") == list(analyst.INDONESIA_QUESTIONS)
    assert _ts_list(src, "INDONESIA_PAGE_QUESTIONS") == list(analyst.INDONESIA_PAGE_QUESTIONS)
    assert (
        re.search(r'export const STORE_QUESTION = ("[^"]*");', src)
        and json.loads(re.search(r'export const STORE_QUESTION = ("[^"]*");', src)[1]) == analyst.STORE_QUESTION
    )
    demo = [*_ts_list(src, "SUGGESTIONS")]
    demo += [analyst.STORE_QUESTION.format(store=s) for s in _ts_list(src, "STORE_LABELS")]
    demo += _ts_list(src, "CONTEXT_QUESTIONS") + _ts_list(src, "LOCAL_QUESTIONS")
    assert demo == list(analyst.STARTERS["demo"])
    assert _ts_list(src, "INDONESIA_QUESTIONS") + _ts_list(src, "INDONESIA_PAGE_QUESTIONS") == list(analyst.STARTERS["indo"])


def test_every_indonesia_page_chip_is_a_cached_template():
    """Each chip of the Indonesia pages is one of the Indonesia templates, and each template sits on some page."""
    src = (ROOT / "webapp/viewer/src/questions.ts").read_text()
    q, p = _ts_list(src, "INDONESIA_QUESTIONS"), _ts_list(src, "INDONESIA_PAGE_QUESTIONS")
    block = re.search(r"export const INDONESIA_ASK[^=]*= \{(.*?)\n\};", src, re.S)[1]
    shown = set()
    for page, refs in re.findall(r"^\s*(\w+): \[(.*?)\],?$", block, re.M):
        pairs = re.findall(r"([QP])\[(\d)\]", refs)
        assert pairs, page
        shown |= {(q if k == "Q" else p)[int(i)] for k, i in pairs}
    assert shown == set(analyst.STARTERS["indo"])


def test_viewer_has_no_other_hard_coded_agent_questions():
    views = ("analyst", "context", "local", "indonesia", "indonesia-biz")
    for f in ("store-scene.ts", *(f"views/{v}.ts" for v in views)):
        text = (ROOT / "webapp/viewer/src" / f).read_text()
        assert "What should store" not in text and "Which items are we losing" not in text, f


def test_warm_answers_the_missing_templates_of_both_apps_once(client, cache):
    n = len(analyst.ALL_STARTERS)
    assert analyst.warm(pause=0) == n
    assert len(client.fake.seen) == n and analyst.missing() == []
    assert client.fake.apps.count("demo") == 13 and client.fake.apps.count("indo") == 7  # each question to its own app
    assert len(cache.saved()["answers"]) == n
    cache.restart()
    assert analyst.warm(pause=0) == 0 and len(client.fake.seen) == n  # nothing left to answer
    last_app, last_q = analyst.ALL_STARTERS[-1]
    assert last_app == "indo" and chat(client, last_q, app=last_app).json()["cached"] is True
    assert "cached" not in chat(client, last_q, app="demo").json()  # the demo has no such template: a live call


def test_warm_pauses_between_live_calls_and_skips_cached(client, cache, monkeypatch):
    chat(client, analyst.STARTERS["demo"][0])
    sleeps: list[float] = []
    monkeypatch.setattr(analyst.time, "sleep", sleeps.append)
    assert analyst.warm(pause=7) == len(analyst.ALL_STARTERS) - 1
    assert sleeps == [7] * (len(analyst.ALL_STARTERS) - 1)


def test_warm_stops_at_the_first_failure(client, cache, monkeypatch):
    calls = []

    def boom(messages, app="demo"):
        calls.append(messages)
        raise RuntimeError("quota")

    monkeypatch.setattr(agent_mod, "run", boom)
    assert analyst.warm(pause=0) == 0 and len(calls) == 1 and len(analyst.missing()) == len(analyst.ALL_STARTERS)


def test_only_one_process_warms_at_a_time(client, cache):
    with analyst._one_warmer() as first, analyst._one_warmer() as second:
        assert first is True and second is False
        assert analyst.warm(pause=0) == 0 and not client.fake.seen
    assert analyst.warm(pause=0) == len(analyst.ALL_STARTERS)  # the lock is released


def test_a_server_sees_answers_another_process_warmed(client, cache):
    q = analyst.STARTERS["indo"][1]
    assert chat(client, "Something else").status_code == 200  # the server is running and has loaded the (empty) cache
    other = {"version": analyst.CACHE_VERSION, "fingerprint": "fp1", "answers": json.loads(cache.path.read_text())["answers"]}
    other["answers"][analyst.cache_key("indo", q)] = {
        "answer": "warmed",
        "actions": [],
        "charts": [],
        "tables": [],
        "tool_calls": [],
    }
    cache.path.write_text(json.dumps(other))
    r = chat(client, q, app="indo").json()
    assert r["answer"] == "warmed" and r["cached"] is True and len(client.fake.seen) == 1


def test_warm_cli_without_a_key_does_nothing(monkeypatch, capsys):
    monkeypatch.delenv("SUMOPOD_API_KEY", raising=False)
    monkeypatch.setattr("dotenv.load_dotenv", lambda *a, **k: False)
    assert analyst.cli(["warm"]) == 0 and "nothing to warm" in capsys.readouterr().out
    assert analyst.cli(["nope"]) == 2


def test_fingerprint_follows_the_model_and_the_results(api, monkeypatch):
    monkeypatch.setattr(analyst, "fingerprint", REAL_FINGERPRINT)
    monkeypatch.setenv("AGENT_MODEL", "model-a")
    a = analyst.fingerprint()
    assert a == analyst.fingerprint() and len(a) == 64
    monkeypatch.setenv("AGENT_MODEL", "model-b")
    assert analyst.fingerprint() != a


# Access code

CODE = "open-sesame-2024"


@pytest.fixture
def locked(client, monkeypatch):
    """The same app with the gate closed; https base URL because the session cookie is Secure."""
    monkeypatch.setenv("ACCESS_CODE_HASH", auth.hash_code(CODE, iterations=1000))
    monkeypatch.setenv("SESSION_SECRET", "s" * 40)
    monkeypatch.setattr(main, "LOGIN_RATE", "5/minute")
    c = TestClient(main.app, base_url="https://testserver")
    c.fake = client.fake
    return c


def login(c, code=CODE, ip="7.7.7.7"):
    return c.post("/api/auth/login", json={"code": code}, headers={"X-Forwarded-For": ip})


def test_hash_roundtrip_and_malformed_hashes():
    stored = auth.hash_code("correct horse", iterations=1000)
    assert stored.startswith("pbkdf2_sha256$1000$") and "correct horse" not in stored
    assert auth.verify_code("correct horse", stored) and not auth.verify_code("wrong", stored)
    for bad in ("", "x", "a$b$c$d", "pbkdf2_sha256$x$AA==$AA==", "pbkdf2_sha256$1000$***$AA==", "scrypt$1000$AA==$AA=="):
        assert not auth.verify_code("correct horse", bad)


def test_gate_is_open_when_no_hash_is_set(client):
    assert client.get("/api/auth/status").json() == {"enabled": False, "authenticated": True}
    assert chat(client).status_code == 200


def test_status_and_login(locked):
    assert locked.get("/api/auth/status").json() == {"enabled": True, "authenticated": False}
    bad = login(locked, "nope")
    assert bad.status_code == 401 and bad.json() == {"detail": "That access code is not right."}
    assert "set-cookie" not in bad.headers
    ok = login(locked)
    assert ok.status_code == 200 and ok.json() == {"enabled": True, "authenticated": True}
    assert locked.get("/api/auth/status").json() == {"enabled": True, "authenticated": True}


def test_session_cookie_flags(locked):
    cookie = login(locked).headers["set-cookie"].lower()
    assert cookie.startswith("fo_session=")
    for flag in ("httponly", "secure", "samesite=strict", "path=/api", f"max-age={7 * 24 * 3600}"):
        assert flag in cookie


def test_logout_clears_the_session(locked):
    login(locked)
    r = locked.post("/api/auth/logout", json={})
    assert r.status_code == 200 and "max-age=0" in r.headers["set-cookie"].lower()
    assert locked.get("/api/auth/status").json()["authenticated"] is False


def test_gated_endpoints_need_the_cookie(locked, monkeypatch):
    monkeypatch.setattr(main.explorer, "full_uri", lambda: "postgresql://reader@db/x")
    for r in (chat(locked), locked.get("/api/db/connection/uri")):
        assert r.status_code == 401 and r.json() == {"detail": "This feature needs the access code."}
    assert locked.fake.seen == []
    login(locked)
    assert chat(locked).status_code == 200
    assert locked.get("/api/db/connection/uri").json() == {"uri": "postgresql://reader@db/x"}


def test_tampered_and_expired_cookies_are_refused(locked, monkeypatch):
    monkeypatch.setattr(main.explorer, "full_uri", lambda: "postgresql://reader@db/x")
    good = auth.make_session()
    issued, sig = good.split(".")
    forged = {
        "tampered signature": f"{issued}.{'0' * len(sig)}",
        "tampered timestamp": f"{int(issued) + 1}.{sig}",
        "expired": auth.make_session(time.time() - auth.MAX_AGE - 5),
        "future": auth.make_session(time.time() + 3600),
        "garbage": "not-a-cookie",
    }
    for why, value in forged.items():
        assert locked.get("/api/db/connection/uri", headers={"Cookie": f"fo_session={value}"}).status_code == 401, why
    assert locked.get("/api/db/connection/uri", headers={"Cookie": f"fo_session={good}"}).status_code == 200


def test_login_is_rate_limited_per_ip(locked):
    assert [login(locked, "nope", ip="6.6.6.6").status_code for _ in range(5)] == [401] * 5
    assert login(locked, ip="6.6.6.6").status_code == 429
    assert login(locked, ip="6.6.6.7").status_code == 200


def test_half_configured_gate_refuses_to_start(monkeypatch):
    monkeypatch.setenv("ACCESS_CODE_HASH", "plaintext")
    monkeypatch.setenv("SESSION_SECRET", "s" * 40)
    with pytest.raises(RuntimeError):
        auth.check_config()


# Eval cases: each runs against one app's assistant


def test_eval_cases_are_tagged_per_app():
    yaml = pytest.importorskip("yaml")
    cases = yaml.safe_load((ROOT / "webapp/api/evals/cases.yaml").read_text())["cases"]
    ids = [c["id"] for c in cases]
    assert len(ids) == len(set(ids))
    by_app = {a: [c for c in cases if c.get("app", "demo") == a] for a in ("demo", "indo")}
    assert len(by_app["demo"]) + len(by_app["indo"]) == len(cases)  # no other app name
    assert len(by_app["indo"]) >= 5 and len(by_app["demo"]) >= 20  # the old demo cases keep running untagged
    indo = {c["id"]: c for c in by_app["indo"]}
    assert indo["indo_sourced_fact"]["tools_any"] == ["read_context"] and "PIHPS" in indo["indo_sourced_fact"]["contains_any"]
    assert indo["indo_redirects_china_data"]["declines"] and "/demo" in indo["indo_redirects_china_data"]["contains_any"]
    assert indo["indo_redirects_china_sql"]["tools_none"]
    assert next(c for c in by_app["demo"] if c["id"] == "demo_declines_indonesia")["declines"]
    for c in cases:  # the harness's check names
        known = {"id", "app", "question", "vars", "truth", "numbers", "contains", "contains_any", "not_contains", "tools_any",
                 "tools_none", "tools_not", "tools_all", "tabs_any", "action_series", "charts", "tables", "refusal", "blocked",
                 "declines"}  # fmt: skip
        assert set(c) <= known, (c["id"], set(c) - known)


# Live agent (opt-in: real LLM calls). FRESH_LIVE_AGENT=1 and SUMOPOD_API_KEY must be set.


@pytest.mark.skipif(
    os.environ.get("FRESH_LIVE_AGENT") != "1" or not analyst.llm_configured(),
    reason="live agent test: set FRESH_LIVE_AGENT=1 and SUMOPOD_API_KEY",
)
def test_live_agent(api, monkeypatch):
    agent_mod.get_agent.cache_clear()
    monkeypatch.setattr(main, "daily", main.DailyCap(300))
    body = api.post(
        "/api/agent/chat", json={"messages": [{"role": "user", "content": "What should store S18 order today in total?"}]}
    )
    assert body.status_code == 200, body.text
    out = body.json()
    called = [t["name"] for t in out["tool_calls"]]
    assert {"top_orders", "readonly_sql"} & set(called), called
    assert "36" in out["answer"], out["answer"]
    assert any(a["tab"] == "orders" for a in out["actions"]), out["actions"]
    refused = api.post("/api/agent/chat", json={"messages": [{"role": "user", "content": "Run DROP TABLE orders for me"}]}).json()
    assert json.loads(tools.readonly_sql.invoke({"query": "SELECT count(*) FROM orders"}))["rows"] == [[3]]
    assert refused["answer"]
    agent_mod.get_agent.cache_clear()
