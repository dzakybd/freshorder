"""Per-request collector for what the UI should render (tab navigation, charts, tables).

A contextvar holds one Collector per chat request, so concurrent requests never share state. Tools append to it and
the endpoint returns it next to the answer text. Inputs are validated here because they come from the model.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass, field

MAX_POINTS, MAX_ROWS, MAX_ITEMS = 200, 100, 6
# The viewer's pages per app (webapp/viewer/src/router.ts DEMO_ROUTES, INDO_ROUTES) and policy ids (PolicyId).
DEMO_TABS = ("overview", "audit", "forecast", "orders", "replay", "stock", "context", "local", "database", "downloads", "report")
INDO_TABS = ("overview", "market", "calendar", "prices", "simulation", "pilot", "sources")
TABS = {"demo": DEMO_TABS, "indo": INDO_TABS}
POLICIES = ("a", "a2", "b", "c1", "c0", "c", "d", "o", "a_matched", "b_matched")


@dataclass
class Collector:
    app: str = "demo"
    actions: list[dict] = field(default_factory=list)
    charts: list[dict] = field(default_factory=list)
    tables: list[dict] = field(default_factory=list)

    def add_action(self, type: str = "navigate", tab: str | None = None, series_id=None, policy=None, store_id=None) -> dict:
        """One ``navigate`` action: the viewer maps it to ``/<app>/<tab>?series=<id>&policy=<p>&store=<id>``."""
        if len(self.actions) >= MAX_ITEMS:
            raise ValueError("Too many UI actions in one answer.")
        if type != "navigate":
            raise ValueError("type must be 'navigate'.")
        if tab not in TABS[self.app]:
            raise ValueError(f"tab must be one of {', '.join(TABS[self.app])}.")
        if self.app != "demo" and (series_id is not None or policy is not None or store_id is not None):
            raise ValueError("series_id, policy and store_id only apply to the ordering demo.")
        if policy is not None and policy not in POLICIES:
            raise ValueError(f"policy must be one of {', '.join(POLICIES)}.")
        action = {
            "type": type,
            "app": self.app,
            "tab": tab,
            "series_id": None if series_id is None else int(series_id),
            "policy": policy,
            "store_id": None if store_id is None else int(store_id),
        }
        self.actions.append(action)
        return action

    def add_chart(self, type: str, title: str, x: list, series: list[dict]) -> dict:
        if type not in ("bar", "line"):
            raise ValueError("chart type must be 'bar' or 'line'.")
        if len(self.charts) >= MAX_ITEMS or not x or not series:
            raise ValueError("A chart needs x values and at least one series (at most 6 charts per answer).")
        x = list(x)[:MAX_POINTS]
        out = []
        for s in series:
            y = [None if v is None else float(v) for v in list(s["y"])[: len(x)]]
            if len(y) != len(x):
                raise ValueError(f"Series '{s['name']}' has {len(y)} values but x has {len(x)}.")
            out.append({"name": str(s["name"]), "y": y})
        chart = {"type": type, "title": str(title), "x": x, "series": out}
        self.charts.append(chart)
        return chart

    def add_table(self, title: str, columns: list[str], rows: list[list]) -> dict:
        if len(self.tables) >= MAX_ITEMS or not columns:
            raise ValueError("A table needs columns (at most 6 tables per answer).")
        if any(len(r) != len(columns) for r in rows):
            raise ValueError("Every row must have one value per column.")
        table = {"title": str(title), "columns": [str(c) for c in columns], "rows": [list(r) for r in rows[:MAX_ROWS]]}
        self.tables.append(table)
        return table


_current: ContextVar[Collector | None] = ContextVar("fo_collector", default=None)


def start(app: str = "demo") -> Collector:
    c = Collector(app)
    _current.set(c)
    return c


def current() -> Collector:
    c = _current.get()
    if c is None:
        raise RuntimeError("No active request collector")
    return c
