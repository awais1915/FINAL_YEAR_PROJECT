"""External opportunity synchronisation under the internship policy (app.domain.internship_policy).

Every fetched row gets exactly one outcome, recorded per record in SyncRun.stats["records"]:
  eligible              new, kept as pending_review, duration verified 6-8 weeks and Pakistan eligibility confirmed
  pending_verification  new, kept as pending_review with review flags ("Duration Verification Required",
                        "eligibility unconfirmed", ...). Never visible to students until a Coordinator confirms the
                        duration (services.visibility requires a verified 6-8 week duration).
  rejected              confirmed non-internship, confirmed duration outside 6-8 weeks, or the source restricts the role
                        to regions that exclude Pakistan
  duplicate             already stored from this source and unchanged, already known from another source/manual entry,
                        or returned twice by different queries in the same run
  updated               already stored from this source and its source facts changed
  failed                malformed row (missing id/title/company/safe URL) that cannot be processed
The run summary always satisfies: fetched == eligible + pending_verification + rejected + duplicate + updated + failed.
Nothing is published automatically and nothing previously fetched is ever deleted.

Run from the Coordinator UI, from the optional in-process scheduler (SYNC_SCHEDULER_ENABLED=true) or from a scheduler:
    python -m app.services.sync        (e.g. Windows Task Scheduler, at most hourly and not at minute :00)
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.domain import internship_policy as pol
from app.integrations import jobicy, jooble, org_api
from app.integrations.policy import due  # noqa: F401  (due is re-exported for the CLI)
from app.models import ExternalSource, Opportunity, Organisation, SyncRun

log = logging.getLogger("sync")
IMPLEMENTED_SOURCES = {"jobicy", "jooble", "org_api"}
REMOVED_SOURCES = ("arbeitnow",)
DEFAULT_SOURCES = [
    ("jobicy", "Jobicy (remote jobs API)", "Public API (GET https://jobicy.com/api/jobs), no key. Internship queries for geo=APAC and Anywhere. Fair use: at most one automated pass per hour; credit Jobicy and keep apply links on Jobicy. Review the terms, tick 'terms reviewed', then enable."),
    ("jooble", "Jooble (job-search API)", "Needs a free API key (https://pk.jooble.org/api/about) in JOOBLE_API_KEY. Searches internship keywords in Islamabad, Rawalpindi and other Pakistani cities; only verified 6-8 week internships are kept."),
    ("remotive", "Remotive", "Connector NOT implemented. Terms require attribution, a 24-hour delay and forbid some redistribution. Keep disabled until reviewed."),
]


def ensure_sources(db: Session) -> list[ExternalSource]:
    db.execute(delete(ExternalSource).where(ExternalSource.key.in_(REMOVED_SOURCES)))
    have = {s.key for s in db.scalars(select(ExternalSource))}
    for key, name, note in DEFAULT_SOURCES:
        if key not in have:
            db.add(ExternalSource(key=key, name=name, note=note, enabled=False, permitted=False))
    # Keep org_api row available in DB for backwards compatibility with the top Partner Organisation API Adapter card,
    # while the External Sources list returned to the UI only contains the configured DEFAULT_SOURCES (Jooble, Jobicy, Remotive).
    if "org_api" not in have:
        db.add(ExternalSource(key="org_api", name="Configured Organisation API (.env)",
                              note="Configurable external organisation/opportunity API adapter.", enabled=False, permitted=False))
    db.flush()
    allowed_keys = [k for k, _, _ in DEFAULT_SOURCES]
    return list(db.scalars(select(ExternalSource).where(ExternalSource.key.in_(allowed_keys)).order_by(ExternalSource.key)))


def evaluate_record(n: jobicy.Normalised, source: str) -> pol.Verdict:
    """Jobicy lists only remote jobs and its `jobGeo` is the eligible region; other sources give a location."""
    geo = n.location if source == "jobicy" else None
    return pol.evaluate(n.title, n.employment_types, n.description, n.location, geo, n.structured_weeks)


def build_fields(n: jobicy.Normalised, v: pol.Verdict, source: str) -> dict:
    """Opportunity columns: source facts + clearly separated policy results. Unknown values stay None (never invented)."""
    e = jobicy.enrich(n)
    dur, place = v.duration, v.place
    mode = pol.detect_work_mode(n.work_mode if n.work_mode != "unknown" else None, n.title, n.description, n.location, n.employment_types)
    if source == "jobicy" and mode == "unknown":
        mode = "remote"
    location = e["location"] if source == "jobicy" else ((f"{n.location} (Remote)" if mode == "remote" and n.location and "remote" not in n.location.lower() else n.location) or None)
    verified = dur.status == pol.VERIFIED and pol.duration_is_valid(dur.weeks)
    e.update({
        "location": location, "work_mode": mode, "opportunity_type": "internship",
        "stipend": n.salary,
        "duration_weeks": dur.weeks if verified else None,
        "duration_status": pol.VERIFIED if verified else pol.UNVERIFIED,
        "duration_basis": dur.basis[:1000], "duration_source": dur.source,
        "eligibility_status": place.eligibility, "eligibility_note": place.note[:400],
        "classification": {"inferred": True, "internship_check": v.detail, "review_flags": v.flags, "location_tier": place.tier,
                           "skills_inferred": e["required_skills"], "source_location": n.location, "source_published": n.published,
                           "employment_types": n.employment_types, "level": n.level,
                           **({"attribution": jobicy.ATTRIBUTION} if source == "jobicy" else {})},
    })
    return e


OUTCOMES = ("eligible", "pending_verification", "rejected", "duplicate", "updated", "failed")
MAX_RECORD_LOG = 1000  # per-run cap on the stored per-record decision list (counts are always complete)


class RunLog:
    """Per-run accounting: one outcome per fetched row, with a reason."""

    def __init__(self) -> None:
        self.summary = {k: 0 for k in OUTCOMES}
        self.reasons: dict[str, int] = {}
        self.flags: dict[str, int] = {}
        self.records: list[dict] = []
        self.truncated = False

    def add(self, outcome: str, reason: str, ext_id: str | None = None, title: str | None = None, detail: str | None = None,
            count: int = 1) -> None:
        self.summary[outcome] += count
        key = f"{outcome}:{reason}"
        self.reasons[key] = self.reasons.get(key, 0) + count
        if ext_id is not None or title is not None:
            if len(self.records) < MAX_RECORD_LOG:
                self.records.append({"id": ext_id, "title": (title or "")[:120], "outcome": outcome, "reason": reason,
                                     **({"detail": detail[:200]} if detail else {})})
            else:
                self.truncated = True

    def flag(self, names: list[str]) -> None:
        for f in names:
            self.flags[f] = self.flags.get(f, 0) + 1

    def as_stats(self, fetched: int, meta: dict | None) -> dict:
        accounted = sum(self.summary.values())
        # legacy flat counters kept for older UI builds / reports
        legacy = {r.split(":", 1)[1]: c for r, c in self.reasons.items() if r.startswith("rejected:")}
        if self.flags.get(pol.FLAG_DURATION):
            legacy["needs_duration_verification"] = self.flags[pol.FLAG_DURATION]
        return {**legacy, "summary": {"fetched": fetched, **self.summary, "unaccounted": fetched - accounted},
                "skip_reasons": dict(sorted(self.reasons.items())), "review_flags": self.flags, "fetch": meta or {},
                "records": self.records, "records_truncated": self.truncated}


def _ingest(db: Session, key: str, n: jobicy.Normalised, run: SyncRun, rl: RunLog, now: datetime,
            org: Organisation | None = None) -> None:
    v = evaluate_record(n, key)
    if not v.accepted:
        rl.add("rejected", v.reason or "rejected", n.external_id, n.title, v.detail)
        return
    f = build_fields(n, v, key)
    existing = db.scalar(select(Opportunity).where(Opportunity.source_name == key, Opportunity.external_source_id == f["external_source_id"]))
    if existing is not None:
        changed = False
        for col in ("title", "description", "application_url", "stipend", "eligibility_status", "eligibility_note"):
            if f.get(col) is not None and getattr(existing, col) != f[col]:
                setattr(existing, col, f[col]); changed = True
        if existing.duration_source != "coordinator":  # a Coordinator-confirmed duration is never overwritten
            for col in ("duration_weeks", "duration_status", "duration_basis", "duration_source"):
                if getattr(existing, col) != f[col]:
                    setattr(existing, col, f[col]); changed = True
        existing.last_verified_at = now
        if changed:
            rl.add("updated", "source_facts_changed", n.external_id, n.title)
        else:
            rl.add("duplicate", "already_stored_unchanged", n.external_id, n.title)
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
                rl.add("duplicate", "same_vacancy_from_other_source_or_manual", n.external_id, n.title)  # flagged, not merged
                return
            db.add(Opportunity(organisation_id=o.id, normalized_title=nt, application_method="external", status="pending_review",
                               source_name=key, last_verified_at=now, **f))
            db.flush()
    except IntegrityError:
        rl.add("duplicate", "concurrent_insert", n.external_id, n.title)
        return
    if v.flags:
        rl.flag(v.flags)
        rl.add("pending_verification", "+".join(v.flags), n.external_id, n.title, v.detail)
    else:
        rl.add("eligible", "verified_duration_and_eligibility", n.external_id, n.title)


def run_sync(db: Session, key: str, fetcher=None, now: datetime | None = None) -> SyncRun:
    """One synchronisation run. A failure is recorded and never raised, so one bad source cannot stop the others."""
    now = now or datetime.now(timezone.utc)
    src = db.get(ExternalSource, key)
    run = SyncRun(source_key=key)
    db.add(run)
    db.flush()
    rl = RunLog()
    meta: dict = {}
    fetched = 0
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
            fetched = sum(len(o.opportunities) for o in orgs) + invalid
            meta = {"organisations": len(orgs)}
            if invalid:
                rl.add("failed", "invalid_organisation_or_opportunity_record", count=invalid)
            for o in orgs:
                existing_org = db.scalar(select(Organisation).where(Organisation.normalized_name == o.normalized_name))
                if existing_org is None:
                    existing_org = Organisation(
                        name=o.name[:200], normalized_name=o.normalized_name, website_url=o.website_url,
                        careers_url=o.careers_url, description=o.description, industry=o.industry,
                        city=o.city, country=o.country, source_type="external", verification_status="unverified")
                    db.add(existing_org)
                    db.flush()
                    meta["organisations_created"] = meta.get("organisations_created", 0) + 1
                else:
                    meta["organisations_existing"] = meta.get("organisations_existing", 0) + 1
                    for attr in ("website_url", "careers_url", "description", "industry", "city", "country"):
                        val = getattr(o, attr)
                        if val and not getattr(existing_org, attr):
                            setattr(existing_org, attr, val)
                for n in o.opportunities:
                    _ingest(db, key, n, run, rl, now, org=existing_org)
        else:
            if key == "jooble":
                if fetcher is None:
                    records, skipped, meta = jooble.fetch_candidates_detailed()
                else:
                    records, skipped, _total = jooble.parse_payload_detailed(fetcher())
            else:
                payload = (fetcher or jobicy.fetch_internships)()
                meta = dict(payload.get("meta") or {}) if isinstance(payload, dict) else {}
                records, skipped = jobicy.parse_payload_detailed(payload)
            cross = int(meta.get("cross_query_duplicates") or 0)
            fetched = len(records) + len(skipped) + cross
            if cross:
                rl.add("duplicate", "returned_by_more_than_one_query", count=cross)
            for sk in skipped:
                rl.add("failed", sk["reason"], sk.get("id") or "-", sk.get("title"))
            for n in records:
                _ingest(db, key, n, run, rl, now)
        run.ok = True
        src.last_run_at = now
    except jobicy.SourceError as ex:
        run.ok, run.error = False, str(ex)[:300]
        log.warning("sync[%s] failed: %s", key, run.error)
    except Exception:  # unexpected: record, keep going
        log.exception("sync failed for %s", key)
        db.rollback()
        run = SyncRun(source_key=key, ok=False, error="Unexpected error; see server log.")
        db.add(run)
        rl, fetched = RunLog(), 0
    sm = rl.summary
    run.fetched = fetched
    run.created = sm["eligible"] + sm["pending_verification"]
    run.updated = sm["updated"]
    run.duplicates = sm["duplicate"]
    if key == "org_api" and run.ok:  # organisation records are counted too (they have no opportunity rows of their own)
        run.created += int((meta or {}).get("organisations_created", 0))
        run.duplicates += int((meta or {}).get("organisations_existing", 0))
    run.invalid = sm["rejected"] + sm["failed"]  # legacy "skipped" column
    run.stats = rl.as_stats(fetched, meta) if run.ok or fetched else None
    if run.ok:
        log.info("sync[%s] ok: fetched=%d eligible=%d pending_verification=%d rejected=%d duplicate=%d updated=%d failed=%d reasons=%s",
                 key, fetched, sm["eligible"], sm["pending_verification"], sm["rejected"], sm["duplicate"], sm["updated"], sm["failed"],
                 run.stats["skip_reasons"])
        if run.stats["summary"]["unaccounted"]:
            log.error("sync[%s]: %d fetched rows have no recorded outcome", key, run.stats["summary"]["unaccounted"])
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
            sm = (r.stats or {}).get("summary", {})
            print(r.source_key, "ok" if r.ok else f"failed: {r.error}",
                  " ".join(f"{k}={sm.get(k, 0)}" for k in ("fetched", *OUTCOMES)), (r.stats or {}).get("skip_reasons", ""))


if __name__ == "__main__":
    main()
