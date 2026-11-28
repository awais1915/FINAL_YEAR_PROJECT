"""Jooble connector (https://jooble.org/api/about).

POST https://jooble.org/api/{API_KEY}  body {"keywords","location","page","ResultOnPage"} -> {"totalCount","jobs":[...]}
The API key is read from JOOBLE_API_KEY (backend/.env). It is part of the URL path, so URLs are never logged and never
included in error text. Jooble listings carry no structured duration, so the 6-8 week rule is applied to the snippet by
app.domain.internship_policy; nothing is invented (a missing company drops the record).
"""
from __future__ import annotations

import hashlib
import json
import logging
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

from app.core.config import settings
from app.domain.opportunities import is_safe_url
from app.integrations.jobicy import Normalised, SourceError, clean_text

SOURCE = "jooble"
log = logging.getLogger("sync.jooble")


def _split(v: str) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def status_summary() -> dict:
    """Safe for the Coordinator UI: never exposes the key."""
    p = urlparse(settings.jooble_base_url)
    return {"configured": bool(settings.jooble_api_key.strip()), "has_api_key": bool(settings.jooble_api_key.strip()),
            "host": p.hostname, "keywords": _split(settings.jooble_keywords), "locations": _split(settings.jooble_locations),
            "max_pages": settings.jooble_max_pages, "required_env": ["JOOBLE_API_KEY"]}


def _endpoint() -> str:
    key = settings.jooble_api_key.strip()
    if not key:
        raise SourceError("Jooble is not configured. Request a free key at https://jooble.org/api/about and set JOOBLE_API_KEY in backend/.env.")
    p = urlparse(settings.jooble_base_url)
    host = (p.hostname or "").lower()
    if p.scheme != "https" or not (host == "jooble.org" or host.endswith(".jooble.org")):
        raise SourceError("JOOBLE_BASE_URL must be an https jooble.org address.")
    return f"{settings.jooble_base_url.rstrip('/')}/{key}"


def normalise(job: dict) -> Normalised | None:
    if not isinstance(job, dict):
        return None
    title, company = clean_text(job.get("title"), 200), clean_text(job.get("company"), 200)
    link = str(job.get("link") or "").strip()
    if not (title and company and is_safe_url(link)):
        return None  # a company name or link is never invented
    ext = str(job.get("id") or "").strip() or hashlib.sha1(link.encode()).hexdigest()[:24]
    loc = clean_text(job.get("location"), 150) or None
    t = clean_text(job.get("type"), 40)
    return Normalised(ext[:100], title, company, clean_text(job.get("snippet")), link, loc, "unknown",
                      [t] if t else [], None, str(job.get("updated"))[:40] if job.get("updated") else None,
                      salary=clean_text(job.get("salary"), 100) or None)


def parse_payload(payload: object) -> tuple[list[Normalised], int, int]:
    """(records, invalid, totalCount)"""
    if not isinstance(payload, dict) or not isinstance(payload.get("jobs", []), list):
        raise SourceError("Unexpected response format from Jooble.")
    out, bad = [], 0
    for j in payload.get("jobs", []):
        n = normalise(j)
        if n is None:
            bad += 1
        else:
            out.append(n)
    return out, bad, int(payload.get("totalCount") or 0)


def _post(body: dict, opener, timeout: float, retries: int = 3) -> object:
    url = _endpoint()
    data = json.dumps(body).encode()
    delay, last = 1.0, "unknown error"
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, method="POST", headers={
                "Content-Type": "application/json", "Accept": "application/json",
                "User-Agent": "InternshipPlacementSystem/1.0 (university FYP)"})
            with opener(req, timeout=timeout) as r:
                return json.loads(r.read(5_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code == 429:
                raise SourceError("Jooble rate-limited the request. Try again later.")
            if e.code in (401, 403, 404):
                raise SourceError(f"Jooble rejected the API key ({last}). Check JOOBLE_API_KEY (keys are issued per country site).")
            if 400 <= e.code < 500:
                raise SourceError(f"Jooble rejected the request ({last}).")
        except (urllib.error.URLError, TimeoutError, OSError):
            last = "network error or timeout"
        except (ValueError, UnicodeDecodeError):
            raise SourceError("Jooble returned invalid JSON.")
        if attempt < retries - 1:
            time.sleep(delay)
            delay *= 2
    raise SourceError(f"Jooble is unavailable ({last}).")


def fetch_candidates(opener=urllib.request.urlopen, pause: float = 0.5) -> tuple[list[Normalised], int]:
    """Every configured keyword x location, paginated (max_pages), de-duplicated by Jooble id. -> (records, invalid)"""
    seen: dict[str, Normalised] = {}
    invalid = 0
    for kw in _split(settings.jooble_keywords):
        for loc in _split(settings.jooble_locations):
            for page in range(1, max(1, settings.jooble_max_pages) + 1):
                payload = _post({"keywords": kw, "location": loc, "page": page, "ResultOnPage": settings.jooble_page_size},
                                opener, settings.jooble_timeout_seconds)
                recs, bad, total = parse_payload(payload)
                invalid += bad
                for n in recs:
                    seen.setdefault(n.external_id, n)
                if not recs or page * settings.jooble_page_size >= total:
                    break
                time.sleep(pause)
    log.info("jooble: %d unique records", len(seen))
    return list(seen.values()), invalid
