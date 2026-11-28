"""External internship integration under the strict policy: filtering, storage, coordinator approval, student visibility."""
import uuid
from datetime import date, timedelta

from sqlalchemy import delete, select

from app.db import SessionLocal
from app.models import ExternalSource, Opportunity, Organisation, SyncRun
from app.services import sync
from tests.test_auth import auth_header, client

TAG = uuid.uuid4().hex[:6]


def _job(i, title, company, location, snippet, jtype=""):
    return {"id": f"{TAG}-{i}", "title": title, "company": company, "location": location, "snippet": snippet,
            "link": f"https://jooble.org/desc/{TAG}{i}", "type": jtype, "salary": "", "updated": "2026-08-01T00:00:00"}


def _payload():
    return {"totalCount": 6, "jobs": [
        _job(1, "Backend Intern", f"Alpha{TAG} Pvt Ltd", "Islamabad", "<b>Internship</b> lasting 8 weeks. Python, SQL."),
        _job(2, "Data Intern", f"Beta{TAG} Ltd", "Lahore", "Learn data analysis with us. Python, SQL."),
        _job(3, "Sales Executive", f"Gamma{TAG}", "Islamabad", "Permanent position"),
        _job(4, "Software Intern", f"Delta{TAG}", "Karachi", "A 6 month internship program."),
        _job(5, "Remote Intern", f"Eps{TAG}", "Remote", "8 week internship, remote."),
        _job(6, "Web Intern", f"Zeta{TAG}", "Rawalpindi", "Internship program duration: 6-8 weeks", "Internship"),
    ]}


def _enable(db, on=True):
    sync.ensure_sources(db)
    s = db.get(ExternalSource, "jooble")
    s.enabled = s.permitted = on
    s.last_run_at = None
    db.commit()


def _cleanup():
    with SessionLocal() as db:
        orgs = list(db.scalars(select(Organisation.id).where(Organisation.name.like(f"%{TAG}%"))))
        db.execute(delete(Opportunity).where(Opportunity.organisation_id.in_(orgs)))
        db.execute(delete(Organisation).where(Organisation.id.in_(orgs)))
        db.execute(delete(SyncRun).where(SyncRun.source_key == "jooble"))
        _enable(db, False)


def test_strict_filtering_pending_review_and_duplicate_prevention():
    try:
        with SessionLocal() as db:
            _enable(db)
            r1 = sync.run_sync(db, "jooble", fetcher=_payload)
            assert r1.ok, r1.error
            assert r1.created == 3  # Alpha (verified), Beta (unverified), Zeta (verified)
            assert r1.stats["not_internship"] == 1 and r1.stats["duration_out_of_range"] == 1 and r1.stats["not_eligible"] == 1
            assert r1.stats["needs_duration_verification"] == 1
            db.get(ExternalSource, "jooble").last_run_at = None
            db.commit()
            r2 = sync.run_sync(db, "jooble", fetcher=_payload)  # same payload again: nothing new
            assert r2.ok and r2.created == 0 and r2.duplicates == 3
            rows = {o.title: o for o in db.scalars(select(Opportunity).where(Opportunity.source_name == "jooble",
                                                                           Opportunity.external_source_id.like(f"{TAG}%")))}
            assert set(rows) == {"Backend Intern", "Data Intern", "Web Intern"}
            assert all(o.status == "pending_review" for o in rows.values())
            a, b = rows["Backend Intern"], rows["Data Intern"]
            assert (a.duration_status, a.duration_weeks, a.duration_source) == ("verified", 8, "description")
            assert "8 weeks" in a.duration_basis
            assert (b.duration_status, b.duration_weeks) == ("unverified", None)  # never invented
            assert a.eligibility_status == "confirmed" and a.application_url.startswith("https://jooble.org/")
            assert a.stipend is None and a.application_deadline is None
    finally:
        pass

    c, s = auth_header("coordinator"), auth_header("student")
    ids = {o.title: o.id for o in _opps()}
    # nothing is visible to students until approved + published
    assert client.get(f"/api/opportunities/{ids['Backend Intern']}", headers=s).status_code == 404
    # unverified duration can never be approved
    r = client.post(f"/api/coordinator/opportunities/{ids['Data Intern']}/status", json={"status": "approved"}, headers=c)
    assert r.status_code == 409 and "Duration Verification Required" in r.text
    # coordinator dashboard fields
    d = client.get(f"/api/coordinator/opportunities?q={TAG}&duration_status=unverified", headers=c).json()
    assert d["total"] == 1 and d["items"][0]["needs_duration_verification"] is True
    item = d["items"][0]
    for k in ("duration_status", "location", "eligibility_note", "organisation", "stipend", "application_deadline", "source_url"):
        assert k in item
    assert client.get("/api/coordinator/opportunities/summary", headers=c).json()["needs_duration_verification"] >= 1
    # out-of-policy durations are refused; a coordinator-verified 7 weeks is accepted
    assert client.patch(f"/api/coordinator/opportunities/{ids['Data Intern']}", json={"duration_weeks": 12}, headers=c).status_code == 422
    r = client.patch(f"/api/coordinator/opportunities/{ids['Data Intern']}", json={"duration_weeks": 7, "duration_evidence": "Employer e-mail 1 Aug"}, headers=c)
    assert r.status_code == 200 and r.json()["duration_status"] == "verified" and r.json()["duration_source"] == "coordinator"
    for t in ("Backend Intern", "Data Intern", "Web Intern"):
        for st in ("approved", "published"):
            assert client.post(f"/api/coordinator/opportunities/{ids[t]}/status", json={"status": st}, headers=c).status_code == 200
    # students: Islamabad/Rawalpindi before Lahore, search + city filter work
    res = client.get(f"/api/opportunities?q={TAG}&size=50", headers=s).json()
    assert [i["title"] for i in res["items"]][-1] == "Data Intern" and res["total"] == 3
    assert client.get(f"/api/opportunities?q={TAG}&city=lahore", headers=s).json()["total"] == 1
    # deadline passed -> hidden; archive -> hidden
    with SessionLocal() as db:
        db.get(Opportunity, ids["Backend Intern"]).application_deadline = date.today() - timedelta(days=1)
        db.commit()
    assert client.get(f"/api/opportunities?q={TAG}", headers=s).json()["total"] == 2
    assert client.post(f"/api/coordinator/opportunities/{ids['Web Intern']}/status", json={"status": "archived"}, headers=c).status_code == 200
    assert client.get(f"/api/opportunities?q={TAG}", headers=s).json()["total"] == 1
    # pending record can be archived by the coordinator too
    _cleanup()


def _opps():
    with SessionLocal() as db:
        return list(db.scalars(select(Opportunity).where(Opportunity.source_name == "jooble", Opportunity.external_source_id.like(f"{TAG}%"))))


def test_jooble_unconfigured_reports_clearly_and_hides_key():
    from app.integrations import jooble
    from app.integrations.jobicy import SourceError
    import pytest
    from app.core.config import settings
    old = settings.jooble_api_key
    settings.jooble_api_key = ""
    try:
        with pytest.raises(SourceError, match="JOOBLE_API_KEY"):
            jooble.fetch_candidates()
        settings.jooble_api_key = "super-secret-key"
        assert "super-secret-key" not in str(jooble.status_summary())
        calls = []

        def op(req, timeout):
            calls.append(req.full_url)
            import io, urllib.error
            raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, io.BytesIO())
        with pytest.raises(SourceError) as e:
            jooble.fetch_candidates(opener=op)
        assert "super-secret-key" not in str(e.value) and len(calls) == 1
    finally:
        settings.jooble_api_key = old


def test_students_cannot_use_coordinator_endpoints():
    s = auth_header("student")
    assert client.get("/api/coordinator/opportunities/summary", headers=s).status_code == 403
    assert client.post("/api/coordinator/sources/jooble/sync", headers=s).status_code == 403
