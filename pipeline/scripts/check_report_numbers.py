"""Check that every number in report.md comes from the results, a declared derivation of them, or an explicit allow-list.

    uv run python pipeline/scripts/check_report_numbers.py            # exit 1 and list the unsourced numbers
    uv run python pipeline/scripts/check_report_numbers.py --verbose  # also show where each number was found

Sources, in order:

1. every numeric leaf of results/**/*.json (fractions also as percentages, list lengths as counts) and every number in
   their string values (dates, the arXiv id);
2. the row count of results/**/*.csv (not the cells: thousands of order quantities would match almost any number);
3. DERIVED: ratios and differences of those leaves, each with its formula, for numbers the report computes from two
   results (a percentage gap, a difference in points);
4. ALLOW: constants that are not results (section and step numbers, small counts, years of cited papers, design rules
   such as a 6-8 week pilot), each with a reason.

A number with k decimals matches a source if the source rounds to it at k decimals. Whole numbers below 100 must
match a whole-number source exactly (so "3" is not "found" because some ratio happens to round to 3), unless they
are derived or allowed. Signs are ignored: the report writes "−34.2%" for a bias stored as -0.342.

Limit: the check is context-free, so it proves a number exists in the results, not that it is the right one for its
sentence. Measured on random numbers: about 26% of one-decimal numbers between 0 and 100 match some result by chance,
under 7% of two-decimal ones and none of the large whole numbers. It catches invented and stale numbers, not swaps.

Stripped before reading: fenced code (mermaid, SQL), inline code, HTML tags, link and image targets, heading and list
numbering, the "S18 · SKU 4 · cat 3/27" style series labels and the dataset revision hash.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

REPORT = Path("report.md")
RESULTS = Path("results")


def _load(path: Path) -> dict:
    return json.loads(path.read_text())


def derived(results: Path = RESULTS) -> dict[str, float]:
    """Numbers the report states that are a ratio or difference of two results, with the formula as the key."""
    sim = _load(results / "simulate" / "metrics.json")
    hmm = _load(results / "stock_hmm" / "metrics.json")["modes"]
    fetch = _load(results / "fetch" / "metrics.json")
    pol, mat = sim["policies"], sim["matched_fill_rate_to_d"]
    grid = {(c["margin"], c["shelf_life"]): c for c in sim["sensitivity_margin_x_shelf_life"]}
    one = {c["case"]: c for c in sim["sensitivity_one_factor"]}

    def gain(new: float, old: float) -> float:
        return 100 * (new / old - 1)

    def cut(new: float, old: float) -> float:
        return 100 * (1 - new / old)

    d = pol["d"]
    out = {
        "waste cut, d vs a_matched: 1 - waste_d / waste_a_matched": cut(d["waste_pct"], mat["a_matched"]["waste_pct"]),
        "waste cut, d vs b_matched: 1 - waste_d / waste_b_matched": cut(d["waste_pct"], mat["b_matched"]["waste_pct"]),
        "profit gain, d over b at shelf life 2 (margin 30%)": gain(
            grid[(0.3, 2)]["d"]["profit_after_switch_penalty"], grid[(0.3, 2)]["b"]["profit_after_switch_penalty"]
        ),
        "profit gain, d over b at shelf life 3 (margin 30%)": gain(
            grid[(0.3, 3)]["d"]["profit_after_switch_penalty"], grid[(0.3, 3)]["b"]["profit_after_switch_penalty"]
        ),
        "profit gain, d over b at shelf life 5 (margin 30%)": gain(
            grid[(0.3, 5)]["d"]["profit_after_switch_penalty"], grid[(0.3, 5)]["b"]["profit_after_switch_penalty"]
        ),
        "profit gain, d over b, lead time 2 days": gain(
            one["lead time 2 days"]["d"]["profit_after_switch_penalty"],
            one["lead time 2 days"]["b"]["profit_after_switch_penalty"],
        ),
        "profit gain, d over b, review every 2 days": gain(
            one["review every 2 days"]["d"]["profit_after_switch_penalty"],
            one["review every 2 days"]["b"]["profit_after_switch_penalty"],
        ),
        "fill-rate points lost to a drifting book stock: truth - book": hmm["truth"]["fill_rate_pct"]
        - hmm["book"]["fill_rate_pct"],
        "profit lost to a drifting book stock: 1 - book / truth": cut(
            hmm["book"]["profit_after_switch_penalty"], hmm["truth"]["profit_after_switch_penalty"]
        ),
        "profit, HMM filter over reset at counts": gain(
            hmm["hmm"]["profit_after_switch_penalty"], hmm["book_reset"]["profit_after_switch_penalty"]
        ),
        "fill-rate points, d at pack 6 minus pack 12": pol["d"]["fill_rate_pct"] - one["pack 12"]["d"]["fill_rate_pct"],
        "series per store, mean: n_series / stores": fetch["subset"]["n_series"] / len(fetch["subset"]["store_ids"]),
        "replay days counted: last - first + 1": sim["config"]["counted_day_range"][1]
        - sim["config"]["counted_day_range"][0]
        + 1,
        "uplift units: recovered - observed": _load(results / "uncensor" / "metrics.json")["real_data"]["total_recovered_units"]
        - _load(results / "uncensor" / "metrics.json")["real_data"]["total_sales_units"],
    }
    # Calendar: day index 0 is the first date, so "today" (the order origin) and the replay window have dates.
    first = date.fromisoformat(fetch["subset"]["first_date"])
    origin = _load(results / "order" / "metrics.json")["origin"]
    for label, day in [("order origin", origin), ("replay start", sim["config"]["counted_day_range"][0])]:
        out[f"date of {label}: first_date + {day} days"] = (first + timedelta(days=day)).isoformat()
    return out


# Constants that are not results. Each one needs a reason.
ALLOW: dict[str, str] = {
    **{str(i): "small count or ordinal in prose (stores, steps, days, policies)" for i in range(0, 11)},
    "06": "the in-store hours window 06:00-22:00 used by the audit (scripts/audit.py)",
    "22": "the in-store hours window 06:00-22:00 used by the audit (scripts/audit.py)",
    "24": "hours in a day",
    "16": "hours in the 06:00-22:00 window",
    "11": "pack multiples searched by the brute-force test (tests/test_core.py: np.arange(0, 11))",
    "12": "case pack swept in the sensitivity runs (pack 12)",
    "100": "percent scale",
    "1979": "year of a cited paper",
    "2005": "year of a cited paper (Syntetos and Boylan)",
    "2007": "year of a cited paper (Gneiting and Raftery)",
    "2010": "year of a cited paper (Chernozhukov et al.)",
    "2019": "year of a cited paper (Romano et al.)",
    "78": "Econometrica volume of a cited paper",
    "21": "journal issue/volume of a cited paper",
    "102": "JASA volume of a cited paper",
    "0.5": "median quantile level / a quantile shown in an equation",
    "365": "days per year in the annualising formula",
    "1.0": "probability bound in an equation",
}


# Result leaves the report does not quote. Leaving them out keeps the pool small, so a mistyped number is less likely
# to match some unrelated value by chance. Fail-safe: quoting one of these later makes the check fail, not pass.
SKIP = re.compile(
    r"frontier_shelf_life_3|hit_rate_p90|pinball_scaled|units_sold|units_wasted|gross_margin_pct_of_sales"
    r"|sensitivity_margin_x_shelf_life\[(?:[0-3]|[89]|1\d)\]"  # margins other than the base 30% (rows 4-7)
    r"|sensitivity_(?:margin_x_shelf_life|one_factor)\[\d+\]\.\w+\.lost_sales_pct"
    r"|metrics_h[2-5]\.json\.(?!all_days\.(?:lgbm_sorted|ma7_rec)\.wape_p50)"
    r"|clean_days_only\.\w+\.(?!wape_p50)"
)
NUMBER = re.compile(r"(?<![\w.])[-−+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w])")
ISO_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
LABEL = re.compile(r"S\d+ · SKU \d+ · cat \d+/\d+")


def strip(text: str, revision: str) -> list[tuple[int, str]]:
    """Report lines with everything that is not a stated number removed."""
    text = re.sub(r"```.*?```", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    lines = []
    for i, line in enumerate(text.splitlines(), 1):
        line = re.sub(r"`[^`]*`", " ", line)
        line = re.sub(r"<[^>]+>", " ", line)  # HTML tags and their attributes; the text between them stays
        line = re.sub(r"\]\([^)]*\)", "] ", line)  # link and image targets
        line = re.sub(r"^\s*#+\s*\S*\s*\d+(\.\d+)?\.?\s", " ", line)  # "## 📦 1. The data"
        line = re.sub(r"^\s*(\d+)\.\s", " ", line)  # numbered list items
        line = re.sub(r"^\s*[-*]\s+\*\*\(?[a-z0-9]\)?", " ", line)
        line = LABEL.sub(" ", line)
        line = re.sub(rf"\b{revision[:7]}[0-9a-f]*\b", " ", line) if revision else line
        line = re.sub(r"\\(?:frac|mathbb|text|operatorname|big|Big)\b", " ", line)
        lines.append((i, line))
    return lines


def sources(results: Path = RESULTS) -> tuple[list[tuple[float, str]], set[str]]:
    """(value, where) for every number in the results, and the numeric strings found inside JSON string values."""
    values: list[tuple[float, str]] = []
    strings: set[str] = set()

    def walk(x, where: str) -> None:
        if isinstance(x, bool):
            return
        if isinstance(x, int | float):
            if SKIP.search(where):
                return
            values.append((float(x), where))
            if abs(x) <= 1.5 and not where.endswith(("_pct", "_pp", "_pct]")) and "_pct[" not in where:
                values.append((100 * float(x), f"{where} ×100"))
        elif isinstance(x, str):
            strings.update(m.group(0) for m in ISO_DATE.finditer(x))
            strings.update(re.findall(r"\d+(?:\.\d+)?", x))
        elif isinstance(x, dict):
            for k, v in x.items():
                walk(v, f"{where}.{k}")
                strings.update(re.findall(r"\d+(?:\.\d+)?", str(k)))
        elif isinstance(x, list):
            values.append((float(len(x)), f"len({where})"))
            for j, v in enumerate(x):
                walk(v, f"{where}[{j}]")

    for path in sorted(results.rglob("*.json")):
        walk(json.loads(path.read_text()), str(path))
    for path in sorted(results.rglob("*.csv")):
        with path.open(newline="") as f:
            values.append((float(sum(1 for _ in f) - 1), f"rows({path})"))  # row counts only: cells would match anything
    return values, strings


def _matches(token: str, value: float, *, loose_int: bool) -> bool:
    decimals = len(token.split(".")[1]) if "." in token else 0
    x = abs(float(token.replace(",", "")))
    v = abs(value)
    if decimals == 0 and x < 100 and not loose_int:
        return abs(v - x) < 1e-6
    return abs(round(v, decimals) - x) < 10 ** -(decimals + 3) or abs(v - x) < 0.5 * 10**-decimals - 1e-12


def check(report: Path = REPORT, results: Path = RESULTS, verbose: bool = False) -> list[tuple[int, str, str]]:
    """Unsourced numbers as (line, token, line text)."""
    values, strings = sources(results)
    der = derived(results)
    revision = _load(results / "fetch" / "metrics.json").get("revision", "")
    der_dates = {v for v in der.values() if isinstance(v, str)}
    der_nums = [(float(v), k) for k, v in der.items() if not isinstance(v, str)]
    bad: list[tuple[int, str, str]] = []
    raw = report.read_text().splitlines()
    for lineno, line in strip(report.read_text(), revision):
        for m in ISO_DATE.finditer(line):
            if m.group(0) not in strings and m.group(0) not in der_dates:
                bad.append((lineno, m.group(0), raw[lineno - 1].strip()))
        line = ISO_DATE.sub(" ", line)
        for m in NUMBER.finditer(line):
            token = m.group(0).lstrip("+-−")
            plain = token.replace(",", "")
            where = next((w for v, w in values if _matches(token, v, loose_int=False)), None)
            if where is None and plain in strings:
                where = "a string in results/*.json"
            if where is None:
                where = next((f"derived: {w}" for v, w in der_nums if _matches(token, v, loose_int=True)), None)
            if where is None and plain in ALLOW:
                where = f"allow-list: {ALLOW[plain]}"
            if where is None:
                bad.append((lineno, m.group(0), raw[lineno - 1].strip()))
            elif verbose:
                print(f"{lineno:4d}  {m.group(0):>12}  {where}")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--report", type=Path, default=REPORT)
    ap.add_argument("--results", type=Path, default=RESULTS)
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()
    bad = check(args.report, args.results, args.verbose)
    for lineno, token, text in bad:
        print(f"{args.report}:{lineno}: {token!r} not found in results, derivations or allow-list: {text[:140]}", file=sys.stderr)
    if bad:
        print(f"FAIL: {len(bad)} unsourced number(s)", file=sys.stderr)
        return 1
    print(f"OK: every number in {args.report} is sourced")
    return 0


if __name__ == "__main__":
    sys.exit(main())
