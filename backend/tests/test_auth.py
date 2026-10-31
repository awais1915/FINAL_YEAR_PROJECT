"""Auth, session, RBAC and data-scope tests (run against the local PostgreSQL after `python -m app.seed`)."""
import time

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import ALGORITHM
from app.main import app

client = TestClient(app)

ACCOUNTS = {
    "student": ("student@internsync.demo", settings.demo_student_password),
    "supervisor": ("supervisor@internsync.demo", settings.demo_supervisor_password),
    "coordinator": ("coordinator@internsync.demo", settings.demo_coordinator_password),
}


def login(role: str, password: str | None = None, claimed_role: str | None = None):
    email, pw = ACCOUNTS[role]
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password or pw, "role": claimed_role or role},
    )


def auth_header(role: str) -> dict:
    return {"Authorization": f"Bearer {login(role).json()['access_token']}"}


def test_health_db_connected():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["database"] == "connected"
    assert client.get("/health/live").json() == {"status": "alive"}


def test_mode_endpoint_exposes_no_credentials():
    body = client.get("/api/auth/mode").json()
    assert body["mode"] == "demo" and body["demo"] is True
    text = client.get("/api/auth/mode").text
    for _, pw in ACCOUNTS.values():
        assert pw not in text


@pytest.mark.parametrize("role", list(ACCOUNTS))
def test_password_login_returns_matching_role(role):
    r = login(role)
    assert r.status_code == 200 and r.json()["user"]["role"] == role


@pytest.mark.parametrize("role", list(ACCOUNTS))
def test_demo_login_button_endpoint(role):
    r = client.post("/api/auth/demo-login", json={"role": role})
    assert r.status_code == 200 and r.json()["user"]["role"] == role


def test_login_wrong_password():
    assert login("student", "wrong-password").status_code == 401


def test_cannot_claim_other_role_at_login():
    assert login("student", claimed_role="coordinator").status_code == 403


def test_passwords_are_hashed_in_database():
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import User

    with SessionLocal() as db:
        for email, pw in ACCOUNTS.values():
            h = db.scalar(select(User.password_hash).where(User.email == email))
            assert h and h != pw and h.startswith("$2")  # bcrypt


def test_me_requires_valid_token():
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_expired_token_rejected():
    expired = jwt.encode({"sub": "1", "role": "student", "exp": int(time.time()) - 10},
                         settings.jwt_secret, algorithm=ALGORITHM)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401


def test_forged_role_claim_is_ignored():
    """A student token whose role claim is edited to 'coordinator' (re-signed with a wrong key or not) gets nowhere;
    even a correctly signed token with a lying claim is judged by the DB role."""
    token = login("student").json()["access_token"]
    claims = jwt.decode(token, settings.jwt_secret, algorithms=[ALGORITHM])
    forged = jwt.encode({**claims, "role": "coordinator"}, settings.jwt_secret, algorithm=ALGORITHM)
    assert client.get("/api/auth/probe/coordinator", headers={"Authorization": f"Bearer {forged}"}).status_code == 403
    bad_sig = jwt.encode({**claims, "role": "coordinator"}, "wrong-key" * 5, algorithm=ALGORITHM)
    assert client.get("/api/auth/probe/coordinator", headers={"Authorization": f"Bearer {bad_sig}"}).status_code == 401


@pytest.mark.parametrize("actor", list(ACCOUNTS))
@pytest.mark.parametrize("target", list(ACCOUNTS))
def test_rbac_matrix(actor, target):
    r = client.get(f"/api/auth/probe/{target}", headers=auth_header(actor))
    assert r.status_code == (200 if actor == target else 403)


@pytest.mark.parametrize("target", list(ACCOUNTS))
def test_probe_unauthenticated(target):
    assert client.get(f"/api/auth/probe/{target}").status_code == 401


def test_microsoft_not_configured_and_not_operational():
    assert client.get("/api/auth/microsoft/status").json()["configured"] is False
    assert client.get("/api/auth/microsoft/login").status_code == 503


# ---------------- data scope ----------------
def test_student_sees_only_own_record():
    me = client.get("/api/student/me", headers=auth_header("student")).json()
    assert [r["reg_no"] for r in me["registrations"]] == ["DEMO-0001"]


def test_student_cannot_use_other_portals():
    h = auth_header("student")
    for path in ("/api/supervisor/students", "/api/coordinator/overview", "/api/coordinator/students"):
        assert client.get(path, headers=h).status_code == 403


def test_supervisor_sees_only_assigned_students():
    r = client.get("/api/supervisor/students", headers=auth_header("supervisor")).json()
    regs = {s["reg_no"] for s in r["students"]}
    assert "DEMO-0001" in regs and {"SAMPLE-1002", "SAMPLE-1003", "SAMPLE-1004"} <= regs
    assert regs.isdisjoint({"SAMPLE-1005", "SAMPLE-1006", "SAMPLE-1007", "SAMPLE-1008"})  # other supervisor's students


def test_supervisor_cannot_open_unassigned_student():
    coord = client.get("/api/coordinator/students?q=SAMPLE-1005", headers=auth_header("coordinator")).json()
    other_reg = coord["students"][0]["registration_id"]
    assert client.get(f"/api/supervisor/students/{other_reg}", headers=auth_header("supervisor")).status_code == 404


def test_supervisor_cannot_use_coordinator_endpoints():
    h = auth_header("supervisor")
    assert client.get("/api/coordinator/overview", headers=h).status_code == 403
    assert client.get("/api/student/me", headers=h).status_code == 403


def test_coordinator_overview_and_search():
    h = auth_header("coordinator")
    ov = client.get("/api/coordinator/overview", headers=h).json()
    assert ov["total_registered"] >= 8 and ov["without_supervisor"] == 0
    assert sum(ov["by_stage"].values()) == ov["total_registered"]
    res = client.get("/api/coordinator/students?q=Hira", headers=h).json()
    assert res["total"] == 1 and res["students"][0]["name"].startswith("Hira")


def test_login_throttle_after_repeated_failures():
    from app.routers import auth as auth_router

    auth_router._FAILS.clear()
    for _ in range(5):
        assert login("student", "bad-password").status_code == 401
    assert login("student", "bad-password").status_code == 429
    auth_router._FAILS.clear()
