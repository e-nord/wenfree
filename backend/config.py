"""Runtime settings, read once from the environment when the app starts."""

import os
from dataclasses import dataclass

# A rate rule is (requests, period_seconds): at most `requests` in any
# `period_seconds` window, refilled smoothly (token bucket).
Rule = tuple[int, float]


def _int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    return int(raw) if raw else default


def _float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    return float(raw) if raw else default


def parse_rules(raw: str) -> tuple[Rule, ...]:
    """Parse "5/600,20/86400" into ((5, 600.0), (20, 86400.0)); "off" disables."""
    raw = raw.strip()
    if raw.lower() in ("off", "none", "0"):
        return ()
    rules = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        count, _, period = part.partition("/")
        n, p = int(count), float(period)
        if n < 1 or p <= 0:
            raise ValueError(f"bad rate rule {part!r}")
        rules.append((n, p))
    return tuple(rules)


def _rules(name: str, default: str) -> tuple[Rule, ...]:
    return parse_rules(os.getenv(name) or default)


@dataclass(frozen=True)
class Settings:
    db_path: str
    cors_origins: tuple[str, ...]
    # Client address: the header nginx sets (X-Real-IP). Empty means use the
    # TCP peer address. Only trust it when nothing but the frontend can reach
    # the backend (see the NetworkPolicy in k8s/wenfree.yaml).
    real_ip_header: str
    # Passcodes required to create an event. Empty (the default): anyone can
    # create, subject to rate limits and caps. Set to lock creation down.
    create_passcodes: tuple[str, ...]

    event_ttl_days: int
    empty_event_ttl_days: int
    cleanup_interval: float

    max_events_total: int
    max_participants: int
    max_days_per_participant: int
    max_streams: int
    max_streams_per_ip: int

    sse_poll: float
    sse_heartbeat: float
    sse_recheck: float
    sse_max_age: float

    rate_create_event: tuple[Rule, ...]
    rate_join_ip: tuple[Rule, ...]
    rate_join_event: tuple[Rule, ...]
    rate_availability: tuple[Rule, ...]
    rate_owner: tuple[Rule, ...]
    rate_auth_fail: tuple[Rule, ...]

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            db_path=os.getenv("DB_PATH", "wenfree.db"),
            cors_origins=tuple(
                o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
            ),
            real_ip_header=os.getenv("REAL_IP_HEADER", "X-Real-IP").strip(),
            create_passcodes=tuple(
                p.strip() for p in os.getenv("CREATE_PASSCODES", "").split(",") if p.strip()
            ),
            event_ttl_days=_int("EVENT_TTL_DAYS", 180),
            empty_event_ttl_days=_int("EMPTY_EVENT_TTL_DAYS", 14),
            cleanup_interval=_float("CLEANUP_INTERVAL_SECONDS", 3600),
            max_events_total=_int("MAX_EVENTS_TOTAL", 2000),
            max_participants=_int("MAX_PARTICIPANTS_PER_EVENT", 100),
            max_days_per_participant=_int("MAX_DAYS_PER_PARTICIPANT", 800),
            # Keep MAX_STREAMS well under uvicorn's --limit-concurrency (200
            # in the Dockerfile): every open stream holds one connection.
            max_streams=_int("MAX_STREAMS", 150),
            max_streams_per_ip=_int("MAX_STREAMS_PER_IP", 10),
            sse_poll=_float("SSE_POLL_SECONDS", 0.5),
            sse_heartbeat=_float("SSE_HEARTBEAT_SECONDS", 25),
            sse_recheck=_float("SSE_RECHECK_SECONDS", 60),
            sse_max_age=_float("SSE_MAX_SECONDS", 1800),
            rate_create_event=_rules("RATE_CREATE_EVENT", "5/600,20/86400"),
            rate_join_ip=_rules("RATE_JOIN", "20/600"),
            rate_join_event=_rules("RATE_JOIN_PER_EVENT", "60/3600"),
            rate_availability=_rules("RATE_AVAILABILITY", "60/60"),
            rate_owner=_rules("RATE_OWNER_ACTIONS", "60/600"),
            rate_auth_fail=_rules("RATE_AUTH_FAILURES", "60/600"),
        )
