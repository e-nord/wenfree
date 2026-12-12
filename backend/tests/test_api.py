import re
import sqlite3
from datetime import timedelta

import pytest

import auth
from conftest import Api


def day(main, offset=0):
    return (main.clock.now().date() + timedelta(days=offset)).isoformat()


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_create_returns_keys(api):
    ev = api.create()
    assert set(ev) == {"public_id", "name", "owner_key", "share_key"}
    assert len(ev["owner_key"]) == 43
    assert len(ev["share_key"]) == 22
    assert len(ev["public_id"]) == 12
    for v in (ev["owner_key"], ev["share_key"], ev["public_id"]):
        assert re.fullmatch(r"[A-Za-z0-9_-]+", v)
    assert ev["share_key"] == auth.derive_share_key(ev["owner_key"], ev["public_id"], 0)


def test_full_flow(api, main_mod):
    ev = api.create()
    me = api.join(ev)
    assert set(me) == {"id", "display_name", "participant_key"}
    d = day(main_mod, 3)
    assert api.put_days(ev, me["participant_key"], [{"date": d, "available": True}]).status_code == 200
    # Same date again: replaced, not duplicated. Unavailable days aren't stored.
    api.put_days(ev, me["participant_key"], [{"date": d, "available": True}])
    state = api.state(ev, ev["share_key"], me["participant_key"]).json()
    assert state["name"] == "Trip"
    assert state["roles"] == ["participant", "viewer"]
    assert state["me"] == {"id": me["id"], "display_name": "Ana"}
    assert state["participants"] == [{"id": me["id"], "display_name": "Ana"}]
    assert state["availability"] == [{"participant_id": me["id"], "date": d, "available": True}]
    api.put_days(ev, me["participant_key"], [{"date": d, "available": False}])
    assert api.state(ev, ev["share_key"]).json()["availability"] == []


def test_state_never_contains_keys_or_internal_id(api):
    ev = api.create()
    me = api.join(ev)
    body = api.state(ev, ev["owner_key"], me["participant_key"]).text
    for secret in (ev["owner_key"], ev["share_key"], me["participant_key"]):
        assert secret not in body
    assert '"id":1' not in body.replace(" ", "")


def test_roles(api):
    ev = api.create()
    me = api.join(ev)
    assert api.state(ev, ev["owner_key"]).json()["roles"] == ["owner"]
    assert api.state(ev, ev["share_key"]).json()["roles"] == ["viewer"]
    only_p = api.state(ev, participant=me["participant_key"]).json()
    assert only_p["roles"] == ["participant"]
    # Viewers and owners see the link expiry; a participant-only view doesn't
    # need it (they may not hold the current share link).
    assert "share_expires_at" in only_p


# --- Authorization matrix ---

ROUTES = [
    # (method, path template, body, roles allowed)
    ("GET", "/state", None, {"owner", "viewer", "participant"}),
    ("POST", "/participants", {"display_name": "Zed"}, {"owner", "viewer"}),
    ("PUT", "/availability", {"updates": []}, {"participant"}),
    ("DELETE", "/participants/me", None, {"participant"}),
    ("GET", "/admin", None, {"owner"}),
    ("PATCH", "", {"name": "Renamed"}, {"owner"}),
    ("POST", "/share-link/rotate", None, {"owner"}),
    ("POST", "/owner-link/rotate", None, {"owner"}),
    ("POST", "/participants/{other}/reissue", None, {"owner"}),
    ("DELETE", "/participants/{other}", None, {"owner"}),
    ("DELETE", "", None, {"owner"}),
]

CREDS = [
    "none", "garbage", "wrong_key", "other_event_owner", "other_event_share", "share", "owner",
    "participant", "other_event_participant", "expired_share", "rotated_share", "rotated_owner",
    "removed_participant", "share_as_participant", "participant_as_bearer",
]


def _setup_creds(api, main, cred):
    ev = api.create("Mine")
    other = api.create("Other")
    me = api.join(ev, "Me")
    other_person = api.join(ev, "Bob")
    stranger = api.join(other, "Stranger")
    h = Api.headers
    oh = h(ev["owner_key"])
    if cred == "none":
        headers = {}
    elif cred == "garbage":
        headers = {"Authorization": "Bearer not a key!", "X-Wenfree-Participant": "x" * 500}
    elif cred == "wrong_key":
        headers = h(auth.new_key(), auth.new_key())
    elif cred == "other_event_owner":
        headers = h(other["owner_key"])
    elif cred == "other_event_share":
        headers = h(other["share_key"])
    elif cred == "share":
        headers = h(ev["share_key"])
    elif cred == "owner":
        headers = oh
    elif cred == "participant":
        headers = h(participant=me["participant_key"])
    elif cred == "other_event_participant":
        headers = h(participant=stranger["participant_key"])
    elif cred == "expired_share":
        assert api.c.patch(f"/api/events/{ev['public_id']}", json={"share_expires_in_days": 7}, headers=oh).status_code == 200
        main.clock.advance(8 * 86400)
        headers = h(ev["share_key"])
    elif cred == "rotated_share":
        assert api.c.post(f"/api/events/{ev['public_id']}/share-link/rotate", headers=oh).status_code == 200
        headers = h(ev["share_key"])
    elif cred == "rotated_owner":
        assert api.c.post(f"/api/events/{ev['public_id']}/owner-link/rotate", headers=oh).status_code == 200
        headers = h(ev["owner_key"])
    elif cred == "removed_participant":
        assert api.c.delete(f"/api/events/{ev['public_id']}/participants/{me['id']}", headers=oh).status_code == 200
        headers = h(participant=me["participant_key"])
    elif cred == "share_as_participant":
        headers = h(participant=ev["share_key"])
    elif cred == "participant_as_bearer":
        headers = h(me["participant_key"])
    roles = {
        "share": {"viewer"}, "owner": {"owner"}, "participant": {"participant"},
    }.get(cred, set())
    return ev, other_person, headers, roles


@pytest.mark.parametrize("cred", CREDS)
@pytest.mark.parametrize("method,suffix,body,allowed", ROUTES, ids=[f"{m} {p or '/'}" for m, p, _, _ in ROUTES])
def test_authorization_matrix(api, main_mod, method, suffix, body, allowed, cred):
    ev, other_person, headers, roles = _setup_creds(api, main_mod, cred)
    path = f"/api/events/{ev['public_id']}" + suffix.format(other=other_person["id"])
    r = api.c.request(method, path, json=body, headers=headers)
    if roles & allowed:
        assert r.status_code == 200, r.text
    else:
        assert r.status_code == 404, r.text
        assert r.json() == {"detail": "not_found"}


@pytest.mark.parametrize("method,suffix,body,allowed", ROUTES, ids=[f"{m} {p or '/'}" for m, p, _, _ in ROUTES])
def test_unknown_event_is_the_same_404(api, method, suffix, body, allowed):
    ev = api.create()
    path = "/api/events/doesnotexist" + suffix.format(other="x")
    r = api.c.request(method, path, json=body, headers=Api.headers(ev["owner_key"]))
    assert r.status_code == 404
    assert r.json() == {"detail": "not_found"}


def test_auth_is_checked_before_body_validation(api):
    ev = api.create()
    r = api.c.put(f"/api/events/{ev['public_id']}/availability", json={"updates": "nope"})
    assert r.status_code == 404


# --- The bug this replaces: anyone could edit anyone ---


def test_participant_cannot_edit_others(api, main_mod):
    ev = api.create()
    a = api.join(ev, "Ana")
    b = api.join(ev, "Ben")
    d = day(main_mod, 2)
    api.put_days(ev, a["participant_key"], [{"date": d, "available": True}])
    # B's key only ever writes B's row.
    api.put_days(ev, b["participant_key"], [{"date": d, "available": False}])
    avail = api.state(ev, ev["share_key"]).json()["availability"]
    assert avail == [{"participant_id": a["id"], "date": d, "available": True}]
    # The old shape with a participant id in the path doesn't exist any more.
    for key in (b["participant_key"], ev["share_key"], ev["owner_key"]):
        r = api.c.put(
            f"/api/events/{ev['public_id']}/availability/{a['id']}",
            json={"updates": [{"date": d, "available": False}]},
            headers=Api.headers(key, b["participant_key"]),
        )
        assert r.status_code in (404, 405)
    # A share or owner key alone can't write days.
    assert api.put_days(ev, None, [{"date": d, "available": False}], key=ev["owner_key"]).status_code == 404
    assert api.state(ev, ev["share_key"]).json()["availability"] == avail


def test_participant_of_other_event_cannot_write(api, main_mod):
    ev, other = api.create(), api.create("Other")
    stranger = api.join(other)
    r = api.put_days(ev, stranger["participant_key"], [{"date": day(main_mod), "available": True}], key=ev["share_key"])
    assert r.status_code == 404


# --- Rotation, expiry, lock, removal ---


def test_rotate_share_link(api):
    ev = api.create()
    me = api.join(ev)
    oh = Api.headers(ev["owner_key"])
    r = api.c.post(f"/api/events/{ev['public_id']}/share-link/rotate", headers=oh)
    new_share = r.json()["share_key"]
    assert new_share != ev["share_key"]
    assert new_share == auth.derive_share_key(ev["owner_key"], ev["public_id"], 1)
    assert api.state(ev, ev["share_key"]).status_code == 404
    assert api.state(ev, new_share).status_code == 200
    # People who joined keep access with their own key.
    assert api.state(ev, participant=me["participant_key"]).status_code == 200
    assert api.c.get(f"/api/events/{ev['public_id']}/admin", headers=oh).json()["share_key"] == new_share


def test_rotate_owner_link_changes_share_link(api):
    ev = api.create()
    r = api.c.post(f"/api/events/{ev['public_id']}/owner-link/rotate", headers=Api.headers(ev["owner_key"]))
    body = r.json()
    assert body["owner_key"] != ev["owner_key"] and body["share_key"] != ev["share_key"]
    assert api.state(ev, ev["owner_key"]).status_code == 404
    assert api.state(ev, ev["share_key"]).status_code == 404
    assert api.state(ev, body["owner_key"]).json()["roles"] == ["owner"]
    assert api.state(ev, body["share_key"]).json()["roles"] == ["viewer"]


def test_share_link_expiry(api, main_mod):
    ev = api.create()
    me = api.join(ev)
    oh = Api.headers(ev["owner_key"])
    r = api.c.patch(f"/api/events/{ev['public_id']}", json={"share_expires_in_days": 30}, headers=oh)
    assert r.json()["share_expires_in_days"] == 30 and r.json()["share_expires_at"]
    main_mod.clock.advance(29 * 86400)
    assert api.state(ev, ev["share_key"]).status_code == 200
    main_mod.clock.advance(2 * 86400)
    assert api.state(ev, ev["share_key"]).status_code == 404
    assert api.state(ev, participant=me["participant_key"]).status_code == 200
    # Rotating gives a fresh link with the same lifetime from now.
    new = api.c.post(f"/api/events/{ev['public_id']}/share-link/rotate", headers=oh).json()
    assert api.state(ev, new["share_key"]).status_code == 200
    # Back to never.
    r = api.c.patch(f"/api/events/{ev['public_id']}", json={"share_expires_in_days": None}, headers=oh)
    assert r.json()["share_expires_at"] is None
    main_mod.clock.advance(365 * 86400)
    assert api.state(ev, new["share_key"]).status_code == 200


@pytest.mark.parametrize("days", [1, 365, "7", -7])
def test_share_expiry_choices(api, days):
    ev = api.create()
    r = api.c.patch(
        f"/api/events/{ev['public_id']}", json={"share_expires_in_days": days}, headers=Api.headers(ev["owner_key"])
    )
    assert r.status_code == 422


def test_patch_rejects_unknown_fields_and_bad_names(api):
    ev = api.create()
    oh = Api.headers(ev["owner_key"])
    for body in ({"owner_key_hash": "x"}, {"name": ""}, {"name": "x" * 101}):
        assert api.c.patch(f"/api/events/{ev['public_id']}", json=body, headers=oh).status_code == 422
    r = api.c.patch(f"/api/events/{ev['public_id']}", json={"name": "New name"}, headers=oh)
    assert r.json()["name"] == "New name"
    assert api.state(ev, ev["share_key"]).json()["name"] == "New name"


def test_lock_joins(api):
    ev = api.create()
    oh = Api.headers(ev["owner_key"])
    api.c.patch(f"/api/events/{ev['public_id']}", json={"joins_locked": True}, headers=oh)
    st = api.state(ev, ev["share_key"]).json()
    assert st["joins_locked"] is True
    r = api.c.post(f"/api/events/{ev['public_id']}/participants", json={"display_name": "x"}, headers=Api.headers(ev["share_key"]))
    assert r.status_code == 403 and r.json() == {"detail": "joins_locked"}
    # The owner can still add themselves.
    api.join(ev, "Owner", key=ev["owner_key"])
    api.c.patch(f"/api/events/{ev['public_id']}", json={"joins_locked": False}, headers=oh)
    api.join(ev, "Late")


def test_remove_and_reissue_participant(api, main_mod):
    ev = api.create()
    a = api.join(ev, "Ana")
    b = api.join(ev, "Ben")
    oh = Api.headers(ev["owner_key"])
    api.put_days(ev, b["participant_key"], [{"date": day(main_mod), "available": True}])

    r = api.c.post(f"/api/events/{ev['public_id']}/participants/{a['id']}/reissue", headers=oh)
    new_key = r.json()["participant_key"]
    assert api.state(ev, participant=a["participant_key"]).status_code == 404
    assert api.state(ev, participant=new_key).json()["me"]["id"] == a["id"]

    assert api.c.delete(f"/api/events/{ev['public_id']}/participants/{b['id']}", headers=oh).status_code == 200
    assert api.state(ev, participant=b["participant_key"]).status_code == 404
    st = api.state(ev, ev["share_key"]).json()
    assert [p["id"] for p in st["participants"]] == [a["id"]]
    assert st["availability"] == []
    # Unknown or other-event participant ids: 404.
    other = api.create("Other")
    stranger = api.join(other)
    for pid in ("nope", stranger["id"]):
        assert api.c.delete(f"/api/events/{ev['public_id']}/participants/{pid}", headers=oh).status_code == 404
        assert api.c.post(f"/api/events/{ev['public_id']}/participants/{pid}/reissue", headers=oh).status_code == 404
    assert api.state(other, participant=stranger["participant_key"]).status_code == 200


def test_leave_event(api):
    ev = api.create()
    a = api.join(ev)
    r = api.c.delete(f"/api/events/{ev['public_id']}/participants/me", headers=Api.headers(participant=a["participant_key"]))
    assert r.status_code == 200
    assert api.state(ev, ev["share_key"]).json()["participants"] == []


def test_delete_event(api, main_mod):
    ev = api.create()
    a = api.join(ev)
    api.put_days(ev, a["participant_key"], [{"date": day(main_mod), "available": True}])
    assert main_mod.event_versions
    assert api.c.delete(f"/api/events/{ev['public_id']}", headers=Api.headers(ev["owner_key"])).status_code == 200
    for creds in ((ev["owner_key"], None), (ev["share_key"], None), (None, a["participant_key"])):
        assert api.state(ev, *creds).status_code == 404
    assert main_mod.event_versions == {}
    conn = sqlite3.connect(main_mod.settings.db_path)
    assert [conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("events", "participants", "availability")] == [0, 0, 0]


# --- Validation and caps ---


@pytest.mark.parametrize("name", ["", "x" * 101])
def test_event_name_limits(client, name):
    assert client.post("/api/events", json={"name": name}).status_code == 422


@pytest.mark.parametrize("name", ["", "x" * 51])
def test_display_name_limits(api, name):
    ev = api.create()
    r = api.c.post(f"/api/events/{ev['public_id']}/participants", json={"display_name": name}, headers=Api.headers(ev["share_key"]))
    assert r.status_code == 422


@pytest.mark.parametrize(
    "updates",
    [
        [{"date": "<script>", "available": True}],
        [{"date": "2026-12-20T00:00", "available": True}],
        [{"date": "9999-99-99", "available": True}],
        [{"date": "2027-02-30", "available": True}],
        [{"date": "2026-12-20", "available": True}] * 401,
    ],
)
def test_availability_validation(api, updates):
    ev = api.create()
    a = api.join(ev)
    assert api.put_days(ev, a["participant_key"], updates).status_code == 422


def test_date_window(api, main_mod):
    ev = api.create()
    k = api.join(ev)["participant_key"]
    ok = [day(main_mod, -31), day(main_mod, 730)]
    for d in ok:
        assert api.put_days(ev, k, [{"date": d, "available": True}]).status_code == 200
    for d in (day(main_mod, -32), day(main_mod, 731), "1999-01-01"):
        r = api.put_days(ev, k, [{"date": d, "available": True}])
        assert r.status_code == 422 and r.json() == {"detail": "date_out_of_range"}
        # Clearing any real date is always fine.
        assert api.put_days(ev, k, [{"date": d, "available": False}]).status_code == 200


@pytest.mark.parametrize("app_env", [{"MAX_DAYS_PER_PARTICIPANT": "3"}])
def test_days_per_participant_cap(api, main_mod):
    ev = api.create()
    k = api.join(ev)["participant_key"]
    days = [{"date": day(main_mod, i), "available": True} for i in range(3)]
    assert api.put_days(ev, k, days).status_code == 200
    r = api.put_days(ev, k, [{"date": day(main_mod, 5), "available": True}])
    assert r.status_code == 422 and r.json() == {"detail": "too_many_days"}
    # The rejected request changed nothing; swapping a day is fine.
    swap = [{"date": day(main_mod, 0), "available": False}, {"date": day(main_mod, 5), "available": True}]
    assert api.put_days(ev, k, swap).status_code == 200


@pytest.mark.parametrize("app_env", [{"MAX_PARTICIPANTS_PER_EVENT": "2"}])
def test_participant_cap(api):
    ev = api.create()
    api.join(ev, "A")
    api.join(ev, "B")
    r = api.c.post(f"/api/events/{ev['public_id']}/participants", json={"display_name": "C"}, headers=Api.headers(ev["share_key"]))
    assert r.status_code == 409 and r.json() == {"detail": "event_full"}


@pytest.mark.parametrize("app_env", [{"MAX_EVENTS_TOTAL": "2"}])
def test_events_total_cap(api):
    api.create()
    api.create()
    r = api.c.post("/api/events", json={"name": "x"})
    assert r.status_code == 503 and r.json() == {"detail": "instance_full"}


# --- Rate limits (injected clock) ---


def test_create_rate_limit(api, main_mod):
    for _ in range(5):
        api.create(ip="198.51.100.7")
    r = api.c.post("/api/events", json={"name": "x"}, headers=Api.headers(ip="198.51.100.7"))
    assert r.status_code == 429
    assert r.json() == {"detail": "rate_limited"}
    assert 1 <= int(r.headers["retry-after"]) <= 120
    # Another address isn't affected.
    api.create(ip="198.51.100.8")
    # Tokens come back over time (5 per 10 minutes = one every 2 minutes).
    main_mod.clock.advance(int(r.headers["retry-after"]))
    api.create(ip="198.51.100.7")


def test_create_daily_limit(api, main_mod):
    for _ in range(4):
        for _ in range(5):
            api.create(ip="198.51.100.9")
        main_mod.clock.advance(600)
    r = api.c.post("/api/events", json={"name": "x"}, headers=Api.headers(ip="198.51.100.9"))
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 600


@pytest.mark.parametrize("app_env", [{"RATE_JOIN": "3/600"}])
def test_join_rate_limit(api):
    ev = api.create()
    for i in range(3):
        api.join(ev, f"P{i}", ip="203.0.113.5")
    r = api.c.post(
        f"/api/events/{ev['public_id']}/participants",
        json={"display_name": "x"},
        headers=Api.headers(ev["share_key"], ip="203.0.113.5"),
    )
    assert r.status_code == 429 and "retry-after" in r.headers


@pytest.mark.parametrize("app_env", [{"RATE_JOIN_PER_EVENT": "2/3600"}])
def test_join_rate_limit_per_event(api):
    ev = api.create()
    api.join(ev, "A", ip="203.0.113.1")
    api.join(ev, "B", ip="203.0.113.2")
    r = api.c.post(
        f"/api/events/{ev['public_id']}/participants",
        json={"display_name": "C"},
        headers=Api.headers(ev["share_key"], ip="203.0.113.3"),
    )
    assert r.status_code == 429
    api.join(api.create("Other"), "C", ip="203.0.113.3")


@pytest.mark.parametrize("app_env", [{"RATE_AVAILABILITY": "2/60"}])
def test_availability_rate_limit(api, main_mod):
    ev = api.create()
    k = api.join(ev)["participant_key"]
    k2 = api.join(ev, "Ben")["participant_key"]
    for _ in range(2):
        assert api.put_days(ev, k, []).status_code == 200
    assert api.put_days(ev, k, []).status_code == 429
    assert api.put_days(ev, k2, []).status_code == 200
    main_mod.clock.advance(30)
    assert api.put_days(ev, k, []).status_code == 200


@pytest.mark.parametrize("app_env", [{"RATE_AUTH_FAILURES": "3/600"}])
def test_failed_auth_rate_limit(api, main_mod):
    ev = api.create()
    h = Api.headers(auth.new_key(), ip="192.0.2.50")
    for _ in range(3):
        assert api.c.get(f"/api/events/{ev['public_id']}/state", headers=h).status_code == 404
    r = api.c.get(f"/api/events/{ev['public_id']}/state", headers=h)
    assert r.status_code == 429 and "retry-after" in r.headers
    # Valid keys from the same address still work.
    assert api.c.get(f"/api/events/{ev['public_id']}/state", headers=Api.headers(ev["share_key"], ip="192.0.2.50")).status_code == 200


def test_rate_limit_off(make_app):
    from fastapi.testclient import TestClient

    main = make_app(RATE_CREATE_EVENT="off")
    with TestClient(main.app) as c:
        for _ in range(30):
            assert c.post("/api/events", json={"name": "x"}).status_code == 200


def test_client_ip(main_mod):
    from starlette.requests import Request

    def req(headers, peer="10.0.0.9"):
        return Request({"type": "http", "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()], "client": (peer, 1)})

    assert main_mod.client_ip(req({"X-Real-IP": "203.0.113.4"})) == "203.0.113.4"
    assert main_mod.client_ip(req({"X-Real-IP": "2001:db8::1"})) == "2001:db8::1"
    assert main_mod.client_ip(req({"X-Real-IP": "not-an-ip"})) == "10.0.0.9"
    assert main_mod.client_ip(req({})) == "10.0.0.9"


def test_client_ip_header_can_be_disabled(make_app):
    from starlette.requests import Request

    main = make_app(REAL_IP_HEADER="")
    r = Request({"type": "http", "headers": [(b"x-real-ip", b"203.0.113.4")], "client": ("10.0.0.9", 1)})
    assert main.client_ip(r) == "10.0.0.9"


# --- Cleanup (frozen time) ---


def test_cleanup(api, main_mod):
    import time as _time

    main_mod.clock.freeze(_time.time())
    active = api.create("Active")
    stale = api.create("Stale")
    empty = api.create("Empty")
    k_active = api.join(active)["participant_key"]
    k_stale = api.join(stale)["participant_key"]
    api.put_days(stale, k_stale, [{"date": day(main_mod), "available": True}])
    stale_id = main_mod.db.connect(main_mod.settings.db_path).execute(
        "SELECT id FROM events WHERE public_id = ?", (stale["public_id"],)
    ).fetchone()[0]
    assert stale_id in main_mod.event_versions

    main_mod.clock.advance(15 * 86400)
    assert main_mod.cleanup_once() == 1  # the empty one, after 14 days
    assert api.state(empty, empty["owner_key"]).status_code == 404

    main_mod.clock.advance(100 * 86400)
    api.put_days(active, k_active, [{"date": day(main_mod), "available": True}])  # activity
    main_mod.clock.advance(80 * 86400)  # stale: 195 days idle; active: 80
    assert main_mod.cleanup_once() == 1
    assert api.state(stale, stale["owner_key"]).status_code == 404
    assert api.state(active, active["owner_key"]).status_code == 200
    assert stale_id not in main_mod.event_versions
    conn = sqlite3.connect(main_mod.settings.db_path)
    assert conn.execute("SELECT count(*) FROM participants").fetchone()[0] == 1
    assert conn.execute("SELECT count(*) FROM availability").fetchone()[0] == 1


@pytest.mark.parametrize("app_env", [{"EVENT_TTL_DAYS": "2", "EMPTY_EVENT_TTL_DAYS": "1"}])
def test_cleanup_ttls_from_env(api, main_mod):
    import time as _time

    main_mod.clock.freeze(_time.time())
    ev = api.create()
    api.join(ev)
    empty = api.create()
    main_mod.clock.advance(1.5 * 86400)
    assert main_mod.cleanup_once() == 1
    assert api.state(empty, empty["owner_key"]).status_code == 404
    main_mod.clock.advance(1 * 86400)
    assert main_mod.cleanup_once() == 1


def test_rate_limiter_prunes_full_buckets(main_mod):
    from limits import Clock, RateLimiter

    clock = Clock()
    clock.freeze(1000.0)
    rl = RateLimiter(clock)
    assert rl.hit("x", "a", ((2, 10),)) is None
    assert rl.hit("x", "b", ((2, 10),)) is None
    assert len(rl) == 2
    clock.advance(10)
    rl.prune()
    assert len(rl) == 0


# --- Storage ---


def test_no_plaintext_keys_in_db(api, main_mod, tmp_path):
    ev = api.create()
    me = api.join(ev)
    api.c.post(f"/api/events/{ev['public_id']}/share-link/rotate", headers=Api.headers(ev["owner_key"]))
    keys = [ev["owner_key"], ev["share_key"], me["participant_key"], auth.derive_share_key(ev["owner_key"], ev["public_id"], 1)]
    blob = b"".join(p.read_bytes() for p in tmp_path.iterdir() if p.name.startswith("test.db"))
    assert blob
    for k in keys:
        assert k.encode() not in blob
    assert auth.key_hash(ev["owner_key"]).encode() in blob


def test_schema_version_and_wal(client, main_mod):
    conn = sqlite3.connect(main_mod.settings.db_path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 1
    assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    main_mod.db.init_db(main_mod.settings.db_path)  # idempotent
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 1


def test_refuses_pre_auth_database(tmp_path):
    import db

    path = str(tmp_path / "old.db")
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE events (id TEXT PRIMARY KEY, name TEXT, created_at DATETIME)")
    conn.commit()
    with pytest.raises(db.SchemaError, match="fresh database"):
        db.init_db(path)


def test_refuses_newer_schema(tmp_path):
    import db

    path = str(tmp_path / "new.db")
    sqlite3.connect(path).execute("PRAGMA user_version = 99")
    with pytest.raises(db.SchemaError, match="newer"):
        db.init_db(path)


def test_admin_cli(api, main_mod, capsys, monkeypatch):
    import admin_cli

    ev = api.create("CLI test")
    api.join(ev)
    assert admin_cli.main(["list"]) == 0
    out = capsys.readouterr().out
    assert ev["public_id"] in out and "CLI test" in out
    assert ev["owner_key"] not in out and ev["share_key"] not in out
    assert admin_cli.main(["delete", ev["public_id"]]) == 0
    assert api.state(ev, ev["owner_key"]).status_code == 404
    assert admin_cli.main(["delete", ev["public_id"]]) == 1


# --- Headers, CORS ---


def test_api_responses_are_not_cached(api):
    ev = api.create()
    for r in (api.c.get("/api/health"), api.state(ev, ev["share_key"]), api.state(ev, "x" * 20)):
        assert r.headers["cache-control"] == "no-store"
        assert r.headers["x-robots-tag"] == "noindex, nofollow"


def test_cors_off_by_default(client):
    r = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    pre = client.options(
        "/api/events/x/state",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,x-wenfree-participant",
        },
    )
    assert "access-control-allow-headers" not in pre.headers
    assert "access-control-allow-origin" not in pre.headers


def test_cors_when_configured(make_app):
    from fastapi.testclient import TestClient

    main = make_app(CORS_ORIGINS="https://ok.example")
    with TestClient(main.app) as c:
        pre = c.options(
            "/api/events/x/state",
            headers={
                "Origin": "https://ok.example",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization,x-wenfree-participant",
            },
        )
        assert pre.headers["access-control-allow-origin"] == "https://ok.example"
        assert "authorization" in pre.headers["access-control-allow-headers"].lower()
        bad = c.options(
            "/api/events/x/state",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
        )
        assert "access-control-allow-origin" not in bad.headers
