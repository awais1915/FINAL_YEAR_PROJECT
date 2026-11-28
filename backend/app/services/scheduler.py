"""Optional in-process scheduler for external synchronisation (SYNC_SCHEDULER_ENABLED=true).

Checks every SYNC_CHECK_MINUTES which sources are due (enabled + terms reviewed + interval elapsed) and runs them in a
worker thread. A PostgreSQL advisory lock makes this safe with several uvicorn workers: only one process runs a cycle.
Prefer one scheduler instance (or `python -m app.services.sync` from Task Scheduler/cron) in production.
"""
import asyncio
import logging
from contextlib import asynccontextmanager

from sqlalchemy import text

from app.core.config import settings

log = logging.getLogger("sync.scheduler")
_LOCK_ID = 727_001


def run_cycle() -> int:
    from app.db import SessionLocal
    from app.services import sync
    with SessionLocal() as db:
        if not db.scalar(text("SELECT pg_try_advisory_lock(:i)"), {"i": _LOCK_ID}):
            return 0
        try:
            return len(sync.run_due(db))
        finally:
            db.execute(text("SELECT pg_advisory_unlock(:i)"), {"i": _LOCK_ID})
            db.commit()


async def _loop() -> None:
    await asyncio.sleep(30)  # let the API finish starting
    while True:
        try:
            n = await asyncio.to_thread(run_cycle)
            if n:
                log.info("scheduled sync ran %d source(s)", n)
        except Exception:
            log.exception("scheduled sync cycle failed")
        await asyncio.sleep(max(5, settings.sync_check_minutes) * 60)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(_loop()) if settings.sync_scheduler_enabled else None
    if task:
        log.info("external-source scheduler enabled (every %d min)", settings.sync_check_minutes)
    try:
        yield
    finally:
        if task:
            task.cancel()
