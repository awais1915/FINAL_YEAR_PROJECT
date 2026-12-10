"""Rules for the built-in meeting room. Pure Python: no database, no web framework, fully unit-testable.

Roles in a meeting: the HOST is the organising Faculty Supervisor; PARTICIPANTS are students invited by that supervisor.
The Coordinator has no direct student-meeting module (project rule), so there is no coordinator path here.
"""
from __future__ import annotations

import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

EARLY_START_MINUTES = 15       # host may start this long before the scheduled time
LATE_END_MINUTES = 180         # host may still start up to this long after the scheduled end
MAX_PARTICIPANTS = 50          # sanity cap for one room (one supervisor's section)

MEETING_TRANSITIONS = {
    ("scheduled", "live"), ("scheduled", "cancelled"), ("live", "ended"),
}
PARTICIPANT_STATUSES = {"invited", "waiting", "admitted", "denied", "removed"}
_ROOM_RE = re.compile(r"^m\d{1,9}-[a-f0-9]{12}$")


class MeetingRuleError(ValueError):
    pass


def new_room_name(meeting_id: int) -> str:
    """Unguessable room identifier (the number alone is not enough to address a room)."""
    return f"m{meeting_id}-{secrets.token_hex(6)}"


def valid_room_name(name: str) -> bool:
    return bool(_ROOM_RE.match(name or ""))


def check_transition(current: str, target: str, is_host: bool) -> None:
    if not is_host:
        raise MeetingRuleError("Only the host can change the state of a meeting.")
    if (current, target) not in MEETING_TRANSITIONS:
        raise MeetingRuleError(f"Meeting cannot go from {current} to {target}.")


def can_host_start(now: datetime, scheduled_at: datetime, duration_min: int) -> bool:
    if now.tzinfo is None or scheduled_at.tzinfo is None:
        raise ValueError("datetimes must be timezone-aware")
    return scheduled_at - timedelta(minutes=EARLY_START_MINUTES) <= now <= scheduled_at + timedelta(minutes=duration_min + LATE_END_MINUTES)


@dataclass(frozen=True)
class JoinDecision:
    outcome: str   # "allow" | "wait" | "deny"
    reason: str    # machine-readable
    message: str   # safe, user-facing


def decide_join(*, is_host: bool, is_invited: bool, participant_status: str | None, meeting_status: str, locked: bool,
                waiting_room: bool, still_assigned: bool = True) -> JoinDecision:
    """Server-side join decision. A token is issued ONLY for outcome == 'allow'."""
    if meeting_status == "cancelled":
        return JoinDecision("deny", "cancelled", "This meeting was cancelled.")
    if meeting_status == "ended":
        return JoinDecision("deny", "ended", "This meeting has ended.")
    if is_host:
        return JoinDecision("allow", "host", "Host access.") if meeting_status == "live" else JoinDecision("deny", "not_started", "Start the meeting first.")
    if not is_invited:
        return JoinDecision("deny", "not_invited", "You are not a participant of this meeting.")
    if participant_status == "removed":
        return JoinDecision("deny", "removed", "You were removed from this meeting by the host.")
    if participant_status == "denied":
        return JoinDecision("deny", "denied", "The host declined your request to join.")
    if not still_assigned:
        return JoinDecision("deny", "assignment_changed", "You are no longer assigned to this meeting's host.")
    if meeting_status != "live":
        return JoinDecision("deny", "not_started", "The host has not started the meeting yet.")
    if participant_status == "admitted":
        return JoinDecision("allow", "admitted", "Admitted.")     # re-joins stay allowed, even if the room is locked
    if locked:
        return JoinDecision("deny", "locked", "The host has locked this meeting.")
    if waiting_room:
        return JoinDecision("wait", "waiting_room", "Waiting for the host to let you in.")
    return JoinDecision("allow", "open", "Joined.")


def decide_coordinator_join(*, meeting_status: str, participant_status: str | None) -> JoinDecision:
    """The Coordinator may join ANY live meeting of any section (optional oversight; never auto-invited).
    Not subject to the waiting room or the lock, but a host can still remove the Coordinator for that meeting."""
    if meeting_status == "cancelled":
        return JoinDecision("deny", "cancelled", "This meeting was cancelled.")
    if meeting_status == "ended":
        return JoinDecision("deny", "ended", "This meeting has ended.")
    if participant_status == "removed":
        return JoinDecision("deny", "removed", "The host removed you from this meeting.")
    if meeting_status != "live":
        return JoinDecision("deny", "not_started", "The supervisor has not started this meeting yet.")
    return JoinDecision("allow", "coordinator", "Coordinator access.")


def livekit_permissions(*, is_host: bool, allow_screen_share: bool) -> dict:
    """What the media server lets this person publish. Students may be restricted from sharing their screen."""
    sources = ["microphone", "camera"]
    if is_host or allow_screen_share:
        sources += ["screen_share", "screen_share_audio"]
    return {"can_publish": True, "can_subscribe": True, "can_publish_data": True, "can_publish_sources": sources,
            "can_update_own_metadata": True, "room_admin": False}


def valid_chat_body(body: str, limit: int = 2000) -> str:
    text = (body or "").strip()
    if not text:
        raise MeetingRuleError("Message is empty.")
    if len(text) > limit:
        raise MeetingRuleError(f"Message is too long (max {limit} characters).")
    return text
