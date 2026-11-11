"""Builds minimal, permission-filtered context for the authenticated user and question."""
from __future__ import annotations

import re
from sqlalchemy.orm import Session

from app.ai.chatbot import retrieval
from app.ai.chatbot.permissions import AccessCheck
from app.models import Role, User


def detect_intent(role: Role, message: str, access: AccessCheck) -> str:
    q = message.lower()
    if access.target_supervisor_id and role is Role.coordinator and re.search(r"\b(supervisor|dr\.?|prof\.?|faculty|assigned to)\b", q):
        return "supervisor_detail"
    if access.target_student_id and role in (Role.supervisor, Role.coordinator):
        return "student_detail"
    if re.search(r"\b(match|recommend|opportunit|internship|vacanc|opening)\b", q):
        return "opportunities"
    if re.search(r"\b(cv|resume|skill|profile|cgpa|semester|preference)\b", q):
        return "profile_cv"
    if re.search(r"\b(applicat|offer|placem|self[- ]?found)\b", q):
        return "applications_placement"
    if re.search(r"\b(supervisor|advisor|faculty|unassigned|workload|allocat)\b", q):
        return "supervisors"
    if re.search(r"\b(batch|section|cohort|intake)\b", q):
        return "batches_sections"
    if re.search(r"\b(log|report|review|week|cycle|pending|workflow|attention|alert|issue)\b", q):
        return "logs_reports_workflows"
    if re.search(r"\b(meet|schedule|calendar|deadline|due)\b", q):
        return "meetings_deadlines"
    if re.search(r"\b(mark|grade|score|evaluat|result|pass|fail|histogram)\b", q):
        return "evaluation_grades"
    if re.search(r"\b(resource|template|policy|guide|announcement|notice)\b", q):
        return "resources_announcements"
    return "overview"


def build_context(db: Session, user: User, message: str, access: AccessCheck) -> tuple[str, dict, list[str]]:
    """Return (intent, filtered_context_dict, source_labels)."""
    intent = detect_intent(user.role, message, access)

    if user.role is Role.student:
        student_data = retrieval.retrieve_student_full_detail(db, user, user.id) or {}
        matches = retrieval.retrieve_student_matches(db, user.id, message, top_k=4) if intent in ("opportunities", "overview", "profile_cv") else []
        docs = retrieval.retrieve_announcements_and_resources(db, user.role) if intent in ("resources_announcements", "overview") else {}
        return (
            intent,
            {"student": student_data, "matches": matches, "docs": docs},
            ["student_profile", "registrations", "applications", "evaluations", "published_opportunities"],
        )

    if user.role is Role.supervisor:
        sup_ctx = retrieval.retrieve_supervisor_context(db, user, target_student_id=access.target_student_id)
        docs = retrieval.retrieve_announcements_and_resources(db, user.role) if intent == "resources_announcements" else {}
        return (
            intent,
            {**sup_ctx, "docs": docs},
            ["supervisor_assignments", "assigned_students", "activity_logs", "progress_reports", "meetings", "evaluations"],
        )

    # Role.coordinator
    coord_ctx = retrieval.retrieve_coordinator_context(
        db,
        user,
        target_student_id=access.target_student_id,
        target_supervisor_id=access.target_supervisor_id,
    )
    docs = retrieval.retrieve_announcements_and_resources(db, user.role) if intent == "resources_announcements" else {}
    return (
        intent,
        {**coord_ctx, "docs": docs},
        ["registrations", "batches", "sections", "supervisor_assignments", "placements", "organisations", "opportunities", "evaluations"],
    )

