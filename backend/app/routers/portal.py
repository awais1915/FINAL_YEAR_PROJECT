"""Role-scoped portal data. Every endpoint enforces role (dependency) AND data scope (query filters)."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import require_roles
from app.models import (AcademicSession, Batch, Registration, Role, Section, StudentProfile, SupervisorAssignment, SupervisorProfile,
                        User)

router = APIRouter(prefix="/api", tags=["portal"])


def _student_row(reg: Registration, student: StudentProfile, user: User, supervisor: User | None) -> dict:
    return {
        "registration_id": reg.id,
        "student_id": student.user_id,
        "name": user.full_name,
        "reg_no": student.reg_no,
        "department": student.department,
        "semester": student.semester,
        "cgpa": float(student.cgpa) if student.cgpa is not None else None,
        "stage": reg.status,
        "batch_id": reg.batch_id,
        "section_id": reg.section_id,
        "supervisor": supervisor.full_name if supervisor else None,
    }


def _base_query():
    return (
        select(Registration, StudentProfile, User)
        .join(StudentProfile, StudentProfile.user_id == Registration.student_id)
        .join(User, User.id == StudentProfile.user_id)
    )


def _open_supervisor(db: Session, reg_id: int) -> User | None:
    return db.scalar(
        select(User).join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
        .where(SupervisorAssignment.registration_id == reg_id, SupervisorAssignment.ended_at.is_(None))
    )


# ---------------- Student: own data only ----------------
@router.get("/student/me")
def student_me(user: User = Depends(require_roles(Role.student)), db: Session = Depends(get_db)):
    rows = db.execute(_base_query().where(Registration.student_id == user.id)).all()  # scope: own records
    session_names = {s.id: s.name for s in db.scalars(select(AcademicSession))}
    return {
        "name": user.full_name,
        "email": user.email,
        "registrations": [
            {**_student_row(reg, sp, u, _open_supervisor(db, reg.id)), "session": session_names.get(reg.session_id)}
            for reg, sp, u in rows
        ],
    }


# ---------------- Supervisor: assigned students only ----------------
def _assigned_query(supervisor_id: int):
    return _base_query().join(
        SupervisorAssignment,
        (SupervisorAssignment.registration_id == Registration.id)
        & (SupervisorAssignment.supervisor_id == supervisor_id)
        & (SupervisorAssignment.ended_at.is_(None)),
    )


@router.get("/supervisor/students")
def supervisor_students(user: User = Depends(require_roles(Role.supervisor)), db: Session = Depends(get_db)):
    rows = db.execute(_assigned_query(user.id).order_by(User.full_name)).all()
    return {"students": [_student_row(r, sp, u, user) for r, sp, u in rows]}


@router.get("/supervisor/students/{registration_id}")
def supervisor_student(registration_id: int, user: User = Depends(require_roles(Role.supervisor)),
                       db: Session = Depends(get_db)):
    row = db.execute(_assigned_query(user.id).where(Registration.id == registration_id)).first()
    if row is None:  # 404 (not 403) so unassigned records are indistinguishable from missing ones
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Student not found")
    reg, sp, u = row
    return _student_row(reg, sp, u, user)


# ---------------- Coordinator: department-wide ----------------
@router.get("/coordinator/overview")
def coordinator_overview(user: User = Depends(require_roles(Role.coordinator)), db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(Registration)) or 0
    by_stage = dict(db.execute(select(Registration.status, func.count()).group_by(Registration.status)).all())
    with_sup = db.scalar(
        select(func.count(func.distinct(SupervisorAssignment.registration_id)))
        .where(SupervisorAssignment.ended_at.is_(None))) or 0
    workload = db.execute(
        select(User.full_name, func.count(SupervisorAssignment.id))
        .join(SupervisorProfile, SupervisorProfile.user_id == User.id)
        .outerjoin(SupervisorAssignment, (SupervisorAssignment.supervisor_id == SupervisorProfile.user_id)
                   & (SupervisorAssignment.ended_at.is_(None)))
        .group_by(User.full_name).order_by(User.full_name)
    ).all()
    by_batch = db.execute(select(func.coalesce(Batch.name, "No batch"), func.count()).select_from(Registration)
                          .outerjoin(Batch, Batch.id == Registration.batch_id).group_by(Batch.name).order_by(Batch.name)).all()
    return {
        "total_registered": total,
        "by_stage": by_stage,
        "by_batch": {n: c for n, c in by_batch},
        "unsectioned": db.scalar(select(func.count()).select_from(Registration).where(Registration.section_id.is_(None))) or 0,
        "sections": db.scalar(select(func.count()).select_from(Section)) or 0,
        "without_supervisor": total - with_sup,
        "supervisor_workload": [{"supervisor": n, "students": c} for n, c in workload],
        "note": "Stage counts come from registrations.status. Verified-placement counts arrive with the placement module.",
    }


@router.get("/coordinator/students")
def coordinator_students(
    q: str = Query("", max_length=100),
    batch_id: int | None = None,
    section_id: int | None = None,
    unsectioned: bool = False,
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: User = Depends(require_roles(Role.coordinator)),
    db: Session = Depends(get_db),
):
    stmt = _base_query()
    if batch_id:
        stmt = stmt.where(Registration.batch_id == batch_id)
    if section_id:
        stmt = stmt.where(Registration.section_id == section_id)
    if unsectioned:
        stmt = stmt.where(Registration.section_id.is_(None))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), StudentProfile.reg_no.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(User.full_name).limit(limit).offset(offset)).all()
    return {
        "total": total,
        "students": [_student_row(r, sp, u, _open_supervisor(db, r.id)) for r, sp, u in rows],
    }

