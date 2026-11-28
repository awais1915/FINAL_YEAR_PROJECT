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
                    "last_run": None if last is None else {"ok": last.ok, "fetched": last.fetched, "created": last.created, "updated": last.updated,
                                                           "duplicates": last.duplicates, "invalid": last.invalid, "error": last.error, "at": last.started_at,
                                                           "stats": last.stats}})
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


@router.post("/{key}/sync")
def trigger(key: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    sync.ensure_sources(db)
    run = sync.run_sync(db, key)
    audit(db, user, "source.sync", "source", key, {"ok": run.ok})
    db.commit()
    return {"ok": run.ok, "fetched": run.fetched, "created": run.created, "updated": run.updated, "duplicates": run.duplicates,
            "invalid": run.invalid, "error": run.error, "stats": run.stats}


@router.get("/{key}/runs")
def runs(key: str, user: User = Depends(coord), db: Session = Depends(get_db)):
    rows = db.scalars(select(SyncRun).where(SyncRun.source_key == key).order_by(SyncRun.id.desc()).limit(30))
    return {"items": [{"id": r.id, "at": r.started_at, "ok": r.ok, "fetched": r.fetched, "created": r.created, "updated": r.updated,
                       "duplicates": r.duplicates, "invalid": r.invalid, "error": r.error, "stats": r.stats} for r in rows]}
