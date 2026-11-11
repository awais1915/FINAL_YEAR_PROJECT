"""AI API tests. NEED PostgreSQL + migrations + seed; not executed in the build sandbox."""
import io

from docx import Document

from tests.test_auth import auth_header, client
from tests.test_opportunities_api import _opp, _org


def _cv(lines):
    d = Document()
    for l in lines:
        d.add_paragraph(l)
    b = io.BytesIO(); d.save(b)
    return b.getvalue()


def test_requires_student_and_auth():
    assert client.get("/api/student/recommendations").status_code == 401
    assert client.get("/api/student/recommendations", headers=auth_header("supervisor")).status_code == 403
    assert client.get("/api/coordinator/ai/status", headers=auth_header("student")).status_code == 403
    assert client.get("/api/coordinator/ai/status", headers=auth_header("coordinator")).status_code == 200


def test_recommendations_need_confirmed_profile_then_rank_published_only():
    s, c = auth_header("student"), auth_header("coordinator")
    cv = client.post("/api/student/cv", files={"file": ("cv.docx", _cv(["Education", "BS Software Engineering", "Skills", "Python, SQL, Git", "Projects", "REST API in Python with SQL"]))}, headers=s).json()["cv"]
    # not confirmed yet -> blocked
    assert client.get("/api/student/recommendations", headers=s).status_code == 409
    client.put(f"/api/student/cv/{cv['id']}/confirm", json={"skills": ["Python", "SQL"]}, headers=s)
    org = _org(c)
    pub = _opp(c, org, title="Python SQL Intern Sample", required_skills=["Python", "SQL"])
    hidden = _opp(c, org, title="Hidden Pending Intern", required_skills=["Python"])
    for st in ("approved", "published"):
        client.post(f"/api/coordinator/opportunities/{pub['id']}/status", json={"status": st}, headers=c)
    r = client.get("/api/student/recommendations", headers=s)
    assert r.status_code == 200
    ids = [x["opportunity_id"] for x in r.json()["results"]]
    assert pub["id"] in ids and hidden["id"] not in ids
    top = next(x for x in r.json()["results"] if x["opportunity_id"] == pub["id"])
    assert set(top["matching_required"]) == {"Python", "SQL"} and top["missing_required"] == []
    assert "Not a probability" in top["score_meaning"]
