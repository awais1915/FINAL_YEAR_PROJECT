"""Applications, offers and placement (SRS Modules 5 and 6). All state changes go through domain.lifecycle."""
import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import (active_registration, coordinator_ids, notify, safe_file, store_dir, supervises)
from app.audit import audit
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import files as filelib
from app.domain.analytics import placement_state
from app.domain.lifecycle import (Actor, ApplicationStatus as A, PlacementStatus as P, TransitionError,
                                  allowed_next, check_application_transition, check_placement_transition)
from app.models import (Application, ApplicationHistory, CVDocument, CVExtraction, ExternalApplicationClaim, Offer,
                        Opportunity, Organisation, Placement, Role, StudentProfile, User)

router = APIRouter(prefix="/api", tags=["workflow"])
student_only = require_roles(Role.student)
coord = require_roles(Role.coordinator)
LETTER_TYPES = {"pdf", "png", "jpg", "jpeg", "docx"}
REG_STATUS = {"offer_uploaded": "pending_verification", "verified": "placed", "officially_approved": "placed", "cancelled": "registered"}


def _hist(db: Session, app: Application, frm: str | None, to: str, actor: User | None, note: str | None = None) -> None:
    db.add(ApplicationHistory(application_id=app.id, from_status=frm, to_status=to, actor_id=actor.id if actor else None,
                              note=(note or None) and note[:300]))


def _set_reg_status(db: Session, student_id: int, placement_status: str) -> None:
    reg = active_registration(db, student_id)
    if reg:
        reg.status = REG_STATUS[placement_status]


def _app_out(a: Application, o: Opportunity, org: Organisation, actor: Actor, history: list | None = None) -> dict:
    return {"id": a.id, "status": a.status, "created_at": a.created_at, "updated_at": a.updated_at, "note": a.note,
            "opportunity": {"id": o.id, "title": o.title, "organisation": org.name, "domain": o.domain,
                            "work_mode": o.work_mode, "location": o.location,
                            "application_deadline": o.application_deadline.isoformat() if o.application_deadline else None},
            "next_actions": [s.value for s in allowed_next(A(a.status), actor)],
            "history": history or []}


def _offer_out(o: Offer, placement: Placement | None = None) -> dict:
    return {"id": o.id, "source": o.source, "organisation_name": o.organisation_name, "role_title": o.role_title,
            "work_mode": o.work_mode, "start_date": o.start_date, "end_date": o.end_date,
            "decision_deadline": o.decision_deadline,
            "has_letter": bool(o.letter_stored_name),
            "student_decision": o.student_decision, "review_status": o.review_status, "review_note": o.review_note,
            "placement_status": placement.status if placement else None, "created_at": o.created_at}


# ============================ Student: applications ============================
class ApplyIn(BaseModel):
    opportunity_id: int
    consent: bool
    note: str | None = Field(None, max_length=1000)


@router.post("/student/applications", status_code=201)
def apply(data: ApplyIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    if not data.consent:
        raise HTTPException(422, "You must give consent to share your profile and CV before applying.")
    opp = db.get(Opportunity, data.opportunity_id)
    if opp is None or opp.status != "published" or opp.duration_status != "verified":
        raise HTTPException(404, "Opportunity not found")
    if opp.application_deadline is not None and opp.application_deadline < date.today():
        raise HTTPException(409, "The application deadline has passed.")
    if opp.application_method != "internal":
        raise HTTPException(409, "This opportunity is applied for on the organisation's own website.")
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current))
    ext = db.get(CVExtraction, cv.id) if cv else None
    if ext is None or ext.confirmed is None:
        raise HTTPException(409, "Upload your CV and confirm your profile details before applying.")
    dup = db.scalar(select(Application.id).where(
        Application.student_id == user.id, Application.opportunity_id == opp.id,
        Application.status.notin_(["withdrawn", "rejected", "expired", "offer_declined"])))
    if dup:
        raise HTTPException(409, "You have already applied to this opportunity.")
    app = Application(student_id=user.id, opportunity_id=opp.id, status="submitted", consent_at=datetime.now(timezone.utc),
                      note=data.note, cv_id=cv.id)
    db.add(app)
    db.flush()
    _hist(db, app, None, "submitted", user, "Student submitted with consent")
    notify(db, coordinator_ids(db), "application", "New application", f"{user.full_name} applied to {opp.title}.")
    audit(db, user, "application.submit", "application", app.id, {"opportunity_id": opp.id})
    db.commit()
    return {"id": app.id, "status": app.status, "message": "Application recorded in InternSync for Coordinator review. It has not been sent to the organisation."}


@router.get("/student/applications")
def my_applications(user: User = Depends(student_only), db: Session = Depends(get_db)):
    rows = db.execute(select(Application, Opportunity, Organisation).join(Opportunity, Opportunity.id == Application.opportunity_id)
                      .join(Organisation, Organisation.id == Opportunity.organisation_id)
                      .where(Application.student_id == user.id).order_by(Application.id.desc())).all()
    out = []
    for a, o, org in rows:
        h = db.scalars(select(ApplicationHistory).where(ApplicationHistory.application_id == a.id).order_by(ApplicationHistory.id)).all()
        out.append(_app_out(a, o, org, Actor.student, [{"from": x.from_status, "to": x.to_status, "note": x.note, "at": x.at} for x in h]))
    claims = db.execute(select(ExternalApplicationClaim.opportunity_id, Opportunity.title)
                        .join(Opportunity, Opportunity.id == ExternalApplicationClaim.opportunity_id)
                        .where(ExternalApplicationClaim.student_id == user.id)).all()
    return {"items": out, "external_claims": [{"opportunity_id": i, "title": t, "label": "Student-reported, not verified"} for i, t in claims]}


class AppNoteIn(BaseModel):
    note: str | None = Field(None, max_length=1000)


@router.patch("/student/applications/{app_id}")
def update_application_note(app_id: int, data: AppNoteIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    a = db.get(Application, app_id)
    if a is None or a.student_id != user.id:
        raise HTTPException(404, "Application not found")
    if a.status != "submitted":
        raise HTTPException(409, "Only newly submitted applications can be edited.")
    a.note = (data.note or "").strip() or None
    audit(db, user, "application.update", "application", a.id)
    db.commit()
    return {"ok": True, "note": a.note}


@router.post("/student/applications/{app_id}/withdraw")
def withdraw(app_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    a = db.get(Application, app_id)
    if a is None or a.student_id != user.id:
        raise HTTPException(404, "Application not found")
    try:
        check_application_transition(A(a.status), A.withdrawn, Actor.student)
    except TransitionError as e:
        raise HTTPException(409, str(e))
    prev, a.status = a.status, "withdrawn"
    _hist(db, a, prev, "withdrawn", user)
    audit(db, user, "application.withdraw", "application", a.id)
    db.commit()
    return {"status": a.status}


class ClaimIn(BaseModel):
    opportunity_id: int


@router.post("/student/external-claims", status_code=201)
def external_claim(data: ClaimIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    opp = db.get(Opportunity, data.opportunity_id)
    if opp is None or opp.status != "published" or opp.duration_status != "verified":
        raise HTTPException(404, "Opportunity not found")
    if db.scalar(select(ExternalApplicationClaim.id).where(ExternalApplicationClaim.student_id == user.id,
                                                          ExternalApplicationClaim.opportunity_id == opp.id)):
        raise HTTPException(409, "Already recorded.")
    db.add(ExternalApplicationClaim(student_id=user.id, opportunity_id=opp.id))
    db.commit()
    return {"label": "Student-reported, not verified by InternSync or the organisation."}


# ============================ Student: offers and placement ============================
@router.post("/student/self-found", status_code=201)
def self_found(organisation_name: str = Form(..., min_length=2, max_length=200), role_title: str = Form(..., min_length=2, max_length=200),
               work_mode: str = Form("unknown", pattern="^(onsite|remote|hybrid|unknown)$"),
               start_date: date | None = Form(None), end_date: date | None = Form(None),
               letter: UploadFile = File(...), user: User = Depends(student_only), db: Session = Depends(get_db)):
    if start_date and end_date and end_date < start_date:
        raise HTTPException(422, "End date cannot be before the start date.")
    content = letter.file.read(5 * 1024 * 1024 + 1)
    try:
        ext = filelib.validate_document(letter.filename or "", content, LETTER_TYPES, 5 * 1024 * 1024)
    except filelib.FileError as e:
        raise HTTPException(422, str(e))
    stored = f"{uuid.uuid4().hex}.{ext}"
    path = store_dir("offers") / stored
    path.write_bytes(content)
    try:
        offer = Offer(student_id=user.id, source="self_found", organisation_name=organisation_name.strip(), role_title=role_title.strip(),
                      work_mode=work_mode, start_date=start_date, end_date=end_date, letter_stored_name=stored,
                      letter_original_name=(letter.filename or "letter")[:200])
        db.add(offer)
        db.flush()
        notify(db, coordinator_ids(db), "offer", "Self-found internship submitted", f"{user.full_name}: {offer.role_title} at {offer.organisation_name}.")
        audit(db, user, "offer.self_found", "offer", offer.id)
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise HTTPException(500, "Could not save the submission. Please try again.")
    return {"offer": _offer_out(offer), "message": "Submitted. This is not a placement until you accept the offer and the Coordinator verifies it."}


@router.get("/student/offers")
def my_offers(user: User = Depends(student_only), db: Session = Depends(get_db)):
    rows = db.execute(select(Offer, Placement).outerjoin(Placement, Placement.offer_id == Offer.id)
                      .where(Offer.student_id == user.id).order_by(Offer.id.desc())).all()
    return {"items": [_offer_out(o, p) for o, p in rows]}


class DecisionIn(BaseModel):
    decision: str = Field(pattern="^(accept|decline)$")


@router.post("/student/offers/{offer_id}/decision")
def offer_decision(offer_id: int, data: DecisionIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    offer = db.scalar(select(Offer).where(Offer.id == offer_id).with_for_update())
    if offer is None or offer.student_id != user.id:
        raise HTTPException(404, "Offer not found")
    if offer.student_decision != "pending":
        raise HTTPException(409, "You have already responded to this offer.")
    if offer.review_status == "rejected":
        raise HTTPException(409, "This offer was rejected by the Coordinator.")
    app = db.get(Application, offer.application_id) if offer.application_id else None
    # lock the student's profile row so two accepts cannot create two placements
    db.execute(select(StudentProfile).where(StudentProfile.user_id == user.id).with_for_update()).scalar_one()
    try:
        if data.decision == "accept":
            if db.scalar(select(Placement.id).where(Placement.student_id == user.id, Placement.status != "cancelled")):
                raise HTTPException(409, "You already have a placement record. Contact the Coordinator to change it.")
            if app is not None:
                check_application_transition(A(app.status), A.offer_accepted, Actor.student)
                prev, app.status = app.status, "offer_accepted"
                _hist(db, app, prev, "offer_accepted", user)
            elif offer.source != "self_found":
                raise HTTPException(409, "Offer is not linked to an application.")
            offer.student_decision = "accepted"
            db.add(Placement(student_id=user.id, offer_id=offer.id, status=P.offer_uploaded.value))
            _set_reg_status(db, user.id, "offer_uploaded")
            notify(db, coordinator_ids(db), "placement", "Offer accepted: verification needed", f"{user.full_name} accepted {offer.role_title} at {offer.organisation_name}.")
        else:
            if app is not None:
                check_application_transition(A(app.status), A.offer_declined, Actor.student)
                prev, app.status = app.status, "offer_declined"
                _hist(db, app, prev, "offer_declined", user)
            offer.student_decision = "declined"
            notify(db, coordinator_ids(db), "offer", "Offer declined", f"{user.full_name} declined {offer.role_title} at {offer.organisation_name}.")
        audit(db, user, f"offer.{data.decision}", "offer", offer.id)
        db.commit()
    except TransitionError as e:
        db.rollback()
        raise HTTPException(409, str(e))
    return {"student_decision": offer.student_decision}


@router.get("/student/placement")
def my_placement(user: User = Depends(student_only), db: Session = Depends(get_db)):
    p = db.scalar(select(Placement).where(Placement.student_id == user.id, Placement.status != "cancelled"))
    offer = db.get(Offer, p.offer_id) if p else None
    return {"state": placement_state(p.status if p else None), "status": p.status if p else None,
            "offer": _offer_out(offer, p) if offer else None}


@router.get("/offers/{offer_id}/letter")
def letter(offer_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    o = db.get(Offer, offer_id)
    allowed = o is not None and (user.id == o.student_id or user.role is Role.coordinator
                                 or (user.role is Role.supervisor and supervises(db, user.id, o.student_id)))
    if not allowed or not o.letter_stored_name:
        raise HTTPException(404, "File not available")
    path = safe_file("offers", o.letter_stored_name)
    audit(db, user, "offer.letter.download", "offer", o.id)
    db.commit()
    ext = path.suffix.lstrip(".")
    return FileResponse(path, media_type=filelib.MEDIA.get(ext, "application/octet-stream"),
                        headers={"Content-Disposition": f'attachment; filename="offer-letter-{o.id}.{ext}"'})


# ============================ Coordinator ============================
@router.get("/coordinator/applications")
def all_applications(status_: str | None = Query(None, alias="status"), page: int = Query(1, ge=1), size: int = Query(15, ge=1, le=50),
                     user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(Application, Opportunity, Organisation, User).join(Opportunity, Opportunity.id == Application.opportunity_id)
            .join(Organisation, Organisation.id == Opportunity.organisation_id).join(User, User.id == Application.student_id)
            .order_by(Application.id.desc()))
    if status_:
        stmt = stmt.where(Application.status == status_)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.execute(stmt.limit(size).offset((page - 1) * size)).all()
    items = []
    for a, o, org, u in rows:
        d = _app_out(a, o, org, Actor.coordinator)
        d["student"] = {"id": u.id, "name": u.full_name}
        items.append(d)
    return {"total": total, "page": page, "size": size, "items": items}


class AppStatusIn(BaseModel):
    status: str
    note: str | None = Field(None, max_length=300)
    role_title: str | None = Field(None, max_length=200)
    start_date: date | None = None
    end_date: date | None = None
    decision_deadline: date | None = None


@router.post("/coordinator/applications/{app_id}/status")
def set_application_status(app_id: int, data: AppStatusIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    a = db.scalar(select(Application).where(Application.id == app_id).with_for_update())
    if a is None:
        raise HTTPException(404, "Application not found")
    try:
        target = A(data.status)
        check_application_transition(A(a.status), target, Actor.coordinator)
    except (ValueError, TransitionError) as e:
        raise HTTPException(409, str(e))
    opp = db.get(Opportunity, a.opportunity_id)
    org = db.get(Organisation, opp.organisation_id)
    if target is A.offer_received:  # Coordinator records an offer reported by the organisation
        if data.end_date and data.start_date and data.end_date < data.start_date:
            raise HTTPException(422, "End date cannot be before the start date.")
        db.add(Offer(student_id=a.student_id, application_id=a.id, source="application", organisation_name=org.name,
                     role_title=data.role_title or opp.title, work_mode=opp.work_mode, start_date=data.start_date,
                     end_date=data.end_date, decision_deadline=data.decision_deadline))
    prev, a.status = a.status, target.value
    _hist(db, a, prev, target.value, user, data.note)
    notify(db, [a.student_id], "application", "Application update", f"Your application for {opp.title} is now: {target.value.replace('_', ' ')}.")
    audit(db, user, "application.status", "application", a.id, {"from": prev, "to": target.value})
    db.commit()
    return {"status": a.status}


@router.get("/coordinator/placements")
def placements(status_: str | None = Query(None, alias="status"), user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(Placement, Offer, User, StudentProfile).join(Offer, Offer.id == Placement.offer_id)
            .join(User, User.id == Placement.student_id).join(StudentProfile, StudentProfile.user_id == Placement.student_id)
            .order_by(Placement.id.desc()))
    if status_:
        stmt = stmt.where(Placement.status == status_)
    rows = db.execute(stmt.limit(200)).all()
    return {"items": [{"id": p.id, "status": p.status, "student": {"id": u.id, "name": u.full_name, "reg_no": sp.reg_no},
                       "offer": _offer_out(o, p), "note": p.note, "verified_at": p.verified_at} for p, o, u, sp in rows]}


class PlacementActionIn(BaseModel):
    note: str | None = Field(None, max_length=500)


ACTIONS = {"verify": P.verified, "approve": P.officially_approved, "cancel": P.cancelled}


@router.post("/coordinator/placements/{pid}/{action}")
def placement_action(pid: int, action: str, data: PlacementActionIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    if action not in ACTIONS:
        raise HTTPException(404, "Unknown action")
    p = db.scalar(select(Placement).where(Placement.id == pid).with_for_update())
    if p is None:
        raise HTTPException(404, "Placement not found")
    offer = db.get(Offer, p.offer_id)
    target = ACTIONS[action]
    try:
        check_placement_transition(P(p.status), target, Actor.coordinator)
    except TransitionError as e:
        raise HTTPException(409, str(e))
    if action == "cancel" and not (data.note or "").strip():
        raise HTTPException(422, "A reason is required to cancel a placement.")
    now = datetime.now(timezone.utc)
    if target is P.verified:
        p.verified_by, p.verified_at, offer.review_status = user.id, now, "verified"
    elif target is P.officially_approved:
        p.approved_at = now
    else:
        offer.review_status, offer.review_note = "rejected", data.note
    p.status, p.note = target.value, data.note
    _set_reg_status(db, p.student_id, target.value)
    notify(db, [p.student_id], "placement", "Placement update", f"Your placement is now: {target.value.replace('_', ' ')}." + (f" Note: {data.note}" if data.note else ""))
    audit(db, user, f"placement.{action}", "placement", p.id, {"student_id": p.student_id})
    db.commit()  # placement, offer, registration, notification and audit commit together
    return {"status": p.status}


@router.post("/coordinator/offers/{offer_id}/reject")
def reject_offer(offer_id: int, data: PlacementActionIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    o = db.get(Offer, offer_id)
    if o is None:
        raise HTTPException(404, "Offer not found")
    if not (data.note or "").strip():
        raise HTTPException(422, "A reason is required.")
    o.review_status, o.review_note = "rejected", data.note
    p = db.scalar(select(Placement).where(Placement.offer_id == o.id))
    if p and p.status != "cancelled":
        p.status = "cancelled"
        _set_reg_status(db, o.student_id, "cancelled")
    notify(db, [o.student_id], "offer", "Offer rejected by Coordinator", data.note)
    audit(db, user, "offer.reject", "offer", o.id)
    db.commit()
    return {"review_status": o.review_status}


@router.get("/coordinator/offers")
def offers_queue(review: str | None = Query(None, pattern="^(pending|verified|rejected)$"), user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(Offer, Placement, User).outerjoin(Placement, Placement.offer_id == Offer.id)
            .join(User, User.id == Offer.student_id).order_by(Offer.id.desc()))
    if review:
        stmt = stmt.where(Offer.review_status == review)
    return {"items": [{**_offer_out(o, p), "student": {"id": u.id, "name": u.full_name}} for o, p, u in db.execute(stmt.limit(200)).all()]}
