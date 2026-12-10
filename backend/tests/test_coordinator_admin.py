"""Coordinator management, read-only reports and section analytics (DB-backed, PostgreSQL test database)."""
import uuid

from sqlalchemy import delete, select, update

from app.db import SessionLocal
from app.models import AuditLog, CoordinatorProfile, User
from app.routers.platform import generate_password, password_problems
from tests.test_auth import auth_header, client


def _cleanup(email: str) -> None:
    with SessionLocal() as db:
        uid = db.scalar(select(User.id).where(User.email == email))
        if uid:
            # the new account signs in during the test, so its own audit rows reference it; detach them like helpers.purge does
            db.execute(update(AuditLog).where(AuditLog.actor_id == uid).values(actor_id=None))
            db.execute(delete(CoordinatorProfile).where(CoordinatorProfile.user_id == uid))
            db.execute(delete(User).where(User.id == uid))
            db.commit()


def test_password_policy_and_generator():
    assert password_problems("short", "a@b.pk", "Ali Khan")
    assert password_problems("alikhan12345X", "alikhan@b.pk", "Ali Khan")
    assert password_problems("Abcdefghij1", "a@b.pk", "Ali Khan") == []
    assert all(password_problems(generate_password(), "x@y.pk", "Some One") == [] for _ in range(20))


def test_only_coordinator_creates_coordinator_password_hashed_and_audited():
    email = f"coord-{uuid.uuid4().hex[:8]}@internsync.demo"
    c, sup, st = auth_header("coordinator"), auth_header("supervisor"), auth_header("student")
    body = {"full_name": "Test Coordinator", "email": email, "password": "Abcdefghij1", "confirm_password": "Abcdefghij1"}
    assert client.post("/api/coordinator/coordinators", json=body, headers=sup).status_code == 403
    assert client.post("/api/coordinator/coordinators", json=body, headers=st).status_code == 403
    assert client.post("/api/coordinator/coordinators", json={**body, "confirm_password": "x"}, headers=c).status_code == 422
    assert client.post("/api/coordinator/coordinators", json={**body, "password": "weak", "confirm_password": "weak"}, headers=c).status_code == 422
    try:
        r = client.post("/api/coordinator/coordinators", json=body, headers=c)
        assert r.status_code == 201, r.text
        assert "Abcdefghij1" not in r.text and "password_hash" not in r.text
        assert client.post("/api/coordinator/coordinators", json={**body, "email": email.upper()}, headers=c).status_code == 409
        with SessionLocal() as db:
            u = db.scalar(select(User).where(User.email == email))
            assert u.role.value == "coordinator" and u.password_hash and u.password_hash != "Abcdefghij1"
            a = db.scalar(select(AuditLog).where(AuditLog.action == "user.create_coordinator", AuditLog.entity_id == str(u.id)))
            assert a is not None and "Abcdefghij1" not in str(a.detail)
        # the new Coordinator signs in through the normal login
        login = client.post("/api/auth/login", json={"email": email, "password": "Abcdefghij1", "role": "coordinator"})
        assert login.status_code == 200 and login.json()["user"]["role"] == "coordinator"
        assert any(x["email"] == email for x in client.get("/api/coordinator/coordinators", headers=c).json()["items"])
    finally:
        _cleanup(email)


def test_generated_password_is_returned_once():
    email = f"coord-{uuid.uuid4().hex[:8]}@internsync.demo"
    c = auth_header("coordinator")
    try:
        r = client.post("/api/coordinator/coordinators", json={"full_name": "Generated Person", "email": email, "generate_password": True}, headers=c)
        assert r.status_code == 201 and len(r.json()["initial_password"]) == 14
        assert "initial_password" not in str(client.get("/api/coordinator/coordinators", headers=c).json())
    finally:
        _cleanup(email)


def test_coordinator_cannot_review_reports_or_change_marks_and_reads_section_analytics():
    c = auth_header("coordinator")
    assert client.post("/api/review/log/1", json={"decision": "reviewed"}, headers=c).status_code == 403
    assert client.post("/api/review/report/1", json={"decision": "reviewed"}, headers=c).status_code == 403
    r = client.get("/api/coordinator/reports/section-analytics", headers=c)
    assert r.status_code == 200
    body = r.json()
    for k in ("scope", "students_count", "placement", "results", "logs", "reports", "students"):
        assert k in body
    assert client.get("/api/coordinator/reports/section-analytics?section_id=999999", headers=c).status_code == 404
    assert client.get("/api/coordinator/reports/section-analytics", headers=auth_header("supervisor")).status_code == 403
