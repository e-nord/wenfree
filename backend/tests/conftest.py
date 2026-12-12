import importlib
import os
import sys
import threading
import time

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Settings that every test starts from: real limits stay on unless a test
# overrides them, but the cleanup loop doesn't fire again during a test.
BASE_ENV = {
    "CLEANUP_INTERVAL_SECONDS": "3600",
}
CLEARED = [
    "CORS_ORIGINS", "REAL_IP_HEADER", "EVENT_TTL_DAYS", "EMPTY_EVENT_TTL_DAYS",
    "MAX_EVENTS_TOTAL", "MAX_PARTICIPANTS_PER_EVENT", "MAX_DAYS_PER_PARTICIPANT",
    "MAX_STREAMS", "MAX_STREAMS_PER_IP", "SSE_POLL_SECONDS", "SSE_HEARTBEAT_SECONDS",
    "SSE_RECHECK_SECONDS", "SSE_MAX_SECONDS", "RATE_CREATE_EVENT", "RATE_JOIN",
    "RATE_JOIN_PER_EVENT", "RATE_AVAILABILITY", "RATE_OWNER_ACTIONS", "RATE_AUTH_FAILURES",
    "CREATE_PASSCODES",
]


@pytest.fixture
def make_app(tmp_path, monkeypatch):
    """Returns a function that (re)loads main with extra env settings."""

    def _make(**env):
        for k in CLEARED:
            monkeypatch.delenv(k, raising=False)
        monkeypatch.setenv("DB_PATH", str(tmp_path / "test.db"))
        for k, v in {**BASE_ENV, **env}.items():
            monkeypatch.setenv(k, str(v))
        import main

        importlib.reload(main)
        return main

    return _make


@pytest.fixture
def app_env():
    """Override in a module (or parametrize) to pass env to `client`."""
    return {}


@pytest.fixture
def main_mod(make_app, app_env):
    return make_app(**app_env)


@pytest.fixture
def client(main_mod):
    with TestClient(main_mod.app) as c:
        yield c


class Api:
    """Small helper around a client with the app's auth headers."""

    def __init__(self, client):
        self.c = client

    @staticmethod
    def headers(key=None, participant=None, ip=None):
        h = {}
        if key:
            h["Authorization"] = f"Bearer {key}"
        if participant:
            h["X-Wenfree-Participant"] = participant
        if ip:
            h["X-Real-IP"] = ip
        return h

    def create(self, name="Trip", ip=None):
        r = self.c.post("/api/events", json={"name": name}, headers=self.headers(ip=ip))
        assert r.status_code == 200, r.text
        return r.json()

    def join(self, ev, name="Ana", key=None, ip=None):
        r = self.c.post(
            f"/api/events/{ev['public_id']}/participants",
            json={"display_name": name},
            headers=self.headers(key or ev["share_key"], ip=ip),
        )
        assert r.status_code == 200, r.text
        return r.json()

    def state(self, ev, key=None, participant=None):
        return self.c.get(f"/api/events/{ev['public_id']}/state", headers=self.headers(key, participant))

    def put_days(self, ev, participant, updates, key=None):
        return self.c.put(
            f"/api/events/{ev['public_id']}/availability",
            json={"updates": updates},
            headers=self.headers(key, participant),
        )


@pytest.fixture
def api(client):
    return Api(client)


class LiveServer:
    def __init__(self, app):
        import uvicorn

        self.server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning", timeout_graceful_shutdown=1)
        )
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def __enter__(self):
        self.thread.start()
        deadline = time.monotonic() + 10
        while not self.server.started:
            if time.monotonic() > deadline:
                raise RuntimeError("server didn't start")
            time.sleep(0.02)
        port = self.server.servers[0].sockets[0].getsockname()[1]
        self.url = f"http://127.0.0.1:{port}"
        return self

    def __exit__(self, *exc):
        self.server.should_exit = True
        self.thread.join(timeout=5)


@pytest.fixture
def live(main_mod):
    with LiveServer(main_mod.app) as srv:
        yield srv
