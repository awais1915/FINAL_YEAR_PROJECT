"""STRICT internship-only policy for external opportunities (pure Python, no I/O, unit-testable).

Rules (see docs/EXTERNAL_SOURCES.md):
  1. Only internships: the title or the source's own employment type must say intern/internship/trainee; listings the
     source explicitly types as full-time / part-time / contract / freelance are rejected.
  2. Duration 6-8 weeks. Read from a structured field first, otherwise from the description. Explicitly outside the
     range -> rejected. Missing / unclear / ambiguous -> kept as "unverified" (Duration Verification Required) and can
     never be approved until a Coordinator confirms it. Duration, eligibility and company are NEVER invented.
  3. Location priority: Islamabad/Rawalpindi (tier 0) > other Pakistani cities (tier 1) > international remote (tier 2).
  4. International remote listings are accepted only when the source says applicants from Pakistan may apply
     (Pakistan, Worldwide, Anywhere, Asia ...). Otherwise rejected.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

MIN_WEEKS, MAX_WEEKS = 6, 8
WEEKS_PER_MONTH = 4.345
VERIFIED, UNVERIFIED, OUT_OF_RANGE = "verified", "unverified", "out_of_range"

# ---------------------------------------------------------------------------------------------------------- internship
_INTERN = re.compile(r"\b(intern|interns|internship|internships|trainee|trainees|traineeship)\b", re.I)
_NON_INTERN_TYPES = re.compile(r"full[- ]?time|part[- ]?time|contract|freelance|permanent|temporary|seasonal", re.I)
_SENIOR_TITLE = re.compile(r"\b(senior|sr\.?|lead|principal|head of|director|manager)\b", re.I)


def is_internship(title: str, employment_types: list[str] | None = None) -> tuple[bool, str]:
    types = " ".join(employment_types or [])
    says_intern_type = bool(_INTERN.search(types))
    if not (_INTERN.search(title or "") or says_intern_type):
        return False, "title/type does not say internship"
    if _SENIOR_TITLE.search(title or ""):
        return False, "senior title"
    if employment_types and not says_intern_type and _NON_INTERN_TYPES.search(types):
        return False, f"source types it as {types}"
    return True, "title/type says internship"


# ---------------------------------------------------------------------------------------------------------- duration
_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
          "eleven": 11, "twelve": 12, "sixteen": 16}
_N = r"(\d{1,2}(?:\.\d)?|" + "|".join(_WORDS) + r")"
_DUR = re.compile(rf"\b{_N}\s*(?:(?:-|\u2013|\u2014|to|and|or)\s*{_N}\s*)?-?\s*(weeks?|wks?|months?)\b"
                  r"(?!\s*(?:of\s+)?(?:\w+\s+)?experience)", re.I)
_CONTEXT = re.compile(r"intern|program|duration|period|placement|training|term\b|length|commit|last|lasting|runs?\b|"
                      r"summer|fellowship|cohort|full[- ]?time", re.I)
_NOISE_BEFORE = re.compile(r"(within|after|every|per|each|once|notice|respond|response|reply|hear|review|apply|"
                           r"application|deadline|posted|ago|probation|trial|first)\W*(?:\w+\W+){0,3}$", re.I)


@dataclass
class Duration:
    status: str  # verified | unverified | out_of_range
    weeks: int | None  # only when explicitly stated; the LOWER bound for a stated range
    basis: str  # the exact text that was used (or why it is unknown)
    source: str | None  # structured | description | None


def _num(tok: str) -> float:
    t = tok.lower()
    return float(_WORDS[t]) if t in _WORDS else float(t)


def _classify(lo: float, hi: float, unit: str) -> str:
    months = unit.lower().startswith("month")
    if months:
        lo, hi = lo * WEEKS_PER_MONTH, hi * WEEKS_PER_MONTH
        if lo >= MIN_WEEKS and hi <= MAX_WEEKS:
            return VERIFIED
        if hi < 5 or lo > 9.5:
            return OUT_OF_RANGE
        return UNVERIFIED  # e.g. "2 months" (~8.7 weeks): too approximate to auto-verify
    if lo >= MIN_WEEKS and hi <= MAX_WEEKS:
        return VERIFIED
    if hi < MIN_WEEKS or lo > MAX_WEEKS:
        return OUT_OF_RANGE
    return UNVERIFIED  # overlapping range such as "4-8 weeks" or "6-12 weeks"


def extract_duration(title: str = "", description: str = "", structured_weeks: float | None = None) -> Duration:
    """Structured value wins; otherwise only durations that sit next to internship-related wording count."""
    if structured_weeks is not None:
        st = _classify(structured_weeks, structured_weeks, "weeks")
        return Duration(st, int(structured_weeks), f"Structured field: {structured_weeks:g} weeks", "structured")
    text = f"{title or ''}. {description or ''}"
    found: list[tuple[str, int, str]] = []  # (status, weeks, snippet)
    for m in _DUR.finditer(text):
        s, e = m.span()
        if _NOISE_BEFORE.search(text[max(0, s - 40):s]) or not _CONTEXT.search(text[max(0, s - 90):e + 90]):
            continue
        lo = _num(m.group(1))
        hi = _num(m.group(2)) if m.group(2) else lo
        if lo > hi:
            lo, hi = hi, lo
        unit = m.group(3)
        weeks = int(round(lo * (WEEKS_PER_MONTH if unit.lower().startswith("month") else 1)))
        found.append((_classify(lo, hi, unit), weeks, re.sub(r"\s+", " ", text[max(0, s - 40):e + 40]).strip()))
    if not found:
        return Duration(UNVERIFIED, None, "No explicit duration found in the listing", None)
    statuses = {f[0] for f in found}
    if statuses == {OUT_OF_RANGE}:
        return Duration(OUT_OF_RANGE, found[0][1], found[0][2], "description")
    if statuses == {VERIFIED}:
        return Duration(VERIFIED, found[0][1], found[0][2], "description")
    keep = next((f for f in found if f[0] == UNVERIFIED), found[0])
    return Duration(UNVERIFIED, None, "Unclear or conflicting durations: " + keep[2], "description")


def duration_is_valid(weeks: int | None) -> bool:
    return weeks is not None and MIN_WEEKS <= weeks <= MAX_WEEKS


# ---------------------------------------------------------------------------------------------------------- location
_TIER0 = ("islamabad", "rawalpindi")
_TIER1 = ("pakistan", "lahore", "karachi", "peshawar", "faisalabad", "multan", "quetta", "sialkot", "gujranwala",
          "abbottabad", "bahawalpur", "sargodha", "gujrat", "sukkur", "mardan", "wah cantt", "murree", "taxila")
_REMOTE = re.compile(r"\b(remote|work from home|wfh|virtual|anywhere|telecommut\w*)\b", re.I)
_ELIGIBLE_GEO = re.compile(r"\b(pakistan|worldwide|anywhere|global|international|asia|south asia|apac|any location|all countries)\b", re.I)


@dataclass
class Place:
    accepted: bool
    tier: int | None  # 0 Islamabad/Rawalpindi, 1 other Pakistan, 2 international remote eligible for Pakistan
    eligibility: str  # confirmed | unknown | not_eligible
    note: str
    remote: bool


def classify_place(location: str | None, geo: str | None = None, text: str = "") -> Place:
    loc = (location or "").lower()
    remote = bool(_REMOTE.search(f"{location or ''} {geo or ''}"))
    if any(c in loc for c in _TIER0):
        return Place(True, 0, "confirmed", f"Located in {location}", remote)
    if any(c in loc for c in _TIER1) or ("hyderabad" in loc and "pakistan" in loc):
        return Place(True, 1, "confirmed", f"Located in {location}", remote)
    if remote or geo:
        region = geo or location or ""
        if re.search(r"\bpakistan\b", region, re.I) or _ELIGIBLE_GEO.search(region):
            return Place(True, 2, "confirmed", f"Source lists '{region.strip()}' as an eligible region", True)
        m = re.search(r"[^.]{0,80}\bpakistan\b[^.]{0,60}", text or "", re.I)
        if m and re.search(r"eligible|open to|apply|applicants|candidates|from", m.group(0), re.I):
            return Place(True, 2, "confirmed", "Description mentions Pakistan: " + re.sub(r"\s+", " ", m.group(0)).strip(), True)
        return Place(False, None, "unknown" if not geo and not location else "not_eligible",
                     f"Remote listing; applicants from Pakistan not confirmed (region: {region.strip() or 'not stated'})", True)
    return Place(False, None, "not_eligible", f"Outside Pakistan and not remote ({location or 'location not stated'})", False)


# ---------------------------------------------------------------------------------------------------------- verdict
@dataclass
class Verdict:
    accepted: bool
    reason: str | None  # not_internship | duration_out_of_range | not_eligible
    detail: str
    duration: Duration | None = None
    place: Place | None = None


def evaluate(title: str, employment_types: list[str] | None, description: str, location: str | None, geo: str | None,
             structured_weeks: float | None = None) -> Verdict:
    ok, why = is_internship(title, employment_types)
    if not ok:
        return Verdict(False, "not_internship", why)
    dur = extract_duration(title, description, structured_weeks)
    if dur.status == OUT_OF_RANGE:
        return Verdict(False, "duration_out_of_range", dur.basis, dur)
    place = classify_place(location, geo, f"{title}. {description}")
    if not place.accepted:
        return Verdict(False, "not_eligible", place.note, dur, place)
    return Verdict(True, None, "accepted", dur, place)


FRESH_DAYS_DEFAULT = 60


def is_student_visible(status: str, duration_status: str | None, duration_weeks: int | None, deadline: date | None,
                       today: date) -> bool:
    """Python mirror of services.visibility.student_visible_clause (used for single-record checks)."""
    return (status == "published" and duration_status == VERIFIED and duration_is_valid(duration_weeks)
            and (deadline is None or deadline >= today))
