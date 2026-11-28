"""Organisations and opportunities (SRS Module 3). Coordinator manages; students see only published, open items."""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.audit import audit
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import opportunities as dom
from app.domain import internship_policy as pol
from app.domain.lifecycle import Actor
from app.models import Opportunity, Organisation, Role, User
from app.services.visibility import location_rank, student_visible_clause

router = APIRouter(prefix="/api", tags=["opportunities"])
coord = require_roles(Role.coordinator)
MAX_UPLOAD_BYTES = 2 * 1024 * 1024


def _opp_out(o: Opportunity, org: Organisation) -> dict:
    return {
        "id": o.id, "title": o.title, "description": o.description, "required_skills": o.required_skills,
        "preferred_skills": o.preferred_skills, "domain": o.domain, "work_mode": o.work_mode,
        "duration_weeks": o.duration_weeks, "location": o.location, "stipend": o.stipend,
        "application_deadline": o.application_deadline.isoformat() if o.application_deadline else None,
        "application_method": o.application_method, "application_url": o.application_url, "status": o.status,
        "source_name": o.source_name, "last_verified_at": o.last_verified_at, "opportunity_type": o.opportunity_type,
        "classification": o.classification, "duration_status": o.duration_status, "duration_basis": o.duration_basis,
        "duration_source": o.duration_source, "eligibility_status": o.eligibility_status, "eligibility_note": o.eligibility_note,
        "needs_duration_verification": o.duration_status != pol.VERIFIED, "source_url": o.application_url,
        "organisation": {"id": org.id, "name": org.name, "city": org.city, "industry": org.industry,
                         "website_url": org.website_url, "verified": org.verification_status == "verified"},
    }


def _page(db: Session, stmt, page: int, size: int) -> dict:
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.execute(stmt.limit(size).offset((page - 1) * size)).all()
    return {"total": total, "page": page, "size": size, "items": [_opp_out(o, org) for o, org in rows]}


def _filters(stmt, q, work_mode, domain, city=None):
    if q:
        like = f"%{q.strip()[:80]}%"
        stmt = stmt.where(or_(Opportunity.title.ilike(like), Organisation.name.ilike(like), Opportunity.domain.ilike(like)))
    if work_mode:
        stmt = stmt.where(Opportunity.work_mode == work_mode)
    if domain:
        stmt = stmt.where(Opportunity.domain.ilike(domain))
    if city:
        stmt = stmt.where(Opportunity.location.ilike(f"%{city.strip()[:60]}%"))
    return stmt


def _duration_fields(weeks: int | None, user: User, evidence: str | None = None) -> dict:
    """Policy: only 6-8 weeks is ever accepted. A value typed by the Coordinator counts as verified by that Coordinator."""
    if weeks is None:
        return {"duration_weeks": None, "duration_status": "unverified", "duration_basis": None, "duration_source": None}
    if not pol.duration_is_valid(weeks):
        raise HTTPException(422, f"Internship duration must be {pol.MIN_WEEKS}-{pol.MAX_WEEKS} weeks (InternSync policy).")
    return {"duration_weeks": weeks, "duration_status": pol.VERIFIED, "duration_source": "coordinator",
            "duration_basis": (evidence or f"Confirmed by Coordinator {user.full_name}")[:1000]}


# ---------------- Student: published + open only ----------------
@router.get("/opportunities")
def list_published(q: str | None = None, work_mode: str | None = Query(None, pattern="^(onsite|remote|hybrid|unknown)$"),
                   domain: str | None = None, city: str | None = None, page: int = Query(1, ge=1), size: int = Query(10, ge=1, le=50),
                   user: User = Depends(require_roles(Role.student, Role.supervisor, Role.coordinator)),
                   db: Session = Depends(get_db)):
    # Published + verified 6-8 weeks + not expired. Islamabad/Rawalpindi first, then other Pakistan, then remote.
    stmt = (select(Opportunity, Organisation).join(Organisation, Organisation.id == Opportunity.organisation_id)
            .where(student_visible_clause())
            .order_by(location_rank(), Opportunity.created_at.desc(), Opportunity.id.desc()))
    return _page(db, _filters(stmt, q, work_mode, domain, city), page, size)


@router.get("/opportunities/{opp_id}")
def get_published(opp_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.execute(select(Opportunity, Organisation).join(Organisation, Organisation.id == Opportunity.organisation_id)
                     .where(Opportunity.id == opp_id)).first()
    if not row:
        raise HTTPException(404, "Opportunity not found")
    opp, org = row
    if user.role is not Role.coordinator and not pol.is_student_visible(opp.status, opp.duration_status, opp.duration_weeks, opp.application_deadline, date.today()):
        raise HTTPException(404, "Opportunity not found")  # pending/rejected items are indistinguishable from missing
    return _opp_out(opp, org)


# ---------------- Coordinator ----------------
class OrgIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    website_url: str | None = None
    careers_url: str | None = None
    description: str | None = Field(None, max_length=5000)
    industry: str | None = Field(None, max_length=100)
    city: str | None = Field(None, max_length=100)

    @field_validator("website_url", "careers_url")
    @classmethod
    def _url(cls, v):
        if v and not dom.is_safe_url(v):
            raise ValueError("must be a valid public http(s) URL")
        return v or None


class OppIn(BaseModel):
    organisation_id: int
    title: str = Field(min_length=2, max_length=200)
    description: str | None = Field(None, max_length=5000)
    required_skills: list[str] = []
    preferred_skills: list[str] = []
    domain: str | None = Field(None, max_length=100)
    work_mode: str = Field("unknown", pattern="^(onsite|remote|hybrid|unknown)$")
    duration_weeks: int | None = Field(None, ge=1, le=52)
    duration_evidence: str | None = Field(None, max_length=500)
    location: str | None = Field(None, max_length=150)
    stipend: str | None = Field(None, max_length=100)
    application_deadline: date | None = None
    application_method: str = Field("external", pattern="^(internal|external)$")
    application_url: str | None = None

    @field_validator("application_url")
    @classmethod
    def _url(cls, v):
        if v and not dom.is_safe_url(v):
            raise ValueError("must be a valid public http(s) URL")
        return v or None


@router.get("/coordinator/organisations")
def list_orgs(q: str | None = None, page: int = Query(1, ge=1), size: int = Query(20, ge=1, le=100),
              user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = select(Organisation).order_by(Organisation.name)
    if q:
        stmt = stmt.where(Organisation.name.ilike(f"%{q.strip()[:80]}%"))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    items = db.scalars(stmt.limit(size).offset((page - 1) * size)).all()
    return {"total": total, "page": page, "size": size, "items": [
        {"id": o.id, "name": o.name, "city": o.city, "industry": o.industry, "website_url": o.website_url,
         "verification_status": o.verification_status, "source_type": o.source_type} for o in items]}


@router.post("/coordinator/organisations", status_code=201)
def create_org(data: OrgIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    key = dom.normalize_name(data.name)
    if db.scalar(select(Organisation.id).where(Organisation.normalized_name == key)):
        raise HTTPException(409, "An organisation with this name already exists")
    org = Organisation(**data.model_dump(), normalized_name=key, created_by=user.id, source_type="manual")
    db.add(org)
    db.flush()
    audit(db, user, "organisation.create", "organisation", org.id, {"name": org.name})
    db.commit()
    return {"id": org.id, "name": org.name}


@router.post("/coordinator/organisations/{org_id}/verify")
def verify_org(org_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    org = db.get(Organisation, org_id)
    if not org:
        raise HTTPException(404, "Organisation not found")
    org.verification_status, org.verified_by, org.verified_at = "verified", user.id, datetime.now(timezone.utc)
    audit(db, user, "organisation.verify", "organisation", org.id)  # does NOT touch its opportunities
    db.commit()
    return {"id": org.id, "verification_status": org.verification_status}


@router.get("/coordinator/opportunities")
def list_all(q: str | None = None, status_: str | None = Query(None, alias="status"), otype: str | None = Query(None, alias="type"),
             work_mode: str | None = Query(None, pattern="^(onsite|remote|hybrid|unknown)$"), domain: str | None = None,
             city: str | None = None, duration_status: str | None = Query(None, pattern="^(verified|unverified)$"),
             source: str | None = Query(None, max_length=50),
             page: int = Query(1, ge=1), size: int = Query(10, ge=1, le=50),
             user: User = Depends(coord), db: Session = Depends(get_db)):
    stmt = (select(Opportunity, Organisation).join(Organisation, Organisation.id == Opportunity.organisation_id)
            .order_by(location_rank(), Opportunity.created_at.desc(), Opportunity.id.desc()))
    if status_:
        stmt = stmt.where(Opportunity.status == status_)
    if otype:
        stmt = stmt.where(Opportunity.opportunity_type == otype)
    if duration_status:
        stmt = stmt.where(Opportunity.duration_status == duration_status)
    if source:
        stmt = stmt.where(Opportunity.source_name == source)
    return _page(db, _filters(stmt, q, work_mode, domain, city), page, size)


@router.get("/coordinator/opportunities/summary")
def summary(user: User = Depends(coord), db: Session = Depends(get_db)):
    by_status = dict(db.execute(select(Opportunity.status, func.count()).group_by(Opportunity.status)).all())
    needs = db.scalar(select(func.count()).select_from(Opportunity).where(
        Opportunity.status.in_(("pending_review", "approved")), Opportunity.duration_status != pol.VERIFIED)) or 0
    visible = db.scalar(select(func.count()).select_from(Opportunity).where(student_visible_clause())) or 0
    return {"by_status": by_status, "pending_review": by_status.get("pending_review", 0),
            "needs_duration_verification": needs, "student_visible": visible}


class OppPatch(BaseModel):
    title: str | None = Field(None, min_length=2, max_length=200)
    description: str | None = Field(None, max_length=5000)
    required_skills: list[str] | None = None
    preferred_skills: list[str] | None = None
    domain: str | None = Field(None, max_length=100)
    work_mode: str | None = Field(None, pattern="^(onsite|remote|hybrid|unknown)$")
    duration_weeks: int | None = Field(None, ge=1, le=52)
    duration_evidence: str | None = Field(None, max_length=500)  # where the Coordinator verified the duration
    location: str | None = Field(None, max_length=150)
    stipend: str | None = Field(None, max_length=100)
    application_deadline: date | None = None
    application_method: str | None = Field(None, pattern="^(internal|external)$")
    application_url: str | None = None
    opportunity_type: str | None = Field(None, pattern="^(internship|graduate|entry_level|experienced|unknown)$")

    @field_validator("application_url")
    @classmethod
    def _url(cls, v):
        if v and not dom.is_safe_url(v):
            raise ValueError("must be a valid public http(s) URL")
        return v or None


@router.patch("/coordinator/opportunities/{opp_id}")
def edit_opp(opp_id: int, data: OppPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    opp = db.get(Opportunity, opp_id)
    if opp is None:
        raise HTTPException(404, "Opportunity not found")
    changes = data.model_dump(exclude_unset=True)
    evidence = changes.pop("duration_evidence", None)
    if "duration_weeks" in changes:
        changes.update(_duration_fields(changes["duration_weeks"], user, evidence))
    if "title" in changes:
        key = dom.normalize_title(changes["title"])
        if db.scalar(select(Opportunity.id).where(Opportunity.organisation_id == opp.organisation_id, Opportunity.normalized_title == key,
                                                  Opportunity.id != opp.id, Opportunity.status != "archived")):
            raise HTTPException(409, "This organisation already has an opportunity with this title")
        opp.normalized_title = key
    for k in ("required_skills", "preferred_skills"):
        if k in changes:
            changes[k] = dom.parse_skills(changes[k])
    for k, v in changes.items():
        setattr(opp, k, v)
    audit(db, user, "opportunity.edit", "opportunity", opp.id, {"fields": sorted(changes)})
    db.commit()
    return _opp_out(opp, db.get(Organisation, opp.organisation_id))


class OrgPatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=200)
    website_url: str | None = None
    careers_url: str | None = None
    description: str | None = Field(None, max_length=5000)
    industry: str | None = Field(None, max_length=100)
    city: str | None = Field(None, max_length=100)

    @field_validator("website_url", "careers_url")
    @classmethod
    def _url(cls, v):
        if v and not dom.is_safe_url(v):
            raise ValueError("must be a valid public http(s) URL")
        return v or None


@router.patch("/coordinator/organisations/{org_id}")
def edit_org(org_id: int, data: OrgPatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    org = db.get(Organisation, org_id)
    if org is None:
        raise HTTPException(404, "Organisation not found")
    changes = data.model_dump(exclude_unset=True)
    if "name" in changes:
        key = dom.normalize_name(changes["name"])
        if db.scalar(select(Organisation.id).where(Organisation.normalized_name == key, Organisation.id != org.id)):
            raise HTTPException(409, "An organisation with this name already exists")
        org.normalized_name = key
    for k, v in changes.items():
        setattr(org, k, v)
    audit(db, user, "organisation.edit", "organisation", org.id, {"fields": sorted(changes)})
    db.commit()
    return {"id": org.id, "name": org.name}


@router.post("/coordinator/opportunities", status_code=201)
def create_opp(data: OppIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    org = db.get(Organisation, data.organisation_id)
    if not org:
        raise HTTPException(404, "Organisation not found")
    key = dom.normalize_title(data.title)
    if db.scalar(select(Opportunity.id).where(Opportunity.organisation_id == org.id,
                                              Opportunity.normalized_title == key, Opportunity.status != "archived")):
        raise HTTPException(409, "This organisation already has an opportunity with this title")
    payload = data.model_dump()
    payload.pop("duration_evidence", None)
    payload.update(_duration_fields(data.duration_weeks, user, data.duration_evidence))
    payload["required_skills"] = dom.parse_skills(data.required_skills)
    payload["preferred_skills"] = dom.parse_skills(data.preferred_skills)
    opp = Opportunity(**payload, normalized_title=key, created_by=user.id, source_name="manual", status="pending_review")
    db.add(opp)
    db.flush()
    audit(db, user, "opportunity.create", "opportunity", opp.id, {"title": opp.title})
    db.commit()
    return _opp_out(opp, org)


class StatusIn(BaseModel):
    status: str = Field(pattern="^(pending_review|approved|rejected|published|closed|archived)$")


@router.post("/coordinator/opportunities/{opp_id}/status")
def set_status(opp_id: int, data: StatusIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    opp = db.get(Opportunity, opp_id)
    if not opp:
        raise HTTPException(404, "Opportunity not found")
    try:
        dom.check_opportunity_transition(opp.status, data.status, Actor.coordinator)
    except ValueError as e:
        raise HTTPException(409, str(e))
    if data.status in ("approved", "published") and not (opp.duration_status == pol.VERIFIED and pol.duration_is_valid(opp.duration_weeks)):
        raise HTTPException(409, "Duration Verification Required: confirm the internship lasts 6-8 weeks (edit the duration and note where you checked it) before approving.")
    prev, opp.status = opp.status, data.status
    if data.status == "published":
        opp.last_verified_at = datetime.now(timezone.utc)
    audit(db, user, "opportunity.status", "opportunity", opp.id, {"from": prev, "to": data.status})
    db.commit()
    return _opp_out(opp, db.get(Organisation, opp.organisation_id))


# ---------------- CSV / Excel import: preview then commit (all-or-nothing) ----------------
def _import_duration(weeks: int | None, user: User) -> dict:
    """Imported durations outside 6-8 weeks are kept for review but stay unverified (they can never be approved)."""
    if pol.duration_is_valid(weeks):
        return _duration_fields(weeks, user, "Stated in the Coordinator-supplied import file")
    return {"duration_weeks": weeks, "duration_status": "unverified", "duration_basis": None, "duration_source": None}


async def _validated(db: Session, file: UploadFile):
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File too large (max 2 MB)")
    try:
        rows = dom.parse_table(file.filename or "", content)
        existing = {(o.normalized_name, t) for o, t in db.execute(
            select(Organisation, Opportunity.normalized_title).join(Opportunity, Opportunity.organisation_id == Organisation.id)
            .where(Opportunity.status != "archived"))}
        return dom.validate_import(rows, existing)
    except (ValueError, UnicodeDecodeError) as e:
        raise HTTPException(422, f"Cannot read file: {e}")


@router.get("/coordinator/import/template")
def import_template(user: User = Depends(coord)):
    return {"filename": "opportunity_import_template.csv", "columns": dom.IMPORT_COLUMNS, "csv": dom.template_csv()}


@router.post("/coordinator/import/preview")
async def import_preview(file: UploadFile = File(...), user: User = Depends(coord), db: Session = Depends(get_db)):
    res = await _validated(db, file)
    return {"total": len(res), "valid": sum(1 for r in res if not r.errors),
            "rows": [{"row": r.row, "errors": r.errors, "warnings": r.warnings, "duplicate_of": r.duplicate_of,
                      "organisation": (r.data or {}).get("organisation_name"), "title": (r.data or {}).get("title")} for r in res]}


@router.post("/coordinator/import/commit", status_code=201)
async def import_commit(file: UploadFile = File(...), user: User = Depends(coord), db: Session = Depends(get_db)):
    res = await _validated(db, file)
    bad = [r.row for r in res if r.errors]
    if bad:  # nothing is written unless every row is valid
        raise HTTPException(422, f"Fix the errors first; invalid rows: {bad[:20]}")
    src = "xlsx" if (file.filename or "").lower().endswith(".xlsx") else "csv"
    created = 0
    for r in res:
        d = r.data
        key = dom.normalize_name(d["organisation_name"])
        org = db.scalar(select(Organisation).where(Organisation.normalized_name == key))
        if org is None:
            org = Organisation(name=d["organisation_name"], normalized_name=key, website_url=d["organisation_website"],
                               city=d["organisation_city"], industry=d["organisation_industry"], source_type="import",
                               created_by=user.id)
            db.add(org)
            db.flush()
        db.add(Opportunity(organisation_id=org.id, title=d["title"], normalized_title=dom.normalize_title(d["title"]),
                           description=d["description"], required_skills=d["required_skills"],
                           preferred_skills=d["preferred_skills"], domain=d["domain"], work_mode=d["work_mode"],
                           **_import_duration(d["duration_weeks"], user), location=d["location"], stipend=d["stipend"],
                           application_deadline=d["application_deadline"], application_method=d["application_method"],
                           application_url=d["application_url"], status="pending_review", source_name=src,
                           created_by=user.id))  # never auto-published
        created += 1
    audit(db, user, "opportunity.import", "import", None, {"rows": created, "source": src})
    db.commit()  # single transaction: any failure above rolls back everything
    return {"created": created, "status": "pending_review"}
