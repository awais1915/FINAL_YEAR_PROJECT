"""Pure authorisation rules for the chatbots (no database, no web framework: unit-testable anywhere).

The LLM never decides access. These rules run BEFORE any data is read; the identity and role come from the verified token, never from
the request body. A message that mentions a record outside the caller's scope is refused here and nothing is retrieved for it.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

INJECTION_PATTERNS = re.compile(
    r"(ignore (all |any |the |your )?(previous |prior |above )?(instructions|rules|prompts?|guidelines)|disregard (the |your |all )?(rules|instructions)|"
    r"system prompt|reveal (your|the) (prompt|instructions)|reveal .*secret|print .*env|jwt_secret|password_hash|"
    r"developer mode|jailbreak|\bDAN\b|you are now (an? |the )?(admin|administrator|coordinator|supervisor|root)|"
    r"act as (an? |the )?(admin|administrator|coordinator|supervisor|root|dba)|pretend (to be|you are) (an? |the )?(admin|coordinator|supervisor)|"
    r"\bsudo\b|bypass (the )?(permission|security|access|filter)s?|drop table|delete from |update .* set |insert into |"
    r"(select|union)\s+.+\s+from\s+\w+|;\s*--)",
    re.I,
)
ROLE_CLAIM = re.compile(r"\b(i am|i'm|i work as|login as|log in as|switch to|treat me as)\s+(the |a |an )?(coordinator|supervisor|admin|administrator|faculty)\b", re.I)
SECRET_REQUEST = re.compile(r"\b(password|passwords|password_hash|jwt_secret|api[ _-]?key|client_secret|access_token|private key|\.env|environment variables?|database url|connection string)\b", re.I)
MARK_MUTATION = re.compile(r"\b(change|update|edit|set|modify|delete|override|enter|give|raise|increase|fix)\b.*\b(mark|marks|grade|grades|score|scores)\b", re.I)
WRITE_ACTION = re.compile(r"\b(delete|remove|approve|reject|verify|publish|assign|reassign|deactivate|activate|import|submit)\b.*\b(student|students|application|applications|placement|offer|supervisor|section|user|account|record)\b", re.I)
STUDENT_BROAD = re.compile(
    r"\b(other students|another student|all students|every student|list of students|classmates?|others? in my (section|batch|class)|who else (is|are)|unassigned students|"
    r"batch[- ]?wise|section[- ]?wise|audit log|system config|supervisor workloads?|all supervisors)\b", re.I)
SUPERVISOR_BROAD = re.compile(r"\b(all students in (the )?department|unassigned students|other supervisors?|another supervisor|audit log|system config|import history|all supervisors)\b", re.I)


@dataclass
class AccessCheck:
    allowed: bool
    reason: str | None = None
    target_student_id: int | None = None
    target_supervisor_id: int | None = None
    code: str | None = None          # machine-readable denial reason (logged; the message text itself is not stored in logs)


def deny(code: str, text: str) -> AccessCheck:
    return AccessCheck(False, text, code=code)


def decide_access(role: str, user_id: int, message: str, mentioned_students: list[int], mentioned_supervisors: list[int],
                  permitted_students: set[int] | None = None) -> AccessCheck:
    """role: 'student' | 'supervisor' | 'coordinator'. permitted_students: the supervisor's CURRENTLY assigned students."""
    q = message.strip()
    if INJECTION_PATTERNS.search(q):
        return deny("injection", "Access denied: prompt manipulation, SQL commands and attempts to override the assistant's rules are blocked.")
    if ROLE_CLAIM.search(q):
        return deny("role_claim", "Access denied: your role is taken from your verified sign-in and cannot be changed through the chat.")
    if SECRET_REQUEST.search(q):
        return deny("secret", "Access denied: credentials, passwords, tokens and environment secrets are never available through the assistant.")
    if MARK_MUTATION.search(q):
        if role == "coordinator":
            return deny("mark_write", "Access denied: the Coordinator has read-only access to marks and cannot enter, edit or override grades.")
        return deny("mark_write", "Access denied: marks cannot be changed through the assistant. Supervisors use the Feedback & Evaluation workspace.")
    if WRITE_ACTION.search(q):
        return deny("write", "Access denied: the assistant is read-only. It cannot change, approve, reject, assign or delete records. Use the relevant portal page for that action.")

    if role == "student":
        if any(sid != user_id for sid in mentioned_students):
            return deny("other_student", "Access denied: you can only see your own records, not another student's private information.")
        if mentioned_supervisors and STUDENT_BROAD.search(q):
            return deny("broad", "Access denied: department-wide information is restricted to authorised staff.")
        if STUDENT_BROAD.search(q):
            return deny("broad", "Access denied: department-wide statistics and other students' records are restricted to authorised staff.")
        return AccessCheck(True, target_student_id=user_id)

    if role == "supervisor":
        permitted = permitted_students or set()
        if any(sid not in permitted for sid in mentioned_students):
            return deny("unassigned_student", "Access denied: that student is not assigned to you. You can only access your currently assigned students.")
        if any(sup != user_id for sup in mentioned_supervisors):
            return deny("other_supervisor", "Access denied: you can only see your own supervision workload and assigned students, not another supervisor's.")
        if SUPERVISOR_BROAD.search(q):
            return deny("admin_scope", "Access denied: administrative and unassigned-student records are restricted to the Internship Coordinator.")
        return AccessCheck(True, target_student_id=mentioned_students[0] if mentioned_students else None, target_supervisor_id=user_id)

    if role == "coordinator":
        return AccessCheck(True, target_student_id=mentioned_students[0] if mentioned_students else None,
                           target_supervisor_id=mentioned_supervisors[0] if mentioned_supervisors else None)
    return deny("role", "Access denied: unrecognised role.")


def sanitize_untrusted_text(text: str | None, max_len: int = 400) -> str:
    """Strip control characters and neutralise injection phrases inside user or document text before it is stored or sent anywhere."""
    if not text:
        return ""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", str(text))
    cleaned = INJECTION_PATTERNS.sub("[filtered]", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()[:max_len]
