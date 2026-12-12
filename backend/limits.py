"""In-memory rate limiting and stream accounting.

The backend runs as a single replica (SQLite), so process memory is the
right place for this; nothing here survives a restart, which is fine.
"""

import threading
import time
from datetime import datetime, timezone

from config import Rule


class Clock:
    """Wall clock that tests can freeze or move forward."""

    def __init__(self) -> None:
        self._frozen: float | None = None
        self._offset = 0.0

    def time(self) -> float:
        base = self._frozen if self._frozen is not None else time.time()
        return base + self._offset

    def now(self) -> datetime:
        return datetime.fromtimestamp(self.time(), timezone.utc)

    def freeze(self, ts: float) -> None:
        self._frozen, self._offset = ts, 0.0

    def advance(self, seconds: float) -> None:
        self._offset += seconds


class RateLimiter:
    """Token buckets keyed by (name, rule index, key)."""

    def __init__(self, clock: Clock, max_keys: int = 50_000) -> None:
        self._clock = clock
        self._max_keys = max_keys
        # key -> (tokens, last_refill, capacity, refill_per_second)
        self._buckets: dict[tuple, tuple[float, float, float, float]] = {}
        self._lock = threading.Lock()

    def hit(self, name: str, key: str, rules: tuple[Rule, ...]) -> float | None:
        """Take one token from every rule's bucket. Returns None if allowed,
        otherwise the seconds until a retry can succeed (nothing is taken)."""
        if not rules:
            return None
        now = self._clock.time()
        with self._lock:
            current = []
            wait = 0.0
            for i, (cap, period) in enumerate(rules):
                k = (name, i, key)
                rate = cap / period
                tokens, last, _, _ = self._buckets.get(k, (float(cap), now, cap, rate))
                tokens = min(float(cap), tokens + max(0.0, now - last) * rate)
                current.append((k, tokens, cap, rate))
                if tokens < 1:
                    wait = max(wait, (1 - tokens) / rate)
            if wait > 0:
                return wait
            for k, tokens, cap, rate in current:
                self._buckets[k] = (tokens - 1, now, cap, rate)
            if len(self._buckets) > self._max_keys:
                self._prune_locked(now)
        return None

    def prune(self) -> None:
        with self._lock:
            self._prune_locked(self._clock.time())

    def _prune_locked(self, now: float) -> None:
        # A bucket that has refilled completely is the same as no bucket.
        for k, (tokens, last, cap, rate) in list(self._buckets.items()):
            if tokens + (now - last) * rate >= cap:
                del self._buckets[k]

    def __len__(self) -> int:
        return len(self._buckets)


class StreamSlot:
    def __init__(self, owner: "StreamSlots", ip: str) -> None:
        self._owner, self._ip, self._released = owner, ip, False

    def release(self) -> None:
        if not self._released:
            self._released = True
            self._owner._release(self._ip)


class StreamSlots:
    """Counts open event streams, in total and per client address."""

    def __init__(self, max_total: int, max_per_ip: int) -> None:
        self.max_total, self.max_per_ip = max_total, max_per_ip
        self.total = 0
        self.per_ip: dict[str, int] = {}
        self._lock = threading.Lock()

    def acquire(self, ip: str) -> StreamSlot | None:
        with self._lock:
            if self.total >= self.max_total or self.per_ip.get(ip, 0) >= self.max_per_ip:
                return None
            self.total += 1
            self.per_ip[ip] = self.per_ip.get(ip, 0) + 1
            return StreamSlot(self, ip)

    def _release(self, ip: str) -> None:
        with self._lock:
            self.total -= 1
            n = self.per_ip.get(ip, 0) - 1
            if n > 0:
                self.per_ip[ip] = n
            else:
                self.per_ip.pop(ip, None)
