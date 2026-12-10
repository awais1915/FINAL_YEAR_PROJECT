"""Coordinator: batches, sections (auto/manual), supervisor capacity and allocation (auto/manual), assignment history.

Every mutating action is Coordinator-only (dependency), transactional, audited, and - for bulk actions - preceded by a
preview whose digest must be sent back on apply, so what is saved is exactly what was reviewed.
"""
from datetime import datetime, timezone
import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from app.validation import TRIMMED
from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.access import notify
from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain.allocation import Sup, Unit, plan_allocation
from app.domain.analytics import placement_state
from app.domain.sectioning import Candidate, ExistingSection, PlanError, plan_rebalance, plan_sections
from app.models import (AcademicSession, Application, AuditLog, Batch, CVDocument, Offer, Opportunity, Placement, Registration, Role, Section, SectionMove, StudentProfile, SupervisorAssignment, SupervisorProfile, User)
from app.routers.registration import active_session

router = APIRouter(prefix="/api/coordinator", tags=["academics"])
coord = require_roles(Role.coordinator)


# ------------------------------------------------------------------ helpers
def _section_sizes(db: Session, session_id: int) -> dict[int, int]:
    return dict(db.execute(select(Registration.section_id, func.count()).where(Registration.session_id == session_id, Registration.section_id.isnot(None))
                           .group_by(Registration.section_id)).all())


def _move(db: Session, actor: User, reg: Registration, to_id: int | None, reason: str | None) -> None:
    if reg.section_id == to_id:
        return
    db.add(SectionMove(registration_id=reg.id, from_section_id=reg.section_id, to_section_id=to_id, actor_id=actor.id, reason=(reason or "manual move")[:200]))
    reg.section_id = to_id
    audit(db, actor, "section.move", "registration", reg.id, {"to": to_id, "reason": reason})


def _get_section(db: Session, sid: int, lock: bool = False) -> Section:
    stmt = select(Section).where(Section.id == sid)
    s = db.scalar(stmt.with_for_update() if lock else stmt)
    if s is None:
        raise HTTPException(404, "Section not found")
    return s


def _candidates(db: Session, session_id: int, batch_ids: list[int] | None, lock: bool = False) -> tuple[list[Candidate], dict[int, Registration]]:
    stmt = (select(Registration, StudentProfile.reg_no, Batch.id, Batch.name).join(StudentProfile, StudentProfile.user_id == Registration.student_id)
            .outerjoin(Batch, Batch.id == Registration.batch_id).where(Registration.session_id == session_id, Registration.section_id.is_(None)))
    if batch_ids:
        stmt = stmt.where(Registration.batch_id.in_(batch_ids))
    if lock:
        stmt = stmt.with_for_update(of=Registration)
    rows = db.execute(stmt).all()
    return ([Candidate(r.id, reg_no, bid, bname or "") for r, reg_no, bid, bname in rows], {r.id: r for r, *_ in rows})


# ------------------------------------------------------------------ batches
class BatchIn(BaseModel):
    model_config = TRIMMED
    name: str = Field(min_length=2, max_length=60)
    term: str | None = Field(None, max_length=30)
    year: int | None = Field(None, ge=2000, le=2100)


class BatchPatch(BaseModel):
    model_config = TRIMMED
    name: str | None = Field(None, min_length=2, max_length=60)
    term: str | None = Field(None, max_length=30)
    year: int | None = Field(None, ge=2000, le=2100)
    is_active: bool | None = None


def _batch_out(db: Session, b: Batch, session_id: int | None) -> dict:
    regs = select(Registration.id, Registration.section_id, StudentProfile.academic_cohort).join(
        StudentProfile, StudentProfile.user_id == Registration.student_id
    ).where(Registration.batch_id == b.id)
    if session_id:
        regs = regs.where(Registration.session_id == session_id)
    rows = db.execute(regs).all()
    open_regs = set(db.scalars(select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))))
    cohorts: dict[str, int] = {}
    for _, _, coh in rows:
        key = coh or "Unspecified"
        cohorts[key] = cohorts.get(key, 0) + 1
    return {"id": b.id, "name": b.name, "term": b.term, "year": b.year, "is_active": b.is_active, "students": len(rows),
            "unsectioned": sum(1 for _, s, _ in rows if s is None), "unassigned": sum(1 for r, _, _ in rows if r not in open_regs),
            "sections": db.scalar(select(func.count()).select_from(Section).where(Section.batch_id == b.id)) or 0,
            "cohorts": cohorts}


@router.get("/batches")
def list_batches(user: User = Depends(coord), db: Session = Depends(get_db)):
    s = db.scalar(select(AcademicSession).where(AcademicSession.is_active.is_(True)))
    return {"session": s.name if s else None, "items": [_batch_out(db, b, s.id if s else None) for b in db.scalars(select(Batch).order_by(Batch.year.desc().nullslast(), Batch.name))]}


@router.post("/batches", status_code=201)
def create_batch(data: BatchIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    name = " ".join(data.name.split())
    if db.scalar(select(Batch.id).where(func.lower(Batch.name) == name.lower())):
        raise HTTPException(409, "A batch with this name already exists.")
    b = Batch(name=name, term=data.term, year=data.year)
    db.add(b)
    db.flush()
    audit(db, user, "batch.create", "batch", b.id, {"name": name})
    db.commit()
    return {"id": b.id}


@router.patch("/batches/{bid}")
def edit_batch(bid: int, data: BatchPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    b = db.get(Batch, bid)
    if b is None:
        raise HTTPException(404, "Batch not found")
    changes = data.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"]:
        name = " ".join(changes["name"].split())
        if db.scalar(select(Batch.id).where(func.lower(Batch.name) == name.lower(), Batch.id != bid)):
            raise HTTPException(409, "A batch with this name already exists.")
        changes["name"] = name
    for k, v in changes.items():
        setattr(b, k, v)
    audit(db, user, "batch.update", "batch", b.id, changes)
    db.commit()
    return {"ok": True}


@router.get("/batches/{bid}/students")
def batch_students(bid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    if db.get(Batch, bid) is None:
        raise HTTPException(404, "Batch not found")
    rows = db.execute(
        select(
            Registration.id,
            StudentProfile.user_id,
            StudentProfile.reg_no,
            StudentProfile.academic_cohort,
            StudentProfile.semester,
            StudentProfile.cgpa,
            User.full_name,
            User.email,
            Section.id,
            Section.name,
            Registration.status,
        )
        .join(StudentProfile, StudentProfile.user_id == Registration.student_id)
        .join(User, User.id == StudentProfile.user_id)
        .outerjoin(Section, Section.id == Registration.section_id)
        .where(Registration.batch_id == bid)
        .order_by(StudentProfile.reg_no)
    ).all()
    sup_map = dict(
        db.execute(
            select(SupervisorAssignment.registration_id, User.full_name)
            .join(User, User.id == SupervisorAssignment.supervisor_id)
            .where(SupervisorAssignment.ended_at.is_(None))
        ).all()
    )
    return {
        "items": [
            {
                "registration_id": r,
                "student_id": s,
                "reg_no": g,
                "academic_cohort": c,
                "semester": sem,
                "cgpa": float(cgpa) if cgpa is not None else None,
                "name": n,
                "email": em,
                "section_id": sec_id,
                "section": sec,
                "supervisor": sup_map.get(r),
                "stage": st,
            }
            for r, s, g, c, sem, cgpa, n, em, sec_id, sec, st in rows
        ]
    }


@router.delete("/batches/{bid}")
def delete_batch(bid: int, reassign_to_batch_id: int | None = Query(None), user: User = Depends(coord), db: Session = Depends(get_db)):
    b = db.get(Batch, bid)
    if b is None:
        raise HTTPException(404, "Batch not found")
    if reassign_to_batch_id is not None:
        if reassign_to_batch_id == bid:
            raise HTTPException(422, "Choose a different internship batch to reassign dependencies to.")
        if db.get(Batch, reassign_to_batch_id) is None:
            raise HTTPException(404, "Target internship batch not found.")
    regs = list(db.scalars(select(Registration).where(Registration.batch_id == bid)))
    secs = list(db.scalars(select(Section).where(Section.batch_id == bid)))
    if (regs or secs) and reassign_to_batch_id is None:
        raise HTTPException(409, f"Batch '{b.name}' still has {len(regs)} student(s) and {len(secs)} section(s). Reassign them to another batch first.")
    if reassign_to_batch_id is not None:
        target_sups = set(db.scalars(select(Section.supervisor_id).where(Section.batch_id == reassign_to_batch_id, Section.supervisor_id.isnot(None))))
        for s in secs:
            if s.supervisor_id and s.supervisor_id in target_sups:
                raise HTTPException(409, f"Cannot reassign section '{s.name}' because its supervisor already supervises a section in the target batch.")
            if s.supervisor_id:
                target_sups.add(s.supervisor_id)
        for s in secs:
            s.batch_id = reassign_to_batch_id
        for r in regs:
            r.batch_id = reassign_to_batch_id
        db.flush()
    bname = b.name
    audit(db, user, "batch.delete", "batch", bid, {"name": bname, "reassigned_to": reassign_to_batch_id, "students": len(regs), "sections": len(secs)})
    db.delete(b)
    db.commit()
    return {"ok": True, "reassigned_students": len(regs), "reassigned_sections": len(secs)}


# ------------------------------------------------------------------ sections
class SectionIn(BaseModel):
    model_config = TRIMMED
    name: str = Field(min_length=1, max_length=60)
    batch_id: int | None = None
    supervisor_id: int | None = None
    capacity: int | None = Field(None, ge=1, le=500)


class SectionPatch(BaseModel):
    model_config = TRIMMED
    name: str | None = Field(None, min_length=1, max_length=60)
    batch_id: int | None = None
    supervisor_id: int | None = None
    capacity: int | None = Field(None, ge=1, le=500)


def _check_section_supervisor_uniqueness(db: Session, batch_id: int | None, supervisor_id: int | None, exclude_section_id: int | None = None) -> User | None:
    if supervisor_id is None:
        return None
    sp = db.get(SupervisorProfile, supervisor_id)
    u = db.get(User, supervisor_id)
    if sp is None or u is None or not u.is_active:
        raise HTTPException(404, "Supervisor not found")
    if batch_id is not None:
        stmt = select(Section).where(Section.batch_id == batch_id, Section.supervisor_id == supervisor_id)
        if exclude_section_id is not None:
            stmt = stmt.where(Section.id != exclude_section_id)
        clash = db.scalar(stmt)
        if clash is not None:
            b = db.get(Batch, batch_id)
            bname = b.name if b else f"#{batch_id}"
            raise HTTPException(409, f"{u.full_name} is already assigned to section '{clash.name}' in internship batch '{bname}'. A supervisor can only be assigned to one section per internship batch.")
    return u


def _section_out(db: Session, s: Section, size: int, batch_names: dict) -> dict:
    sups = db.execute(select(User.id, User.full_name, func.count(SupervisorAssignment.id)).join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
                      .join(Registration, Registration.id == SupervisorAssignment.registration_id)
                      .where(Registration.section_id == s.id, SupervisorAssignment.ended_at.is_(None)).group_by(User.id, User.full_name)).all()
    direct_sup = db.get(User, s.supervisor_id) if s.supervisor_id else None
    cohorts_rows = db.execute(select(StudentProfile.academic_cohort, func.count()).join(Registration, Registration.student_id == StudentProfile.user_id)
                              .where(Registration.section_id == s.id).group_by(StudentProfile.academic_cohort)).all()
    sup_list = [{"id": i, "name": n, "students": c} for i, n, c in sups]
    if direct_sup and all(x["id"] != direct_sup.id for x in sup_list):
        sup_list.insert(0, {"id": direct_sup.id, "name": direct_sup.full_name, "students": size})
    return {
        "id": s.id,
        "name": s.name,
        "batch_id": s.batch_id,
        "batch_name": batch_names.get(s.batch_id),
        "supervisor_id": s.supervisor_id if s.supervisor_id else (sup_list[0]["id"] if len(sup_list) == 1 else None),
        "supervisor_name": direct_sup.full_name if direct_sup else (sup_list[0]["name"] if len(sup_list) == 1 else None),
        "capacity": s.capacity,
        "size": size,
        "cohorts": {(c or "Unspecified"): cnt for c, cnt in cohorts_rows},
        "supervisors": sup_list,
    }


@router.get("/sections")
def list_sections(batch_id: int | None = None, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    stmt = select(Section).where(Section.session_id == session.id).order_by(Section.name)
    if batch_id:
        stmt = stmt.where(Section.batch_id == batch_id)
    sizes = _section_sizes(db, session.id)
    names = {b.id: b.name for b in db.scalars(select(Batch))}
    unsectioned = db.scalar(select(func.count()).select_from(Registration).where(Registration.session_id == session.id, Registration.section_id.is_(None))) or 0
    return {"session": session.name, "unsectioned": unsectioned, "items": [_section_out(db, s, sizes.get(s.id, 0), names) for s in db.scalars(stmt)]}


@router.post("/sections", status_code=201)
def create_section(data: SectionIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    if data.batch_id is not None and db.get(Batch, data.batch_id) is None:
        raise HTTPException(404, "Batch not found")
    _check_section_supervisor_uniqueness(db, data.batch_id, data.supervisor_id)
    s = Section(session_id=session.id, name=" ".join(data.name.split()), batch_id=data.batch_id,
                supervisor_id=data.supervisor_id, capacity=data.capacity)
    db.add(s)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A section with this name already exists in the session (or supervisor already assigned in this batch).")
    audit(db, user, "section.create", "section", s.id, {"name": s.name, "batch_id": s.batch_id, "supervisor_id": s.supervisor_id, "capacity": s.capacity})
    db.commit()
    return {"id": s.id}


@router.patch("/sections/{sid}")
def edit_section(sid: int, data: SectionPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = _get_section(db, sid, lock=True)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("capacity") is not None and changes["capacity"] < _section_sizes(db, s.session_id).get(s.id, 0):
        raise HTTPException(409, "Capacity cannot be lower than the number of students already in the section.")
    if "batch_id" in changes and changes["batch_id"] is not None and db.get(Batch, changes["batch_id"]) is None:
        raise HTTPException(404, "Batch not found")
    new_batch_id = changes.get("batch_id", s.batch_id)
    new_sup_id = changes.get("supervisor_id", s.supervisor_id)
    _check_section_supervisor_uniqueness(db, new_batch_id, new_sup_id, exclude_section_id=s.id)
    if "name" in changes and changes["name"]:
        changes["name"] = " ".join(changes["name"].split())
    for k, v in changes.items():
        setattr(s, k, v)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A section with this name already exists in the session (or supervisor already assigned in this batch).")
    if "supervisor_id" in changes and s.supervisor_id is not None:
        for reg in db.scalars(select(Registration).where(Registration.section_id == s.id).with_for_update()):
            _assign_regs(db, user, reg, s.supervisor_id, f"assigned to section '{s.name}'", "manual")
    audit(db, user, "section.update", "section", s.id, changes)
    db.commit()
    return {"ok": True}


@router.delete("/sections/{sid}")
def delete_section(sid: int, reassign_to_section_id: int | None = Query(None), user: User = Depends(coord), db: Session = Depends(get_db)):
    s = _get_section(db, sid, lock=True)
    size = _section_sizes(db, s.session_id).get(s.id, 0)
    if size and reassign_to_section_id is None:
        raise HTTPException(409, f"Section '{s.name}' still has {size} student(s). Reassign or move the students first.")
    if size and reassign_to_section_id is not None:
        if reassign_to_section_id == sid:
            raise HTTPException(422, "Choose a different section to reassign students to.")
        dst = _get_section(db, reassign_to_section_id, lock=True)
        dst_size = _section_sizes(db, s.session_id).get(dst.id, 0)
        if dst.capacity is not None and dst_size + size > dst.capacity:
            raise HTTPException(409, f"Target section '{dst.name}' cannot fit {size} additional student(s) (capacity {dst.capacity}).")
        for reg in db.scalars(select(Registration).where(Registration.section_id == s.id).with_for_update()):
            _move(db, user, reg, dst.id, f"reassigned before deleting section '{s.name}'")
            if dst.supervisor_id:
                _assign_regs(db, user, reg, dst.supervisor_id, f"moved to section '{dst.name}'", "manual")
        db.flush()
    audit(db, user, "section.delete", "section", s.id, {"name": s.name, "reassigned_to": reassign_to_section_id, "students": size})
    db.delete(s)
    db.commit()
    return {"ok": True, "reassigned_students": size}


@router.get("/sections/{sid}/students")
def section_students(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = _get_section(db, sid)
    sup = db.get(User, s.supervisor_id) if s.supervisor_id else None
    sup_prof = db.get(SupervisorProfile, s.supervisor_id) if s.supervisor_id else None
    rows = db.execute(
        select(
            Registration.id,
            StudentProfile.user_id,
            StudentProfile.reg_no,
            StudentProfile.academic_cohort,
            StudentProfile.semester,
            StudentProfile.cgpa,
            User.full_name,
            User.email,
            Batch.name,
            Registration.status,
        )
        .join(StudentProfile, StudentProfile.user_id == Registration.student_id)
        .join(User, User.id == StudentProfile.user_id)
        .outerjoin(Batch, Batch.id == Registration.batch_id)
        .where(Registration.section_id == sid)
        .order_by(StudentProfile.reg_no)
    ).all()
    sup_map = dict(
        db.execute(
            select(SupervisorAssignment.registration_id, User.full_name)
            .join(User, User.id == SupervisorAssignment.supervisor_id)
            .where(SupervisorAssignment.ended_at.is_(None))
        ).all()
    )
    return {
        "supervisor": None
        if sup is None
        else {
            "id": sup.id,
            "name": sup.full_name,
            "email": sup.email,
            "designation": sup_prof.designation if sup_prof else None,
            "phone": sup_prof.phone if sup_prof else None,
            "department": sup_prof.department if sup_prof else None,
            "max_students": sup_prof.max_students if sup_prof else None,
        },
        "items": [
            {
                "registration_id": r,
                "student_id": st_id,
                "reg_no": g,
                "academic_cohort": c,
                "semester": sem,
                "cgpa": float(cgpa) if cgpa is not None else None,
                "name": n,
                "email": em,
                "batch": b,
                "supervisor": sup_map.get(r) or (sup.full_name if sup else None),
                "stage": st,
            }
            for r, st_id, g, c, sem, cgpa, n, em, b, st in rows
        ],
    }


class MoveIn(BaseModel):
    model_config = TRIMMED
    registration_ids: list[int] = Field(min_length=1, max_length=500)
    to_section_id: int | None = None  # None = remove from any section
    reason: str | None = Field(None, max_length=200)
    allow_batch_mismatch: bool = False


@router.post("/sections/move")
def move_students(data: MoveIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    regs = list(db.scalars(select(Registration).where(Registration.id.in_(set(data.registration_ids)), Registration.session_id == session.id).with_for_update()))
    if len(regs) != len(set(data.registration_ids)):
        raise HTTPException(404, "Some students are not registered in the active session.")
    target = _get_section(db, data.to_section_id, lock=True) if data.to_section_id else None
    if target is not None:
        incoming = sum(1 for r in regs if r.section_id != target.id)
        size = _section_sizes(db, session.id).get(target.id, 0)
        if target.capacity is not None and size + incoming > target.capacity:
            raise HTTPException(409, f"'{target.name}' has room for {max(target.capacity - size, 0)} more student(s); {incoming} were selected.")
        if target.batch_id is not None and not data.allow_batch_mismatch and any(r.batch_id != target.batch_id for r in regs):
            raise HTTPException(409, "This section is reserved for one batch. Confirm the override to place students from another batch.")
    for r in regs:
        _move(db, user, r, target.id if target else None, data.reason)
        if target and target.supervisor_id:
            _assign_regs(db, user, r, target.supervisor_id, f"assigned via section '{target.name}'", "manual")
    db.commit()
    return {"moved": len(regs)}


class MergeIn(BaseModel):
    model_config = TRIMMED
    into_section_id: int
    reason: str | None = Field(None, max_length=200)


@router.post("/sections/{sid}/merge")
def merge_sections(sid: int, data: MergeIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    if sid == data.into_section_id:
        raise HTTPException(422, "Choose a different section to merge into.")
    src, dst = _get_section(db, sid, lock=True), _get_section(db, data.into_section_id, lock=True)
    sizes = _section_sizes(db, src.session_id)
    if dst.capacity is not None and sizes.get(dst.id, 0) + sizes.get(src.id, 0) > dst.capacity:
        raise HTTPException(409, f"The merged section would exceed the capacity of '{dst.name}' ({dst.capacity}). Raise its capacity first.")
    regs = list(db.scalars(select(Registration).where(Registration.section_id == src.id).with_for_update()))
    for r in regs:
        _move(db, user, r, dst.id, data.reason or f"merged '{src.name}' into '{dst.name}'")
    if src.batch_id != dst.batch_id and dst.batch_id is not None:
        dst.batch_id = None  # now mixed
    db.flush()
    audit(db, user, "section.merge", "section", dst.id, {"from": src.id, "from_name": src.name, "students": len(regs)})
    db.delete(src)
    db.commit()
    return {"moved": len(regs)}


class AutoIn(BaseModel):
    strategy: str = Field("mixed", pattern="^(mixed|separate)$")
    capacity: int = Field(ge=1, le=500)
    batch_ids: list[int] | None = None
    plan_digest: str | None = None


def _auto_plan(db: Session, session_id: int, data: AutoIn, lock: bool = False):
    cands, regs = _candidates(db, session_id, data.batch_ids, lock)
    sizes = _section_sizes(db, session_id)
    existing_secs = list(db.scalars(select(Section).where(Section.session_id == session_id)))
    existing = [ExistingSection(s.id, s.name, s.batch_id, sizes.get(s.id, 0), s.capacity or data.capacity) for s in existing_secs]
    try:
        plan = plan_sections(cands, data.capacity, data.strategy, existing, {s.name for s in existing_secs})
    except PlanError as e:
        raise HTTPException(422, str(e))
    return plan, regs


@router.post("/sections/auto/preview")
def auto_preview(data: AutoIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    plan, _ = _auto_plan(db, session.id, data)
    if plan.total_students == 0:
        raise HTTPException(409, "There are no unsectioned students to allocate.")
    batch_names = {b.id: b.name for b in db.scalars(select(Batch))}
    out = plan.as_dict()
    out["digest"] = plan.digest()
    for s in out["new_sections"]:
        s["batch_name"] = batch_names.get(s["batch_id"])
        s.pop("members")
    for f in out["fills"]:
        f.pop("members")
    return out


@router.post("/sections/auto/apply", status_code=201)
def auto_apply(data: AutoIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    if not data.plan_digest:
        raise HTTPException(422, "Preview the allocation first and send its digest.")
    plan, regs = _auto_plan(db, session.id, data, lock=True)
    if plan.digest() != data.plan_digest:
        raise HTTPException(409, "The data changed since the preview. Preview the allocation again.")
    try:
        created = 0
        for ns in plan.new_sections:
            sec = Section(session_id=session.id, name=ns.name, batch_id=ns.batch_id, capacity=data.capacity)
            db.add(sec)
            db.flush()
            created += 1
            for rid in ns.members:
                _move(db, user, regs[rid], sec.id, "automatic allocation")
        for f in plan.fills:
            for rid in f.members:
                _move(db, user, regs[rid], f.section_id, "automatic allocation (existing section)")
        audit(db, user, "section.auto_allocate", "session", session.id,
              {"strategy": data.strategy, "capacity": data.capacity, "students": plan.total_students, "new_sections": created, "digest": plan.digest()})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A section name clashed with a concurrent change. Preview again.")
    return {"students_allocated": plan.total_students, "sections_created": created, "sections_filled": len(plan.fills)}


class RebalanceIn(BaseModel):
    section_ids: list[int] = Field(min_length=2, max_length=50)
    plan_digest: str | None = None


def _rebalance_plan(db: Session, ids: list[int], lock: bool = False):
    secs = [_get_section(db, i, lock) for i in sorted(set(ids))]
    members: dict[int, list[tuple[int, str]]] = {s.id: [] for s in secs}
    stmt = (select(Registration, StudentProfile.reg_no).join(StudentProfile, StudentProfile.user_id == Registration.student_id)
            .where(Registration.section_id.in_(members)))
    if lock:
        stmt = stmt.with_for_update(of=Registration)
    regs = {}
    for r, reg_no in db.execute(stmt).all():
        members[r.section_id].append((r.id, reg_no))
        regs[r.id] = r
    try:
        moves = plan_rebalance(members, {s.id: s.capacity for s in secs})
    except PlanError as e:
        raise HTTPException(409, str(e))
    names = {s.id: s.name for s in secs}
    after = {s.id: len(members[s.id]) for s in secs}
    for _, a, b in moves:
        after[a] -= 1
        after[b] += 1
    out = {"moves": [{"registration_id": r, "from": a, "to": b} for r, a, b in moves],
           "sections": [{"id": s.id, "name": names[s.id], "before": len(members[s.id]), "after": after[s.id]} for s in secs]}
    out["digest"] = hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest()[:24]
    return out, regs


@router.post("/sections/rebalance/preview")
def rebalance_preview(data: RebalanceIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    return _rebalance_plan(db, data.section_ids)[0]


@router.post("/sections/rebalance/apply")
def rebalance_apply(data: RebalanceIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    if not data.plan_digest:
        raise HTTPException(422, "Preview the rebalance first and send its digest.")
    plan, regs = _rebalance_plan(db, data.section_ids, lock=True)
    if plan["digest"] != data.plan_digest:
        raise HTTPException(409, "The data changed since the preview. Preview again.")
    for m in plan["moves"]:
        _move(db, user, regs[m["registration_id"]], m["to"], "rebalance")
    audit(db, user, "section.rebalance", "section", None, {"sections": data.section_ids, "moves": len(plan["moves"])})
    db.commit()
    return {"moved": len(plan["moves"])}


@router.get("/sections/history")
def section_history(registration_id: int | None = None, limit: int = Query(100, ge=1, le=500), user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(SectionMove, StudentProfile.reg_no).join(Registration, Registration.id == SectionMove.registration_id)
            .join(StudentProfile, StudentProfile.user_id == Registration.student_id).order_by(SectionMove.id.desc()).limit(limit))
    if registration_id:
        stmt = stmt.where(SectionMove.registration_id == registration_id)
    names = {s.id: s.name for s in db.scalars(select(Section))}
    return {"items": [{"id": m.id, "registration_id": m.registration_id, "reg_no": reg, "from": names.get(m.from_section_id), "to": names.get(m.to_section_id),
                       "reason": m.reason, "at": m.at} for m, reg in db.execute(stmt).all()]}


# ------------------------------------------------------------------ supervisors, capacity, allocation
def _loads(db: Session) -> dict[int, int]:
    return dict(db.execute(select(SupervisorAssignment.supervisor_id, func.count()).where(SupervisorAssignment.ended_at.is_(None))
                           .group_by(SupervisorAssignment.supervisor_id)).all())


def _supervisors(db: Session) -> list[Sup]:
    loads = _loads(db)
    rows = db.execute(select(User.id, User.full_name, SupervisorProfile.max_students).join(SupervisorProfile, SupervisorProfile.user_id == User.id)
                      .where(User.is_active.is_(True)).order_by(User.id)).all()
    return [Sup(i, n, loads.get(i, 0), cap) for i, n, cap in rows]


@router.get("/supervisors")
def list_supervisors(q: str = Query("", max_length=100), batch_id: int | None = None,
                     user: User = Depends(coord), db: Session = Depends(get_db)):
    loads = _loads(db)
    stmt = (select(User.id, User.full_name, User.email, SupervisorProfile.department, SupervisorProfile.designation,
                   SupervisorProfile.phone, SupervisorProfile.max_students)
            .join(SupervisorProfile, SupervisorProfile.user_id == User.id)
            .where(User.is_active.is_(True)))
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like)))
    rows = db.execute(stmt.order_by(User.full_name)).all()
    batch_names = {b.id: b.name for b in db.scalars(select(Batch))}
    sec_sizes = dict(db.execute(select(Registration.section_id, func.count()).where(Registration.section_id.isnot(None)).group_by(Registration.section_id)).all())

    # Collect sections linked either directly via Section.supervisor_id or via active student assignments
    by_sup_sec: dict[int, dict[int, dict]] = {}
    for s in db.scalars(select(Section).order_by(Section.name)):
        if s.supervisor_id:
            by_sup_sec.setdefault(s.supervisor_id, {})[s.id] = {
                "section_id": s.id, "name": s.name, "batch_id": s.batch_id,
                "batch_name": batch_names.get(s.batch_id), "students": sec_sizes.get(s.id, 0),
            }
    secs = db.execute(select(SupervisorAssignment.supervisor_id, Section.id, Section.name, Section.batch_id, func.count())
                      .join(Registration, Registration.id == SupervisorAssignment.registration_id).join(Section, Section.id == Registration.section_id)
                      .where(SupervisorAssignment.ended_at.is_(None)).group_by(SupervisorAssignment.supervisor_id, Section.id, Section.name, Section.batch_id)).all()
    for sup, sid, sname, sbid, c in secs:
        by_sup_sec.setdefault(sup, {})[sid] = {
            "section_id": sid, "name": sname, "batch_id": sbid,
            "batch_name": batch_names.get(sbid), "students": c,
        }

    # Also track batches from assigned students even when unsectioned
    sup_batches_rows = db.execute(select(SupervisorAssignment.supervisor_id, Registration.batch_id)
                                  .join(Registration, Registration.id == SupervisorAssignment.registration_id)
                                  .where(SupervisorAssignment.ended_at.is_(None), Registration.batch_id.isnot(None)).distinct()).all()
    by_sup_batches: dict[int, set[int]] = {}
    for sup, bid in sup_batches_rows:
        by_sup_batches.setdefault(sup, set()).add(bid)
    for sup, sec_map in by_sup_sec.items():
        for sec_info in sec_map.values():
            if sec_info["batch_id"]:
                by_sup_batches.setdefault(sup, set()).add(sec_info["batch_id"])

    items = []
    for i, n, e, dept, d, phone, cap in rows:
        sup_secs = list(by_sup_sec.get(i, {}).values())
        sup_bids = sorted(by_sup_batches.get(i, set()))
        if batch_id is not None and batch_id not in sup_bids:
            continue
        items.append({
            "id": i, "name": n, "email": e, "department": dept, "designation": d, "phone": phone,
            "max_students": cap, "assigned": loads.get(i, 0),
            "remaining": None if cap is None else cap - loads.get(i, 0),
            "batches": [{"id": bid, "name": batch_names.get(bid, f"#{bid}")} for bid in sup_bids],
            "sections": sup_secs,
        })
    return {"items": items}


@router.get("/supervisors/{sid}")
def supervisor_detail(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(SupervisorProfile, sid)
    u = db.get(User, sid)
    if sp is None or u is None:
        raise HTTPException(404, "Supervisor not found")
    batch_names = {b.id: b.name for b in db.scalars(select(Batch))}
    sec_sizes = dict(db.execute(select(Registration.section_id, func.count()).where(Registration.section_id.isnot(None)).group_by(Registration.section_id)).all())
    sec_map: dict[int, dict] = {}
    for s in db.scalars(select(Section).where(Section.supervisor_id == sid).order_by(Section.name)):
        sec_map[s.id] = {"section_id": s.id, "name": s.name, "batch_id": s.batch_id, "batch_name": batch_names.get(s.batch_id), "students": sec_sizes.get(s.id, 0)}

    rows = db.execute(select(Registration.id, StudentProfile.user_id, StudentProfile.reg_no, StudentProfile.academic_cohort,
                             StudentProfile.semester, StudentProfile.cgpa, User.full_name, User.email,
                             Section.id, Section.name, Batch.id, Batch.name, Placement.status)
                      .join(Registration, Registration.student_id == StudentProfile.user_id).join(User, User.id == StudentProfile.user_id)
                      .join(SupervisorAssignment, (SupervisorAssignment.registration_id == Registration.id) & SupervisorAssignment.ended_at.is_(None) & (SupervisorAssignment.supervisor_id == sid))
                      .outerjoin(Section, Section.id == Registration.section_id).outerjoin(Batch, Batch.id == Registration.batch_id)
                      .outerjoin(Placement, (Placement.student_id == StudentProfile.user_id) & (Placement.status != "cancelled"))
                      .order_by(StudentProfile.reg_no)).all()
    batch_ids: set[int] = {s["batch_id"] for s in sec_map.values() if s["batch_id"]}
    students = []
    for rid, uid, r, cohort, sem, cgpa, n, em, sec_id, sec_name, bid, bname, pstat in rows:
        if bid:
            batch_ids.add(bid)
        if sec_id and sec_id not in sec_map:
            sec_map[sec_id] = {"section_id": sec_id, "name": sec_name, "batch_id": bid, "batch_name": bname, "students": sec_sizes.get(sec_id, 0)}
        students.append({
            "registration_id": rid, "student_id": uid, "reg_no": r, "name": n, "email": em,
            "academic_cohort": cohort, "semester": sem, "cgpa": float(cgpa) if cgpa is not None else None,
            "section_id": sec_id, "section": sec_name, "batch_id": bid, "batch": bname,
            "placement_state": placement_state(pstat),
        })
    return {
        "id": sid, "name": u.full_name, "email": u.email, "department": sp.department,
        "designation": sp.designation, "phone": sp.phone, "max_students": sp.max_students,
        "assigned": len(students),
        "batches": [{"id": b, "name": batch_names.get(b, f"#{b}")} for b in sorted(batch_ids)],
        "sections": list(sec_map.values()),
        "students": students,
    }


class SupervisorPatch(BaseModel):
    full_name: str | None = Field(None, min_length=3, max_length=150)
    email: str | None = Field(None, pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
    department: str | None = Field(None, min_length=2, max_length=100)
    designation: str | None = Field(None, max_length=100)
    phone: str | None = Field(None, max_length=30)
    max_students: int | None = Field(None, ge=1, le=500)


@router.patch("/supervisors/{sid}")
def edit_supervisor(sid: int, data: SupervisorPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(SupervisorProfile, sid)
    u = db.get(User, sid)
    if sp is None or u is None:
        raise HTTPException(404, "Supervisor not found")
    changes = data.model_dump(exclude_unset=True)
    if "email" in changes and changes["email"]:
        em = changes["email"].strip().lower()
        if db.scalar(select(User.id).where(func.lower(User.email) == em, User.id != sid)):
            raise HTTPException(409, "Another user already uses this email address.")
        u.email = em
    if "full_name" in changes and changes["full_name"]:
        u.full_name = changes["full_name"].strip()
    if "max_students" in changes:
        load = _loads(db).get(sid, 0)
        if changes["max_students"] is not None and changes["max_students"] < load:
            raise HTTPException(409, f"This supervisor already supervises {load} students. Reassign some first or choose a higher capacity.")
        sp.max_students = changes["max_students"]
    for k in ("department", "designation", "phone"):
        if k in changes:
            setattr(sp, k, (changes[k] or "").strip() or None if k != "department" else (changes[k] or "Software Engineering").strip())
    audit(db, user, "supervisor.update", "user", sid, changes)
    db.commit()
    return {"ok": True}


@router.delete("/supervisors/{sid}")
def delete_supervisor(sid: int, reassign_to_supervisor_id: int | None = Query(None),
                      user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(SupervisorProfile, sid)
    u = db.get(User, sid)
    if sp is None or u is None:
        raise HTTPException(404, "Supervisor not found")
    open_asns = list(db.scalars(select(SupervisorAssignment).where(SupervisorAssignment.supervisor_id == sid, SupervisorAssignment.ended_at.is_(None)).with_for_update()))
    secs = list(db.scalars(select(Section).where(Section.supervisor_id == sid).with_for_update()))
    if (open_asns or secs) and reassign_to_supervisor_id is None:
        raise HTTPException(409, f"Supervisor '{u.full_name}' still has {len(open_asns)} active student assignment(s) and {len(secs)} section(s). Reassign them first.")
    if reassign_to_supervisor_id is not None:
        if reassign_to_supervisor_id == sid:
            raise HTTPException(422, "Choose a different supervisor to reassign dependencies to.")
        target_sp = db.get(SupervisorProfile, reassign_to_supervisor_id)
        target_u = db.get(User, reassign_to_supervisor_id)
        if target_sp is None or target_u is None or not target_u.is_active:
            raise HTTPException(404, "Target supervisor not found.")
        for s in secs:
            _check_section_supervisor_uniqueness(db, s.batch_id, reassign_to_supervisor_id, exclude_section_id=s.id)
        for s in secs:
            s.supervisor_id = reassign_to_supervisor_id
        for a in open_asns:
            reg = db.get(Registration, a.registration_id)
            if reg:
                _assign_regs(db, user, reg, reassign_to_supervisor_id, f"reassigned from {u.full_name}", "manual")
        db.flush()

    # Clean up historical references so the user row can be deleted cleanly
    db.execute(text("UPDATE audit_logs SET actor_id = NULL WHERE actor_id = :i"), {"i": sid})
    db.execute(text("UPDATE section_moves SET actor_id = NULL WHERE actor_id = :i"), {"i": sid})
    db.execute(text("UPDATE import_runs SET actor_id = NULL WHERE actor_id = :i"), {"i": sid})
    db.execute(text("UPDATE task_submissions SET reviewed_by = NULL WHERE reviewed_by = :i"), {"i": sid})
    db.execute(text("DELETE FROM submission_tasks WHERE supervisor_id = :i"), {"i": sid})
    db.execute(text("DELETE FROM supervisor_assignments WHERE supervisor_id = :i"), {"i": sid})
    db.execute(text("UPDATE sections SET supervisor_id = NULL WHERE supervisor_id = :i"), {"i": sid})
    db.execute(text("DELETE FROM announcements WHERE author_id = :i"), {"i": sid})
    for tbl in ("chat_messages", "chat_conversations", "notifications", "announcement_reads"):
        db.execute(text(f"DELETE FROM {tbl} WHERE user_id = :i"), {"i": sid})
    db.execute(text("DELETE FROM meetings WHERE organizer_id = :i"), {"i": sid})
    name = u.full_name
    db.delete(sp)
    db.delete(u)
    audit(db, user, "supervisor.delete", "user", sid, {"name": name, "reassigned_to": reassign_to_supervisor_id})
    db.commit()
    return {"ok": True, "reassigned_students": len(open_asns), "reassigned_sections": len(secs)}


class CapacityIn(BaseModel):
    max_students: int | None = Field(None, ge=1, le=500)


@router.put("/supervisors/{sid}/capacity")
def set_capacity(sid: int, data: CapacityIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(SupervisorProfile, sid)
    if sp is None:
        raise HTTPException(404, "Supervisor not found")
    load = _loads(db).get(sid, 0)
    if data.max_students is not None and data.max_students < load:
        raise HTTPException(409, f"This supervisor already supervises {load} students. Reassign some first or choose a higher capacity.")
    sp.max_students = data.max_students
    audit(db, user, "supervisor.capacity", "user", sid, {"max_students": data.max_students})
    db.commit()
    return {"ok": True}


class AllocIn(BaseModel):
    mode: str = Field("student", pattern="^(student|section)$")
    split: bool = True
    batch_ids: list[int] | None = None
    section_ids: list[int] | None = None
    plan_digest: str | None = None


def _alloc_plan(db: Session, session_id: int, data: AllocIn, lock: bool = False):
    open_regs = select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))
    stmt = (select(Registration, StudentProfile.reg_no, Section.name).join(StudentProfile, StudentProfile.user_id == Registration.student_id)
            .outerjoin(Section, Section.id == Registration.section_id).where(Registration.session_id == session_id, Registration.id.notin_(open_regs)))
    if data.batch_ids:
        stmt = stmt.where(Registration.batch_id.in_(data.batch_ids))
    if data.section_ids:
        stmt = stmt.where(Registration.section_id.in_(data.section_ids))
    if lock:
        stmt = stmt.with_for_update(of=Registration)
    rows = db.execute(stmt).all()
    regs = {r.id: r for r, *_ in rows}
    units: list[Unit] = []
    if data.mode == "section":
        groups: dict[int | None, list] = {}
        for r, reg_no, sname in rows:
            groups.setdefault(r.section_id, []).append((reg_no, r.id, sname))
        for sec_id, members in groups.items():
            members.sort()
            if sec_id is None:
                units += [Unit(f"reg{rid}", reg_no, (rid,)) for reg_no, rid, _ in members]
            else:
                units.append(Unit(f"sec{sec_id}", members[0][2], tuple(rid for _, rid, _ in members)))
    else:
        units = [Unit(f"reg{r.id}", reg_no, (r.id,)) for r, reg_no, _ in rows]
    plan = plan_allocation(_supervisors(db), units, data.mode, data.split)
    return plan, regs


@router.post("/allocation/auto/preview")
def alloc_preview(data: AllocIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    plan, _ = _alloc_plan(db, session.id, data)
    if not plan.decisions:
        raise HTTPException(409, "There are no unassigned students to allocate.")
    names = {s.id: s.name for s in _supervisors(db)}
    out = plan.as_dict()
    out["digest"] = plan.digest()
    for d in out["decisions"]:
        d["supervisor_name"] = names.get(d["supervisor_id"])
        d["students"] = len(d.pop("reg_ids"))
    out["supervisors"] = [{"id": s.id, "name": s.name, "before": s.load, "after": plan.loads_after.get(s.id, s.load), "capacity": s.capacity} for s in _supervisors(db)]
    return out


def _assign_regs(db: Session, actor: User, reg: Registration, supervisor_id: int, reason: str, source: str) -> None:
    cur = db.scalar(select(SupervisorAssignment).where(SupervisorAssignment.registration_id == reg.id, SupervisorAssignment.ended_at.is_(None)).with_for_update())
    if cur is not None:
        if cur.supervisor_id == supervisor_id:
            return
        cur.ended_at = datetime.now(timezone.utc)  # history kept, never deleted
        db.flush()
    db.add(SupervisorAssignment(registration_id=reg.id, supervisor_id=supervisor_id, reason=reason[:200], source=source))
    notify(db, [reg.student_id, supervisor_id], "assignment", "Supervisor assignment", "A faculty supervisor assignment was made or changed.")
    audit(db, actor, "assignment.reassign" if cur else "assignment.assign", "registration", reg.id, {"supervisor_id": supervisor_id, "source": source, "reason": reason})


@router.post("/allocation/auto/apply", status_code=201)
def alloc_apply(data: AllocIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    session = active_session(db)
    if not data.plan_digest:
        raise HTTPException(422, "Preview the allocation first and send its digest.")
    plan, regs = _alloc_plan(db, session.id, data, lock=True)
    if plan.digest() != data.plan_digest:
        raise HTTPException(409, "The data changed since the preview. Preview again.")
    n = 0
    for d in plan.assigned:  # existing assignments are never in the plan, so manual work is never overwritten
        for rid in d.reg_ids:
            _assign_regs(db, user, regs[rid], d.supervisor_id, d.reason, "auto")
            n += 1
    audit(db, user, "allocation.auto", "session", session.id, {"mode": data.mode, "assigned": n, "unassigned": sum(len(d.reg_ids) for d in plan.unassigned), "digest": plan.digest()})
    db.commit()
    return {"assigned": n, "unassigned": sum(len(d.reg_ids) for d in plan.unassigned)}


class ManualIn(BaseModel):
    model_config = TRIMMED
    supervisor_id: int
    section_id: int | None = None
    registration_ids: list[int] | None = None
    reason: str | None = Field(None, max_length=150)
    confirm_replace: bool = False
    allow_over_capacity: bool = False


def _manual_plan(db: Session, data: ManualIn):
    session = active_session(db)
    sp = db.get(SupervisorProfile, data.supervisor_id)
    if sp is None:
        raise HTTPException(404, "Supervisor not found")
    if bool(data.section_id) == bool(data.registration_ids):
        raise HTTPException(422, "Choose either a section or a list of students.")
    stmt = select(Registration).where(Registration.session_id == session.id)
    stmt = stmt.where(Registration.section_id == data.section_id) if data.section_id else stmt.where(Registration.id.in_(set(data.registration_ids or [])))
    regs = list(db.scalars(stmt.with_for_update()))
    if data.registration_ids and len(regs) != len(set(data.registration_ids)):
        raise HTTPException(404, "Some students are not registered in the active session.")
    if not regs:
        raise HTTPException(409, "The section has no students.")
    cur = {a.registration_id: a for a in db.scalars(select(SupervisorAssignment).where(SupervisorAssignment.registration_id.in_([r.id for r in regs]), SupervisorAssignment.ended_at.is_(None)))}
    changing = [r for r in regs if cur.get(r.id) is None or cur[r.id].supervisor_id != data.supervisor_id]
    replacing = [r for r in changing if r.id in cur]
    load = _loads(db).get(data.supervisor_id, 0)
    return regs, changing, replacing, load, sp


@router.post("/allocation/manual/preview")
def manual_preview(data: ManualIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    regs, changing, replacing, load, sp = _manual_plan(db, data)
    after = load + len(changing)
    return {"students_in_scope": len(regs), "will_assign": len(changing), "will_replace_existing": len(replacing), "load_before": load, "load_after": after,
            "capacity": sp.max_students, "over_capacity": sp.max_students is not None and after > sp.max_students}


@router.post("/allocation/manual/apply")
def manual_apply(data: ManualIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    regs, changing, replacing, load, sp = _manual_plan(db, data)
    if data.section_id:
        sec = _get_section(db, data.section_id, lock=True)
        _check_section_supervisor_uniqueness(db, sec.batch_id, data.supervisor_id, exclude_section_id=sec.id)
    if replacing and not data.confirm_replace:
        raise HTTPException(409, f"{len(replacing)} student(s) already have a supervisor. Confirm replacement to reassign them.")
    if sp.max_students is not None and load + len(changing) > sp.max_students and not data.allow_over_capacity:
        raise HTTPException(409, f"This would exceed the supervisor's capacity ({sp.max_students}). Confirm to override.")
    if data.section_id:
        sec.supervisor_id = data.supervisor_id
        db.flush()
    for r in changing:
        _assign_regs(db, user, r, data.supervisor_id, data.reason or "manual assignment", "manual")
    db.commit()
    return {"assigned": len(changing)}


@router.get("/allocation/history")
def allocation_history(registration_id: int | None = None, limit: int = Query(100, ge=1, le=500), user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(SupervisorAssignment, StudentProfile.reg_no, User.full_name).join(Registration, Registration.id == SupervisorAssignment.registration_id)
            .join(StudentProfile, StudentProfile.user_id == Registration.student_id).join(User, User.id == SupervisorAssignment.supervisor_id)
            .order_by(SupervisorAssignment.id.desc()).limit(limit))
    if registration_id:
        stmt = stmt.where(SupervisorAssignment.registration_id == registration_id)
    return {"items": [{"id": a.id, "registration_id": a.registration_id, "reg_no": reg, "supervisor": sup, "source": a.source, "reason": a.reason,
                       "started_at": a.started_at, "ended_at": a.ended_at} for a, reg, sup in db.execute(stmt).all()]}
