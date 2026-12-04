"""Export the static content the console reads on its Report and Downloads tabs.

    uv run --extra pipeline python -m freshops.site      # or: freshops site

Writes, under webapp/data/ (served at /web/ by the live site and the Vite dev server):

* report/report.md and report/figures/*: report.md with its images copied (figures/*.svg, results/*/*.png) and the
  relative links rewritten to GitHub, so the document renders from webapp/data/report/; report/freshorder-report.md is
  the downloadable copy, with images loaded from GitHub;
* downloads.json and previews/*: the Downloads catalogue with each file's real size and a preview made from the file
  (the figure itself, the first rows of a CSV, the start of a JSON or SQL file).

Everything is read from files the scripts already wrote, so this never recomputes anything. The report PDF
(report/freshorder-report.pdf) is printed afterwards from the Report tab by pipeline/scripts/report_pdf.py.
"""

from __future__ import annotations

import csv
import json
import re
import shutil
import sys
from pathlib import Path

WEB = Path("webapp/data")
REPORT_SRC = Path("report.md")
FIGURES_SRC = Path("figures")
PDF_NAME = "freshorder-report.pdf"
MD_NAME = "freshorder-report.md"
GITHUB_BLOB = "https://github.com/dzakybd/freshorder/blob/main/"
GITHUB_RAW = "https://raw.githubusercontent.com/dzakybd/freshorder/main/"

IMAGE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)\)")
HTML_IMAGE = re.compile(r'(<img\b[^>]*?\bsrc=")([^"]+)(")')
LINK = re.compile(r"(?<!!)\[([^\]]+)\]\(([^)\s]+)\)")

TEXT_LINES = 160  # lines of a JSON or SQL file shown in its preview

# (group, blurb, [(repo path, description, preview kind)]). Kinds follow webapp/viewer/src/views/downloads.ts: json and
# text (the start of the file shown as code), csv (first rows), image (the figure itself), pdf, markdown (rendered),
# report (links to the Report tab). Downloads come from GitHub raw, except files under webapp/data, which get an
# `href` relative to webapp/data so the site serves them itself.
DOWNLOADS = [
    (
        "Numbers behind the report",
        "Each step's metrics.json, written by its script in scripts/. Every number in the report comes from one of these.",
        [
            ("results/fetch/metrics.json", "The extract: dataset revision, licence, stores, series and days.", "json"),
            ("results/audit/metrics.json", "Data audit: gaps, zero days, stockout shares, censoring, intermittency.", "json"),
            ("results/uncensor/metrics.json", "Recovering hidden demand: the test with known answers, and the uplift.", "json"),
            (
                "results/forecast/metrics.json",
                "Forecast backtest, next day: error, bias, CRPS, coverage, quantile crossing.",
                "json",
            ),
            ("results/forecast/metrics_h2.json", "Forecast backtest, demand over the next 2 days.", "json"),
            ("results/forecast/metrics_h3.json", "Forecast backtest, demand over the next 3 days.", "json"),
            ("results/forecast/metrics_h4.json", "Forecast backtest, demand over the next 4 days.", "json"),
            ("results/forecast/metrics_h5.json", "Forecast backtest, demand over the next 5 days.", "json"),
            ("results/order/metrics.json", "Orders for day 80: totals, shelf-cap and pack-rounding effects.", "json"),
            (
                "results/simulate/metrics.json",
                "Replay of every policy, matched fill rate, bootstrap intervals, sensitivity.",
                "json",
            ),
            ("results/replay_by_store/metrics.json", "The replay totals per store, from the day-by-day ledger.", "json"),
            (
                "results/pilot/metrics.json",
                "Simulated pilot: 2 pilot against 2 control stores, DiD against the known effect.",
                "json",
            ),
            ("results/stock_hmm/metrics.json", "Stock reliability on a synthetic corruption (not real stock data).", "json"),
            ("results/context/metrics.json", "What moves demand, and whether weather helps the forecast and the order.", "json"),
            ("results/local/metrics.json", "The 2024 China calendar against holiday_flag, and the city 0 weather match.", "json"),
        ],
    ),
    (
        "Orders",
        "The order proposal for day 80 (2024-06-16), one row per series.",
        [
            (
                "results/order/orders.csv",
                "Units, packs and expected profit per series; the same rows are in the Orders tab.",
                "csv",
            ),
        ],
    ),
    (
        "Figures",
        "The charts in the report, as the scripts drew them.",
        [
            ("results/audit/audit.png", "Stockout hours per day, by hour, intermittency classes, daily totals.", "image"),
            (
                "results/uncensor/uncensor.png",
                "Recovery error by in-stock share, bias, one series observed vs recovered.",
                "image",
            ),
            ("results/forecast/forecast.png", "Calibration curves, CRPS by model, the worst quantile crossing.", "image"),
            ("results/order/order.png", "Expected profit against order size with the pack multiples marked.", "image"),
            (
                "results/simulate/policies.png",
                "Waste, fill rate and profit by policy; the waste against fill-rate frontier.",
                "image",
            ),
            ("results/simulate/sensitivity.png", "Gain of d over margin and shelf life.", "image"),
            ("results/stock_hmm/stock_hmm.png", "True, book and filtered stock for one series (synthetic).", "image"),
            (
                "results/context/context_effects.png",
                "Weekday, holiday, weather and promotion effects with 95% intervals.",
                "image",
            ),
            ("results/context/forecast_weather.png", "Forecast scores with and without weather inputs.", "image"),
            ("results/local/calendar_vs_flag.png", "Official 2024 calendar against the dataset's holiday_flag.", "image"),
            ("results/local/city0_weather_match.png", "City 0's weather against the candidate cities.", "image"),
            ("figures/01_trap_one_day.svg", "One real day: sales stop when the shelf is flagged empty.", "image"),
            ("figures/02_method.svg", "The five steps and the check behind each.", "image"),
            ("figures/03_roi_readout.svg", "Waste and profit at equal fill rate.", "image"),
        ],
    ),
    (
        "Local context",
        "The official 2024 China calendar and its sources, used to check the dataset's holiday flag.",
        [
            (
                "context/local/calendar_cn_2024.csv",
                "Public holidays, make-up working days and dated events, with source ids.",
                "csv",
            ),
            ("context/local/sources.json", "Every source behind the calendar and the candidate cities, with quotes.", "json"),
        ],
    ),
    (
        "Database",
        "How the database is built, and example queries. The live tables are in the Database tab.",
        [
            ("pipeline/sql/schema.sql", "Creates the tables and the read-only role.", "text"),
            ("pipeline/sql/queries.sql", "Example questions in SQL.", "text"),
        ],
    ),
    (
        "Documents",
        "",
        [
            ("report.md", "The client readout, as shown in the Report tab.", "report"),
            (f"webapp/data/report/{PDF_NAME}", "The same readout as a PDF, printed from the Report tab.", "pdf"),
            ("README.md", "The method write-up: every step, its check and its limits.", "markdown"),
        ],
    ),
]


def _size(n: int) -> str:
    return f"{n / 1e6:.1f} MB" if n >= 1e6 else f"{max(1, round(n / 1e3))} KB"


def _csv_preview(path: Path, n: int = 8) -> tuple[list[list[str]], dict]:
    with path.open(newline="") as f:
        rows = list(csv.reader(f))
    head, body = rows[0], rows[1:]
    return [["Rows", f"{len(body):,}"], ["Columns", f"{len(head)}: {', '.join(head)}"]], {"columns": head, "rows": body[:n]}


def _slug(repo_path: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", repo_path.lower()).strip("_")


def downloads(out: Path = WEB / "previews") -> list[dict]:
    """The Downloads tab's catalogue (downloads.json): each file with its real size and a preview made from the file."""
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    groups = []
    for title, blurb, files in DOWNLOADS:
        items = []
        for repo_path, desc, kind in files:
            path = Path(repo_path)
            if not path.is_file():
                print(f"warning: download {repo_path} not found, left out", file=sys.stderr)
                continue
            slug = _slug(repo_path)
            label = str(path.relative_to("results")) if path.parts[0] == "results" else path.name
            item = {"path": repo_path, "title": label, "desc": desc, "size": _size(path.stat().st_size), "kind": kind}
            if path.is_relative_to(WEB):
                item["href"] = path.relative_to(WEB).as_posix()
            if kind == "image":
                name = f"{slug}{path.suffix}"
                shutil.copyfile(path, out / name)
                item["image"] = f"previews/{name}"
            elif kind == "csv":
                item["facts"], item["sample"] = _csv_preview(path)
            elif kind in ("json", "text"):
                lines = path.read_text().splitlines()
                more = f"\n… {len(lines) - TEXT_LINES:,} more lines in the file" if len(lines) > TEXT_LINES else ""
                fence = "json" if path.suffix == ".json" else "sql"
                (out / f"{slug}.md").write_text(f"```{fence}\n" + "\n".join(lines[:TEXT_LINES]) + f"\n```{more}\n")
                item["document"] = f"previews/{slug}.md"
                item["facts"] = [["Lines", f"{len(lines):,}"]]
            elif kind == "markdown":
                shutil.copyfile(path, out / path.name)
                item["document"] = f"previews/{path.name}"
            items.append(item)
        if items:
            groups.append({"title": title, "blurb": blurb, "items": items})
    (WEB / "downloads.json").write_text(json.dumps({"groups": groups}, indent=1, ensure_ascii=False) + "\n")
    return groups


def report(src: Path = REPORT_SRC, figures: Path = FIGURES_SRC, out: Path = WEB / "report") -> list[str]:
    """Copy report.md with its images under out/, rewriting image links to figures/<name> and other relative links to
    GitHub. The printed PDF in out/ (if any) is left alone."""
    text = src.read_text()
    shutil.rmtree(out / "figures", ignore_errors=True)
    (out / "figures").mkdir(parents=True)
    copied: list[str] = []
    skipped: list[str] = []

    def copy_image(target: str) -> str | None:
        """Copy the image a relative link points to into out/figures and return its new link, or None if missing."""
        name = Path(target).name
        source = figures / name
        if not source.exists():
            source = Path(target)  # repo-relative, e.g. results/audit/audit.png
        if not source.is_file():
            skipped.append(target)
            return None
        shutil.copyfile(source, out / "figures" / name)
        copied.append(name)
        return f"figures/{name}"

    def image(m: re.Match[str]) -> str:
        alt, target = m.groups()
        if target.startswith(("http://", "https://")):
            return m.group(0)
        new = copy_image(target)
        return f"![{alt}]({new})" if new else ""

    def html_image(m: re.Match[str]) -> str:
        head, target, tail = m.groups()
        if target.startswith(("http://", "https://", "data:")):
            return m.group(0)
        new = copy_image(target)
        return f"{head}{new}{tail}" if new else m.group(0)

    def link(m: re.Match[str]) -> str:
        label, target = m.groups()
        if target.startswith(("http://", "https://", "#", "mailto:")):
            return m.group(0)
        return f"[{label}]({GITHUB_BLOB}{target.lstrip('./')})"

    names = [Path(t).name for _, t in IMAGE.findall(text)] + [Path(t).name for _, t, _ in HTML_IMAGE.findall(text)]
    clashes = {n for n in names if names.count(n) > 1}
    if clashes:
        raise SystemExit(f"report.md: two images share a file name, rename one: {sorted(clashes)}")
    text = IMAGE.sub(image, text)
    text = HTML_IMAGE.sub(html_image, text)
    text = LINK.sub(link, text)
    (out / "report.md").write_text(text)
    # The Report tab's Markdown download: the same document, with images loaded from the repository so it stands alone.
    raw = f"{GITHUB_RAW}{out.as_posix()}/figures/"
    standalone = re.sub(r"(\]\(|src=\")figures/", lambda m: f"{m.group(1)}{raw}", text)
    (out / MD_NAME).write_text(standalone)
    for t in skipped:
        print(f"warning: figure {t} not found, image dropped from the web report", file=sys.stderr)
    return sorted(set(copied))


def main() -> None:
    WEB.mkdir(parents=True, exist_ok=True)
    groups = downloads()
    figs = report()
    print(f"{WEB}/downloads.json: {sum(len(g['items']) for g in groups)} files with previews")
    print(f"{WEB}/report/report.md: {len(figs)} figures copied")


if __name__ == "__main__":
    main()
