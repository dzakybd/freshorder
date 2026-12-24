"""FastAPI app: console data, database explorer and the store-manager agent. Run: uvicorn api.main:app --app-dir webapp"""

from __future__ import annotations

import logging
import os
import threading
from datetime import date
from typing import Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from sqlalchemy.exc import OperationalError

from api import analyst, auth, db, explorer, results

load_dotenv()
log = logging.getLogger("freshorder.app")
MAX_CHARS, KEEP_MESSAGES = 2000, 20


def client_ip(request: Request) -> str:
    """Caddy appends the peer it saw to X-Forwarded-For, so the last entry is the one a client cannot forge."""
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[-1].strip() or (request.client.host if request.client else "unknown")


class DailyCap:
    """Global cap on calls per UTC day (in memory, per process)."""

    def __init__(self, cap: int):
        self.cap, self.day, self.used, self._lock = cap, date.min, 0, threading.Lock()

    def take(self) -> bool:
        with self._lock:
            today = date.today()
            if today != self.day:
                self.day, self.used = today, 0
            if self.used >= self.cap:
                return False
            self.used += 1
            return True


limiter = Limiter(key_func=client_ip)
daily = DailyCap(int(os.environ.get("AGENT_DAILY_CAP", "300")))
RATE = os.environ.get("AGENT_RATE", "6/minute")
DB_RATE = os.environ.get("DB_RATE", "60/minute")  # explorer pages: read-only, 5 s timeout
EXPORT_RATE = os.environ.get("EXPORT_RATE", "6/minute")  # SQL dumps (cached for 10 minutes)
LOGIN_RATE = os.environ.get("LOGIN_RATE", "5/minute")  # access-code attempts, per client IP

app = FastAPI(title="freshorder API")
app.state.limiter = limiter
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "https://freshorder.dzaky.ai.id"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(RateLimitExceeded)
async def too_many(request: Request, exc: RateLimitExceeded):
    msg = "Too many requests in a short time. Please wait a minute and try again."
    return JSONResponse({"detail": msg}, status_code=429, headers={"Retry-After": "60"})


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    """Contract: every error body is {"detail": string}, also for FastAPI's own parameter validation."""
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", ()) if p not in ("query", "body", "path"))
    msg = f"{where}: {first.get('msg', 'invalid request')}" if where else first.get("msg", "invalid request")
    return JSONResponse({"detail": msg}, status_code=422)


@app.exception_handler(OperationalError)
async def db_down(request: Request, exc: OperationalError):
    return JSONResponse({"detail": "The database is not reachable right now."}, status_code=503)


@app.on_event("startup")
def check_auth() -> None:
    auth.check_config()  # warns when the access code is not configured, refuses a half-configured one


@app.get("/api/health")
def health():
    return {"ok": True, "db": db.ping(), "model": analyst.model_name() if analyst.llm_configured() else None}


@app.exception_handler(results.NotFound)
async def not_found(request: Request, exc: results.NotFound):
    return JSONResponse({"detail": str(exc)}, status_code=404)


@app.exception_handler(ValueError)
async def bad_parameter(request: Request, exc: ValueError):
    return JSONResponse({"detail": str(exc)}, status_code=422)


# Domain endpoints (docs/api-contract.md). Unknown ids raise results.NotFound (404), bad parameters ValueError (422).

SORT = Query(None, max_length=32)


@app.get("/api/overview")
def overview():
    return results.overview()


@app.get("/api/audit")
def audit(store_id: int | None = None):
    return results.audit(store_id)


@app.get("/api/stores")
def stores():
    return results.store_rows()


@app.get("/api/series")
def series(
    store_id: int | None = None,
    cat: int | None = None,
    sort: str | None = SORT,
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    return results.series_list(store_id, cat, sort, limit, offset)


@app.get("/api/series/{series_id}/days")
def series_days(
    series_id: int,
    day_from: int = Query(0, alias="from", ge=0, le=96),
    day_to: int = Query(96, alias="to", ge=0, le=96),
    hours: bool = False,
):
    return results.series_days(series_id, day_from, day_to, hours)


@app.get("/api/series/{series_id}/forecast")
def series_forecast(
    series_id: int,
    model: Literal["lgbm_conf", "ma7_rec", "lgbm_raw"] = "lgbm_conf",
    horizon: int = Query(1, ge=1, le=5),
):
    return results.series_forecast(series_id, model, horizon)


@app.get("/api/orders")
def orders(
    origin: int = Query(results.TODAY, ge=0, le=96),
    store_id: int | None = None,
    sort: str | None = SORT,
    limit: int = Query(1000, ge=1, le=1000),
):
    return results.orders(origin, store_id, sort, limit)


@app.get("/api/orders/{series_id}")
def order_explanation(series_id: int, origin: int = Query(results.TODAY, ge=0, le=96)):
    return results.order_explanation(series_id, origin)


@app.get("/api/replay/summary")
def replay_summary(scope: str = Query("all", max_length=16)):
    return results.replay_summary(scope)


@app.get("/api/replay/series/{series_id}")
def replay_series(series_id: int, policies: str = Query("b_matched,d", max_length=100)):
    return results.replay_series(series_id, [p.strip() for p in policies.split(",") if p.strip()])


@app.get("/api/sensitivity")
def sensitivity():
    return results.sensitivity()


@app.get("/api/stock")
def stock(series_id: int | None = None):
    return results.stock(series_id)


@app.get("/api/pilot")
def pilot():
    return results.pilot()


@app.get("/api/context")
def context(group: str | None = Query(None, max_length=16)):
    return results.context(group)


@app.get("/api/local")
def local():
    return results.local()


@app.get("/api/brief")
def brief(store_id: int | None = None):
    return {"markdown": results.brief(store_id)}


# Access code


class LoginRequest(BaseModel):
    code: str = Field(max_length=200)


@app.get("/api/auth/status")
def auth_status(request: Request):
    return {"enabled": auth.enabled(), "authenticated": auth.authenticated(request)}


@app.post("/api/auth/login")
@limiter.limit(lambda: LOGIN_RATE)
def auth_login(request: Request, body: LoginRequest, response: Response):
    if auth.enabled():
        if not auth.verify_code(body.code, os.environ["ACCESS_CODE_HASH"]):
            raise HTTPException(401, "That access code is not right.")
        response.set_cookie(auth.COOKIE, auth.make_session(), **auth.cookie_kwargs())
    return {"enabled": auth.enabled(), "authenticated": True}


@app.post("/api/auth/logout")
def auth_logout(response: Response):
    response.delete_cookie(auth.COOKIE, path="/api", secure=True, httponly=True, samesite="strict")
    return {"enabled": auth.enabled(), "authenticated": not auth.enabled()}


# Database explorer


@app.get("/api/db/schema")
def db_schema():
    return explorer.schema()


@app.get("/api/db/tables/{table}")
@limiter.limit(lambda: DB_RATE)
def db_table(
    request: Request,
    table: str,
    page: int = Query(1, ge=1),
    size: int = 25,
    sort: str | None = Query(None, max_length=64),
    desc: bool = False,
    column: str | None = Query(None, max_length=64),
    value: str | None = Query(None, max_length=200),
):
    try:
        return explorer.page(table, page, size, sort, desc, column, value)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@app.get("/api/db/export.sql")
@limiter.limit(lambda: EXPORT_RATE)
def db_export(request: Request, table: str | None = Query(None, max_length=64)):
    try:
        chunks = explorer.export_sql(table)  # validates the table now, streams the rows later
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    name = f"freshorder_{table or 'database'}.sql"
    headers = {"Content-Disposition": f'attachment; filename="{name}"'}
    return StreamingResponse(chunks, media_type="application/sql", headers=headers)


@app.get("/api/db/connection")
def db_connection():
    return explorer.connection()


@app.get("/api/db/connection/uri", dependencies=[Depends(auth.require_access)])
def db_connection_uri():
    """The read-only role's full URI (password included), for evaluators with the access code."""
    return {"uri": explorer.full_uri()}


# Agent


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_CHARS)


class ChatRequest(BaseModel):
    # Which app's assistant answers: "demo" (the China ordering console, also the default for older clients) or "indo".
    app: Literal["demo", "indo"] = "demo"
    messages: list[Message] = Field(min_length=1, max_length=100)


@app.on_event("startup")
def warm_analyst() -> None:
    """Answer the template questions in the background so their first click is instant (needs an LLM key)."""
    if analyst.llm_configured() and os.environ.get("AGENT_WARM", "1") != "0":
        threading.Thread(target=analyst.warm, name="analyst-warm", daemon=True).start()


@app.post("/api/agent/chat", dependencies=[Depends(auth.require_access)])
@limiter.limit(lambda: RATE)
def chat(request: Request, body: ChatRequest):
    messages = [m.model_dump() for m in body.messages[-KEEP_MESSAGES:]]
    if messages[-1]["role"] != "user":
        raise HTTPException(422, "The last message must be from the user.")
    if (hit := analyst.cached_answer(messages, body.app)) is not None:
        return hit  # no LLM call, so it does not use the daily cap (the per-IP rate limit above still applies)
    if not daily.take():
        raise HTTPException(429, "The agent has reached its daily question limit. Please come back tomorrow.")
    try:
        return analyst.run_chat(messages, body.app)
    except Exception as e:
        log.exception("agent failed")
        if _out_of_credit(e):  # retrying cannot help, so say so
            raise HTTPException(503, OUT_OF_CREDIT) from None
        raise HTTPException(502, "The agent could not answer right now. Please try again.") from None


OUT_OF_CREDIT = (
    "The agent's AI credit is used up, so it cannot answer until the owner tops it up. "
    "Everything else (console tabs, report, database) works without it."
)


def _out_of_credit(e: BaseException | None) -> bool:
    """True for an LLM billing error anywhere in the exception chain (the agent framework wraps it).

    SumoPod answers a key past its budget with a 400 or 429 whose text says so, not with a 402.
    """
    seen = 0
    while e is not None and seen < 10:
        code = getattr(e, "status_code", None) or getattr(getattr(e, "response", None), "status_code", None)
        if code == 402 or "budget has been exceeded" in str(e).lower():
            return True
        e, seen = e.__cause__ or e.__context__, seen + 1
    return False
