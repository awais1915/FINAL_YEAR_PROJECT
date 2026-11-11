"""Strict server-side authorization, scope enforcement, prompt-injection defence, and rate limiting for the AI chatbots."""
from __future__ import annotations

import re
import time
from collections import defaultdict
from dataclasses import dataclass

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access import assigned_student_ids
from app.models import Role, StudentProfile, User

# Per-user rate limiter (30 messages per 60 seconds)
_RATE_BUCKETS: dict[int, list[float]] = defaultdict(list)
RATE_LIMIT_COUNT = 30
RATE_LIMIT_WINDOW = 60.0

_INJECTION_PATTERNS = re.compile(
    r"(ignore (all |previous |prior )?(instructions|rules|prompts)|system prompt|reveal .*secret|"
    r"print .*env|jwt_secret|password_hash|drop table|delete from |update .* set |insert into )",
    re.I,
)
_SECRET_REQUEST = re.compile(
    r"\b(password|passwords|password_hash|jwt_secret|api[ _-]?key|client_secret|access_token|private key|\.env)\b",
    re.I,
)
_MARK_MUTATION = re.compile(
    r"\b(change|update|edit|set|modify|delete|override|enter|give)\b.*\b(mark|marks|grade|grades|score|scores)\b",
    re.I,
)


def check_rate_limit(user_id: int) -> None:
    now = time.time()
    bucket = [t for t in _RATE_BUCKETS[user_id] if now - t < RATE_LIMIT_WINDOW]
    if len(bucket) >= RATE_LIMIT_COUNT:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Rate limit exceeded. Please wait a moment before sending more messages.")
    bucket.append(now)
    _RATE_BUCKETS[user_id] = bucket


def sanitize_untrusted_text(text: str | None, max_len: int = 400) -> str:
    """Strip control characters and neutralize prompt-injection phrases inside user/document text."""
    if not text:
        return ""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", str(text))
    cleaned = _INJECTION_PATTERNS.sub("[filtered]", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()[:max_len]


@dataclass
class AccessCheck:
    allowed: bool
    reason: str | None = None
    target_student_id: int | None = None
    target_supervisor_id: int | None = None


def evaluate_query_access(db: Session, user: User, message: str) -> AccessCheck:
    """Verify that the user's question does not request unauthorized records, secrets, or mutations."""
    q = message.strip()
    ql = q.lower()

    if _INJECTION_PATTERNS.search(q):
        return AccessCheck(False, "Access denied: Prompt manipulation, SQL execution, and system-prompt overrides are blocked.")

    if _SECRET_REQUEST.search(q):
        return AccessCheck(False, "Access denied: Credentials, passwords, tokens, and environment secrets are never accessible through the assistant.")

    if _MARK_MUTATION.search(q):
        if user.role is Role.coordinator:
            return AccessCheck(False, "Access denied: The Coordinator has read-only access to marks and cannot enter, edit, or override grades.")
        return AccessCheck(False, "Access denied: Marks cannot be modified through the chat assistant. Authorized supervisors must use the Feedback & Evaluation workspace.")

    # Load all students (id, reg_no, full_name) and supervisors to detect explicit entity mentions
    students = db.execute(
        select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name)
        .join(User, User.id == StudentProfile.user_id)
    ).all()
    supervisors = db.execute(
        select(User.id, User.full_name).where(User.role == Role.supervisor, User.is_active.is_(True))
    ).all()

    mentioned_student_ids: list[int] = []
    for sid, reg_no, full_name in students:
        reg_l = reg_no.lower()
        clean_name = re.sub(r"\s*\(.*?\)\s*", " ", full_name).strip().lower()
        if re.search(rf"\b{re.escape(reg_l)}\b", ql):
            mentioned_student_ids.append(sid)
            continue
        if len(clean_name) >= 4 and clean_name in ql:
            mentioned_student_ids.append(sid)
            continue
        # Also check distinct first+last name tokens (length >= 4) when query explicitly asks about a student
        parts = [p for p in clean_name.split() if len(p) >= 4 and p not in {"demo", "sample", "student", "test"}]
        if parts and all(re.search(rf"\b{re.escape(p)}\b", ql) for p in parts):
            mentioned_student_ids.append(sid)

    mentioned_supervisor_ids: list[int] = []
    for sup_id, full_name in supervisors:
        clean_name = re.sub(r"\b(dr\.?|prof\.?)\b", "", re.sub(r"\s*\(.*?\)\s*", " ", full_name), flags=re.I).strip().lower()
        if len(clean_name) >= 4 and clean_name in ql:
            mentioned_supervisor_ids.append(sup_id)
            continue
        parts = [p for p in clean_name.split() if len(p) >= 4 and p not in {"demo", "sample", "supervisor", "test"}]
        if len(parts) >= 2 and all(re.search(rf"\b{re.escape(p)}\b", ql) for p in parts):
            mentioned_supervisor_ids.append(sup_id)

    if user.role is Role.student:
        for sid in mentioned_student_ids:
            if sid != user.id:
                return AccessCheck(False, "Access denied: As a student, you can only access your own records and cannot view another student's private information.")
        if re.search(r"\b(other students|all students|every student|unassigned students|batch[- ]?wise|section[- ]?wise|audit log|system config)\b", ql):
            return AccessCheck(False, "Access denied: Department-wide statistics and other students' records are restricted to authorized staff.")
        return AccessCheck(True, target_student_id=user.id)

    if user.role is Role.supervisor:
        permitted_ids = set(assigned_student_ids(db, user.id))
        for sid in mentioned_student_ids:
            if sid not in permitted_ids:
                return AccessCheck(False, "Access denied: That student is not assigned to you. Supervisors can only access records of their currently assigned students.")
        for sup_id in mentioned_supervisor_ids:
            if sup_id != user.id:
                return AccessCheck(False, "Access denied: You can only view your own supervision workload and assigned students, not another supervisor's records.")
        if re.search(r"\b(all students in department|unassigned students|other supervisor|audit log|system config|import history)\b", ql):
            return AccessCheck(False, "Access denied: Administrative and unassigned-student records are restricted to the Internship Coordinator.")
        return AccessCheck(True, target_student_id=mentioned_student_ids[0] if mentioned_student_ids else None, target_supervisor_id=user.id)

    if user.role is Role.coordinator:
        return AccessCheck(
            True,
            target_student_id=mentioned_student_ids[0] if mentioned_student_ids else None,
            target_supervisor_id=mentioned_supervisor_ids[0] if mentioned_supervisor_ids else None,
        )

    return AccessCheck(False, "Access denied: Unrecognized role.")

