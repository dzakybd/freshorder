"""Database explorer for the viewer's Database tab: the schema with its keys, paged table rows, a SQL dump and the
connection details that show the data really lives in Postgres.

Table and column names never come from the request as SQL: a request names a table, and it must be one of ``TABLES``;
sort and filter columns must be columns of that table (read from the catalogue). Values are always bound parameters.
"""

from __future__ import annotations

import json
import math
import os
import re
import time
from collections.abc import Iterator
from datetime import date, datetime
from decimal import Decimal

from fastapi.encoders import jsonable_encoder
from sqlalchemy import text
from sqlalchemy.engine import make_url

from api import db

# Shown in this order (parents before children, which is also the dump order). Descriptions are what a reader needs
# to know before opening the table.
TABLES = {
    "stores": "The client's 4 stores (public FreshRetailNet-50K, city 0).",
    "series": "One row per store x SKU: category ids, label, mean sales and recovered demand, demand class, stockout share.",
    "series_days": "Daily sales, recovered demand, stockout hours and the 24 hourly values per series.",
    "forecasts": "Quantile forecasts (19 levels) per series, origin, model and horizon, with the recovered-demand target.",
    "orders": "Recommended order per series and decision day, with everything needed to explain it.",
    "policies": "The ordering policies compared in the replay.",
    "replay_days": "Day-by-day replay ledger: delivered, sold, wasted, lost, recovered demand and stock per policy and series.",
    "replay_summary": "Replay KPIs per policy, for all stores and per store.",
    "sensitivity": "Replay KPIs when one assumption changes, and over the margin x shelf-life grid.",
    "frontier": "Waste vs fill rate as the service level is swept, shelf life 3.",
    "stock_modes": "SYNTHETIC: replay KPIs when the book stock drifts, per stock-estimation mode.",
    "stock_trace": "SYNTHETIC: true, book, filtered and counted stock per series and day.",
    "pilot_readout": "SIMULATED pilot vs control difference-in-differences readout.",
    "context_effects": "What moves demand: weekday, holiday, weather and promotion effects vs each item's baseline, 95% CIs.",
    "local_days": "Per day: the official 2024 China calendar vs the dataset's holiday_flag, and demand vs normal weekdays.",
    "city_weather": "Daily weather of city 0 (dataset) and of 19 candidate cities (Open-Meteo archive, CC BY 4.0).",
    "city_match": "How well each candidate city's weather matches city 0, daily and weekly, with bootstrap first-place shares.",
    "run_metrics": "Every results/*/metrics.json, verbatim, for provenance.",
}
PAGE_SIZES = (10, 25, 50, 100, 200)
MAX_PAGE_SIZE = 200
_FK = re.compile(r"FOREIGN KEY \((?P<col>\w+)\) REFERENCES (?P<ref>\w+)\((?P<ref_col>\w+)\)")
_PK = re.compile(r"PRIMARY KEY \((?P<cols>[\w, \"]+)\)")
EXPORT_CHUNK = 5000


def _columns() -> dict[str, list[dict]]:
    # Array types are shown as e.g. float4[] (the element type's internal name), scalars with format_type.
    rows = db.query(
        "SELECT c.relname AS tbl, a.attname AS name, "
        "CASE WHEN ty.typcategory = 'A' THEN substr(ty.typname, 2) || '[]' ELSE format_type(a.atttypid, a.atttypmod) END "
        "AS type, a.attnotnull AS not_null "
        "FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace "
        "JOIN pg_type ty ON ty.oid = a.atttypid "
        "WHERE n.nspname = 'public' AND c.relname = ANY(:tables) AND a.attnum > 0 AND NOT a.attisdropped "
        "ORDER BY c.relname, a.attnum",
        tables=list(TABLES),
    )
    out: dict[str, list[dict]] = {t: [] for t in TABLES}
    for r in rows:
        out[r["tbl"]].append({"name": r["name"], "type": r["type"], "not_null": r["not_null"]})
    return out


def _constraints() -> list[dict]:
    return db.query(
        "SELECT conrelid::regclass::text AS tbl, conname AS name, contype AS kind, pg_get_constraintdef(oid) AS def "
        "FROM pg_constraint WHERE conrelid::regclass::text = ANY(:tables) "
        "ORDER BY conrelid::regclass::text, contype DESC, conname",
        tables=list(TABLES),
    )


def _primary_key(constraints: list[dict], table: str) -> list[str]:
    for c in constraints:
        if c["tbl"] == table and c["kind"] == "p" and (m := _PK.search(c["def"])):
            return m["cols"].replace(" ", "").replace('"', "").split(",")
    return []


def schema() -> list[dict]:
    """Tables in display order: description, row count, columns with types, primary key and foreign-key links."""
    columns, constraints = _columns(), _constraints()
    out = []
    for table, description in TABLES.items():
        cols = columns[table]
        links = [
            {"column": m["col"], "ref_table": m["ref"], "ref_column": m["ref_col"], "enforced": True}
            for c in constraints
            if c["tbl"] == table and (m := _FK.search(c["def"]))
        ]
        rows = db.query(f"SELECT count(*)::int AS n FROM {table}")[0]["n"]  # name from the TABLES constant
        out.append(
            {
                "table": table,
                "description": description,
                "rows": rows,
                "primary_key": _primary_key(constraints, table),
                "links": links,
                "columns": [{"name": c["name"], "type": c["type"]} for c in cols],
            }
        )
    return out


def _table_columns(table: str) -> list[dict]:
    if table not in TABLES:
        raise ValueError(f"Unknown table {table!r}. Tables: {', '.join(TABLES)}.")
    return _columns()[table]


def page(table: str, page: int = 1, size: int = 25, sort: str | None = None, desc: bool = False, column: str | None = None,
         value: str | None = None) -> dict:  # fmt: skip
    """One page of a table, in column order. ``column`` = ``value`` filters on one column (compared as text)."""
    cols = _table_columns(table)
    names = [c["name"] for c in cols]
    if not 1 <= size <= MAX_PAGE_SIZE:
        raise ValueError(f"Page size must be between 1 and {MAX_PAGE_SIZE}.")
    for name in (sort, column):
        if name is not None and name not in names:
            raise ValueError(f"{table} has no sortable or filterable column {name!r}.")
    pk = _primary_key(_constraints(), table)
    order = [sort] if sort else pk or [names[0]]
    order_sql = ", ".join(f'"{o}" {"DESC" if desc and o == sort else "ASC"} NULLS LAST' for o in order)
    where, params = "", {}
    if column is not None:
        where, params = f'WHERE "{column}"::text = :value', {"value": value or ""}
    total = db.query(f"SELECT count(*)::int AS n FROM {table} {where}", **params)[0]["n"]
    pages = max(1, math.ceil(total / size))
    page = min(max(1, page), pages)
    shown = ", ".join(f'"{n}"' for n in names)
    started = time.perf_counter()
    rows = db.query(
        f"SELECT {shown} FROM {table} {where} ORDER BY {order_sql} LIMIT :limit OFFSET :offset",
        **params, limit=size, offset=(page - 1) * size,
    )  # fmt: skip
    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
    return {
        "table": table,
        "columns": [{"name": c["name"], "type": c["type"]} for c in cols],
        "rows": jsonable_encoder([[r[n] for n in names] for r in rows]),
        "total": total,
        "page": page,
        "pages": pages,
        "size": size,
        "sort": sort,
        "desc": desc,
        "elapsed_ms": elapsed_ms,
    }


# SQL dump


def _array(v: list) -> str:
    parts = []
    for x in v:
        if x is None:
            parts.append("NULL")
        elif isinstance(x, list):
            parts.append(_array(x)[1:-1])  # nested: '{...}' without the quotes
        elif isinstance(x, bool):
            parts.append("t" if x else "f")
        elif isinstance(x, float) and not math.isfinite(x):
            parts.append(f'"{x}"')
        elif isinstance(x, int | float | Decimal):
            parts.append(repr(x) if isinstance(x, float) else str(x))
        else:
            parts.append('"' + str(x).replace("\\", "\\\\").replace('"', '\\"').replace("'", "''") + '"')
    return "'{" + ",".join(parts) + "}'"


def _literal(v, type_: str = "") -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, int | Decimal):
        return str(v)
    if isinstance(v, float):
        return f"'{v}'::float8" if not math.isfinite(v) else repr(v)
    if isinstance(v, list) and type_.endswith("[]"):
        return _array(v)
    if isinstance(v, dict | list):
        return "'" + json.dumps(v, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    if isinstance(v, datetime | date):
        return f"'{v.isoformat()}'"
    return "'" + str(v).replace("'", "''") + "'"


def _values(row, types: list[str]) -> str:
    return ", ".join(_literal(v, ty) for v, ty in zip(row, types, strict=True))


def export_sql(table: str | None = None) -> Iterator[str]:
    """A self-contained SQL file, streamed: CREATE TABLE with the live constraints and indexes, then one INSERT per row.
    ``table=None`` dumps every table, parents before children. Validation happens before the first chunk is yielded."""
    tables = list(TABLES) if table is None else [table]
    for t in tables:
        _table_columns(t)
    columns, constraints = _columns(), _constraints()
    indexes = db.query(
        "SELECT tablename AS tbl, indexdef AS def FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY(:tables) "
        "AND indexname NOT IN (SELECT conname FROM pg_constraint) ORDER BY tablename, indexname",
        tables=tables,
    )
    head = [
        "-- freshorder: Fresh Ordering Console (https://freshorder.dzaky.ai.id)",
        "-- Public data: FreshRetailNet-50K (Dingdong-Inc, CC BY 4.0), city 0, 4 stores; presented as the client's extract.",
        f"-- Postgres dump of {', '.join(tables)}, exported {datetime.now().astimezone():%Y-%m-%d %H:%M %Z}.",
        '-- Load with: psql "$DATABASE_URL" -f this_file.sql',
        "",
        "BEGIN;",
        "",
    ]
    return _stream(tables, columns, constraints, indexes, head)


def _stream(tables, columns, constraints, indexes, head) -> Iterator[str]:
    yield "\n".join(head) + "\n"
    for t in tables:
        cols = columns[t]
        defs = [f'    "{c["name"]}" {c["type"]}{" NOT NULL" if c["not_null"] else ""}' for c in cols]
        defs += [f'    CONSTRAINT "{c["name"]}" {c["def"]}' for c in constraints if c["tbl"] == t and c["kind"] in "pfc"]
        out = [f"-- {TABLES[t]}", f"CREATE TABLE IF NOT EXISTS {t} (", ",\n".join(defs), ");"]
        out += [f"{i['def'].replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS', 1)};" for i in indexes if i["tbl"] == t]
        out.append("")
        yield "\n".join(out) + "\n"
        names = ", ".join(f'"{c["name"]}"' for c in cols)
        types = [c["type"] for c in cols]
        with db.reader().connect() as conn:
            res = conn.execution_options(stream_results=True, yield_per=EXPORT_CHUNK).execute(
                text(f"SELECT {names} FROM {t}")  # names from the catalogue, table from TABLES
            )
            for chunk in res.partitions():
                lines = [f"INSERT INTO {t} ({names}) VALUES ({_values(r, types)});" for r in chunk]
                yield "\n".join(lines) + "\n"
        yield "\n"
    yield "COMMIT;\n"


# Connection


def _url():
    return make_url(os.environ["READER_DATABASE_URL"])


def connection() -> dict:
    """Server version and the read-only connection URI with the password masked (the full URI needs the access code)."""
    v = db.query("SELECT version() AS pg")[0]
    url = _url()
    return {
        "postgres": v["pg"].split(" on ")[0],
        "host": url.host,
        "port": url.port or 5432,
        "database": url.database,
        "user": url.username,
        "uri_masked": url.set(drivername="postgresql", password="PASSWORD")
        .render_as_string(hide_password=False)
        .replace("PASSWORD", "••••••••"),
    }


def full_uri() -> str:
    url = _url()
    return url.set(drivername="postgresql").render_as_string(hide_password=False)
