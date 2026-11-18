"""Notifications, announcements, resources, student import, sessions, configuration, audit view, user admin."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.access import active_registration, assigned_student_ids, notify, safe_file, store_dir, supervisor_of
from app.audit import audit
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import files as filelib
from app.domain.grading import validate_weights
from app.models import (AcademicSession, Announcement, AnnouncementRead, AuditLog, Notification, Registration, Resource,
                        Role, Section, SupervisorAssignment, SupervisorProfile, SystemConfig, User)

router = APIRouter(prefix="/api", tags=["platform"])
coord = require_roles(Role.coordinator)
staff = require_roles(Role.supervisor, Role.coordinator)
RESOURCE_TYPES = {"pdf", "docx", "xlsx", "pptx", "png", "jpg", "jpeg"}
ANNOUNCE_CATEGORIES = {"academic", "assignment", "weekly_submission", "meeting", "internship", "general"}


# ============================ Notifications ============================
@router.get("/notifications")
def my_notifications(unread_only: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc())
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    unread = db.scalar(select(func.count()).select_from(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)))
    return {"unread": unread, "items": [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "read": n.read_at is not None,
                                         "created_at": n.created_at} for n in db.scalars(stmt.limit(100))]}


@router.post("/notifications/read-all")
def read_all(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)).values(read_at=datetime.now(timezone.utc)))
    db.commit()
    return {"ok": True}


@router.post("/notifications/{nid}/read")
def read_one(nid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, nid)
    if n is None or n.user_id != user.id:
        raise HTTPException(404, "Notification not found")
    n.read_at = n.read_at or datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.delete("/notifications/{nid}")
def delete_notification(nid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Clears an individual notification from the user's inbox without affecting the underlying entity."""
    n = db.get(Notification, nid)
    if n is None or n.user_id != user.id:
        raise HTTPException(404, "Notification not found")
    db.delete(n)
    db.commit()
    return {"ok": True}


@router.delete("/notifications")
def clear_all_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Clears all notifications for the current user."""
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id)).all()
    for r in rows:
        db.delete(r)
    db.commit()
    return {"ok": True, "deleted": len(rows)}


# ============================ Announcements ============================
class AnnouncementIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=3, max_length=5000)
    audience: str = Field("all", pattern="^(all|students|supervisors)$")
    category: str = Field("general", pattern="^(academic|assignment|weekly_submission|meeting|internship|general)$")
    priority: str = Field("normal", pattern="^(normal|important)$")
    section_id: int | None = None


def _audience_for(role: Role) -> list[str]:
    return ["all", "students"] if role is Role.student else ["all", "supervisors"] if role is Role.supervisor else ["all", "students", "supervisors"]


def _student_can_see_announcement(db: Session, student_id: int, a: Announcement, author_role: Role | None) -> bool:
    if a.audience not in ("all", "students"):
        return False
    if author_role is Role.coordinator or author_role is None:
        if a.section_id is not None:
            reg = active_registration(db, student_id)
            return bool(reg and reg.section_id == a.section_id)
        return True
    # Supervisor announcement: only visible to students assigned to that supervisor (and in section_id if set)
    sup_id = supervisor_of(db, student_id)
    if sup_id != a.author_id:
        return False
    if a.section_id is not None:
        reg = active_registration(db, student_id)
        return bool(reg and reg.section_id == a.section_id)
    return True


@router.get("/announcements")
def announcements(category: str | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(Announcement).order_by(Announcement.id.desc()).limit(100)
    if category:
        stmt = stmt.where(Announcement.category == category)
    all_rows = db.scalars(stmt).all()
    author_ids = {a.author_id for a in all_rows if a.author_id} or {-1}
    authors = {u.id: u for u in db.scalars(select(User).where(User.id.in_(author_ids)))}
    sec_ids = {a.section_id for a in all_rows if a.section_id} or {-1}
    sections = {s.id: s.name for s in db.scalars(select(Section).where(Section.id.in_(sec_ids)))}
    read_ids = set(db.scalars(select(AnnouncementRead.announcement_id).where(AnnouncementRead.user_id == user.id)))

    visible: list[Announcement] = []
    for a in all_rows:
        au = authors.get(a.author_id)
        if user.role is Role.coordinator:
            visible.append(a)
        elif user.role is Role.supervisor:
            if a.author_id == user.id or (a.audience in ("all", "supervisors") and (au is None or au.role is Role.coordinator)):
                visible.append(a)
        else:
            if _student_can_see_announcement(db, user.id, a, au.role if au else None):
                visible.append(a)

    return {
        "items": [
            {
                "id": a.id,
                "title": a.title,
                "body": a.body,
                "audience": a.audience,
                "category": a.category,
                "priority": a.priority,
                "section_id": a.section_id,
                "section_name": sections.get(a.section_id),
                "author_id": a.author_id,
                "author_name": authors[a.author_id].full_name if a.author_id in authors else "Coordinator",
                "author_role": authors[a.author_id].role.value if a.author_id in authors else "coordinator",
                "has_attachment": bool(a.attachment_stored_name),
                "attachment_name": a.attachment_original_name,
                "read": a.id in read_ids,
                "created_at": a.created_at,
            }
            for a in visible
        ]
    }


def _target_Recipients(db: Session, user: User, audience: str, section_id: int | None) -> list[int]:
    if user.role is Role.supervisor:
        ids = assigned_student_ids(db, user.id)
        if section_id is not None and ids:
            ids = list(db.scalars(select(Registration.student_id).where(
                Registration.student_id.in_(ids), Registration.section_id == section_id
            )))
        return ids
    roles = {"all": [Role.student, Role.supervisor], "students": [Role.student], "supervisors": [Role.supervisor]}[audience]
    if section_id is not None and Role.student in roles:
        return list(db.scalars(select(Registration.student_id).where(Registration.section_id == section_id)))
    return list(db.scalars(select(User.id).where(User.role.in_(roles), User.is_active.is_(True))))


@router.post("/coordinator/announcements", status_code=201)
def post_announcement(data: AnnouncementIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    a = Announcement(author_id=user.id, title=data.title, body=data.body, audience=data.audience,
                     category=data.category, priority=data.priority, section_id=data.section_id)
    db.add(a)
    db.flush()
    kind = "academic" if data.category in ("academic", "assignment", "weekly_submission") else "announcement"
    notify(db, _target_Recipients(db, user, data.audience, data.section_id), kind, data.title, data.body[:200])
    audit(db, user, "announcement.create", "announcement", a.id, {"audience": data.audience, "category": data.category})
    db.commit()
    return {"id": a.id}


@router.post("/announcements", status_code=201)
def create_staff_announcement(
    title: str = Form(..., min_length=3, max_length=200),
    body: str = Form(..., min_length=3, max_length=5000),
    audience: str = Form("students", pattern="^(all|students|supervisors)$"),
    category: str = Form("general", pattern="^(academic|assignment|weekly_submission|meeting|internship|general)$"),
    priority: str = Form("normal", pattern="^(normal|important)$"),
    section_id: int | None = Form(None),
    file: UploadFile | None = File(None),
    user: User = Depends(staff),
    db: Session = Depends(get_db),
):
    if user.role is Role.supervisor:
        audience = "students"
        if section_id is not None:
            # Verify supervisor actually has students in this section
            cnt = db.scalar(
                select(func.count())
                .select_from(Registration)
                .join(SupervisorAssignment, (SupervisorAssignment.registration_id == Registration.id) & SupervisorAssignment.ended_at.is_(None))
                .where(SupervisorAssignment.supervisor_id == user.id, Registration.section_id == section_id)
            ) or 0
            if cnt == 0:
                raise HTTPException(403, "You do not have assigned students in this section.")

    stored_name = orig_name = None
    if file is not None and file.filename:
        content = file.file.read(10 * 1024 * 1024 + 1)
        try:
            ext = filelib.validate_document(file.filename, content, filelib.TASK_TYPES, 10 * 1024 * 1024)
        except filelib.FileError as e:
            raise HTTPException(422, str(e))
        stored_name = f"{uuid.uuid4().hex}.{ext}"
        orig_name = file.filename[:200]
        (store_dir("announcements") / stored_name).write_bytes(content)

    a = Announcement(
        author_id=user.id,
        title=title.strip(),
        body=body.strip(),
        audience=audience,
        category=category,
        priority=priority,
        section_id=section_id,
        attachment_stored_name=stored_name,
        attachment_original_name=orig_name,
    )
    db.add(a)
    db.flush()
    kind = "academic" if category in ("academic", "assignment", "weekly_submission") else "announcement"
    notify(db, _target_Recipients(db, user, audience, section_id), kind, a.title, a.body[:200])
    audit(db, user, "announcement.create", "announcement", a.id, {"category": category, "priority": priority, "section_id": section_id})
    db.commit()
    return {"id": a.id}


@router.post("/announcements/{aid}/read")
def mark_announcement_read(aid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = db.get(Announcement, aid)
    if a is None:
        raise HTTPException(404, "Announcement not found")
    existing = db.scalar(select(AnnouncementRead).where(AnnouncementRead.announcement_id == aid, AnnouncementRead.user_id == user.id))
    if existing is None:
        db.add(AnnouncementRead(announcement_id=aid, user_id=user.id))
        db.commit()
    return {"ok": True}


@router.get("/announcements/{aid}/attachment")
def download_announcement_attachment(aid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = db.get(Announcement, aid)
    if a is None or not a.attachment_stored_name:
        raise HTTPException(404, "Attachment not found")
    au = db.get(User, a.author_id) if a.author_id else None
    if user.role is Role.student and not _student_can_see_announcement(db, user.id, a, au.role if au else None):
        raise HTTPException(404, "Attachment not found")
    path = safe_file("announcements", a.attachment_stored_name)
    ext = path.suffix.lstrip(".")
    return FileResponse(path, media_type=filelib.MEDIA.get(ext, "application/octet-stream"),
                        headers={"Content-Disposition": f'attachment; filename="announcement-{a.id}.{ext}"'})


@router.delete("/coordinator/announcements/{aid}")
@router.delete("/announcements/{aid}")
def delete_announcement(aid: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    a = db.get(Announcement, aid)
    if a is None:
        raise HTTPException(404, "Announcement not found")
    if user.role is Role.supervisor and a.author_id != user.id:
        raise HTTPException(403, "You can only delete your own announcements.")
    stored = a.attachment_stored_name
    db.delete(a)
    audit(db, user, "announcement.delete", "announcement", aid)
    db.commit()
    if stored:
        try:
            safe_file("announcements", stored).unlink(missing_ok=True)
        except HTTPException:
            pass
    return {"ok": True}


# ============================ Resources (templates, policies, guides) ============================
@router.get("/resources")
def list_resources(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Resource).where(Resource.audience.in_(_audience_for(user.role))).order_by(Resource.id.desc()).limit(200))
    return {"items": [{"id": r.id, "title": r.title, "description": r.description, "category": r.category, "audience": r.audience,
                       "file_kind": r.file_kind, "created_at": r.created_at} for r in rows]}


@router.post("/coordinator/resources", status_code=201)
def upload_resource(title: str = Form(..., min_length=3, max_length=200), description: str | None = Form(None, max_length=500),
                    category: str = Form("general", pattern="^(template|policy|guide|general)$"),
                    audience: str = Form("all", pattern="^(all|students|supervisors)$"), file: UploadFile = File(...),
                    user: User = Depends(coord), db: Session = Depends(get_db)):
    content = file.file.read(10 * 1024 * 1024 + 1)
    try:
        ext = filelib.validate_document(file.filename or "", content, RESOURCE_TYPES, 10 * 1024 * 1024)
    except filelib.FileError as e:
        raise HTTPException(422, str(e))
    stored = f"{uuid.uuid4().hex}.{ext}"
    path = store_dir("resources") / stored
    path.write_bytes(content)
    try:
        r = Resource(uploader_id=user.id, title=title.strip(), description=description, category=category, audience=audience,
                     stored_name=stored, original_name=(file.filename or "file")[:200], file_kind=ext)
        db.add(r)
        db.flush()
        audit(db, user, "resource.upload", "resource", r.id)
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise HTTPException(500, "Could not save the file.")
    return {"id": r.id}


@router.get("/resources/{rid}/download")
def download_resource(rid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.get(Resource, rid)
    if r is None or r.audience not in _audience_for(user.role):
        raise HTTPException(404, "Resource not found")
    path = safe_file("resources", r.stored_name)
    return FileResponse(path, media_type=filelib.MEDIA.get(r.file_kind, "application/octet-stream"),
                        headers={"Content-Disposition": f'attachment; filename="resource-{r.id}.{r.file_kind}"'})


@router.delete("/coordinator/resources/{rid}")
def delete_resource(rid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    r = db.get(Resource, rid)
    if r is None:
        raise HTTPException(404, "Resource not found")
    stored = r.stored_name
    db.delete(r)
    audit(db, user, "resource.delete", "resource", rid)
    db.commit()
    try:
        safe_file("resources", stored).unlink(missing_ok=True)
    except HTTPException:
        pass
    return {"ok": True}


# ============================ Sessions and configuration ============================
class SessionIn(BaseModel):
    name: str = Field(min_length=3, max_length=100)
    calendar: dict = Field(default_factory=dict)


@router.get("/coordinator/sessions")
def sessions(user: User = Depends(coord), db: Session = Depends(get_db)):
    return {"items": [{"id": s.id, "name": s.name, "is_active": s.is_active, "calendar": s.calendar,
                       "registrations": db.scalar(select(func.count()).select_from(Registration).where(Registration.session_id == s.id))}
                      for s in db.scalars(select(AcademicSession).order_by(AcademicSession.id.desc()))]}


@router.post("/coordinator/sessions", status_code=201)
def create_session(data: SessionIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    if db.scalar(select(AcademicSession.id).where(AcademicSession.name == data.name)):
        raise HTTPException(409, "A session with this name already exists.")
    s = AcademicSession(name=data.name, calendar=data.calendar, is_active=False)
    db.add(s)
    db.flush()
    audit(db, user, "session.create", "session", s.id)
    db.commit()
    return {"id": s.id}


@router.post("/coordinator/sessions/{sid}/activate")
def activate_session(sid: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = db.get(AcademicSession, sid)
    if s is None:
        raise HTTPException(404, "Session not found")
    db.execute(update(AcademicSession).values(is_active=False))
    s.is_active = True
    audit(db, user, "session.activate", "session", s.id)
    db.commit()
    return {"ok": True}


@router.put("/coordinator/sessions/{sid}/calendar")
def update_calendar(sid: int, data: dict, user: User = Depends(coord), db: Session = Depends(get_db)):
    s = db.get(AcademicSession, sid)
    if s is None:
        raise HTTPException(404, "Session not found")
    s.calendar = data
    audit(db, user, "session.calendar", "session", s.id)
    db.commit()
    return {"ok": True}


def _validate_config(key: str, v):
    if key == "evaluation.weights":
        if not isinstance(v, dict) or set(v) != {"onsite_supervisor", "report_viva", "faculty_evaluation", "activity_log"}:
            raise ValueError("weights need exactly: onsite_supervisor, report_viva, faculty_evaluation, activity_log")
        validate_weights({k: float(x) for k, x in v.items()})
    elif key == "evaluation.pass_mark_percent":
        if not isinstance(v, (int, float)) or not 0 <= v <= 100:
            raise ValueError("must be a number from 0 to 100")
    elif key == "meetings.min_interval_days":
        if not isinstance(v, int) or not 1 <= v <= 60:
            raise ValueError("must be a whole number of days (1-60)")
    elif key == "reports.fortnightly_weeks":
        if not (isinstance(v, list) and v and all(isinstance(x, int) and 1 <= x <= 12 for x in v) and v == sorted(set(v))):
            raise ValueError("must be an increasing list of week numbers, e.g. [2, 4, 6]")
    elif key in ("eligibility.min_cgpa", "eligibility.min_credit_hours"):
        if v is not None and (not isinstance(v, (int, float)) or v < 0):
            raise ValueError("must be a non-negative number or null (not checked)")
    elif key == "auth.allowed_email_domains":
        if not (isinstance(v, list) and all(isinstance(x, str) and "." in x for x in v)):
            raise ValueError("must be a list of domains")
    else:
        raise ValueError("this setting cannot be edited here")


EDITABLE = ["evaluation.weights", "evaluation.pass_mark_percent", "meetings.min_interval_days", "reports.fortnightly_weeks",
            "eligibility.min_cgpa", "eligibility.min_credit_hours", "auth.allowed_email_domains"]


@router.get("/coordinator/config")
def get_config(user: User = Depends(coord), db: Session = Depends(get_db)):
    rows = {r.key: r for r in db.scalars(select(SystemConfig))}
    return {"items": [{"key": k, "value": rows[k].value if k in rows else None, "source": rows[k].source if k in rows else "not set",
                       "editable": k in EDITABLE} for k in sorted(set(rows) | set(EDITABLE))]}


class ConfigIn(BaseModel):
    value: object = None


@router.put("/coordinator/config/{key}")
def put_config(key: str, data: ConfigIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    try:
        _validate_config(key, data.value)
    except (ValueError, TypeError) as e:
        raise HTTPException(422, str(e))
    row = db.get(SystemConfig, key)
    if row is None:
        db.add(SystemConfig(key=key, value=data.value, source="set by Coordinator"))
    else:
        row.value, row.source = data.value, "set by Coordinator"
    audit(db, user, "config.update", "config", key, {"value": data.value})
    db.commit()
    return {"ok": True}


# ============================ Audit view and user administration ============================
@router.get("/coordinator/audit")
def audit_view(action: str | None = None, page: int = Query(1, ge=1), size: int = Query(25, ge=1, le=100),
               user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = select(AuditLog).order_by(AuditLog.id.desc())
    if action:
        stmt = stmt.where(AuditLog.action.like(f"{action[:50]}%"))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.scalars(stmt.limit(size).offset((page - 1) * size)).all()
    return {"total": total, "page": page, "size": size, "items": [{"id": a.id, "at": a.at, "actor_id": a.actor_id, "actor_role": a.actor_role,
                                                                    "action": a.action, "entity": a.entity, "entity_id": a.entity_id, "detail": a.detail} for a in rows]}


@router.get("/coordinator/users")
def list_users(role: str | None = Query(None, pattern="^(student|supervisor|coordinator)$"), user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = select(User).order_by(User.role, User.full_name)
    if role:
        stmt = stmt.where(User.role == Role(role))
    return {"items": [{"id": u.id, "name": u.full_name, "email": u.email, "role": u.role.value, "is_active": u.is_active} for u in db.scalars(stmt.limit(500))]}


class SupervisorIn(BaseModel):
    full_name: str = Field(min_length=3, max_length=150)
    email: str = Field(pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
    designation: str | None = Field(None, max_length=100)


@router.post("/coordinator/supervisors", status_code=201)
def add_supervisor(data: SupervisorIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    """Faculty accounts are created only by a Coordinator; nobody can grant themselves a role."""
    email = data.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")
    u = User(email=email, full_name=data.full_name.strip(), role=Role.supervisor, is_active=True)
    db.add(u)
    db.flush()
    db.add(SupervisorProfile(user_id=u.id, designation=data.designation))
    audit(db, user, "user.create_supervisor", "user", u.id)
    db.commit()
    return {"id": u.id}


@router.post("/coordinator/users/{uid}/active")
def set_active(uid: int, active: bool, user: User = Depends(coord), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if u is None:
        raise HTTPException(404, "User not found")
    if u.id == user.id:
        raise HTTPException(409, "You cannot deactivate your own account.")
    u.is_active = active
    audit(db, user, "user.activate" if active else "user.deactivate", "user", u.id)
    db.commit()
    return {"is_active": u.is_active}
