"""Predefined, role-scoped database and RAG retrieval functions for the AI chatbots.

Never executes arbitrary SQL. Every function filters by the server-verified user identity and role.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.access import active_registration, assigned_student_ids, supervises
from app.ai import matching
from app.ai.chatbot.permissions import sanitize_untrusted_text
from app.ai.embeddings import get_backend
from app.core.config import settings
from app.domain.analytics import placement_state, placement_summary
from app.models import (
    AcademicSession,
    ActivityLog,
    Announcement,
    Application,
    Batch,
    CVDocument,
    CVExtraction,
    IssueReport,
    Meeting,
    Offer,
    Opportunity,
    Organisation,
    Placement,
    ProgressReport,
    Registration,
    Resource,
    Role,
    Section,
    StudentProfile,
    SupervisorAssignment,
    SupervisorProfile,
    User,
)
from app.routers.supervision import LIVE_PLACEMENT, _result


def retrieve_student_full_detail(db: Session, viewer: User, student_id: int) -> dict | None:
    """Return full authorized details for one student, or None if viewer is not permitted."""
    if viewer.role is Role.student and viewer.id != student_id:
        return None
    if viewer.role is Role.supervisor and not supervises(db, viewer.id, student_id):
        return None
    sp = db.get(StudentProfile, student_id)
    u = db.get(User, student_id)
    if sp is None or u is None:
        return None
    reg = active_registration(db, student_id)
    batch = db.get(Batch, reg.batch_id) if reg and reg.batch_id else None
    section = db.get(Section, reg.section_id) if reg and reg.section_id else None
    session = db.get(AcademicSession, reg.session_id) if reg else None

    sup_user = None
    if reg:
        sup_id = db.scalar(
            select(SupervisorAssignment.supervisor_id).where(
                SupervisorAssignment.registration_id == reg.id, SupervisorAssignment.ended_at.is_(None)
            )
        )
        sup_user = db.get(User, sup_id) if sup_id else None
        sup_prof = db.get(SupervisorProfile, sup_id) if sup_id else None
    else:
        sup_prof = None

    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == student_id, CVDocument.is_current.is_(True)))
    ext = db.get(CVExtraction, cv.id) if cv else None
    skills_source = (ext.confirmed or ext.extracted or {}) if ext else {}
    raw_skills = skills_source.get("skills") or []
    skill_names = [s.get("skill") if isinstance(s, dict) else str(s) for s in raw_skills if s]

    apps = db.execute(
        select(Application.status, Opportunity.title, Organisation.name)
        .join(Opportunity, Opportunity.id == Application.opportunity_id)
        .join(Organisation, Organisation.id == Opportunity.organisation_id)
        .where(Application.student_id == student_id)
        .order_by(Application.id.desc())
        .limit(10)
    ).all()

    offers = db.scalars(select(Offer).where(Offer.student_id == student_id).order_by(Offer.id.desc()).limit(5)).all()
    pl = db.scalar(select(Placement).where(Placement.student_id == student_id, Placement.status != "cancelled"))
    logs = db.scalars(select(ActivityLog).where(ActivityLog.student_id == student_id).order_by(ActivityLog.week_no)).all()
    reports = db.scalars(select(ProgressReport).where(ProgressReport.student_id == student_id).order_by(ProgressReport.cycle_no)).all()
    meetings = db.scalars(select(Meeting).where(Meeting.student_id == student_id).order_by(Meeting.scheduled_at.desc()).limit(5)).all()

    eval_res = _result(db, student_id, only_published=(viewer.role is Role.student))

    return {
        "student_id": u.id,
        "name": u.full_name,
        "email": u.email,
        "reg_no": sp.reg_no,
        "department": sp.department,
        "semester": sp.semester,
        "cgpa": float(sp.cgpa) if sp.cgpa is not None else None,
        "phone": sp.phone,
        "preferences": sp.preferences or {},
        "registration_stage": reg.status if reg else "unregistered",
        "session": session.name if session else None,
        "calendar": session.calendar if session else {},
        "batch": batch.name if batch else None,
        "section": section.name if section else None,
        "supervisor": None if sup_user is None else {
            "name": sup_user.full_name,
            "email": sup_user.email,
            "designation": sup_prof.designation if sup_prof else None,
        },
        "cv": None if cv is None else {
            "filename": sanitize_untrusted_text(cv.original_name, 100),
            "version": cv.version,
            "confirmed": bool(ext and ext.confirmed is not None),
            "skills": [sanitize_untrusted_text(s, 50) for s in skill_names[:25]],
            "degree": sanitize_untrusted_text(skills_source.get("degree"), 120),
        },
        "applications": [
            {"title": sanitize_untrusted_text(t, 100), "organisation": sanitize_untrusted_text(o, 100), "status": st}
            for st, t, o in apps
        ],
        "offers": [
            {"organisation": sanitize_untrusted_text(o.organisation_name, 100), "role": sanitize_untrusted_text(o.role_title, 100),
             "decision": o.student_decision, "review_status": o.review_status}
            for o in offers
        ],
        "placement_state": placement_state(pl.status if pl else None),
        "placement_status": pl.status if pl else None,
        "logs": [{"week": l.week_no, "status": l.status, "hours": l.hours, "feedback": sanitize_untrusted_text(l.feedback, 150)} for l in logs],
        "reports": [{"cycle": r.cycle_no, "status": r.status, "feedback": sanitize_untrusted_text(r.feedback, 150)} for r in reports],
        "meetings": [
            {"title": sanitize_untrusted_text(m.title, 100), "scheduled_at": m.scheduled_at.isoformat(), "status": m.status}
            for m in meetings
        ],
        "evaluation": eval_res,
    }


def retrieve_student_matches(db: Session, student_id: int, query: str, top_k: int = 5) -> list[dict]:
    """RAG + AI matching retrieval over published opportunities for a student."""
    sp = db.get(StudentProfile, student_id)
    cv = db.scalar(select(CVDocument).where(CVDocument.student_id == student_id, CVDocument.is_current.is_(True)))
    ext = db.get(CVExtraction, cv.id) if cv else None
    confirmed_profile = ext.confirmed if (ext and isinstance(ext.confirmed, dict)) else None

    rows = db.execute(
        select(Opportunity, Organisation)
        .join(Organisation, Organisation.id == Opportunity.organisation_id)
        .where(
            Opportunity.status == "published",
            or_(Opportunity.application_deadline.is_(None), Opportunity.application_deadline >= date.today()),
        )
        .order_by(Opportunity.id)
        .limit(50)
    ).all()
    if not rows:
        return []

    opps = [
        {
            "id": o.id,
            "title": sanitize_untrusted_text(o.title, 120),
            "description": sanitize_untrusted_text(o.description, 300),
            "domain": o.domain,
            "work_mode": o.work_mode,
            "location": o.location,
            "required_skills": o.required_skills,
            "preferred_skills": o.preferred_skills,
            "application_deadline": o.application_deadline,
            "status": o.status,
            "organisation": sanitize_untrusted_text(org.name, 100),
        }
        for o, org in rows
    ]
    backend = get_backend(settings.ai_model)
    if confirmed_profile and confirmed_profile.get("skills"):
        ranked = matching.rank(confirmed_profile, (sp.preferences if sp else None) or {}, opps, backend)["results"][:top_k]
        by_id = {o["id"]: o for o in opps}
        return [
            {
                "title": by_id[r["opportunity_id"]]["title"],
                "organisation": by_id[r["opportunity_id"]]["organisation"],
                "work_mode": by_id[r["opportunity_id"]]["work_mode"],
                "score": r["score"],
                "matching_skills": r["matching_skills"][:6],
                "missing_required": r["missing_required"][:4],
                "reasons": r["reasons"][:3],
            }
            for r in ranked
        ]
    # Fallback semantic similarity between query and published opportunities
    sims = backend.similarities(query, [f"{o['title']} {o['organisation']} {' '.join(o['required_skills'] or [])}" for o in opps])
    paired = sorted(zip(sims, opps), key=lambda x: -x[0])[:top_k]
    return [
        {
            "title": o["title"],
            "organisation": o["organisation"],
            "work_mode": o["work_mode"],
            "score": round(sim * 100, 1),
            "matching_skills": o["required_skills"][:5],
            "missing_required": [],
            "reasons": ["Published internship opportunity."],
        }
        for sim, o in paired
    ]


def retrieve_announcements_and_resources(db: Session, role: Role) -> dict:
    aud = ["all", "students"] if role is Role.student else ["all", "supervisors"] if role is Role.supervisor else ["all", "students", "supervisors"]
    anns = db.scalars(select(Announcement).where(Announcement.audience.in_(aud)).order_by(Announcement.id.desc()).limit(5)).all()
    res = db.scalars(select(Resource).where(Resource.audience.in_(aud)).order_by(Resource.id.desc()).limit(5)).all()
    return {
        "announcements": [{"title": sanitize_untrusted_text(a.title, 100), "body": sanitize_untrusted_text(a.body, 200)} for a in anns],
        "resources": [{"title": sanitize_untrusted_text(r.title, 100), "category": r.category, "file_kind": r.file_kind} for r in res],
    }


def retrieve_supervisor_context(db: Session, supervisor: User, target_student_id: int | None = None) -> dict:
    """Retrieve strictly the authenticated supervisor's assigned students, pending reviews, meetings, and evaluations."""
    ids = assigned_student_ids(db, supervisor.id)
    sp_prof = db.get(SupervisorProfile, supervisor.id)
    students_rows = db.execute(
        select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name, Registration.status, Section.name, Batch.name)
        .join(User, User.id == StudentProfile.user_id)
        .join(Registration, Registration.student_id == StudentProfile.user_id)
        .outerjoin(Section, Section.id == Registration.section_id)
        .outerjoin(Batch, Batch.id == Registration.batch_id)
        .where(StudentProfile.user_id.in_(ids or [-1]))
        .order_by(StudentProfile.reg_no)
    ).all()

    pending_logs = db.execute(
        select(ActivityLog.week_no, User.full_name, StudentProfile.reg_no)
        .join(User, User.id == ActivityLog.student_id)
        .join(StudentProfile, StudentProfile.user_id == ActivityLog.student_id)
        .where(ActivityLog.student_id.in_(ids or [-1]), ActivityLog.status == "submitted")
    ).all()
    pending_reports = db.execute(
        select(ProgressReport.cycle_no, User.full_name, StudentProfile.reg_no)
        .join(User, User.id == ProgressReport.student_id)
        .join(StudentProfile, StudentProfile.user_id == ProgressReport.student_id)
        .where(ProgressReport.student_id.in_(ids or [-1]), ProgressReport.status == "submitted")
    ).all()

    now = datetime.now(timezone.utc)
    upcoming_meetings = db.execute(
        select(Meeting.title, Meeting.scheduled_at, User.full_name)
        .join(User, User.id == Meeting.student_id)
        .where(Meeting.student_id.in_(ids or [-1]), Meeting.status == "scheduled", Meeting.scheduled_at >= now)
        .order_by(Meeting.scheduled_at)
        .limit(10)
    ).all()

    open_issues = db.execute(
        select(IssueReport.subject, User.full_name)
        .join(User, User.id == IssueReport.student_id)
        .where(IssueReport.student_id.in_(ids or [-1]), IssueReport.status == "open")
    ).all()

    evaluations_summary = []
    for sid, reg_no, full_name, *_ in students_rows:
        ev = _result(db, sid, only_published=False)
        evaluations_summary.append({
            "student_id": sid,
            "reg_no": reg_no,
            "name": full_name,
            "complete": ev["complete"],
            "weighted_percent": ev["weighted_percent"],
            "partial_percent": ev["partial_percent"],
            "passed": ev["passed"],
            "published": ev["published"],
            "missing": ev["missing"],
        })

    return {
        "supervisor": {
            "name": supervisor.full_name,
            "designation": sp_prof.designation if sp_prof else None,
            "max_students": sp_prof.max_students if sp_prof else None,
            "assigned_count": len(ids),
        },
        "assigned_students": [
            {"student_id": sid, "reg_no": reg, "name": name, "stage": stg, "section": sec, "batch": b}
            for sid, reg, name, stg, sec, b in students_rows
        ],
        "pending_logs": [{"week": w, "student": n, "reg_no": r} for w, n, r in pending_logs],
        "pending_reports": [{"cycle": c, "student": n, "reg_no": r} for c, n, r in pending_reports],
        "upcoming_meetings": [{"title": sanitize_untrusted_text(t, 80), "at": at.isoformat(), "student": n} for t, at, n in upcoming_meetings],
        "open_issues": [{"subject": sanitize_untrusted_text(s, 100), "student": n} for s, n in open_issues],
        "evaluations": evaluations_summary,
        "target_student": retrieve_student_full_detail(db, supervisor, target_student_id) if target_student_id else None,
    }


def retrieve_supervisor_full_detail(db: Session, supervisor_id: int) -> dict | None:
    u = db.get(User, supervisor_id)
    sp = db.get(SupervisorProfile, supervisor_id)
    if u is None or sp is None:
        return None
    rows = db.execute(
        select(StudentProfile.reg_no, User.full_name, Registration.status, Section.name, Batch.name)
        .join(Registration, Registration.student_id == StudentProfile.user_id)
        .join(User, User.id == StudentProfile.user_id)
        .join(
            SupervisorAssignment,
            (SupervisorAssignment.registration_id == Registration.id)
            & (SupervisorAssignment.supervisor_id == supervisor_id)
            & SupervisorAssignment.ended_at.is_(None),
        )
        .outerjoin(Section, Section.id == Registration.section_id)
        .outerjoin(Batch, Batch.id == Registration.batch_id)
        .order_by(StudentProfile.reg_no)
    ).all()
    return {
        "supervisor_id": u.id,
        "name": u.full_name,
        "email": u.email,
        "department": sp.department,
        "designation": sp.designation,
        "max_students": sp.max_students,
        "assigned_count": len(rows),
        "remaining_capacity": None if sp.max_students is None else max(0, sp.max_students - len(rows)),
        "students": [{"reg_no": r, "name": n, "stage": st, "section": sec, "batch": b} for r, n, st, sec, b in rows],
    }


def retrieve_coordinator_context(
    db: Session,
    coordinator: User,
    target_student_id: int | None = None,
    target_supervisor_id: int | None = None,
) -> dict:
    """Retrieve department-wide administrative statistics and any searched student/supervisor detail."""
    total_reg = db.scalar(select(func.count()).select_from(Registration)) or 0
    total_profiles = db.scalar(select(func.count()).select_from(StudentProfile)) or 0

    by_batch = db.execute(
        select(func.coalesce(Batch.name, "Unassigned Batch"), func.count())
        .select_from(Registration)
        .outerjoin(Batch, Batch.id == Registration.batch_id)
        .group_by(Batch.name)
        .order_by(Batch.name)
    ).all()
    by_section = db.execute(
        select(func.coalesce(Section.name, "Unsectioned"), func.count())
        .select_from(Registration)
        .outerjoin(Section, Section.id == Registration.section_id)
        .group_by(Section.name)
        .order_by(Section.name)
    ).all()

    open_regs = select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))
    unassigned_rows = db.execute(
        select(StudentProfile.reg_no, User.full_name)
        .join(Registration, Registration.student_id == StudentProfile.user_id)
        .join(User, User.id == StudentProfile.user_id)
        .where(Registration.id.notin_(open_regs))
        .order_by(StudentProfile.reg_no)
    ).all()

    sup_workload = db.execute(
        select(User.id, User.full_name, SupervisorProfile.designation, SupervisorProfile.max_students, func.count(SupervisorAssignment.id))
        .join(SupervisorProfile, SupervisorProfile.user_id == User.id)
        .outerjoin(
            SupervisorAssignment,
            (SupervisorAssignment.supervisor_id == User.id) & SupervisorAssignment.ended_at.is_(None),
        )
        .where(User.is_active.is_(True))
        .group_by(User.id, User.full_name, SupervisorProfile.designation, SupervisorProfile.max_students)
        .order_by(User.full_name)
    ).all()

    live_placements = list(db.scalars(select(Placement.status).where(Placement.status != "cancelled")))
    placement_stats = placement_summary(total_profiles, live_placements)

    orgs_total = db.scalar(select(func.count()).select_from(Organisation)) or 0
    orgs_verified = db.scalar(select(func.count()).select_from(Organisation).where(Organisation.verification_status == "verified")) or 0
    opps_by_status = dict(db.execute(select(Opportunity.status, func.count()).group_by(Opportunity.status)).all())
    apps_by_status = dict(db.execute(select(Application.status, func.count()).group_by(Application.status)).all())

    # Grade summary
    complete_scores, passed_count, failed_count, incomplete_count = [], 0, 0, 0
    for uid in db.scalars(select(StudentProfile.user_id)):
        res = _result(db, uid, only_published=False)
        if res["complete"] and res["weighted_percent"] is not None:
            complete_scores.append(res["weighted_percent"])
            if res["passed"]:
                passed_count += 1
            else:
                failed_count += 1
        else:
            incomplete_count += 1

    pending_workflows = {
        "placements_awaiting_verification": sum(1 for s in live_placements if s == "offer_uploaded"),
        "applications_to_review": sum(apps_by_status.get(k, 0) for k in ("submitted", "under_review", "forwarded")),
        "opportunities_pending_review": opps_by_status.get("pending_review", 0),
        "open_issues": db.scalar(select(func.count()).select_from(IssueReport).where(IssueReport.status == "open")) or 0,
        "unassigned_students": len(unassigned_rows),
    }

    return {
        "total_registered": total_reg,
        "total_students": total_profiles,
        "batch_counts": {b: c for b, c in by_batch},
        "section_counts": {s: c for s, c in by_section},
        "unassigned_students": [{"reg_no": r, "name": n} for r, n in unassigned_rows[:25]],
        "unassigned_count": len(unassigned_rows),
        "supervisors": [
            {"id": i, "name": n, "designation": d, "max_students": cap, "assigned": c}
            for i, n, d, cap, c in sup_workload
        ],
        "placement": placement_stats,
        "organisations": {"total": orgs_total, "verified": orgs_verified},
        "opportunities_by_status": opps_by_status,
        "applications_by_status": apps_by_status,
        "grades": {
            "complete": len(complete_scores),
            "incomplete": incomplete_count,
            "passed": passed_count,
            "failed": failed_count,
            "average_percent": round(sum(complete_scores) / len(complete_scores), 1) if complete_scores else None,
        },
        "pending_workflows": pending_workflows,
        "target_student": retrieve_student_full_detail(db, coordinator, target_student_id) if target_student_id else None,
        "target_supervisor": retrieve_supervisor_full_detail(db, target_supervisor_id) if target_supervisor_id else None,
    }
