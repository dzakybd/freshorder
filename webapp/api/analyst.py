"""The agent chat's entry point, kept light: the LLM stack (api.agent, ~70 MB) is imported only on a cache miss.

The site has two apps with one assistant each ("demo": the ordering console on the China data, "indo": the Indonesia
market analysis). Their answers never mix: every cache key starts with the app. Two kinds of answer are kept on disk, in one
file keyed by the model, the agent's code, the knowledge base and the loaded results (any change drops the lot):

- STARTERS, every question an app's viewer can send without typing (webapp/viewer/src/questions.ts must list the same
  ones; tests/test_api.py checks it). They are never evicted, and ``python -m api.analyst warm`` answers the missing ones.
- Free-typed single-turn questions, matched after normalise(), at most CACHE_MAX of them, least recently used out first.

Multi-turn conversations always go to the model: their answer depends on the earlier turns.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import logging
import os
import re
import sys
import threading
import time
from collections import OrderedDict
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

log = logging.getLogger("freshorder.app")
DEFAULT_MODEL = "gemini-3.5-flash"
SUGGESTIONS = (  # the agent panel's welcome chips
    "Which items are we losing sales on?",
    "Why do we order 22 packs of S18 · SKU 300 · cat 20/50?",
    "How much waste would we save across 4 stores?",
    "What should store S18 order tomorrow?",
    "Is the new ordering rule really better than what stores do today?",
)
STORE_LABELS = ("S18", "S182", "S235", "S263")
STORE_QUESTION = "What should store {store} order tomorrow, and why?"  # the store view's "Ask the assistant" prefill
CONTEXT_QUESTIONS = ("Do weekends or promotions move demand more?", "Does weather help the order?")  # "What moves demand" chips
LOCAL_QUESTIONS = ("Which dates does the holiday flag get wrong?", "Which city is this data from?")  # "Calendar & city" chips
INDONESIA_QUESTIONS = (  # the Indonesia app's welcome chips; every page offers some of them
    "What would fresh ordering look like in Indonesia?",
    "How would Ramadan and Lebaran change the orders?",
    "How should orders react when chili prices jump before Lebaran?",
    "What would a first pilot in Indonesia look like?",
)
INDONESIA_PAGE_QUESTIONS = (  # chips of single Indonesia pages (prices, pilot, simulation)
    "Why do chili prices jump before Lebaran?",
    "How big is the first pilot and how is it measured?",
    "Which ordering rule does best for chicken in the simulation?",
)
APPS = ("demo", "indo")
STARTERS: dict[str, tuple[str, ...]] = {
    "demo": (
        *SUGGESTIONS,
        *(STORE_QUESTION.format(store=s) for s in STORE_LABELS),
        *CONTEXT_QUESTIONS,
        *LOCAL_QUESTIONS,
    ),
    "indo": (*INDONESIA_QUESTIONS, *INDONESIA_PAGE_QUESTIONS),
}
ALL_STARTERS = tuple((app, q) for app in APPS for q in STARTERS[app])
CACHE_MAX = 500  # free-typed answers kept; the STARTERS are extra and never evicted
CACHE_VERSION = 3  # 3: keys start with the app
APP = Path(__file__).parent
_lock = threading.Lock()
_cache: OrderedDict[str, dict] = OrderedDict()  # "<app>:<normalised question>" -> response body, least recently used first
_fingerprint: str | None = None
_seen_mtime: int | None = None  # the cache file as last read or written by this process


def model_name() -> str:
    if os.environ.get("LLM_PROVIDER", "google") == "openrouter":
        return os.environ.get("AGENT_OPENROUTER_MODEL", f"google/{DEFAULT_MODEL}")
    return os.environ.get("GEMINI_MODEL", DEFAULT_MODEL)


def llm_configured() -> bool:
    if os.environ.get("LLM_PROVIDER", "google") == "openrouter":
        return bool(os.environ.get("OPENROUTER_API_KEY"))
    return bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))


def cache_path() -> Path:
    return Path(os.environ.get("ANALYST_CACHE", ".cache/agent_starters.json"))


def fingerprint() -> str:
    """What a cached answer depends on: model, prompt and tools, knowledge base and the loaded results (run_metrics hashes)."""
    from api import db

    h = hashlib.sha256(model_name().encode())
    for p in [
        APP / "agent.py",
        APP / "tools.py",
        APP / "collector.py",
        APP / "results.py",
        *sorted((APP / "knowledge").glob("*.md")),
    ]:
        h.update(p.read_bytes())
    rows = db.query("SELECT step, sha256 FROM run_metrics ORDER BY step")
    rows += db.query("SELECT count(*)::int AS n, coalesce(sum(order_units::float8), 0) AS u FROM orders")
    h.update(json.dumps(rows, sort_keys=True, default=str).encode())
    return h.hexdigest()


def normalise(question: str) -> str:
    """The cache key: lower case, runs of whitespace collapsed, punctuation and spaces stripped from both ends."""
    return re.sub(r"^[\W_]+|[\W_]+$", "", re.sub(r"\s+", " ", question.lower()))


def cache_key(app: str, question: str) -> str:
    return f"{app}:{normalise(question)}"


PINNED = frozenset(cache_key(app, q) for app, q in ALL_STARTERS)


def _single_key(messages: list[dict], app: str) -> str | None:
    """The cache key of a single-turn user question; None for a conversation (its answer depends on earlier turns)."""
    if len(messages) == 1 and messages[0].get("role") == "user" and (q := normalise(messages[0]["content"])):
        return f"{app}:{q}"
    return None


def _evict() -> None:
    free = [k for k in _cache if k not in PINNED]
    for k in free[: max(0, len(free) - CACHE_MAX)]:
        del _cache[k]


def _read_disk() -> dict | None:
    """The answers on disk, or None when the file is missing, unreadable or was written for something else."""
    try:
        saved = json.loads(cache_path().read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(saved, dict) or saved.get("version") != CACHE_VERSION or saved.get("fingerprint") != _fingerprint:
        return None
    answers = saved.get("answers")
    return answers if isinstance(answers, dict) else None


def _sync() -> None:
    """Take in answers another process (``python -m api.analyst warm``) wrote since this one last looked. Caller holds _lock."""
    global _seen_mtime
    try:
        mtime = cache_path().stat().st_mtime_ns
    except OSError:
        return
    if mtime == _seen_mtime:
        return
    _seen_mtime = mtime
    for k, v in (_read_disk() or {}).items():
        if k not in _cache and isinstance(v, dict):
            _cache[k] = v
    _evict()


def _load() -> None:
    """Read the fingerprint once, then take in the disk cache (empty when anything it depends on changed). Caller holds _lock."""
    global _fingerprint
    if _fingerprint is None:
        try:
            _fingerprint = fingerprint()
        except Exception:  # database unreachable: no cache this time, try again on the next call
            log.warning("agent cache unavailable: cannot read the loaded results")
            return
    _sync()


def _save() -> None:
    """Write the cache file. Caller holds _lock and has just called _load(), which took in what other processes wrote."""
    global _seen_mtime
    if _fingerprint is None:
        return
    path = cache_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"version": CACHE_VERSION, "fingerprint": _fingerprint, "answers": _cache}))
    tmp.replace(path)
    _seen_mtime = path.stat().st_mtime_ns


def _lookup(key: str) -> dict | None:
    with _lock:
        _load()
        if key not in _cache:
            return None
        _cache.move_to_end(key)
        return {**_cache[key], "cached": True}


def cached_answer(messages: list[dict], app: str = "demo") -> dict | None:
    """The cached response (marked ``cached: true``) for a single-turn question, else None. Never calls the model."""
    key = _single_key(messages, app)
    return _lookup(key) if key else None


def run_chat(messages: list[dict], app: str = "demo") -> dict:
    """Run one chat turn of one app's agent and return the API response body. A cached single-turn question costs no LLM call."""
    key = _single_key(messages, app)
    if key and (hit := _lookup(key)) is not None:
        return hit
    from api import agent

    out = agent.run(messages, app)
    if key and not out["answer"].startswith("I could not"):
        with _lock:
            _load()
            if _fingerprint is not None:  # without it the answer could not be tied to the results it came from
                _cache[key] = out
                _cache.move_to_end(key)
                _evict()
                _save()
    return out


@contextmanager
def _one_warmer() -> Iterator[bool]:
    """True for the one process that may warm the cache now (a file lock), False when another already is."""
    path = cache_path().with_suffix(".lock")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            yield False
            return
        yield True


def missing() -> list[tuple[str, str]]:
    """The STARTERS, as (app, question), with no cached answer yet."""
    with _lock:
        _load()
        if _fingerprint is None:
            return list(ALL_STARTERS)
        _sync()
        return [(app, q) for app, q in ALL_STARTERS if cache_key(app, q) not in _cache]


def warm(pause: float | None = None) -> int:
    """Answer the STARTERS not cached yet and return how many it added.

    Calls the agent directly, so it bypasses the HTTP rate limit and daily cap; ``pause`` seconds (AGENT_WARM_PAUSE, default 12,
    about 5 questions a minute, under AGENT_RATE's 6) between live calls keep it within the provider's quota. Stops at the first
    failure: a quota or credit error would repeat for all. Only one process warms at a time.
    """
    pause = float(os.environ.get("AGENT_WARM_PAUSE", "12")) if pause is None else pause
    added = 0
    with _one_warmer() as mine:
        if not mine:
            log.info("another process is already warming the agent cache")
            return 0
        for app, q in ALL_STARTERS:
            if (app, q) not in missing():
                continue
            try:
                run_chat([{"role": "user", "content": q}], app)
            except Exception:
                log.exception("warming the agent cache failed for %s %r; not trying the rest", app, q)
                break
            added += 1
            time.sleep(pause)
    return added


def cli(argv: list[str]) -> int:
    """``python -m api.analyst warm``: fill the answer cache (run from the repo root; reads .env like the API does)."""
    if argv != ["warm"]:
        print("usage: python -m api.analyst warm", file=sys.stderr)
        return 2
    from dotenv import load_dotenv

    load_dotenv()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    if not llm_configured():
        print("no LLM key configured: nothing to warm")
        return 0
    todo = missing()
    added = warm()
    left = missing()
    total = len(ALL_STARTERS)
    print(f"agent cache: {total - len(todo)} cached before, {added} added, {len(left)} still missing of {total}")
    return 1 if left else 0


if __name__ == "__main__":
    from api.analyst import cli as _cli  # the one module instance the agent imports, not this __main__ copy

    raise SystemExit(_cli(sys.argv[1:]))
