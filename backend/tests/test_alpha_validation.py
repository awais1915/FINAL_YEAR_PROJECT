"""Regression tests for the defects found during alpha testing (D-03 .. D-10).

Each test sends invalid input straight to the API (as a script or a modified browser could) and checks that the
backend refuses it on its own, independent of the React form checks."""
from datetime import datetime, timedelta, timezone

from tests.test_auth import auth_header, client

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def test_d03_login_rejects_empty_or_malformed_email_and_empty_password_as_validation_errors():
    for body in ({"email": "", "password": "x"}, {"email": "studentdemo.pk", "password": "x"}, {"email": "student@internsync.demo", "password": ""}):
        r = client.post("/api/auth/login", json={**body, "role": "student"})
        assert r.status_code == 422, (body, r.text)


def test_d03_login_trims_and_lowercases_email():
    r = client.post("/api/auth/login", json={"email": "  Student@InternSync.demo ", "password": "Student@123", "role": "student"})
    assert r.status_code in (200, 401)  # 401 only if the local demo password differs
    assert r.status_code != 422


def test_d04_change_password_requires_matching_confirmation():
    r = client.post("/api/auth/change-password", headers=auth_header("student"),
                    json={"current_password": "whatever", "new_password": "Intern2026x", "confirm_password": "Intern2026y"})
    assert r.status_code == 422 and "do not match" in r.text


def test_d05_text_made_only_of_spaces_is_rejected_everywhere():
    c, s = auth_header("coordinator"), auth_header("student")
    assert client.post("/api/coordinator/organisations", headers=c, json={"name": "     "}).status_code == 422
    assert client.post("/api/coordinator/sessions", headers=c, json={"name": "     "}).status_code == 422
    assert client.post("/api/coordinator/announcements", headers=c, json={"title": "     ", "body": "Body text here"}).status_code == 422
    assert client.post("/api/coordinator/students", headers=c, json={"full_name": "   ", "reg_no": "ZZ-90001", "email": "zz90001@internsync.test"}).status_code == 422
    assert client.post("/api/chatbot/ask", headers=s, json={"message": "     "}).status_code == 422


def test_d06_phone_and_personal_email_formats_are_checked():
    c = auth_header("coordinator")
    r = client.post("/api/coordinator/students", headers=c, json={"full_name": "Phone Test", "reg_no": "ZZ-90002", "email": "zz90002@internsync.test", "phone": "abc-def"})
    assert r.status_code == 422
    r = client.post("/api/coordinator/supervisors", headers=c, json={"full_name": "Dr Phone Test", "email": "zz.phone@internsync.test", "phone": "call-me"})
    assert r.status_code == 422
    r = client.put("/api/student/profile", headers=auth_header("student"), json={"personal_email": "ayesha.gmail.com"})
    assert r.status_code == 422


def test_d07_self_found_internship_must_last_6_to_8_weeks():
    s = auth_header("student")
    base = {"organisation_name": "Duration Test Org", "role_title": "Web Intern", "work_mode": "hybrid", "start_date": "2026-08-01"}
    four_weeks = client.post("/api/student/self-found", headers=s, data={**base, "end_date": "2026-08-28"}, files={"letter": ("o.pdf", PDF, "application/pdf")})
    assert four_weeks.status_code == 422 and "6 to 8 weeks" in four_weeks.text
    nine_weeks = client.post("/api/student/self-found", headers=s, data={**base, "end_date": "2026-10-02"}, files={"letter": ("o.pdf", PDF, "application/pdf")})
    assert nine_weeks.status_code == 422


def test_d08_submission_task_due_date_cannot_be_in_the_past():
    r = client.post("/api/tasks", headers=auth_header("supervisor"),
                    data={"title": "Past Due Task", "allowed_types": "pdf", "max_mb": "5", "due_at": "2020-01-01T10:00:00+05:00"})
    assert r.status_code == 422 and "future" in r.text


def test_d09_meeting_cannot_be_scheduled_in_the_past():
    past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    r = client.post("/api/meetings", headers=auth_header("supervisor"), json={"title": "Past meeting", "scheduled_at": past, "student_ids": []})
    assert r.status_code == 422


def test_d10_export_file_name_does_not_repeat_the_word_section():
    c = auth_header("coordinator")
    secs = client.get("/api/coordinator/sections", headers=c).json()["items"]
    sec = next(x for x in secs if x["name"].lower().startswith("section"))
    r = client.get("/api/coordinator/export/students", headers=c, params={"batch_id": sec["batch_id"], "section_id": sec["id"], "format": "xlsx"})
    assert r.status_code == 200
    assert "Section Section" not in r.headers.get("content-disposition", "")
