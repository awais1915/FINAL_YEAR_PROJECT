"""AI recommendations API. Uses ONLY the student's confirmed profile and published, open opportunities."""
import logging
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.ai import matching
from app.ai import registry
from app.ai.embeddings import get_backend
from app.audit import audit
from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.models import AIMatchRun, CVDocument, CVExtraction, Opportunity, Organisation, Role, StudentProfile, User
from app.services.visibility import student_visible_clause

log = logging.getLogger("ai.api")
router = APIRouter(prefix="/api", tags=["ai"])
MAX_CANDIDATES = 200


@router.get("/student/recommendations")
def recommendations(user: User = Depends(require_roles(Role.student)), db: Session = Depends(get_db)):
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

    opps = [{"id": o.id, "title": o.title, "description": o.description, "domain": o.domain, "work_mode": o.work_mode,
             "location": o.location, "required_skills": o.required_skills, "preferred_skills": o.preferred_skills,
             "application_deadline": o.application_deadline, "status": o.status} for o, _ in rows]
    info = {o.id: (o, org) for o, org in rows}
    try:
        backend = get_backend(settings.ai_model)
        ranker = registry.load_ranker(settings.ml_models_dir)   # None unless a verified trained model is installed
        out = matching.rank(ext.confirmed, sp.preferences or {}, opps, backend, matching.MatchConfig(), ranker=ranker)
    except Exception:  # never take the page down because of the AI layer
        log.exception("matching failed")
        raise HTTPException(503, "Recommendations are temporarily unavailable. Please try again later.")

    rk = registry.inspect_model("match_ranker", settings.ml_models_dir)
    out["ranking_model"] = {"status": rk["status"], "label": rk["label"] if rk["status"] != "connected" else f"Learned ranker v{rk['version']} (shown separately)",
                            "method": "Transparent rule-based relevance score" + (" + learned score" if rk["status"] == "connected" else "")}
    for r in out["results"]:
        o, org = info[r["opportunity_id"]]
        r["opportunity"] = {"id": o.id, "title": o.title, "organisation": org.name, "work_mode": o.work_mode,
                            "location": o.location, "application_method": o.application_method}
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
