"""Dashboards, analytics (histograms) and CSV exports. Every number is a database count; nothing is hard-coded."""
import csv
import io
import re
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, or_, select, true
from sqlalchemy.orm import Session

from app.access import assigned_student_ids
from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain.analytics import histogram, placement_state, placement_summary
from app.models import (ActivityLog, Application, Batch, CVDocument, CVExtraction, IssueReport, Meeting, Notification, Offer, Opportunity, Placement, ProgressReport,
                        Registration, Role, Section, StudentProfile, SupervisorAssignment, SupervisorProfile, TaskSubmission, User)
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
            "placements_awaiting_verification": summary["pending_verification"],
            "open_issues": db.scalar(select(func.count()).select_from(IssueReport).where(IssueReport.student_id.in_(ids or [-1]), IssueReport.status == "open")) or 0}


def _next_actions(db: Session, user: User, pl, logs_rows, nxt, apps: dict) -> list[dict]:
    """Priority actions for the student dashboard, derived only from stored records (no invented due dates).
    kind: offer | log | resubmit | meeting | profile | apply. tone: green (decide/submit) | amber (fix) | blue (info)."""
    out: list[dict] = []
    for o in db.scalars(select(Offer).where(Offer.student_id == user.id, Offer.student_decision == "pending",
                                            Offer.review_status != "rejected").order_by(Offer.decision_deadline.is_(None), Offer.decision_deadline).limit(2)):
        meta = [x for x in (o.role_title, label_mode(o.work_mode)) if x]
        if o.start_date and o.end_date:
            meta.append(f"{max(1, round((o.end_date - o.start_date).days / 7))} weeks")
        out.append({"kind": "offer", "tone": "green", "title": f"Review offer from {o.organisation_name}", "meta": meta,
                    "due": o.decision_deadline.isoformat() if o.decision_deadline else None, "status": None,
                    "action": "View & respond", "to": "offers"})
    for l in logs_rows:
        if l.status == "returned":
            out.append({"kind": "resubmit", "tone": "amber", "title": f"Resubmit weekly log – Week {l.week_no}", "meta": ["Returned by your supervisor"],
                        "due": None, "status": "Returned", "action": "Fix & resubmit", "to": "logs?tab=weekly"})
    if pl is not None and pl.status in LIVE_PLACEMENT:
        draft = next((l for l in logs_rows if l.status == "draft"), None)
        done = [l.week_no for l in logs_rows if l.status in ("submitted", "reviewed")]
        week = draft.week_no if draft else (max(done) + 1 if done else 1)
        out.append({"kind": "log", "tone": "blue", "title": f"Submit weekly log – Week {week}",
                    "meta": [f"{len(done)} submitted so far"], "due": None,
                    "status": "Draft / pending submission" if draft else "Not started", "action": "Log hours now", "to": "logs?tab=weekly"})
    if nxt is not None:
        out.append({"kind": "meeting", "tone": "blue", "title": nxt.title, "meta": ["Scheduled meeting"],
                    "due": nxt.scheduled_at.isoformat(), "status": None, "action": "View details", "to": "meetings"})
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == user.id, CVDocument.is_current))
    ext = db.get(CVExtraction, cv.id) if cv else None
    if ext is None or ext.confirmed is None:
        out.append({"kind": "profile", "tone": "amber", "title": "Upload your CV and confirm your details" if cv is None else "Confirm the details extracted from your CV",
                    "meta": ["Needed for AI matching and for applying"], "due": None, "status": None, "action": "Open Profile & CV", "to": "profile"})
    if pl is None and not sum(apps.values()):
        out.append({"kind": "apply", "tone": "blue", "title": "Find and apply to an internship", "meta": ["You have not applied anywhere yet"],
                    "due": None, "status": None, "action": "Discover internships", "to": "internships"})
    return out[:5]


def label_mode(m: str | None) -> str | None:
    return {"remote": "Remote", "onsite": "On-site", "hybrid": "Hybrid"}.get(m or "")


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
        "next_actions": _next_actions(db, user, pl, logs_rows, nxt, apps),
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


# ============================ Section-wise reports (Coordinator, READ-ONLY) ============================
@router.get("/coordinator/reports/section-analytics")
def section_analytics(section_id: int | None = Query(None), batch_id: int | None = Query(None),
                      user: User = Depends(coord), db: Session = Depends(get_db)):
    """Analytics for one section (or one batch, or everyone). Read-only: nothing here changes marks or reports.
    Every figure is a database count; a section without data returns zeros and empty lists, never estimates."""
    scope: dict = {"section": None, "batch": None, "supervisor": None}
    stmt = select(Registration.student_id)
    if section_id is not None:
        sec = db.get(Section, section_id)
        if sec is None:
            raise HTTPException(404, "Section not found")
        stmt = stmt.where(Registration.section_id == section_id)
        sup = db.get(User, sec.supervisor_id) if sec.supervisor_id else None
        b = db.get(Batch, sec.batch_id) if sec.batch_id else None
        scope = {"section": {"id": sec.id, "name": sec.name}, "batch": {"id": b.id, "name": b.name} if b else None,
                 "supervisor": {"id": sup.id, "name": sup.full_name} if sup else None}
    elif batch_id is not None:
        b = db.get(Batch, batch_id)
        if b is None:
            raise HTTPException(404, "Batch not found")
        stmt = stmt.where(Registration.batch_id == batch_id)
        scope["batch"] = {"id": b.id, "name": b.name}
    ids = sorted(set(db.scalars(stmt)))
    if section_id is None and batch_id is None:
        ids = sorted(set(db.scalars(select(StudentProfile.user_id))))
    sid_in = StudentProfile.user_id.in_(ids or [-1])

    pl = {sid: st for sid, st in db.execute(select(Placement.student_id, Placement.status)
                                            .where(Placement.student_id.in_(ids or [-1]), Placement.status != "cancelled"))}
    log_counts: dict[int, dict] = {}
    for sid, st, c in db.execute(select(ActivityLog.student_id, ActivityLog.status, func.count())
                                 .where(ActivityLog.student_id.in_(ids or [-1])).group_by(ActivityLog.student_id, ActivityLog.status)):
        log_counts.setdefault(sid, {})[st] = c
    rep_counts: dict[int, dict] = {}
    cycles: dict[int, dict] = {}
    for sid, cyc, st in db.execute(select(ProgressReport.student_id, ProgressReport.cycle_no, ProgressReport.status)
                                   .where(ProgressReport.student_id.in_(ids or [-1]))):
        rep_counts.setdefault(sid, {})[st] = rep_counts.get(sid, {}).get(st, 0) + 1
        cycles.setdefault(cyc, {"cycle": cyc, "draft": 0, "submitted": 0, "reviewed": 0, "returned": 0})[st] = \
            cycles.get(cyc, {}).get(st, 0) + 1
    people = {u: (n, r) for u, n, r in db.execute(select(User.id, User.full_name, StudentProfile.reg_no)
                                                  .join(StudentProfile, StudentProfile.user_id == User.id).where(sid_in))}
    students, scores, passed, failed, incomplete, published = [], [], 0, 0, 0, 0
    for sid in ids:
        if sid not in people:
            continue
        r = _result(db, sid, only_published=False)
        if r["complete"]:
            scores.append(r["weighted_percent"])
            passed += int(bool(r["passed"]))
            failed += int(r["passed"] is False)
        else:
            incomplete += 1
        published += int(bool(r["published"]))
        lc, rc = log_counts.get(sid, {}), rep_counts.get(sid, {})
        students.append({"student_id": sid, "name": people[sid][0], "reg_no": people[sid][1],
                         "placement_state": placement_state(pl.get(sid)),
                         "logs_submitted": lc.get("submitted", 0) + lc.get("reviewed", 0), "logs_reviewed": lc.get("reviewed", 0),
                         "reports_submitted": rc.get("submitted", 0) + rc.get("reviewed", 0), "reports_reviewed": rc.get("reviewed", 0),
                         "result": {"complete": r["complete"], "weighted_percent": r["weighted_percent"], "partial_percent": r["partial_percent"],
                                    "passed": r["passed"], "published": r["published"], "missing": r["missing"], "grade": r["grade"]}})
    students.sort(key=lambda x: (x["reg_no"] or "", x["name"]))
    log_status: dict[str, int] = {}
    for lc in log_counts.values():
        for k, v in lc.items():
            log_status[k] = log_status.get(k, 0) + v
    report_status: dict[str, int] = {}
    for rc in rep_counts.values():
        for k, v in rc.items():
            report_status[k] = report_status.get(k, 0) + v
    return {
        "scope": scope, "students_count": len(students),
        "placement": placement_summary(len(students), [pl.get(x["student_id"]) for x in students if x["student_id"] in pl]),
        "results": {"histogram": histogram(scores, 0, 100, 10), "complete": len(scores), "incomplete": incomplete,
                    "average_percent": round(sum(scores) / len(scores), 1) if scores else None,
                    "highest_percent": max(scores) if scores else None, "lowest_percent": min(scores) if scores else None,
                    "passed": passed, "failed": failed, "published": published},
        "logs": {"by_status": log_status, "by_week": _log_week_hist(db, ids)},
        "reports": {"by_status": report_status, "by_cycle": [cycles[k] for k in sorted(cycles)]},
        "students": students,
    }


# ============================ CSV / Excel export ============================
def _safe(v) -> str:
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s  # spreadsheet formula-injection guard


def _cell(v):
    """Excel cell value: numbers stay numbers, datetimes become readable text (Excel cannot hold tz-aware values),
    everything else goes through the formula-injection guard."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (int, float, Decimal)):
        return float(v) if isinstance(v, Decimal) else v
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M")
    if isinstance(v, date):
        return v.isoformat()
    return _safe(v)


def _filename(stem: str, ext: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9 ._-]+", " ", stem)
    return re.sub(r"\s+", " ", clean).strip() + "." + ext


def _file(rows: list[list], header: list[str], stem: str = "export", fmt: str = "csv", sheet: str = "Export") -> Response:
    name = _filename(stem, "xlsx" if fmt == "xlsx" else "csv")
    disposition = {"Content-Disposition": f'attachment; filename="{name}"', "Access-Control-Expose-Headers": "Content-Disposition"}
    if fmt == "xlsx":
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill

        wb = Workbook()
        ws = wb.active
        ws.title = sheet[:31]
        ws.append(header)
        for cell in ws[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="1E40AF")
        for r in rows:
            ws.append([_cell(x) for x in r])
        for i, h in enumerate(header, start=1):
            width = max([len(str(h))] + [len(str(_cell(r[i - 1]))) for r in rows[:500]])
            ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = min(max(10, width + 2), 45)
        ws.freeze_panes = "A2"
        buf = io.BytesIO()
        wb.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers=disposition)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(header)
    for r in rows:
        w.writerow([_safe(x) for x in r])
    return Response(out.getvalue(), media_type="text/csv", headers=disposition)


def _csv(rows: list[list], header: list[str]) -> Response:  # kept for existing callers
    return _file(rows, header)


EXPORT_TITLE = {"students": "Students", "placements": "Placements", "applications": "Applications", "results": "Results"}


def export_scope(db: Session, batch_id: int | None, section_id: int | None) -> tuple[str, list[int] | None]:
    """Returns (human scope name, student ids in scope or None for everyone). A section implies its own batch;
    a section that does not belong to the chosen batch is rejected rather than silently exporting the wrong group."""
    batch = db.get(Batch, batch_id) if batch_id else None
    if batch_id and not batch:
        raise HTTPException(404, "Batch not found")
    section = db.get(Section, section_id) if section_id else None
    if section_id and not section:
        raise HTTPException(404, "Section not found")
    if section and batch and section.batch_id != batch.id:
        raise HTTPException(422, "This section is not part of the selected batch")
    if section and not batch and section.batch_id:
        batch = db.get(Batch, section.batch_id)
    if not batch and not section:
        return "All Batches", None
    stmt = select(Registration.student_id).distinct()
    if section:
        stmt = stmt.where(Registration.section_id == section.id)
    else:
        stmt = stmt.where(Registration.batch_id == batch.id)
    ids = list(db.scalars(stmt).all())
    sec_label = section.name if section and section.name.lower().startswith("section") else f"Section {section.name}" if section else ""
    name = f"{batch.name if batch else ''} {sec_label}".strip() if section else f"{batch.name} All Sections"
    return name, ids


def _reg_map(db: Session) -> dict[int, tuple[str, str]]:
    """student_id -> (batch, section) from the student's most recent registration."""
    rows = db.execute(
        select(Registration.student_id, Registration.id, Batch.name, Section.name)
        .outerjoin(Batch, Batch.id == Registration.batch_id)
        .outerjoin(Section, Section.id == Registration.section_id)
        .order_by(Registration.id)
    ).all()
    return {sid: (b or "", sec or "") for sid, _rid, b, sec in rows}


@router.get("/coordinator/export/{kind}")
def export(
    kind: str,
    q: str = Query("", max_length=100),
    batch_id: int | None = None,
    cohort: str | None = Query(None, max_length=60),
    section_id: int | None = None,
    supervisor_id: int | None = None,
    unsectioned: bool = False,
    format: str = Query("csv", pattern="^(csv|xlsx)$"),
    user: User = Depends(coord),
    db: Session = Depends(get_db),
):
    if kind not in EXPORT_TITLE:
        raise HTTPException(404, "Unknown export")
    scope_name, scope_ids = export_scope(db, batch_id, section_id)
    stem = f"{scope_name} {EXPORT_TITLE[kind]}"
    in_scope = (lambda col: col.in_(scope_ids)) if scope_ids is not None else (lambda col: true())
    regs = _reg_map(db)
    if kind == "students":
        stmt = (
            select(
                StudentProfile.reg_no,
                User.full_name,
                User.email,
                StudentProfile.phone,
                StudentProfile.academic_cohort,
                Batch.name,
                Section.name,
                StudentProfile.semester,
                StudentProfile.cgpa,
                Placement.status,
                Registration.id,
            )
            .join(User, User.id == StudentProfile.user_id)
            .outerjoin(Registration, Registration.student_id == StudentProfile.user_id)
            .outerjoin(Batch, Batch.id == Registration.batch_id)
            .outerjoin(Section, Section.id == Registration.section_id)
            .outerjoin(Placement, (Placement.student_id == User.id) & (Placement.status != "cancelled"))
        )
        if batch_id:
            stmt = stmt.where(Registration.batch_id == batch_id)
        if cohort and cohort.strip():
            stmt = stmt.where(func.lower(StudentProfile.academic_cohort) == cohort.strip().lower())
        if section_id:
            stmt = stmt.where(Registration.section_id == section_id)
        if unsectioned:
            stmt = stmt.where(Registration.section_id.is_(None))
        if supervisor_id:
            stmt = stmt.join(
                SupervisorAssignment,
                (SupervisorAssignment.registration_id == Registration.id)
                & (SupervisorAssignment.supervisor_id == supervisor_id)
                & (SupervisorAssignment.ended_at.is_(None)),
            )
        if q and q.strip():
            like = f"%{q.strip()}%"
            stmt = stmt.where(or_(User.full_name.ilike(like), StudentProfile.reg_no.ilike(like), User.email.ilike(like)))
        rows = db.execute(stmt.order_by(StudentProfile.reg_no)).all()
        sup_map = dict(
            db.execute(
                select(SupervisorAssignment.registration_id, User.full_name)
                .join(User, User.id == SupervisorAssignment.supervisor_id)
                .where(SupervisorAssignment.ended_at.is_(None))
            ).all()
        )
        out = _file(
            [
                [r, n, e, ph or "", coh or "", bname or "", sname or "", sup_map.get(rid, ""), s, c, placement_state(p)]
                for r, n, e, ph, coh, bname, sname, s, c, p, rid in rows
            ],
            ["reg_no", "name", "email", "phone", "academic_cohort", "batch", "section", "supervisor", "semester", "cgpa", "placement_state"],
            stem, format, "Students",
        )
    elif kind == "placements":
        rows = db.execute(select(Placement.student_id, StudentProfile.reg_no, User.full_name, Offer.organisation_name, Offer.role_title, Placement.status, Placement.verified_at)
                          .join(Offer, Offer.id == Placement.offer_id).join(User, User.id == Placement.student_id)
                          .join(StudentProfile, StudentProfile.user_id == Placement.student_id)
                          .where(in_scope(Placement.student_id)).order_by(StudentProfile.reg_no, Placement.id)).all()
        out = _file([[reg, name, *regs.get(sid, ("", "")), org, role, st, ver] for sid, reg, name, org, role, st, ver in rows],
                    ["reg_no", "name", "batch", "section", "organisation", "role", "status", "verified_at"], stem, format, "Placements")
    elif kind == "applications":
        rows = db.execute(select(Application.student_id, StudentProfile.reg_no, User.full_name, Opportunity.title, Application.status, Application.created_at)
                          .join(Opportunity, Opportunity.id == Application.opportunity_id).join(User, User.id == Application.student_id)
                          .join(StudentProfile, StudentProfile.user_id == Application.student_id)
                          .where(in_scope(Application.student_id)).order_by(StudentProfile.reg_no, Application.id)).all()
        out = _file([[reg, name, *regs.get(sid, ("", "")), title, st, at] for sid, reg, name, title, st, at in rows],
                    ["reg_no", "student", "batch", "section", "opportunity", "status", "applied_at"], stem, format, "Applications")
    else:  # results
        rows = []
        for uid, reg, name in db.execute(select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name).join(User, User.id == StudentProfile.user_id)
                                         .where(in_scope(StudentProfile.user_id)).order_by(StudentProfile.reg_no)).all():
            r = _result(db, uid, only_published=False)
            rows.append([reg, name, *regs.get(uid, ("", "")), *(r["components"][k]["obtained"] if r["components"][k] else "" for k in r["weights"]),
                         r["weighted_percent"] if r["complete"] else "incomplete", r["grade"]["letter"] if r["grade"] else "",
                         r["grade"]["points"] if r["grade"] else "", "" if r["passed"] is None else ("pass" if r["passed"] else "fail"), r["published"]])
        out = _file(rows, ["reg_no", "name", "batch", "section", "onsite_supervisor", "report_viva", "faculty_evaluation", "activity_log", "weighted_percent",
                           "grade", "grade_points", "result", "published"],
                    stem, format, "Results")
    audit(db, user, "export", "export", kind, {"scope": scope_name, "format": format})
    db.commit()
    return out
