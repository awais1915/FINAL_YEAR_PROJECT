"""Supervisor assignment, activity logs, progress reports, meetings, issues and evaluation (SRS Modules 7-9, 12)."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from app.validation import TRIMMED
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import (active_registration, assigned_student_ids, can_access_student, config_value, coordinator_ids, notify,
                        require_student_access, supervisor_of, supervises)
from app.audit import audit
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain.analytics import placement_state
from app.domain.allocation import Sup, Unit, plan_allocation
from app.domain.grading import DEFAULT_PASS_PERCENT, DEFAULT_WEIGHTS, ComponentScore, compute_result, grade_scale, letter_grade, validate_weights
from app.domain.meetings import DEFAULT_MEETING_INTERVAL_DAYS, meeting_status
from app.models import (ActivityLog, Evaluation, IssueReport, Meeting, MeetingParticipant, Placement, ProgressReport, Registration,
                        Role, StudentProfile, SupervisorAssignment, SupervisorProfile, User)

router = APIRouter(prefix="/api", tags=["supervision"])
coord = require_roles(Role.coordinator)
student_only = require_roles(Role.student)
staff = require_roles(Role.supervisor, Role.coordinator)
LIVE_PLACEMENT = ("verified", "officially_approved")


# ============================ Supervisor assignment (coordinator) ============================
def _workload(db: Session) -> list[dict]:
    rows = db.execute(select(User.id, User.full_name, func.count(SupervisorAssignment.id))
                      .join(SupervisorProfile, SupervisorProfile.user_id == User.id)
                      .outerjoin(SupervisorAssignment, (SupervisorAssignment.supervisor_id == User.id) & SupervisorAssignment.ended_at.is_(None))
                      .group_by(User.id, User.full_name).order_by(User.full_name)).all()
    return [{"id": i, "name": n, "students": c} for i, n, c in rows]


@router.get("/coordinator/assignments")
def assignments_overview(user: User = Depends(coord), db: Session = Depends(get_db)):
    open_regs = select(SupervisorAssignment.registration_id).where(SupervisorAssignment.ended_at.is_(None))
    unassigned = db.execute(select(Registration.id, User.id, User.full_name, StudentProfile.reg_no)
                            .join(StudentProfile, StudentProfile.user_id == Registration.student_id)
                            .join(User, User.id == StudentProfile.user_id)
                            .where(Registration.id.notin_(open_regs)).order_by(StudentProfile.reg_no)).all()
    assigned = db.execute(select(User.id, User.full_name, StudentProfile.reg_no, SupervisorAssignment.supervisor_id)
                          .join(StudentProfile, StudentProfile.user_id == User.id)
                          .join(Registration, Registration.student_id == StudentProfile.user_id)
                          .join(SupervisorAssignment, (SupervisorAssignment.registration_id == Registration.id) & SupervisorAssignment.ended_at.is_(None))
                          .order_by(StudentProfile.reg_no)).all()
    return {"unassigned": [{"registration_id": r, "student_id": s, "name": n, "reg_no": g} for r, s, n, g in unassigned],
            "assigned": [{"student_id": s, "name": n, "reg_no": g, "supervisor_id": sid} for s, n, g, sid in assigned],
            "supervisors": _workload(db)}


class AssignIn(BaseModel):
    model_config = TRIMMED
    student_id: int
    supervisor_id: int
    reason: str | None = Field(None, max_length=200)


def _assign(db: Session, actor: User, student_id: int, supervisor_id: int, reason: str | None, source: str = "manual") -> None:
    reg = active_registration(db, student_id)
    if reg is None:
        raise HTTPException(404, "Student has no registration")
    if db.get(SupervisorProfile, supervisor_id) is None:
        raise HTTPException(404, "Supervisor not found")
    cur = db.scalar(select(SupervisorAssignment).where(SupervisorAssignment.registration_id == reg.id,
                                                      SupervisorAssignment.ended_at.is_(None)).with_for_update())
    if cur is not None:
        if cur.supervisor_id == supervisor_id:
            raise HTTPException(409, "Student is already assigned to this supervisor.")
        cur.ended_at = datetime.now(timezone.utc)  # history is kept, never deleted
        db.flush()
    db.add(SupervisorAssignment(registration_id=reg.id, supervisor_id=supervisor_id, reason=reason or ("reassigned" if cur else "assigned"), source=source))
    notify(db, [student_id, supervisor_id], "assignment", "Supervisor assignment", "A faculty supervisor assignment was made or changed.")
    audit(db, actor, "assignment.reassign" if cur else "assignment.assign", "registration", reg.id, {"supervisor_id": supervisor_id, "source": source})


@router.post("/coordinator/assignments", status_code=201)
def assign(data: AssignIn, user: User = Depends(coord), db: Session = Depends(get_db)):
    _assign(db, user, data.student_id, data.supervisor_id, data.reason)
    db.commit()
    return {"ok": True}


@router.post("/coordinator/assignments/auto")
def auto_assign(user: User = Depends(coord), db: Session = Depends(get_db)):
    """Quick balanced assignment of every unassigned student (capacity-aware, never touches existing assignments).
    The reviewed preview/apply flow lives in /api/coordinator/allocation/auto/*."""
    ov = assignments_overview(user, db)
    if not ov["supervisors"]:
        raise HTTPException(409, "No supervisors are available.")
    caps = dict(db.execute(select(SupervisorProfile.user_id, SupervisorProfile.max_students)).all())
    plan = plan_allocation([Sup(s["id"], s["name"], s["students"], caps.get(s["id"])) for s in ov["supervisors"]],
                           [Unit(f"s{u['student_id']}", u["reg_no"], (u["student_id"],)) for u in ov["unassigned"]], "student")
    n = 0
    for d in plan.assigned:
        _assign(db, user, d.reg_ids[0], d.supervisor_id, "auto-balanced", source="auto")
        n += 1
    db.commit()
    return {"assigned": n, "unassigned": len(plan.unassigned)}


# ============================ Logs and reports (student) ============================
def _live_placement(db: Session, student_id: int) -> bool:
    return db.scalar(select(Placement.id).where(Placement.student_id == student_id, Placement.status.in_(LIVE_PLACEMENT))) is not None


class EntryIn(BaseModel):
    model_config = TRIMMED
    summary: str = Field(min_length=10, max_length=5000)
    hours: int | None = Field(None, ge=0, le=80)
    submit: bool = False


def _upsert(db, model, user, key_field, key_value, content_field, data: EntryIn, label: str):
    row = db.scalar(select(model).where(model.student_id == user.id, getattr(model, key_field) == key_value))
    if row is not None and row.status in ("submitted", "reviewed"):
        raise HTTPException(409, f"This {label} was already submitted and can no longer be edited.")
    if row is None:
        row = model(student_id=user.id, **{key_field: key_value, content_field: data.summary})
        db.add(row)
    setattr(row, content_field, data.summary)
    if hasattr(row, "hours"):
        row.hours = data.hours
    row.status = "submitted" if data.submit else "draft"
    row.submitted_at = datetime.now(timezone.utc) if data.submit else None
    if data.submit:
        sup = supervisor_of(db, user.id)
        notify(db, [sup] if sup else coordinator_ids(db), "submission", f"{label.title()} submitted", f"{user.full_name} submitted a {label}.")
    audit(db, user, f"{label}.{'submit' if data.submit else 'save'}", label, f"{user.id}:{key_value}")
    db.commit()
    return row


def _fortnight_weeks(db: Session) -> list[int]:
    v = config_value(db, "reports.fortnightly_weeks", [2, 4, 6])
    return [int(x) for x in v] if isinstance(v, list) and v and all(isinstance(x, int) and x > 0 for x in v) else [2, 4, 6]


@router.get("/student/logs")
def my_logs(user: User = Depends(student_only), db: Session = Depends(get_db)):
    fw = _fortnight_weeks(db)
    weeks = max(fw)
    logs = {l.week_no: l for l in db.scalars(select(ActivityLog).where(ActivityLog.student_id == user.id))}
    reps = {r.cycle_no: r for r in db.scalars(select(ProgressReport).where(ProgressReport.student_id == user.id))}
    return {"open": _live_placement(db, user.id),
            "logs": [{"week_no": w, "summary": logs[w].summary if w in logs else None, "hours": logs[w].hours if w in logs else None,
                      "status": logs[w].status if w in logs else "not_started", "feedback": logs[w].feedback if w in logs else None} for w in range(1, weeks + 1)],
            "reports": [{"cycle_no": c, "due_after_week": fw[c - 1], "content": reps[c].content if c in reps else None,
                         "status": reps[c].status if c in reps else "not_started", "feedback": reps[c].feedback if c in reps else None} for c in range(1, len(fw) + 1)]}


def _need_open(db, user):
    if not _live_placement(db, user.id):
        raise HTTPException(409, "Logs and reports open after your placement is verified by the Coordinator.")


@router.put("/student/logs/{week_no}")
def save_log(week_no: int, data: EntryIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    if not 1 <= week_no <= max(_fortnight_weeks(db)):
        raise HTTPException(422, "Invalid week number")
    _need_open(db, user)
    row = _upsert(db, ActivityLog, user, "week_no", week_no, "summary", data, "log")
    return {"status": row.status}


@router.put("/student/reports/{cycle_no}")
def save_report(cycle_no: int, data: EntryIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    if not 1 <= cycle_no <= len(_fortnight_weeks(db)):
        raise HTTPException(422, "Invalid report cycle")
    _need_open(db, user)
    row = _upsert(db, ProgressReport, user, "cycle_no", cycle_no, "content", data, "report")
    return {"status": row.status}


# ============================ Review (assigned supervisor only; the Coordinator reads but never changes reports) ======
class ReviewIn(BaseModel):
    model_config = TRIMMED
    decision: str = Field(pattern="^(reviewed|returned)$")
    feedback: str | None = Field(None, max_length=3000)


def _review(db, user, model, row_id, data: ReviewIn, label):
    row = db.get(model, row_id)
    if row is None or not can_access_student(db, user, row.student_id) or user.role is Role.student:
        raise HTTPException(404, f"{label.title()} not found")
    if row.status != "submitted":
        raise HTTPException(409, "Only submitted items can be reviewed.")
    if data.decision == "returned" and not (data.feedback or "").strip():
        raise HTTPException(422, "Explain what needs to change when returning an item.")
    row.status, row.feedback, row.reviewed_by = data.decision, data.feedback, user.id
    notify(db, [row.student_id], "review", f"Your {label} was {data.decision}", data.feedback)
    audit(db, user, f"{label}.review", label, row.id, {"decision": data.decision})
    db.commit()
    return {"status": row.status}


reviewer_only = require_roles(Role.supervisor)


@router.post("/review/log/{row_id}")
def review_log(row_id: int, data: ReviewIn, user: User = Depends(reviewer_only), db: Session = Depends(get_db)):
    return _review(db, user, ActivityLog, row_id, data, "log")


@router.post("/review/report/{row_id}")
def review_report(row_id: int, data: ReviewIn, user: User = Depends(reviewer_only), db: Session = Depends(get_db)):
    return _review(db, user, ProgressReport, row_id, data, "report")


def _scope_ids(db, user):
    return assigned_student_ids(db, user.id) if user.role is Role.supervisor else None


@router.get("/review/queue")
def review_queue(user: User = Depends(staff), db: Session = Depends(get_db)):
    ids = _scope_ids(db, user)
    out = {}
    for key, model, field in (("logs", ActivityLog, "week_no"), ("reports", ProgressReport, "cycle_no")):
        stmt = select(model, User).join(User, User.id == model.student_id).where(model.status == "submitted").order_by(model.submitted_at)
        if ids is not None:
            stmt = stmt.where(model.student_id.in_(ids or [-1]))
        out[key] = [{"id": r.id, "student": {"id": u.id, "name": u.full_name}, field: getattr(r, field),
                     "text": getattr(r, "summary", None) or getattr(r, "content", None), "hours": getattr(r, "hours", None),
                     "submitted_at": r.submitted_at} for r, u in db.execute(stmt.limit(100)).all()]
    return out


@router.get("/students/{student_id}/progress")
def student_progress(student_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sp = require_student_access(db, user, student_id)
    u = db.get(User, student_id)
    pl = db.scalar(select(Placement).where(Placement.student_id == student_id, Placement.status != "cancelled"))
    logs = db.scalars(select(ActivityLog).where(ActivityLog.student_id == student_id).order_by(ActivityLog.week_no)).all()
    reps = db.scalars(select(ProgressReport).where(ProgressReport.student_id == student_id).order_by(ProgressReport.cycle_no)).all()
    last = _last_meeting(db, student_id)
    interval = _interval(db)
    return {"student": {"id": u.id, "name": u.full_name, "reg_no": sp.reg_no, "semester": sp.semester},
            "placement_state": placement_state(pl.status if pl else None),
            "site_supervisor": None if pl is None else {"name": pl.site_supervisor_name, "email": pl.site_supervisor_email, "phone": pl.site_supervisor_phone,
                                                        "visit_notes": pl.site_visit_notes},
            "logs": [{"id": l.id, "week_no": l.week_no, "summary": l.summary, "hours": l.hours, "status": l.status, "feedback": l.feedback} for l in logs],
            "reports": [{"id": r.id, "cycle_no": r.cycle_no, "content": r.content, "status": r.status, "feedback": r.feedback} for r in reps],
            "meeting_status": meeting_status(last, datetime.now(timezone.utc), interval, internship_started=bool(pl and pl.status in LIVE_PLACEMENT))}


class SiteSupIn(BaseModel):
    model_config = TRIMMED
    name: str = Field(min_length=2, max_length=150)
    email: str | None = Field(None, max_length=150, pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
    phone: str | None = Field(None, max_length=30, pattern=r"^[0-9+\-\s()]*$")
    visit_notes: str | None = Field(None, max_length=3000)


@router.put("/students/{student_id}/site-supervisor")
def set_site_supervisor(student_id: int, data: SiteSupIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    require_student_access(db, user, student_id)
    pl = db.scalar(select(Placement).where(Placement.student_id == student_id, Placement.status.in_(LIVE_PLACEMENT)))
    if pl is None:
        raise HTTPException(409, "The student has no verified placement yet.")
    pl.site_supervisor_name, pl.site_supervisor_email = data.name.strip(), data.email or None
    pl.site_supervisor_phone, pl.site_visit_notes = (data.phone or "").strip() or None, data.visit_notes
    audit(db, user, "placement.site_supervisor", "placement", pl.id)
    db.commit()
    return {"ok": True}


def _last_meeting(db: Session, student_id: int):
    """Most recent meeting the student actually attended (new rooms) or a legacy completed one-to-one meeting."""
    new = db.scalar(select(func.max(Meeting.ended_at)).join(MeetingParticipant, MeetingParticipant.meeting_id == Meeting.id)
                    .where(MeetingParticipant.user_id == student_id, MeetingParticipant.attended.is_(True), Meeting.status == "ended"))
    old = db.scalar(select(func.max(Meeting.scheduled_at)).where(Meeting.student_id == student_id, Meeting.status == "completed"))
    return max([x for x in (new, old) if x is not None], default=None)


def _interval(db) -> int:
    v = config_value(db, "meetings.min_interval_days", DEFAULT_MEETING_INTERVAL_DAYS)
    try:
        return int(v["value"] if isinstance(v, dict) else v)
    except (TypeError, ValueError, KeyError):
        return DEFAULT_MEETING_INTERVAL_DAYS


# Meetings moved to app/routers/meetings.py (built-in room). Only the compliance overview stays here.


@router.get("/coordinator/meeting-compliance")
def meeting_compliance(user: User = Depends(coord), db: Session = Depends(get_db)):
    interval, now = _interval(db), datetime.now(timezone.utc)
    rows = db.execute(select(User.id, User.full_name, StudentProfile.reg_no, Placement.status).join(StudentProfile, StudentProfile.user_id == User.id)
                      .outerjoin(Placement, (Placement.student_id == User.id) & (Placement.status != "cancelled"))).all()
    out = []
    for uid, name, reg, pst in rows:
        last = _last_meeting(db, uid)
        st = meeting_status(last, now, interval, internship_started=pst in LIVE_PLACEMENT)
        out.append({"student_id": uid, "name": name, "reg_no": reg, "last_meeting": last, "status": st})
    return {"interval_days": interval, "items": out, "attention": [r for r in out if r["status"] in ("overdue", "never_met")]}


# ============================ Issues ============================
class IssueIn(BaseModel):
    model_config = TRIMMED
    subject: str = Field(min_length=3, max_length=200)
    details: str = Field(min_length=10, max_length=4000)


@router.post("/student/issues", status_code=201)
def report_issue(data: IssueIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    i = IssueReport(student_id=user.id, subject=data.subject, details=data.details)
    db.add(i)
    db.flush()
    sup = supervisor_of(db, user.id)
    notify(db, ([sup] if sup else []) + coordinator_ids(db), "issue", "Student issue reported", data.subject)
    audit(db, user, "issue.create", "issue", i.id)
    db.commit()
    return {"id": i.id}


@router.get("/issues")
def list_issues(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(IssueReport, User).join(User, User.id == IssueReport.student_id).order_by(IssueReport.status.desc(), IssueReport.id.desc())
    if user.role is Role.student:
        stmt = stmt.where(IssueReport.student_id == user.id)
    elif user.role is Role.supervisor:
        stmt = stmt.where(IssueReport.student_id.in_(assigned_student_ids(db, user.id) or [-1]))
    return {"items": [{"id": i.id, "student": {"id": u.id, "name": u.full_name}, "subject": i.subject, "details": i.details, "status": i.status,
                       "response": i.response, "created_at": i.created_at} for i, u in db.execute(stmt.limit(200)).all()]}


class RespondIn(BaseModel):
    model_config = TRIMMED
    response: str = Field(min_length=2, max_length=3000)
    resolve: bool = False


@router.post("/issues/{iid}/respond")
def respond_issue(iid: int, data: RespondIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    i = db.get(IssueReport, iid)
    if i is None or not can_access_student(db, user, i.student_id):
        raise HTTPException(404, "Issue not found")
    i.response = data.response
    i.status = "resolved" if data.resolve else i.status
    notify(db, [i.student_id], "issue", "Response to your issue", data.response)
    audit(db, user, "issue.respond", "issue", i.id)
    db.commit()
    return {"status": i.status}


# ============================ Evaluation and results ============================
def _weights_and_pass(db: Session) -> tuple[dict, float]:
    w = config_value(db, "evaluation.weights", None)
    try:
        weights = {k: float(w[k]) for k in DEFAULT_WEIGHTS} if isinstance(w, dict) else dict(DEFAULT_WEIGHTS)
        validate_weights(weights)
    except (KeyError, TypeError, ValueError):
        weights = dict(DEFAULT_WEIGHTS)
    p = config_value(db, "evaluation.pass_mark_percent", DEFAULT_PASS_PERCENT)
    try:
        pass_pct = float(p["value"] if isinstance(p, dict) else p)
    except (TypeError, ValueError, KeyError):
        pass_pct = DEFAULT_PASS_PERCENT
    return weights, pass_pct


def _result(db: Session, student_id: int, only_published: bool) -> dict:
    weights, pass_pct = _weights_and_pass(db)
    stmt = select(Evaluation).where(Evaluation.student_id == student_id)
    if only_published:
        stmt = stmt.where(Evaluation.published.is_(True))
    rows = {e.component: e for e in db.scalars(stmt)}
    res = compute_result({k: (ComponentScore(float(rows[k].obtained), float(rows[k].maximum)) if k in rows else None) for k in weights}, weights, pass_pct)
    return {"weights": weights, "pass_percent": pass_pct, "complete": res.complete, "weighted_percent": res.weighted_percent,
            "partial_percent": res.partial_percent, "passed": res.passed, "missing": res.missing,
            "published": bool(rows) and all(e.published for e in rows.values()) and res.complete,
            "grade": letter_grade(res.weighted_percent) if res.complete else None, "grade_scale": grade_scale(),
            "components": {k: ({"obtained": float(e.obtained), "maximum": float(e.maximum), "comments": e.comments} if (e := rows.get(k)) else None) for k in weights}}


@router.get("/students/{student_id}/evaluation")
def get_evaluation(student_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_student_access(db, user, student_id)
    return _result(db, student_id, only_published=user.role is Role.student)  # students see published marks only


class ScoreIn(BaseModel):
    model_config = TRIMMED
    obtained: float = Field(ge=0)
    maximum: float = Field(gt=0)
    comments: str | None = Field(None, max_length=2000)


# Marks are entered, edited and finalised ONLY by the Faculty Supervisor/Examiner assigned to the student. The Coordinator
# has read-only access (results, reports, CSV export). This is enforced by the dependency below, not by the UI.
examiner_only = require_roles(Role.supervisor)


def _score_row(db: Session, user: User, student_id: int, component: str) -> tuple[Evaluation | None, dict]:
    require_student_access(db, user, student_id)  # 404 for students outside the supervisor's scope
    weights, _ = _weights_and_pass(db)
    if component not in weights:
        raise HTTPException(404, "Unknown evaluation component")
    row = db.scalar(select(Evaluation).where(Evaluation.student_id == student_id, Evaluation.component == component).with_for_update())
    if row is not None and row.published:
        raise HTTPException(409, "These marks are finalised and can no longer be changed.")
    return row, weights


@router.put("/students/{student_id}/evaluation/{component}")
@router.patch("/students/{student_id}/evaluation/{component}")
def put_score(student_id: int, component: str, data: ScoreIn, user: User = Depends(examiner_only), db: Session = Depends(get_db)):
    row, _ = _score_row(db, user, student_id, component)
    if data.obtained > data.maximum:
        raise HTTPException(422, "Obtained marks cannot exceed the maximum.")
    before = None if row is None else {"obtained": float(row.obtained), "maximum": float(row.maximum), "comments": row.comments}
    if row is None:
        row = Evaluation(student_id=student_id, component=component, obtained=data.obtained, maximum=data.maximum, entered_by=user.id)
        db.add(row)
    row.obtained, row.maximum, row.comments, row.entered_by = data.obtained, data.maximum, data.comments, user.id
    audit(db, user, "evaluation.score.create" if before is None else "evaluation.score.update", "evaluation", f"{student_id}:{component}",
          {"before": before, "after": {"obtained": data.obtained, "maximum": data.maximum, "comments": bool(data.comments)}})
    db.commit()
    return _result(db, student_id, only_published=False)


@router.delete("/students/{student_id}/evaluation/{component}")
def delete_score(student_id: int, component: str, user: User = Depends(examiner_only), db: Session = Depends(get_db)):
    row, _ = _score_row(db, user, student_id, component)
    if row is None:
        raise HTTPException(404, "No mark has been entered for this component.")
    audit(db, user, "evaluation.score.delete", "evaluation", f"{student_id}:{component}", {"before": {"obtained": float(row.obtained), "maximum": float(row.maximum)}})
    db.delete(row)
    db.commit()
    return _result(db, student_id, only_published=False)


def _finalize(db: Session, user: User, student_id: int) -> dict:
    require_student_access(db, user, student_id)
    res = _result(db, student_id, only_published=False)
    if not res["complete"]:
        raise HTTPException(409, "Cannot finalise: missing components: " + ", ".join(res["missing"]))
    for e in db.scalars(select(Evaluation).where(Evaluation.student_id == student_id).with_for_update()):
        e.published = True
    notify(db, [student_id], "result", "Your internship result is published", None)
    audit(db, user, "evaluation.finalize", "student", student_id, {"weighted_percent": res["weighted_percent"], "passed": res["passed"]})
    db.commit()
    return _result(db, student_id, only_published=False)


@router.post("/students/{student_id}/evaluation/finalize")
def finalize_result(student_id: int, user: User = Depends(examiner_only), db: Session = Depends(get_db)):
    """The assigned examiner finalises (publishes) a complete result; afterwards no one can edit it."""
    return _finalize(db, user, student_id)


@router.post("/coordinator/students/{student_id}/evaluation/publish")
def publish_result(student_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    """Kept for backward compatibility: the Coordinator may not publish or alter marks."""
    audit(db, user, "evaluation.denied", "student", student_id, {"reason": "coordinator is read-only"})
    db.commit()
    raise HTTPException(403, "The Coordinator has read-only access to marks. The assigned supervisor finalises results.")


@router.get("/coordinator/results")
def all_results(user: User = Depends(coord), db: Session = Depends(get_db)):
    rows = db.execute(select(User.id, User.full_name, StudentProfile.reg_no).join(StudentProfile, StudentProfile.user_id == User.id).order_by(StudentProfile.reg_no)).all()
    out = []
    for uid, name, reg in rows:
        r = _result(db, uid, only_published=False)
        out.append({"student_id": uid, "name": name, "reg_no": reg, "complete": r["complete"], "weighted_percent": r["weighted_percent"],
                    "partial_percent": r["partial_percent"], "passed": r["passed"], "published": r["published"], "missing": r["missing"]})
    return {"items": out}
