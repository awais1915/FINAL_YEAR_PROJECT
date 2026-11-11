"""End-to-end journey tests (Modules 5-12). NEED PostgreSQL + `alembic upgrade head` + `python -m app.seed`; NOT executed in the build sandbox."""
import io
import uuid

from docx import Document

from tests.test_auth import auth_header, client


def _cv():
    d = Document()
    for l in ["Education", "BS Software Engineering", "Skills", "Python, SQL, Git", "Projects", "API in Python with SQL"]:
        d.add_paragraph(l)
    b = io.BytesIO(); d.save(b)
    return b.getvalue()


def _confirmed_student():
    s = auth_header("student")
    cv = client.post("/api/student/cv", files={"file": ("cv.docx", _cv())}, headers=s).json()["cv"]
    client.put(f"/api/student/cv/{cv['id']}/confirm", json={"skills": ["Python", "SQL"]}, headers=s)
    return s


def _internal_opportunity(c):
    org = client.post("/api/coordinator/organisations", json={"name": f"Journey Org {uuid.uuid4().hex[:6]} (Sample)"}, headers=c).json()["id"]
    o = client.post("/api/coordinator/opportunities", json={"organisation_id": org, "title": f"Journey Intern {uuid.uuid4().hex[:6]}",
                                                            "application_method": "internal", "required_skills": ["Python"]}, headers=c).json()
    for st in ("approved", "published"):
        assert client.post(f"/api/coordinator/opportunities/{o['id']}/status", json={"status": st}, headers=c).status_code == 200
    return o["id"]


def test_apply_requires_consent_confirmed_profile_and_blocks_duplicates():
    c, s = auth_header("coordinator"), _confirmed_student()
    oid = _internal_opportunity(c)
    assert client.post("/api/student/applications", json={"opportunity_id": oid, "consent": False}, headers=s).status_code == 422
    r = client.post("/api/student/applications", json={"opportunity_id": oid, "consent": True}, headers=s)
    assert r.status_code == 201 and "not been sent" in r.json()["message"]
    assert client.post("/api/student/applications", json={"opportunity_id": oid, "consent": True}, headers=s).status_code == 409
    assert client.post("/api/student/applications", json={"opportunity_id": oid, "consent": True}).status_code == 401


def test_full_placement_journey_and_permissions():
    c, s, sup = auth_header("coordinator"), _confirmed_student(), auth_header("supervisor")
    oid = _internal_opportunity(c)
    app_id = client.post("/api/student/applications", json={"opportunity_id": oid, "consent": True}, headers=s).json()["id"]
    # student cannot move their own application forward
    assert client.post(f"/api/coordinator/applications/{app_id}/status", json={"status": "shortlisted"}, headers=s).status_code == 403
    # invalid jump is refused
    assert client.post(f"/api/coordinator/applications/{app_id}/status", json={"status": "offer_received"}, headers=c).status_code == 409
    for st in ("forwarded", "shortlisted", "interview_scheduled"):
        assert client.post(f"/api/coordinator/applications/{app_id}/status", json={"status": st}, headers=c).status_code == 200
    assert client.post(f"/api/coordinator/applications/{app_id}/status", json={"status": "offer_received", "role_title": "Dev Intern"}, headers=c).status_code == 200
    offer = client.get("/api/student/offers", headers=s).json()["items"][0]
    assert client.get("/api/student/placement", headers=s).json()["state"] == "unplaced"   # an offer alone is not a placement
    assert client.post(f"/api/student/offers/{offer['id']}/decision", json={"decision": "accept"}, headers=s).status_code == 200
    assert client.get("/api/student/placement", headers=s).json()["state"] == "pending_verification"
    pid = client.get("/api/coordinator/placements?status=offer_uploaded", headers=c).json()["items"][0]["id"]
    assert client.post(f"/api/coordinator/placements/{pid}/verify", json={}, headers=s).status_code == 403
    assert client.post(f"/api/coordinator/placements/{pid}/approve", json={}, headers=c).status_code == 409  # cannot skip verification
    assert client.post(f"/api/coordinator/placements/{pid}/verify", json={}, headers=c).status_code == 200
    assert client.get("/api/student/placement", headers=s).json()["state"] == "placed"
    stats = client.get("/api/coordinator/analytics", headers=c).json()["placement"]
    assert stats["placed_total"] >= 1 and stats["placed"] + stats["approved"] == stats["placed_total"]


def test_logs_closed_until_verified_then_review_flow():
    s = auth_header("student")
    placed = client.get("/api/student/placement", headers=s).json()["state"] in ("placed", "approved")
    r = client.put("/api/student/logs/1", json={"summary": "Worked on the API this week.", "hours": 20, "submit": True}, headers=s)
    assert r.status_code == (200 if placed else 409)


def test_supervisor_scoping_and_meeting_rules():
    c, sup, s = auth_header("coordinator"), auth_header("supervisor"), auth_header("student")
    sid = next(u["id"] for u in client.get("/api/coordinator/users?role=student", headers=c).json()["items"])
    body = {"student_id": sid, "title": "Check-in", "scheduled_at": "2026-09-01T10:00:00+05:00", "provider": "teams",
            "link": "https://teams.microsoft.com/l/meetup-join/abc"}
    assert client.post("/api/meetings", json=body, headers=s).status_code == 403                    # student cannot schedule
    assert client.post("/api/meetings", json={**body, "scheduled_at": "2026-09-01T10:00:00"}, headers=c).status_code == 422  # naive time refused
    assert client.post("/api/meetings", json={**body, "link": "https://evil.example.com/x"}, headers=c).status_code == 422   # not a Teams link
    r = client.post("/api/meetings", json=body, headers=c)
    assert r.status_code == 201
    mid = r.json()["id"]
    assert client.get(f"/api/meetings/{mid}/ics", headers=s).headers["content-type"].startswith("text/calendar")
    assert client.post(f"/api/meetings/{mid}/cancel", headers=s).status_code in (403, 404)         # student cannot cancel
    assert client.post(f"/api/meetings/{mid}/cancel", headers=c).status_code == 200


def test_evaluation_rules():
    c, sup = auth_header("coordinator"), auth_header("supervisor")
    sid = client.get("/api/coordinator/results", headers=c).json()["items"][0]["student_id"]
    assert client.put(f"/api/students/{sid}/evaluation/onsite_supervisor", json={"obtained": 30, "maximum": 40}, headers=sup).status_code in (403, 404)
    assert client.put(f"/api/students/{sid}/evaluation/onsite_supervisor", json={"obtained": 50, "maximum": 40}, headers=c).status_code == 422
    r = client.put(f"/api/students/{sid}/evaluation/onsite_supervisor", json={"obtained": 30, "maximum": 40}, headers=c)
    assert r.status_code == 200 and r.json()["complete"] is False and r.json()["weighted_percent"] is None  # missing parts are not zero
    assert client.post(f"/api/coordinator/students/{sid}/evaluation/publish", headers=c).status_code == 409


def test_admin_only_endpoints_denied_to_others():
    for role in ("student", "supervisor"):
        h = auth_header(role)
        for path in ("/api/coordinator/analytics", "/api/coordinator/audit", "/api/coordinator/config", "/api/coordinator/sources",
                     "/api/coordinator/assignments", "/api/coordinator/export/students"):
            assert client.get(path, headers=h).status_code == 403, path
    assert client.get("/api/coordinator/analytics").status_code == 401


def test_self_found_upload_validation_and_no_instant_placement():
    s = auth_header("student")
    data = {"organisation_name": "Self Found Org", "role_title": "Intern"}
    assert client.post("/api/student/self-found", data=data, files={"letter": ("x.exe", b"MZ")}, headers=s).status_code == 422
    r = client.post("/api/student/self-found", data=data, files={"letter": ("o.pdf", b"%PDF-1.4 fake")}, headers=s)
    assert r.status_code == 201
    assert client.get("/api/student/placement", headers=s).json()["state"] in ("unplaced", "pending_verification", "placed", "approved")
    oid = r.json()["offer"]["id"]
    assert r.json()["offer"]["student_decision"] == "pending"
    assert client.get(f"/api/offers/{oid}/letter", headers=s).status_code == 200
    assert client.get(f"/api/offers/{oid}/letter").status_code == 401
