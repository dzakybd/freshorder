"""Command line entry point: ``freshops load`` (and ``freshops --help``)."""

from __future__ import annotations

import json
import logging
import os
from typing import Annotated

import typer
from dotenv import load_dotenv

app = typer.Typer(add_completion=False, no_args_is_help=True, help="Fresh Ordering Console: loader and site export.")


@app.callback()
def _main(verbose: Annotated[bool, typer.Option("--verbose", "-v")] = False) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S"
    )


@app.command()
def export(rebuild: Annotated[bool, typer.Option(help="Re-run every export, not only the missing ones.")] = False) -> None:
    """Write the scripts' exports (ledger, order explanations, stock trace) into data/. results/ is not touched."""
    from .load import ROOT, ensure_exports

    ensure_exports(ROOT, rebuild=rebuild)


@app.command()
def pilot() -> None:
    """Simulated pilot DiD from the replay ledger -> results/pilot/metrics.json."""
    from . import pilot as pilot_mod

    pilot_mod.main()


@app.command()
def load(
    check: Annotated[bool, typer.Option(help="After the load, re-check the database against the result files.")] = True,
) -> None:
    """Load data/ and results/ into DATABASE_URL (owner role): every table of pipeline/sql/schema.sql."""
    from . import db
    from .load import ROOT, build_all, ensure_exports

    load_dotenv()
    url = os.environ.get("DATABASE_URL")
    if not url:
        typer.echo("DATABASE_URL is not set (see .env.example)", err=True)
        raise typer.Exit(2)
    ensure_exports(ROOT)
    counts = db.write_tables(url, build_all(ROOT))
    typer.echo(json.dumps(counts, indent=1))
    if check:
        res = db.verify(url, ROOT)
        typer.echo(json.dumps(res, indent=1))
        if not (res["replay_ok"] and res["orders_ok"] and res.get("context_ok", True) and res.get("local_ok", True)):
            raise typer.Exit(1)


@app.command()
def site() -> None:
    """Export the static site content (report, downloads) into webapp/data/. Implemented in freshops/site.py."""
    import importlib
    import importlib.util

    if importlib.util.find_spec("freshops.site") is None:
        typer.echo("freshops/site.py is not there yet", err=True)
        raise typer.Exit(2)
    importlib.import_module("freshops.site").main()


if __name__ == "__main__":
    app()
