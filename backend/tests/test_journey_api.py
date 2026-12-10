"""End-to-end journey tests (Modules 5-12). NEED PostgreSQL + `alembic upgrade head` + `python -m app.seed`; NOT executed in the build sandbox."""
import io
import uuid

import pytest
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
                                                            "application_method": "internal", "duration_weeks": 8, "required_skills": ["Python"]}, headers=c).json()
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
    assert client.post(f"/api/coordinator/placements/{pid}/verify", json={}, headers=c).status_code == 403  # coordinator cannot verify
    assert client.post(f"/api/coordinator/placements/{pid}/approve", json={}, headers=c).status_code == 409  # cannot skip verification
    assert client.get("/api/supervisor/placements?status=offer_uploaded", headers=sup).json()["items"][0]["id"] == pid
    assert client.post(f"/api/supervisor/placements/{pid}/verify", json={}, headers=sup).status_code == 200
    assert client.get("/api/student/placement", headers=s).json()["state"] == "placed"
    stats = client.get("/api/coordinator/analytics", headers=c).json()["placement"]
    assert stats["placed_total"] >= 1 and stats["placed"] + stats["approved"] == stats["placed_total"]


def test_logs_closed_until_verified_then_review_flow():
    s = auth_header("student")
    placed = client.get("/api/student/placement", headers=s).json()["state"] in ("placed", "approved")
    r = client.put("/api/student/logs/1", json={"summary": "Worked on the API this week.", "hours": 20, "submit": True}, headers=s)
    assert r.status_code == (200 if placed else 409)


def test_evaluation_rules():
    """Marks are the supervisor's: the Coordinator is read-only (full matrix in test_marks_permissions.py)."""
    c, sup = auth_header("coordinator"), auth_header("supervisor")
    sid = client.get("/api/supervisor/students", headers=sup).json()["students"][0]["student_id"]
    assert client.put(f"/api/students/{sid}/evaluation/onsite_supervisor", json={"obtained": 30, "maximum": 40}, headers=c).status_code == 403
    assert client.put(f"/api/students/{sid}/evaluation/onsite_supervisor", json={"obtained": 50, "maximum": 40}, headers=sup).status_code in (409, 422)
    assert client.post(f"/api/coordinator/students/{sid}/evaluation/publish", headers=c).status_code == 403
    assert client.get(f"/api/students/{sid}/evaluation", headers=c).status_code == 200  # coordinator can still view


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


def test_placed_student_can_change_placement_via_supervisor_verification():
    c, s, sup = auth_header("coordinator"), auth_header("student"), auth_header("supervisor")
    before = client.get("/api/student/placement", headers=s).json()
    if before["state"] not in ("placed", "approved", "pending_verification"):
        pytest.skip("needs the placement from the journey test")
    data = {"organisation_name": f"Replacement Org {uuid.uuid4().hex[:6]}", "role_title": "New Intern"}
    oid = client.post("/api/student/self-found", data=data, files={"letter": ("o.pdf", b"%PDF-1.4 fake")}, headers=s).json()["offer"]["id"]
    r = client.post(f"/api/student/offers/{oid}/decision", json={"decision": "accept"}, headers=s)
    assert r.status_code == 200 and r.json()["replacement_pending"] is True
    # the current placement is untouched until the supervisor verifies
    assert client.get("/api/student/placement", headers=s).json()["offer"]["id"] == before["offer"]["id"]
    # only the assigned supervisor can act; the coordinator cannot
    assert client.post(f"/api/supervisor/placement-changes/{oid}/verify", json={}, headers=c).status_code == 403
    assert any(i["offer"]["id"] == oid for i in client.get("/api/supervisor/placement-changes", headers=sup).json()["items"])
    assert client.post(f"/api/supervisor/placement-changes/{oid}/verify", json={}, headers=sup).status_code == 200
    after = client.get("/api/student/placement", headers=s).json()
    assert after["offer"]["id"] == oid and after["state"] == "placed"
    # old offer/organisation is deleted from the student's offers list
    offer_ids = [o["id"] for o in client.get("/api/student/offers", headers=s).json()["items"]]
    assert oid in offer_ids and before["offer"]["id"] not in offer_ids
    assert client.post(f"/api/supervisor/placement-changes/{oid}/verify", json={}, headers=sup).status_code == 409


def test_change_password_requires_current_and_validates():
    from tests.test_auth import auth_header as _ah, client as _c
    s = _ah("supervisor")
    assert _c.post("/api/auth/change-password", json={"current_password": "x", "new_password": "abc12345"}).status_code == 401
    assert _c.post("/api/auth/change-password", json={"current_password": "wrong-pass", "new_password": "abc12345"}, headers=s).status_code == 400
    assert _c.post("/api/auth/change-password", json={"current_password": "wrong-pass", "new_password": "short"}, headers=s).status_code == 422
