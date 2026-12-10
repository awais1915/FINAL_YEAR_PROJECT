"""External opportunity sources (Coordinator only)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.integrations import jooble, org_api
from app.models import ExternalSource, Role, SyncRun, User
from app.services import sync

router = APIRouter(prefix="/api/coordinator/sources", tags=["integrations"])
coord = require_roles(Role.coordinator)


def _light(stats: dict | None) -> dict | None:
    """Run stats without the per-record list (that can hold hundreds of rows; fetch it from /runs/{id})."""
    if not isinstance(stats, dict):
        return stats
    return {k: v for k, v in stats.items() if k != "records"}


def _run_out(r: SyncRun) -> dict:
    return {"id": r.id, "at": r.started_at, "ok": r.ok, "fetched": r.fetched, "created": r.created, "updated": r.updated,
            "duplicates": r.duplicates, "invalid": r.invalid, "error": r.error, "stats": _light(r.stats)}


@router.get("")
def sources(user: User = Depends(coord), db: Session = Depends(get_db)):
    items = sync.ensure_sources(db)
    db.commit()
    out = []
    for s in items:
        last = db.scalar(select(SyncRun).where(SyncRun.source_key == s.key).order_by(SyncRun.id.desc()).limit(1))
        out.append({"key": s.key, "name": s.name, "enabled": s.enabled, "permitted": s.permitted, "note": s.note, "interval_hours": s.interval_hours,
                    "implemented": s.key in sync.IMPLEMENTED_SOURCES, "last_run_at": s.last_run_at,
                    "config_status": org_api.status_summary() if s.key == "org_api" else (jooble.status_summary() if s.key == "jooble" else None),
                    "last_run": None if last is None else _run_out(last)})
    return {"items": out, "org_api": org_api.status_summary()}


class SourcePatch(BaseModel):
    enabled: bool | None = None
    permitted: bool | None = None  # Coordinator confirms the provider's terms allow this use
    interval_hours: int | None = Field(None, ge=1, le=168)


@router.patch("/{key}")
def patch_source(key: str, data: SourcePatch, user: User = Depends(coord), db: Session = Depends(get_db)):
    sync.ensure_sources(db)
    s = db.get(ExternalSource, key)
    if s is None:
        raise HTTPException(404, "Unknown source")
    if data.enabled and key not in sync.IMPLEMENTED_SOURCES:
        raise HTTPException(409, "No connector is implemented for this source.")
    if data.enabled and not (data.permitted if data.permitted is not None else s.permitted):
        raise HTTPException(409, "Confirm that you reviewed the provider's terms before enabling.")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(s, k, v)
    if not s.permitted:
        s.enabled = False
    audit(db, user, "source.update", "source", key, data.model_dump(exclude_unset=True))
    db.commit()
    return {"ok": True}


@router.post("/{key}/verify")
def verify(key: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    if key != "jooble":
        raise HTTPException(404, "Verification is supported for jooble.")
    res = jooble.verify_connection()
    audit(db, user, "source.verify", "source", key, {"ok": res["ok"], "http_status": res["http_status"], "total_count": res["total_count"]})
    db.commit()
    return res


@router.post("/{key}/sync")
def trigger(key: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    sync.ensure_sources(db)
    run = sync.run_sync(db, key)
    audit(db, user, "source.sync", "source", key, {"ok": run.ok})
    db.commit()
    return {**_run_out(run), "run_id": run.id}


@router.get("/{key}/runs")
def runs(key: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    rows = db.scalars(select(SyncRun).where(SyncRun.source_key == key).order_by(SyncRun.id.desc()).limit(30))
    return {"items": [_run_out(r) for r in rows]}


@router.get("/{key}/runs/{run_id}")
def run_detail(key: str, run_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    """Full per-record decision log of one run: every fetched row with its outcome and reason."""
    r = db.get(SyncRun, run_id)
    if r is None or r.source_key != key:
        raise HTTPException(404, "Run not found")
    return {**_run_out(r), "records": (r.stats or {}).get("records", []) if isinstance(r.stats, dict) else [],
            "records_truncated": bool((r.stats or {}).get("records_truncated")) if isinstance(r.stats, dict) else False}
