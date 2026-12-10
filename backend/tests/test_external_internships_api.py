"""External internship integration: filtering, review queue (Duration Verification Required), coordinator approval, bulk approval, student visibility."""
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
    return {"totalCount": 8, "jobs": [
        _job(1, "Backend Intern", f"Alpha{TAG} Pvt Ltd", "Islamabad", "<b>Internship</b> lasting 8 weeks. On-site in Islamabad. Python, SQL."),
        _job(2, "Data Intern", f"Beta{TAG} Ltd", "Lahore", "Learn data analysis with us. Python, SQL."),  # unknown duration -> review queue
        _job(3, "Sales Executive", f"Gamma{TAG}", "Islamabad", "Permanent position"),  # not internship -> rejected
        _job(4, "Software Intern", f"Delta{TAG}", "Karachi", "A 6 month internship program."),  # > 8 weeks -> rejected
        _job(5, "Short Intern", f"Short{TAG}", "Lahore", "A 4 week internship program."),  # < 6 weeks -> rejected
        _job(6, "Remote Intern", f"Eps{TAG}", "Remote", "8 week internship, remote."),  # region not stated -> review queue (eligibility unconfirmed)
        _job(7, "Hybrid Web Intern", f"Zeta{TAG}", "Rawalpindi", "Hybrid internship program duration: 6-8 weeks", "Internship"),
        _job(8, "Remote AI Intern", f"Eta{TAG}", "Pakistan (Remote)", "Remote internship lasting 7 weeks for students in Pakistan", "Internship"),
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


def test_filtering_review_queue_work_modes_and_bulk_approval():
    with SessionLocal() as db:
        _enable(db)
        r1 = sync.run_sync(db, "jooble", fetcher=_payload)
        assert r1.ok, r1.error
        sm = r1.stats["summary"]
        # Only confirmed non-internships and confirmed out-of-range durations are rejected automatically
        assert sm == {"fetched": 8, "eligible": 3, "pending_verification": 2, "rejected": 3, "duplicate": 0, "updated": 0,
                      "failed": 0, "unaccounted": 0}, sm
        assert r1.created == 5
        assert r1.stats["not_internship"] == 1
        assert r1.stats["duration_out_of_range"] == 2
        assert r1.stats["review_flags"]["duration_verification_required"] == 1
        assert r1.stats["review_flags"]["eligibility_unconfirmed"] == 1
        assert all(rec["reason"] for rec in r1.stats["records"])  # every record has a reason
        db.get(ExternalSource, "jooble").last_run_at = None
        db.commit()
        r2 = sync.run_sync(db, "jooble", fetcher=_payload)  # same payload again: nothing new, nothing deleted
        assert r2.ok and r2.created == 0 and r2.duplicates == 5
        rows = {o.title: o for o in db.scalars(select(Opportunity).where(Opportunity.source_name == "jooble",
                                                                       Opportunity.external_source_id.like(f"{TAG}%")))}
        assert set(rows) == {"Backend Intern", "Hybrid Web Intern", "Remote AI Intern", "Data Intern", "Remote Intern"}
        assert all(o.status == "pending_review" for o in rows.values())
        assert rows["Data Intern"].duration_status == "unverified" and rows["Data Intern"].duration_weeks is None
        assert rows["Remote Intern"].eligibility_status == "unconfirmed"
        assert rows["Backend Intern"].work_mode == "onsite"
        assert rows["Hybrid Web Intern"].work_mode == "hybrid"
        assert rows["Remote AI Intern"].work_mode == "remote"

    c, s = auth_header("coordinator"), auth_header("student")
    # Arbeitnow is completely removed from External Sources
    src_keys = {x["key"] for x in client.get("/api/coordinator/sources", headers=c).json()["items"]}
    assert src_keys == {"jobicy", "jooble", "remotive"} and "arbeitnow" not in src_keys

    ids = {o.title: o.id for o in _opps()}
    # nothing is visible to students until approved + published
    assert client.get(f"/api/opportunities/{ids['Backend Intern']}", headers=s).status_code == 404
    # coordinator review queue shows every kept record, including "Duration Verification Required"
    coord_list = client.get(f"/api/coordinator/opportunities?q={TAG}&size=50", headers=c).json()
    assert coord_list["total"] == 5
    for item in coord_list["items"]:
        for k in ("duration_status", "work_mode", "location", "eligibility_note", "organisation", "stipend", "application_deadline",
                  "source_url", "needs_duration_verification", "needs_eligibility_check"):
            assert k in item
    assert client.get(f"/api/coordinator/opportunities?q={TAG}&duration_status=unverified", headers=c).json()["total"] == 1
    assert client.get(f"/api/coordinator/opportunities?q={TAG}&eligibility=unconfirmed", headers=c).json()["total"] == 1
    # an unverified duration can never be approved or published
    r_bad = client.post(f"/api/coordinator/opportunities/{ids['Data Intern']}/status", json={"status": "published"}, headers=c)
    assert r_bad.status_code in (409, 422)
    # Approve-All never publishes unconfirmed Pakistan eligibility
    summ = client.get("/api/coordinator/opportunities/summary", headers=c).json()
    assert summ["needs_duration_verification"] >= 1 and summ["needs_eligibility_check"] >= 1
    # the Coordinator verifies the duration with evidence -> becomes approvable
    r_ver = client.patch(f"/api/coordinator/opportunities/{ids['Data Intern']}",
                         json={"duration_weeks": 8, "duration_evidence": "Confirmed by e-mail with HR"}, headers=c)
    assert r_ver.status_code == 200 and r_ver.json()["duration_status"] == "verified"
    r_el = client.patch(f"/api/coordinator/opportunities/{ids['Remote Intern']}", json={"eligibility_confirmed": True}, headers=c)
    assert r_el.status_code == 422  # evidence is required

    # Individual actions: Approve & publish directly from pending_review -> published
    r_pub = client.post(f"/api/coordinator/opportunities/{ids['Backend Intern']}/status", json={"status": "published"}, headers=c)
    assert r_pub.status_code == 200 and r_pub.json()["status"] == "published"

    # Bulk approval of selected ids (Zeta + Eta)
    r_bulk = client.post("/api/coordinator/opportunities/bulk-status",
                         json={"ids": [ids["Hybrid Web Intern"], ids["Remote AI Intern"]], "status": "published"}, headers=c)
    assert r_bulk.status_code == 200 and r_bulk.json()["updated"] == 2 and r_bulk.json()["skipped"] == 0

    # students: Islamabad/Rawalpindi before Pakistan (Remote), search + city + work_mode filter work.
    # Data Intern (verified now but still pending_review) and Remote Intern (pending) stay hidden.
    res = client.get(f"/api/opportunities?q={TAG}&size=50", headers=s).json()
    assert res["total"] == 3
    assert client.get(f"/api/opportunities?q={TAG}&work_mode=hybrid", headers=s).json()["total"] == 1
    assert client.get(f"/api/opportunities?q={TAG}&work_mode=remote", headers=s).json()["total"] == 1
    assert client.get(f"/api/opportunities?q={TAG}&work_mode=onsite", headers=s).json()["total"] == 1

    # deadline passed -> hidden; archive -> hidden
    with SessionLocal() as db:
        db.get(Opportunity, ids["Backend Intern"]).application_deadline = date.today() - timedelta(days=1)
        db.commit()
    assert client.get(f"/api/opportunities?q={TAG}", headers=s).json()["total"] == 2
    assert client.post(f"/api/coordinator/opportunities/{ids['Hybrid Web Intern']}/status", json={"status": "archived"}, headers=c).status_code == 200
    assert client.get(f"/api/opportunities?q={TAG}", headers=s).json()["total"] == 1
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
        v = jooble.verify_connection("internship", "Islamabad", opener=op)
        assert v["ok"] is False and v["http_status"] == 403 and "super-secret-key" not in str(v)
    finally:
        settings.jooble_api_key = old


def test_students_cannot_use_coordinator_endpoints():
    s = auth_header("student")
    assert client.get("/api/coordinator/opportunities/summary", headers=s).status_code == 403
    assert client.post("/api/coordinator/opportunities/bulk-status", json={"approve_all_eligible": True}, headers=s).status_code == 403
    assert client.post("/api/coordinator/sources/jooble/sync", headers=s).status_code == 403
