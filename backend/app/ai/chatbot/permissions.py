"""Strict server-side authorization, scope enforcement, prompt-injection defence, and rate limiting for the AI chatbots."""
from __future__ import annotations

import re
import time
from collections import defaultdict

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access import assigned_student_ids
from app.ai.chatbot.policy import AccessCheck, decide_access, sanitize_untrusted_text  # noqa: F401  (re-exported for the rest of the package)
from app.models import Role, StudentProfile, User

# Per-user rate limiter (30 messages per 60 seconds)
_RATE_BUCKETS: dict[int, list[float]] = defaultdict(list)
RATE_LIMIT_COUNT = 30
RATE_LIMIT_WINDOW = 60.0



def check_rate_limit(user_id: int) -> None:
    now = time.time()
    bucket = [t for t in _RATE_BUCKETS[user_id] if now - t < RATE_LIMIT_WINDOW]
    if len(bucket) >= RATE_LIMIT_COUNT:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Rate limit exceeded. Please wait a moment before sending more messages.")
    bucket.append(now)
    _RATE_BUCKETS[user_id] = bucket


def evaluate_query_access(db: Session, user: User, message: str) -> AccessCheck:
    """Find which students/supervisors the message names, then apply the pure policy (policy.decide_access)."""
    ql = message.strip().lower()
    students = db.execute(select(StudentProfile.user_id, StudentProfile.reg_no, User.full_name).join(User, User.id == StudentProfile.user_id)).all()
    supervisors = db.execute(select(User.id, User.full_name).where(User.role == Role.supervisor, User.is_active.is_(True))).all()

    mentioned_students: list[int] = []
    for sid, reg_no, full_name in students:
        clean_name = re.sub(r"\s*\(.*?\)\s*", " ", full_name).strip().lower()
        if re.search(rf"\b{re.escape(reg_no.lower())}\b", ql):
            mentioned_students.append(sid)
            continue
        if len(clean_name) >= 4 and clean_name in ql:
            mentioned_students.append(sid)
            continue
        parts = [p for p in clean_name.split() if len(p) >= 4 and p not in {"demo", "sample", "student", "test"}]
        if parts and all(re.search(rf"\b{re.escape(p)}\b", ql) for p in parts):
            mentioned_students.append(sid)

    mentioned_supervisors: list[int] = []
    for sup_id, full_name in supervisors:
        clean_name = re.sub(r"\b(dr\.?|prof\.?)\b", "", re.sub(r"\s*\(.*?\)\s*", " ", full_name), flags=re.I).strip().lower()
        if len(clean_name) >= 4 and clean_name in ql:
            mentioned_supervisors.append(sup_id)
            continue
        parts = [p for p in clean_name.split() if len(p) >= 4 and p not in {"demo", "sample", "supervisor", "test"}]
        if len(parts) >= 2 and all(re.search(rf"\b{re.escape(p)}\b", ql) for p in parts):
            mentioned_supervisors.append(sup_id)

    permitted = set(assigned_student_ids(db, user.id)) if user.role is Role.supervisor else None
    return decide_access(user.role.value, user.id, message, mentioned_students, mentioned_supervisors, permitted)
