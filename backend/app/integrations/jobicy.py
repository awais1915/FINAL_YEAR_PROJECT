"""Jobicy connector (public remote-jobs API) and generic classification of external listings.

ASSUMPTIONS (could not be verified offline, check https://jobicy.com/jobs-rss-feed before enabling):
 * endpoint returns JSON {"jobs": [ {id, url, jobTitle, companyName, jobIndustry, jobType, jobGeo, jobLevel,
   jobExcerpt, jobDescription, pubDate} ]}; the normaliser tolerates missing/renamed fields.
 * the public endpoint needs no key and should not be polled more than about once an hour.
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
from urllib.parse import urlparse

from app.domain.opportunities import is_safe_url, normalize_name, normalize_title
from app.domain.skills import extract_skills, infer_domains

DEFAULT_URL = "https://jobicy.com/api/v2/remote-jobs?count=50"
ALLOWED_HOSTS = {"jobicy.com"}
SOURCE = "jobicy"
MIN_INTERVAL_HOURS = 1
INTERNSHIP_TAGS = ("internship", "intern", "trainee")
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


def normalise(job: dict) -> Normalised | None:
    """None when the record lacks the minimum (id, title, company, safe url)."""
    ext = str(job.get("id") or "").strip()
    title, company = clean_text(job.get("jobTitle") or job.get("title"), 200), clean_text(job.get("companyName") or job.get("company"), 200)
    url = str(job.get("url") or "").strip()
    if not (ext and title and company and is_safe_url(url)):
        return None
    geo = job.get("jobGeo") or job.get("location")
    types = job.get("jobType") or []
    types = [clean_text(x, 40) for x in (types if isinstance(types, list) else [types]) if x]
    lvl = job.get("jobLevel")
    return Normalised(ext, title, company, clean_text(job.get("jobDescription") or job.get("jobExcerpt") or job.get("description")),
                      url, clean_text(geo, 150) or None, "remote", types, clean_text(lvl, 40) if lvl else None,
                      str(job.get("pubDate"))[:40] if job.get("pubDate") else None)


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
                               "note": "Remote listing: eligibility for applicants in Pakistan is NOT confirmed by the source."}}


def parse_payload(payload: object) -> tuple[list[Normalised], int]:
    """(valid records, invalid count). Raises SourceError for a structurally wrong payload."""
    if not isinstance(payload, dict) or not isinstance(payload.get("jobs", []), list):
        raise SourceError("Unexpected response format from the source.")
    out, bad = [], 0
    for j in payload.get("jobs", []):
        n = normalise(j) if isinstance(j, dict) else None
        if n is None:
            bad += 1
        else:
            out.append(n)
    return out, bad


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
            if e.code == 429:  # rate limited: do not hammer the provider
                raise SourceError("The source rate-limited the request. Try again later.")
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
    """Jobicy has no free-text search, so ask for its internship tags and merge the (de-duplicated) results.
    Three polite requests per run; the sync layer enforces the provider's once-per-hour guidance."""
    merged: dict[str, dict] = {}
    for i, tag in enumerate(INTERNSHIP_TAGS):
        if i:
            time.sleep(pause)
        payload = fetch(f"{DEFAULT_URL.split('?')[0]}?count=100&tag={tag}", opener=opener)
        if not isinstance(payload, dict) or not isinstance(payload.get("jobs", []), list):
            raise SourceError("Unexpected response format from the source.")
        for j in payload.get("jobs", []):
            if isinstance(j, dict) and j.get("id") is not None:
                merged[str(j["id"])] = j
    return {"jobs": list(merged.values())}


def dup_key(company: str, title: str) -> tuple[str, str]:
    return normalize_name(company), normalize_title(title)
