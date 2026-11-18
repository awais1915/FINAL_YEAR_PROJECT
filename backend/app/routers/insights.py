"""Dashboards, analytics (histograms) and CSV exports. Every number is a database count; nothing is hard-coded."""
import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import assigned_student_ids
from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain.analytics import histogram, placement_state, placement_summary
from app.models import (ActivityLog, Application, IssueReport, Meeting, Notification, Offer, Opportunity, Placement, ProgressReport,
                        Registration, Role, StudentProfile, SupervisorAssignment, SupervisorProfile, TaskSubmission, User)
from app.routers.supervision import LIVE_PLACEMENT, _result, meeting_compliance

router = APIRouter(prefix="/api", tags=["insights"])
coord = require_roles(Role.coordinator)
sup_only = require_roles(Role.supervisor)
student_only = require_roles(Role.student)


def _counts(db: Session, col, where=None) -> dict:
    stmt = select(col, func.count()).group_by(col)
    if where is not None:
        stmt = stmt.where(where)
    return {str(k): v for k, v in db.execute(stmt).all()}


def _score_hist(db: Session, ids: list[int] | None) -> dict:
    stmt = select(StudentProfile.user_id)
    if ids is not None:
        stmt = stmt.where(StudentProfile.user_id.in_(ids or [-1]))
    vals, incomplete = [], 0
    for uid in db.scalars(stmt):
        r = _result(db, uid, only_published=False)
        if r["complete"]:
            vals.append(r["weighted_percent"])
        else:
            incomplete += 1
    return {"bins": histogram(vals, 0, 100, 10), "complete": len(vals), "incomplete": incomplete}


def _log_week_hist(db: Session, ids: list[int] | None) -> list[dict]:
    stmt = select(ActivityLog.week_no, ActivityLog.status, func.count()).group_by(ActivityLog.week_no, ActivityLog.status).order_by(ActivityLog.week_no)
    if ids is not None:
        stmt = stmt.where(ActivityLog.student_id.in_(ids or [-1]))
    weeks: dict[int, dict] = {}
    for w, st, c in db.execute(stmt).all():
        weeks.setdefault(w, {"week": w, "draft": 0, "submitted": 0, "reviewed": 0, "returned": 0})[st] = c
    return list(weeks.values())


@router.get("/coordinator/analytics")
def coordinator_analytics(user: User = Depends(coord), db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(StudentProfile)) or 0
    live = [s for s in db.scalars(select(Placement.status).where(Placement.status != "cancelled"))]
    domain_demand = db.execute(select(Opportunity.domain, func.count()).where(Opportunity.status == "published").group_by(Opportunity.domain)).all()
    domain_apps = db.execute(select(Opportunity.domain, func.count()).join(Application, Application.opportunity_id == Opportunity.id).group_by(Opportunity.domain)).all()
    top_orgs = db.execute(select(Offer.organisation_name, func.count()).join(Placement, Placement.offer_id == Offer.id)
                          .where(Placement.status.in_(LIVE_PLACEMENT)).group_by(Offer.organisation_name).order_by(func.count().desc()).limit(8)).all()
    workload = db.execute(select(User.full_name, func.count(SupervisorAssignment.id)).join(SupervisorProfile, SupervisorProfile.user_id == User.id)
                          .outerjoin(SupervisorAssignment, (SupervisorAssignment.supervisor_id == User.id) & SupervisorAssignment.ended_at.is_(None))
                          .group_by(User.full_name).order_by(User.full_name)).all()
    open_regs = select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))
    comp = meeting_compliance(user, db)
    return {
        "placement": placement_summary(total, live),
        "registration_stages": _counts(db, Registration.status),
        "application_funnel": _counts(db, Application.status),
        "opportunities_by_status": _counts(db, Opportunity.status),
        "domain_demand": [{"domain": d or "Unspecified", "published": c} for d, c in domain_demand],
        "applications_by_domain": [{"domain": d or "Unspecified", "applications": c} for d, c in domain_apps],
        "top_organisations": [{"organisation": o, "placed": c} for o, c in top_orgs],
        "supervisor_workload": [{"supervisor": n, "students": c} for n, c in workload],
        "unassigned_students": db.scalar(select(func.count()).select_from(Registration).where(Registration.id.notin_(open_regs))) or 0,
        "result_histogram": _score_hist(db, None),
        "log_submissions_by_week": _log_week_hist(db, None),
        "attention": {
            "placements_awaiting_verification": sum(1 for s in live if s == "offer_uploaded"),
            "applications_to_review": db.scalar(select(func.count()).select_from(Application).where(Application.status.in_(["submitted", "under_review", "forwarded"]))) or 0,
            "logs_and_reports_to_review": (db.scalar(select(func.count()).select_from(ActivityLog).where(ActivityLog.status == "submitted")) or 0)
                                          + (db.scalar(select(func.count()).select_from(ProgressReport).where(ProgressReport.status == "submitted")) or 0),
            "open_issues": db.scalar(select(func.count()).select_from(IssueReport).where(IssueReport.status == "open")) or 0,
            "meetings_overdue": len(comp["attention"]),
            "opportunities_pending_review": db.scalar(select(func.count()).select_from(Opportunity).where(Opportunity.status == "pending_review")) or 0,
        },
    }


@router.get("/supervisor/analytics")
def supervisor_analytics(user: User = Depends(sup_only), db: Session = Depends(get_db)):
    ids = assigned_student_ids(db, user.id)
    pl = {r[0]: r[1] for r in db.execute(select(Placement.student_id, Placement.status).where(Placement.student_id.in_(ids or [-1]), Placement.status != "cancelled"))}
    summary = placement_summary(len(ids), list(pl.values()))
    lstat = {k: v for k, v in db.execute(select(ActivityLog.status, func.count()).where(ActivityLog.student_id.in_(ids or [-1])).group_by(ActivityLog.status)).all()}
    rstat = {k: v for k, v in db.execute(select(ProgressReport.status, func.count()).where(ProgressReport.student_id.in_(ids or [-1])).group_by(ProgressReport.status)).all()}
    now = datetime.now(timezone.utc)
    upcoming = db.scalar(select(func.count()).select_from(Meeting).where(Meeting.student_id.in_(ids or [-1]), Meeting.status == "scheduled", Meeting.scheduled_at >= now)) or 0
    return {"students": len(ids), "placement": summary, "logs_by_status": lstat, "reports_by_status": rstat,
            "log_submissions_by_week": _log_week_hist(db, ids), "result_histogram": _score_hist(db, ids), "upcoming_meetings": upcoming,
            "to_review": lstat.get("submitted", 0) + rstat.get("submitted", 0),
            "open_issues": db.scalar(select(func.count()).select_from(IssueReport).where(IssueReport.student_id.in_(ids or [-1]), IssueReport.status == "open")) or 0}


@router.get("/student/summary")
def student_summary(user: User = Depends(student_only), db: Session = Depends(get_db)):
    pl = db.scalar(select(Placement).where(Placement.student_id == user.id, Placement.status != "cancelled"))
    apps = _counts(db, Application.status, Application.student_id == user.id)
    nxt = db.scalar(select(Meeting).where(Meeting.student_id == user.id, Meeting.status == "scheduled", Meeting.scheduled_at >= datetime.now(timezone.utc))
                    .order_by(Meeting.scheduled_at).limit(1))
    submitted_logs = db.scalar(select(func.count()).select_from(ActivityLog).where(ActivityLog.student_id == user.id, ActivityLog.status.in_(["submitted", "reviewed"]))) or 0
    meetings_total = db.scalar(select(func.count()).select_from(Meeting).where(Meeting.student_id == user.id, Meeting.status != "cancelled")) or 0
    offers_total = db.scalar(select(func.count()).select_from(Offer).where(Offer.student_id == user.id)) or 0
    tasks_sub = db.scalar(select(func.count()).select_from(TaskSubmission).where(TaskSubmission.student_id == user.id, TaskSubmission.is_current.is_(True))) or 0
    logs_rows = db.scalars(select(ActivityLog).where(ActivityLog.student_id == user.id).order_by(ActivityLog.week_no)).all()
    recent = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc()).limit(6)).all()
    return {
        "name": user.full_name,
        "placement_state": placement_state(pl.status if pl else None),
        "applications": apps,
        "pending_offers": db.scalar(select(func.count()).select_from(Offer).where(Offer.student_id == user.id, Offer.student_decision == "pending", Offer.review_status != "rejected")) or 0,
        "offers_total": offers_total,
        "meetings_count": meetings_total,
        "tasks_submitted": tasks_sub,
        "next_meeting": None if nxt is None else {"id": nxt.id, "title": nxt.title, "scheduled_at": nxt.scheduled_at, "link": nxt.link},
        "logs_submitted": submitted_logs,
        "logs_open": pl is not None and pl.status in LIVE_PLACEMENT,
        "unread_notifications": db.scalar(select(func.count()).select_from(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))) or 0,
        "weekly_hours": [{"label": f"W{l.week_no}", "value": l.hours or 0, "status": l.status} for l in logs_rows],
        "recent_activity": [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "created_at": n.created_at} for n in recent],
    }


# ============================ CSV export ============================
def _safe(v) -> str:
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s  # spreadsheet formula-injection guard


def _csv(rows: list[list], header: list[str]) -> Response:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    for r in rows:
        w.writerow([_safe(x) for x in r])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=export.csv"})


@router.get("/coordinator/export/{kind}")
def export(kind: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    if kind == "students":
        rows = db.execute(select(StudentProfile.reg_no, User.full_name, User.email, StudentProfile.semester, StudentProfile.cgpa, Placement.status)
                          .join(User, User.id == StudentProfile.user_id).outerjoin(Placement, (Placement.student_id == User.id) & (Placement.status != "cancelled"))
                          .order_by(StudentProfile.reg_no)).all()
        out = _csv([[r, n, e, s, c, placement_state(p)] for r, n, e, s, c, p in rows], ["reg_no", "name", "email", "semester", "cgpa", "placement_state"])
    elif kind == "placements":
        rows = db.execute(select(StudentProfile.reg_no, User.full_name, Offer.organisation_name, Offer.role_title, Placement.status, Placement.verified_at)
                          .join(Offer, Offer.id == Placement.offer_id).join(User, User.id == Placement.student_id)
                          .join(StudentProfile, StudentProfile.user_id == Placement.student_id).order_by(Placement.id)).all()
        out = _csv([list(r) for r in rows], ["reg_no", "name", "organisation", "role", "status", "verified_at"])
    elif kind == "applications":
        rows = db.execute(select(User.full_name, Opportunity.title, Application.status, Application.created_at)
                          .join(Opportunity, Opportunity.id == Application.opportunity_id).join(User, User.id == Application.student_id).order_by(Application.id)).all()
        out = _csv([list(r) for r in rows], ["student", "opportunity", "status", "applied_at"])
    elif kind == "results":
        rows = []
        for uid, reg, name in db.execute(select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name).join(User, User.id == StudentProfile.user_id).order_by(StudentProfile.reg_no)).all():
            r = _result(db, uid, only_published=False)
            rows.append([reg, name, *(r["components"][k]["obtained"] if r["components"][k] else "" for k in r["weights"]),
                         r["weighted_percent"] if r["complete"] else "incomplete", "" if r["passed"] is None else ("pass" if r["passed"] else "fail"), r["published"]])
        out = _csv(rows, ["reg_no", "name", "onsite_supervisor", "report_viva", "faculty_evaluation", "activity_log", "weighted_percent", "result", "published"])
    else:
        raise HTTPException(404, "Unknown export")
    audit(db, user, "export", "export", kind)
    db.commit()
    return out
