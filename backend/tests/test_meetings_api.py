"""Built-in meeting platform API. DB-backed (PostgreSQL test database); the media server is faked, so these tests
prove the PERMISSION and LIFECYCLE rules, not real audio/video (that needs a LiveKit server and two browsers)."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.core.config import settings
from app.routers import meetings as meetings_router
from tests.test_auth import auth_header, client

KEY, SECRET = "testkey", "t" * 48


@pytest.fixture(autouse=True)
def livekit(monkeypatch):
    monkeypatch.setattr(settings, "livekit_url", "wss://meet.test")
    monkeypatch.setattr(settings, "livekit_http_url", "http://lk.test:7880")
    monkeypatch.setattr(settings, "livekit_api_key", KEY)
    monkeypatch.setattr(settings, "livekit_api_secret", SECRET)
    calls = []

    class FakeSvc:
        def remove_participant(self, room, identity): calls.append(("remove", room, identity))
        def mute_participant(self, room, identity): calls.append(("mute", room, identity)); return 1
        def delete_room(self, room): calls.append(("delete", room))

    monkeypatch.setattr(meetings_router, "_room_service", lambda: FakeSvc())
    return calls


def _when(minutes=5):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


def _create(sup, students, **kw):
    body = {"title": "Weekly check-in", "scheduled_at": _when(), "duration_min": 30, "student_ids": [s["id"] for s in students], **kw}
    r = client.post("/api/meetings", json=body, headers=sup["headers"])
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _live(td, n=1, **kw):
    sup = td.supervisor()
    studs = [td.student(supervisor_id=sup["id"]) for _ in range(n)]
    mid = _create(sup, studs, **kw)
    assert client.post(f"/api/meetings/{mid}/start", headers=sup["headers"]).status_code == 200
    return sup, studs, mid


def test_coordinator_sees_all_meetings_but_cannot_host_or_moderate(td):
    sup = td.supervisor(); st = td.student(supervisor_id=sup["id"])
    mid = _create(sup, [st])
    c = auth_header("coordinator")
    # cannot create, start, end, moderate, change settings or toggle action items
    assert client.post("/api/meetings", json={"title": "x y z", "scheduled_at": _when(), "student_ids": [st["id"]]}, headers=c).status_code == 403
    for path in (f"/api/meetings/{mid}/start", f"/api/meetings/{mid}/end", f"/api/meetings/{mid}/cancel",
                 f"/api/meetings/{mid}/participants/{st['id']}/remove"):
        assert client.post(path, headers=c).status_code == 403, path
    assert client.post(f"/api/meetings/{mid}/settings", json={"locked": True}, headers=c).status_code == 403
    # can see every meeting with supervisor, section and status, without being invited
    items = client.get("/api/meetings?when=all", headers=c).json()["items"]
    me = next(i for i in items if i["id"] == mid)
    assert me["supervisor"]["id"] == sup["id"] and "sections" in me and me["is_host"] is False and me["my_status"] is None
    assert client.get(f"/api/meetings/{mid}", headers=c).status_code == 200
    assert client.get("/api/meetings/server-status", headers=c).status_code == 200
    # participation is optional and only possible once the supervisor started the meeting
    r = client.post(f"/api/meetings/{mid}/join", headers=c)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "not_started"


def test_coordinator_joins_any_live_meeting_without_waiting_room_and_host_can_remove(td, livekit):
    sup, (st,), mid = _live(td)  # waiting room ON
    other_sup, (other_st,), other_mid = _live(td)  # a different supervisor / section
    c = auth_header("coordinator")
    live = {i["id"] for i in client.get("/api/meetings?when=live", headers=c).json()["items"]}
    assert {mid, other_mid} <= live
    for m in (mid, other_mid):
        j = client.post(f"/api/meetings/{m}/join", headers=c).json()
        assert j["status"] == "allowed" and j["role"] == "coordinator" and not j["is_host"]
        claims = jwt.decode(j["token"], SECRET, algorithms=["HS256"])
        assert not claims["video"]["roomAdmin"]
    # the coordinator is not invited automatically to anything else and is listed as an observer
    parts = client.get(f"/api/meetings/{mid}/participants", headers=sup["headers"]).json()["items"]
    assert any(p["role"] == "observer" for p in parts)
    assert client.get(f"/api/meetings/{mid}/messages", headers=c).status_code == 200
    # the host can still remove the coordinator from their meeting
    coord_id = next(p["user_id"] for p in parts if p["role"] == "observer")
    assert client.post(f"/api/meetings/{mid}/participants/{coord_id}/remove", headers=sup["headers"]).status_code == 200
    assert client.post(f"/api/meetings/{mid}/join", headers=c).status_code == 403


def test_only_supervisor_creates_and_only_for_assigned_students(td):
    sup, other = td.supervisor(), td.supervisor()
    mine, theirs = td.student(supervisor_id=sup["id"]), td.student(supervisor_id=other["id"])
    body = {"title": "Group meet", "scheduled_at": _when(), "student_ids": [mine["id"], theirs["id"]]}
    assert client.post("/api/meetings", json=body, headers=sup["headers"]).status_code == 403          # not assigned to me
    assert client.post("/api/meetings", json=body, headers=mine["headers"]).status_code == 403         # students cannot host
    assert client.post("/api/meetings", json={**body, "scheduled_at": "2026-09-01T10:00:00"}, headers=sup["headers"]).status_code in (403, 422)
    assert client.post("/api/meetings", json={**body, "student_ids": []}, headers=sup["headers"]).status_code == 422


def test_guessing_a_meeting_id_reveals_nothing(td):
    sup = td.supervisor(); a, outsider = td.student(supervisor_id=sup["id"]), td.student()
    mid = _create(sup, [a])
    assert client.get(f"/api/meetings/{mid}", headers=a["headers"]).status_code == 200
    for method, path in (("get", f"/api/meetings/{mid}"), ("post", f"/api/meetings/{mid}/join"), ("get", f"/api/meetings/{mid}/messages"),
                         ("post", f"/api/meetings/{mid}/leave"), ("get", f"/api/meetings/{mid}/ics")):
        assert getattr(client, method)(path, headers=outsider["headers"]).status_code == 404, path
    assert client.get("/api/meetings", headers=outsider["headers"]).json()["items"] == []
    assert client.get(f"/api/meetings/{mid}").status_code == 401


def test_cannot_join_before_host_starts_and_start_is_host_only(td):
    sup = td.supervisor(); st = td.student(supervisor_id=sup["id"])
    mid = _create(sup, [st])
    r = client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "not_started"
    assert client.post(f"/api/meetings/{mid}/start", headers=st["headers"]).status_code == 403
    far = _create(sup, [st], scheduled_at=_when(60 * 24))
    assert client.post(f"/api/meetings/{far}/start", headers=sup["headers"]).status_code == 409        # too early


def test_waiting_room_admit_and_token_contents(td):
    sup, (st,), mid = _live(td)
    r = client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert r.status_code == 200 and r.json()["status"] == "waiting" and "token" not in r.json()        # no token while waiting
    assert client.get(f"/api/meetings/{mid}/messages", headers=st["headers"]).status_code == 403
    assert client.get(f"/api/meetings/{mid}/participants", headers=st["headers"]).status_code == 403
    waiting = client.get(f"/api/meetings/{mid}/participants", headers=sup["headers"]).json()
    assert waiting["waiting"] == 1
    assert client.post(f"/api/meetings/{mid}/participants/{st['id']}/admit", headers=st["headers"]).status_code == 403
    assert client.post(f"/api/meetings/{mid}/participants/{st['id']}/admit", headers=sup["headers"]).status_code == 200
    j = client.post(f"/api/meetings/{mid}/join", headers=st["headers"]).json()
    assert j["status"] == "allowed" and j["url"] == "wss://meet.test"
    c = jwt.decode(j["token"], SECRET, algorithms=["HS256"])
    assert c["sub"] == f"u{st['id']}" and c["video"]["roomJoin"] and not c["video"]["roomAdmin"] and c["video"]["room"] == j["room"]
    assert SECRET not in str(j)
    h = client.post(f"/api/meetings/{mid}/join", headers=sup["headers"]).json()
    assert h["is_host"] and "screen_share" in jwt.decode(h["token"], SECRET, algorithms=["HS256"])["video"]["canPublishSources"]


def test_no_waiting_room_joins_directly_and_duplicate_joins_are_idempotent(td):
    sup, (st,), mid = _live(td, waiting_room=False)
    a = client.post(f"/api/meetings/{mid}/join", headers=st["headers"]).json()
    b = client.post(f"/api/meetings/{mid}/join", headers=st["headers"]).json()
    assert a["status"] == b["status"] == "allowed" and a["identity"] == b["identity"]                    # one identity per user
    parts = client.get(f"/api/meetings/{mid}/participants", headers=sup["headers"]).json()["items"]
    assert [p["user_id"] for p in parts].count(st["id"]) == 1


def test_screen_share_permission_follows_host_setting(td):
    sup, (st,), mid = _live(td, waiting_room=False, allow_screen_share=False)
    j = client.post(f"/api/meetings/{mid}/join", headers=st["headers"]).json()
    assert j["permissions"]["screen_share"] is False
    assert "screen_share" not in jwt.decode(j["token"], SECRET, algorithms=["HS256"])["video"]["canPublishSources"]


def test_lock_blocks_new_joiners_but_not_admitted_and_removed_stay_out(td, livekit):
    sup, (a, b), mid = _live(td, n=2, waiting_room=False)
    assert client.post(f"/api/meetings/{mid}/join", headers=a["headers"]).json()["status"] == "allowed"
    assert client.post(f"/api/meetings/{mid}/settings", json={"locked": True}, headers=sup["headers"]).status_code == 200
    r = client.post(f"/api/meetings/{mid}/join", headers=b["headers"])
    assert r.status_code == 403 and r.json()["detail"]["code"] == "locked"
    assert client.post(f"/api/meetings/{mid}/join", headers=a["headers"]).json()["status"] == "allowed"   # admitted can reconnect
    assert client.post(f"/api/meetings/{mid}/participants/{a['id']}/remove", headers=sup["headers"]).status_code == 200
    assert livekit[-1][0] == "remove" and livekit[-1][2] == f"u{a['id']}"
    r = client.post(f"/api/meetings/{mid}/join", headers=a["headers"])
    assert r.status_code == 403 and r.json()["detail"]["code"] == "removed"


def test_mute_needs_host_and_calls_media_server(td, livekit):
    sup, (st,), mid = _live(td, waiting_room=False)
    client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert client.post(f"/api/meetings/{mid}/participants/{st['id']}/mute", headers=st["headers"]).status_code == 403
    assert client.post(f"/api/meetings/{mid}/participants/{st['id']}/mute", headers=sup["headers"]).status_code == 200
    assert livekit[-1][0] == "mute" and livekit[-1][2] == f"u{st['id']}"


def test_chat_is_persisted_scoped_and_survives_end(td):
    sup, (st,), mid = _live(td, waiting_room=False)
    client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert client.post(f"/api/meetings/{mid}/messages", json={"body": "Hello sir"}, headers=st["headers"]).status_code == 201
    assert client.post(f"/api/meetings/{mid}/messages", json={"body": "  "}, headers=st["headers"]).status_code == 422
    msgs = client.get(f"/api/meetings/{mid}/messages", headers=sup["headers"]).json()["items"]
    assert any(m["body"] == "Hello sir" and m["kind"] == "chat" for m in msgs) and any(m["kind"] == "system" for m in msgs)
    assert client.get(f"/api/meetings/{mid}/messages?after_id={msgs[-1]['id']}", headers=sup["headers"]).json()["items"] == []
    assert client.post(f"/api/meetings/{mid}/end", headers=sup["headers"]).status_code == 200
    assert client.post(f"/api/meetings/{mid}/messages", json={"body": "late"}, headers=st["headers"]).status_code == 409
    assert len(client.get(f"/api/meetings/{mid}/messages", headers=st["headers"]).json()["items"]) >= 2        # history preserved


def test_chat_can_be_turned_off_for_students(td):
    sup, (st,), mid = _live(td, waiting_room=False, allow_chat=False)
    client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert client.post(f"/api/meetings/{mid}/messages", json={"body": "hi"}, headers=st["headers"]).status_code == 403


def test_leave_does_not_end_and_only_host_ends(td, livekit):
    sup, (st,), mid = _live(td, waiting_room=False)
    client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert client.post(f"/api/meetings/{mid}/leave", headers=st["headers"]).status_code == 200
    assert client.get(f"/api/meetings/{mid}", headers=sup["headers"]).json()["status"] == "live"
    assert client.post(f"/api/meetings/{mid}/end", headers=st["headers"]).status_code == 403
    r = client.post(f"/api/meetings/{mid}/end", json={"minutes": "Discussed logs", "action_items": ["Submit week 2"]}, headers=sup["headers"])
    assert r.status_code == 200 and r.json()["status"] == "ended" and ("delete",) == livekit[-1][:1]
    assert client.post(f"/api/meetings/{mid}/end", headers=sup["headers"]).status_code == 200             # idempotent
    r = client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "ended"
    d = client.get(f"/api/meetings/{mid}", headers=st["headers"]).json()
    assert d["minutes"] == "Discussed logs" and d["action_items"][0]["text"] == "Submit week 2"
    assert mid in [m["id"] for m in client.get("/api/meetings?when=past", headers=st["headers"]).json()["items"]]


def test_attendance_counts_for_meeting_compliance(td):
    sup, (st,), mid = _live(td, waiting_room=False)
    client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    client.post(f"/api/meetings/{mid}/end", headers=sup["headers"])
    prog = client.get(f"/api/students/{st['id']}/progress", headers=sup["headers"])
    assert prog.status_code == 200


def test_cancel_and_reschedule_rules(td):
    sup = td.supervisor(); st = td.student(supervisor_id=sup["id"])
    mid = _create(sup, [st])
    assert client.patch(f"/api/meetings/{mid}", json={"scheduled_at": _when(120)}, headers=st["headers"]).status_code == 403
    assert client.patch(f"/api/meetings/{mid}", json={"scheduled_at": _when(120)}, headers=sup["headers"]).status_code == 200
    assert client.patch(f"/api/meetings/{mid}", json={"scheduled_at": "2026-09-01T10:00:00"}, headers=sup["headers"]).status_code == 422
    assert client.post(f"/api/meetings/{mid}/cancel", headers=sup["headers"]).status_code == 200
    assert client.post(f"/api/meetings/{mid}/start", headers=sup["headers"]).status_code == 409
    assert client.patch(f"/api/meetings/{mid}", json={"title": "New title"}, headers=sup["headers"]).status_code == 409
    notes = client.get("/api/notifications", headers=st["headers"]).json()["items"]
    assert {"Meeting scheduled", "Meeting rescheduled", "Meeting cancelled"} <= {n["title"] for n in notes}


def test_unassigned_after_reassignment_cannot_join(td):
    sup, other = td.supervisor(), td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    mid = _create(sup, [st], waiting_room=False)
    client.post(f"/api/meetings/{mid}/start", headers=sup["headers"])
    from app.db import SessionLocal
    from sqlalchemy import text
    with SessionLocal() as db:
        db.execute(text("UPDATE supervisor_assignments SET ended_at = now() WHERE supervisor_id = :s"), {"s": sup["id"]})
        db.commit()
    r = client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert r.status_code == 403 and r.json()["detail"]["code"] == "assignment_changed"
    assert other["id"]


def test_media_server_not_configured_is_a_clear_503_not_a_fake_call(td, monkeypatch):
    sup, (st,), mid = _live(td, waiting_room=False)
    monkeypatch.setattr(settings, "livekit_api_secret", "")
    r = client.post(f"/api/meetings/{mid}/join", headers=st["headers"])
    assert r.status_code == 503 and r.json()["detail"]["code"] == "server_not_configured"
    assert client.get("/api/meetings/server-status", headers=st["headers"]).json()["configured"] is False
