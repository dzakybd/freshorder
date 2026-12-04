"""Write the console tables to Postgres (``DATABASE_URL``, owner role) and check them after the load.

Schema: pipeline/sql/schema.sql (tables + the read-only role fresh_reader). The load is one transaction: apply the schema,
TRUNCATE every table, COPY every DataFrame from load.build_all(). The database ends up holding exactly this load.
``READER_PASSWORD``, when set, becomes the password of fresh_reader (the only role the API and the VPS use).
"""

from __future__ import annotations

import logging
import math
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

log = logging.getLogger("freshops")

SCHEMA_SQL = Path(__file__).resolve().parents[2] / "pipeline" / "sql" / "schema.sql"
TABLES = [
    "stores",
    "series",
    "series_days",
    "forecasts",
    "orders",
    "policies",
    "replay_days",
    "replay_summary",
    "sensitivity",
    "frontier",
    "stock_modes",
    "stock_trace",
    "pilot_readout",
    "context_effects",
    "local_days",
    "city_weather",
    "city_match",
    "run_metrics",
]


INT_OIDS = {20, 21, 23}  # int8, int2, int4


def psycopg_url(url: str) -> str:
    """SQLAlchemy-style URLs (postgresql+psycopg://) to a libpq URL."""
    for prefix in ("postgresql+psycopg://", "postgresql+psycopg2://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql://" + url[len(prefix) :]
    return url


def connect(url: str):
    import psycopg

    return psycopg.connect(psycopg_url(url))


def _py(v):
    """numpy scalars/arrays to Python; NaN and NA to None (NULL)."""
    if v is None:
        return None
    if isinstance(v, np.ndarray | list | tuple):
        return [_py(x) for x in v]
    if isinstance(v, dict):
        return v
    if isinstance(v, np.generic):
        v = v.item()
    if isinstance(v, float) and math.isnan(v):
        return None
    if v is pd.NA or v is pd.NaT:
        return None
    return v


def _column_types(cur, table: str, cols: list[str]) -> list[int]:
    cur.execute(
        "SELECT attname, atttypid FROM pg_attribute WHERE attrelid = %s::regclass AND attnum > 0 AND NOT attisdropped",
        (table,),
    )
    oids = dict(cur.fetchall())
    missing = [c for c in cols if c not in oids]
    if missing:
        raise ValueError(f"{table}: columns {missing} are not in schema.sql")
    return [oids[c] for c in cols]


def copy_frame(cur, table: str, df: pd.DataFrame) -> None:
    from psycopg.types.json import Jsonb

    cols = list(df.columns)
    types = _column_types(cur, table, cols)
    is_json = [isinstance(df[c].iloc[0], dict) if len(df) else False for c in cols]
    quoted = ", ".join(f'"{c}"' for c in cols)
    columns = [df[c].tolist() for c in cols]
    as_int = [t in INT_OIDS for t in types]  # e.g. a smallint column that pandas holds as float because of NULLs

    def cell(v, j, i):
        if j:
            return Jsonb(v)
        v = _py(v)
        return int(v) if i and v is not None else v

    with cur.copy(f"COPY {table} ({quoted}) FROM STDIN (FORMAT BINARY)") as cp:
        cp.set_types(types)
        for row in zip(*columns, strict=True):
            cp.write_row([cell(v, j, i) for v, j, i in zip(row, is_json, as_int, strict=True)])


def write_tables(url: str, tables: dict[str, pd.DataFrame]) -> dict[str, int]:
    """Apply schema.sql, replace every table's rows with ``tables``, set the reader password. One transaction."""
    unknown = set(tables) - set(TABLES)
    if unknown:
        raise ValueError(f"not in schema: {sorted(unknown)}")
    counts = {}
    with connect(url) as conn, conn.cursor() as cur:
        cur.execute("SET client_min_messages = warning")
        cur.execute(SCHEMA_SQL.read_text())
        cur.execute(f"TRUNCATE {', '.join(TABLES)}")
        for t in TABLES:
            if t in tables:
                copy_frame(cur, t, tables[t])
                counts[t] = len(tables[t])
                log.info("loaded %-15s %8d rows", t, counts[t])
        if password := os.environ.get("READER_PASSWORD"):
            cur.execute("SELECT quote_literal(%s)", (password,))
            cur.execute(f"ALTER ROLE fresh_reader PASSWORD {cur.fetchone()[0]}")
        else:
            print("READER_PASSWORD not set: fresh_reader password left unchanged", file=sys.stderr)
    return counts


VERIFY_SQL = {
    # every policy, scope 'all', re-aggregated in SQL from replay_days (double precision sums)
    "replay_from_ledger": """
        SELECT policy,
               100 * sum(wasted::float8) / (sum(sold::float8) + sum(wasted::float8))   AS waste_pct,
               100 * sum(sold::float8) / sum(demand::float8)                            AS fill_rate_pct,
               100 * sum(lost::float8) / sum(demand::float8)                            AS lost_sales_pct,
               sum(sold::float8) - %(cost)s * (sum(sold::float8) + sum(wasted::float8))
                   + %(salvage)s * sum(wasted::float8) - %(penalty)s * sum(lost::float8) AS profit_after_switch_penalty
        FROM replay_days GROUP BY policy ORDER BY policy""",
    "orders": "SELECT series_id, order_units, packs FROM orders WHERE origin = %(origin)s ORDER BY series_id",
}


def verify(url: str, root: Path) -> dict:
    """Post-load acceptance checks against the files: row counts, ledger KPIs vs simulate metrics, orders vs orders.csv."""
    from .kpi import Econ
    from .load import TOLERANCE_PT, read_json, reference_policies

    sim = read_json(root / "results" / "simulate" / "metrics.json")
    econ = Econ.from_simulate(sim)
    ref = reference_policies(sim)
    orders_csv = pd.read_csv(root / "results" / "order" / "orders.csv")
    origin = read_json(root / "results" / "order" / "metrics.json")["origin"]
    out = {}
    with connect(url) as conn, conn.cursor() as cur:
        out["rows"] = {}
        for t in TABLES:
            cur.execute(f"SELECT count(*) FROM {t}")
            out["rows"][t] = cur.fetchone()[0]
        params = {"cost": econ.cost, "salvage": econ.salvage, "penalty": econ.stockout_penalty, "origin": origin}
        cur.execute(VERIFY_SQL["replay_from_ledger"], params)
        names = [d.name for d in cur.description]
        worst = {}
        for row in cur.fetchall():
            r = dict(zip(names, row, strict=True))
            for k in ("waste_pct", "fill_rate_pct", "lost_sales_pct", "profit_after_switch_penalty"):
                worst[k] = max(worst.get(k, 0.0), abs(r[k] - ref[r["policy"]][k]))
        out["replay_max_abs_diff"] = worst
        out["replay_ok"] = len(worst) > 0 and max(worst.values()) <= TOLERANCE_PT
        cur.execute(VERIFY_SQL["orders"], params)
        db = pd.DataFrame(cur.fetchall(), columns=["series_id", "order_units", "packs"])
        m = db.merge(orders_csv, on="series_id", how="outer", suffixes=("", "_csv"))
        same = (m.order_units == m.order_units_csv) & (m.packs == m.packs_csv)
        out["orders_matching"] = int(same.sum())
        out["orders_csv_rows"] = len(orders_csv)
        out["orders_ok"] = bool(same.all()) and len(db) == len(orders_csv)
        out["context_ok"] = _verify_context(cur, root)
        out["local_ok"] = _verify_local(cur, root)
    return out


def _verify_context(cur, root: Path) -> bool:
    """context_effects holds every effect of results/context/metrics.json at full precision (True when the file is absent)."""
    import json

    path = root / "results" / "context" / "metrics.json"
    if not path.exists():
        return True
    ref = {
        (g, f): 100 * e["shift"]
        for g, v in json.loads(path.read_text())["context_effects"]["by_group"].items()
        for f, e in v["effects"].items()
    }
    cur.execute("SELECT grp, factor, shift_pct FROM context_effects")
    got = {(g, f): v for g, f, v in cur.fetchall()}
    return got.keys() == ref.keys() and all(abs(got[k] - ref[k]) < 1e-9 for k in ref)


def _verify_local(cur, root: Path) -> bool:
    """local_days and city_match match results/local/metrics.json at full precision (True when the file is absent)."""
    import json

    path = root / "results" / "local" / "metrics.json"
    if not path.exists():
        return True
    m = json.loads(path.read_text())
    cur.execute("SELECT demand_index, flag_agrees FROM local_days ORDER BY day")
    days = cur.fetchall()
    idx = m["demand"]["recovered_demand"]["daily_index"]
    ok_days = len(days) == len(idx) and all(abs(a - b) < 1e-12 for (a, _), b in zip(days, idx, strict=True))
    ok_flag = sum(f for _, f in days) == m["flag_vs_official"]["n_agree"]
    cur.execute("SELECT city, daily_score, weekly_score FROM city_match")
    got = {c: (d, w) for c, d, w in cur.fetchall()}
    ci = m["city0_inference"]
    ref = {r["city"]: r["score"] for r in ci["daily"]["ranking"]}
    refw = {r["city"]: r["score"] for r in ci["weekly"]["ranking"]}
    ok_city = got.keys() == ref.keys() and all(abs(got[c][0] - ref[c]) < 1e-12 and abs(got[c][1] - refw[c]) < 1e-12 for c in ref)
    return ok_days and ok_flag and ok_city
