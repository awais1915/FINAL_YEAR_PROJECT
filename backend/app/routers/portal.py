"""Role-scoped portal data. Every endpoint enforces role (dependency) AND data scope (query filters)."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from app.validation import PHONE_PATTERN, TRIMMED, clean_email
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session

from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain.analytics import placement_state
from app.models import (AcademicSession, Application, Batch, CVDocument, CVExtraction, Offer, Opportunity, Placement,
                        Registration, Role, Section, StudentProfile, SupervisorAssignment, SupervisorProfile, User)

router = APIRouter(prefix="/api", tags=["portal"])
coord = require_roles(Role.coordinator)


def _student_row(reg: Registration, student: StudentProfile, user: User, supervisor: User | None,
                 batch_names: dict[int, str] | None = None, section_names: dict[int, str] | None = None) -> dict:
    return {
        "registration_id": reg.id,
        "student_id": student.user_id,
        "name": user.full_name,
        "email": user.email,
        "personal_email": student.personal_email,
        "phone": student.phone,
        "reg_no": student.reg_no,
        "department": student.department,
        "academic_cohort": student.academic_cohort,
        "semester": student.semester,
        "cgpa": float(student.cgpa) if student.cgpa is not None else None,
        "stage": reg.status,
        "batch_id": reg.batch_id,
        "batch_name": (batch_names or {}).get(reg.batch_id) if reg.batch_id else None,
        "section_id": reg.section_id,
        "section_name": (section_names or {}).get(reg.section_id) if reg.section_id else None,
        "supervisor_id": supervisor.id if supervisor else None,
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
    cohort: str | None = Query(None, max_length=60),
    section_id: int | None = None,
    supervisor_id: int | None = None,
    unsectioned: bool = False,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(coord),
    db: Session = Depends(get_db),
):
    stmt = _base_query()
    if batch_id:
        stmt = stmt.where(Registration.batch_id == batch_id)
    if cohort and cohort.strip():
        stmt = stmt.where(func.lower(StudentProfile.academic_cohort) == cohort.strip().lower())
    if section_id:
        stmt = stmt.where(Registration.section_id == section_id)
    if unsectioned:
        stmt = stmt.where(Registration.section_id.is_(None))
    if supervisor_id:
        stmt = stmt.join(
            SupervisorAssignment,
            (SupervisorAssignment.registration_id == Registration.id)
            & (SupervisorAssignment.supervisor_id == supervisor_id)
            & (SupervisorAssignment.ended_at.is_(None)),
        )
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), StudentProfile.reg_no.ilike(like), User.email.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(User.full_name).limit(limit).offset(offset)).all()
    batch_names = {b.id: b.name for b in db.scalars(select(Batch))}
    section_names = {s.id: s.name for s in db.scalars(select(Section))}
    cohorts = [c for c in db.scalars(select(StudentProfile.academic_cohort).where(StudentProfile.academic_cohort.isnot(None)).distinct().order_by(StudentProfile.academic_cohort)) if c]
    return {
        "total": total,
        "cohorts": cohorts,
        "students": [_student_row(r, sp, u, _open_supervisor(db, r.id), batch_names, section_names) for r, sp, u in rows],
    }


@router.get("/coordinator/students/{student_id}")
def coordinator_student_detail(student_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, student_id)
    u = db.get(User, student_id)
    if sp is None or u is None:
        raise HTTPException(404, "Student not found")
    reg = db.scalar(select(Registration).where(Registration.student_id == student_id).order_by(Registration.id.desc()).limit(1))
    batch = db.get(Batch, reg.batch_id) if reg and reg.batch_id else None
    sec = db.get(Section, reg.section_id) if reg and reg.section_id else None
    sup = _open_supervisor(db, reg.id) if reg else None
    pl = db.scalar(select(Placement).where(Placement.student_id == student_id, Placement.status != "cancelled"))
    offer = db.get(Offer, pl.offer_id) if pl else db.scalar(select(Offer).where(Offer.student_id == student_id).order_by(Offer.id.desc()).limit(1))
    opp = None
    if offer and offer.application_id:
        app_row = db.get(Application, offer.application_id)
        if app_row:
            opp = db.get(Opportunity, app_row.opportunity_id)
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == student_id, CVDocument.is_current, CVDocument.deleted_at.is_(None)))
    ext = db.get(CVExtraction, cv.id) if cv else None
    return {
        "student_id": u.id,
        "registration_id": reg.id if reg else None,
        "name": u.full_name,
        "email": u.email,
        "personal_email": sp.personal_email,
        "phone": sp.phone,
        "reg_no": sp.reg_no,
        "department": sp.department,
        "academic_cohort": sp.academic_cohort,
        "semester": sp.semester,
        "cgpa": float(sp.cgpa) if sp.cgpa is not None else None,
        "stage": reg.status if reg else "unregistered",
        "batch_id": batch.id if batch else None,
        "batch_name": batch.name if batch else None,
        "section_id": sec.id if sec else None,
        "section_name": sec.name if sec else None,
        "supervisor_id": sup.id if sup else None,
        "supervisor_name": sup.full_name if sup else None,
        "supervisor_email": sup.email if sup else None,
        "placement": {
            "placement_state": placement_state(pl.status if pl else None),
            "placement_status": pl.status if pl else None,
            "organisation_name": offer.organisation_name if offer else None,
            "role_title": offer.role_title if offer else None,
            "work_mode": offer.work_mode if offer else None,
            "duration_weeks": opp.duration_weeks if opp else None,
            "start_date": offer.start_date.isoformat() if offer and offer.start_date else None,
            "end_date": offer.end_date.isoformat() if offer and offer.end_date else None,
            "site_supervisor": None if pl is None else {
                "name": pl.site_supervisor_name,
                "email": pl.site_supervisor_email,
                "phone": pl.site_supervisor_phone,
            },
        },
        "confirmed_skills": (ext.confirmed or {}).get("skills", []) if ext and ext.confirmed else [],
    }


class StudentCreateIn(BaseModel):
    model_config = TRIMMED
    full_name: str = Field(min_length=2, max_length=150)
    reg_no: str = Field(min_length=3, max_length=30)
    email: str = Field(pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
    phone: str | None = Field(None, max_length=30, pattern=PHONE_PATTERN)
    personal_email: str | None = Field(None, max_length=255)
    department: str = Field("Software Engineering", min_length=2, max_length=100)
    academic_cohort: str | None = Field(None, max_length=60)
    semester: int | None = Field(None, ge=1, le=12)
    cgpa: float | None = Field(None, ge=0.0, le=4.0)
    batch_id: int | None = None
    section_id: int | None = None
    supervisor_id: int | None = None

    @field_validator("personal_email")
    @classmethod
    def _personal_email(cls, v: str | None) -> str | None:
        return clean_email(v) if v else None


@router.post("/coordinator/students", status_code=201)
def create_student(data: StudentCreateIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    from app.routers.registration import active_session
    from app.routers.academics import _assign_regs
    session = active_session(db)
    em = data.email.strip().lower()
    rn = data.reg_no.strip().upper()
    if db.scalar(select(User.id).where(func.lower(User.email) == em)):
        raise HTTPException(409, "A user with this email already exists.")
    if db.scalar(select(StudentProfile.user_id).where(func.upper(StudentProfile.reg_no) == rn)):
        raise HTTPException(409, "A student with this registration number already exists.")
    if data.batch_id is not None and db.get(Batch, data.batch_id) is None:
        raise HTTPException(404, "Internship batch not found.")
    sec = None
    if data.section_id is not None:
        sec = db.get(Section, data.section_id)
        if sec is None:
            raise HTTPException(404, "Section not found.")
    u = User(email=em, full_name=data.full_name.strip(), role=Role.student, is_active=True)
    db.add(u)
    db.flush()
    sp = StudentProfile(
        user_id=u.id, reg_no=rn, department=data.department.strip(),
        academic_cohort=(data.academic_cohort or "").strip() or None,
        semester=data.semester, cgpa=data.cgpa,
        phone=(data.phone or "").strip() or None,
        personal_email=(data.personal_email or "").strip().lower() or None,
    )
    db.add(sp)
    db.flush()
    reg = Registration(
        student_id=u.id, session_id=session.id, status="registered",
        batch_id=data.batch_id or (sec.batch_id if sec else None),
        section_id=data.section_id,
    )
    db.add(reg)
    db.flush()
    sup_id = data.supervisor_id or (sec.supervisor_id if sec else None)
    if sup_id:
        _assign_regs(db, user, reg, sup_id, "assigned on student creation", "manual")
    audit(db, user, "student.create", "user", u.id, {"reg_no": rn, "batch_id": reg.batch_id, "section_id": reg.section_id})
    db.commit()
    return {"student_id": u.id, "registration_id": reg.id}


class StudentPatchIn(BaseModel):
    model_config = TRIMMED
    full_name: str | None = Field(None, min_length=2, max_length=150)
    reg_no: str | None = Field(None, min_length=3, max_length=30)
    email: str | None = Field(None, pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
    phone: str | None = Field(None, max_length=30, pattern=PHONE_PATTERN)
    personal_email: str | None = Field(None, max_length=255)
    department: str | None = Field(None, min_length=2, max_length=100)
    academic_cohort: str | None = Field(None, max_length=60)
    semester: int | None = Field(None, ge=1, le=12)
    cgpa: float | None = Field(None, ge=0.0, le=4.0)
    batch_id: int | None = None
    section_id: int | None = None
    supervisor_id: int | None = None

    @field_validator("personal_email")
    @classmethod
    def _personal_email(cls, v: str | None) -> str | None:
        return clean_email(v) if v else None


@router.patch("/coordinator/students/{student_id}")
def edit_student(student_id: int, data: StudentPatchIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    from app.routers.academics import _assign_regs, _move, _section_sizes
    sp = db.get(StudentProfile, student_id)
    u = db.get(User, student_id)
    if sp is None or u is None:
        raise HTTPException(404, "Student not found")
    changes = data.model_dump(exclude_unset=True)
    if "email" in changes and changes["email"]:
        em = changes["email"].strip().lower()
        if db.scalar(select(User.id).where(func.lower(User.email) == em, User.id != student_id)):
            raise HTTPException(409, "Another user already uses this email address.")
        u.email = em
    if "reg_no" in changes and changes["reg_no"]:
        rn = changes["reg_no"].strip().upper()
        if db.scalar(select(StudentProfile.user_id).where(func.upper(StudentProfile.reg_no) == rn, StudentProfile.user_id != student_id)):
            raise HTTPException(409, "Another student already uses this registration number.")
        sp.reg_no = rn
    if "full_name" in changes and changes["full_name"]:
        u.full_name = changes["full_name"].strip()
    if "department" in changes and changes["department"]:
        sp.department = changes["department"].strip()
    if "academic_cohort" in changes:
        sp.academic_cohort = (changes["academic_cohort"] or "").strip() or None
    if "phone" in changes:
        sp.phone = (changes["phone"] or "").strip() or None
    if "personal_email" in changes:
        sp.personal_email = (changes["personal_email"] or "").strip().lower() or None
    if "semester" in changes:
        sp.semester = changes["semester"]
    if "cgpa" in changes:
        sp.cgpa = changes["cgpa"]

    reg = db.scalar(select(Registration).where(Registration.student_id == student_id).order_by(Registration.id.desc()).limit(1))
    if reg is not None:
        if "batch_id" in changes:
            if changes["batch_id"] is not None and db.get(Batch, changes["batch_id"]) is None:
                raise HTTPException(404, "Internship batch not found.")
            reg.batch_id = changes["batch_id"]
        if "section_id" in changes:
            new_sec_id = changes["section_id"]
            if new_sec_id is not None:
                sec = db.get(Section, new_sec_id)
                if sec is None:
                    raise HTTPException(404, "Section not found.")
                if reg.section_id != sec.id:
                    cur_size = _section_sizes(db, reg.session_id).get(sec.id, 0)
                    if sec.capacity is not None and cur_size + 1 > sec.capacity:
                        raise HTTPException(409, f"Section '{sec.name}' is at full capacity ({sec.capacity}).")
                if sec.batch_id and reg.batch_id is None:
                    reg.batch_id = sec.batch_id
                _move(db, user, reg, sec.id, "updated from student management")
                if sec.supervisor_id and "supervisor_id" not in changes:
                    _assign_regs(db, user, reg, sec.supervisor_id, f"assigned via section '{sec.name}'", "manual")
            else:
                _move(db, user, reg, None, "removed from section")
        if "supervisor_id" in changes and changes["supervisor_id"] is not None:
            if db.get(SupervisorProfile, changes["supervisor_id"]) is None:
                raise HTTPException(404, "Supervisor not found.")
            _assign_regs(db, user, reg, changes["supervisor_id"], "updated from student management", "manual")
    audit(db, user, "student.update", "user", student_id, changes)
    db.commit()
    return {"ok": True}


@router.delete("/coordinator/students/{student_id}")
def delete_student(student_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, student_id)
    u = db.get(User, student_id)
    if sp is None or u is None:
        raise HTTPException(404, "Student not found")
    reg_no = sp.reg_no
    name = u.full_name
    reg_ids = list(db.scalars(select(Registration.id).where(Registration.student_id == student_id)))
    q = lambda sql, **p: db.execute(text(sql), p)  # noqa: E731
    q("UPDATE audit_logs SET actor_id = NULL WHERE actor_id = :i", i=student_id)
    if reg_ids:
        q("DELETE FROM section_moves WHERE registration_id = ANY(:r) OR actor_id = :i", r=reg_ids, i=student_id)
        q("DELETE FROM supervisor_assignments WHERE registration_id = ANY(:r)", r=reg_ids)
    for tbl in ("chat_messages", "chat_conversations", "notifications", "announcement_reads"):
        q(f"DELETE FROM {tbl} WHERE user_id = :i", i=student_id)
    q("DELETE FROM task_submissions WHERE student_id = :i", i=student_id)
    q("DELETE FROM meetings WHERE student_id = :i OR id IN (SELECT meeting_id FROM meeting_participants WHERE user_id = :i)", i=student_id)
    q("DELETE FROM placements WHERE student_id = :i", i=student_id)
    q("DELETE FROM offers WHERE student_id = :i", i=student_id)
    q("DELETE FROM applications WHERE student_id = :i", i=student_id)
    q("DELETE FROM external_application_claims WHERE student_id = :i", i=student_id)
    q("DELETE FROM ai_match_runs WHERE student_id = :i", i=student_id)
    q("DELETE FROM issue_reports WHERE student_id = :i", i=student_id)
    for tbl in ("evaluations", "activity_logs", "progress_reports", "cv_documents", "registrations"):
        q(f"DELETE FROM {tbl} WHERE student_id = :i", i=student_id)
    db.delete(sp)
    db.delete(u)
    audit(db, user, "student.delete", "user", student_id, {"reg_no": reg_no, "name": name})
    db.commit()
    return {"ok": True, "deleted_id": student_id, "reg_no": reg_no}

