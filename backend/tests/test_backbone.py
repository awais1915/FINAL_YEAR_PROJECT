"""Backbone tests: route protection, production guard, policy config, constraints, audit."""
import pytest
from fastapi.routing import APIRoute
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.db import SessionLocal
from app.main import app
from app.models import AcademicSession, AuditLog, Registration, SystemConfig

PUBLIC = {"/health", "/health/live", "/api/auth/login", "/api/auth/demo-login", "/api/auth/mode",
          "/api/auth/microsoft/status", "/api/auth/microsoft/login"}


def test_every_non_public_route_requires_auth():
    """FR-004: no endpoint lacks an authorisation dependency."""
    for route in app.routes:
        if not isinstance(route, APIRoute) or route.path in PUBLIC:
            continue
        names = {d.call.__name__ for d in route.dependant.dependencies}
        assert names & {"get_current_user", "checker"}, f"unprotected route {route.path}"


def _s(**kw):
    base = dict(postgres_password="x", jwt_secret="y" * 40, cors_origins="https://app.example.org")
    base.update(kw)
    return Settings(_env_file=None, **base)


def test_production_refuses_demo_auth():
    with pytest.raises(RuntimeError):
        _s(env="production", auth_mode="demo").validate_runtime()
    with pytest.raises(RuntimeError):  # the staging flag does not unlock production
        _s(env="production", auth_mode="demo", demo_auth_staging_enabled=True).validate_runtime()


def test_staging_demo_requires_explicit_flag():
    with pytest.raises(RuntimeError):
        _s(env="staging", auth_mode="demo").validate_runtime()
    _s(env="staging", auth_mode="demo", demo_auth_staging_enabled=True).validate_runtime()


def test_microsoft_mode_requires_configuration():
    with pytest.raises(RuntimeError):
        _s(env="production", auth_mode="microsoft").validate_runtime()
    _s(env="production", auth_mode="microsoft", ms_tenant_id="t", ms_client_id="c", ms_client_secret="s",
       ms_redirect_uri="https://x/cb").validate_runtime()


def test_non_development_requires_strong_secret_and_no_wildcard_cors():
    with pytest.raises(RuntimeError):
        _s(env="staging", auth_mode="demo", demo_auth_staging_enabled=True, jwt_secret="short").validate_runtime()
    with pytest.raises(RuntimeError):
        _s(env="staging", auth_mode="demo", demo_auth_staging_enabled=True, cors_origins="*").validate_runtime()


def test_policy_weights_seeded_from_policy_and_sum_to_100():
    with SessionLocal() as db:
        w = db.get(SystemConfig, "evaluation.weights")
        assert w is not None and sum(w.value.values()) == 100
        assert w.value == {"onsite_supervisor": 40, "report_viva": 30, "faculty_evaluation": 25, "activity_log": 5}
        assert db.get(SystemConfig, "evaluation.pass_mark_percent").value == 50
        assert db.get(SystemConfig, "meetings.min_interval_days").value == 14
        # No invented official rule: the credit-hour threshold must stay unset.
        assert db.get(SystemConfig, "eligibility.min_credit_hours").value is None


def test_session_calendar_matches_handbook():
    with SessionLocal() as db:
        s = db.scalar(select(AcademicSession).where(AcademicSession.name == "SE Internship 2026"))
        assert s.calendar["report_due"] == {"1": "2026-08-14", "2": "2026-08-28", "3": "2026-09-11"}


def test_duplicate_registration_rejected_by_database():
    with SessionLocal() as db:
        existing = db.scalar(select(Registration))
        db.add(Registration(student_id=existing.student_id, session_id=existing.session_id))
        with pytest.raises(IntegrityError):
            db.flush()
        db.rollback()


def test_login_writes_audit_row():
    from tests.test_auth import login

    with SessionLocal() as db:
        before = len(db.scalars(select(AuditLog).where(AuditLog.action == "auth.login")).all())
    assert login("student").status_code == 200
    with SessionLocal() as db:
        after = len(db.scalars(select(AuditLog).where(AuditLog.action == "auth.login")).all())
    assert after == before + 1

