"""Meeting attendance: turns stored join/leave sessions into a per-person attendance summary.

Pure functions (no database) so the rules are unit-tested. All inputs are timezone-aware UTC datetimes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

# Pakistan Standard Time has no daylight saving, so a fixed offset is exact (and needs no tz database on Windows).
PKT = timezone(timedelta(hours=5), "PKT")
LATE_AFTER = timedelta(minutes=10)        # joined more than 10 min after the host started the meeting
EARLY_BEFORE = timedelta(minutes=10)      # last left more than 10 min before the meeting ended

REASON_LABEL = {"left": "Left", "ended": "Meeting ended", "removed": "Removed by host", "dropped": "Connection lost (rejoined)", None: "Still in room"}


@dataclass
class Stay:
    joined_at: datetime
    left_at: datetime | None
    reason: str | None


@dataclass
class PersonAttendance:
    status: str                      # Present | Late | Left early | Late, left early | Absent
    first_joined: datetime | None
    last_left: datetime | None
    minutes: float
    percent: float | None
    joins: int
    rejoins: int
    stays: list[Stay] = field(default_factory=list)
    removed: bool = False


def summarise(stays: list[Stay], started_at: datetime | None, ended_at: datetime | None) -> PersonAttendance:
    stays = sorted(stays, key=lambda s: s.joined_at)
    if not stays:
        return PersonAttendance("Absent", None, None, 0.0, 0.0 if started_at and ended_at else None, 0, 0, [], False)
    end = ended_at or max((s.left_at or s.joined_at) for s in stays)
    start = started_at or stays[0].joined_at
    seconds = 0.0
    for s in stays:
        a, b = max(s.joined_at, start), min(s.left_at or end, end)
        if b > a:
            seconds += (b - a).total_seconds()
    total = (end - start).total_seconds()
    first, last = stays[0].joined_at, max((s.left_at or end) for s in stays)
    late = started_at is not None and first - started_at > LATE_AFTER
    early = ended_at is not None and ended_at - last > EARLY_BEFORE and stays[-1].reason != "ended"
    status = "Late, left early" if late and early else "Late" if late else "Left early" if early else "Present"
    return PersonAttendance(status, first, last, round(seconds / 60, 1), round(min(100.0, seconds / total * 100), 1) if total > 0 else None,
                            len(stays), len(stays) - 1, stays, any(s.reason == "removed" for s in stays))


def pkt(dt: datetime | None, with_date: bool = False) -> str:
    if dt is None:
        return ""
    local = dt.astimezone(PKT)
    return local.strftime("%d-%b-%Y %I:%M:%S %p" if with_date else "%I:%M:%S %p")


def stays_text(stays: list[Stay]) -> str:
    """'10:02:11 AM - 10:15:40 AM (Connection lost (rejoined)); 10:16:02 AM - 10:45:00 AM (Meeting ended)'"""
    return "; ".join(f"{pkt(s.joined_at)} - {pkt(s.left_at) or 'still in room'} ({REASON_LABEL.get(s.reason, s.reason)})" for s in stays)
