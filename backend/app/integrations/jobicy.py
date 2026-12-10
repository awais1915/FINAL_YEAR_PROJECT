"""Jobicy connector (public remote-jobs API) and generic classification of external listings.

Current documented API (checked 2026-12-04 at https://jobicy.com/jobs-rss-feed):
 * GET https://jobicy.com/api/jobs  (no key). Params: count (1-100), geo (comma list, e.g. "apac,anywhere"),
   type (contract | full-time | internship | part-time), tag (keyword over title + description), cursor.
 * Response: {success, jobCount, hasMore, nextCursor, jobs: [{id, url, jobTitle, companyName, jobType[], jobTypeSlugs[],
   jobGeo, jobLevel, jobExcerpt, jobDescription (HTML), pubDate, salaryMin, salaryMax, salaryCurrency, salaryPeriod}]}.
 * Only the last 7 days are served. Pagination: pass nextCursor back as `cursor` until it is null.
 * Fair use: 30 requests/s per IP; on HTTP 429 honour Retry-After; start an automated pass at most once per hour and
   avoid minute :00. Attribution: credit Jobicy, keep apply links pointing to the original Jobicy job page, never present
   listings as our own postings.
External content is untrusted: HTML is stripped, lengths are capped, URLs are validated. Never fabricated: duration,
stipend, deadline, eligibility. Remote jobs are NOT assumed to accept applicants from Pakistan.
"""
from __future__ import annotations

import html
import json
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from urllib.parse import urlencode, urlparse

from app.domain.opportunities import is_safe_url, normalize_name, normalize_title
from app.domain.skills import extract_skills, infer_domains

DEFAULT_URL = "https://jobicy.com/api/jobs"
ALLOWED_HOSTS = {"jobicy.com"}
SOURCE = "jobicy"
ATTRIBUTION = "Listing via Jobicy (https://jobicy.com). Apply on the original Jobicy job page."
MIN_INTERVAL_HOURS = 1
# Regions whose listings can plausibly be open to applicants in Pakistan. Eligibility is still checked per record.
GEOS = ("apac", "anywhere")
# Internship-focused queries: the source's own employment type first, then keyword searches that catch listings the
# employer typed differently (each record is still classified from its type, title and full description).
QUERIES: tuple[tuple[str, str], ...] = (("type", "internship"), ("tag", "internship"), ("tag", "trainee"))
PAGE_SIZE = 100
MAX_PAGES_PER_QUERY = 5  # the API serves only 7 days of listings; this caps one run at 15 polite requests
INTERNSHIP_TAGS = tuple(v for k, v in QUERIES if k == "tag")
_TAG = re.compile(r"<[^>]+>")
_INTERN = re.compile(r"\b(intern|internship|trainee|apprentice)\b", re.I)
_GRAD = re.compile(r"\b(graduate|fresh graduate|new grad|recent graduate)\b", re.I)
_ENTRY = re.compile(r"\b(entry[- ]level|junior|jr\.?|associate)\b", re.I)
_SENIOR = re.compile(r"\b(senior|sr\.?|lead|principal|staff|head of|director|manager|architect)\b|\b([3-9]|1\d)\+?\s*(years|yrs)\b", re.I)


class SourceError(Exception):
    """Safe, user-facing description of a failed fetch."""


@dataclass
class Normalised:
    external_id: str
    title: str
    company: str
    description: str
    url: str
    location: str | None
    work_mode: str
    employment_types: list[str]
    level: str | None
    published: str | None
    salary: str | None = None  # only when the source states one
    structured_weeks: float | None = None  # only when the source has a duration field


def clean_text(raw: object, limit: int = 5000) -> str:
    s = html.unescape(_TAG.sub(" ", str(raw or "")))
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n\n", s)).strip()[:limit]


def classify(title: str, level: str | None, description: str, employment_types: list[str] | None = None) -> dict:
    """Returns {type, confidence, basis}. type: internship | graduate | entry_level | experienced | unknown.
    This is AI/rule INFERENCE, stored separately from source facts and correctable by the Coordinator."""
    t, lv = title or "", (level or "")
    et = " ".join(employment_types or [])
    if _INTERN.search(t) or _INTERN.search(et):
        return {"type": "internship", "confidence": 0.9, "basis": "title/type mentions intern/trainee"}
    if _GRAD.search(t) or _GRAD.search(lv):
        return {"type": "graduate", "confidence": 0.8, "basis": "title/level mentions graduate"}
    if _SENIOR.search(t) or re.search(r"senior|lead|manager|director", lv, re.I):
        return {"type": "experienced", "confidence": 0.85, "basis": "title/level indicates seniority"}
    if _ENTRY.search(t) or re.search(r"entry|junior|any", lv, re.I):
        return {"type": "entry_level", "confidence": 0.7, "basis": "title/level indicates entry level"}
    if _INTERN.search(description[:1500]):
        return {"type": "internship", "confidence": 0.5, "basis": "description mentions internship"}
    if _SENIOR.search(description[:1500]):
        return {"type": "experienced", "confidence": 0.5, "basis": "description asks for years of experience"}
    return {"type": "unknown", "confidence": 0.0, "basis": "no signal"}


def _salary(job: dict) -> str | None:
    """Only what the source states (salaryMin/Max/Currency/Period); never estimated."""
    lo, hi = job.get("salaryMin"), job.get("salaryMax")
    if lo in (None, "", 0) and hi in (None, "", 0):
        return None
    cur = clean_text(job.get("salaryCurrency"), 10)
    per = clean_text(job.get("salaryPeriod"), 20)
    amount = f"{lo}-{hi}" if lo not in (None, "") and hi not in (None, "") and lo != hi else str(hi if lo in (None, "") else lo)
    return clean_text(" ".join(x for x in (cur, amount, f"per {per}" if per else "") if x), 100) or None


def normalise_with_reason(job: object) -> tuple[Normalised | None, str | None]:
    """(record, None) or (None, skip reason). Every skipped record gets an explicit reason."""
    if not isinstance(job, dict):
        return None, "malformed_record"
    ext = str(job.get("id") or "").strip()
    if not ext:
        return None, "missing_id"
    title, company = clean_text(job.get("jobTitle") or job.get("title"), 200), clean_text(job.get("companyName") or job.get("company"), 200)
    if not title:
        return None, "missing_title"
    if not company:
        return None, "missing_company"
    url = str(job.get("url") or "").strip()
    if not is_safe_url(url):
        return None, "missing_or_unsafe_url"
    geo = job.get("jobGeo") or job.get("location")
    types = job.get("jobType") or job.get("jobTypeSlugs") or []
    types = [clean_text(x, 40) for x in (types if isinstance(types, list) else [types]) if x]
    lvl = job.get("jobLevel")
    if isinstance(lvl, list):
        lvl = ", ".join(str(x) for x in lvl if x)
    explicit_mode = str(job.get("work_mode") or job.get("workMode") or "").strip().lower() or None
    dur_raw = job.get("duration_weeks") or job.get("durationWeeks")
    structured_weeks = None
    if dur_raw is not None and str(dur_raw).strip() != "":
        try:
            structured_weeks = float(dur_raw)
        except (TypeError, ValueError):
            structured_weeks = None
    desc = clean_text(job.get("jobDescription") or job.get("jobExcerpt") or job.get("description"), 8000)
    return Normalised(ext, title, company, desc, url, clean_text(geo, 150) or None, explicit_mode or "remote", types,
                      clean_text(lvl, 60) if lvl else None, str(job.get("pubDate"))[:40] if job.get("pubDate") else None,
                      salary=_salary(job), structured_weeks=structured_weeks), None


def normalise(job: dict) -> Normalised | None:
    """None when the record lacks the minimum (id, title, company, safe url)."""
    return normalise_with_reason(job)[0]


def enrich(n: Normalised) -> dict:
    """Fields for the Opportunity row: source facts + clearly separated inference."""
    text = f"{n.title}. {n.description}"
    skills = extract_skills(text)
    names = [s["skill"] for s in skills]
    cls = classify(n.title, n.level, n.description, n.employment_types)
    return {"title": n.title, "description": n.description or None, "required_skills": names, "preferred_skills": [],
            "domain": (infer_domains(names) or [None])[0], "work_mode": n.work_mode,
            "location": (f"Remote ({n.location})" if n.location else "Remote"), "application_url": n.url,
            "external_source_id": n.external_id, "opportunity_type": cls["type"],
            "classification": {"inferred": True, "type": cls, "skills_inferred": names, "geo_restriction": n.location,
                               "note": "Remote listing: eligibility for applicants in Pakistan is NOT confirmed by the source.",
                               "attribution": ATTRIBUTION}}


def _check_payload(payload: object) -> list:
    if not isinstance(payload, dict) or not isinstance(payload.get("jobs", []), list):
        raise SourceError("Unexpected response format from the source.")
    if payload.get("success") is False:
        raise SourceError(f"The source returned an error: {clean_text(payload.get('error'), 200) or 'unknown error'}.")
    return payload.get("jobs", [])


def parse_payload_detailed(payload: object) -> tuple[list[Normalised], list[dict]]:
    """(valid records, skipped) where every skipped entry is {id, title, reason}."""
    out, skipped = [], []
    for j in _check_payload(payload):
        n, why = normalise_with_reason(j)
        if n is None:
            jd = j if isinstance(j, dict) else {}
            skipped.append({"id": str(jd.get("id") or "")[:40] or None, "title": clean_text(jd.get("jobTitle") or jd.get("title"), 120) or None,
                            "reason": why})
        else:
            out.append(n)
    return out, skipped


def parse_payload(payload: object) -> tuple[list[Normalised], int]:
    """(valid records, invalid count). Raises SourceError for a structurally wrong payload."""
    recs, skipped = parse_payload_detailed(payload)
    return recs, len(skipped)


def fetch(url: str = DEFAULT_URL, timeout: float = 10.0, retries: int = 3, opener=urllib.request.urlopen) -> dict:
    """HTTPS GET with timeout and exponential backoff. Host must be on the allow-list (no user-supplied URLs)."""
    p = urlparse(url)
    if p.scheme != "https" or (p.hostname or "") not in ALLOWED_HOSTS:
        raise SourceError("Source URL is not on the allow-list.")
    delay, last = 1.0, "unknown error"
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "InternshipPlacementSystem/1.0 (university FYP)", "Accept": "application/json"})
            with opener(req, timeout=timeout) as r:
                return json.loads(r.read(5_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code == 429:  # rate limited: do not hammer the provider, report Retry-After when given
                ra = (e.headers.get("Retry-After") if e.headers else None) or ""
                raise SourceError("The source rate-limited the request." + (f" Retry after {clean_text(ra, 20)} seconds." if ra else " Try again later."))
            if 400 <= e.code < 500:
                raise SourceError(f"The source rejected the request ({last}).")
        except (urllib.error.URLError, TimeoutError, OSError):
            last = "network error or timeout"
        except (ValueError, UnicodeDecodeError):
            raise SourceError("The source returned invalid JSON.")
        if attempt < retries - 1:
            time.sleep(delay)
            delay *= 2
    raise SourceError(f"The source is unavailable ({last}).")


def fetch_internships(opener=urllib.request.urlopen, pause: float = 1.0) -> dict:
    """Internship-focused queries restricted to geo=apac,anywhere, following nextCursor. De-duplicated by Jobicy id.

    Returns {"jobs": [...], "meta": {...}} where meta records what was asked and how many raw rows came back, so
    every fetched row can be accounted for (cross-query duplicates are counted, not silently dropped)."""
    merged: dict[str, object] = {}
    raw = requests = cross_dup = 0
    per_query: dict[str, int] = {}
    for key, value in QUERIES:
        cursor = None
        label = f"{key}={value}"
        for _page in range(MAX_PAGES_PER_QUERY):
            if requests:
                time.sleep(pause)  # spread requests out (fair use)
            q = {"count": PAGE_SIZE, "geo": ",".join(GEOS), key: value}
            if cursor:
                q["cursor"] = cursor
            payload = fetch(f"{DEFAULT_URL}?{urlencode(q)}", opener=opener)
            requests += 1
            jobs = _check_payload(payload)
            per_query[label] = per_query.get(label, 0) + len(jobs)
            for j in jobs:
                raw += 1
                jid = str(j.get("id")) if isinstance(j, dict) and j.get("id") is not None else None
                if jid is None:
                    merged[f"__row{raw}"] = j  # kept so it is reported as a skipped record with a reason
                elif jid in merged:
                    cross_dup += 1
                else:
                    merged[jid] = j
            cursor = payload.get("nextCursor") if isinstance(payload, dict) else None
            if not cursor or payload.get("hasMore") is False:
                break
    return {"jobs": list(merged.values()),
            "meta": {"endpoint": DEFAULT_URL, "geo": ",".join(GEOS), "queries": [f"{k}={v}" for k, v in QUERIES],
                     "requests": requests, "raw_rows": raw, "rows_per_query": per_query, "cross_query_duplicates": cross_dup}}


def dup_key(company: str, title: str) -> tuple[str, str]:
    return normalize_name(company), normalize_title(title)
