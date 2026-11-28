"""Organisation/opportunity rules: normalisation, validation, duplicate keys, status lifecycle, CSV/XLSX import.

Pure Python (no DB) so it is unit-testable. External or imported text is untrusted: it is trimmed, length-limited
and URL-checked here, and the frontend must render it as plain text (never as HTML).
"""
from __future__ import annotations

import csv
import io
import ipaddress
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from urllib.parse import urlparse

from app.domain.lifecycle import Actor

WORK_MODES = {"onsite", "remote", "hybrid", "unknown"}
APPLICATION_METHODS = {"internal", "external"}
_LEGAL_SUFFIX = re.compile(r"\b(pvt|private|ltd|limited|llc|inc|corp|corporation|co|company|smc|plc)\b\.?", re.I)

IMPORT_COLUMNS = ["organisation_name", "organisation_website", "organisation_city", "organisation_industry", "title",
                  "description", "required_skills", "preferred_skills", "domain", "work_mode", "duration_weeks",
                  "location", "stipend", "application_deadline", "application_method", "application_url"]
REQUIRED_COLUMNS = ["organisation_name", "title"]
MAX_ROWS = 500


def normalize_name(name: str) -> str:
    """'ABC Technologies (Pvt.) Ltd' and 'abc technologies' -> 'abc technologies' (duplicate key, not display)."""
    s = re.sub(r"[^\w\s]", " ", (name or "").lower())
    s = _LEGAL_SUFFIX.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def normalize_title(title: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s+#.]", " ", (title or "").lower())).strip()


def parse_skills(raw: str | list[str] | None) -> list[str]:
    if raw is None:
        return []
    items = raw if isinstance(raw, list) else re.split(r"[;,|\n]", raw)
    seen, out = set(), []
    for it in items:
        s = re.sub(r"\s+", " ", str(it)).strip()
        if s and s.lower() not in seen and len(s) <= 60:
            seen.add(s.lower())
            out.append(s)
    return out[:50]


def is_safe_url(url: str | None) -> bool:
    """http(s) only; rejects credentials, localhost and private/loopback IP literals (basic SSRF/redirect hygiene).
    DNS-based SSRF must still be handled by any server-side fetcher; this module never fetches."""
    if not url:
        return False
    try:
        p = urlparse(url.strip())
        host = (p.hostname or "").lower()
    except ValueError:
        return False
    if p.scheme not in {"http", "https"} or not host or p.username or p.password or len(url) > 2048:
        return False
    if host == "localhost" or host.endswith((".local", ".internal")):
        return False
    try:
        ip = ipaddress.ip_address(host)
        return not (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved)
    except ValueError:
        return "." in host


def _parse_date(v: str) -> date | None:
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(v.strip(), fmt).date()
        except ValueError:
            continue
    return None


@dataclass
class RowResult:
    row: int
    data: dict | None = None
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    duplicate_of: str | None = None  # 'file row N' or 'existing'


def validate_row(raw: dict, row: int) -> RowResult:
    r = RowResult(row)
    g = lambda k: (str(raw.get(k) or "").strip())  # noqa: E731
    for col in REQUIRED_COLUMNS:
        if not g(col):
            r.errors.append(f"{col} is required")
    if len(g("organisation_name")) > 200:
        r.errors.append("organisation_name too long (max 200)")
    if len(g("title")) > 200:
        r.errors.append("title too long (max 200)")
    mode = g("work_mode").lower() or "unknown"
    if mode not in WORK_MODES:
        r.errors.append(f"work_mode must be one of {sorted(WORK_MODES)}")
    method = g("application_method").lower() or "external"
    if method not in APPLICATION_METHODS:
        r.errors.append(f"application_method must be one of {sorted(APPLICATION_METHODS)}")
    for col in ("organisation_website", "application_url"):
        if g(col) and not is_safe_url(g(col)):
            r.errors.append(f"{col} is not a valid public http(s) URL")
    if method == "external" and not g("application_url"):
        r.warnings.append("external application without application_url; students will see no link")
    weeks = None
    if g("duration_weeks"):
        try:
            weeks = int(float(g("duration_weeks")))
            if not 1 <= weeks <= 52:
                raise ValueError
        except ValueError:
            r.errors.append("duration_weeks must be a whole number 1-52")
    deadline = None
    if g("application_deadline"):
        deadline = _parse_date(g("application_deadline"))
        if deadline is None:
            r.errors.append("application_deadline must be YYYY-MM-DD or DD/MM/YYYY")
        elif deadline < date.today():
            r.warnings.append("application_deadline is in the past")
    if r.errors:
        return r
    r.data = {
        "organisation_name": g("organisation_name"), "organisation_website": g("organisation_website") or None,
        "organisation_city": g("organisation_city") or None, "organisation_industry": g("organisation_industry") or None,
        "title": g("title"), "description": g("description")[:5000] or None,
        "required_skills": parse_skills(raw.get("required_skills")), "preferred_skills": parse_skills(raw.get("preferred_skills")),
        "domain": g("domain") or None, "work_mode": mode, "duration_weeks": weeks, "location": g("location") or None,
        "stipend": g("stipend") or None, "application_deadline": deadline, "application_method": method,
        "application_url": g("application_url") or None,
    }  # missing optional values stay None: never invented
    return r


def duplicate_key(org_name: str, title: str) -> tuple[str, str]:
    return normalize_name(org_name), normalize_title(title)


def validate_import(rows: list[dict], existing_keys: set[tuple[str, str]]) -> list[RowResult]:
    """Row-level validation plus duplicates inside the file and against existing records."""
    if len(rows) > MAX_ROWS:
        raise ValueError(f"too many rows (max {MAX_ROWS})")
    results, seen = [], {}
    for i, raw in enumerate(rows, start=2):  # row 1 is the header
        res = validate_row(raw, i)
        if res.data:
            key = duplicate_key(res.data["organisation_name"], res.data["title"])
            if key in existing_keys:
                res.duplicate_of = "existing"
                res.errors.append("duplicate of an existing opportunity")
            elif key in seen:
                res.duplicate_of = f"file row {seen[key]}"
                res.errors.append(f"duplicate of row {seen[key]} in this file")
            else:
                seen[key] = i
        results.append(res)
    return results


def parse_table(filename: str, content: bytes, required: list[str] | None = None) -> list[dict]:
    """CSV or XLSX bytes -> list of dicts keyed by lower-cased header. Unknown columns are ignored."""
    name = filename.lower()
    if name.endswith(".csv"):
        text = content.decode("utf-8-sig")
        rows = list(csv.DictReader(io.StringIO(text)))
    elif name.endswith(".xlsx"):
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(content), read_only=True, data_only=True).active
        it = ws.iter_rows(values_only=True)
        header = [str(h or "").strip() for h in next(it, [])]
        rows = [dict(zip(header, ["" if c is None else c for c in r])) for r in it if any(c not in (None, "") for c in r)]
    else:
        raise ValueError("unsupported file type (use .csv or .xlsx)")
    out = []
    for r in rows:
        out.append({str(k or "").strip().lower(): v for k, v in r.items() if k is not None})
    req = REQUIRED_COLUMNS if required is None else required
    if out and not set(req) <= set(out[0]):
        raise ValueError(f"missing required columns: {[c for c in req if c not in out[0]]}")
    return out


def template_csv() -> str:
    sample = ["Sample Org (Demo)", "https://example.org", "Islamabad", "Software", "Backend Intern (Sample)",
              "Sample description", "Python; SQL", "Docker", "Web Development", "hybrid", "8", "Islamabad", "",
              "2026-07-15", "external", "https://example.org/careers/1"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(IMPORT_COLUMNS)
    w.writerow(sample)
    return buf.getvalue()


# --- Opportunity status lifecycle (coordinator-only; students never see anything but 'published') ---
OPP_TRANSITIONS = {
    ("pending_review", "approved"), ("pending_review", "rejected"), ("approved", "published"),
    ("approved", "rejected"), ("published", "closed"), ("published", "archived"), ("closed", "archived"),
    ("rejected", "pending_review"), ("closed", "published"),
    ("pending_review", "archived"), ("approved", "archived"), ("rejected", "archived"),
}
STUDENT_VISIBLE = "published"


def check_opportunity_transition(current: str, target: str, actor: Actor) -> None:
    if actor is not Actor.coordinator:
        raise PermissionError("only the Coordinator may change opportunity status")
    if (current, target) not in OPP_TRANSITIONS:
        raise ValueError(f"opportunity: {current} -> {target} is not a valid transition")


def is_open_for_applications(status: str, deadline: date | None, today: date) -> bool:
    return status == STUDENT_VISIBLE and (deadline is None or deadline >= today)
