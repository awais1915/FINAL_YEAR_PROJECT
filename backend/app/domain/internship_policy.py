"""Internship policy for external opportunities (pure Python, no I/O, unit-testable).

Rules (see docs/EXTERNAL_SOURCES.md):
  1. Only internships. The source's employment type, the title and the full description are inspected. A listing is
     rejected as `not_internship` only when none of them indicates an internship (or the title is clearly senior).
     A title/type conflict (e.g. title "Intern" but type "Full-Time") is kept and flagged for review, not rejected.
  2. Duration 6-8 weeks. Read from a structured field first, otherwise from the description.
       * explicitly outside the range (< 6 or > 8 weeks, e.g. "3-6 month internship") -> rejected (`duration_out_of_range`)
       * missing / unclear / conflicting -> KEPT with status `unverified` ("Duration Verification Required"), sent to the
         Coordinator Review Queue, and never visible to students until the Coordinator confirms a 6-8 week duration.
  3. Location priority: Islamabad/Rawalpindi (tier 0) > other Pakistani cities (tier 1) > international remote (tier 2).
  4. Pakistan eligibility is never assumed:
       * confirmed      - the source names Pakistan, or says Worldwide / Anywhere / all countries
       * unconfirmed    - broad regions (APAC, Asia, EMEA, "international") or no region at all -> kept and flagged
       * not eligible   - the source restricts the role to named countries/regions that exclude Pakistan -> rejected
                          (`region_excludes_pakistan`; this is the source's own statement, not an assumption)
  5. Work modes: Remote, Hybrid and On-site are detected from structured fields or listing text whenever provided.
Duration, eligibility, stipend and company are NEVER invented.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

MIN_WEEKS, MAX_WEEKS = 6, 8
WEEKS_PER_MONTH = 4.345
VERIFIED, UNVERIFIED, OUT_OF_RANGE = "verified", "unverified", "out_of_range"

# ---------------------------------------------------------------------------------------------------------- internship
_INTERN = re.compile(r"\b(intern|interns|internship|internships|trainee|trainees|traineeship)\b", re.I)
_NON_INTERN_TYPES = re.compile(r"full[- ]?time|part[- ]?time|contract|freelance|permanent|temporary|seasonal", re.I)
_SENIOR_TITLE = re.compile(r"\b(senior|sr\.?|lead|principal|head of|director|manager)\b", re.I)
# Description wording that describes THIS role as an internship (not "we also offer internships" in a footer).
_DESC_INTERN = re.compile(
    r"\b(?:this|our|the|an?|paid|unpaid|remote|summer|winter)\s+(?:\w+\s+){0,3}?(?:internship|traineeship)\b"
    r"(?:\s+(?:program(?:me)?|position|role|opportunit(?:y|ies)|is|will|lasts?|runs?))?"
    r"|\b(?:internship|traineeship)\s+(?:program(?:me)?|position|role|opportunity)\b", re.I)


@dataclass
class InternshipCheck:
    ok: bool
    basis: str
    flag: str | None = None  # set when the listing is kept but the classification needs a human look


def check_internship(title: str, employment_types: list[str] | None = None, description: str = "") -> InternshipCheck:
    """Inspect type, title and full description. Only a *confirmed* non-internship returns ok=False."""
    types = " ".join(employment_types or [])
    type_says = bool(_INTERN.search(types))
    title_says = bool(_INTERN.search(title or ""))
    desc_says = bool(_DESC_INTERN.search(description or ""))
    if _SENIOR_TITLE.search(title or "") and not type_says:
        return InternshipCheck(False, "senior title")
    if type_says and title_says:
        return InternshipCheck(True, "source type and title say internship")
    if type_says:
        return InternshipCheck(True, "source employment type is internship")
    if title_says:
        if employment_types and _NON_INTERN_TYPES.search(types) and not desc_says:
            return InternshipCheck(True, f"title says internship but source types it as {types}", "type_conflict")
        return InternshipCheck(True, "title says internship")
    if desc_says:
        if employment_types and _NON_INTERN_TYPES.search(types):
            return InternshipCheck(False, f"source types it as {types}; internship only mentioned in the description")
        return InternshipCheck(True, "description describes the role as an internship", "internship_inferred_from_description")
    if employment_types and _NON_INTERN_TYPES.search(types):
        return InternshipCheck(False, f"source types it as {types}")
    return InternshipCheck(False, "type, title and description do not indicate an internship")


def is_internship(title: str, employment_types: list[str] | None = None, description: str = "") -> tuple[bool, str]:
    """Backwards-compatible wrapper used by imports and older callers."""
    c = check_internship(title, employment_types, description)
    return c.ok, c.basis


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
_HYBRID = re.compile(r"\b(hybrid)\b", re.I)
_ONSITE = re.compile(r"\b(on[- ]?site|in[- ]?office|office[- ]?based|in[- ]?person)\b", re.I)
# The source explicitly says applicants from anywhere / Pakistan may apply.
_CONFIRMED_GEO = re.compile(r"\b(pakistan|worldwide|world[- ]?wide|anywhere|global(?:ly)?|any location|all countries|any country)\b", re.I)
# Broad regions that MAY include Pakistan but do not say so: kept, flagged as unconfirmed.
_BROAD_GEO = re.compile(r"\b(apac|asia(?:[- ]pacific)?|south asia|emea|international|middle east|mena|gcc|global south)\b", re.I)


def detect_work_mode(explicit_mode: str | None, title: str = "", description: str = "", location: str | None = None,
                     employment_types: list[str] | None = None) -> str:
    """Resolve work mode ('remote' | 'hybrid' | 'onsite' | 'unknown') from explicit fields or listing text."""
    em = (explicit_mode or "").strip().lower()
    if em in {"remote", "hybrid", "onsite"}:
        return em
    if em in {"on-site", "on_site", "in-office", "office"}:
        return "onsite"
    if em in {"virtual", "wfh"}:
        return "remote"
    hay = " ".join([title or "", " ".join(employment_types or []), location or "", (description or "")[:1500]])
    if _HYBRID.search(hay):
        return "hybrid"
    if _REMOTE.search(hay):
        return "remote"
    if _ONSITE.search(hay):
        return "onsite"
    loc = (location or "").lower()
    if any(c in loc for c in _TIER0) or any(c in loc for c in _TIER1):
        return "onsite"
    return "unknown"


@dataclass
class Place:
    accepted: bool
    tier: int | None  # 0 Islamabad/Rawalpindi, 1 other Pakistan, 2 international remote / unknown location
    eligibility: str  # confirmed | unconfirmed | not_eligible
    note: str
    remote: bool


CONFIRMED, UNCONFIRMED, NOT_ELIGIBLE = "confirmed", "unconfirmed", "not_eligible"


def classify_place(location: str | None, geo: str | None = None, text: str = "") -> Place:
    loc = (location or "").lower()
    remote = bool(_REMOTE.search(f"{location or ''} {geo or ''}"))
    if any(c in loc for c in _TIER0):
        return Place(True, 0, CONFIRMED, f"Located in {location}", remote)
    if any(c in loc for c in _TIER1) or ("hyderabad" in loc and "pakistan" in loc):
        return Place(True, 1, CONFIRMED, f"Located in {location}", remote)
    region = (geo or location or "").strip()
    m = re.search(r"[^.]{0,80}\bpakistan\b[^.]{0,60}", text or "", re.I)
    if m and re.search(r"eligible|open to|apply|applicants|candidates|from|based in", m.group(0), re.I):
        return Place(True, 2, CONFIRMED, "Description mentions Pakistan: " + re.sub(r"\s+", " ", m.group(0)).strip(), True)
    if region and _CONFIRMED_GEO.search(region):
        return Place(True, 2, CONFIRMED, f"Source lists '{region}' as the eligible region", True)
    if not region or re.fullmatch(r"(?i)(fully\s+)?remote", region):
        return Place(True, 2, UNCONFIRMED, "Location / eligible region not stated by the source; Pakistan eligibility not confirmed", remote or not region)
    if _BROAD_GEO.search(region):
        return Place(True, 2, UNCONFIRMED, f"Source region '{region}' may include Pakistan but does not say so; verify before publishing", True)
    if remote or geo:
        return Place(False, None, NOT_ELIGIBLE, f"Source restricts the role to '{region}', which does not include Pakistan", True)
    return Place(False, None, NOT_ELIGIBLE, f"On-site outside Pakistan ({region})", False)


# ---------------------------------------------------------------------------------------------------------- verdict
# Automatic rejections (each is a confirmed fact from the listing, never a guess).
REJECT_NOT_INTERNSHIP = "not_internship"
REJECT_DURATION = "duration_out_of_range"
REJECT_REGION = "region_excludes_pakistan"
# Review flags: the record is kept as pending_review and a Coordinator must check it.
FLAG_DURATION = "duration_verification_required"
FLAG_ELIGIBILITY = "eligibility_unconfirmed"


@dataclass
class Verdict:
    accepted: bool
    reason: str | None  # rejection reason (see REJECT_*) when not accepted
    detail: str
    duration: Duration | None = None
    place: Place | None = None
    flags: list[str] = field(default_factory=list)  # review flags when accepted


def evaluate(title: str, employment_types: list[str] | None, description: str, location: str | None, geo: str | None,
             structured_weeks: float | None = None) -> Verdict:
    chk = check_internship(title, employment_types, description)
    if not chk.ok:
        return Verdict(False, REJECT_NOT_INTERNSHIP, chk.basis)
    dur = extract_duration(title, description, structured_weeks)
    if dur.status == OUT_OF_RANGE:
        return Verdict(False, REJECT_DURATION, dur.basis, dur)
    place = classify_place(location, geo, f"{title}. {description}")
    if not place.accepted:
        return Verdict(False, REJECT_REGION, place.note, dur, place)
    flags = []
    if dur.status != VERIFIED or not duration_is_valid(dur.weeks):
        flags.append(FLAG_DURATION)
    if place.eligibility != CONFIRMED:
        flags.append(FLAG_ELIGIBILITY)
    if chk.flag:
        flags.append(chk.flag)
    return Verdict(True, None, "accepted" if not flags else "kept for Coordinator review: " + ", ".join(flags), dur, place, flags)


FRESH_DAYS_DEFAULT = 60


def is_student_visible(status: str, duration_status: str | None, duration_weeks: int | None, deadline: date | None,
                       today: date) -> bool:
    """Python mirror of services.visibility.student_visible_clause (used for single-record checks)."""
    return (status == "published" and duration_status == VERIFIED and duration_is_valid(duration_weeks)
            and (deadline is None or deadline >= today))
