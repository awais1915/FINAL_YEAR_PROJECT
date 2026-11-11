"""Student profile and CV (SRS Module 2). Owner-only by default; see _can_view_cv for the full access rule."""
import hashlib
import logging
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.audit import audit
from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import cv as cvlib
from app.domain.skills import DOMAINS
from app.models import (CVDocument, CVExtraction, Registration, Role, StudentProfile, SupervisorAssignment, User)

log = logging.getLogger("profile")
router = APIRouter(prefix="/api", tags=["profile"])
student_only = require_roles(Role.student)


def _store_dir() -> Path:
    d = Path(settings.upload_dir).resolve() / "cv"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _can_view_cv(db: Session, user: User, cv: CVDocument) -> bool:
    """Owner; Coordinator (placement work); or the Faculty Supervisor with an OPEN assignment for this student."""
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
    phone: str | None = Field(None, max_length=30, pattern=r"^[0-9+\-\s()]*$")
    domains: list[str] = Field(default_factory=list, max_length=10)
    work_modes: list[str] = Field(default_factory=list, max_length=3)
    locations: list[str] = Field(default_factory=list, max_length=10)


@router.get("/student/profile")
def get_profile(user: User = Depends(student_only), db: Session = Depends(get_db)):
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current))
    ext = db.get(CVExtraction, cv.id) if cv else None
    return {
        "name": user.full_name, "email": user.email, "reg_no": sp.reg_no, "department": sp.department,
        "semester": sp.semester, "cgpa": float(sp.cgpa) if sp.cgpa is not None else None, "phone": sp.phone,
        "preferences": sp.preferences or {"domains": [], "work_modes": [], "locations": []},
        "available_domains": DOMAINS,
        "current_cv": _cv_out(cv) if cv else None,
        "profile_confirmed": bool(ext and ext.confirmed is not None),
    }


@router.put("/student/profile")
def update_profile(data: PrefsIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    if any(m not in {"onsite", "remote", "hybrid"} for m in data.work_modes):
        raise HTTPException(422, "work_modes must be onsite, remote or hybrid")
    sp = db.get(StudentProfile, user.id)
    if sp is None:
        raise HTTPException(404, "Student profile not found")
    # reg_no, department, semester, cgpa are institutional records: students cannot change them here.
    sp.phone = (data.phone or "").strip() or None
    sp.preferences = {"domains": [d.strip()[:100] for d in data.domains if d.strip()],
                      "work_modes": data.work_modes,
                      "locations": [x.strip()[:100] for x in data.locations if x.strip()]}
    audit(db, user, "profile.update", "student_profile", user.id)
    db.commit()
    return {"ok": True}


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
    rows = db.scalars(select(CVDocument).where(CVDocument.student_id == user.id).order_by(CVDocument.version.desc())).all()
    return {"items": [_cv_out(c) for c in rows]}


@router.get("/cv/{cv_id}/extraction")
def get_extraction(cv_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cv = _cv_or_404(db, user, cv_id)
    ext = db.get(CVExtraction, cv.id)
    return {"cv": _cv_out(cv), "extracted": ext.extracted if ext else None,
            "confirmed": ext.confirmed if ext else None, "confirmed_at": ext.confirmed_at if ext else None}


class ConfirmIn(BaseModel):
    skills: list[str] = Field(default_factory=list, max_length=80)
    education: list[str] = Field(default_factory=list, max_length=30)
    degree: str | None = Field(None, max_length=150)
    projects: list[str] = Field(default_factory=list, max_length=30)
    experience: list[str] = Field(default_factory=list, max_length=30)
    certifications: list[str] = Field(default_factory=list, max_length=30)


@router.put("/student/cv/{cv_id}/confirm")
def confirm_extraction(cv_id: int, data: ConfirmIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    cv = db.get(CVDocument, cv_id)
    if cv is None or cv.student_id != user.id:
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
