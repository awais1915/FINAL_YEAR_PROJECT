"""Part H Section 12 tests: Profile photo & personal email, CV soft-delete & version history,
Supervisor submission tasks & deadline lifecycle, Student dossier popup, Announcements scoping/read,
and Notification clear/clear-all.
"""
from datetime import datetime, timedelta, timezone
import io

from docx import Document

from tests.test_auth import auth_header, client

MINIMAL_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
)
MINIMAL_PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _cv_docx(skill_line: str = "Python, React, FastAPI, Docker, Git") -> bytes:
    d = Document()
    for line in [
        "Professional Summary",
        "Final year software engineering student focused on backend and cloud systems.",
        "Education",
        "BS Software Engineering, CUST",
        "Technical Skills",
        skill_line,
        "Projects",
        "Internship Placement Portal using FastAPI and React",
        "Achievements",
        "Dean's Honor List 2025",
    ]:
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_profile_photo_personal_email_and_cv_soft_delete_version_history(td):
    st = td.student()
    h = st["headers"]

    # 1. Update personal email and phone; university email cannot be overwritten
    before = client.get("/api/student/profile", headers=h).json()
    res = client.put(
        "/api/student/profile",
        headers=h,
        json={
            "phone": "+92 300 5551234",
            "personal_email": "student.personal@gmail.com",
            "domains": ["Web Development"],
            "work_modes": ["remote"],
            "locations": ["Islamabad"],
        },
    )
    assert res.status_code == 200
    after = client.get("/api/student/profile", headers=h).json()
    assert after["email"] == before["email"]
    assert after["personal_email"] == "student.personal@gmail.com"
    assert after["phone"] == "+92 300 5551234"

    # 2. Upload profile photo, fetch it, then remove it
    bad_photo = client.post(
        "/api/student/profile/photo",
        headers=h,
        files={"file": ("bad.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert bad_photo.status_code == 422

    up_photo = client.post(
        "/api/student/profile/photo",
        headers=h,
        files={"file": ("avatar.png", MINIMAL_PNG, "image/png")},
    )
    assert up_photo.status_code == 200 and up_photo.json()["has_photo"] is True
    get_photo = client.get(f"/api/students/{st['id']}/photo", headers=h)
    assert get_photo.status_code == 200 and get_photo.content.startswith(b"\x89PNG")

    del_photo = client.delete("/api/student/profile/photo", headers=h)
    assert del_photo.status_code == 200 and del_photo.json()["has_photo"] is False

    # 3. Upload CV v1 and v2, verify expanded extraction & confirm, then delete v2 -> v1 promoted to current
    cv1 = client.post("/api/student/cv", headers=h, files={"file": ("cv1.docx", _cv_docx("Python, SQL"))}).json()["cv"]
    cv2 = client.post("/api/student/cv", headers=h, files={"file": ("cv2.docx", _cv_docx("Python, React, Docker"))}).json()["cv"]
    assert cv1["version"] == 1 and cv2["version"] == 2

    ext = client.get(f"/api/cv/{cv2['id']}/extraction", headers=h).json()["extracted"]
    assert "Python" in (ext.get("languages") or [])
    assert "Docker" in (ext.get("tools") or [])

    conf = client.put(
        f"/api/student/cv/{cv2['id']}/confirm",
        headers=h,
        json={
            "summary": "Confirmed summary",
            "degree": "BS Software Engineering",
            "education": ["BS SE, CUST"],
            "skills": ["Python", "React"],
            "languages": ["Python"],
            "tools": ["Docker", "Git"],
            "projects": ["FYP Portal"],
            "experience": [],
            "certifications": [],
            "achievements": ["Dean's Honor List"],
        },
    )
    assert conf.status_code == 200
    confirmed = conf.json()["confirmed"]
    assert confirmed["summary"] == "Confirmed summary"
    assert "Docker" in confirmed["skills"]  # merged into master skills list for AI matching

    # Delete current CV (v2) -> v1 becomes current
    del_cv = client.delete(f"/api/student/cv/{cv2['id']}", headers=h)
    assert del_cv.status_code == 200
    prof = client.get("/api/student/profile", headers=h).json()
    assert prof["current_cv"]["id"] == cv1["id"]

    # Uploading a new CV now becomes v3 (version numbers are never reused)
    cv3 = client.post("/api/student/cv", headers=h, files={"file": ("cv3.docx", _cv_docx())}).json()["cv"]
    assert cv3["version"] == 3


def test_supervisor_submission_task_lifecycle_visibility_deadline_and_dossier(td):
    sup1 = td.supervisor()
    sup2 = td.supervisor()
    st_assigned = td.student(supervisor_id=sup1["id"])
    st_other = td.student(supervisor_id=sup2["id"])

    # Upload a CV for st_assigned so the dossier endpoint includes it
    client.post(
        "/api/student/cv",
        headers=st_assigned["headers"],
        files={"file": ("assigned_cv.docx", _cv_docx())},
    )

    future_due = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    create = client.post(
        "/api/tasks",
        headers=sup1["headers"],
        data={
            "title": "Week 1 Activity & Progress Deliverable",
            "description": "Upload your Week 1 PDF or ZIP report.",
            "category": "weekly_log",
            "allowed_types": "pdf,docx,zip",
            "max_mb": "5",
            "due_at": future_due,
        },
        files={"file": ("template.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert create.status_code == 201, create.text
    task_id = create.json()["id"]

    # Assigned student sees the task; unassigned student does not
    s1_tasks = client.get("/api/student/tasks", headers=st_assigned["headers"]).json()["items"]
    s2_tasks = client.get("/api/student/tasks", headers=st_other["headers"]).json()["items"]
    assert any(t["id"] == task_id for t in s1_tasks)
    assert not any(t["id"] == task_id for t in s2_tasks)

    # Assigned student submits a valid PDF file
    sub_res = client.post(
        f"/api/student/tasks/{task_id}/submit",
        headers=st_assigned["headers"],
        data={"comment": "Completed week 1 tasks"},
        files={"file": ("week1_report.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert sub_res.status_code == 201, sub_res.text
    sub_id = sub_res.json()["submission"]["id"]

    # Other student cannot submit to sup1's task
    denied_sub = client.post(
        f"/api/student/tasks/{task_id}/submit",
        headers=st_other["headers"],
        files={"file": ("week1.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert denied_sub.status_code == 404

    # Supervisor monitors the task and views the student's dossier ("View Status")
    mon = client.get(f"/api/tasks/{task_id}", headers=sup1["headers"])
    assert mon.status_code == 200
    rows = mon.json()["students"]
    row = next(r for r in rows if r["student_id"] == st_assigned["id"])
    assert row["status"] == "submitted"
    assert row["submission"]["id"] == sub_id

    dossier = client.get(f"/api/students/{st_assigned['id']}/dossier", headers=sup1["headers"])
    assert dossier.status_code == 200
    assert dossier.json()["student"]["reg_no"] == st_assigned["reg_no"]
    assert dossier.json()["cv"]["original_name"] == "assigned_cv.docx"
    # Unassigned supervisor cannot view dossier
    assert client.get(f"/api/students/{st_assigned['id']}/dossier", headers=sup2["headers"]).status_code == 404

    # Supervisor reviews submission -> mark reviewed
    rev = client.post(
        f"/api/tasks/{task_id}/submissions/{sub_id}/review",
        headers=sup1["headers"],
        json={"decision": "reviewed", "feedback": "Well structured report."},
    )
    assert rev.status_code == 200 and rev.json()["status"] == "reviewed"

    # Deadline expires -> student can no longer submit new versions unless reopened
    past_due = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    client.patch(f"/api/tasks/{task_id}", headers=sup1["headers"], json={"due_at": past_due})
    expired_attempt = client.post(
        f"/api/student/tasks/{task_id}/submit",
        headers=st_assigned["headers"],
        files={"file": ("week1_v2.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert expired_attempt.status_code == 409

    # Supervisor reopens for this specific student -> student can submit v2 (recorded as 'late')
    reopen_until = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    reopen = client.post(
        f"/api/tasks/{task_id}/reopen-student",
        headers=sup1["headers"],
        json={"student_id": st_assigned["id"], "extend_until": reopen_until},
    )
    assert reopen.status_code == 200
    v2_res = client.post(
        f"/api/student/tasks/{task_id}/submit",
        headers=st_assigned["headers"],
        files={"file": ("week1_v2.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert v2_res.status_code == 201
    assert v2_res.json()["submission"]["version"] == 2
    assert v2_res.json()["submission"]["status"] == "late"


def test_announcements_scoping_and_notifications_clear_without_deleting_entities(td):
    sup1 = td.supervisor()
    sup2 = td.supervisor()
    st1 = td.student(supervisor_id=sup1["id"])
    st2 = td.student(supervisor_id=sup2["id"])

    # Supervisor 1 posts an important academic announcement
    ann = client.post(
        "/api/announcements",
        headers=sup1["headers"],
        data={
            "title": "Section Viva Schedule",
            "body": "Please prepare your presentation slides by Friday.",
            "category": "academic",
            "priority": "important",
        },
        files={"file": ("schedule.pdf", MINIMAL_PDF, "application/pdf")},
    )
    assert ann.status_code == 201, ann.text
    aid = ann.json()["id"]

    # st1 sees it; st2 (assigned to sup2) does not
    st1_anns = client.get("/api/announcements", headers=st1["headers"]).json()["items"]
    st2_anns = client.get("/api/announcements", headers=st2["headers"]).json()["items"]
    assert any(a["id"] == aid and a["read"] is False for a in st1_anns)
    assert not any(a["id"] == aid for a in st2_anns)

    # st1 marks announcement as read and downloads attachment
    assert client.post(f"/api/announcements/{aid}/read", headers=st1["headers"]).status_code == 200
    st1_anns_after = client.get("/api/announcements", headers=st1["headers"]).json()["items"]
    assert any(a["id"] == aid and a["read"] is True for a in st1_anns_after)
    assert client.get(f"/api/announcements/{aid}/attachment", headers=st1["headers"]).status_code == 200

    # st1 has a notification for the announcement; clearing notifications does NOT delete the announcement
    notifs = client.get("/api/notifications", headers=st1["headers"]).json()["items"]
    assert len(notifs) >= 1
    first_nid = notifs[0]["id"]
    assert client.delete(f"/api/notifications/{first_nid}", headers=st1["headers"]).status_code == 200
    assert client.delete("/api/notifications", headers=st1["headers"]).status_code == 200
    assert client.get("/api/notifications", headers=st1["headers"]).json()["items"] == []

    # The original announcement still exists
    assert any(a["id"] == aid for a in client.get("/api/announcements", headers=st1["headers"]).json()["items"])
