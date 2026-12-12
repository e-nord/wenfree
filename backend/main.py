"""wenfree API.

Access is by capability links (see SECURITY.md). Each event has an owner key,
a share key derived from it, and one key per participant. Keys arrive only in
request headers, `Authorization: Bearer <owner or share key>` and
`X-Wenfree-Participant: <participant key>`, never in paths or query strings,
so they can't end up in access logs. Any authorization failure is a 404
indistinguishable from an unknown event.
"""

import asyncio
import hmac
import ipaddress
import json
import logging
import math
import secrets
import sqlite3
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Annotated, Iterator, List, Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.background import BackgroundTask

import auth
import db
from config import Settings
from limits import Clock, RateLimiter, StreamSlots

log = logging.getLogger("uvicorn.error")

settings = Settings.from_env()
clock = Clock()
limiter = RateLimiter(clock)
streams = StreamSlots(settings.max_streams, settings.max_streams_per_ip)

PARTICIPANT_HEADER = "X-Wenfree-Participant"
DATE_PAST_DAYS = 31
DATE_FUTURE_DAYS = 2 * 365
SHARE_EXPIRY_CHOICES = (7, 30, 90)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db(settings.db_path)
    task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="wenfree API", lifespan=lifespan, docs_url=None, redoc_url=None)

# The frontend reaches the API through its own /wenfree/api proxy (same
# origin), so CORS is off unless CORS_ORIGINS lists other allowed origins.
# With CORS off, a cross-site page can't send the custom auth headers at all
# (the preflight fails), which is why no CSRF token is needed.
if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "Authorization", PARTICIPANT_HEADER],
    )


class ApiHeaders:
    """Pure ASGI middleware (streams pass straight through): API responses can
    carry keys, so nothing may cache them, and nothing should index them."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            return await self.app(scope, receive, send)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append((b"cache-control", b"no-store"))
                headers.append((b"x-robots-tag", b"noindex, nofollow"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)


app.add_middleware(ApiHeaders)


# --- Change notification for streams ---

_versions_lock = threading.Lock()
# Internal event id -> version. Entries are created on the first change and
# removed when the event is deleted, so made-up ids never add entries.
event_versions: dict[int, int] = {}
# Bumped on every deletion so streams of deleted events notice at once.
deletions = 0


def bump_event_version(event_id: int) -> None:
    with _versions_lock:
        event_versions[event_id] = event_versions.get(event_id, 0) + 1


def forget_event_version(event_id: int) -> None:
    global deletions
    with _versions_lock:
        event_versions.pop(event_id, None)
        deletions += 1


# --- Helpers ---


def now_iso() -> str:
    return clock.now().isoformat(timespec="seconds")


def client_ip(request: Request) -> str:
    if settings.real_ip_header:
        raw = request.headers.get(settings.real_ip_header, "").strip()
        if raw:
            try:
                return str(ipaddress.ip_address(raw))
            except ValueError:
                pass
    return request.client.host if request.client else "unknown"


def not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="not_found")


def too_many(wait: float) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail="rate_limited",
        headers={"Retry-After": str(max(1, math.ceil(wait)))},
    )


def rate_limit(name: str, key: str, rules) -> None:
    wait = limiter.hit(name, key, rules)
    if wait is not None:
        raise too_many(wait)


def auth_failed(request: Request) -> HTTPException:
    # Failures are rate-limited per address; successes are not affected.
    wait = limiter.hit("auth_fail", client_ip(request), settings.rate_auth_fail)
    return too_many(wait) if wait is not None else not_found()


def touch(conn: sqlite3.Connection, event_id: int) -> None:
    conn.execute("UPDATE events SET last_activity_at = ? WHERE id = ?", (now_iso(), event_id))


# --- Authorization ---


@dataclass
class EventCtx:
    conn: sqlite3.Connection
    event: sqlite3.Row
    roles: frozenset[str]
    participant: Optional[sqlite3.Row]
    bearer: Optional[str]

    @property
    def id(self) -> int:
        return self.event["id"]


def resolve(
    conn: sqlite3.Connection, public_id: str, bearer: Optional[str], participant_key: Optional[str]
) -> Optional[EventCtx]:
    """Roles the presented keys grant on this event, or None for no access."""
    if not auth.valid_public_id(public_id):
        return None
    event = conn.execute("SELECT * FROM events WHERE public_id = ?", (public_id,)).fetchone()
    if event is None:
        return None
    roles = set()
    if bearer:
        if auth.key_matches(event["owner_key_hash"], bearer):
            roles.add("owner")
        elif auth.key_matches(event["share_key_hash"], bearer):
            expires = event["share_expires_at"]
            if expires is None or now_iso() < expires:
                roles.add("viewer")
    participant = None
    if auth.well_formed(participant_key):
        participant = conn.execute(
            "SELECT id, display_name FROM participants WHERE event_id = ? AND token_hash = ?",
            (event["id"], auth.key_hash(participant_key)),
        ).fetchone()
        if participant is not None:
            roles.add("participant")
    if not roles:
        return None
    return EventCtx(conn, event, frozenset(roles), participant, bearer)


def _credentials(request: Request) -> tuple[Optional[str], Optional[str]]:
    bearer = auth.bearer_token(request.headers.get("authorization"))
    pkey = request.headers.get(PARTICIPANT_HEADER)
    return bearer, (pkey.strip() if pkey else None)


def event_auth(public_id: str, request: Request) -> Iterator[EventCtx]:
    """Dependency for every /api/events/{public_id} route."""
    conn = db.connect(settings.db_path)
    try:
        ctx = resolve(conn, public_id, *_credentials(request))
        if ctx is None:
            raise auth_failed(request)
        yield ctx
    finally:
        conn.close()


Ctx = Annotated[EventCtx, Depends(event_auth)]


def require(ctx: EventCtx, request: Request, *roles: str) -> None:
    if not ctx.roles.intersection(roles):
        raise auth_failed(request)


# --- Models ---
# Length and count limits keep a single request from bloating the database.


class CreateEventRequest(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=100)]
    # Only checked when CREATE_PASSCODES is set.
    passcode: Optional[Annotated[str, Field(max_length=200)]] = None


class JoinEventRequest(BaseModel):
    display_name: Annotated[str, Field(min_length=1, max_length=50)]


class AvailabilityUpdate(BaseModel):
    date: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    available: bool

    @field_validator("date")
    @classmethod
    def real_date(cls, v: str) -> str:
        date.fromisoformat(v)  # rejects 2026-02-30, 9999-99-99, ...
        return v


class SubmitAvailabilityRequest(BaseModel):
    updates: Annotated[List[AvailabilityUpdate], Field(max_length=400)]


class PatchEventRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[Annotated[str, Field(min_length=1, max_length=100)]] = None
    joins_locked: Optional[bool] = None
    # null means the share link never expires.
    share_expires_in_days: Optional[Literal[7, 30, 90]] = None


# --- State ---


def build_state(ctx: EventCtx) -> dict:
    conn, ev = ctx.conn, ctx.event
    participants = [
        {"id": r["id"], "display_name": r["display_name"]}
        for r in conn.execute(
            "SELECT id, display_name FROM participants WHERE event_id = ? ORDER BY created_at, rowid",
            (ev["id"],),
        )
    ]
    availability = [
        {"participant_id": r["participant_id"], "date": r["date"], "available": True}
        for r in conn.execute(
            "SELECT a.participant_id, a.date FROM availability a "
            "JOIN participants p ON p.id = a.participant_id WHERE p.event_id = ? "
            "ORDER BY a.date",
            (ev["id"],),
        )
    ]
    me = ctx.participant
    can_share = bool(ctx.roles & {"owner", "viewer"})
    return {
        "public_id": ev["public_id"],
        "name": ev["name"],
        "roles": sorted(ctx.roles),
        "me": {"id": me["id"], "display_name": me["display_name"]} if me else None,
        "joins_locked": bool(ev["joins_locked"]),
        "share_expires_at": ev["share_expires_at"] if can_share else None,
        "participants": participants,
        "availability": availability,
    }


def admin_view(ctx: EventCtx, event: sqlite3.Row) -> dict:
    return {
        "name": event["name"],
        "share_key": auth.derive_share_key(ctx.bearer, event["public_id"], event["share_epoch"]),
        "share_expires_at": event["share_expires_at"],
        "share_expires_in_days": event["share_expiry_days"],
        "joins_locked": bool(event["joins_locked"]),
    }


def reload_event(ctx: EventCtx) -> sqlite3.Row:
    return ctx.conn.execute("SELECT * FROM events WHERE id = ?", (ctx.id,)).fetchone()


# --- Endpoints ---


@app.get("/api/health")
def health_check():
    return {"status": "ok"}


@app.get("/api/config")
def public_config():
    """What the frontend needs to know before calling anything else."""
    return {"create_requires_passcode": bool(settings.create_passcodes)}


def passcode_ok(presented: Optional[str]) -> bool:
    """Constant-time check against every configured passcode."""
    if not presented:
        return False
    given = auth.key_hash(presented)
    ok = False
    for code in settings.create_passcodes:
        ok |= hmac.compare_digest(given, auth.key_hash(code))
    return ok


@app.post("/api/events")
def create_event(req: CreateEventRequest, request: Request):
    # The creation limit runs first, so passcode guessing is held to it too.
    rate_limit("create_event", client_ip(request), settings.rate_create_event)
    if settings.create_passcodes and not passcode_ok(req.passcode):
        wait = limiter.hit("auth_fail", client_ip(request), settings.rate_auth_fail)
        if wait is not None:
            raise too_many(wait)
        raise HTTPException(
            status_code=403,
            detail="passcode_invalid" if req.passcode else "passcode_required",
        )
    public_id = auth.new_public_id()
    owner_key = auth.new_key(auth.OWNER_KEY_BYTES)
    share_key = auth.derive_share_key(owner_key, public_id, 0)
    now = now_iso()
    conn = db.connect(settings.db_path)
    try:
        with db.transaction(conn):
            total = conn.execute("SELECT count(*) FROM events").fetchone()[0]
            if total >= settings.max_events_total:
                raise HTTPException(status_code=503, detail="instance_full")
            conn.execute(
                "INSERT INTO events (public_id, name, owner_key_hash, share_key_hash, "
                "created_at, last_activity_at) VALUES (?, ?, ?, ?, ?, ?)",
                (public_id, req.name, auth.key_hash(owner_key), auth.key_hash(share_key), now, now),
            )
    finally:
        conn.close()
    return {"public_id": public_id, "name": req.name, "owner_key": owner_key, "share_key": share_key}


@app.get("/api/events/{public_id}/state")
def fetch_event_state(ctx: Ctx):
    return build_state(ctx)


@app.post("/api/events/{public_id}/participants")
def join_event(req: JoinEventRequest, request: Request, ctx: Ctx):
    require(ctx, request, "viewer", "owner")
    if ctx.event["joins_locked"] and "owner" not in ctx.roles:
        raise HTTPException(status_code=403, detail="joins_locked")
    rate_limit("join", client_ip(request), settings.rate_join_ip)
    rate_limit("join_event", str(ctx.id), settings.rate_join_event)
    key = auth.new_key(auth.PARTICIPANT_KEY_BYTES)
    participant_id = secrets.token_urlsafe(9)
    conn = ctx.conn
    with db.transaction(conn):
        n = conn.execute("SELECT count(*) FROM participants WHERE event_id = ?", (ctx.id,)).fetchone()[0]
        if n >= settings.max_participants:
            raise HTTPException(status_code=409, detail="event_full")
        conn.execute(
            "INSERT INTO participants (id, event_id, display_name, token_hash, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (participant_id, ctx.id, req.display_name, auth.key_hash(key), now_iso()),
        )
        touch(conn, ctx.id)
    bump_event_version(ctx.id)
    return {"id": participant_id, "display_name": req.display_name, "participant_key": key}


@app.put("/api/events/{public_id}/availability")
def submit_availability(req: SubmitAvailabilityRequest, request: Request, ctx: Ctx):
    """Writes the caller's own days. There is deliberately no participant id
    in the path: the participant key says whose row this is."""
    require(ctx, request, "participant")
    pid = ctx.participant["id"]
    rate_limit("availability", pid, settings.rate_availability)

    today = clock.now().date()
    earliest, latest = today - timedelta(days=DATE_PAST_DAYS), today + timedelta(days=DATE_FUTURE_DAYS)
    final: dict[str, bool] = {}
    for u in req.updates:
        final[u.date] = u.available  # last one wins
    for d, available in final.items():
        # Clearing a day is always allowed; marking one must be near today.
        if available and not (earliest <= date.fromisoformat(d) <= latest):
            raise HTTPException(status_code=422, detail="date_out_of_range")

    conn = ctx.conn
    with db.transaction(conn):
        for d, available in final.items():
            if available:
                conn.execute(
                    "INSERT OR IGNORE INTO availability (participant_id, date) VALUES (?, ?)", (pid, d)
                )
            else:
                conn.execute("DELETE FROM availability WHERE participant_id = ? AND date = ?", (pid, d))
        n = conn.execute("SELECT count(*) FROM availability WHERE participant_id = ?", (pid,)).fetchone()[0]
        if n > settings.max_days_per_participant:
            raise HTTPException(status_code=422, detail="too_many_days")
        touch(conn, ctx.id)
    bump_event_version(ctx.id)
    return {"status": "success"}


@app.delete("/api/events/{public_id}/participants/me")
def leave_event(request: Request, ctx: Ctx):
    require(ctx, request, "participant")
    with db.transaction(ctx.conn):
        ctx.conn.execute("DELETE FROM availability WHERE participant_id = ?", (ctx.participant["id"],))
        ctx.conn.execute("DELETE FROM participants WHERE id = ?", (ctx.participant["id"],))
        touch(ctx.conn, ctx.id)
    bump_event_version(ctx.id)
    return {"status": "success"}


# --- Owner actions ---


def require_owner(ctx: EventCtx, request: Request) -> None:
    require(ctx, request, "owner")
    rate_limit("owner", client_ip(request), settings.rate_owner)


@app.get("/api/events/{public_id}/admin")
def get_admin(request: Request, ctx: Ctx):
    require(ctx, request, "owner")
    return admin_view(ctx, ctx.event)


@app.patch("/api/events/{public_id}")
def patch_event(req: PatchEventRequest, request: Request, ctx: Ctx):
    require_owner(ctx, request)
    conn = ctx.conn
    with db.transaction(conn):
        if req.name is not None:
            conn.execute("UPDATE events SET name = ? WHERE id = ?", (req.name, ctx.id))
        if req.joins_locked is not None:
            conn.execute("UPDATE events SET joins_locked = ? WHERE id = ?", (int(req.joins_locked), ctx.id))
        if "share_expires_in_days" in req.model_fields_set:
            days = req.share_expires_in_days
            expires = (clock.now() + timedelta(days=days)).isoformat(timespec="seconds") if days else None
            conn.execute(
                "UPDATE events SET share_expiry_days = ?, share_expires_at = ? WHERE id = ?",
                (days, expires, ctx.id),
            )
        touch(conn, ctx.id)
    bump_event_version(ctx.id)
    return admin_view(ctx, reload_event(ctx))


@app.delete("/api/events/{public_id}")
def delete_event(request: Request, ctx: Ctx):
    require_owner(ctx, request)
    with db.transaction(ctx.conn):
        db.delete_event(ctx.conn, ctx.id)
    forget_event_version(ctx.id)
    return {"status": "deleted"}


@app.post("/api/events/{public_id}/share-link/rotate")
def rotate_share_link(request: Request, ctx: Ctx):
    """Old share links stop working at once; people who joined keep access
    through their own participant keys. A link expiry restarts from now."""
    require_owner(ctx, request)
    ev = ctx.event
    epoch = ev["share_epoch"] + 1
    share_key = auth.derive_share_key(ctx.bearer, ev["public_id"], epoch)
    days = ev["share_expiry_days"]
    expires = (clock.now() + timedelta(days=days)).isoformat(timespec="seconds") if days else None
    with db.transaction(ctx.conn):
        ctx.conn.execute(
            "UPDATE events SET share_epoch = ?, share_key_hash = ?, share_expires_at = ? WHERE id = ?",
            (epoch, auth.key_hash(share_key), expires, ctx.id),
        )
        touch(ctx.conn, ctx.id)
    bump_event_version(ctx.id)
    return {"share_key": share_key, "share_expires_at": expires}


@app.post("/api/events/{public_id}/owner-link/rotate")
def rotate_owner_link(request: Request, ctx: Ctx):
    """A new owner key. The share key is derived from it, so it changes too."""
    require_owner(ctx, request)
    ev = ctx.event
    owner_key = auth.new_key(auth.OWNER_KEY_BYTES)
    share_key = auth.derive_share_key(owner_key, ev["public_id"], ev["share_epoch"])
    with db.transaction(ctx.conn):
        ctx.conn.execute(
            "UPDATE events SET owner_key_hash = ?, share_key_hash = ? WHERE id = ?",
            (auth.key_hash(owner_key), auth.key_hash(share_key), ctx.id),
        )
        touch(ctx.conn, ctx.id)
    bump_event_version(ctx.id)
    return {"owner_key": owner_key, "share_key": share_key}


@app.delete("/api/events/{public_id}/participants/{participant_id}")
def remove_participant(participant_id: str, request: Request, ctx: Ctx):
    require_owner(ctx, request)
    with db.transaction(ctx.conn):
        cur = ctx.conn.execute(
            "SELECT id FROM participants WHERE id = ? AND event_id = ?", (participant_id, ctx.id)
        ).fetchone()
        if cur is None:
            raise not_found()
        ctx.conn.execute("DELETE FROM availability WHERE participant_id = ?", (participant_id,))
        ctx.conn.execute("DELETE FROM participants WHERE id = ?", (participant_id,))
        touch(ctx.conn, ctx.id)
    bump_event_version(ctx.id)
    return {"status": "success"}


@app.post("/api/events/{public_id}/participants/{participant_id}/reissue")
def reissue_participant(participant_id: str, request: Request, ctx: Ctx):
    """New personal link for someone who lost theirs; the old one stops working."""
    require_owner(ctx, request)
    key = auth.new_key(auth.PARTICIPANT_KEY_BYTES)
    with db.transaction(ctx.conn):
        cur = ctx.conn.execute(
            "UPDATE participants SET token_hash = ? WHERE id = ? AND event_id = ?",
            (auth.key_hash(key), participant_id, ctx.id),
        )
        if cur.rowcount == 0:
            raise not_found()
        touch(ctx.conn, ctx.id)
    bump_event_version(ctx.id)
    return {"participant_key": key}


# --- Live updates (Server-Sent Events over fetch) ---


def _state_for(public_id: str, bearer: Optional[str], pkey: Optional[str]) -> Optional[dict]:
    conn = db.connect(settings.db_path)
    try:
        ctx = resolve(conn, public_id, bearer, pkey)
        return build_state(ctx) if ctx else None
    finally:
        conn.close()


def _frame(state: dict) -> str:
    return f"data: {json.dumps(state, separators=(',', ':'))}\n\n"


async def event_stream(event_id: int, public_id: str, bearer, pkey, slot, first: dict):
    """State frames on every change; re-checks the keys on every change and at
    least every SSE_RECHECK_SECONDS, and ends with `event: revoked` once they
    no longer grant access. Closes after SSE_MAX_SECONDS; clients reconnect."""
    try:
        with _versions_lock:
            seen = (event_versions.get(event_id, 0), deletions)
        yield _frame(first)
        started = last_check = last_sent = time.monotonic()
        while True:
            await asyncio.sleep(settings.sse_poll)
            now = time.monotonic()
            if now - started >= settings.sse_max_age:
                return
            with _versions_lock:
                current = (event_versions.get(event_id, 0), deletions)
            changed = current != seen
            if changed or now - last_check >= settings.sse_recheck:
                state = await run_in_threadpool(_state_for, public_id, bearer, pkey)
                last_check = now
                if state is None:
                    yield "event: revoked\ndata: {}\n\n"
                    return
                if current[0] != seen[0]:
                    yield _frame(state)
                    last_sent = now
                seen = current
            if now - last_sent >= settings.sse_heartbeat:
                yield ": ping\n\n"
                last_sent = now
    finally:
        slot.release()


@app.get("/api/events/{public_id}/stream")
async def stream_event_state(public_id: str, request: Request):
    bearer, pkey = _credentials(request)

    def first_state():
        conn = db.connect(settings.db_path)
        try:
            ctx = resolve(conn, public_id, bearer, pkey)
            return (ctx.id, build_state(ctx)) if ctx else None
        finally:
            conn.close()

    found = await run_in_threadpool(first_state)
    if found is None:
        raise auth_failed(request)
    slot = streams.acquire(client_ip(request))
    if slot is None:
        raise HTTPException(status_code=429, detail="too_many_streams", headers={"Retry-After": "30"})
    event_id, state = found
    return StreamingResponse(
        event_stream(event_id, public_id, bearer, pkey, slot, state),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no"},
        # Belt and braces: the generator releases the slot too (idempotent).
        background=BackgroundTask(slot.release),
    )


# --- Cleanup ---


def cleanup_once() -> int:
    """Delete events with no activity for EVENT_TTL_DAYS, and events nobody
    joined within EMPTY_EVENT_TTL_DAYS. Returns how many were deleted."""
    now = clock.now()
    stale = (now - timedelta(days=settings.event_ttl_days)).isoformat(timespec="seconds")
    empty = (now - timedelta(days=settings.empty_event_ttl_days)).isoformat(timespec="seconds")
    conn = db.connect(settings.db_path)
    deleted = 0
    try:
        ids = [
            r["id"]
            for r in conn.execute(
                "SELECT id FROM events WHERE last_activity_at < ? OR (created_at < ? AND NOT EXISTS "
                "(SELECT 1 FROM participants p WHERE p.event_id = events.id))",
                (stale, empty),
            )
        ]
        for event_id in ids:
            with db.transaction(conn):
                db.delete_event(conn, event_id)
            forget_event_version(event_id)
            deleted += 1
    finally:
        conn.close()
    limiter.prune()
    return deleted


async def _cleanup_loop() -> None:
    while True:
        try:
            n = await run_in_threadpool(cleanup_once)
            if n:
                log.info("cleanup: deleted %d inactive events", n)
        except Exception:  # keep the loop alive; the next run retries
            log.exception("cleanup failed")
        await asyncio.sleep(settings.cleanup_interval)
