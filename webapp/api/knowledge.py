"""The agent's background notes (webapp/api/knowledge/*.md), indexed by the topic table in 00_index.md.

Each app's assistant reads only its own topics: the Indonesia app's two, and the demo's all the others.
"""

from __future__ import annotations

import re
from pathlib import Path

DIR = Path(__file__).parent / "knowledge"
_ROW = re.compile(r"^\|\s*`(?P<topic>\w+)`\s*\|\s*(?P<file>[\w.-]+\.md)\s*\|", re.MULTILINE)

FILES: dict[str, str] = {m["topic"]: m["file"] for m in _ROW.finditer((DIR / "00_index.md").read_text())}
TOPICS = tuple(FILES)
INDO_TOPICS = ("indonesia", "ordering_method")
DEMO_TOPICS = tuple(t for t in TOPICS if t not in INDO_TOPICS)
APP_TOPICS: dict[str, tuple[str, ...]] = {"demo": DEMO_TOPICS, "indo": INDO_TOPICS}


def read(topic: str, app: str | None = None) -> str:
    """The markdown of one topic (of one app's topics when ``app`` is given). Raises ValueError for an unknown topic."""
    allowed = TOPICS if app is None else APP_TOPICS[app]
    if topic not in allowed:
        raise ValueError(f"Unknown topic {topic!r}. Topics: {', '.join(allowed)}.")
    return (DIR / FILES[topic]).read_text()
