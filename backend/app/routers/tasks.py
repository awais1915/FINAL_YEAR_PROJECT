"""Unified Weekly Logs & Progress Reports — Supervisor Submission Tasks & Student File Submissions (Part C).

A task is created ONCE by a supervisor (scoped to all of their assigned students or one section). Students in that
scope see the task automatically, upload files before the backend-enforced deadline, and keep full version history.
Closing or expiring a task never deletes it or its submissions; supervisors can reactivate, extend deadlines, or
reopen for individual students.
"""
from datetime import datetime, timezone
import json
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from app.validation import TRIMMED
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.access import active_registration, assigned_student_ids, notify, safe_file, store_dir, supervisor_of, supervises
from app.audit import audit
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import files as filelib
from app.models import Registration, Role, Section, StudentProfile, SubmissionTask, SupervisorAssignment, TaskSubmission, User

router = APIRouter(prefix="/api", tags=["tasks"])
student_only = require_roles(Role.student)
staff = require_roles(Role.supervisor, Role.coordinator)

VALID_CATEGORIES = {"weekly_log", "progress_report", "final_report", "other"}


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        raise HTTPException(422, "due_at must include a timezone offset.")
    return dt.astimezone(timezone.utc)


def _parse_allowed_types(raw: str | list[str]) -> list[str]:
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw) if raw.strip().startswith("[") else [x.strip() for x in raw.split(",")]
        except Exception:
            parsed = [x.strip() for x in raw.split(",")]
    else:
        parsed = list(raw)
    cleaned = []
    for ext in parsed:
        e = str(ext).strip().lower().lstrip(".")
        if e and e in filelib.TASK_TYPES and e not in cleaned:
            cleaned.append(e)
    if not cleaned:
        raise HTTPException(422, f"Select at least one valid file type ({', '.join(sorted(filelib.TASK_TYPES)).upper()}).")
    return cleaned


def _task_target_students(db: Session, supervisor_id: int, section_id: int | None) -> list[tuple[int, str, str, str | None]]:
    """Return [(student_id, full_name, reg_no, section_name)] for students assigned to `supervisor_id` (and `section_id`)."""
    stmt = (
        select(User.id, User.full_name, StudentProfile.reg_no, Section.name)
        .join(StudentProfile, StudentProfile.user_id == User.id)
        .join(Registration, Registration.student_id == User.id)
        .join(
            SupervisorAssignment,
            (SupervisorAssignment.registration_id == Registration.id)
            & (SupervisorAssignment.supervisor_id == supervisor_id)
            & SupervisorAssignment.ended_at.is_(None),
        )
        .outerjoin(Section, Section.id == Registration.section_id)
        .order_by(StudentProfile.reg_no)
    )
    if section_id is not None:
        stmt = stmt.where(Registration.section_id == section_id)
    return list(db.execute(stmt).all())


def _student_matches_task(db: Session, student_id: int, task: SubmissionTask) -> bool:
    if supervisor_of(db, student_id) != task.supervisor_id:
        return False
    if task.section_id is not None:
        reg = active_registration(db, student_id)
        return bool(reg and reg.section_id == task.section_id)
    return True


def _effective_due(task: SubmissionTask, student_id: int) -> datetime:
    ext_map = task.student_extensions or {}
    raw = ext_map.get(str(student_id))
    if raw:
        try:
            dt = datetime.fromisoformat(raw)
            if dt.tzinfo is not None and dt > task.due_at:
                return dt.astimezone(timezone.utc)
        except ValueError:
            pass
    return task.due_at


def _can_student_submit(task: SubmissionTask, student_id: int, current_sub: TaskSubmission | None, now: datetime) -> tuple[bool, str | None]:
    if task.status != "open":
        return False, "Closed by supervisor"
    eff_due = _effective_due(task, student_id)
    if current_sub and current_sub.status == "needs_revision":
        return True, None
    if now > eff_due:
        return False, "Submission deadline has passed"
    return True, None


def _sub_out(s: TaskSubmission) -> dict:
    return {
        "id": s.id,
        "task_id": s.task_id,
        "student_id": s.student_id,
        "version": s.version,
        "is_current": s.is_current,
        "original_name": s.original_name,
        "file_kind": s.file_kind,
        "size_bytes": s.size_bytes,
        "comment": s.comment,
        "status": s.status,
        "feedback": s.feedback,
        "reviewed_at": s.reviewed_at,
        "submitted_at": s.submitted_at,
    }


def _task_out(db: Session, t: SubmissionTask, sec_names: dict[int, str], sup_names: dict[int, str]) -> dict:
    now = datetime.now(timezone.utc)
    return {
        "id": t.id,
        "supervisor_id": t.supervisor_id,
        "supervisor_name": sup_names.get(t.supervisor_id, "Supervisor"),
        "section_id": t.section_id,
        "section_name": sec_names.get(t.section_id) if t.section_id else "All Assigned Sections",
        "title": t.title,
        "description": t.description,
        "category": t.category,
        "allowed_types": t.allowed_types,
        "max_mb": t.max_mb,
        "due_at": t.due_at,
        "status": t.status,
        "is_past_due": now > t.due_at,
        "effective_state": "closed" if t.status != "open" else ("expired" if now > t.due_at else "active"),
        "has_attachment": bool(t.attachment_stored_name),
        "attachment_name": t.attachment_original_name,
        "created_at": t.created_at,
    }


# ---------------- Supervisor: sections & tasks ----------------
@router.get("/supervisor/sections")
def supervisor_sections(user: User = Depends(staff), db: Session = Depends(get_db)):
    """Sections where the current supervisor has assigned students (or all sections for Coordinator)."""
    if user.role is Role.coordinator:
        rows = db.execute(
            select(Section.id, Section.name, func.count(Registration.id))
            .outerjoin(Registration, Registration.section_id == Section.id)
            .group_by(Section.id, Section.name)
            .order_by(Section.name)
        ).all()
    else:
        rows = db.execute(
            select(Section.id, Section.name, func.count(Registration.id))
            .join(Registration, Registration.section_id == Section.id)
            .join(
                SupervisorAssignment,
                (SupervisorAssignment.registration_id == Registration.id)
                & (SupervisorAssignment.supervisor_id == user.id)
                & SupervisorAssignment.ended_at.is_(None),
            )
            .group_by(Section.id, Section.name)
            .order_by(Section.name)
        ).all()
    total_assigned = len(assigned_student_ids(db, user.id)) if user.role is Role.supervisor else 0
    return {
        "total_assigned_students": total_assigned,
        "items": [{"id": sid, "name": sname, "students": cnt} for sid, sname, cnt in rows],
    }


@router.post("/tasks", status_code=201)
def create_task(
    title: str = Form(..., min_length=3, max_length=200),
    description: str | None = Form(None, max_length=5000),
    category: str = Form("weekly_log"),
    section_id: int | None = Form(None),
    allowed_types: str = Form("pdf,docx,zip"),
    max_mb: int = Form(10, ge=1, le=25),
    due_at: datetime = Form(...),
    file: UploadFile | None = File(None),
    user: User = Depends(require_roles(Role.supervisor)),
    db: Session = Depends(get_db),
):
    if category not in VALID_CATEGORIES:
        raise HTTPException(422, "Invalid submission category.")
    if not title.strip() or len(title.strip()) < 3:
        raise HTTPException(422, "Title must have at least 3 characters.")
    types_list = _parse_allowed_types(allowed_types)
    due_utc = _utc(due_at)
    if due_utc <= datetime.now(timezone.utc):
        raise HTTPException(422, "Due date must be in the future.")

    targets = _task_target_students(db, user.id, section_id)
    if section_id is not None and not targets:
        raise HTTPException(403, "You have no assigned students in the selected section.")

    stored_name = orig_name = None
    if file is not None and file.filename:
        content = file.file.read(15 * 1024 * 1024 + 1)
        try:
            ext = filelib.validate_document(file.filename, content, filelib.TASK_TYPES, 15 * 1024 * 1024)
        except filelib.FileError as e:
            raise HTTPException(422, str(e))
        stored_name = f"{uuid.uuid4().hex}.{ext}"
        orig_name = file.filename[:200]
        (store_dir("task_refs") / stored_name).write_bytes(content)

    task = SubmissionTask(
        supervisor_id=user.id,
        section_id=section_id,
        title=title.strip(),
        description=(description or "").strip() or None,
        category=category,
        allowed_types=types_list,
        max_mb=max_mb,
        due_at=due_utc,
        status="open",
        student_extensions={},
        attachment_stored_name=stored_name,
        attachment_original_name=orig_name,
    )
    db.add(task)
    db.flush()

    student_ids = [sid for sid, *_ in targets]
    if student_ids:
        notify(
            db,
            student_ids,
            "academic",
            f"New submission task: {task.title}",
            f"Due {due_utc:%Y-%m-%d %H:%M} UTC. Allowed formats: {', '.join(t.upper() for t in types_list)}.",
        )
    audit(db, user, "task.create", "submission_task", task.id, {"section_id": section_id, "students": len(student_ids)})
    db.commit()
    return {"id": task.id, "students_notified": len(student_ids)}


@router.get("/tasks")
def list_supervisor_tasks(user: User = Depends(staff), db: Session = Depends(get_db)):
    stmt = select(SubmissionTask).order_by(SubmissionTask.id.desc())
    if user.role is Role.supervisor:
        stmt = stmt.where(SubmissionTask.supervisor_id == user.id)
    tasks = db.scalars(stmt.limit(100)).all()
    sec_names = {s.id: s.name for s in db.scalars(select(Section))}
    sup_names = {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_({t.supervisor_id for t in tasks} or {-1})))}

    items = []
    for t in tasks:
        targets = _task_target_students(db, t.supervisor_id, t.section_id)
        target_ids = {sid for sid, *_ in targets}
        subs = db.scalars(
            select(TaskSubmission).where(TaskSubmission.task_id == t.id, TaskSubmission.is_current.is_(True))
        ).all()
        subs_in_scope = [s for s in subs if s.student_id in target_ids]
        submitted_cnt = len(subs_in_scope)
        reviewed_cnt = sum(1 for s in subs_in_scope if s.status == "reviewed")
        d = _task_out(db, t, sec_names, sup_names)
        d["total_students"] = len(target_ids)
        d["submitted_count"] = submitted_cnt
        d["reviewed_count"] = reviewed_cnt
        d["pending_count"] = max(0, len(target_ids) - submitted_cnt)
        items.append(d)
    return {"items": items}


@router.get("/tasks/{task_id}")
def get_task_monitoring(task_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    t = db.get(SubmissionTask, task_id)
    if t is None or (user.role is Role.supervisor and t.supervisor_id != user.id):
        raise HTTPException(404, "Submission task not found")
    sec_names = {s.id: s.name for s in db.scalars(select(Section))}
    sup_names = {t.supervisor_id: (db.get(User, t.supervisor_id).full_name if db.get(User, t.supervisor_id) else "Supervisor")}
    now = datetime.now(timezone.utc)

    targets = _task_target_students(db, t.supervisor_id, t.section_id)
    current_subs = {
        s.student_id: s
        for s in db.scalars(select(TaskSubmission).where(TaskSubmission.task_id == t.id, TaskSubmission.is_current.is_(True)))
    }
    ext_map = t.student_extensions or {}

    rows = []
    for sid, full_name, reg_no, sec_name in targets:
        sub = current_subs.get(sid)
        eff_due = _effective_due(t, sid)
        if sub is not None:
            row_status = sub.status  # submitted | late | reviewed | needs_revision
        else:
            row_status = "not_submitted" if (t.status != "open" or now > eff_due) else "pending"
        rows.append({
            "student_id": sid,
            "student_name": full_name,
            "reg_no": reg_no,
            "section_name": sec_name,
            "status": row_status,
            "submitted_at": sub.submitted_at if sub else None,
            "extended_until": ext_map.get(str(sid)),
            "submission": _sub_out(sub) if sub else None,
        })

    return {
        "task": _task_out(db, t, sec_names, sup_names),
        "students": rows,
    }


class TaskPatchIn(BaseModel):
    model_config = TRIMMED
    title: str | None = Field(None, min_length=3, max_length=200)
    description: str | None = Field(None, max_length=5000)
    due_at: datetime | None = None
    status: str | None = Field(None, pattern="^(open|closed)$")
    max_mb: int | None = Field(None, ge=1, le=25)


@router.patch("/tasks/{task_id}")
def update_task(task_id: int, data: TaskPatchIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    t = db.get(SubmissionTask, task_id)
    if t is None or (user.role is Role.supervisor and t.supervisor_id != user.id):
        raise HTTPException(404, "Submission task not found")
    changes = data.model_dump(exclude_unset=True)
    if "due_at" in changes and changes["due_at"] is not None:
        t.due_at = _utc(changes.pop("due_at"))
    for k, v in changes.items():
        if v is not None:
            setattr(t, k, v)
    targets = _task_target_students(db, t.supervisor_id, t.section_id)
    if ("due_at" in data.model_dump(exclude_unset=True) or data.status == "open") and targets:
        notify(
            db,
            [sid for sid, *_ in targets],
            "academic",
            f"Submission task updated: {t.title}",
            f"Status: {t.status}. Due: {t.due_at:%Y-%m-%d %H:%M} UTC.",
        )
    audit(db, user, "task.update", "submission_task", t.id, {"status": t.status, "due_at": t.due_at.isoformat()})
    db.commit()
    return {"ok": True, "status": t.status, "due_at": t.due_at}


class ReopenStudentIn(BaseModel):
    student_id: int
    extend_until: datetime


@router.post("/tasks/{task_id}/reopen-student")
def reopen_for_student(task_id: int, data: ReopenStudentIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    t = db.get(SubmissionTask, task_id)
    if t is None or (user.role is Role.supervisor and t.supervisor_id != user.id):
        raise HTTPException(404, "Submission task not found")
    if not supervises(db, t.supervisor_id, data.student_id):
        raise HTTPException(404, "Student is not assigned to this supervisor")
    until = _utc(data.extend_until)
    ext = dict(t.student_extensions or {})
    ext[str(data.student_id)] = until.isoformat()
    t.student_extensions = ext
    if t.status != "open":
        t.status = "open"
    notify(
        db,
        [data.student_id],
        "academic",
        f"Submission reopened: {t.title}",
        f"Your supervisor reopened '{t.title}' for you until {until:%Y-%m-%d %H:%M} UTC.",
    )
    audit(db, user, "task.reopen_student", "submission_task", t.id, {"student_id": data.student_id, "until": until.isoformat()})
    db.commit()
    return {"ok": True, "extended_until": until}


class TaskReviewIn(BaseModel):
    model_config = TRIMMED
    decision: str = Field(pattern="^(reviewed|needs_revision)$")
    feedback: str | None = Field(None, max_length=3000)


@router.post("/tasks/{task_id}/submissions/{sub_id}/review")
def review_task_submission(
    task_id: int,
    sub_id: int,
    data: TaskReviewIn,
    user: User = Depends(staff),
    db: Session = Depends(get_db),
):
    t = db.get(SubmissionTask, task_id)
    sub = db.get(TaskSubmission, sub_id)
    if t is None or sub is None or sub.task_id != t.id:
        raise HTTPException(404, "Submission not found")
    if user.role is Role.supervisor and t.supervisor_id != user.id:
        raise HTTPException(404, "Submission not found")
    if data.decision == "needs_revision" and not (data.feedback or "").strip():
        raise HTTPException(422, "Provide feedback explaining what the student should revise.")
    sub.status = data.decision
    sub.feedback = (data.feedback or "").strip() or None
    sub.reviewed_by = user.id
    sub.reviewed_at = datetime.now(timezone.utc)
    notify(
        db,
        [sub.student_id],
        "academic",
        f"Submission {data.decision.replace('_', ' ')}: {t.title}",
        sub.feedback or "Your supervisor reviewed your submission.",
    )
    audit(db, user, "task.submission.review", "task_submission", sub.id, {"decision": data.decision})
    db.commit()
    return {"ok": True, "status": sub.status}


# ---------------- Student: view tasks & submit files ----------------
@router.get("/student/tasks")
def list_student_tasks(user: User = Depends(student_only), db: Session = Depends(get_db)):
    sup_id = supervisor_of(db, user.id)
    if sup_id is None:
        return {"supervisor_assigned": False, "items": []}
    reg = active_registration(db, user.id)
    sec_id = reg.section_id if reg else None

    stmt = (
        select(SubmissionTask)
        .where(SubmissionTask.supervisor_id == sup_id)
        .order_by(SubmissionTask.due_at.asc(), SubmissionTask.id.desc())
    )
    tasks = [t for t in db.scalars(stmt).all() if t.section_id is None or t.section_id == sec_id]
    sec_names = {s.id: s.name for s in db.scalars(select(Section))}
    sup_user = db.get(User, sup_id)
    sup_names = {sup_id: sup_user.full_name if sup_user else "Supervisor"}

    all_subs = db.scalars(
        select(TaskSubmission)
        .where(TaskSubmission.student_id == user.id, TaskSubmission.task_id.in_([t.id for t in tasks] or [-1]))
        .order_by(TaskSubmission.version.desc())
    ).all()
    by_task: dict[int, list[TaskSubmission]] = {}
    for s in all_subs:
        by_task.setdefault(s.task_id, []).append(s)

    now = datetime.now(timezone.utc)
    items = []
    for t in tasks:
        versions = by_task.get(t.id, [])
        cur = next((s for s in versions if s.is_current), None)
        can_sub, reason = _can_student_submit(t, user.id, cur, now)
        eff_due = _effective_due(t, user.id)
        d = _task_out(db, t, sec_names, sup_names)
        d["effective_due_at"] = eff_due
        d["can_submit"] = can_sub
        d["closed_reason"] = reason
        d["current_submission"] = _sub_out(cur) if cur else None
        d["history"] = [_sub_out(s) for s in versions]
        items.append(d)
    return {"supervisor_assigned": True, "supervisor_name": sup_names[sup_id], "items": items}


@router.post("/student/tasks/{task_id}/submit", status_code=201)
def submit_student_task(
    task_id: int,
    file: UploadFile = File(...),
    comment: str | None = Form(None, max_length=1000),
    user: User = Depends(student_only),
    db: Session = Depends(get_db),
):
    t = db.get(SubmissionTask, task_id)
    if t is None or not _student_matches_task(db, user.id, t):
        raise HTTPException(404, "Submission task not found")

    cur = db.scalar(
        select(TaskSubmission).where(
            TaskSubmission.task_id == t.id, TaskSubmission.student_id == user.id, TaskSubmission.is_current.is_(True)
        )
    )
    now = datetime.now(timezone.utc)
    can_sub, reason = _can_student_submit(t, user.id, cur, now)
    if not can_sub:
        raise HTTPException(409, f"Cannot submit: {reason}.")

    max_bytes = (t.max_mb or 10) * 1024 * 1024
    content = file.file.read(max_bytes + 1)
    allowed = set(t.allowed_types or ["pdf", "docx", "zip"])
    try:
        ext = filelib.validate_document(file.filename or "submission", content, allowed, max_bytes)
    except filelib.FileError as e:
        raise HTTPException(422, str(e))

    stored = f"{uuid.uuid4().hex}.{ext}"
    path = store_dir("task_submissions") / stored
    path.write_bytes(content)

    try:
        nxt = (
            db.scalar(
                select(func.max(TaskSubmission.version)).where(
                    TaskSubmission.task_id == t.id, TaskSubmission.student_id == user.id
                )
            )
            or 0
        ) + 1
        db.execute(
            update(TaskSubmission)
            .where(TaskSubmission.task_id == t.id, TaskSubmission.student_id == user.id, TaskSubmission.is_current.is_(True))
            .values(is_current=False)
        )
        sub_status = "late" if now > t.due_at else "submitted"
        sub = TaskSubmission(
            task_id=t.id,
            student_id=user.id,
            version=nxt,
            is_current=True,
            stored_name=stored,
            original_name=(file.filename or "submission")[:200],
            file_kind=ext,
            size_bytes=len(content),
            comment=(comment or "").strip() or None,
            status=sub_status,
        )
        db.add(sub)
        db.flush()
        notify(
            db,
            [t.supervisor_id],
            "submission",
            f"Submission uploaded: {t.title}",
            f"{user.full_name} uploaded {sub.original_name} (v{nxt}).",
        )
        audit(db, user, "task.submit", "task_submission", sub.id, {"task_id": t.id, "version": nxt, "status": sub_status})
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise HTTPException(500, "Could not save submission.")

    return {"submission": _sub_out(sub)}


# ---------------- Downloads / Previews ----------------
@router.get("/tasks/{task_id}/attachment")
def download_task_attachment(task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    t = db.get(SubmissionTask, task_id)
    if t is None or not t.attachment_stored_name:
        raise HTTPException(404, "Attachment not found")
    if user.role is Role.student and not _student_matches_task(db, user.id, t):
        raise HTTPException(404, "Attachment not found")
    if user.role is Role.supervisor and t.supervisor_id != user.id:
        raise HTTPException(404, "Attachment not found")
    path = safe_file("task_refs", t.attachment_stored_name)
    ext = path.suffix.lstrip(".")
    return FileResponse(
        path,
        media_type=filelib.MEDIA.get(ext, "application/octet-stream"),
        headers={"Content-Disposition": f'attachment; filename="task-{t.id}-ref.{ext}"'},
    )


@router.get("/tasks/submissions/{sub_id}/file")
def download_submission_file(
    sub_id: int,
    inline: bool = Query(False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = db.get(TaskSubmission, sub_id)
    if sub is None:
        raise HTTPException(404, "File not found")
    t = db.get(SubmissionTask, sub.task_id)
    allowed = (
        user.id == sub.student_id
        or user.role is Role.coordinator
        or (user.role is Role.supervisor and t is not None and t.supervisor_id == user.id)
    )
    if not allowed:
        raise HTTPException(404, "File not found")
    path = safe_file("task_submissions", sub.stored_name)
    ext = path.suffix.lstrip(".")
    disp = "inline" if inline and ext in {"pdf", "png", "jpg", "webp", "txt"} else "attachment"
    return FileResponse(
        path,
        media_type=filelib.MEDIA.get(ext, "application/octet-stream"),
        headers={"Content-Disposition": f'{disp}; filename="submission-{sub.id}-v{sub.version}.{ext}"'},
    )
