"""Meeting-interval and fortnightly-report rules (Handbook: at least one meeting every 2 weeks)."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from urllib.parse import urlparse

DEFAULT_MEETING_INTERVAL_DAYS = 14  # configurable via system_config; default from Handbook
TEAMS_HOSTS = ("teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft")


def meeting_status(last_meeting: datetime | None, now: datetime, interval_days: int = DEFAULT_MEETING_INTERVAL_DAYS,
                   internship_started: bool = True) -> str:
    """Return 'not_started' | 'ok' | 'due_soon' | 'overdue' | 'never_met'."""
    if not internship_started:
        return "not_started"
    if last_meeting is None:
        return "never_met"
    if last_meeting.tzinfo is None or now.tzinfo is None:
        raise ValueError("datetimes must be timezone-aware (UTC storage)")
    age = now - last_meeting
    limit = timedelta(days=interval_days)
    if age > limit:
        return "overdue"
    return "due_soon" if age > limit - timedelta(days=3) else "ok"


def biweekly_deadlines(start: date, weeks: int = 6, every: int = 2) -> list[date]:
    """Report/evaluation due dates: end of week 2, 4, 6 (Handbook calendar). Start is day 1 of week 1."""
    return [start + timedelta(weeks=w) - timedelta(days=1) for w in range(every, weeks + 1, every)]


def validate_teams_link(url: str) -> bool:
    """Accept only https links on Microsoft Teams hosts. Pasted links are untrusted input."""
    try:
        p = urlparse(url.strip())
    except ValueError:
        return False
    host = (p.hostname or "").lower()
    return p.scheme == "https" and any(host == h or host.endswith("." + h) for h in TEAMS_HOSTS) and len(url) <= 2048
