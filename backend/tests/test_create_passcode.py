"""Optional passcode gate on event creation (CREATE_PASSCODES)."""

import pytest
from fastapi.testclient import TestClient


def post(c, body, ip="198.51.100.7"):
    return c.post("/api/events", json=body, headers={"X-Real-IP": ip})


def test_off_by_default(client):
    assert client.get("/api/config").json() == {"create_requires_passcode": False}
    r = post(client, {"name": "Open"})
    assert r.status_code == 200
    # A stray passcode is ignored when the gate is off.
    assert post(client, {"name": "Open", "passcode": "whatever"}).status_code == 200


@pytest.fixture
def gated(make_app):
    main = make_app(CREATE_PASSCODES=" alpha-code , bravo-code ,", RATE_CREATE_EVENT="100/600")
    with TestClient(main.app) as c:
        yield c


def test_config_reports_gate(gated):
    assert gated.get("/api/config").json() == {"create_requires_passcode": True}


def test_missing_and_wrong_passcode(gated):
    r = post(gated, {"name": "X"})
    assert r.status_code == 403 and r.json()["detail"] == "passcode_required"
    r = post(gated, {"name": "X", "passcode": "nope"})
    assert r.status_code == 403 and r.json()["detail"] == "passcode_invalid"
    # Whitespace around a configured value isn't part of it, but a presented
    # code must match exactly.
    assert post(gated, {"name": "X", "passcode": " alpha-code"}).status_code == 403


@pytest.mark.parametrize("code", ["alpha-code", "bravo-code"])
def test_any_configured_passcode_works(gated, code):
    r = post(gated, {"name": "X", "passcode": code})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"public_id", "name", "owner_key", "share_key"}
    # The passcode isn't needed for anything after creation.
    st = gated.get(
        f"/api/events/{body['public_id']}/state",
        headers={"Authorization": f"Bearer {body['share_key']}"},
    )
    assert st.status_code == 200


def test_wrong_passcodes_hit_failed_auth_limit(make_app):
    main = make_app(
        CREATE_PASSCODES="alpha-code", RATE_CREATE_EVENT="100/600", RATE_AUTH_FAILURES="3/600"
    )
    with TestClient(main.app) as c:
        codes = [post(c, {"name": "X", "passcode": f"guess{i}"}).status_code for i in range(4)]
        assert codes == [403, 403, 403, 429]
        # Other addresses aren't affected.
        assert post(c, {"name": "X", "passcode": "alpha-code"}, ip="203.0.113.5").status_code == 200


def test_creation_rate_limit_applies_before_passcode(make_app):
    main = make_app(CREATE_PASSCODES="alpha-code", RATE_CREATE_EVENT="2/600")
    with TestClient(main.app) as c:
        assert post(c, {"name": "X", "passcode": "bad"}).status_code == 403
        assert post(c, {"name": "X", "passcode": "bad"}).status_code == 403
        r = post(c, {"name": "X", "passcode": "alpha-code"})
        assert r.status_code == 429 and "Retry-After" in r.headers


def test_passcode_length_capped(gated):
    assert post(gated, {"name": "X", "passcode": "a" * 201}).status_code == 422
