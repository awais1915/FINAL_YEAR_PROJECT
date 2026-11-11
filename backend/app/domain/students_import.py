"""Coordinator student-list import (Module 1/14). Pure validation; the router performs the transaction."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

COLUMNS = ["full_name", "email", "reg_no", "semester", "cgpa", "credit_hours"]
REQUIRED = ["full_name", "email", "reg_no"]
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
DEFAULT_ELIGIBILITY = {"min_cgpa": None, "min_credit_hours": None}  # CUST policy 6(a) leaves thresholds to the department: set via system_config, never assumed
MAX_ROWS = 1000


@dataclass
class StudentRow:
    row: int
    data: dict | None = None
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def validate_students(rows: list[dict], existing_emails: set[str], existing_regs: set[str], allowed_domains: list[str] | None = None,
                      eligibility: dict | None = None) -> list[StudentRow]:
    if len(rows) > MAX_ROWS:
        raise ValueError(f"too many rows (max {MAX_ROWS})")
    elig = {**DEFAULT_ELIGIBILITY, **(eligibility or {})}
    out, seen_e, seen_r = [], set(), set()
    for i, raw in enumerate(rows, start=2):
        r = StudentRow(i)
        g = lambda k: str(raw.get(k) if raw.get(k) is not None else "").strip()  # noqa: E731
        for k in REQUIRED:
            if not g(k):
                r.errors.append(f"{k} is required")
        email, reg = g("email").lower(), g("reg_no").upper()
        if email and not EMAIL_RE.match(email):
            r.errors.append("email is not valid")
        elif email and allowed_domains and email.rsplit("@", 1)[-1] not in {d.lower() for d in allowed_domains}:
            r.errors.append("email domain is not an authorised university domain")
        if email in existing_emails or email in seen_e:
            r.errors.append("duplicate email")
        if reg and (reg in existing_regs or reg in seen_r):
            r.errors.append("duplicate registration number")
        sem = cgpa = hours = None
        for key, kind in (("semester", int), ("cgpa", float), ("credit_hours", int)):
            if g(key):
                try:
                    v = kind(float(g(key)))
                except ValueError:
                    r.errors.append(f"{key} must be a number")
                    continue
                if key == "cgpa" and not 0 <= v <= 4:
                    r.errors.append("cgpa must be between 0 and 4")
                if key == "semester" and not 1 <= v <= 14:
                    r.errors.append("semester must be 1-14")
                if key == "credit_hours" and not 0 <= v <= 300:
                    r.errors.append("credit_hours must be 0-300")
                sem, cgpa, hours = (v if key == "semester" else sem), (v if key == "cgpa" else cgpa), (v if key == "credit_hours" else hours)
        if elig["min_cgpa"] is None and elig["min_credit_hours"] is None:
            r.warnings.append("eligibility not checked: thresholds are not configured")
        else:
            if elig["min_cgpa"] is not None and (cgpa is None or cgpa < elig["min_cgpa"]):
                r.warnings.append(f"CGPA missing or below {elig['min_cgpa']}: eligibility must be confirmed")
            if elig["min_credit_hours"] is not None and (hours is None or hours < elig["min_credit_hours"]):
                r.warnings.append(f"credit hours missing or below {elig['min_credit_hours']}: eligibility must be confirmed")
        if not r.errors:
            r.data = {"full_name": g("full_name")[:150], "email": email, "reg_no": reg, "semester": sem, "cgpa": cgpa}
            seen_e.add(email); seen_r.add(reg)
        out.append(r)
    return out
