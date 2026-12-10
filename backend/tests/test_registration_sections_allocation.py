"""Integration tests for bulk student import (Phase 8), batches & sections (Phase 6), and supervisor allocation (Phase 7)."""
import io

from openpyxl import Workbook
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Registration, SectionMove, StudentProfile, SupervisorAssignment, User
from tests.test_auth import auth_header, client


def _xlsx(rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_import_rejects_one_bad_row_and_commits_nothing(td):
    c = auth_header("coordinator")
    t = td.tag
    xlsx = _xlsx([
        ["Roll Number", "Name of Student", "Official Email", "Intake", "Sem", "CGPA", "Credits"],
        [f"IMP{t}-1", "Good One", f"imp{t}.1@internsync.test", f"Spring {t}", 7, 3.2, 100],
        [f"IMP{t}-2", "Bad Email", "not-an-email", f"Spring {t}", 7, 3.2, 100],
        [f"IMP{t}-1", "Dup Roll", f"imp{t}.3@internsync.test", f"Spring {t}", 7, 5.5, 100],
    ])
    pv = client.post("/api/coordinator/import/students/preview", files={"file": ("sheet.xlsx", xlsx)}, headers=c).json()
    assert pv["total"] == 3 and pv["valid"] == 1 and pv["invalid"] == 2 and pv["can_commit"] is False
    # exact row + column + original header in the report
    assert any(i["row"] == 3 and i["column"] == "email" and "Official Email" in i["column_label"] for i in pv["issues"])
    assert any(i["row"] == 4 and i["column"] == "reg_no" and "duplicate of row 2" in i["message"] for i in pv["issues"])
    assert any(i["row"] == 4 and i["column"] == "cgpa" for i in pv["issues"])
    # commit is refused and ZERO rows are created (not even the valid row 2)
    r = client.post("/api/coordinator/import/students/commit", files={"file": ("sheet.xlsx", xlsx)}, headers=c)
    assert r.status_code == 422
    with SessionLocal() as db:
        assert db.scalar(select(StudentProfile.reg_no).where(StudentProfile.reg_no.like(f"IMP{t}%"))) is None
    # error report is downloadable as CSV
    rep = client.get(f"/api/coordinator/import/students/runs/{r.json()['detail']['import_id']}/report", headers=c)
    assert rep.status_code == 200 and "Official Email" in rep.text


def test_import_preview_commit_links_existing_and_creates_new_without_passwords(td):
    c = auth_header("coordinator")
    t = td.tag
    existing = td.student(reg_no=f"IMP{t}-0", register=False)  # already in university DB, not yet registered this session
    xlsx = _xlsx([
        ["Reg No", "Full Name", "Email", "Batch", "Semester", "CGPA"],
        [existing["reg_no"], existing["name"], f"{existing['reg_no'].lower()}@internsync.test", f"Fall {t}", 8, 3.6],
        [f"IMP{t}-1", "New Import A", f"impa{t}@internsync.test", f"Fall {t}", 7, 3.1],
        [f"IMP{t}-2", "New Import B", f"impb{t}@internsync.test", f"Spring {t}", 7, 3.4],
    ])
    pv = client.post("/api/coordinator/import/students/preview", data={"section_capacity": "2", "strategy": "mixed"},
                     files={"file": ("sheet.xlsx", xlsx)}, headers=c).json()
    assert pv["can_commit"] is True and pv["new_students"] == 2 and pv["existing_students"] == 1
    assert pv["batch_counts"] == {f"Fall {t}": 2, f"Spring {t}": 1}
    assert sorted(s["size"] for s in pv["projected_sections"]["sections"]) == [1, 2]
    res = client.post("/api/coordinator/import/students/commit", files={"file": ("sheet.xlsx", xlsx)}, headers=c)
    td.adopt(f"IMP{t}", f"Fall {t}"); td.adopt(f"IMP{t}", f"Spring {t}")
    assert res.status_code == 201 and res.json()["created"] == 2 and res.json()["linked"] == 1
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.email == f"impa{t}@internsync.test".lower()))
        assert u is not None and u.password_hash is None  # no fake password generated
    # importing the same file again is rejected (already registered in this session)
    assert client.post("/api/coordinator/import/students/commit", files={"file": ("sheet.xlsx", xlsx)}, headers=c).status_code == 422


def test_sections_auto_separate_manual_move_merge_rebalance_and_history(td):
    c = auth_header("coordinator")
    b1, b2 = td.batch(f"B1-{td.tag}"), td.batch(f"B2-{td.tag}")
    s_b1 = [td.student(batch_id=b1) for _ in range(5)]
    s_b2 = [td.student(batch_id=b2) for _ in range(4)]
    body = {"strategy": "separate", "capacity": 3, "batch_ids": [b1, b2]}
    pv = client.post("/api/coordinator/sections/auto/preview", json=body, headers=c).json()
    assert sorted(s["size"] for s in pv["new_sections"]) == [2, 2, 2, 3]  # 5 -> 3+2, 4 -> 2+2
    # apply without digest or with wrong digest is refused
    assert client.post("/api/coordinator/sections/auto/apply", json=body, headers=c).status_code == 422
    assert client.post("/api/coordinator/sections/auto/apply", json={**body, "plan_digest": "wrong"}, headers=c).status_code == 409
    assert client.post("/api/coordinator/sections/auto/apply", json={**body, "plan_digest": pv["digest"]}, headers=c).status_code == 201
    secs = [s for s in client.get("/api/coordinator/sections", headers=c).json()["items"] if s["batch_id"] in (b1, b2)]
    td.section_ids += [s["id"] for s in secs]
    b2_sec = next(s["id"] for s in secs if s["batch_id"] == b2)
    # moving a B1 student into a B2-only section requires explicit override AND free capacity
    client.patch(f"/api/coordinator/sections/{b2_sec}", json={"capacity": 10}, headers=c)
    assert client.post("/api/coordinator/sections/move", json={"registration_ids": [s_b1[0]["registration_id"]], "to_section_id": b2_sec}, headers=c).status_code == 409
    assert client.post("/api/coordinator/sections/move", json={"registration_ids": [s_b1[0]["registration_id"]], "to_section_id": b2_sec,
                                                               "allow_batch_mismatch": True, "reason": "Coordinator override"}, headers=c).status_code == 200
    # non-empty section cannot be deleted directly; merging moves students and records every move
    b1_secs = [s["id"] for s in secs if s["batch_id"] == b1]
    assert client.delete(f"/api/coordinator/sections/{b1_secs[0]}", headers=c).status_code == 409
    client.patch(f"/api/coordinator/sections/{b1_secs[1]}", json={"capacity": 10}, headers=c)
    assert client.post(f"/api/coordinator/sections/{b1_secs[0]}/merge", json={"into_section_id": b1_secs[1]}, headers=c).status_code == 200
    rb = client.post("/api/coordinator/sections/rebalance/preview", json={"section_ids": [b1_secs[1], b2_sec]}, headers=c).json()
    assert client.post("/api/coordinator/sections/rebalance/apply", json={"section_ids": [b1_secs[1], b2_sec], "plan_digest": rb["digest"]}, headers=c).status_code == 200
    with SessionLocal() as db:
        assert db.scalar(select(SectionMove.id).where(SectionMove.registration_id == s_b1[0]["registration_id"])) is not None


def test_supervisor_allocation_respects_capacity_and_never_overwrites_manual(td):
    c = auth_header("coordinator")
    b = td.batch()
    sup_manual = td.supervisor(max_students=5)
    sup_a, sup_b = td.supervisor(max_students=2), td.supervisor(max_students=2)
    manual_student = td.student(batch_id=b, supervisor_id=sup_manual["id"])
    unassigned = [td.student(batch_id=b) for _ in range(5)]
    # manual reassignment without confirm_replace is refused
    assert client.post("/api/coordinator/allocation/manual/apply",
                       json={"supervisor_id": sup_a["id"], "registration_ids": [manual_student["registration_id"]]}, headers=c).status_code == 409
    body = {"mode": "student", "batch_ids": [b]}
    pv = client.post("/api/coordinator/allocation/auto/preview", json=body, headers=c).json()
    assert pv["assigned_students"] == 5
    r = client.post("/api/coordinator/allocation/auto/apply", json={**body, "plan_digest": pv["digest"]}, headers=c)
    assert r.status_code == 201 and r.json()["assigned"] == 5
    with SessionLocal() as db:
        # manual_student still belongs to sup_manual (never overwritten by auto)
        cur = db.scalar(select(SupervisorAssignment).where(SupervisorAssignment.registration_id == manual_student["registration_id"], SupervisorAssignment.ended_at.is_(None)))
        assert cur.supervisor_id == sup_manual["id"] and cur.source == "manual"
        # neither capped supervisor exceeded their max_students=2
        for s in (sup_a, sup_b):
            cnt = len(db.scalars(select(SupervisorAssignment.id).where(SupervisorAssignment.supervisor_id == s["id"], SupervisorAssignment.ended_at.is_(None))).all())
            assert cnt <= 2
    assert len(client.get(f"/api/coordinator/allocation/history?registration_id={unassigned[0]['registration_id']}", headers=c).json()["items"]) == 1


def test_student_and_supervisor_management_cohorts_uniqueness_export_and_safe_deletion(td):
    c = auth_header("coordinator")
    t = td.tag
    # 1. Create two internship batches
    b_summer = client.post("/api/coordinator/batches", json={"name": f"Summer {t}", "term": "Summer", "year": 2026}, headers=c).json()["id"]
    b_winter = client.post("/api/coordinator/batches", json={"name": f"Winter {t}", "term": "Winter", "year": 2026}, headers=c).json()["id"]
    td.batch_ids += [b_summer, b_winter]

    # 2. Create two supervisors via POST /api/coordinator/supervisors
    sup1 = client.post("/api/coordinator/supervisors", json={
        "full_name": f"Dr. SupOne {t}", "email": f"sup1.{t.lower()}@internsync.test",
        "department": "Software Engineering", "designation": "Associate Professor", "phone": "+92-51-1001", "max_students": 20,
    }, headers=c)
    assert sup1.status_code == 201
    sup1_id = sup1.json()["id"]
    sup2_id = client.post("/api/coordinator/supervisors", json={
        "full_name": f"Dr. SupTwo {t}", "email": f"sup2.{t.lower()}@internsync.test",
        "designation": "Lecturer", "phone": "+92-51-1002", "max_students": 20,
    }, headers=c).json()["id"]
    td.user_ids += [sup1_id, sup2_id]

    # 3. Create sections: enforce 1 supervisor per section per batch, allow reuse in another batch
    sec1 = client.post("/api/coordinator/sections", json={
        "name": f"Sec-A-{t}", "batch_id": b_summer, "supervisor_id": sup1_id, "capacity": 25,
    }, headers=c)
    assert sec1.status_code == 201
    sec1_id = sec1.json()["id"]
    td.section_ids.append(sec1_id)

    # Assigning the SAME supervisor to a second section in the SAME batch (b_summer) must fail (409)
    clash = client.post("/api/coordinator/sections", json={
        "name": f"Sec-B-{t}", "batch_id": b_summer, "supervisor_id": sup1_id, "capacity": 25,
    }, headers=c)
    assert clash.status_code == 409

    # Assigning sup2 to Sec-B in b_summer succeeds
    sec2_id = client.post("/api/coordinator/sections", json={
        "name": f"Sec-B-{t}", "batch_id": b_summer, "supervisor_id": sup2_id, "capacity": 25,
    }, headers=c).json()["id"]
    td.section_ids.append(sec2_id)

    # Reusing sup1 in ANOTHER batch (b_winter) succeeds
    sec3_id = client.post("/api/coordinator/sections", json={
        "name": f"Sec-W-{t}", "batch_id": b_winter, "supervisor_id": sup1_id, "capacity": 25,
    }, headers=c).json()["id"]
    td.section_ids.append(sec3_id)

    # 4. Create students from different academic cohorts inside the same internship batch and section
    st1 = client.post("/api/coordinator/students", json={
        "full_name": f"Student Fall24 {t}", "reg_no": f"STF24-{t}", "email": f"stf24.{t.lower()}@internsync.test",
        "academic_cohort": "Fall 2024", "semester": 7, "cgpa": 3.5, "phone": "+92-300-111",
        "batch_id": b_summer, "section_id": sec1_id,
    }, headers=c)
    assert st1.status_code == 201
    st1_id = st1.json()["student_id"]
    st2_id = client.post("/api/coordinator/students", json={
        "full_name": f"Student Spring24 {t}", "reg_no": f"STS24-{t}", "email": f"sts24.{t.lower()}@internsync.test",
        "academic_cohort": "Spring 2024", "semester": 8, "cgpa": 3.7,
        "batch_id": b_summer, "section_id": sec1_id,
    }, headers=c).json()["student_id"]
    td.user_ids += [st1_id, st2_id]

    # 5. Filter students by batch, academic_cohort, section, and search query; verify details and filtered CSV export
    by_cohort = client.get(f"/api/coordinator/students?batch_id={b_summer}&cohort=Fall+2024", headers=c).json()
    assert by_cohort["total"] == 1 and by_cohort["students"][0]["reg_no"] == f"STF24-{t}"

    det = client.get(f"/api/coordinator/students/{st1_id}", headers=c).json()
    assert det["academic_cohort"] == "Fall 2024" and det["batch_name"] == f"Summer {t}"
    assert det["section_name"] == f"Sec-A-{t}" and det["supervisor_name"] == f"Dr. SupOne {t}"

    csv_res = client.get(f"/api/coordinator/export/students?batch_id={b_summer}&cohort=Fall+2024", headers=c)
    assert csv_res.status_code == 200
    assert f"STF24-{t}" in csv_res.text and f"STS24-{t}" not in csv_res.text
    assert f"Summer {t}" in csv_res.text and f"Sec-A-{t}" in csv_res.text

    # 6. Edit student & supervisor
    assert client.patch(f"/api/coordinator/students/{st1_id}", json={"academic_cohort": "Fall 2023", "phone": "+92-300-999"}, headers=c).status_code == 200
    assert client.get(f"/api/coordinator/students/{st1_id}", headers=c).json()["academic_cohort"] == "Fall 2023"

    assert client.patch(f"/api/coordinator/supervisors/{sup1_id}", json={"designation": "Professor", "phone": "+92-51-9999"}, headers=c).status_code == 200
    sup_det = client.get(f"/api/coordinator/supervisors/{sup1_id}", headers=c).json()
    assert sup_det["designation"] == "Professor" and sup_det["assigned"] == 2
    assert len(sup_det["sections"]) >= 1

    # 7. Dependency protection on delete (cannot delete supervisor/section/batch with active dependencies without reassignment)
    assert client.delete(f"/api/coordinator/supervisors/{sup1_id}", headers=c).status_code == 409
    assert client.delete(f"/api/coordinator/sections/{sec1_id}", headers=c).status_code == 409
    assert client.delete(f"/api/coordinator/batches/{b_summer}", headers=c).status_code == 409

    # Delete student st2, reassign sec1 students to sec2 when deleting sec1
    assert client.delete(f"/api/coordinator/students/{st2_id}", headers=c).status_code == 200
    td.user_ids.remove(st2_id)
    assert client.delete(f"/api/coordinator/sections/{sec1_id}?reassign_to_section_id={sec2_id}", headers=c).status_code == 200
    td.section_ids.remove(sec1_id)

