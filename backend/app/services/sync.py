"""External opportunity synchronisation under the STRICT internship policy (app.domain.internship_policy).

Every record is evaluated before it is stored: not an internship, duration explicitly outside 6-8 weeks, or an
international remote role that is not open to applicants from Pakistan -> counted and discarded. Everything that passes
lands as `pending_review`; a missing/unclear duration is stored as `unverified` ("Duration Verification Required") and
can never be approved until the Coordinator confirms it. Nothing is published automatically.

Run from the Coordinator UI, from the optional in-process scheduler (SYNC_SCHEDULER_ENABLED=true) or from a scheduler:
    python -m app.services.sync        (e.g. Windows Task Scheduler every 24 h)
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.domain import internship_policy as pol
from app.integrations import jobicy, jooble, org_api
from app.integrations.policy import KEEP_TYPES, due  # noqa: F401  (due is re-exported for the CLI)
from app.models import ExternalSource, Opportunity, Organisation, SyncRun

log = logging.getLogger("sync")
IMPLEMENTED_SOURCES = {"jobicy", "jooble", "org_api"}
DEFAULT_SOURCES = [
    ("jobicy", "Jobicy (remote jobs API)", "Public API, no key. Only internship-tagged listings are requested and kept; remote roles are kept only when the source says applicants from Pakistan are eligible. Review the terms, tick 'terms reviewed', then enable."),
    ("jooble", "Jooble (job-search API)", "Needs a free API key (https://jooble.org/api/about) in JOOBLE_API_KEY. Searches internship keywords in Islamabad, Rawalpindi and other Pakistani cities; only 6-8 week internships are kept."),
    ("org_api", "Configured Organisation API (.env)", "Configurable external organisation/opportunity API adapter (set ORG_API_BASE_URL and ORG_API_KEY in backend/.env). Syncs organisations and internships without creating duplicates."),
    ("remotive", "Remotive", "Connector NOT implemented. Terms require attribution, a 24-hour delay and forbid some redistribution. Keep disabled until reviewed."),
    ("arbeitnow", "Arbeitnow", "Connector NOT implemented. General job board without reliable internship data. Keep disabled."),
]


def ensure_sources(db: Session) -> list[ExternalSource]:
    have = {s.key for s in db.scalars(select(ExternalSource))}
    for key, name, note in DEFAULT_SOURCES:
        if key not in have:
            db.add(ExternalSource(key=key, name=name, note=note, enabled=False, permitted=False))
    db.flush()
    return list(db.scalars(select(ExternalSource).order_by(ExternalSource.key)))


def evaluate_record(n: jobicy.Normalised, source: str) -> pol.Verdict:
    """Jobicy lists only remote jobs and its `jobGeo` is the eligible region; other sources give a location."""
    geo = n.location if source == "jobicy" else None
    return pol.evaluate(n.title, n.employment_types, n.description, n.location, geo, n.structured_weeks)


def build_fields(n: jobicy.Normalised, v: pol.Verdict, source: str) -> dict:
    """Opportunity columns: source facts + clearly separated policy results. Unknown values stay None (never invented)."""
    e = jobicy.enrich(n)
    remote, dur, place = v.place.remote, v.duration, v.place
    location = e["location"] if source == "jobicy" else ((f"{n.location} (Remote)" if remote and n.location else n.location) or None)
    e.update({
        "location": location, "work_mode": "remote" if remote else "unknown", "opportunity_type": "internship",
        "stipend": n.salary,
        "duration_weeks": dur.weeks if dur.status == pol.VERIFIED else None,
        "duration_status": pol.VERIFIED if dur.status == pol.VERIFIED else pol.UNVERIFIED,
        "duration_basis": dur.basis[:1000], "duration_source": dur.source,
        "eligibility_status": place.eligibility, "eligibility_note": place.note[:400],
        "classification": {"inferred": True, "internship_check": "title/type says internship", "location_tier": place.tier,
                           "skills_inferred": e["required_skills"], "source_location": n.location, "source_published": n.published},
    })
    return e


def _bump(stats: dict, key: str) -> None:
    stats[key] = stats.get(key, 0) + 1


def _ingest(db: Session, key: str, n: jobicy.Normalised, run: SyncRun, stats: dict, now: datetime,
            org: Organisation | None = None) -> None:
    v = evaluate_record(n, key)
    if not v.accepted:
        _bump(stats, v.reason or "rejected")
        run.invalid += 1
        return
    f = build_fields(n, v, key)
    existing = db.scalar(select(Opportunity).where(Opportunity.source_name == key, Opportunity.external_source_id == f["external_source_id"]))
    if existing is not None:
        changed = False
        for col in ("title", "description", "application_url", "stipend"):
            if f.get(col) is not None and getattr(existing, col) != f[col]:
                setattr(existing, col, f[col]); changed = True
        if existing.duration_source != "coordinator":  # a Coordinator-confirmed duration is never overwritten
            for col in ("duration_weeks", "duration_status", "duration_basis", "duration_source"):
                if getattr(existing, col) != f[col]:
                    setattr(existing, col, f[col]); changed = True
        existing.last_verified_at = now
        run.updated += int(changed)
        run.duplicates += int(not changed)
        return
    okey, nt = jobicy.dup_key(n.company, n.title)
    try:
        with db.begin_nested():  # savepoint: a unique-index race only skips this record
            o = org
            if o is None:
                o = db.scalar(select(Organisation).where(Organisation.normalized_name == okey))
                if o is None:
                    o = Organisation(name=n.company[:200], normalized_name=okey, source_type="external", verification_status="unverified")
                    db.add(o)
                    db.flush()
            if db.scalar(select(Opportunity.id).where(Opportunity.organisation_id == o.id, Opportunity.normalized_title == nt, Opportunity.status != "archived")):
                run.duplicates += 1  # same vacancy already known (other source / manual): flagged, not merged
                return
            db.add(Opportunity(organisation_id=o.id, normalized_title=nt, application_method="external", status="pending_review",
                               source_name=key, last_verified_at=now, **f))
            db.flush()
        run.created += 1
        if f["duration_status"] != pol.VERIFIED:
            _bump(stats, "needs_duration_verification")
    except IntegrityError:
        run.duplicates += 1


def run_sync(db: Session, key: str, fetcher=None, now: datetime | None = None) -> SyncRun:
    """One synchronisation run. A failure is recorded and never raised, so one bad source cannot stop the others."""
    now = now or datetime.now(timezone.utc)
    src = db.get(ExternalSource, key)
    run = SyncRun(source_key=key)
    db.add(run)
    db.flush()
    stats: dict = {}
    try:
        if src is None or not (src.enabled and src.permitted):
            raise jobicy.SourceError("Source is disabled or its terms have not been marked as reviewed.")
        if key not in IMPLEMENTED_SOURCES:
            raise jobicy.SourceError("No connector is implemented for this source.")
        if src.last_run_at is not None and now - src.last_run_at < timedelta(hours=jobicy.MIN_INTERVAL_HOURS):
            raise jobicy.SourceError("Rate limit: this source was synchronised less than an hour ago.")
        if not db.scalar(text("SELECT pg_try_advisory_xact_lock(hashtext(:k))"), {"k": f"sync:{key}"}):
            raise jobicy.SourceError("Another synchronisation of this source is already running.")
        if key == "org_api":
            orgs, invalid = org_api.fetch_all() if fetcher is None else org_api.parse_org_payload(fetcher())[:2]
            run.fetched, run.invalid = sum(len(o.opportunities) for o in orgs) + len(orgs) + invalid, invalid
            for o in orgs:
                existing_org = db.scalar(select(Organisation).where(Organisation.normalized_name == o.normalized_name))
                if existing_org is None:
                    existing_org = Organisation(
                        name=o.name[:200], normalized_name=o.normalized_name, website_url=o.website_url,
                        careers_url=o.careers_url, description=o.description, industry=o.industry,
                        city=o.city, country=o.country, source_type="external", verification_status="unverified")
                    db.add(existing_org)
                    db.flush()
                    run.created += 1
                else:
                    changed = False
                    for attr in ("website_url", "careers_url", "description", "industry", "city", "country"):
                        val = getattr(o, attr)
                        if val and not getattr(existing_org, attr):
                            setattr(existing_org, attr, val)
                            changed = True
                    run.updated += int(changed)
                    run.duplicates += int(not changed)
                for n in o.opportunities:
                    _ingest(db, key, n, run, stats, now, org=existing_org)
        else:
            if key == "jooble":
                records, invalid = jooble.fetch_candidates() if fetcher is None else jooble.parse_payload(fetcher())[:2]
            else:
                records, invalid = jobicy.parse_payload((fetcher or jobicy.fetch_internships)())
            run.fetched, run.invalid = len(records) + invalid, invalid
            for n in records:
                _ingest(db, key, n, run, stats, now)
        run.ok = True
        src.last_run_at = now
        log.info("sync %s ok: fetched=%d created=%d updated=%d duplicates=%d filtered=%s", key, run.fetched, run.created,
                 run.updated, run.duplicates, stats)
    except jobicy.SourceError as ex:
        run.ok, run.error = False, str(ex)[:300]
        log.warning("sync %s failed: %s", key, run.error)
    except Exception:  # unexpected: record, keep going
        log.exception("sync failed for %s", key)
        db.rollback()
        run = SyncRun(source_key=key, ok=False, error="Unexpected error; see server log.")
        db.add(run)
    run.stats = stats or None
    db.commit()
    return run


def run_due(db: Session, now: datetime | None = None) -> list[SyncRun]:
    now = now or datetime.now(timezone.utc)
    runs = []
    for s in ensure_sources(db):
        if s.key in IMPLEMENTED_SOURCES and due(s, now):
            runs.append(run_sync(db, s.key, now=now))
    db.commit()
    return runs


def main() -> None:
    from app.db import SessionLocal
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    with SessionLocal() as db:
        for r in run_due(db):
            print(r.source_key, "ok" if r.ok else f"failed: {r.error}", f"fetched={r.fetched} new={r.created} updated={r.updated}", r.stats or "")


if __name__ == "__main__":
    main()
