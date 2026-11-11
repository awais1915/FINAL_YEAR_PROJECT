"""Phase 3 tests: File upload validation, ownership, magic bytes, and download across modules."""
import io

from docx import Document

from tests.test_auth import auth_header, client

MINIMAL_PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _valid_docx() -> bytes:
    d = Document()
    d.add_paragraph("Education")
    d.add_paragraph("BS Computer Science, CUST")
    d.add_paragraph("Skills")
    d.add_paragraph("Python, FastAPI, PostgreSQL, React")
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_student_cv_upload_validates_format_and_magic_bytes(td):
    st = td.student()["headers"]

    # 1. Reject fake PDF (wrong magic bytes)
    bad = client.post(
        "/api/student/cv",
        headers=st,
        files={"file": ("resume.pdf", b"not-a-real-pdf-content", "application/pdf")},
    )
    assert bad.status_code == 422

    # 2. Reject unsupported extension
    exe = client.post(
        "/api/student/cv",
        headers=st,
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert exe.status_code == 422

    # 3. Accept valid DOCX and return extraction preview
    ok = client.post(
        "/api/student/cv",
        headers=st,
        files={"file": ("student1_cv.docx", _valid_docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert ok.status_code in (200, 201), ok.text
    data = ok.json()
    assert data["cv"]["original_name"] == "student1_cv.docx"


def test_coordinator_resource_upload_and_role_permissions(td):
    coord = auth_header("coordinator")
    st = td.student()["headers"]

    # Student cannot upload a department resource
    denied = client.post(
        "/api/coordinator/resources",
        headers=st,
        data={"title": "Unauthorized Guide", "category": "guide"},
        files={"file": ("guide.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert denied.status_code == 403

    # Coordinator uploads a valid PDF resource
    res = client.post(
        "/api/coordinator/resources",
        headers=coord,
        data={"title": "Official Internship Handbook", "category": "guide"},
        files={"file": ("handbook.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert res.status_code in (200, 201), res.text
    rid = res.json()["id"]

    # Student can download the published resource
    dl = client.get(f"/api/resources/{rid}/download", headers=st)
    assert dl.status_code == 200
    assert dl.content.startswith(b"%PDF-")


def test_coordinator_opportunity_csv_import_validation():
    coord = auth_header("coordinator")
    tpl = client.get("/api/coordinator/import/template", headers=coord)
    assert tpl.status_code == 200
    csv_bytes = tpl.json()["csv"].encode("utf-8")

    pv = client.post(
        "/api/coordinator/import/preview",
        headers=coord,
        files={"file": ("opportunities.csv", csv_bytes, "text/csv")},
    )
    assert pv.status_code == 200, pv.text
    body = pv.json()
    assert body["total"] >= 1
    assert body["valid"] >= 1
