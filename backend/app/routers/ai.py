"""AI recommendations API. Uses ONLY the student's confirmed profile and published, open opportunities."""
import logging
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.ai import matching
from app.ai import registry
from app.ai.embeddings import get_backend
from app.audit import audit
from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.models import (AIMatchRun, Application, CVDocument, CVExtraction, Opportunity, Organisation, Placement, Registration,
                        Resource, Role, Section, StudentProfile, User)
from app.services.visibility import student_visible_clause

log = logging.getLogger("ai.api")
router = APIRouter(prefix="/api", tags=["ai"])
MAX_CANDIDATES = 200


CLOSED_APPS = ("withdrawn", "rejected", "expired", "offer_declined")


def _opp_dict(o: Opportunity) -> dict:
    return {"id": o.id, "title": o.title, "description": o.description, "domain": o.domain, "work_mode": o.work_mode,
            "location": o.location, "required_skills": o.required_skills, "preferred_skills": o.preferred_skills,
            "application_deadline": o.application_deadline, "status": o.status}


def _resources_for(db: Session, skills: list[str]) -> dict[str, list[dict]]:
    """Learning resources the Coordinator uploaded whose title/description mentions the skill (no external guesses)."""
    out: dict[str, list[dict]] = {}
    for sk in skills:
        rows = db.scalars(select(Resource).where(Resource.audience.in_(["all", "student"]),
                                                 or_(Resource.title.ilike(f"%{sk}%"), Resource.description.ilike(f"%{sk}%"))).limit(3))
        out[sk] = [{"id": r.id, "title": r.title} for r in rows]
    return out


@router.get("/student/recommendations")
def recommendations(w_skill: float | None = Query(None, ge=0, le=1), w_semantic: float | None = Query(None, ge=0, le=1),
                    w_preference: float | None = Query(None, ge=0, le=1),
                    user: User = Depends(require_roles(Role.student)), db: Session = Depends(get_db)):
    """Ranked matches + insights. Optional weights give a 'what-if' view; defaults are the system weights."""
    try:
        cfg = matching.custom_config(w_skill, w_semantic, w_preference)
    except ValueError as e:
        raise HTTPException(422, str(e))
    sp = db.get(StudentProfile, user.id)
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current))
    ext = db.get(CVExtraction, cv.id) if cv else None
    if ext is None or ext.confirmed is None:
        raise HTTPException(409, "Upload your CV and confirm the extracted details first. Matching only uses information you have reviewed.")

    rows = db.execute(
        select(Opportunity, Organisation).join(Organisation, Organisation.id == Opportunity.organisation_id)
        .where(student_visible_clause())
        .order_by(Opportunity.id).limit(MAX_CANDIDATES)).all()
    if not rows:
        return {"results": [], "model": None, "message": "No published opportunities are available yet."}

    opps = [_opp_dict(o) for o, _ in rows]
    info = {o.id: (o, org) for o, org in rows}
    try:
        backend = get_backend(settings.ai_model)
        ranker = registry.load_ranker(settings.ml_models_dir)   # None unless a verified trained model is installed
        out = matching.rank(ext.confirmed, sp.preferences or {}, opps, backend, cfg, ranker=ranker)
    except Exception:  # never take the page down because of the AI layer
        log.exception("matching failed")
        raise HTTPException(503, "Recommendations are temporarily unavailable. Please try again later.")

    rk = registry.inspect_model("match_ranker", settings.ml_models_dir)
    out["ranking_model"] = {"status": rk["status"], "label": rk["label"] if rk["status"] != "connected" else f"Learned ranker v{rk['version']} (shown separately)",
                            "method": "Transparent rule-based relevance score" + (" + learned score" if rk["status"] == "connected" else "")}
    applied = dict(db.execute(select(Application.opportunity_id, Application.status).where(
        Application.student_id == user.id, Application.status.notin_(CLOSED_APPS))).all())
    for r in out["results"]:
        o, org = info[r["opportunity_id"]]
        r["opportunity"] = {"id": o.id, "title": o.title, "organisation": org.name, "work_mode": o.work_mode,
                            "location": o.location, "application_method": o.application_method, "application_url": o.application_url,
                            "domain": o.domain, "stipend": o.stipend, "duration_weeks": o.duration_weeks,
                            "application_deadline": o.application_deadline, "source_name": o.source_name}
        r["application_status"] = applied.get(o.id)
    titles = {o.id: o.title for o, _ in rows}
    gaps = matching.skill_gaps(out["results"], titles)
    res = _resources_for(db, [g["skill"] for g in gaps])
    for g in gaps:
        g["resources"] = res.get(g["skill"], [])
    out["insights"] = {"summary": matching.match_summary(out["results"]), "skill_gaps": gaps,
                       "readiness": matching.profile_readiness(ext.confirmed, sp.preferences or {}),
                       "default_weights": matching.MatchConfig().as_dict(), "custom_weights": cfg != matching.MatchConfig()}
    db.add(AIMatchRun(student_id=user.id, model_info=out["model"], config=out["config"],
                      results=[{"opportunity_id": r["opportunity_id"], "score": r["score"], "components": r["components"],
                                "eligible": r["eligibility"]["eligible"]} for r in out["results"]]))
    audit(db, user, "ai.recommendations", "student_profile", user.id, {"n": len(out["results"]), "backend": out["model"]["similarity_backend"]})
    db.commit()
    return out


@router.get("/coordinator/ai/status")
def ai_status(user: User = Depends(require_roles(Role.coordinator))):
    b = get_backend(settings.ai_model)
    return {"configured_model": settings.ai_model, "active_backend": b.name, "fallback_active": b.name == "tfidf-cosine" and settings.ai_model != "tfidf",
            "matcher": matching.MATCHER_VERSION if hasattr(matching, "MATCHER_VERSION") else None, "config": matching.MatchConfig().as_dict()}


@router.get("/ai/models")
def ai_models(user: User = Depends(get_current_user)):
    """Honest status of every ML model slot: Model Not Connected / Integration Required / Connected. No fake predictions."""
    return {"items": registry.all_status(settings.ml_models_dir), "specs": registry.MODEL_SPECS}


@router.get("/student/recommendations/history")
def recommendation_history(user: User = Depends(require_roles(Role.student)), db: Session = Depends(get_db)):
    """The student's own past matching runs (stored for reproducibility): when, how many matches, best/average score."""
    rows = db.scalars(select(AIMatchRun).where(AIMatchRun.student_id == user.id).order_by(AIMatchRun.id.desc()).limit(10))
    items = []
    for r in rows:
        scores = [x["score"] for x in (r.results or []) if x.get("score") is not None]
        items.append({"id": r.id, "at": r.created_at, "matches": len(r.results or []), "eligible": sum(1 for x in r.results or [] if x.get("eligible")),
                      "best": max(scores) if scores else None, "average": round(sum(scores) / len(scores), 1) if scores else None,
                      "similarity_backend": (r.model_info or {}).get("similarity_backend"),
                      "custom_weights": (r.config or {}) != matching.MatchConfig().as_dict()})
    return {"items": items}


# ============================ Coordinator: candidate matching & training readiness ============================
coord_only = require_roles(Role.coordinator)


@router.get("/coordinator/ai/candidates")
def candidates(opportunity_id: int, section_id: int | None = None, include_placed: bool = False, limit: int = Query(50, ge=1, le=200),
               user: User = Depends(coord_only), db: Session = Depends(get_db)):
    """Reverse matching: rank students (with a confirmed CV) for one opportunity using the same transparent scorer.
    Read-only decision support for the Coordinator; it never applies on a student's behalf."""
    o = db.get(Opportunity, opportunity_id)
    if o is None:
        raise HTTPException(404, "Opportunity not found")
    org = db.get(Organisation, o.organisation_id)
    stmt = (select(StudentProfile, User, CVExtraction).join(User, User.id == StudentProfile.user_id)
            .join(CVDocument, (CVDocument.student_id == StudentProfile.user_id) & CVDocument.is_current)
            .join(CVExtraction, CVExtraction.cv_id == CVDocument.id).where(CVExtraction.confirmed.is_not(None), User.is_active.is_(True)))
    if section_id is not None:
        stmt = stmt.where(StudentProfile.user_id.in_(select(Registration.student_id).where(Registration.section_id == section_id)))
    rows = db.execute(stmt).all()
    placed = set(db.scalars(select(Placement.student_id).where(Placement.status != "cancelled")))
    applied = dict(db.execute(select(Application.student_id, Application.status).where(Application.opportunity_id == o.id,
                                                                                        Application.status.notin_(CLOSED_APPS))).all())
    total_profiles = db.scalar(select(func.count()).select_from(StudentProfile)) or 0
    backend = get_backend(settings.ai_model)
    od = _opp_dict(o)
    results = []
    for sp, u, ext in rows:
        if sp.user_id in placed and not include_placed:
            continue
        prof = ext.confirmed or {}
        txt = matching.student_text(prof)
        sem = backend.similarities(txt, [matching.opportunity_text(od)])[0] if txt.strip() else None
        r = matching.score_one(prof, sp.preferences or {}, od, sem, matching.MatchConfig(), date.today())
        results.append({"student_id": u.id, "name": u.full_name, "reg_no": sp.reg_no, "score": r["score"], "components": r["components"],
                        "matching_required": r["matching_required"], "missing_required": r["missing_required"],
                        "placed": sp.user_id in placed, "application_status": applied.get(u.id)})
    results.sort(key=lambda x: (-(x["score"] if x["score"] is not None else -1), x["name"]))
    audit(db, user, "ai.candidates", "opportunity", o.id, {"n": len(results)})
    db.commit()
    return {"opportunity": {"id": o.id, "title": o.title, "organisation": org.name if org else None, "status": o.status,
                            "required_skills": o.required_skills or [], "preferred_skills": o.preferred_skills or []},
            "evaluated": len(results), "students_without_confirmed_cv": max(0, total_profiles - len(rows)),
            "similarity_backend": backend.name, "score_meaning": matching.SCORE_MEANING, "items": results[:limit]}


@router.get("/coordinator/ai/overview")
def ai_overview(user: User = Depends(coord_only), db: Session = Depends(get_db)):
    """What exists today for training a ranking model later: logged match runs and real application outcomes (labels)."""
    runs = db.scalar(select(func.count()).select_from(AIMatchRun)) or 0
    students_matched = db.scalar(select(func.count(func.distinct(AIMatchRun.student_id)))) or 0
    outcomes = dict(db.execute(select(Application.status, func.count()).group_by(Application.status)).all())
    positive = sum(outcomes.get(k, 0) for k in ("offer_received", "offer_accepted", "shortlisted", "interview_scheduled"))
    negative = outcomes.get("rejected", 0)
    confirmed = db.scalar(select(func.count()).select_from(CVExtraction).where(CVExtraction.confirmed.is_not(None))) or 0
    total_students = db.scalar(select(func.count()).select_from(StudentProfile)) or 0
    b = get_backend(settings.ai_model)
    return {"similarity_backend": b.name, "configured_model": settings.ai_model, "config": matching.MatchConfig().as_dict(),
            "students_total": total_students, "students_with_confirmed_cv": confirmed, "match_runs": runs, "students_matched": students_matched,
            "labels": {"positive": positive, "negative": negative, "by_status": outcomes},
            "models": registry.all_status(settings.ml_models_dir)}
