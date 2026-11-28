"""Module 3 API tests. NEED PostgreSQL + `alembic upgrade head` + `python -m app.seed`; not executed in the build sandbox."""
import uuid

from tests.test_auth import auth_header, client


def _org(h):
    r = client.post("/api/coordinator/organisations", json={"name": f"Test Org {uuid.uuid4().hex[:8]} (Sample)"}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _opp(h, org_id, **kw):
    body = {"organisation_id": org_id, "title": f"Intern {uuid.uuid4().hex[:6]}", "work_mode": "remote", "duration_weeks": 8,
            "application_url": "https://example.org/apply", **kw}
    r = client.post("/api/coordinator/opportunities", json=body, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def test_unauthenticated_and_wrong_role_denied():
    assert client.get("/api/opportunities").status_code == 401
    for role in ("student", "supervisor"):
        h = auth_header(role)
        assert client.get("/api/coordinator/opportunities", headers=h).status_code == 403
        assert client.post("/api/coordinator/organisations", json={"name": "Nope Org"}, headers=h).status_code == 403
        assert client.post("/api/coordinator/import/preview", files={"file": ("a.csv", b"x")}, headers=h).status_code == 403


def test_pending_hidden_from_student_until_published():
    c, s = auth_header("coordinator"), auth_header("student")
    opp = _opp(c, _org(c))
    assert opp["status"] == "pending_review"
    assert client.get(f"/api/opportunities/{opp['id']}", headers=s).status_code == 404
    ids = lambda: [i["id"] for i in client.get("/api/opportunities?size=50", headers=s).json()["items"]]  # noqa: E731
    assert opp["id"] not in ids()
    # cannot skip approval
    assert client.post(f"/api/coordinator/opportunities/{opp['id']}/status", json={"status": "published"}, headers=c).status_code == 409
    for st in ("approved", "published"):
        assert client.post(f"/api/coordinator/opportunities/{opp['id']}/status", json={"status": st}, headers=c).status_code == 200
    assert opp["id"] in ids()
    assert client.get(f"/api/opportunities/{opp['id']}", headers=s).status_code == 200


def test_student_cannot_change_status():
    c, s = auth_header("coordinator"), auth_header("student")
    opp = _opp(c, _org(c))
    assert client.post(f"/api/coordinator/opportunities/{opp['id']}/status", json={"status": "approved"}, headers=s).status_code == 403


def test_verifying_org_does_not_publish_its_opportunities():
    c, s = auth_header("coordinator"), auth_header("student")
    org = _org(c)
    opp = _opp(c, org)
    assert client.post(f"/api/coordinator/organisations/{org}/verify", headers=c).status_code == 200
    assert client.get(f"/api/opportunities/{opp['id']}", headers=s).status_code == 404


def test_duplicate_org_and_title_rejected():
    c = auth_header("coordinator")
    org = _org(c)
    first = _opp(c, org, title="Duplicate Title Intern")
    r = client.post("/api/coordinator/opportunities", json={"organisation_id": org, "title": "duplicate  title intern"}, headers=c)
    assert r.status_code == 409 and first["id"]


def test_unsafe_url_rejected():
    c = auth_header("coordinator")
    r = client.post("/api/coordinator/opportunities",
                    json={"organisation_id": _org(c), "title": "Bad Url", "application_url": "javascript:alert(1)"}, headers=c)
    assert r.status_code == 422


def test_import_preview_then_commit_is_pending_and_atomic():
    c, s = auth_header("coordinator"), auth_header("student")
    tag = uuid.uuid4().hex[:6]
    good = f"organisation_name,title\nImport Org {tag},Dev Intern\n".encode()
    bad = f"organisation_name,title,work_mode\nImport Org {tag}2,Dev Intern,moon\nImport Org {tag}3,QA Intern,remote\n".encode()
    p = client.post("/api/coordinator/import/preview", files={"file": ("a.csv", good)}, headers=c).json()
    assert p["valid"] == 1
    # one invalid row -> nothing written
    r = client.post("/api/coordinator/import/commit", files={"file": ("b.csv", bad)}, headers=c)
    assert r.status_code == 422
    assert client.get(f"/api/coordinator/opportunities?q=Import Org {tag}3", headers=c).json()["total"] == 0
    r = client.post("/api/coordinator/import/commit", files={"file": ("a.csv", good)}, headers=c)
    assert r.status_code == 201 and r.json()["status"] == "pending_review"
    assert client.get(f"/api/opportunities?q=Import Org {tag}", headers=s).json()["total"] == 0  # never auto-published
    # re-importing the same file is a duplicate
    assert client.post("/api/coordinator/import/commit", files={"file": ("a.csv", good)}, headers=c).status_code == 422
