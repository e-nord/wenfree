import importlib

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "test.db"))
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    import main
    importlib.reload(main)
    with TestClient(main.app) as c:
        yield c


def make_event(client, name="Trip"):
    r = client.post("/api/events", json={"name": name})
    assert r.status_code == 200
    return r.json()["id"]


def join(client, event_id, name="Ana"):
    r = client.post(f"/api/events/{event_id}/participants", json={"display_name": name})
    assert r.status_code == 200
    return r.json()["id"]


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_full_flow(client):
    event_id = make_event(client)
    pid = join(client, event_id)
    r = client.put(
        f"/api/events/{event_id}/availability/{pid}",
        json={"updates": [{"date": "2026-12-20", "available": True}]},
    )
    assert r.status_code == 200
    # Updating the same date again replaces it rather than duplicating it.
    client.put(
        f"/api/events/{event_id}/availability/{pid}",
        json={"updates": [{"date": "2026-12-20", "available": False}]},
    )
    state = client.get(f"/api/events/{event_id}/state").json()
    assert state["name"] == "Trip"
    assert [p["display_name"] for p in state["participants"]] == ["Ana"]
    assert state["availability"] == [
        {"participant_id": pid, "date": "2026-12-20", "available": False}
    ]


def test_unknown_event_and_participant(client):
    assert client.get("/api/events/nope/state").status_code == 404
    assert client.post("/api/events/nope/participants", json={"display_name": "x"}).status_code == 404
    event_id = make_event(client)
    other = make_event(client, "Other")
    pid = join(client, other)
    # A participant of one event can't write to another event.
    r = client.put(
        f"/api/events/{event_id}/availability/{pid}",
        json={"updates": [{"date": "2026-12-20", "available": True}]},
    )
    assert r.status_code == 404


@pytest.mark.parametrize("name", ["", "x" * 101])
def test_event_name_limits(client, name):
    assert client.post("/api/events", json={"name": name}).status_code == 422


@pytest.mark.parametrize("name", ["", "x" * 51])
def test_display_name_limits(client, name):
    event_id = make_event(client)
    r = client.post(f"/api/events/{event_id}/participants", json={"display_name": name})
    assert r.status_code == 422


@pytest.mark.parametrize(
    "updates",
    [
        [{"date": "<script>", "available": True}],
        [{"date": "2026-12-20T00:00", "available": True}],
        [{"date": "2026-12-20", "available": True}] * 401,
    ],
)
def test_availability_limits(client, updates):
    event_id = make_event(client)
    pid = join(client, event_id)
    r = client.put(f"/api/events/{event_id}/availability/{pid}", json={"updates": updates})
    assert r.status_code == 422


def test_stream_unknown_event_does_not_grow_state(client):
    import main

    with client.stream("GET", "/api/events/made-up-id/stream") as r:
        body = "".join(r.iter_text())
    assert "Event not found" in body
    assert "made-up-id" not in main.event_versions


def test_cors_off_by_default(client):
    r = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
