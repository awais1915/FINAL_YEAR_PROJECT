"""Official student sheet (CSV/XLSX) reader and whole-file validator for bulk registration. Pure Python (no DB).

The university's exact template was not supplied, so columns are matched through a CONFIGURABLE alias table
(`DEFAULT_ALIASES`, extendable at runtime via system_config key `import.student_columns`). Nothing is guessed beyond
those names; unknown columns are ignored and reported. Every problem is reported with the exact sheet row and column.
"""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

MAX_ROWS = 1000
CANON = ["reg_no", "full_name", "email", "batch", "semester", "cgpa", "credit_hours"]
REQUIRED = ["reg_no", "full_name", "email"]
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
DEFAULT_ALIASES: dict[str, list[str]] = {
    "reg_no": ["reg_no", "regno", "reg", "registration_no", "registration_number", "registration", "reg_number", "roll_no", "roll_number", "rollno", "student_id", "arid_no"],
    "full_name": ["full_name", "fullname", "name", "student_name", "name_of_student", "student"],
    "email": ["email", "email_address", "e_mail", "student_email", "university_email", "official_email", "cust_email"],
    "batch": ["batch", "batch_name", "intake", "cohort", "session", "admission_batch", "batch_semester"],
    "semester": ["semester", "sem", "semester_no", "current_semester"],
    "cgpa": ["cgpa", "gpa"],
    "credit_hours": ["credit_hours", "credits", "credit_hrs", "completed_credit_hours", "ch", "total_credit_hours"],
}


class SheetError(ValueError):
    """The file as a whole cannot be used (wrong type, unreadable, missing required columns, too many rows)."""


def norm_header(h) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(h or "").strip().lower()).strip("_")


def merged_aliases(extra: dict | None) -> dict[str, list[str]]:
    out = {k: list(v) for k, v in DEFAULT_ALIASES.items()}
    if isinstance(extra, dict):
        for canon, names in extra.items():
            if canon in out and isinstance(names, list):
                out[canon] += [norm_header(n) for n in names if isinstance(n, str)]
    return out


@dataclass
class Sheet:
    columns: dict[str, tuple[str, int]]            # canonical -> (original header, 0-based index)
    rows: list[tuple[int, dict]]                   # (sheet row number, canonical -> raw value)
    ignored_columns: list[str] = field(default_factory=list)

    def label(self, canon: str) -> str:
        if canon in self.columns:
            h, i = self.columns[canon]
            return f"{h} (column {get_column_letter(i + 1)})"
        return canon


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _raw_rows(filename: str, content: bytes) -> list[list]:
    name = (filename or "").lower()
    if name.endswith(".csv"):
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = content.decode("cp1252")
        return [r for r in csv.reader(io.StringIO(text))]
    if name.endswith(".xlsx"):
        try:
            wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            return [list(r) for r in wb.active.iter_rows(values_only=True)]
        except Exception as e:  # corrupt workbook
            raise SheetError(f"The Excel file could not be read: {e.__class__.__name__}")
    raise SheetError("Unsupported file type. Upload a .csv or .xlsx file.")


def read_sheet(filename: str, content: bytes, aliases: dict | None = None) -> Sheet:
    raw = _raw_rows(filename, content)
    if not raw or not any(_cell(c) for c in raw[0]):
        raise SheetError("The file is empty or the first row (header) is blank.")
    alias_map = merged_aliases(aliases)
    lookup = {a: canon for canon, names in alias_map.items() for a in names}
    columns: dict[str, tuple[str, int]] = {}
    ignored = []
    for i, h in enumerate(raw[0]):
        canon = lookup.get(norm_header(h))
        if canon and canon not in columns:
            columns[canon] = (str(h).strip(), i)
        elif _cell(h):
            ignored.append(str(h).strip())
    missing = [c for c in REQUIRED if c not in columns]
    if missing:
        raise SheetError("Missing required column(s): " + "; ".join(f"{c} (accepted headings: {', '.join(alias_map[c][:5])}…)" for c in missing))
    body = raw[1:]
    if len(body) > MAX_ROWS + 50 and len([r for r in body if any(_cell(c) for c in r)]) > MAX_ROWS:
        raise SheetError(f"Too many rows (maximum {MAX_ROWS} students per file).")
    rows = []
    for n, r in enumerate(body, start=2):
        if not any(_cell(c) for c in r):
            continue  # blank line: skipped, numbering of the other rows is preserved
        rows.append((n, {c: _cell(r[i]) if i < len(r) else "" for c, (_, i) in columns.items()}))
    if len(rows) > MAX_ROWS:
        raise SheetError(f"Too many rows (maximum {MAX_ROWS} students per file).")
    if not rows:
        raise SheetError("The file has a header but no student rows.")
    return Sheet(columns, rows, ignored)


@dataclass
class Issue:
    row: int
    column: str
    column_label: str
    message: str

    def as_dict(self) -> dict:
        return {"row": self.row, "column": self.column, "column_label": self.column_label, "message": self.message}


@dataclass
class SheetRow:
    row: int
    data: dict | None = None
    issues: list[Issue] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    action: str | None = None  # create | link  (None when invalid)


@dataclass
class ExistingStudent:
    user_id: int
    email: str
    full_name: str
    registered_in_session: bool


@dataclass
class ImportContext:
    existing_by_reg: dict[str, ExistingStudent]    # upper-case reg_no -> student
    user_by_email: dict[str, str | None]           # lower-case email -> reg_no of that account (None if not a student)
    allowed_domains: list[str] | None = None
    eligibility: dict | None = None
    default_batch: str | None = None
    session_name: str = ""


def validate_sheet(sheet: Sheet, ctx: ImportContext) -> list[SheetRow]:
    out: list[SheetRow] = []
    seen_reg: dict[str, int] = {}
    seen_email: dict[str, int] = {}
    elig = ctx.eligibility or {}
    domains = {d.lower() for d in ctx.allowed_domains or []}
    for n, raw in sheet.rows:
        r = SheetRow(n)
        bad = lambda col, msg: r.issues.append(Issue(n, col, sheet.label(col), msg))  # noqa: E731
        reg, email, name = raw.get("reg_no", "").upper(), raw.get("email", "").lower(), raw.get("full_name", "")
        for col, val in (("reg_no", reg), ("full_name", name), ("email", email)):
            if not val:
                bad(col, "is required")
        if reg and (len(reg) > 30 or not re.fullmatch(r"[A-Z0-9][A-Z0-9\-_/. ]*", reg)):
            bad("reg_no", "is not a valid registration number (letters, digits and - _ / . only, max 30)")
        if name and len(name) > 150:
            bad("full_name", "is too long (maximum 150 characters)")
        if email and not EMAIL_RE.match(email):
            bad("email", "is not a valid email address")
        elif email and domains and email.rsplit("@", 1)[-1] not in domains:
            bad("email", "is not on an authorised university domain")
        # duplicates inside the file
        if reg:
            if reg in seen_reg:
                bad("reg_no", f"duplicate of row {seen_reg[reg]} in this file")
            else:
                seen_reg[reg] = n
        if email:
            if email in seen_email:
                bad("email", f"duplicate of row {seen_email[email]} in this file")
            else:
                seen_email[email] = n
        # database state
        existing = ctx.existing_by_reg.get(reg)
        action = "create"
        if existing is not None:
            action = "link"
            if existing.email.lower() != email and email:
                bad("email", f"registration number {reg} already belongs to a different account ({existing.email})")
            elif existing.registered_in_session:
                bad("reg_no", f"already registered for {ctx.session_name or 'the active session'}")
            elif name and existing.full_name.strip().lower() != name.strip().lower():
                r.warnings.append("name differs from the existing record; the existing name is kept")
        elif email and email in ctx.user_by_email:
            other = ctx.user_by_email[email]
            bad("email", "is already used by another account" + (f" (registration number {other})" if other else ""))
        # batch
        batch = re.sub(r"\s+", " ", raw.get("batch", "")).strip() or (ctx.default_batch or "")
        if not batch:
            bad("batch", "is required (add a Batch column or choose a default batch)")
        elif len(batch) > 60:
            bad("batch", "is too long (maximum 60 characters)")
        # numeric attributes
        sem = cgpa = hours = None
        for col, kind, lo, hi in (("semester", int, 1, 14), ("cgpa", float, 0, 4), ("credit_hours", int, 0, 300)):
            val = raw.get(col, "")
            if not val:
                continue
            try:
                v = kind(float(val))
            except ValueError:
                bad(col, "must be a number")
                continue
            if not lo <= v <= hi:
                bad(col, f"must be between {lo} and {hi}")
                continue
            sem, cgpa, hours = (v if col == "semester" else sem), (v if col == "cgpa" else cgpa), (v if col == "credit_hours" else hours)
        if elig.get("min_cgpa") is not None and (cgpa is None or cgpa < elig["min_cgpa"]):
            r.warnings.append(f"CGPA missing or below {elig['min_cgpa']}: eligibility must be confirmed")
        if elig.get("min_credit_hours") is not None and (hours is None or hours < elig["min_credit_hours"]):
            r.warnings.append(f"credit hours missing or below {elig['min_credit_hours']}: eligibility must be confirmed")
        if not r.issues:
            r.action = action
            r.data = {"reg_no": reg, "full_name": name[:150], "email": email, "batch": batch, "semester": sem, "cgpa": cgpa,
                      "credit_hours": hours, "user_id": existing.user_id if existing else None}
        out.append(r)
    return out


def template_csv() -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Reg No", "Name", "Email", "Batch", "Semester", "CGPA", "Credit Hours"])
    w.writerow(["SAMPLE-0001", "Sample Student (replace)", "sample.student@example.edu", "Spring 2025", "7", "3.20", "100"])
    return buf.getvalue()

