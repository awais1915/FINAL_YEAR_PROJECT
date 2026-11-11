"""Module 2 API tests. NEED PostgreSQL + `alembic upgrade head` + `python -m app.seed`; not executed in the build sandbox."""
import io

from docx import Document

from tests.test_auth import auth_header, client

CV = ["Education", "BS Software Engineering, CUST", "Technical Skills", "Python, React.js, PostgreSQL, Git",
      "Projects", "Internship portal with FastAPI and REST APIs", "Certifications", "Sample certificate"]


def _docx() -> bytes:
    d = Document()
    for line in CV:
        d.add_paragraph(line)
    b = io.BytesIO(); d.save(b)
    return b.getvalue()


def test_requires_student_role():
    assert client.get("/api/student/profile").status_code == 401
    for role in ("supervisor", "coordinator"):
        h = auth_header(role)
        assert client.get("/api/student/profile", headers=h).status_code == 403
        assert client.post("/api/student/cv", files={"file": ("a.docx", _docx())}, headers=h).status_code == 403


def test_profile_update_cannot_change_institutional_fields():
    h = auth_header("student")
    before = client.get("/api/student/profile", headers=h).json()
    r = client.put("/api/student/profile", json={"phone": "0300 1234567", "domains": ["Web Development"], "work_modes": ["remote"],
                                                  "locations": ["Islamabad"], "reg_no": "HACK-1", "cgpa": 4.0}, headers=h)
    assert r.status_code == 200
    after = client.get("/api/student/profile", headers=h).json()
    assert after["reg_no"] == before["reg_no"] and after["cgpa"] == before["cgpa"]
    assert after["preferences"]["domains"] == ["Web Development"]
    assert client.put("/api/student/profile", json={"work_modes": ["moon"]}, headers=h).status_code == 422


def test_invalid_uploads_rejected_without_side_effects():
    h = auth_header("student")
    n = len(client.get("/api/student/cv", headers=h).json()["items"])
    for name, data in [("cv.exe", b"MZ"), ("cv.pdf", b"not a pdf"), ("cv.docx", b"PK\x03\x04junk"), ("cv.pdf", b"")]:
        assert client.post("/api/student/cv", files={"file": (name, data)}, headers=h).status_code == 422, name
    assert len(client.get("/api/student/cv", headers=h).json()["items"]) == n


def test_upload_extract_confirm_download_and_versioning():
    h, c = auth_header("student"), auth_header("coordinator")
    r = client.post("/api/student/cv", files={"file": ("cv.docx", _docx())}, headers=h)
    assert r.status_code == 201, r.text
    body = r.json()
    cv_id = body["cv"]["id"]
    assert body["needs_review"] is True
    assert "Python" in {s["skill"] for s in body["extraction"]["skills"]}
    assert client.get(f"/api/cv/{cv_id}/extraction", headers=h).json()["confirmed"] is None  # not authoritative yet

    r = client.put(f"/api/student/cv/{cv_id}/confirm", json={"skills": ["Python", "Git"], "degree": "BS SE"}, headers=h)
    assert r.status_code == 200 and r.json()["confirmed"]["skills"] == ["Python", "Git"]
    assert client.get("/api/student/profile", headers=h).json()["profile_confirmed"] is True

    d = client.get(f"/api/cv/{cv_id}/download", headers=h)
    assert d.status_code == 200 and d.content[:4] == b"PK\x03\x04"  # a real DOCX (zip) comes back
    assert client.get(f"/api/cv/{cv_id}/download", headers=c).status_code == 200  # coordinator may view
    assert client.get(f"/api/cv/{cv_id}/download").status_code == 401

    r2 = client.post("/api/student/cv", files={"file": ("cv2.docx", _docx())}, headers=h)
    assert r2.status_code == 201
    items = client.get("/api/student/cv", headers=h).json()["items"]
    assert sum(1 for i in items if i["is_current"]) == 1 and items[0]["id"] == r2.json()["cv"]["id"]
    assert items[0]["version"] > items[-1]["version"]


def test_unknown_cv_is_404_not_403():
    assert client.get("/api/cv/99999999/download", headers=auth_header("student")).status_code == 404
    assert client.put("/api/student/cv/99999999/confirm", json={}, headers=auth_header("student")).status_code == 404
