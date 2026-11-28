"""Database-grounded response generator for the three role-specific AI chatbots.

Builds the grounded answer (markdown + cards) directly from permitted database records. No AI model is involved here:
the AI provider layer (providers/) may rewrite or extend this answer, and when no model is available the user is told so.
"""
from __future__ import annotations

import re

from app.models import Role



def _format_student_card(s: dict) -> str:
    sup = s.get("supervisor")
    sup_str = f"{sup['name']} ({sup.get('designation') or 'Faculty'}, {sup['email']})" if sup else "Not assigned"
    cv = s.get("cv")
    cv_str = (
        f"{cv['filename']} (v{cv['version']}, {'confirmed' if cv['confirmed'] else 'pending review'}) — Skills: {', '.join(cv['skills']) or 'none listed'}"
        if cv
        else "No CV uploaded"
    )
    ev = s.get("evaluation") or {}
    if ev.get("complete") and ev.get("weighted_percent") is not None:
        grade_str = f"{ev['weighted_percent']}% ({'PASSED' if ev.get('passed') else 'FAILED'}, {'published' if ev.get('published') else 'draft'})"
    elif ev.get("components") and any(ev["components"].values()):
        grade_str = f"Incomplete ({ev.get('partial_percent', 0)}% earned so far; missing: {', '.join(ev.get('missing') or [])})"
    else:
        grade_str = "No published/recorded marks yet"

    lines = [
        f"**Student Details — {s.get('name')} ({s.get('reg_no')})**",
        f"- **Email:** {s.get('email')} | **Department:** {s.get('department')} | **Semester:** {s.get('semester') or '—'} | **CGPA:** {s.get('cgpa') if s.get('cgpa') is not None else '—'}",
        f"- **Session / Batch / Section:** {s.get('session') or '—'} · Batch: {s.get('batch') or 'Unassigned'} · Section: {s.get('section') or 'Unsectioned'}",
        f"- **Registration & Placement State:** Stage `{s.get('registration_stage')}` · Placement `{s.get('placement_state')}`",
        f"- **Assigned Supervisor:** {sup_str}",
        f"- **CV & Skills:** {cv_str}",
        f"- **Applications ({len(s.get('applications') or [])}):** "
        + (", ".join(f"{a['title']} at {a['organisation']} ({a['status']})" for a in (s.get("applications") or [])[:5]) or "None"),
        f"- **Activity Logs / Progress Reports:** {len(s.get('logs') or [])} log(s), {len(s.get('reports') or [])} report(s)",
        f"- **Evaluation / Grades:** {grade_str}",
    ]
    return "\n".join(lines)


def _generate_student_reply(intent: str, ctx: dict) -> str:
    s = ctx.get("student") or {}
    if not s:
        return "Your student profile could not be loaded."

    if intent == "profile_cv":
        cv = s.get("cv")
        skills = ", ".join(cv["skills"]) if cv and cv.get("skills") else "None extracted yet"
        cv_status = f"{cv['filename']} (v{cv['version']}, {'confirmed' if cv['confirmed'] else 'awaiting confirmation'})" if cv else "No CV uploaded"
        return (
            f"**Your Profile & CV ({s['name']} · {s['reg_no']})**\n"
            f"- **Department:** {s.get('department')} · **Semester:** {s.get('semester') or '—'} · **CGPA:** {s.get('cgpa') if s.get('cgpa') is not None else '—'}\n"
            f"- **Batch / Section:** {s.get('batch') or 'Not assigned'} / {s.get('section') or 'Not assigned'}\n"
            f"- **CV Status:** {cv_status}\n"
            f"- **Skills:** {skills}"
        )

    if intent == "opportunities":
        matches = ctx.get("matches") or []
        if not matches:
            return "There are currently no published internship opportunities matching your profile, or you have not confirmed your CV skills yet."
        lines = ["**Top Published Opportunities & AI Match Explanations:**"]
        for m in matches:
            matched = ", ".join(m.get("matching_skills") or []) or "none"
            missing = ", ".join(m.get("missing_required") or [])
            lines.append(
                f"- **{m['title']}** at **{m['organisation']}** ({m['work_mode']}) — Relevance Score: **{m['score']}%** "
                f"(Matching skills: {matched}" + (f"; Missing required: {missing})" if missing else ")")
            )
        return "\n".join(lines)

    if intent == "applications_placement":
        apps = s.get("applications") or []
        offers = s.get("offers") or []
        app_lines = ", ".join(f"{a['title']} at {a['organisation']} (`{a['status']}`)" for a in apps) or "No internal applications submitted yet."
        offer_lines = ", ".join(f"{o['role']} at {o['organisation']} (decision: `{o['decision']}`, review: `{o['review_status']}`)" for o in offers) or "No offers recorded."
        return (
            f"**Your Applications & Placement Status**\n"
            f"- **Placement State:** `{s.get('placement_state')}` (Registration stage: `{s.get('registration_stage')}`)\n"
            f"- **Applications ({len(apps)}):** {app_lines}\n"
            f"- **Offers ({len(offers)}):** {offer_lines}"
        )

    if intent == "supervisors":
        sup = s.get("supervisor")
        if not sup:
            return "You do not have an assigned faculty supervisor yet."
        return f"**Your Assigned Faculty Supervisor:** {sup['name']} ({sup.get('designation') or 'Faculty'}) — Email: {sup['email']}"

    if intent == "logs_reports_workflows":
        logs = s.get("logs") or []
        reps = s.get("reports") or []
        l_txt = ", ".join(f"Week {l['week']}: `{l['status']}` ({l.get('hours') or 0}h)" for l in logs) or "No weekly logs recorded yet."
        r_txt = ", ".join(f"Cycle {r['cycle']}: `{r['status']}`" for r in reps) or "No progress reports recorded yet."
        return f"**Your Activity Logs & Progress Reports**\n- **Weekly Logs:** {l_txt}\n- **Progress Reports:** {r_txt}"

    if intent == "meetings_deadlines":
        cal = s.get("calendar") or {}
        meetings = s.get("meetings") or []
        m_txt = ", ".join(f"{m['title']} on {m['scheduled_at'][:16].replace('T', ' ')} (`{m['status']}`)" for m in meetings) or "No meetings scheduled."
        rep_due = cal.get("report_due") or {}
        due_txt = ", ".join(f"Report {k}: {v}" for k, v in rep_due.items()) if isinstance(rep_due, dict) else "See academic calendar"
        return (
            f"**Your Meetings & Session Deadlines ({s.get('session') or 'Active Session'})**\n"
            f"- **Meetings:** {m_txt}\n"
            f"- **Offer Letter Due:** {cal.get('offer_letter_due') or '—'} | **Final Review:** {cal.get('final_review') or '—'}\n"
            f"- **Report Deadlines:** {due_txt}"
        )

    if intent == "evaluation_grades":
        ev = s.get("evaluation") or {}
        comps = {k: v for k, v in (ev.get("components") or {}).items() if v is not None}
        if not comps:
            return "Your evaluation marks have not been published yet. Marks become visible once your supervisor finalises them."
        comp_txt = ", ".join(f"{k}: {v['obtained']}/{v['maximum']}" for k, v in comps.items())
        return (
            f"**Your Published Evaluation Result**\n"
            f"- **Components:** {comp_txt}\n"
            f"- **Weighted Total:** {ev.get('weighted_percent')}% (Pass mark: {ev.get('pass_percent')}%) — "
            f"**Status:** {'PASSED' if ev.get('passed') else 'FAILED' if ev.get('passed') is False else 'In progress'}"
        )

    if intent == "resources_announcements":
        docs = ctx.get("docs") or {}
        anns = ", ".join(a["title"] for a in (docs.get("announcements") or [])) or "No announcements."
        res = ", ".join(f"{r['title']} ({r['category']})" for r in (docs.get("resources") or [])) or "No resources uploaded."
        return f"**Announcements & Learning Resources**\n- **Recent Announcements:** {anns}\n- **Available Resources:** {res}"

    return _format_student_card(s)


def _generate_supervisor_reply(intent: str, ctx: dict) -> str:
    if intent == "student_detail" and ctx.get("target_student"):
        return _format_student_card(ctx["target_student"])

    sup = ctx.get("supervisor") or {}
    students = ctx.get("assigned_students") or []
    p_logs = ctx.get("pending_logs") or []
    p_reps = ctx.get("pending_reports") or []
    meetings = ctx.get("upcoming_meetings") or []
    issues = ctx.get("open_issues") or []
    evals = ctx.get("evaluations") or []

    if intent == "logs_reports_workflows":
        l_str = ", ".join(f"{l['student']} ({l['reg_no']}) Week {l['week']}" for l in p_logs) or "None"
        r_str = ", ".join(f"{r['student']} ({r['reg_no']}) Cycle {r['cycle']}" for r in p_reps) or "None"
        i_str = ", ".join(f"{i['student']}: {i['subject']}" for i in issues) or "None"
        return (
            f"**Pending Reviews & Student Alerts**\n"
            f"- **Submitted Logs Awaiting Review ({len(p_logs)}):** {l_str}\n"
            f"- **Submitted Reports Awaiting Review ({len(p_reps)}):** {r_str}\n"
            f"- **Open Student Issues ({len(issues)}):** {i_str}"
        )

    if intent == "meetings_deadlines":
        m_str = ", ".join(f"{m['title']} with {m['student']} at {m['at'][:16].replace('T', ' ')}" for m in meetings) or "No upcoming scheduled meetings."
        return f"**Upcoming Supervision Meetings ({len(meetings)}):**\n- {m_str}"

    if intent == "evaluation_grades":
        if not evals:
            return "You have no assigned students to evaluate."
        lines = ["**Evaluation Status for Your Assigned Students:**"]
        for e in evals:
            status = (
                f"{e['weighted_percent']}% ({'Finalised' if e['published'] else 'Complete, unfinalised'})"
                if e["complete"]
                else f"Incomplete ({e['partial_percent']}% so far; missing: {', '.join(e['missing'])})"
            )
            lines.append(f"- **{e['name']} ({e['reg_no']}):** {status}")
        return "\n".join(lines)

    s_list = ", ".join(f"{s['name']} ({s['reg_no']}, `{s['stage']}`)" for s in students) or "None"
    return (
        f"**Supervisor Summary — {sup.get('name')}**\n"
        f"- **Assigned Students ({sup.get('assigned_count', 0)}"
        + (f" / max {sup['max_students']}" if sup.get("max_students") else "")
        + f"):** {s_list}\n"
        f"- **Pending Reviews:** {len(p_logs)} activity log(s), {len(p_reps)} progress report(s)\n"
        f"- **Upcoming Meetings:** {len(meetings)} | **Open Student Issues:** {len(issues)}"
    )


def _generate_coordinator_reply(intent: str, ctx: dict) -> str:
    if intent == "student_detail" and ctx.get("target_student"):
        return _format_student_card(ctx["target_student"])

    if intent == "supervisor_detail" and ctx.get("target_supervisor"):
        ts = ctx["target_supervisor"]
        cap = f"{ts['assigned_count']} / {ts['max_students']} (remaining: {ts['remaining_capacity']})" if ts.get("max_students") else f"{ts['assigned_count']} (no cap set)"
        stu = ", ".join(f"{s['name']} ({s['reg_no']}, {s.get('section') or 'unsectioned'})" for s in ts.get("students") or []) or "None"
        return (
            f"**Supervisor Details — {ts['name']}**\n"
            f"- **Email:** {ts['email']} | **Department:** {ts.get('department')} | **Designation:** {ts.get('designation') or 'Faculty'}\n"
            f"- **Assigned Load / Capacity:** {cap}\n"
            f"- **Assigned Students ({ts['assigned_count']}):** {stu}"
        )

    batches = ctx.get("batch_counts") or {}
    sections = ctx.get("section_counts") or {}
    b_str = ", ".join(f"{k}: {v}" for k, v in batches.items()) or "None"
    sec_str = ", ".join(f"{k}: {v}" for k, v in sections.items()) or "None"

    if intent == "batches_sections":
        return (
            f"**Batch & Section Statistics**\n"
            f"- **Total Registered Students:** {ctx.get('total_registered', 0)} (Total student profiles: {ctx.get('total_students', 0)})\n"
            f"- **Batch-wise Counts:** {b_str}\n"
            f"- **Section-wise Counts:** {sec_str}"
        )

    if intent == "supervisors":
        sups = ctx.get("supervisors") or []
        unassigned = ctx.get("unassigned_students") or []
        s_lines = ", ".join(
            f"{s['name']}: {s['assigned']}" + (f"/{s['max_students']}" if s.get("max_students") else "")
            for s in sups
        ) or "None"
        u_lines = ", ".join(f"{u['name']} ({u['reg_no']})" for u in unassigned[:10]) or "None"
        return (
            f"**Supervisor Assignments & Workload**\n"
            f"- **Supervisors ({len(sups)}):** {s_lines}\n"
            f"- **Unassigned Students ({ctx.get('unassigned_count', 0)}):** {u_lines}"
        )

    if intent == "evaluation_grades":
        g = ctx.get("grades") or {}
        avg_str = f"{g['average_percent']}%" if g.get("average_percent") is not None else "N/A"
        return (
            f"**Department Evaluation & Grade Summary (Read-Only)**\n"
            f"- **Complete Evaluations:** {g.get('complete', 0)} (Passed: {g.get('passed', 0)}, Failed: {g.get('failed', 0)})\n"
            f"- **Incomplete Evaluations:** {g.get('incomplete', 0)}\n"
            f"- **Average Weighted Score:** {avg_str}"
        )

    if intent in ("applications_placement", "opportunities"):
        pl = ctx.get("placement") or {}
        orgs = ctx.get("organisations") or {}
        opps = ctx.get("opportunities_by_status") or {}
        apps = ctx.get("applications_by_status") or {}
        return (
            f"**Placements, Organisations & Opportunities**\n"
            f"- **Placements:** Placed total: {pl.get('placed_total', 0)} (Pending verification: {pl.get('pending_verification', 0)}, Unplaced: {pl.get('unplaced', 0)})\n"
            f"- **Organisations:** {orgs.get('total', 0)} total ({orgs.get('verified', 0)} verified)\n"
            f"- **Opportunities by Status:** " + (", ".join(f"{k}: {v}" for k, v in opps.items()) or "None") + "\n"
            f"- **Applications by Status:** " + (", ".join(f"{k}: {v}" for k, v in apps.items()) or "None")
        )

    pw = ctx.get("pending_workflows") or {}
    pl = ctx.get("placement") or {}
    return (
        f"**Coordinator Administrative Overview**\n"
        f"- **Total Registered Students:** {ctx.get('total_registered', 0)} (Total profiles: {ctx.get('total_students', 0)})\n"
        f"- **Batch-wise Counts:** {b_str}\n"
        f"- **Section-wise Counts:** {sec_str}\n"
        f"- **Unassigned Students:** {ctx.get('unassigned_count', 0)}\n"
        f"- **Placements:** {pl.get('placed_total', 0)} placed, {pl.get('pending_verification', 0)} awaiting verification\n"
        f"- **Pending Workflows:** {pw.get('applications_to_review', 0)} application(s) to review, "
        f"{pw.get('opportunities_pending_review', 0)} opportunity(ies) pending review, {pw.get('open_issues', 0)} open issue(s)"
    )


# ------------------------------------------------------------------------------------------------------------------
# Card syntax understood by the frontend MarkdownRenderer:  :::info|status|deadline|warning|success Title  ...  :::
# Everything below is built ONLY from the permitted database context passed in (never from model output).
def card(kind: str, title: str, body: str) -> str:
    return f":::{kind} {title}\n{body}\n:::"


_PLACEMENT_LABEL = {"unplaced": "No verified placement yet", "pending_verification": "Offer accepted: waiting for Coordinator verification",
                    "placed": "Placed: verified by the Coordinator", "approved": "Placed: officially approved"}


def _student_next_step(s: dict) -> str | None:
    cv = s.get("cv")
    if not cv:
        return "Upload your CV in **Profile & CV** so the system can match you with internships."
    if not cv.get("confirmed"):
        return "Review and **confirm** the details extracted from your CV in **Profile & CV**. Matching only uses confirmed information."
    if any(o.get("decision") == "pending" and o.get("review_status") != "rejected" for o in (s.get("offers") or [])):
        return "You have an offer waiting. Accept or decline it in **Applications & Offers**."
    state = s.get("placement_state")
    if state == "pending_verification":
        return "Your accepted offer is waiting for Coordinator verification. No action is needed from you right now."
    if state in ("placed", "approved"):
        pending = [l for l in (s.get("logs") or []) if l.get("status") in ("draft", "returned")]
        return f"Complete and submit your weekly log for Week {pending[0]['week']} in **Logs & Reports**." if pending else "Keep your weekly logs and progress reports up to date in **Logs & Reports**."
    if not (s.get("applications") or []):
        return "Browse **Discover Internships** and apply to opportunities that match your skills."
    return "Track your applications in **Applications & Offers**."


def _decorate(role: Role, intent: str, ctx: dict, text: str) -> str:
    extra: list[str] = []
    if role is Role.student:
        s = ctx.get("student") or {}
        if s and intent in ("applications_placement", "overview"):
            extra.append(card("status", "Placement status", _PLACEMENT_LABEL.get(s.get("placement_state"), str(s.get("placement_state")))))
        if s and intent in ("meetings_deadlines", "overview"):
            cal = s.get("calendar") or {}
            lines = [f"- {lbl}: **{cal[k]}**" for k, lbl in (("offer_letter_due", "Offer letter due"), ("final_review", "Final review")) if cal.get(k)]
            rep = cal.get("report_due")
            if isinstance(rep, dict):
                lines += [f"- Report {k}: **{v}**" for k, v in rep.items()]
            if lines:
                extra.append(card("deadline", "Important deadlines", "\n".join(lines)))
        returned = [l for l in (s.get("logs") or []) if l.get("status") == "returned"]
        if returned and intent in ("logs_reports_workflows", "overview"):
            extra.append(card("warning", "Changes requested", "Your supervisor returned: " + ", ".join(f"Week {l['week']}" for l in returned) + ". Please revise and resubmit."))
        step = _student_next_step(s) if s and intent in ("overview", "applications_placement", "profile_cv", "logs_reports_workflows") else None
        if step:
            extra.append(card("info", "Recommended next step", step))
    elif role is Role.supervisor and intent in ("overview", "logs_reports_workflows"):
        p_logs, p_reps = ctx.get("pending_logs") or [], ctx.get("pending_reports") or []
        if p_logs or p_reps:
            extra.append(card("warning", "Reviews waiting", f"{len(p_logs)} activity log(s) and {len(p_reps)} progress report(s) are waiting for your review."))
    elif role is Role.coordinator and intent == "overview":
        pw = ctx.get("pending_workflows") or {}
        items = [f"- {n} {label}" for n, label in ((pw.get("applications_to_review", 0), "application(s) to review"), (pw.get("opportunities_pending_review", 0), "opportunity(ies) pending review"),
                                                  (pw.get("open_issues", 0), "open issue(s)"), (ctx.get("unassigned_count", 0), "student(s) without a supervisor")) if n]
        if items:
            extra.append(card("warning", "Needs attention", "\n".join(items)))
    return text + ("\n\n" + "\n\n".join(extra) if extra else "")


def generate_response(role: Role, intent: str, message: str, context: dict) -> str:
    """Grounded answer built directly from permitted database records (no AI model involved). Markdown with card blocks."""
    if role is Role.student:
        base = _generate_student_reply(intent, context)
    elif role is Role.supervisor:
        base = _generate_supervisor_reply(intent, context)
    else:
        base = _generate_coordinator_reply(intent, context)
    first, _, rest = base.partition("\n")
    m = re.match(r"^\*\*([^*\n]+?)\*\*:?\s*$", first)
    if m:
        base = f"## {m.group(1)}" + ("\n" + rest if rest else "")
    return _decorate(role, intent, context, base)
