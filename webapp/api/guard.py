"""SQL guard for the agent's free-form ``readonly_sql`` tool: one SELECT, allow-listed relations, capped rows.

This is defence in depth. The real boundary is the ``fresh_reader`` role (SELECT only, read-only transactions, 5 s timeout).
"""

from __future__ import annotations

import sqlglot
from sqlglot import exp

# The 18 tables of pipeline/sql/schema.sql, the same set fresh_reader may SELECT.
ALLOWED_TABLES = {
    *("stores", "series", "series_days", "forecasts", "orders", "policies", "replay_days", "replay_summary"),
    *("sensitivity", "frontier", "stock_modes", "stock_trace", "pilot_readout", "run_metrics"),
    *("context_effects", "local_days", "city_weather", "city_match"),
}
MAX_ROWS = 200
MAX_SQL_CHARS = 4000
BANNED_FUNCTION_PREFIXES = (
    *("pg_", "lo_", "dblink", "set_config", "current_setting", "query_to_xml", "txid_", "ts_debug"),
    *("repeat", "lpad", "rpad", "pad", "array_fill"),  # builders that can return a huge cell within the statement timeout
)


class SqlRejected(ValueError):
    """The query is not a single safe SELECT over the allow-listed relations."""


def guard_sql(sql: str, max_rows: int = MAX_ROWS) -> str:
    """Return the query to execute (with a LIMIT of at most ``max_rows``) or raise :class:`SqlRejected`."""
    if len(sql) > MAX_SQL_CHARS:
        raise SqlRejected(f"The query is longer than {MAX_SQL_CHARS} characters; simplify it.")
    try:
        statements = [s for s in sqlglot.parse(sql, read="postgres") if s is not None]
    except sqlglot.errors.ParseError as e:
        raise SqlRejected(f"Could not parse the SQL: {str(e)[:120]}") from e
    if len(statements) != 1:
        raise SqlRejected("Send exactly one SELECT statement.")
    tree = statements[0]
    if not isinstance(tree, exp.Select):
        raise SqlRejected("Only SELECT queries are allowed.")
    forbidden = (exp.Into, exp.Lock, exp.Command, exp.Insert, exp.Update, exp.Delete, exp.Drop, exp.Create, exp.Alter)
    if tree.find(*forbidden):
        raise SqlRejected("Only plain SELECT queries are allowed (no INTO, locking or DDL/DML).")
    ctes = {c.alias_or_name.lower() for c in tree.find_all(exp.CTE)}
    for t in tree.find_all(exp.Table):
        name = t.name.lower()
        if t.db or t.catalog or (name not in ALLOWED_TABLES and name not in ctes):
            raise SqlRejected(f"Relation '{t.sql()}' is not allowed. Use only: {', '.join(sorted(ALLOWED_TABLES))}.")
    for f in tree.find_all(exp.Func):
        name = (f.sql_name() if not isinstance(f, exp.Anonymous) else str(f.name)).lower()
        if name.startswith(BANNED_FUNCTION_PREFIXES):
            raise SqlRejected(f"Function '{name}' is not allowed.")
    limit = tree.args.get("limit")
    current = None
    if limit is not None and isinstance(limit.expression, exp.Literal) and limit.expression.is_int:
        current = int(limit.expression.name)
    if current is None or current > max_rows:
        tree = tree.limit(max_rows)
    return tree.sql(dialect="postgres")
