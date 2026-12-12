"""Live-update stream tests against a real uvicorn server (the stream never
ends on its own, so it needs a real socket rather than TestClient)."""

import json

import httpx
import pytest

from conftest import Api

FAST = {
    "SSE_POLL_SECONDS": "0.02",
    "SSE_HEARTBEAT_SECONDS": "0.3",
    "SSE_RECHECK_SECONDS": "0.2",
    "SSE_MAX_SECONDS": "30",
}


@pytest.fixture
def app_env():
    return dict(FAST)


class Stream:
    def __init__(self, http, url, headers):
        self.cm = http.stream("GET", url, headers=headers, timeout=5)
        self.r = self.cm.__enter__()
        self.lines = self.r.iter_lines()

    def next(self):
        """Next frame as ("data"|"revoked"|"ping"|"end", payload)."""
        event, data = None, []
        for line in self.lines:
            if line == "":
                if event or data:
                    return (event or "data", json.loads("\n".join(data)) if data else None)
                continue
            if line.startswith(":"):
                return ("ping", None)
            field, _, value = line.partition(":")
            value = value[1:] if value.startswith(" ") else value
            if field == "event":
                event = value
            elif field == "data":
                data.append(value)
        return ("end", None)

    def next_data(self):
        while True:
            kind, payload = self.next()
            if kind != "ping":
                return kind, payload

    def close(self):
        self.cm.__exit__(None, None, None)


@pytest.fixture
def http(live):
    with httpx.Client(base_url=live.url) as c:
        yield c


def stream(http, ev, key=None, participant=None, ip=None):
    return Stream(http, f"/api/events/{ev['public_id']}/stream", Api.headers(key, participant, ip))


def create(http):
    r = http.post("/api/events", json={"name": "Live"})
    return r.json()


def join(http, ev, name="Ana"):
    return http.post(
        f"/api/events/{ev['public_id']}/participants", json={"display_name": name}, headers=Api.headers(ev["share_key"])
    ).json()


def test_stream_requires_a_key(http, main_mod):
    ev = create(http)
    for headers in ({}, Api.headers("x" * 22), Api.headers(participant="y" * 43)):
        r = http.get(f"/api/events/{ev['public_id']}/stream", headers=headers)
        assert r.status_code == 404
        assert r.json() == {"detail": "not_found"}


def test_stream_unknown_event_does_not_grow_state(http, main_mod):
    before = dict(main_mod.event_versions)
    r = http.get("/api/events/made-up-id/stream", headers=Api.headers("k" * 22))
    assert r.status_code == 404
    assert main_mod.event_versions == before
    assert main_mod.streams.total == 0


def test_stream_sends_state_and_updates(http, main_mod):
    ev = create(http)
    s = stream(http, ev, ev["share_key"])
    try:
        assert s.r.headers["content-type"].startswith("text/event-stream")
        assert s.r.headers["cache-control"] == "no-store"
        kind, st = s.next_data()
        assert kind == "data" and st["roles"] == ["viewer"] and st["participants"] == []
        join(http, ev)
        kind, st = s.next_data()
        assert [p["display_name"] for p in st["participants"]] == ["Ana"]
    finally:
        s.close()


def test_heartbeat(http):
    ev = create(http)
    s = stream(http, ev, ev["share_key"])
    try:
        assert s.next()[0] == "data"
        assert s.next()[0] == "ping"
    finally:
        s.close()


def test_share_rotation_revokes_viewer_stream_but_not_participant(http):
    ev = create(http)
    me = join(http, ev)
    viewer = stream(http, ev, ev["share_key"])
    member = stream(http, ev, ev["share_key"], me["participant_key"])
    try:
        assert viewer.next_data()[0] == "data"
        assert member.next_data()[0] == "data"
        http.post(f"/api/events/{ev['public_id']}/share-link/rotate", headers=Api.headers(ev["owner_key"]))
        assert viewer.next_data()[0] == "revoked"
        assert viewer.next()[0] == "end"
        kind, st = member.next_data()
        assert kind == "data" and st["roles"] == ["participant"]
    finally:
        viewer.close()
        member.close()


def test_participant_removal_revokes_stream(http):
    ev = create(http)
    me = join(http, ev)
    s = stream(http, ev, participant=me["participant_key"])
    try:
        assert s.next_data()[0] == "data"
        http.delete(f"/api/events/{ev['public_id']}/participants/{me['id']}", headers=Api.headers(ev["owner_key"]))
        assert s.next_data()[0] == "revoked"
    finally:
        s.close()


def test_event_deletion_revokes_stream(http):
    ev = create(http)
    s = stream(http, ev, ev["owner_key"])
    try:
        assert s.next_data()[0] == "data"
        http.delete(f"/api/events/{ev['public_id']}", headers=Api.headers(ev["owner_key"]))
        assert s.next_data()[0] == "revoked"
    finally:
        s.close()


def test_expiry_is_noticed_by_periodic_recheck(http, main_mod):
    ev = create(http)
    http.patch(f"/api/events/{ev['public_id']}", json={"share_expires_in_days": 7}, headers=Api.headers(ev["owner_key"]))
    s = stream(http, ev, ev["share_key"])
    try:
        assert s.next_data()[0] == "data"
        main_mod.clock.advance(8 * 86400)  # no version change: only the re-check sees it
        assert s.next_data()[0] == "revoked"
    finally:
        s.close()


@pytest.mark.parametrize("app_env", [{**FAST, "MAX_STREAMS_PER_IP": "2", "MAX_STREAMS": "3"}])
def test_stream_caps(http, main_mod):
    ev = create(http)
    open_ = []
    try:
        for _ in range(2):
            s = stream(http, ev, ev["share_key"], ip="198.51.100.1")
            assert s.r.status_code == 200
            s.next_data()
            open_.append(s)
        r = http.get(f"/api/events/{ev['public_id']}/stream", headers=Api.headers(ev["share_key"], ip="198.51.100.1"))
        assert r.status_code == 429 and r.headers["retry-after"]
        s = stream(http, ev, ev["share_key"], ip="198.51.100.2")
        assert s.r.status_code == 200
        s.next_data()
        open_.append(s)
        r = http.get(f"/api/events/{ev['public_id']}/stream", headers=Api.headers(ev["share_key"], ip="198.51.100.3"))
        assert r.status_code == 429  # global cap
        assert main_mod.streams.total == 3
    finally:
        for s in open_:
            s.close()
    # Slots are released when clients go away.
    import time

    deadline = time.monotonic() + 5
    while main_mod.streams.total and time.monotonic() < deadline:
        time.sleep(0.05)
    assert main_mod.streams.total == 0
    assert main_mod.streams.per_ip == {}


@pytest.mark.parametrize("app_env", [{**FAST, "SSE_MAX_SECONDS": "0.5"}])
def test_stream_has_a_maximum_lifetime(http, main_mod):
    ev = create(http)
    s = stream(http, ev, ev["share_key"])
    try:
        kinds = []
        while True:
            kind, _ = s.next()
            kinds.append(kind)
            if kind == "end":
                break
        assert kinds[0] == "data" and "revoked" not in kinds
    finally:
        s.close()
