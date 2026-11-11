"""Unit tests for the official student sheet (CSV/XLSX) reader and whole-file validator."""
import io

from openpyxl import Workbook
import pytest

from app.domain.student_sheet import (
    ExistingStudent,
    ImportContext,
    SheetError,
    read_sheet,
    template_csv,
    validate_sheet,
)


def _xlsx_bytes(rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_read_sheet_csv_and_xlsx_with_aliases():
    csv_data = (
        "Registration Number,Name of Student,University Email,Intake,Current Semester,GPA,Completed Credit Hours,Extra Col\n"
        "FA22-BCS-101,Ayesha Khan,ayesha@cust.pk,Fall 2022,7,3.45,105,ignored\n"
        "FA22-BCS-102,Bilal Ahmed,bilal@cust.pk,Fall 2022,7,3.10,98,ignored\n"
    ).encode("utf-8")

    s_csv = read_sheet("students.csv", csv_data)
    assert len(s_csv.rows) == 2
    assert s_csv.ignored_columns == ["Extra Col"]

    xlsx_data = _xlsx_bytes([
        ["Roll No", "Student Name", "Official Email", "Cohort", "Sem", "CGPA", "Credits"],
        ["FA22-BCS-101", "Ayesha Khan", "ayesha@cust.pk", "Fall 2022", 7, 3.45, 105],
    ])
    s_xlsx = read_sheet("students.xlsx", xlsx_data)
    assert len(s_xlsx.rows) == 1
    assert s_xlsx.rows[0][1]["reg_no"] == "FA22-BCS-101"
    assert s_xlsx.rows[0][1]["semester"] == "7"


def test_read_sheet_rejects_missing_required_columns_or_empty():
    with pytest.raises(SheetError, match="Missing required column"):
        read_sheet("bad.csv", b"Name,Batch\nAli,Fall 2022\n")

    with pytest.raises(SheetError, match="no student rows"):
        read_sheet("empty_rows.csv", b"Reg No,Name,Email\n   ,  ,  \n")


def test_validate_sheet_reports_exact_row_and_column_errors():
    csv_data = (
        "Reg No,Name,Email,Batch,Semester,CGPA\n"
        "FA22-BCS-001,Ali Raza,ali@cust.pk,Fall 2022,7,3.5\n"
        "FA22-BCS-001,Duplicate Reg,dup@cust.pk,Fall 2022,7,3.1\n"
        "BAD@REG!,Bad Student,not-an-email,,20,5.5\n"
    ).encode("utf-8")

    sheet = read_sheet("check.csv", csv_data)
    ctx = ImportContext(existing_by_reg={}, user_by_email={}, default_batch=None, session_name="Spring 2025")
    validated = validate_sheet(sheet, ctx)

    assert len(validated) == 3
    assert validated[0].issues == []
    assert validated[0].action == "create"

    # Row 3 has duplicate reg_no of row 2
    row3_msgs = [i.message for i in validated[1].issues]
    assert any("duplicate of row 2" in m for m in row3_msgs)

    # Row 4 has invalid reg_no, invalid email, missing batch, semester out of range, cgpa out of range
    row4_cols = {i.column for i in validated[2].issues}
    assert {"reg_no", "email", "batch", "semester", "cgpa"} <= row4_cols


def test_validate_sheet_links_existing_student_and_prevents_email_mismatch():
    csv_data = (
        "Reg No,Name,Email,Batch\n"
        "FA21-BCS-010,Existing Student,existing@cust.pk,Fall 2021\n"
        "FA21-BCS-011,Wrong Email,wrong@cust.pk,Fall 2021\n"
    ).encode("utf-8")

    sheet = read_sheet("link.csv", csv_data)
    ctx = ImportContext(
        existing_by_reg={
            "FA21-BCS-010": ExistingStudent(10, "existing@cust.pk", "Existing Student", False),
            "FA21-BCS-011": ExistingStudent(11, "real@cust.pk", "Other Student", False),
        },
        user_by_email={"existing@cust.pk": "FA21-BCS-010", "real@cust.pk": "FA21-BCS-011"},
        session_name="Spring 2025",
    )
    rows = validate_sheet(sheet, ctx)
    assert rows[0].issues == []
    assert rows[0].action == "link"
    assert rows[0].data["user_id"] == 10

    assert len(rows[1].issues) == 1
    assert "different account" in rows[1].issues[0].message


def test_template_csv_is_valid():
    t = template_csv()
    sheet = read_sheet("template.csv", t.encode("utf-8"))
    assert len(sheet.rows) == 1

