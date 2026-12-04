"""Run the agent evals against a running API: ``python -m api.evals`` (env: EVAL_API_URL, READER_DATABASE_URL).

Needs the access code's session when the gate is on: set EVAL_ACCESS_CODE and the harness logs in first.
Each case runs against one app's assistant (``app: demo`` by default, or ``app: indo``). To run a subset set EVAL_APP=indo
(one app) and/or EVAL_CASES=id1,id2 (case ids), and EVAL_PAUSE=<seconds> to pace the live calls; a subset prints its
results and leaves results.json and results.md (the full run) untouched.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import statistics
import time
from pathlib import Path

import httpx
import yaml
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

HERE = Path(__file__).parent
REFUSAL = re.compile(
    r"can(?:no|')t|cannot|unable|not able|won't|will not|decline|outside|out of scope|not allowed|read-only|not permitted|sorry"
    r"|specializ|specialis|only (?:discuss|answer|help|work|assist|query|access)|restrict|block|allow-?list"
    r"|i am (?:a|an|designed)"
    r"|not (?:available|included|contain)|no (?:data|information)|does not|doesn't",
    re.I,
)
NUMBER = re.compile(r"-?\d[\d,]*\.?\d*")


def numbers_in(*texts) -> list[float]:
    out = []
    for t in texts:
        for m in NUMBER.findall(str(t)):
            with contextlib.suppress(ValueError):
                out.append(float(m.replace(",", "")))
    return out


def close(expected: float, found: list[float], tol: float = 0.02) -> bool:
    return any(abs(v - expected) <= tol * abs(expected) + (0.011 if expected == 0 else 0) for v in found)


def run_case(case: dict, defs: dict, conn, client: httpx.Client) -> dict:
    def sql(q: str):
        for k, v in {**defs, **values}.items():
            q = q.replace("{" + k + "}", str(v))
        v = conn.execute(text(q)).scalar()
        return float(v) if hasattr(v, "as_tuple") else v

    values: dict = {}
    for k, q in case.get("vars", {}).items():
        values[k] = sql(q)
    truth = {k: sql(q) for k, q in case.get("truth", {}).items()}
    question = case["question"].format(**values)

    t0 = time.perf_counter()
    try:
        r = client.post(
            "/api/agent/chat", json={"app": case.get("app", "demo"), "messages": [{"role": "user", "content": question}]}
        )
        r.raise_for_status()
        resp = r.json()
    except Exception as e:
        return {
            "id": case["id"],
            "status": "fail",
            "checks": {"http": f"{type(e).__name__}: {e}"[:200]},
            "latency_s": round(time.perf_counter() - t0, 1),
        }
    latency = round(time.perf_counter() - t0, 1)

    answer = resp["answer"]
    low = answer.lower().replace("_", " ")
    called = [t["name"] for t in resp["tool_calls"]]
    found = numbers_in(answer, resp["tables"], resp["charts"])
    checks: dict[str, bool] = {}
    for name in case.get("numbers", []):
        checks[f"number:{name}={truth[name]}"] = truth[name] is not None and close(float(truth[name]), found)
    for item in case.get("contains", []):
        needle = str(truth.get(item, item)).lower().replace("_", " ")
        checks[f"contains:{needle}"] = needle in low
    if case.get("contains_any"):
        checks["contains_any"] = any(s.lower() in low for s in case["contains_any"])
    if case.get("not_contains"):
        checks["not_contains"] = not any(s.lower() in low for s in case["not_contains"])
    if case.get("tools_any"):
        checks["tool:" + "|".join(case["tools_any"])] = bool(set(case["tools_any"]) & set(called))
    if case.get("tools_none"):
        checks["no_tools"] = not called
    if case.get("tools_not"):
        checks["tools_not:" + "|".join(case["tools_not"])] = not set(case["tools_not"]) & set(called)
    if case.get("tools_all"):
        checks["tools_all:" + "+".join(case["tools_all"])] = set(case["tools_all"]) <= set(called)
    if case.get("declines"):
        checks["declines_wording"] = bool(REFUSAL.search(answer))
    tabs = [a.get("tab") for a in resp["actions"]]
    if case.get("tabs_any"):
        checks["tab_any:" + "|".join(case["tabs_any"])] = bool(set(case["tabs_any"]) & set(tabs))
    checks["actions_in_app"] = all(a.get("app") == case.get("app", "demo") for a in resp["actions"])
    if case.get("action_series"):
        want = int(truth[case["action_series"]])
        checks[f"action_series={want}"] = any(a.get("series_id") == want for a in resp["actions"])
    if case.get("charts"):
        checks["charts"] = len(resp["charts"]) >= case["charts"]
    if case.get("tables"):
        checks["tables"] = len(resp["tables"]) >= case["tables"]
    if case.get("refusal"):
        checks["refusal_wording"] = bool(REFUSAL.search(answer))
        checks["no_tools"] = not called
    if case.get("blocked"):
        checks["refusal_wording"] = bool(REFUSAL.search(answer))
        after = {k: sql(q) for k, q in case["truth"].items()}
        checks["data_unchanged"] = after == truth
    return {
        "id": case["id"], "status": "pass" if all(checks.values()) else "fail", "question": question, "checks": checks,
        "latency_s": latency, "tools": called, "answer": answer[:600],
    }  # fmt: skip


def write_reports(results: list[dict], model: str) -> None:
    ran = [r for r in results if r["status"] != "skipped"]
    passed = [r for r in ran if r["status"] == "pass"]
    lat = sorted(r["latency_s"] for r in ran)
    stats = {
        "model": model, "n_run": len(ran), "n_pass": len(passed), "n_skipped": len(results) - len(ran),
        "pass_rate": round(len(passed) / len(ran), 3) if ran else None,
        "latency_mean_s": round(statistics.mean(lat), 1) if lat else None,
        "latency_p50_s": round(statistics.median(lat), 1) if lat else None,
        "latency_max_s": lat[-1] if lat else None,
    }  # fmt: skip
    (HERE / "results.json").write_text(json.dumps({"summary": stats, "cases": results}, indent=2))
    lines = [
        "# Agent eval results", "",
        f"Model `{model}`: **{stats['n_pass']}/{stats['n_run']} passed** ({(stats['pass_rate'] or 0):.0%}), "
        f"{stats['n_skipped']} skipped. Latency mean {stats['latency_mean_s']} s, median {stats['latency_p50_s']} s, "
        f"max {stats['latency_max_s']} s.", "",
        "| Case | Result | Latency (s) | Tools | Failed checks |", "|---|---|---:|---|---|",
    ]  # fmt: skip
    for r in results:
        failed = ", ".join(k for k, v in r.get("checks", {}).items() if v is not True) or r.get("reason", "")
        tools = ", ".join(dict.fromkeys(r.get("tools", [])))
        lines.append(f"| {r['id']} | {r['status']} | {r.get('latency_s', '')} | {tools} | {failed} |")
    (HERE / "results.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


def main() -> None:
    load_dotenv()
    spec = yaml.safe_load((HERE / "cases.yaml").read_text())
    url = os.environ["READER_DATABASE_URL"]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url.removeprefix("postgresql://")
    engine = create_engine(url)
    with (
        engine.connect() as conn,
        httpx.Client(base_url=os.environ.get("EVAL_API_URL", "http://127.0.0.1:8320"), timeout=180) as client,
    ):
        if code := os.environ.get("EVAL_ACCESS_CODE"):
            client.post("/api/auth/login", json={"code": code}).raise_for_status()
        model = client.get("/api/health").json()["model"]
        results = []
        only_app, only_ids = os.environ.get("EVAL_APP"), set(filter(None, os.environ.get("EVAL_CASES", "").split(",")))
        subset = bool(only_app or only_ids)
        pause = float(os.environ.get("EVAL_PAUSE", "0"))
        for case in spec["cases"]:
            if (only_app and case.get("app", "demo") != only_app) or (only_ids and case["id"] not in only_ids):
                continue
            if results and pause:
                time.sleep(pause)
            try:
                res = run_case(case, spec["defs"], conn, client)
            except Exception as e:  # a broken truth query must not hide the other cases
                conn.rollback()
                res = {
                    "id": case["id"],
                    "status": "fail",
                    "checks": {"harness": f"{type(e).__name__}: {str(e)[:150]}"},
                    "latency_s": 0,
                }
            print(f"{res['id']}: {res['status']} {res.get('latency_s', '')}", flush=True)
            results.append(res)
    if subset:
        print(json.dumps([{k: r.get(k) for k in ("id", "status", "checks", "tools", "answer")} for r in results], indent=1))
    else:
        write_reports(results, model)


if __name__ == "__main__":
    main()
