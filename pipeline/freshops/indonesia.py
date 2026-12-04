"""Build webapp/data/indonesia.json, the data behind the console's Indonesia page.

    uv run --extra pipeline python -m freshops.indonesia      # or: freshops indonesia

Inputs (every one optional: a section whose input is missing is written as ``pending`` and the page shows "evidence pending"):

* ``context/indonesia/facts.json``  {"accessed": ..., "facts": [{id, label, value, unit, year, source, url, quote, status, note}]}
* ``context/indonesia/calendar_id.csv`` date_start, date_end, event, type, source
* ``context/indonesia/prices/*.csv``    date, commodity, region, price_idr_per_kg, source
* ``context/indonesia_sim/``            sim_id_metrics.json and price_brief_metrics.json: the simulation outputs, copied unchanged

Only facts with status ``verified`` or ``changed`` and a source link are written, so everything the page prints has a source.
The market blocks are found by a fact's id: name a fact exactly like a slot in SLOTS (``grocery_total``, ``stores_supermarket``,
...) or give it an id or label the slot's pattern matches; ``slots`` in the output says which fact filled which slot and
``unfilled`` lists the rest. Nothing here is Indonesian sales data: the simulation replays assumed demand on real dates and
prices.
"""

from __future__ import annotations

import csv
import json
import re
import statistics
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse

FACTS_DIR = Path("context/indonesia")
SIM_DIR = Path("context/indonesia_sim")
OUT = Path("webapp/data/indonesia.json")
KNOWLEDGE = Path("webapp/api/knowledge/10_indonesia.md")

RENDERED = ("verified", "changed")
NATIONAL = re.compile(r"^(nasional|national|indonesia|rata-?rata|average)\b", re.I)
MIN_REGIONS = 3  # a regional spread needs at least this many regions on the day

# Slot -> pattern, tried on a fact's id and then its label (the id's "_" and "-" read as spaces). A slot first takes a fact whose
# id is the slot name or one of SLOT_IDS; a pattern only fills a slot that is still empty and never takes a non-numeric fact.
SLOTS: dict[str, str] = {
    "fresh_market": r"fresh.*(market|retail|sales|size)",
    "grocery_total": r"grocery.*(retail|sales|market|total|size)|(retail|market).*(grocery|total|size)",
    "traditional_share": r"tradition.*(share|channel|pct|percent|sales)|(share|channel).*tradition",
    "modern_grocery": r"modern.*(grocery|sales|market|value|channel)",
    "stores_modern_total": r"modern.*(outlets|stores)",
    "stores_super_hyper": r"super.?hyper|supermarkets? and hypermarkets",
    "stores_minimarket": r"mini.?market|convenience",
    "stores_hypermarket": r"hyper.?market",
    "stores_supermarket": r"super.?market",
    "chains_reachable": r"(reachable|named|target|addressable).*(chain|store)|(chain|store).*(reachable|named|target)",
    "fresh_share_alfamidi": r"alfamidi.*fresh",
    "fresh_share_mppa": r"mppa.*fresh",
    "fresh_share_premium": r"fresh.*premium|premium.*fresh",
    "runup_chili": r"runup.*chili.*national|chili.*run.?up",
    "runup_chicken": r"runup.*chicken|chicken.*run.?up",
    "runup_shallot": r"runup.*shallot|shallot.*run.?up",
    "runup_egg": r"runup.*egg|egg.*run.?up",
}
SLOT_IDS: dict[str, tuple[str, ...]] = {
    "grocery_total": ("grocery-retail-2025",),
    "traditional_share": ("traditional-share-2025",),
    "modern_grocery": ("modern-grocery-2025",),
    "stores_modern_total": ("modern-outlets-2024",),
    "stores_super_hyper": ("super-hyper-outlets-2024",),
    "stores_minimarket": ("convenience-outlets-2024",),
    "stores_supermarket": ("supermarket-outlets-2024",),
    "stores_hypermarket": ("hypermarket-outlets-2024",),
    "chains_reachable": ("named-chain-supermarkets",),
    "fresh_share_alfamidi": ("alfamidi-fresh-share",),
    "fresh_share_mppa": ("mppa-fresh-share-2021",),
    "fresh_share_premium": ("fresh-share-premium",),
    "runup_chili": ("lebaran-runup-chili-national",),
    "runup_chicken": ("lebaran-runup-chicken-national",),
    "runup_shallot": ("lebaran-runup-shallot-national",),
    "runup_egg": ("lebaran-runup-egg-national",),
}
# Slots whose fact is a text list of "year value" pairs, not a number.
TEXT_SLOTS = ("runup_chili", "runup_chicken", "runup_shallot", "runup_egg")

# Calendar kinds, first match wins, tried on the event's name up to the first ":" or "(" (the rest is a note). "cuti" is
# tried before "lebaran" so "Cuti bersama Idul Fitri" stays a joint-leave day. The csv's `type` decides school holidays.
KINDS: tuple[tuple[str, str], ...] = (
    ("thr", r"\bthr\b|holiday allowance"),
    ("cuti", r"cuti|joint leave|collective leave"),
    ("lebaran", r"idul ?fitri|idulfitri|lebaran|eid al-?fitr"),
    ("mudik", r"mudik|exodus|homecoming"),
    ("adha", r"idul ?adha|iduladha|eid al-?adha"),
    ("ramadan", r"ramadan|ramadhan|puasa|fasting"),
    ("imlek", r"imlek|chinese new year|lunar new year"),
    (
        "holiday",
        r"saka|nyepi|muharam|islam|isra|maulid|waisak|paskah|wafat|kenaikan|kebangkitan|ascension|good friday|easter"
        r"|pancasila|kemerdekaan|proklamasi|independence|buruh|labou?r",
    ),
    ("christmas", r"natal|christmas|kelahiran yesus|tahun baru|new year"),
    ("school", r"school|sekolah|semester"),
    ("payday", r"payday|gajian|salary"),
)
HOLIDAY_TYPES = ("national", "religious", "holiday", "libur")
CAL_START, CAL_END = "2025-01-01", "2027-12-31"  # the page covers these three years

SIM_POLICIES = {"P1": "Last week's sales", "P2": "Fixed 95% service", "P3": "Cost-aware", "P4": "Cost-aware, with the calendar"}
SIM_LABELS = {"cabai merah": "Chili", "bawang merah": "Shallot", "telur ayam": "Eggs", "daging ayam": "Chicken"}
PRICE_KEYS = (
    ("chili", r"cabai|chili|chilli"),
    ("shallot", r"bawang merah|shallot"),
    ("egg", r"telur|egg"),
    ("chicken", r"ayam|chicken"),
)
# PIHPS rows of the price brief that match the simulated commodities (used for the regional spread when no price csv exists yet).
SNAPSHOT_ROWS = ("Cabai Merah Keriting", "Bawang Merah Ukuran Sedang", "Telur Ayam Ras Segar", "Daging Ayam Ras Segar")


def _read_json(path: Path, missing: list[str], warnings: list[str]) -> dict | None:
    if not path.is_file():
        missing.append(str(path))
        return None
    try:
        data = json.loads(path.read_text())
    except ValueError as e:
        warnings.append(f"{path}: not valid JSON ({e}); section left pending")
        return None
    return data if isinstance(data, dict) else None


def number(v: object) -> float | None:
    """A number from a fact value: 48158, "48,158" or "73-76" (the middle of a range). None when there is none."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if not isinstance(v, str):
        return None
    nums = [
        float(x.replace(",", "")) for x in re.findall(r"\d[\d,]*\.?\d*", v) if x.replace(",", "").replace(".", "", 1).isdigit()
    ]
    return sum(nums) / len(nums) if nums and len(nums) <= 2 else None


def _iso(s: str) -> str | None:
    try:
        return date.fromisoformat(s.strip()[:10]).isoformat()
    except ValueError:
        return None


# ------------------------------------------------------------------------------------------------------------ facts


def clean_facts(raw: dict | None, warnings: list[str]) -> tuple[list[dict], dict]:
    """The facts the page may print: verified or changed, with a source link. Returns them and a count of what was held back."""
    held = {"not_verified": 0, "no_source": 0}
    out: list[dict] = []
    seen: set[str] = set()
    for f in (raw or {}).get("facts", []):
        if not isinstance(f, dict) or not f.get("id"):
            warnings.append("a fact without an id was skipped")
            continue
        if f.get("status") not in RENDERED:
            held["not_verified"] += 1
            continue
        url = str(f.get("url") or "")
        if not url.startswith(("http://", "https://")):
            held["no_source"] += 1
            continue
        if f["id"] in seen:
            warnings.append(f"duplicate fact id {f['id']}: the first one is kept")
            continue
        seen.add(f["id"])
        out.append(
            {
                "id": f["id"],
                "label": str(f.get("label", f["id"])),
                "value": f.get("value"),
                "value_num": number(f.get("value")),
                "unit": str(f.get("unit") or ""),
                "year": f.get("year"),
                "source": str(f.get("source") or ""),
                "url": url,
                "quote": str(f.get("quote") or ""),
                "status": f["status"],
                "note": str(f.get("note") or ""),
            }
        )
    return out, held


def _year(v: object) -> float:
    m = re.search(r"\d{4}", str(v or ""))
    return float(m[0]) if m else 0.0


def fill_slots(facts: list[dict]) -> dict[str, str]:
    """Slot -> fact id: a known id or the slot's own name first, then the newest numeric fact the slot's pattern matches."""
    by_id = {f["id"]: f for f in facts}
    taken: set[str] = set()
    slots: dict[str, str] = {}
    for slot in SLOTS:
        for fid in (slot, *SLOT_IDS.get(slot, ())):
            if fid in by_id and fid not in taken:
                slots[slot] = fid
                taken.add(fid)
                break
    for slot, pattern in SLOTS.items():
        if slot in slots:
            continue
        rx = re.compile(pattern, re.I)
        text = slot in TEXT_SLOTS
        pool = [f for f in facts if f["id"] not in taken and (text or f["value_num"] is not None)]
        if slot == "stores_supermarket":
            pool = [f for f in pool if not re.search(r"hyper", f["id"] + " " + f["label"], re.I)]
        for field in ("id", "label"):
            hits = [f for f in pool if rx.search(re.sub(r"[_-]", " ", f[field]))]
            hits.sort(key=lambda f: -_year(f["year"]))
            if hits:
                slots[slot] = hits[0]["id"]
                taken.add(hits[0]["id"])
                break
    return slots


def funnel(facts: list[dict], slots: dict[str, str]) -> list[dict]:
    """Modern outlets -> supermarkets and hypermarkets -> named chains, from the facts that exist (a sum is marked derived)."""
    by_id = {f["id"]: f for f in facts}

    def val(slot: str) -> float:
        return by_id[slots[slot]]["value_num"]

    def step(key: str, label: str, total: str, parts: list[str]) -> dict | None:
        if total in slots:
            return {"key": key, "label": label, "value": val(total), "fact_ids": [slots[total]], "derived": False}
        if all(p in slots for p in parts):
            return {
                "key": key,
                "label": label,
                "value": sum(val(p) for p in parts),
                "fact_ids": [slots[p] for p in parts],
                "derived": True,
            }
        return None

    steps = [
        step("modern", "Modern stores", "stores_modern_total", ["stores_minimarket", "stores_supermarket", "stores_hypermarket"]),
        step(
            "fresh_formats", "Supermarkets and hypermarkets", "stores_super_hyper", ["stores_supermarket", "stores_hypermarket"]
        ),
        step("chains", "Named supermarket chains (counted, a lower bound)", "chains_reachable", ["chains_reachable"]),
    ]
    return [s for s in steps if s]


# -------------------------------------------------------------------------------------------------------- calendar


def classify(event: str, kind: str) -> str:
    head = re.split(r"[:(]", event)[0].lower()
    if kind.lower() == "school":
        return "school"
    for name, pattern in KINDS:
        if re.search(pattern, head):
            return name
    if kind.lower() in HOLIDAY_TYPES or "libur" in kind.lower():
        return "holiday"
    return "other"


def read_calendar(path: Path, warnings: list[str]) -> list[dict]:
    events: list[dict] = []
    with path.open(newline="", encoding="utf-8") as f:
        for n, row in enumerate(csv.DictReader(f), start=2):
            start, end = _iso(row.get("date_start") or ""), _iso(row.get("date_end") or row.get("date_start") or "")
            name = (row.get("event") or "").strip()
            if not start or not end or not name or end < start:
                warnings.append(f"{path.name} line {n}: bad dates or empty event, skipped")
                continue
            source = (row.get("source") or "").strip()
            events.append(
                {
                    "start": start,
                    "end": end,
                    "event": name,
                    "type": (row.get("type") or "").strip(),
                    "kind": classify(name, row.get("type") or ""),
                    "source": source,
                    "url": source if source.startswith(("http://", "https://")) else "",
                }
            )
    events = [e for e in events if e["end"] >= CAL_START and e["start"] <= CAL_END]
    events.sort(key=lambda e: (e["start"], e["end"], e["event"]))
    return events


def sim_assumptions(sim: dict | None) -> tuple[float, float]:
    """The central Ramadan multiplier and mudik dip of the simulation, from its `_central_M1.4_dip0.6` summary key."""
    for key in (sim or {}).get("summary", {}):
        m = re.fullmatch(r"_central_M([\d.]+)_dip([\d.]+)", key)
        if m:
            return float(m[1]), float(m[2])
    return 1.4, 0.6


def calendar_block(events: list[dict], sim: dict | None) -> dict:
    """The events plus what the page derives from them: Lebaran by year and the simulation's assumed demand ramp and dip."""

    def first(kind: str, year: int) -> dict | None:
        return next((e for e in events if e["kind"] == kind and e["start"][:4] == str(year)), None)

    mult, dip = sim_assumptions(sim)
    years = sorted({int(e["start"][:4]) for e in events})
    lebaran, assumed = [], []
    for y in years:
        ram, leb = first("ramadan", y), first("lebaran", y)
        leb_day = leb["start"] if leb else (date.fromisoformat(ram["end"]) + timedelta(days=1)).isoformat() if ram else None
        if leb_day:
            lebaran.append({"year": y, "date": leb_day})
        if ram and leb_day:
            d0 = date.fromisoformat(leb_day)
            assumed.append(
                {
                    "year": y,
                    "ramp": {"start": ram["start"], "end": (d0 - timedelta(days=1)).isoformat(), "from": 1.0, "to": mult},
                    "dip": {"start": leb_day, "end": (d0 + timedelta(days=6)).isoformat(), "mult": dip},
                }
            )
    return {
        "events": events,
        "years": years,
        "lebaran": lebaran,
        "demand_assumed": assumed,
        "assumed_note": "Ramp and dip are assumptions of the simulation, not measured.",
    }


# ---------------------------------------------------------------------------------------------------------- prices

# The commodity each headline line and spread uses, per key; `PRICE_KEYS` groups the rest under the same key.
HEADLINE = {
    "chili": ("chili_red_curly", "cabai merah keriting"),
    "shallot": ("shallot_medium", "bawang merah ukuran sedang"),
    "egg": ("egg_broiler", "egg", "telur ayam ras segar"),
    "chicken": ("chicken_broiler", "chicken", "daging ayam ras segar"),
}


def price_key(commodity: str) -> str:
    for key, pattern in PRICE_KEYS:
        if re.search(pattern, commodity, re.I):
            return key
    return re.sub(r"[^a-z0-9]+", "_", commodity.lower()).strip("_")


def norm_region(name: str) -> str:
    """ "JAWA BARAT" and "Jawa Barat" are one region; abbreviations stay upper case."""
    if not name.isupper():
        return name
    return re.sub(r"\b(Dki|Di|Ntt|Ntb)\b", lambda m: m[0].upper(), name.title())


def read_prices(paths: list[Path], warnings: list[str]) -> list[dict]:
    rows: list[dict] = []
    for path in paths:
        with path.open(newline="", encoding="utf-8") as f:
            for n, r in enumerate(csv.DictReader(f), start=2):
                d, region, name = _iso(r.get("date") or ""), (r.get("region") or "").strip(), (r.get("commodity") or "").strip()
                try:
                    price = float(r.get("price_idr_per_kg") or "")
                except ValueError:
                    price = float("nan")
                if not d or not name or not region or not price > 0:
                    warnings.append(f"{path.name} line {n}: bad row, skipped")
                    continue
                rows.append(
                    {
                        "file": path.stem,
                        "date": d,
                        "commodity": name,
                        "region": norm_region(region),
                        "price": price,
                        "source": (r.get("source") or "").strip(),
                    }
                )
    return rows


def _weekly(points: list[tuple[str, float]]) -> list[tuple[str, float]]:
    """The last observation of each ISO week, so a five-year daily series stays a few hundred points."""
    last: dict[tuple[int, int], tuple[str, float]] = {}
    for d, v in sorted(points):
        iso = date.fromisoformat(d).isocalendar()
        last[(iso.year, iso.week)] = (d, v)
    return [last[k] for k in sorted(last)]


def _group(file: str, commodity: str, rs: list[dict]) -> dict:
    """One commodity of one price file: its national (or mean-of-regions) line and its regional spread on the latest full day."""
    per_day: dict[str, list[dict]] = defaultdict(list)
    for r in rs:
        per_day[r["date"]].append(r)
    nat = {
        d: statistics.fmean(x["price"] for x in v if NATIONAL.match(x["region"]))
        for d, v in per_day.items()
        if any(NATIONAL.match(x["region"]) for x in v)
    }
    line = nat or {d: statistics.fmean(x["price"] for x in v) for d, v in per_day.items()}
    regional = {d: [x for x in v if not NATIONAL.match(x["region"])] for d, v in per_day.items()}
    full = [d for d, v in regional.items() if len(v) >= MIN_REGIONS]
    spread = None
    if full:
        d = max(full)
        lo, hi = min(regional[d], key=lambda x: x["price"]), max(regional[d], key=lambda x: x["price"])
        spread = {
            "commodity": commodity,
            "key": price_key(commodity),
            "date": d,
            "n_regions": len(regional[d]),
            "min": round(lo["price"]),
            "min_region": lo["region"],
            "max": round(hi["price"]),
            "max_region": hi["region"],
            "median": round(statistics.median(x["price"] for x in regional[d])),
            "source": rs[0]["source"],
            "basis": "price csv",
        }
    return {
        "file": file,
        "commodity": commodity,
        "key": price_key(commodity),
        "line": line,
        "spread": spread,
        "n_regions": len({r["region"] for r in rs if not NATIONAL.match(r["region"])}),
        "first": min(per_day),
        "last": max(per_day),
        "n_obs": len(rs),
        "basis": "national row" if nat else "mean of regions",
        "source": rs[0]["source"],
    }


def _is_headline(g: dict) -> bool:
    return g["commodity"].lower() in HEADLINE.get(g["key"], ())


def prices_block(rows: list[dict], snapshot: dict | None, ramadans: list[dict]) -> dict | None:
    """Price lines (the best national series of each headline commodity), the regional spread and a summary of every series.

    Several files can hold the same commodity: the line comes from the one with the latest data, the spread from the one that
    covers the most regions (one file never mixes with another). Only weekly points and derived statistics are written.
    """
    by: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in rows:
        by[(r["file"], r["commodity"])].append(r)
    groups = [_group(f, c, rs) for (f, c), rs in sorted(by.items())]
    series, spread = [], []
    for key in HEADLINE:
        cands = [g for g in groups if g["key"] == key and _is_headline(g)]
        if not cands:
            continue
        g = max(cands, key=lambda g: (g["last"], g["n_obs"]))
        pts = _weekly(list(g["line"].items()))
        series.append(
            {
                "commodity": g["commodity"],
                "key": key,
                "dates": [d for d, _ in pts],
                "prices": [round(v) for _, v in pts],
                "n_regions": g["n_regions"],
                "first": g["first"],
                "last": g["last"],
                "n_obs": g["n_obs"],
                "basis": g["basis"],
                "source": g["source"],
            }
        )
        wide = [g["spread"] for g in cands if g["spread"]]
        if wide:
            spread.append(max(wide, key=lambda s: (s["n_regions"], s["date"])))
    if not series and snapshot:
        spread = snapshot_spread(snapshot)
    if not series and not spread:
        return None
    overview = [
        {k: g[k] for k in ("file", "commodity", "key", "n_regions", "first", "last", "n_obs", "basis", "source")} for g in groups
    ]
    sources = sorted({r["source"] for r in rows if r["source"]})
    return {"series": series, "spread": spread, "overview": overview, "sources": sources, "ramadans": ramadans}


def ramadan_history(brief: dict | None, events: list[dict]) -> list[dict]:
    """Ramadan and Lebaran dates by year: the price brief's official list (2021 on), else the calendar csv's own years."""
    used = (brief or {}).get("calendar_used")
    if isinstance(used, dict) and used:
        return [
            {"year": int(y), "start": v["ramadan_start"], "end": v["ramadan_end"], "lebaran": v["lebaran"]}
            for y, v in sorted(used.items())
            if isinstance(v, dict) and {"ramadan_start", "ramadan_end", "lebaran"} <= v.keys()
        ]
    out = []
    for e in events:
        if e["kind"] == "ramadan":
            out.append(
                {
                    "year": int(e["start"][:4]),
                    "start": e["start"],
                    "end": e["end"],
                    "lebaran": (date.fromisoformat(e["end"]) + timedelta(days=1)).isoformat(),
                }
            )
    return out


def snapshot_spread(price_brief: dict) -> list[dict]:
    """Cheapest and dearest province on the PIHPS snapshot of the price brief (two dates only: no time series)."""
    d = price_brief.get("dispersion", {})
    out = []
    for r in d.get("rows", []):
        if r.get("commodity") in SNAPSHOT_ROWS:
            out.append(
                {
                    "commodity": r["commodity"],
                    "key": price_key(r["commodity"]),
                    "date": d.get("date"),
                    "n_regions": r.get("provinces"),
                    "min": r["min"],
                    "min_region": r["min_prov"],
                    "max": r["max"],
                    "max_region": r["max_prov"],
                    "median": r.get("median"),
                    "source": "Bank Indonesia, PIHPS Nasional",
                    "basis": "PIHPS snapshot (price brief)",
                }
            )
    return out


def cost_moves(facts: list[dict], slots: dict[str, str]) -> list[dict]:
    """Lebaran-week price change by year for each commodity, read from the run-up facts ("2021 -17.2%; 2022 -8.7%; ...")."""
    labels = {
        "runup_chili": ("chili", "Chili"),
        "runup_chicken": ("chicken", "Chicken"),
        "runup_shallot": ("shallot", "Shallot"),
        "runup_egg": ("egg", "Eggs"),
    }
    out = []
    for slot, (key, label) in labels.items():
        f = next((x for x in facts if x["id"] == slots.get(slot)), None)
        moves = [
            {"year": int(y), "pct": float(v)}
            for y, v in re.findall(r"(\d{4})\s+([+-]?\d+(?:\.\d+)?)%", str(f["value"] if f else ""))
        ]
        if moves:
            out.append({"key": key, "label": label, "fact_id": f["id"], "moves": moves})
    return out


# ---------------------------------------------------------------------------------------------------- simulation


def _by_policy(scope: dict | None) -> dict:
    """{"P1 last week's sales": x, ...} -> {"P1": x, ...}"""
    return {name.split()[0]: v for name, v in (scope or {}).items()}


def sim_block(sim: dict | None, brief: dict | None) -> dict | None:
    if not sim or "summary" not in sim:
        return None
    summary = sim["summary"]
    mult, dip = sim_assumptions(sim)
    central = next((v for k, v in summary.items() if k.startswith("_central_")), {})
    best = summary.get("_share_of_scenarios_with_best_profit", {})
    commodities = []
    for key, spec in sim.get("commodities", {}).items():
        sweep, c = _by_policy(summary.get(key)), _by_policy(central.get(key))
        pols = {}
        for pid in SIM_POLICIES:
            if pid not in c:
                continue
            s = sweep.get(pid, {})
            pols[pid] = {
                "waste": c[pid]["waste_pct"],
                "fill": c[pid]["fill_rate_pct"],
                "profit": c[pid]["profit_rp_k_per_day"],
                "waste_range": [s.get("waste_pct", {}).get("min"), s.get("waste_pct", {}).get("max")],
                "fill_range": [s.get("fill_rate_pct", {}).get("min"), s.get("fill_rate_pct", {}).get("max")],
                "profit_range": [s.get("profit_rp_k_per_day", {}).get("min"), s.get("profit_rp_k_per_day", {}).get("max")],
                "best_profit_share": _by_policy(best.get(key)).get(pid),
            }
        commodities.append(
            {
                "key": key,
                "label": SIM_LABELS.get(key, key.title()),
                "shelf_days": spec.get("shelf_days"),
                "margin": spec.get("margin"),
                "cost_path": "a replayed chili series, source undocumented (illustrative)"
                if spec.get("cost") == "depok_replay"
                else "flat",
                "policies": pols,
            }
        )
    block: dict = {
        "what_this_is": (
            "Monte Carlo replay of ordering policies for one illustrative store. Real: the dates and the starting prices. "
            "Assumed: demand, margins, shelf lives, the Ramadan ramp, the mudik dip and, for chili, a replayed cost path "
            "whose source is undocumented."
        ),
        "attribution": sim.get("attribution", ""),
        "window": sim.get("window", ""),
        "central": {"ramadan_multiplier": mult, "mudik_dip": dip},
        "assumptions": sim.get("assumptions", {}),
        "policies": [
            {"id": k, "name": v, "original": next((p for p in sim.get("policies", []) if p.startswith(k)), v)}
            for k, v in SIM_POLICIES.items()
        ],
        "commodities": commodities,
        "n_scenarios": {c["key"]: _by_policy(summary.get(c["key"])).get("P1", {}).get("scenarios") for c in commodities},
    }
    if brief:
        ex = brief.get("ordering_example", {})
        block["critical_ratio"] = {"assumptions": ex.get("assumptions", {}), "rows": ex.get("rows", [])}
    return block


# ------------------------------------------------------------------------------------------------ agent knowledge


def _fmt(v: float | int | None, digits: int = 0) -> str:
    return "n/a" if v is None else f"{v:,.{digits}f}"


def knowledge_md(data: dict) -> str:
    """The agent's note on Indonesia (webapp/api/knowledge/10_indonesia.md), written from the same JSON the page reads."""
    out = [
        "# Indonesia: market research and a simulation",
        "",
        "Source: `freshops.indonesia` -> `webapp/data/indonesia.json`. This file is written by the same builder",
        "(`make indonesia`) and is not edited by hand. Console tab: `indonesia`.",
        "",
        "## What is real and what is simulated",
        "- This console's sales data is FreshRetailNet-50K from Dingdong Maicai in China.",
        "  There is no Indonesian sales data here.",
        "- Real: the market facts below (each with a source), the official calendar dates and the public prices.",
        "- Simulated: an ordering replay for one illustrative store on Indonesian dates and prices. Demand, margins,",
        "  shelf lives, the Ramadan ramp and the mudik dip are assumptions. It compares ordering rules;",
        "  it does not forecast a retailer's gain.",
        "- Say which kind of statement an answer rests on: a sourced fact, a simulation result or an assumption.",
        "",
        "## Market facts",
    ]
    facts = data["facts"]
    if not facts:
        out.append("Evidence pending: no verified facts are loaded yet. Say so; do not quote market figures from memory.")
    for f in facts:
        year = f" ({f['year']})" if f["year"] else ""
        note = f" Note: {f['note']}" if f["note"] else ""
        out.append(f"- {f['label']}: {f['value']} {f['unit']}{year}. Source: {f['source']} ({f['url']}); {f['status']}.{note}")
    if data["funnel"]:
        out += ["", "Store funnel (sums are derived from the facts above):"]
        out += [f"- {s['label']}: {_fmt(s['value'])}{' (derived)' if s['derived'] else ''}" for s in data["funnel"]]
    h = data["held_back"]
    if h["not_verified"] or h["no_source"]:
        out += ["", f"Held back from the page: {h['not_verified']} not verified, {h['no_source']} without a source link."]

    out += ["", "## Calendar 2025 to 2027"]
    cal, sim = data["calendar"], data["simulation"]
    if not cal:
        out.append("Evidence pending: no calendar file is loaded yet.")
    else:
        shift = ", ".join(f"{x['year']}: {x['date']}" for x in cal["lebaran"])
        out.append(f"Lebaran moves about 11 days earlier each year ({shift}).")
        shown = {"ramadan", "lebaran", "adha", "imlek", "christmas", "school", "thr", "mudik"}
        for e in cal["events"]:
            fitri_leave = e["kind"] == "cuti" and re.search(r"fitri|lebaran", e["event"], re.I)
            if e["kind"] in shown or fitri_leave:
                span = e["start"] if e["start"] == e["end"] else f"{e['start']} to {e['end']}"
                host = urlparse(e["url"]).netloc.removeprefix("www.")
                out.append(f"- {span}: {e['event']} ({e['kind']}){f'; source {host}' if host else ''}")
        rest = sum(1 for e in cal["events"] if e["kind"] not in shown)
        out.append(f"- Also {rest} other national holidays and joint-leave days (cuti bersama), with sources on the page.")
        if any(e["kind"] == "payday" for e in cal["events"]):
            out.append("- Payday windows (the 25th to the 5th) recur every month.")
        if sim:
            c = sim["central"]
            out.append(
                f"Assumed in the simulation, not measured: demand ramps from 1.0 to {c['ramadan_multiplier']} across Ramadan "
                f"and falls to {c['mudik_dip']} for Lebaran day and the 6 days after (the mudik dip)."
            )

    out += ["", "## Prices"]
    pr = data["prices"]
    if not pr:
        out.append("Evidence pending: no price files are loaded yet.")
    else:
        for s in pr["series"]:
            out.append(
                f"- {s['commodity']}: {len(s['dates'])} weekly points, {s['first']} to {s['last']}; "
                f"last {_fmt(s['prices'][-1])} Rp/kg."
            )
        for s in pr["spread"]:
            out.append(
                f"- Regional spread, {s['commodity']} on {s['date']} ({s['basis']}): "
                f"cheapest {s['min_region']} {_fmt(s['min'])}, "
                f"dearest {s['max_region']} {_fmt(s['max'])} Rp/kg ({s['max'] / s['min']:.1f} times), {s['n_regions']} regions."
            )
        if pr["sources"]:
            out.append("Sources: " + "; ".join(pr["sources"]) + ". These are traditional-market prices, not supermarket costs.")

    out += ["", "## Simulation (assumed demand, real dates and prices)"]
    if not sim:
        out.append("Evidence pending: no simulation output is loaded.")
    else:
        out += [sim["what_this_is"], f"Window: {sim['window']}. {sim['attribution']}", ""]
        out.append(
            "Central case per commodity: thrown away (% of kg bought) / shelf served (% of demand) / profit (Rp thousand a day)."
        )
        names = {p["id"]: p["name"] for p in sim["policies"]}
        for c in sim["commodities"]:
            cells = "; ".join(
                f"{names[k]} {v['waste']:.1f} / {v['fill']:.1f} / {v['profit']:.0f}" for k, v in c["policies"].items()
            )
            out.append(
                f"- {c['label']} (shelf life {c['shelf_days']} days, margin {c['margin']:.0%}, "
                f"cost path {c['cost_path']}): {cells}"
            )
        cr = sim.get("critical_ratio")
        if cr:
            shock, margin = cr["assumptions"].get("shock_pct"), cr["assumptions"].get("margin_on_price")
            m = f", margin {margin:.0%} on the shelf price" if isinstance(margin, (int, float)) else ""
            out += ["", f"Order level (critical ratio) in an illustrative {shock}% cost jump before Lebaran{m}:"]
            out += [f"- {r['case']}: {r['cr']:.2f}" for r in cr["rows"]]
    if data["cost_moves"]:
        out += ["", "## Price moves into Lebaran (Bank Indonesia PIHPS, national traditional-market prices)"]
        out.append(
            "Change from the week ending 30 days before Ramadan to Lebaran week, by year; the sign changes from year to year."
        )
        for cm in data["cost_moves"]:
            out.append(f"- {cm['label']}: " + ", ".join(f"{m['year']} {m['pct']:+.1f}%" for m in cm["moves"]))

    out += ["", "## First pilot (a proposal, not a result)"]
    out += [
        "One category, 5 to 10 stores plus matched control stores, shadow mode (daily proposals, no action) through Ramadan,",
        "live after the Lebaran dip. ROI is the change in waste and empty shelves in pilot stores minus the same change",
        "in control stores (difference-in-differences), never a normal-weeks baseline against a Ramadan period.",
    ]
    if data["pilot"]:
        p = data["pilot"]
        window = f"shadow from {p['shadow_start']} to {p['shadow_end']}, live from {p['go_live']}"
        out.append(f"Next window: {window}. Islamic dates can move by a day after the moon-sighting decision.")
    out += [
        "",
        "## How to answer",
        "Quote sourced facts with their source names; mark simulation numbers as simulated and assumptions as assumptions.",
        "If a section above says pending, say the evidence is not loaded yet.",
        "",
    ]
    return "\n".join(out)


# ------------------------------------------------------------------------------------------------------- build


def pilot_block(cal: dict | None, today: date) -> dict | None:
    """Shadow window of the next Ramadan (Ramadan start to Lebaran) and the first day to go live after the mudik dip."""
    if not cal:
        return None
    for a in cal["demand_assumed"]:
        if date.fromisoformat(a["dip"]["end"]) >= today:
            return {
                "year": a["year"],
                "shadow_start": a["ramp"]["start"],
                "shadow_end": a["dip"]["start"],
                "go_live": (date.fromisoformat(a["dip"]["end"]) + timedelta(days=1)).isoformat(),
            }
    return None


def build(facts_dir: Path = FACTS_DIR, sim_dir: Path = SIM_DIR, today: date | None = None) -> dict:
    today = today or date.today()
    missing: list[str] = []
    warnings: list[str] = []
    facts_raw = _read_json(facts_dir / "facts.json", missing, warnings)
    sim = _read_json(sim_dir / "sim_id_metrics.json", missing, warnings)
    brief = _read_json(sim_dir / "price_brief_metrics.json", missing, warnings)
    facts, held = clean_facts(facts_raw, warnings)
    slots = fill_slots(facts)
    cal_path = facts_dir / "calendar_id.csv"
    events = read_calendar(cal_path, warnings) if cal_path.is_file() else []
    if not cal_path.is_file():
        missing.append(str(cal_path))
    price_files = sorted((facts_dir / "prices").glob("*.csv")) if (facts_dir / "prices").is_dir() else []
    if not price_files:
        missing.append(str(facts_dir / "prices" / "*.csv"))
    cal = calendar_block(events, sim) if events else None
    prices = prices_block(read_prices(price_files, warnings), brief, ramadan_history(brief, events))
    sim_out = sim_block(sim, brief)
    steps = funnel(facts, slots)

    def status(ok: object) -> str:
        return "ok" if ok else "pending"

    return {
        "generated": datetime.now().replace(microsecond=0).isoformat(),
        "accessed": (facts_raw or {}).get("accessed"),
        "sections": {
            "market": status(facts and slots),
            "calendar": status(cal),
            "prices": "ok" if prices and prices["series"] else "partial" if prices else "pending",
            "simulation": status(sim_out),
        },
        "missing_inputs": missing,
        "warnings": warnings,
        "held_back": held,
        "facts": facts,
        "slots": slots,
        "unfilled": [s for s in SLOTS if s not in slots],
        "funnel": steps,
        "cost_moves": cost_moves(facts, slots),
        "calendar": cal,
        "prices": prices,
        "simulation": sim_out,
        "pilot": pilot_block(cal, today),
    }


def main(argv: list[str] | None = None) -> None:
    import argparse

    p = argparse.ArgumentParser(description="Build webapp/data/indonesia.json")
    p.add_argument("--facts", type=Path, default=FACTS_DIR, help="folder with facts.json, calendar_id.csv and prices/")
    p.add_argument("--sim", type=Path, default=SIM_DIR, help="folder with the simulation outputs")
    p.add_argument("--out", type=Path, default=OUT)
    p.add_argument("--knowledge", type=Path, default=None, help=f"agent note to write (default {KNOWLEDGE}; none for --fixture)")
    p.add_argument("--today", type=date.fromisoformat, default=None, help="date the pilot window counts from (default: today)")
    p.add_argument("--fixture", action="store_true", help="mark the output as example values (the page says so)")
    args = p.parse_args(argv)
    data = build(args.facts, args.sim, args.today)
    if args.fixture:
        data = {
            "_fixture": "Invented placeholder facts, dates and prices that show how the page renders; not research results.",
            **data,
        }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    note = args.knowledge or (None if args.fixture else KNOWLEDGE)
    if note:
        note.write_text(knowledge_md(data))
    ok = [k for k, v in data["sections"].items() if v == "ok"]
    pending = [k for k, v in data["sections"].items() if v != "ok"]
    print(
        f"{args.out}: ready {ok or '-'}, pending {pending or '-'}; "
        f"{len(data['facts'])} facts ({sum(data['held_back'].values())} held back)"
    )
    for m in data["missing_inputs"]:
        print(f"  missing input: {m}", file=sys.stderr)
    if data["unfilled"] and data["facts"]:
        print(f"  market slots without a fact: {', '.join(data['unfilled'])}", file=sys.stderr)
    for w in data["warnings"]:
        print(f"  warning: {w}", file=sys.stderr)


if __name__ == "__main__":
    main()
