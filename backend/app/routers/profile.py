"""Student profile and CV (SRS Module 2). Owner-only by default; see _can_view_cv for the full access rule."""
from datetime import datetime, timezone
import hashlib
import logging
import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from app.validation import TRIMMED, clean_email
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.access import active_registration, can_access_student, require_student_access, safe_file, store_dir
from app.audit import audit
from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import cv as cvlib
from app.domain import files as filelib
from app.domain.analytics import placement_state
from app.domain.skills import DOMAINS
from app.models import (
    Application, Batch, CVDocument, CVExtraction, Offer, Opportunity, Placement, Registration, Role, Section,
    StudentProfile, SupervisorAssignment, User,
)

log = logging.getLogger("profile")
router = APIRouter(prefix="/api", tags=["profile"])
student_only = require_roles(Role.student)
PHOTO_TYPES = {"png", "jpg", "jpeg", "webp"}
PHOTO_MAX_BYTES = 2 * 1024 * 1024
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")


def _store_dir() -> Path:
    d = Path(settings.upload_dir).resolve() / "cv"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _can_view_cv(db: Session, user: User, cv: CVDocument) -> bool:
    """Owner; Coordinator (placement work); or the Faculty Supervisor with an OPEN assignment for this student."""
    if cv.deleted_at is not None:
        return False
    if user.id == cv.student_id or user.role is Role.coordinator:
        return True
    if user.role is Role.supervisor:
        return db.scalar(
            select(SupervisorAssignment.id).join(Registration, Registration.id == SupervisorAssignment.registration_id)
            .where(Registration.student_id == cv.student_id, SupervisorAssignment.supervisor_id == user.id,
                   SupervisorAssignment.ended_at.is_(None))) is not None
    return False


def _cv_or_404(db: Session, user: User, cv_id: int) -> CVDocument:
    cv = db.get(CVDocument, cv_id)
    if cv is None or not _can_view_cv(db, user, cv):
        raise HTTPException(404, "CV not found")  # same answer for missing and forbidden
    return cv


def _cv_out(cv: CVDocument) -> dict:
    return {"id": cv.id, "version": cv.version, "original_name": cv.original_name, "file_kind": cv.file_kind,
            "size_bytes": cv.size_bytes, "is_current": cv.is_current, "uploaded_at": cv.uploaded_at}


# ---------------- Profile ----------------
class PrefsIn(BaseModel):
    model_config = TRIMMED
    phone: str | None = Field(None, max_length=30, pattern=r"^[0-9+\-\s()]*$")
    personal_email: str | None = Field(None, max_length=255)
    domains: list[str] = Field(default_factory=list, max_length=10)
    work_modes: list[str] = Field(default_factory=list, max_length=3)
    locations: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("personal_email")
    @classmethod
    def _personal_email(cls, v: str | None) -> str | None:
        return clean_email(v) if v else None


@router.get("/student/profile")
def get_profile(user: User = Depends(student_only), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current, CVDocument.deleted_at.is_(None)))
    ext = db.get(CVExtraction, cv.id) if cv else None
    reg = active_registration(db, user.id)
    batch = db.get(Batch, reg.batch_id) if reg and reg.batch_id else None
    sec = db.get(Section, reg.section_id) if reg and reg.section_id else None
    return {
        "id": user.id,
        "name": user.full_name, "email": user.email, "personal_email": sp.personal_email,
        "reg_no": sp.reg_no, "department": sp.department,
        "semester": sp.semester, "cgpa": float(sp.cgpa) if sp.cgpa is not None else None, "phone": sp.phone,
        "batch": batch.name if batch else None, "section": sec.name if sec else None,
        "has_photo": bool(sp.photo_stored_name),
        "preferences": sp.preferences or {"domains": [], "work_modes": [], "locations": []},
        "available_domains": DOMAINS,
        "current_cv": _cv_out(cv) if cv else None,
        "profile_confirmed": bool(ext and ext.confirmed is not None),
    }


@router.put("/student/profile")
def update_profile(data: PrefsIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    if any(m not in {"onsite", "remote", "hybrid"} for m in data.work_modes):
        raise HTTPException(422, "work_modes must be onsite, remote or hybrid")
    pemail = (data.personal_email or "").strip().lower() or None
    if pemail and not EMAIL_RE.match(pemail):
        raise HTTPException(422, "Enter a valid personal email address.")
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    # reg_no, department, semester, cgpa, and university email (user.email) are institutional records: students cannot change them here.
    sp.phone = (data.phone or "").strip() or None
    sp.personal_email = pemail
    sp.preferences = {"domains": [d.strip()[:100] for d in data.domains if d.strip()],
                      "work_modes": data.work_modes,
                      "locations": [x.strip()[:100] for x in data.locations if x.strip()]}
    audit(db, user, "profile.update", "student_profile", user.id)
    db.commit()
    return {"ok": True}


@router.post("/student/profile/photo")
def upload_photo(file: UploadFile = File(...), user: User = Depends(student_only), db: Session = Depends(get_db)):
    content = file.file.read(PHOTO_MAX_BYTES + 1)
    try:
        ext = filelib.validate_document(file.filename or "photo", content, PHOTO_TYPES, PHOTO_MAX_BYTES)
    except filelib.FileError as e:
        raise HTTPException(422, str(e))
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    stored = f"{uuid.uuid4().hex}.{ext}"
    folder = store_dir("photos")
    path = folder / stored
    path.write_bytes(content)
    old = sp.photo_stored_name
    sp.photo_stored_name = stored
    audit(db, user, "profile.photo.upload", "student_profile", user.id)
    db.commit()
    if old:
        (folder / old).unlink(missing_ok=True)
    return {"ok": True, "has_photo": True}


@router.delete("/student/profile/photo")
def delete_photo(user: User = Depends(student_only), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    old = sp.photo_stored_name
    sp.photo_stored_name = None
    audit(db, user, "profile.photo.delete", "student_profile", user.id)
    db.commit()
    if old:
        (store_dir("photos") / old).unlink(missing_ok=True)
    return {"ok": True, "has_photo": False}


@router.get("/students/{student_id}/photo")
def get_photo(student_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, student_id)
    if sp is None or not sp.photo_stored_name or not can_access_student(db, user, student_id):
        raise HTTPException(404, "Photo not found")
    path = safe_file("photos", sp.photo_stored_name)
    ext = path.suffix.lstrip(".")
    return FileResponse(path, media_type=filelib.MEDIA.get(ext, "image/jpeg"))


@router.get("/students/{student_id}/dossier")
def get_student_dossier(student_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Complete authorized student profile, placement/internship details, and current CV for Supervisor/Coordinator modals."""
    sp = require_student_access(db, user, student_id)
    u = db.get(User, student_id)
    reg = active_registration(db, student_id)
    batch = db.get(Batch, reg.batch_id) if reg and reg.batch_id else None
    sec = db.get(Section, reg.section_id) if reg and reg.section_id else None
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == student_id, CVDocument.is_current, CVDocument.deleted_at.is_(None)))
    ext = db.get(CVExtraction, cv.id) if cv else None

    pl = db.scalar(select(Placement).where(Placement.student_id == student_id, Placement.status != "cancelled"))
    offer = db.get(Offer, pl.offer_id) if pl else db.scalar(select(Offer).where(Offer.student_id == student_id).order_by(Offer.id.desc()).limit(1))
    opp = None
    if offer and offer.application_id:
        app_row = db.get(Application, offer.application_id)
        if app_row:
            opp = db.get(Opportunity, app_row.opportunity_id)

    prefs = sp.preferences or {"domains": [], "work_modes": [], "locations": []}
    domain = (opp.domain if opp and opp.domain else (prefs.get("domains") or [None])[0])

    return {
        "student": {
            "id": u.id,
            "name": u.full_name,
            "email": u.email,
            "personal_email": sp.personal_email,
            "phone": sp.phone,
            "reg_no": sp.reg_no,
            "department": sp.department,
            "semester": sp.semester,
            "cgpa": float(sp.cgpa) if sp.cgpa is not None else None,
            "batch": batch.name if batch else None,
            "section": sec.name if sec else None,
            "has_photo": bool(sp.photo_stored_name),
        },
        "internship": {
            "placement_state": placement_state(pl.status if pl else None),
            "placement_status": pl.status if pl else None,
            "organisation_name": offer.organisation_name if offer else None,
            "role_title": offer.role_title if offer else None,
            "domain": domain,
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
        "cv": _cv_out(cv) if cv else None,
        "confirmed_skills": (ext.confirmed or {}).get("skills", []) if ext and ext.confirmed else [],
    }


# ---------------- CV ----------------
@router.post("/student/cv", status_code=201)
def upload_cv(file: UploadFile = File(...), user: User = Depends(student_only), db: Session = Depends(get_db)):
    limit = settings.cv_max_bytes
    content = file.file.read(limit + 1)
    try:
        v = cvlib.validate_upload(file.filename or "", content, limit)
        text = cvlib.extract_text(v.kind, content)
        extracted = cvlib.extract_profile(text)
    except cvlib.CVError as e:
        raise HTTPException(422, str(e))
    stored = f"{uuid.uuid4().hex}.{v.ext}"
    path = _store_dir() / stored
    path.write_bytes(content)
    try:
        # lock the student's profile row so two concurrent uploads cannot both become "current"
        db.execute(select(StudentProfile).where(StudentProfile.user_id == user.id).with_for_update()).scalar_one()
        nxt = (db.scalar(select(func.max(CVDocument.version)).where(CVDocument.student_id == user.id)) or 0) + 1
        db.execute(update(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current).values(is_current=False))
        cv = CVDocument(student_id=user.id, version=nxt, original_name=Path(file.filename or "cv").name[:200],
                        stored_name=stored, file_kind=v.kind, size_bytes=len(content),
                        sha256=hashlib.sha256(content).hexdigest(), is_current=True)
        db.add(cv)
        db.flush()
        db.add(CVExtraction(cv_id=cv.id, extracted=extracted))
        audit(db, user, "cv.upload", "cv_document", cv.id, {"version": nxt, "kind": v.kind, "bytes": len(content)})
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)  # no orphan file when the DB write fails
        log.exception("cv upload failed for user %s", user.id)  # no CV content is logged
        raise HTTPException(500, "Could not save the CV. Please try again.")
    return {"cv": _cv_out(cv), "extraction": extracted, "needs_review": True}


@router.get("/student/cv")
def list_cvs(user: User = Depends(student_only), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(CVDocument)
        .where(CVDocument.student_id == user.id, CVDocument.deleted_at.is_(None))
        .order_by(CVDocument.version.desc())
    ).all()
    return {"items": [_cv_out(c) for c in rows]}


@router.delete("/student/cv/{cv_id}")
def delete_cv(cv_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    cv = db.get(CVDocument, cv_id)
    if cv is None or cv.student_id != user.id or cv.deleted_at is not None:
        raise HTTPException(404, "CV not found")
    was_current = cv.is_current
    cv.is_current = False
    cv.deleted_at = datetime.now(timezone.utc)
    db.flush()
    if was_current:
        prev = db.scalar(
            select(CVDocument)
            .where(CVDocument.student_id == user.id, CVDocument.deleted_at.is_(None))
            .order_by(CVDocument.version.desc())
            .limit(1)
        )
        if prev is not None:
            prev.is_current = True
    audit(db, user, "cv.delete", "cv_document", cv.id, {"version": cv.version})
    db.commit()
    return {"ok": True}


@router.get("/cv/{cv_id}/extraction")
def get_extraction(cv_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cv = _cv_or_404(db, user, cv_id)
    ext = db.get(CVExtraction, cv.id)
    return {"cv": _cv_out(cv), "extracted": ext.extracted if ext else None,
            "confirmed": ext.confirmed if ext else None, "confirmed_at": ext.confirmed_at if ext else None}


class ConfirmIn(BaseModel):
    model_config = TRIMMED
    summary: str | None = Field(None, max_length=600)
    skills: list[str] = Field(default_factory=list, max_length=80)
    languages: list[str] = Field(default_factory=list, max_length=40)
    tools: list[str] = Field(default_factory=list, max_length=40)
    education: list[str] = Field(default_factory=list, max_length=30)
    degree: str | None = Field(None, max_length=150)
    projects: list[str] = Field(default_factory=list, max_length=30)
    experience: list[str] = Field(default_factory=list, max_length=30)
    certifications: list[str] = Field(default_factory=list, max_length=30)
    achievements: list[str] = Field(default_factory=list, max_length=30)


@router.put("/student/cv/{cv_id}/confirm")
def confirm_extraction(cv_id: int, data: ConfirmIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    cv = db.get(CVDocument, cv_id)
    if cv is None or cv.student_id != user.id or cv.deleted_at is not None:
        raise HTTPException(404, "CV not found")
    ext = db.get(CVExtraction, cv.id)
    if ext is None:
        raise HTTPException(404, "Nothing to confirm for this CV")
    ext.confirmed = cvlib.merge_confirmed(ext.extracted, data.model_dump())
    ext.confirmed_at = func.now()
    audit(db, user, "cv.confirm", "cv_document", cv.id)
    db.commit()
    return {"ok": True, "confirmed": ext.confirmed}


@router.get("/cv/{cv_id}/download")
def download_cv(cv_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cv = _cv_or_404(db, user, cv_id)
    base = _store_dir()
    path = (base / cv.stored_name).resolve()
    if not path.is_relative_to(base) or not path.is_file():  # path traversal guard + missing file
        raise HTTPException(404, "File not available")
    audit(db, user, "cv.download", "cv_document", cv.id)
    db.commit()
    media = "application/pdf" if cv.file_kind == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return FileResponse(path, media_type=media, filename=f"cv-v{cv.version}.{cv.file_kind}",
                        headers={"Content-Disposition": f'attachment; filename="cv-v{cv.version}.{cv.file_kind}"'})
