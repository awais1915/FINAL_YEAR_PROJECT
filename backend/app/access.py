"""Resource-level access helpers shared by all routers (supervisor scoping, registration lookup, notifications)."""
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (Notification, Registration, Role, StudentProfile, SupervisorAssignment, SystemConfig, User)


def active_registration(db: Session, student_id: int) -> Registration | None:
    return db.scalar(select(Registration).where(Registration.student_id == student_id).order_by(Registration.id.desc()).limit(1))


def supervises(db: Session, supervisor_id: int, student_id: int) -> bool:
    return db.scalar(
        select(SupervisorAssignment.id).join(Registration, Registration.id == SupervisorAssignment.registration_id)
        .where(Registration.student_id == student_id, SupervisorAssignment.supervisor_id == supervisor_id,
               SupervisorAssignment.ended_at.is_(None)).limit(1)) is not None


def assigned_student_ids(db: Session, supervisor_id: int) -> list[int]:
    return list(db.scalars(
        select(Registration.student_id).join(SupervisorAssignment, SupervisorAssignment.registration_id == Registration.id)
        .where(SupervisorAssignment.supervisor_id == supervisor_id, SupervisorAssignment.ended_at.is_(None))))


def can_access_student(db: Session, user: User, student_id: int) -> bool:
    """Student: self. Coordinator: all. Supervisor: only students with an OPEN assignment to them."""
    if user.role is Role.coordinator:
        return True
    if user.role is Role.student:
        return user.id == student_id
    return supervises(db, user.id, student_id)


def require_student_access(db: Session, user: User, student_id: int) -> StudentProfile:
    sp = db.get(StudentProfile, student_id)
    if sp is None or not can_access_student(db, user, student_id):
        raise HTTPException(404, "Student not found")  # same answer for missing and forbidden
    return sp


def notify(db: Session, user_ids, kind: str, title: str, body: str | None = None) -> None:
    for uid in set(user_ids):
        db.add(Notification(user_id=uid, kind=kind, title=title[:200], body=(body or None) and body[:500]))


def coordinator_ids(db: Session) -> list[int]:
    return list(db.scalars(select(User.id).where(User.role == Role.coordinator, User.is_active.is_(True))))


def supervisor_of(db: Session, student_id: int) -> int | None:
    return db.scalar(
        select(SupervisorAssignment.supervisor_id).join(Registration, Registration.id == SupervisorAssignment.registration_id)
        .where(Registration.student_id == student_id, SupervisorAssignment.ended_at.is_(None)).limit(1))


def config_value(db: Session, key: str, default):
    row = db.get(SystemConfig, key)
    return row.value if row is not None else default


def store_dir(sub: str) -> Path:
    d = Path(settings.upload_dir).resolve() / sub
    d.mkdir(parents=True, exist_ok=True)
    return d


def safe_file(sub: str, stored_name: str) -> Path:
    """Resolve a stored file and make sure it stays inside the storage folder (path-traversal guard)."""
    base = store_dir(sub)
    p = (base / stored_name).resolve()
    if not p.is_relative_to(base) or not p.is_file():
        raise HTTPException(404, "File not available")
    return p
