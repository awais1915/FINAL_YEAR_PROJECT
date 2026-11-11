"""Coordinator: batches, sections (auto/manual), supervisor capacity and allocation (auto/manual), assignment history.

Every mutating action is Coordinator-only (dependency), transactional, audited, and - for bulk actions - preceded by a
preview whose digest must be sent back on apply, so what is saved is exactly what was reviewed.
"""
from datetime import datetime, timezone
import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.access import notify
from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain.allocation import Sup, Unit, plan_allocation
from app.domain.sectioning import Candidate, ExistingSection, PlanError, plan_rebalance, plan_sections
from app.models import (AcademicSession, Batch, Registration, Role, Section, SectionMove, StudentProfile, SupervisorAssignment, SupervisorProfile, User)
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
    name: str = Field(min_length=2, max_length=60)
    term: str | None = Field(None, max_length=30)
    year: int | None = Field(None, ge=2000, le=2100)


class BatchPatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=60)
    term: str | None = Field(None, max_length=30)
    year: int | None = Field(None, ge=2000, le=2100)
    is_active: bool | None = None


def _batch_out(db: Session, b: Batch, session_id: int | None) -> dict:
    regs = select(Registration.id, Registration.section_id).where(Registration.batch_id == b.id)
    if session_id:
        regs = regs.where(Registration.session_id == session_id)
    rows = db.execute(regs).all()
    open_regs = set(db.scalars(select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))))
    return {"id": b.id, "name": b.name, "term": b.term, "year": b.year, "is_active": b.is_active, "students": len(rows),
            "unsectioned": sum(1 for _, s in rows if s is None), "unassigned": sum(1 for r, _ in rows if r not in open_regs),
            "sections": db.scalar(select(func.count()).select_from(Section).where(Section.batch_id == b.id)) or 0}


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
    rows = db.execute(select(Registration.id, StudentProfile.user_id, StudentProfile.reg_no, User.full_name, Section.name)
                      .join(StudentProfile, StudentProfile.user_id == Registration.student_id).join(User, User.id == StudentProfile.user_id)
                      .outerjoin(Section, Section.id == Registration.section_id).where(Registration.batch_id == bid).order_by(StudentProfile.reg_no)).all()
    return {"items": [{"registration_id": r, "student_id": s, "reg_no": g, "name": n, "section": sec} for r, s, g, n, sec in rows]}


# ------------------------------------------------------------------ sections
class SectionIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    batch_id: int | None = None
    capacity: int | None = Field(None, ge=1, le=500)


class SectionPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=60)
    capacity: int | None = Field(None, ge=1, le=500)


def _section_out(db: Session, s: Section, size: int, batch_names: dict) -> dict:
    sups = db.execute(select(User.id, User.full_name, func.count(SupervisorAssignment.id)).join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
                      .join(Registration, Registration.id == SupervisorAssignment.registration_id)
                      .where(Registration.section_id == s.id, SupervisorAssignment.ended_at.is_(None)).group_by(User.id, User.full_name)).all()
    return {"id": s.id, "name": s.name, "batch_id": s.batch_id, "batch_name": batch_names.get(s.batch_id), "capacity": s.capacity, "size": size,
            "supervisors": [{"id": i, "name": n, "students": c} for i, n, c in sups]}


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
    s = Section(session_id=session.id, name=" ".join(data.name.split()), batch_id=data.batch_id, capacity=data.capacity)
    db.add(s)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A section with this name already exists in the session.")
    audit(db, user, "section.create", "section", s.id, {"name": s.name, "batch_id": s.batch_id, "capacity": s.capacity})
    db.commit()
    return {"id": s.id}


@router.patch("/sections/{sid}")
def edit_section(sid: int, data: SectionPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = _get_section(db, sid, lock=True)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("capacity") is not None and changes["capacity"] < _section_sizes(db, s.session_id).get(s.id, 0):
        raise HTTPException(409, "Capacity cannot be lower than the number of students already in the section.")
    if "name" in changes and changes["name"]:
        changes["name"] = " ".join(changes["name"].split())
    for k, v in changes.items():
        setattr(s, k, v)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A section with this name already exists in the session.")
    audit(db, user, "section.update", "section", s.id, changes)
    db.commit()
    return {"ok": True}


@router.delete("/sections/{sid}")
def delete_section(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = _get_section(db, sid, lock=True)
    if _section_sizes(db, s.session_id).get(s.id, 0):
        raise HTTPException(409, "Only empty sections can be deleted. Move or merge the students first.")
    audit(db, user, "section.delete", "section", s.id, {"name": s.name})
    db.delete(s)
    db.commit()
    return {"ok": True}


@router.get("/sections/{sid}/students")
def section_students(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    _get_section(db, sid)
    rows = db.execute(select(Registration.id, StudentProfile.user_id, StudentProfile.reg_no, User.full_name, Batch.name)
                      .join(StudentProfile, StudentProfile.user_id == Registration.student_id).join(User, User.id == StudentProfile.user_id)
                      .outerjoin(Batch, Batch.id == Registration.batch_id).where(Registration.section_id == sid).order_by(StudentProfile.reg_no)).all()
    return {"items": [{"registration_id": r, "student_id": s, "reg_no": g, "name": n, "batch": b} for r, s, g, n, b in rows]}


class MoveIn(BaseModel):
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
    db.commit()
    return {"moved": len(regs)}


class MergeIn(BaseModel):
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
def list_supervisors(user: User = Depends(coord), db: Session = Depends(get_db)):
    loads = _loads(db)
    rows = db.execute(select(User.id, User.full_name, User.email, SupervisorProfile.designation, SupervisorProfile.max_students)
                      .join(SupervisorProfile, SupervisorProfile.user_id == User.id).where(User.is_active.is_(True)).order_by(User.full_name)).all()
    secs = db.execute(select(SupervisorAssignment.supervisor_id, Section.id, Section.name, func.count())
                      .join(Registration, Registration.id == SupervisorAssignment.registration_id).join(Section, Section.id == Registration.section_id)
                      .where(SupervisorAssignment.ended_at.is_(None)).group_by(SupervisorAssignment.supervisor_id, Section.id, Section.name)).all()
    by_sup: dict[int, list] = {}
    for sup, sid, sname, c in secs:
        by_sup.setdefault(sup, []).append({"section_id": sid, "name": sname, "students": c})
    return {"items": [{"id": i, "name": n, "email": e, "designation": d, "max_students": cap, "assigned": loads.get(i, 0),
                       "remaining": None if cap is None else cap - loads.get(i, 0), "sections": by_sup.get(i, [])} for i, n, e, d, cap in rows]}


@router.get("/supervisors/{sid}")
def supervisor_detail(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    sp = db.get(SupervisorProfile, sid)
    u = db.get(User, sid)
    if sp is None or u is None:
        raise HTTPException(404, "Supervisor not found")
    rows = db.execute(select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name, Section.name, Batch.name)
                      .join(Registration, Registration.student_id == StudentProfile.user_id).join(User, User.id == StudentProfile.user_id)
                      .join(SupervisorAssignment, (SupervisorAssignment.registration_id == Registration.id) & SupervisorAssignment.ended_at.is_(None) & (SupervisorAssignment.supervisor_id == sid))
                      .outerjoin(Section, Section.id == Registration.section_id).outerjoin(Batch, Batch.id == Registration.batch_id).order_by(StudentProfile.reg_no)).all()
    return {"id": sid, "name": u.full_name, "email": u.email, "designation": sp.designation, "max_students": sp.max_students, "assigned": len(rows),
            "students": [{"student_id": i, "reg_no": r, "name": n, "section": s, "batch": b} for i, r, n, s, b in rows]}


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
    if replacing and not data.confirm_replace:
        raise HTTPException(409, f"{len(replacing)} student(s) already have a supervisor. Confirm replacement to reassign them.")
    if sp.max_students is not None and load + len(changing) > sp.max_students and not data.allow_over_capacity:
        raise HTTPException(409, f"This would exceed the supervisor's capacity ({sp.max_students}). Confirm to override.")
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
