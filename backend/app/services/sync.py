"""External opportunity synchronisation. Records land as pending_review; nothing is published automatically.
Run from the Coordinator UI or from a scheduler:  python -m app.services.sync   (e.g. Windows Task Scheduler every 24 h)."""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations import jobicy
from app.integrations.policy import KEEP_TYPES, due  # noqa: F401  (due is re-exported for the CLI)
from app.models import ExternalSource, Opportunity, Organisation, SyncRun
from app.domain.opportunities import normalize_name, normalize_title

log = logging.getLogger("sync")
DEFAULT_SOURCES = [
    ("jobicy", "Jobicy (remote jobs API)", "Public API; endpoint format unverified offline. Review the terms, tick 'terms reviewed', then enable. Remote listings are not assumed to accept applicants from Pakistan."),
    ("remotive", "Remotive", "Connector NOT implemented. Terms require attribution, a 24-hour delay and forbid some redistribution. Keep disabled until reviewed."),
    ("arbeitnow", "Arbeitnow", "Connector NOT implemented. Permission to reuse the data is unconfirmed. Keep disabled."),
]
def ensure_sources(db: Session) -> list[ExternalSource]:
    have = {s.key for s in db.scalars(select(ExternalSource))}
    for key, name, note in DEFAULT_SOURCES:
        if key not in have:
            db.add(ExternalSource(key=key, name=name, note=note, enabled=False, permitted=False))
    db.flush()
    return list(db.scalars(select(ExternalSource).order_by(ExternalSource.key)))


def run_sync(db: Session, key: str, fetcher=None, now: datetime | None = None) -> SyncRun:
    """One synchronisation run. A failure is recorded and never raised, so one bad source cannot stop the others."""
    now = now or datetime.now(timezone.utc)
    src = db.get(ExternalSource, key)
    run = SyncRun(source_key=key)
    db.add(run)
    db.flush()
    try:
        if src is None or not (src.enabled and src.permitted):
            raise jobicy.SourceError("Source is disabled or its terms have not been marked as reviewed.")
        if key != "jobicy":
            raise jobicy.SourceError("No connector is implemented for this source.")
        if src.last_run_at is not None and now - src.last_run_at < timedelta(hours=jobicy.MIN_INTERVAL_HOURS):
            raise jobicy.SourceError("Rate limit: this source was synchronised less than an hour ago.")
        records, invalid = jobicy.parse_payload((fetcher or jobicy.fetch)())
        run.fetched, run.invalid = len(records) + invalid, invalid
        for n in records:
            e = jobicy.enrich(n)
            if e["opportunity_type"] not in KEEP_TYPES:
                run.invalid += 1  # filtered: not student-level
                continue
            existing = db.scalar(select(Opportunity).where(Opportunity.source_name == key, Opportunity.external_source_id == e["external_source_id"]))
            if existing is not None:
                changed = False
                for f in ("title", "description", "application_url"):
                    if getattr(existing, f) != e[f]:
                        setattr(existing, f, e[f]); changed = True
                existing.last_verified_at = now
                run.updated += int(changed)
                run.duplicates += int(not changed)
                continue
            okey, nt = jobicy.dup_key(n.company, n.title)
            org = db.scalar(select(Organisation).where(Organisation.normalized_name == okey))
            if org is None:
                org = Organisation(name=n.company[:200], normalized_name=okey, source_type="external", verification_status="unverified")
                db.add(org)
                db.flush()
            elif db.scalar(select(Opportunity.id).where(Opportunity.organisation_id == org.id, Opportunity.normalized_title == nt, Opportunity.status != "archived")):
                run.duplicates += 1  # same vacancy already known (e.g. entered manually): flagged, not merged
                continue
            db.add(Opportunity(organisation_id=org.id, normalized_title=nt, application_method="external", status="pending_review",
                               source_name=key, last_verified_at=now, **{k: v for k, v in e.items()}))
            run.created += 1
        run.ok = True
        src.last_run_at = now
    except jobicy.SourceError as ex:
        run.ok, run.error = False, str(ex)[:300]
    except Exception:  # unexpected: record, keep going
        log.exception("sync failed for %s", key)
        db.rollback()
        run = SyncRun(source_key=key, ok=False, error="Unexpected error; see server log.")
        db.add(run)
    db.commit()
    return run


def main() -> None:
    from app.db import SessionLocal
    with SessionLocal() as db:
        now = datetime.now(timezone.utc)
        for s in ensure_sources(db):
            if due(s, now):
                r = run_sync(db, s.key)
                print(s.key, "ok" if r.ok else f"failed: {r.error}", f"fetched={r.fetched} new={r.created} updated={r.updated}")
        db.commit()


if __name__ == "__main__":
    main()
