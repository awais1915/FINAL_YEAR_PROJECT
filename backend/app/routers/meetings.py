"""Built-in meeting platform API. Signalling and media run on a self-hosted LiveKit SFU; this API only decides WHO may
join (server-side), issues short-lived room tokens, persists chat/participants/minutes and performs host moderation.

Rules enforced here (never in the browser):
  * Only a Faculty Supervisor creates/hosts meetings, and only for students assigned to them.
  * A student can join only if invited by their assigned supervisor. Guessing a meeting id returns 404.
  * The Coordinator can see every meeting of every section and may OPTIONALLY join any live one (never invited
    automatically, never required). The Coordinator cannot create, start, end, moderate or change meetings, and is
    added as an `observer` participant only when they choose to join.
"""
import logging
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from app.validation import TRIMMED
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import assigned_student_ids, notify, supervises
from app.audit import audit
from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.domain import meeting_room as room
from app.integrations import livekit as lk
from app.domain.attendance import PKT as PKT_TZ, REASON_LABEL, Stay, pkt, stays_text, summarise
from app.exports import filename as export_filename, workbook_response
from app.models import (Meeting, MeetingActionItem, MeetingAttendanceSession, MeetingMessage, MeetingParticipant, Registration, Role, Section,
                        StudentProfile, User)

log = logging.getLogger("meetings")
router = APIRouter(prefix="/api", tags=["meetings"])
supervisor_only = require_roles(Role.supervisor)


# ----------------------------------------------------------------------------- helpers
def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        raise HTTPException(422, "scheduled_at must include a time zone (e.g. 2026-09-01T10:00:00+05:00).")
    return dt.astimezone(timezone.utc)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _load(db: Session, user: User, mid: int, host_only: bool = False) -> tuple[Meeting, MeetingParticipant | None, bool]:
    """(meeting, my participant row, am_host). 404 for anyone who is not part of the meeting.
    The Coordinator can open any meeting (department-wide oversight) but is never its host."""
    if user.role is Role.coordinator:
        m = db.get(Meeting, mid)
        if m is None:
            raise HTTPException(404, "Meeting not found")
        if host_only:
            raise HTTPException(403, "Only the host can do this.")
        p = db.scalar(select(MeetingParticipant).where(MeetingParticipant.meeting_id == mid, MeetingParticipant.user_id == user.id))
        return m, p, False
    m = db.get(Meeting, mid)
    p = db.scalar(select(MeetingParticipant).where(MeetingParticipant.meeting_id == mid, MeetingParticipant.user_id == user.id)) if m else None
    host = m is not None and user.role is Role.supervisor and m.organizer_id == user.id
    if m is None or (not host and p is None):
        raise HTTPException(404, "Meeting not found")
    if host_only and not host:
        raise HTTPException(403, "Only the host can do this.")
    return m, p, host


def _open_stay(db: Session, m: Meeting, user_id: int) -> None:
    """Record a new continuous stay. A stay still open from before (browser closed without 'leave') is closed now."""
    now = _now()
    _close_stays(db, m, user_id, "dropped", now)
    db.add(MeetingAttendanceSession(meeting_id=m.id, user_id=user_id, joined_at=now))


def _close_stays(db: Session, m: Meeting, user_id: int | None, reason: str, at: datetime | None = None) -> None:
    stmt = select(MeetingAttendanceSession).where(MeetingAttendanceSession.meeting_id == m.id, MeetingAttendanceSession.left_at.is_(None))
    if user_id is not None:
        stmt = stmt.where(MeetingAttendanceSession.user_id == user_id)
    for s in db.scalars(stmt):
        s.left_at, s.end_reason = at or _now(), reason


def _system_message(db: Session, m: Meeting, text: str) -> None:
    db.add(MeetingMessage(meeting_id=m.id, sender_id=None, kind="system", body=text[:2000]))


def _room_service() -> lk.RoomService:
    if not settings.livekit_configured or not settings.livekit_http_url:
        raise lk.LiveKitNotConfigured("The meeting server is not configured.")
    return lk.RoomService(settings.livekit_http_url, settings.livekit_api_key, settings.livekit_api_secret)


def _out(m: Meeting, db: Session, user: User, p: MeetingParticipant | None, host: bool, detail: bool = False) -> dict:
    d = {"id": m.id, "title": m.title, "kind": m.kind, "agenda": m.agenda, "scheduled_at": m.scheduled_at, "duration_min": m.duration_min,
         "provider": m.provider, "status": m.status, "waiting_room": m.waiting_room, "locked": m.locked,
         "allow_screen_share": m.allow_screen_share, "allow_chat": m.allow_chat, "started_at": m.started_at, "ended_at": m.ended_at,
         "is_host": host, "my_status": None if host else (p.status if p else None), "section_id": m.section_id, "minutes": m.minutes,
         "legacy_link": m.link, "recording": {"available": False, "note": "Recording is not implemented in this release."}}
    if m.started_at and m.ended_at:
        d["duration_seconds"] = int((m.ended_at - m.started_at).total_seconds())
    if user.role is Role.coordinator:
        d.update(_oversight(db, m))
    if detail:
        h = db.get(User, m.organizer_id)
        d["host"] = {"id": h.id, "name": h.full_name} if h else None
        d["action_items"] = [{"id": a.id, "text": a.text, "due_date": a.due_date, "done": a.done}
                             for a in db.scalars(select(MeetingActionItem).where(MeetingActionItem.meeting_id == m.id).order_by(MeetingActionItem.id))]
        d["participant_count"] = db.scalar(select(func.count()).select_from(MeetingParticipant)
                                           .where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.role == "participant")) or 0
    return d


def _oversight(db: Session, m: Meeting) -> dict:
    """Extra facts the Coordinator needs to decide whether to join: supervisor, section(s), invited/in-room counts."""
    h = db.get(User, m.organizer_id)
    student_ids = list(db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == m.id,
                                                                          MeetingParticipant.role == "participant")))
    sec_ids = {m.section_id} if m.section_id else set(db.scalars(
        select(Registration.section_id).where(Registration.student_id.in_(student_ids or [-1]), Registration.section_id.is_not(None))))
    names = sorted(n for n in db.scalars(select(Section.name).where(Section.id.in_(sec_ids or {-1}))) if n)
    in_room = db.scalar(select(func.count()).select_from(MeetingParticipant).where(
        MeetingParticipant.meeting_id == m.id, MeetingParticipant.last_joined_at.is_not(None), MeetingParticipant.left_at.is_(None))) or 0
    return {"supervisor": {"id": h.id, "name": h.full_name} if h else None, "sections": names, "section_ids": sorted(sec_ids),
            "invited_count": len(student_ids), "in_room_count": in_room}


# ----------------------------------------------------------------------------- status of the media server (no secrets)
_PING_CACHE: dict[str, tuple[float, bool]] = {}
_PING_TTL = 10.0                           # seconds; the lobby polls this, the media server must not be hammered


def _server_reachable() -> bool:
    url = settings.livekit_http_url or lk.http_base_from_ws(settings.livekit_url)
    hit = _PING_CACHE.get(url)
    now = time.monotonic()
    if hit and now - hit[0] < _PING_TTL:
        return hit[1]
    ok = lk.ping(url)
    _PING_CACHE[url] = (now, ok)
    return ok


@router.get("/meetings/server-status")
def server_status(user: User = Depends(get_current_user)):
    """Configured = keys and URL are set. Reachable = the media server process answers right now (checked from the backend)."""
    if not settings.livekit_configured:
        return {"configured": False, "reachable": False, "url": None,
                "message": "The meeting server is not configured yet. See docs/MEETINGS.md."}
    reachable = _server_reachable()
    return {"configured": True, "reachable": reachable, "url": settings.livekit_url,
            "message": None if reachable else ("The meeting server is not running. Start it on the server computer "
                                               "(infra\\start-meeting-server.cmd, see docs/MEETINGS.md) and then click Check again.")}


# ----------------------------------------------------------------------------- create / list / read
class MeetingIn(BaseModel):
    model_config = TRIMMED
    title: str = Field(min_length=3, max_length=200)
    kind: str = Field("followup", pattern="^(introductory|followup|visit)$")
    agenda: str | None = Field(None, max_length=3000)
    scheduled_at: datetime
    duration_min: int = Field(30, ge=10, le=240)
    student_ids: list[int] = Field(default_factory=list, max_length=room.MAX_PARTICIPANTS)
    student_id: int | None = None          # single-student shortcut (kept for older clients)
    section_id: int | None = None          # invite every assigned student of this section
    waiting_room: bool = True
    allow_screen_share: bool = True
    allow_chat: bool = True


@router.post("/meetings", status_code=201)
def create_meeting(data: MeetingIn, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    mine = set(assigned_student_ids(db, user.id))
    wanted = set(data.student_ids) | ({data.student_id} if data.student_id else set())
    if data.section_id is not None:
        in_section = set(db.scalars(select(Registration.student_id).where(Registration.section_id == data.section_id)))
        wanted |= (in_section & mine)
    if not wanted:
        raise HTTPException(422, "Select at least one of your assigned students (or a section).")
    if not wanted <= mine:
        raise HTTPException(403, "You can only schedule meetings with your assigned students.")
    if len(wanted) > room.MAX_PARTICIPANTS:
        raise HTTPException(422, f"At most {room.MAX_PARTICIPANTS} participants per meeting.")
    if _utc(data.scheduled_at) < _now() - timedelta(minutes=5):
        raise HTTPException(422, "The meeting date and time must be in the future.")
    m = Meeting(organizer_id=user.id, student_id=next(iter(wanted)) if len(wanted) == 1 else None, section_id=data.section_id, title=data.title,
                kind=data.kind, agenda=data.agenda, scheduled_at=_utc(data.scheduled_at), duration_min=data.duration_min, provider="internsync",
                waiting_room=data.waiting_room, allow_screen_share=data.allow_screen_share, allow_chat=data.allow_chat, status="scheduled")
    db.add(m)
    db.flush()
    m.room_name = room.new_room_name(m.id)
    db.add(MeetingParticipant(meeting_id=m.id, user_id=user.id, role="host", status="admitted"))
    for sid in sorted(wanted):
        db.add(MeetingParticipant(meeting_id=m.id, user_id=sid, role="participant", status="invited"))
    notify(db, wanted, "meeting", "Meeting scheduled", f"{m.title} on {m.scheduled_at:%Y-%m-%d %H:%M} UTC.")
    audit(db, user, "meeting.create", "meeting", m.id, {"participants": len(wanted)})
    db.commit()
    return _out(m, db, user, None, True, detail=True)


@router.get("/meetings")
def list_meetings(when: str = Query("all", pattern="^(all|upcoming|past|live)$"), section_id: int | None = None,
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    now = _now()
    if user.role is Role.coordinator:
        # every supervisor's meetings across all sections; the Coordinator's own row (if they joined) gives my_status
        stmt = (select(Meeting, MeetingParticipant).outerjoin(MeetingParticipant, (MeetingParticipant.meeting_id == Meeting.id)
                                                              & (MeetingParticipant.user_id == user.id))
                .order_by((Meeting.status == "live").desc(), Meeting.scheduled_at.desc()))
        if when == "live":
            stmt = stmt.where(Meeting.status == "live")
        elif when == "upcoming":
            stmt = stmt.where(Meeting.status.in_(["scheduled", "live"]), Meeting.scheduled_at >= now - timedelta(hours=6))
        elif when == "past":
            stmt = stmt.where(Meeting.status.in_(["ended", "completed", "cancelled"]))
        items = [_out(m, db, user, p, False) for m, p in db.execute(stmt.limit(300)).all()]
        if section_id is not None:
            items = [i for i in items if section_id in i["section_ids"]]
        return {"items": items}
    stmt = (select(Meeting, MeetingParticipant).join(MeetingParticipant, MeetingParticipant.meeting_id == Meeting.id)
            .where(MeetingParticipant.user_id == user.id).order_by(Meeting.scheduled_at.desc()))
    if when == "live":
        stmt = stmt.where(Meeting.status == "live")
    elif when == "upcoming":
        stmt = stmt.where(Meeting.status.in_(["scheduled", "live"]), Meeting.scheduled_at >= now - timedelta(hours=6))
    elif when == "past":
        stmt = stmt.where(Meeting.status.in_(["ended", "completed", "cancelled"]))
    return {"items": [_out(m, db, user, p, m.organizer_id == user.id) for m, p in db.execute(stmt.limit(200)).all()]}


@router.get("/meetings/{mid}")
def get_meeting(mid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid)
    return _out(m, db, user, p, host, detail=True)


class MeetingPatch(BaseModel):
    title: str | None = Field(None, min_length=3, max_length=200)
    agenda: str | None = Field(None, max_length=3000)
    scheduled_at: datetime | None = None
    duration_min: int | None = Field(None, ge=10, le=240)


@router.patch("/meetings/{mid}")
def reschedule(mid: int, data: MeetingPatch, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid, host_only=True)
    if m.status != "scheduled":
        raise HTTPException(409, "Only meetings that have not started can be changed.")
    changed_time = data.scheduled_at is not None and _utc(data.scheduled_at) != m.scheduled_at
    for f in ("title", "agenda", "duration_min"):
        if getattr(data, f) is not None:
            setattr(m, f, getattr(data, f))
    if changed_time and _utc(data.scheduled_at) < _now() - timedelta(minutes=5):
        raise HTTPException(422, "The meeting date and time must be in the future.")
    if data.scheduled_at is not None:
        m.scheduled_at = _utc(data.scheduled_at)
    ids = db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.role == "participant")).all()
    notify(db, ids, "meeting", "Meeting rescheduled" if changed_time else "Meeting updated", m.title)
    audit(db, user, "meeting.update", "meeting", m.id)
    db.commit()
    return _out(m, db, user, p, host, detail=True)


class SettingsIn(BaseModel):
    waiting_room: bool | None = None
    allow_screen_share: bool | None = None
    allow_chat: bool | None = None
    locked: bool | None = None


@router.post("/meetings/{mid}/settings")
def meeting_settings(mid: int, data: SettingsIn, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid, host_only=True)
    if m.status in ("ended", "cancelled"):
        raise HTTPException(409, "This meeting is over.")
    for f, v in data.model_dump(exclude_unset=True).items():
        if v is not None:
            if f == "locked" and v != m.locked:
                _system_message(db, m, "The host locked the meeting." if v else "The host unlocked the meeting.")
            setattr(m, f, v)
    audit(db, user, "meeting.settings", "meeting", m.id, data.model_dump(exclude_unset=True))
    db.commit()
    return _out(m, db, user, p, host)


@router.post("/meetings/{mid}/cancel")
def cancel(mid: int, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    m, _p, host = _load(db, user, mid, host_only=True)
    try:
        room.check_transition(m.status, "cancelled", host)
    except room.MeetingRuleError as e:
        raise HTTPException(409, str(e))
    m.status = "cancelled"
    notify(db, db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.role == "participant")).all(),
           "meeting", "Meeting cancelled", m.title)
    audit(db, user, "meeting.cancel", "meeting", m.id)
    db.commit()
    return {"status": m.status}


# ----------------------------------------------------------------------------- lifecycle: start / join / leave / end
@router.post("/meetings/{mid}/start")
def start(mid: int, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    m, _p, host = _load(db, user, mid, host_only=True)
    if m.status == "live":
        return {"status": "live", "started_at": m.started_at}          # idempotent
    try:
        room.check_transition(m.status, "live", host)
    except room.MeetingRuleError as e:
        raise HTTPException(409, str(e))
    if not room.can_host_start(_now(), m.scheduled_at, m.duration_min):
        raise HTTPException(409, f"You can start this meeting from {room.EARLY_START_MINUTES} minutes before its scheduled time.")
    m.status, m.started_at = "live", _now()
    _system_message(db, m, "The meeting started.")
    notify(db, db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.role == "participant")).all(),
           "meeting", "Meeting is live", f"{m.title}: you can join now.")
    audit(db, user, "meeting.start", "meeting", m.id)
    db.commit()
    return {"status": m.status, "started_at": m.started_at}


@router.post("/meetings/{mid}/join")
def join(mid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Idempotent. Returns a room token ONLY when the server-side policy allows it; a waiting student polls this endpoint."""
    m, p, host = _load(db, user, mid)
    if user.role is Role.coordinator:
        return _coordinator_join(db, user, m, p)
    decision = room.decide_join(
        is_host=host, is_invited=p is not None, participant_status=p.status if p else None, meeting_status=m.status, locked=m.locked,
        waiting_room=m.waiting_room, still_assigned=True if host else supervises(db, m.organizer_id, user.id))
    if decision.outcome == "deny":
        raise HTTPException(403 if decision.reason in {"removed", "denied", "locked", "assignment_changed"} else 409,
                            {"code": decision.reason, "message": decision.message})
    if decision.outcome == "wait":
        if p.status != "waiting":
            p.status = "waiting"
            _system_message(db, m, f"{user.full_name} is waiting to join.")
            db.commit()
        return {"status": "waiting", "message": decision.message}
    # allowed: media server must be available before we mark the person as joined
    if not settings.livekit_configured:
        raise HTTPException(503, {"code": "server_not_configured", "message": "The meeting server is not configured yet. Contact the administrator."})
    if p is None:  # host without a row (defensive)
        p = MeetingParticipant(meeting_id=m.id, user_id=user.id, role="host", status="admitted")
        db.add(p)
    rejoin = p.left_at is not None or p.first_joined_at is not None
    p.status = "admitted" if p.status in ("invited", "waiting", "admitted") else p.status
    p.first_joined_at = p.first_joined_at or _now()
    p.last_joined_at, p.left_at, p.attended = _now(), None, True
    _open_stay(db, m, user.id)
    _system_message(db, m, f"{user.full_name} {'rejoined' if rejoin else 'joined'} the meeting.")
    audit(db, user, "meeting.join", "meeting", m.id)
    db.commit()
    perms = room.livekit_permissions(is_host=host, allow_screen_share=m.allow_screen_share)
    token = lk.participant_token(api_key=settings.livekit_api_key, api_secret=settings.livekit_api_secret, identity=f"u{user.id}", name=user.full_name,
                                 room=m.room_name, permissions=perms, ttl_seconds=settings.meeting_token_ttl_seconds,
                                 metadata=f'{{"host":{str(host).lower()}}}')
    return {"status": "allowed", "token": token, "url": settings.livekit_url, "room": m.room_name, "identity": f"u{user.id}",
            "is_host": host, "permissions": {"screen_share": "screen_share" in perms["can_publish_sources"], "chat": m.allow_chat},
            "token_expires_in": min(settings.meeting_token_ttl_seconds, 6 * 3600)}


def _coordinator_join(db: Session, user: User, m: Meeting, p: MeetingParticipant | None) -> dict:
    """Optional Coordinator join: allowed for any live meeting; recorded as an `observer` row and announced in the chat."""
    decision = room.decide_coordinator_join(meeting_status=m.status, participant_status=p.status if p else None)
    if decision.outcome != "allow":
        raise HTTPException(403 if decision.reason == "removed" else 409, {"code": decision.reason, "message": decision.message})
    if not settings.livekit_configured:
        raise HTTPException(503, {"code": "server_not_configured", "message": "The meeting server is not configured yet. Contact the administrator."})
    if p is None:
        p = MeetingParticipant(meeting_id=m.id, user_id=user.id, role="observer", status="admitted")
        db.add(p)
    rejoin = p.first_joined_at is not None
    p.status = "admitted"
    p.first_joined_at = p.first_joined_at or _now()
    p.last_joined_at, p.left_at, p.attended = _now(), None, True
    _open_stay(db, m, user.id)
    _system_message(db, m, f"{user.full_name} (Internship Coordinator) {'rejoined' if rejoin else 'joined'} the meeting.")
    audit(db, user, "meeting.coordinator_join", "meeting", m.id)
    db.commit()
    perms = room.livekit_permissions(is_host=False, allow_screen_share=m.allow_screen_share)
    token = lk.participant_token(api_key=settings.livekit_api_key, api_secret=settings.livekit_api_secret, identity=f"u{user.id}", name=user.full_name,
                                 room=m.room_name, permissions=perms, ttl_seconds=settings.meeting_token_ttl_seconds,
                                 metadata='{"host":false,"role":"coordinator"}')
    return {"status": "allowed", "token": token, "url": settings.livekit_url, "room": m.room_name, "identity": f"u{user.id}",
            "is_host": False, "role": "coordinator", "permissions": {"screen_share": "screen_share" in perms["can_publish_sources"], "chat": m.allow_chat},
            "token_expires_in": min(settings.meeting_token_ttl_seconds, 6 * 3600)}


@router.post("/meetings/{mid}/leave")
def leave(mid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Leaving never ends the meeting for others."""
    m, p, _host = _load(db, user, mid)
    if p is not None and p.left_at is None and p.last_joined_at is not None:
        p.left_at, p.hand_raised = _now(), False
        _close_stays(db, m, user.id, "left", p.left_at)
        _system_message(db, m, f"{user.full_name} left the meeting.")
        db.commit()
    return {"ok": True}


class EndIn(BaseModel):
    minutes: str | None = Field(None, max_length=8000)
    action_items: list[str] = Field(default_factory=list, max_length=20)


@router.post("/meetings/{mid}/end")
def end(mid: int, data: EndIn | None = None, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    """Host only: ends the room for everyone, keeps history, optionally saves minutes and action items."""
    m, _p, host = _load(db, user, mid, host_only=True)
    if m.status == "ended":
        return {"status": "ended", "ended_at": m.ended_at}              # idempotent
    try:
        room.check_transition(m.status, "ended", host)
    except room.MeetingRuleError as e:
        raise HTTPException(409, str(e))
    m.status, m.ended_at = "ended", _now()
    for q in db.scalars(select(MeetingParticipant).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.left_at.is_(None),
                                                         MeetingParticipant.last_joined_at.is_not(None))):
        q.left_at = m.ended_at
    _close_stays(db, m, None, "ended", m.ended_at)
    if data:
        if data.minutes:
            m.minutes = data.minutes
        for t in data.action_items:
            if t.strip():
                db.add(MeetingActionItem(meeting_id=m.id, text=t.strip()[:500]))
    _system_message(db, m, "The host ended the meeting for everyone.")
    notify(db, db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.role == "participant")).all(),
           "meeting", "Meeting ended", m.title)
    audit(db, user, "meeting.end", "meeting", m.id)
    db.commit()
    try:                                  # best effort: disconnect everyone still in the room
        _room_service().delete_room(m.room_name)
    except lk.LiveKitError as e:
        log.warning("could not close room %s: %s", m.room_name, e)
    return {"status": m.status, "ended_at": m.ended_at, "duration_seconds": int((m.ended_at - m.started_at).total_seconds()) if m.started_at else None}


# ----------------------------------------------------------------------------- participants and host controls
@router.get("/meetings/{mid}/participants")
def participants(mid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid)
    rows = db.execute(select(MeetingParticipant, User).join(User, User.id == MeetingParticipant.user_id)
                      .where(MeetingParticipant.meeting_id == m.id).order_by(MeetingParticipant.role.desc(), User.full_name)).all()
    oversight = user.role is Role.coordinator   # monitoring: the Coordinator may see who is in the room without joining
    if not host and not oversight and (p is None or p.status != "admitted"):
        raise HTTPException(403, "Join the meeting to see participants.")
    items = []
    for q, u in rows:
        if not host and q.status != "admitted":
            continue                       # students see only people who are actually in the meeting
        items.append({"user_id": u.id, "identity": f"u{u.id}", "name": u.full_name, "role": q.role, "status": q.status,
                      "hand_raised": q.hand_raised, "in_room": q.last_joined_at is not None and q.left_at is None})
    return {"items": items, "waiting": sum(1 for q, _ in rows if q.status == "waiting") if host else None}


def _target(db: Session, m: Meeting, uid: int) -> MeetingParticipant:
    q = db.scalar(select(MeetingParticipant).where(MeetingParticipant.meeting_id == m.id, MeetingParticipant.user_id == uid,
                                                   MeetingParticipant.role.in_(["participant", "observer"])))
    if q is None:
        raise HTTPException(404, "Participant not found")
    return q


@router.post("/meetings/{mid}/participants/{uid}/{action}")
def moderate(mid: int, uid: int, action: str, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    if action not in {"admit", "deny", "remove", "mute"}:
        raise HTTPException(404, "Unknown action")
    m, _p, _host = _load(db, user, mid, host_only=True)
    if m.status in ("ended", "cancelled"):
        raise HTTPException(409, "This meeting is over.")
    q = _target(db, m, uid)
    name = db.get(User, uid).full_name
    if action == "admit":
        if q.status not in ("waiting", "invited", "denied"):
            raise HTTPException(409, "This participant cannot be admitted.")
        q.status = "admitted"
        _system_message(db, m, f"{name} was admitted.")
    elif action == "deny":
        if q.status not in ("waiting", "invited"):
            raise HTTPException(409, "Only waiting participants can be declined.")
        q.status = "denied"
    elif action == "remove":
        q.status, q.hand_raised = "removed", False
        if q.last_joined_at is not None and q.left_at is None:
            q.left_at = _now()
        _close_stays(db, m, uid, "removed", q.left_at)
        _system_message(db, m, f"{name} was removed by the host.")
    audit(db, user, f"meeting.{action}", "meeting", m.id, {"participant": uid})
    db.commit()
    if action in ("remove", "mute"):      # media-server side effects after the DB change is safe
        try:
            svc = _room_service()
            svc.remove_participant(m.room_name, f"u{uid}") if action == "remove" else svc.mute_participant(m.room_name, f"u{uid}")
        except lk.LiveKitNotConfigured:
            if action == "mute":
                raise HTTPException(503, "The meeting server is not configured.")
        except lk.LiveKitError as e:
            if action == "mute":
                raise HTTPException(502, str(e))
            log.warning("remove_participant failed: %s", e)
    return {"status": q.status}


class HandIn(BaseModel):
    raised: bool


@router.post("/meetings/{mid}/hand")
def hand(mid: int, data: HandIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid)
    if host or p is None or p.role == "observer" or p.status != "admitted" or m.status != "live":
        raise HTTPException(409, "You can raise your hand only while you are in a live meeting.")
    p.hand_raised = data.raised
    db.commit()
    return {"hand_raised": p.hand_raised}


# ----------------------------------------------------------------------------- chat (persisted, meeting-scoped)
class MessageIn(BaseModel):
    model_config = TRIMMED
    body: str


@router.post("/meetings/{mid}/messages", status_code=201)
def send_message(mid: int, data: MessageIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid)
    if m.status != "live":
        raise HTTPException(409, "Chat is available while the meeting is live.")
    if not (host or (p and p.status == "admitted")):
        raise HTTPException(403, "Join the meeting to use the chat.")
    if not m.allow_chat and not host:
        raise HTTPException(403, "The host turned chat off.")
    try:
        body = room.valid_chat_body(data.body)
    except room.MeetingRuleError as e:
        raise HTTPException(422, str(e))
    msg = MeetingMessage(meeting_id=m.id, sender_id=user.id, kind="chat", body=body)
    db.add(msg)
    db.commit()
    return {"id": msg.id, "created_at": msg.created_at}


@router.get("/meetings/{mid}/messages")
def messages(mid: int, after_id: int = Query(0, ge=0), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, p, host = _load(db, user, mid)
    if not (host or (p and p.status == "admitted")):
        raise HTTPException(403, "Join the meeting to read the chat.")
    rows = db.execute(select(MeetingMessage, User).outerjoin(User, User.id == MeetingMessage.sender_id)
                      .where(MeetingMessage.meeting_id == m.id, MeetingMessage.id > after_id).order_by(MeetingMessage.id).limit(200)).all()
    return {"items": [{"id": x.id, "kind": x.kind, "body": x.body, "created_at": x.created_at,
                       "sender": None if u is None else {"id": u.id, "name": u.full_name, "identity": f"u{u.id}"}} for x, u in rows]}


# ----------------------------------------------------------------------------- minutes, action items, calendar
class NotesIn(BaseModel):
    model_config = TRIMMED
    minutes: str | None = Field(None, max_length=8000)
    action_items: list[str] = Field(default_factory=list, max_length=20)


@router.post("/meetings/{mid}/notes")
def notes(mid: int, data: NotesIn, user: User = Depends(supervisor_only), db: Session = Depends(get_db)):
    m, _p, _host = _load(db, user, mid, host_only=True)
    if m.status == "cancelled":
        raise HTTPException(409, "A cancelled meeting has no notes.")
    if data.minutes is not None:
        m.minutes = data.minutes
    for t in data.action_items:
        if t.strip():
            db.add(MeetingActionItem(meeting_id=m.id, text=t.strip()[:500]))
    audit(db, user, "meeting.notes", "meeting", m.id)
    db.commit()
    return _out(m, db, user, None, True, detail=True)


@router.post("/meetings/{mid}/actions/{aid}/toggle")
def toggle_action(mid: int, aid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role is Role.coordinator:
        raise HTTPException(403, "Action items are managed by the supervisor and students.")
    m, _p, _host = _load(db, user, mid)
    a = db.get(MeetingActionItem, aid)
    if a is None or a.meeting_id != m.id:
        raise HTTPException(404, "Action item not found")
    a.done = not a.done
    db.commit()
    return {"done": a.done}


@router.get("/meetings/{mid}/ics")
def ics(mid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m, _p, _host = _load(db, user, mid)
    end_dt = m.scheduled_at + timedelta(minutes=m.duration_min)
    f = lambda d: d.strftime("%Y%m%dT%H%M%SZ")  # noqa: E731
    esc = lambda s: (s or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")  # noqa: E731
    body = "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Internship Placement System//EN", "BEGIN:VEVENT", f"UID:meeting-{m.id}@ips",
                        f"DTSTAMP:{f(_now())}", f"DTSTART:{f(m.scheduled_at)}", f"DTEND:{f(end_dt)}", f"SUMMARY:{esc(m.title)}",
                        f"DESCRIPTION:{esc((m.agenda or '') + ' Join from the Meetings page of the Internship Placement System.')}",
                        "END:VEVENT", "END:VCALENDAR", ""])
    return Response(body, media_type="text/calendar", headers={"Content-Disposition": f'attachment; filename="meeting-{m.id}.ics"'})



# ----------------------------------------------------------------------------- attendance sheet
@router.get("/meetings/{mid}/attendance")
def attendance(mid: int, format: str = Query("xlsx", pattern="^(xlsx|json)$"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Attendance of an ended meeting: who was present, when they joined, left and rejoined, with contact details.
    Only the supervisor who hosted the meeting and the Internship Coordinator may download it."""
    m = db.get(Meeting, mid)
    if m is None or not (user.role is Role.coordinator or (user.role is Role.supervisor and m.organizer_id == user.id)):
        raise HTTPException(404, "Meeting not found")
    if m.status not in ("ended", "completed"):
        raise HTTPException(409, "Attendance can be downloaded after the meeting has ended.")
    people = db.execute(select(MeetingParticipant, User, StudentProfile).join(User, User.id == MeetingParticipant.user_id)
                        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
                        .where(MeetingParticipant.meeting_id == m.id)).all()
    stays: dict[int, list[Stay]] = {}
    for s in db.scalars(select(MeetingAttendanceSession).where(MeetingAttendanceSession.meeting_id == m.id).order_by(MeetingAttendanceSession.joined_at)):
        stays.setdefault(s.user_id, []).append(Stay(s.joined_at, s.left_at or m.ended_at, s.end_reason or ("ended" if m.ended_at else None)))
    sec_rows = db.execute(select(Registration.student_id, Section.name).join(Section, Section.id == Registration.section_id)
                          .where(Registration.student_id.in_([u.id for _p, u, _sp in people])).order_by(Registration.id)).all()
    section_of = {sid: name for sid, name in sec_rows}
    host = db.get(User, m.organizer_id)
    order = {"host": 0, "participant": 1, "observer": 2}
    people.sort(key=lambda r: (order.get(r[0].role, 3), (r[2].reg_no if r[2] else "") or "", r[1].full_name))
    legacy = False
    summary_rows, log_rows, fills, items = [], [], {}, []
    for i, (p, u, sp) in enumerate(people, start=1):
        mine = stays.get(u.id, [])
        if not mine and p.first_joined_at:            # meetings held before join/leave sessions were recorded
            legacy = True
            mine = [Stay(p.first_joined_at, p.left_at or m.ended_at, "ended" if not p.left_at or p.left_at == m.ended_at else "left")]
        a = summarise(mine, m.started_at, m.ended_at)
        role = {"host": "Supervisor (host)", "observer": "Internship Coordinator"}.get(p.role, "Student")
        status = "Removed by host" if p.status == "removed" and a.joins else ("Declined from waiting room" if p.status == "denied" and not a.joins else a.status)
        summary_rows.append([i, sp.reg_no if sp else "", u.full_name, u.email, (sp.phone if sp else "") or "", section_of.get(u.id, ""), role, status,
                             pkt(a.first_joined), pkt(a.last_left), a.minutes, a.percent if a.percent is not None else "", a.joins, a.rejoins, stays_text(a.stays)])
        if a.joins == 0:
            fills[i - 1] = "FEE2E2"           # absent: light red
        elif "Late" in status or "early" in status or "Removed" in status:
            fills[i - 1] = "FEF3C7"           # partial: light amber
        for n, st in enumerate(a.stays, start=1):
            mins = round(((st.left_at or m.ended_at or st.joined_at) - st.joined_at).total_seconds() / 60, 1)
            log_rows.append([u.full_name, sp.reg_no if sp else "", role, n, "Joined" if n == 1 else "Rejoined", pkt(st.joined_at, True), pkt(st.left_at, True), mins,
                             REASON_LABEL.get(st.reason, st.reason)])
        items.append({"user_id": u.id, "name": u.full_name, "reg_no": sp.reg_no if sp else None, "email": u.email, "role": p.role, "status": status,
                      "first_joined": a.first_joined, "last_left": a.last_left, "minutes": a.minutes, "percent": a.percent, "joins": a.joins, "rejoins": a.rejoins})
    students = [r for r in items if r["role"] == "participant"]
    present = sum(1 for r in students if r["joins"] > 0)
    audit(db, user, "meeting.attendance_export", "meeting", m.id, {"format": format})
    db.commit()
    if format == "json":
        return {"meeting_id": m.id, "invited": len(students), "present": present, "absent": len(students) - present, "items": items, "legacy": legacy}
    duration = round((m.ended_at - m.started_at).total_seconds() / 60) if m.started_at and m.ended_at else None
    sections = sorted({section_of.get(r["user_id"], "") for r in students} - {""})
    preamble = [("Meeting", m.title), ("Supervisor (host)", f"{host.full_name} <{host.email}>" if host else ""),
                ("Section(s)", ", ".join(sections) or "—"), ("Scheduled", pkt(m.scheduled_at, True)),
                ("Started", pkt(m.started_at, True) or "Not started"), ("Ended", pkt(m.ended_at, True)),
                ("Duration (minutes)", duration if duration is not None else ""),
                ("Students invited / present / absent", f"{len(students)} / {present} / {len(students) - present}"),
                ("Times", "Pakistan Standard Time (PKT, UTC+5)"),
                ("Rules", "Late = joined more than 10 min after start; Left early = last left more than 10 min before the end.")]
    if legacy:
        preamble.append(("Note", "This meeting was held before rejoin tracking was added: only the first join and the last leave were recorded."))
    sheets = [
        {"title": "Attendance", "preamble": preamble, "fills": fills, "rows": summary_rows,
         "header": ["#", "Reg No", "Name", "Email", "Phone", "Section", "Role", "Attendance", "First joined", "Last left", "Minutes in meeting",
                    "Attendance %", "Times joined", "Rejoins", "Join / leave times"]},
        {"title": "Join log", "rows": log_rows,
         "header": ["Name", "Reg No", "Role", "Stay #", "Event", "Joined at", "Left at", "Minutes", "How the stay ended"]},
    ]
    day = (m.started_at or m.scheduled_at).astimezone(PKT_TZ).strftime("%Y-%m-%d")
    return workbook_response(sheets, export_filename(f"Attendance - {m.title} - {day}"))
