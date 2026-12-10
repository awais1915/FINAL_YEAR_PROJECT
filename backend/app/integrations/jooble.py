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
from app.domain.internship_policy import detect_work_mode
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


def normalise_with_reason(job: object) -> tuple[Normalised | None, str | None]:
    """(record, None) or (None, skip reason). A company name or link is never invented."""
    if not isinstance(job, dict):
        return None, "malformed_record"
    title, company = clean_text(job.get("title"), 200), clean_text(job.get("company"), 200)
    link = str(job.get("link") or "").strip()
    if not title:
        return None, "missing_title"
    if not company:
        return None, "missing_company"
    if not is_safe_url(link):
        return None, "missing_or_unsafe_url"
    ext = str(job.get("id") or "").strip() or hashlib.sha1(link.encode()).hexdigest()[:24]
    loc = clean_text(job.get("location"), 150) or None
    t = clean_text(job.get("type"), 40)
    desc = clean_text(job.get("snippet"))
    types = [t] if t else []
    mode = detect_work_mode(job.get("work_mode") or job.get("workMode"), title, desc, loc, types)
    return Normalised(ext[:100], title, company, desc, link, loc, mode,
                      types, None, str(job.get("updated"))[:40] if job.get("updated") else None,
                      salary=clean_text(job.get("salary"), 100) or None), None


def normalise(job: dict) -> Normalised | None:
    return normalise_with_reason(job)[0]


def parse_payload_detailed(payload: object) -> tuple[list[Normalised], list[dict], int]:
    """(records, skipped [{id, title, reason}], totalCount)"""
    if not isinstance(payload, dict) or not isinstance(payload.get("jobs", []), list):
        raise SourceError("Unexpected response format from Jooble.")
    out, skipped = [], []
    for j in payload.get("jobs", []):
        n, why = normalise_with_reason(j)
        if n is None:
            jd = j if isinstance(j, dict) else {}
            skipped.append({"id": str(jd.get("id") or "")[:40] or None, "title": clean_text(jd.get("title"), 120) or None, "reason": why})
        else:
            out.append(n)
    return out, skipped, int(payload.get("totalCount") or 0)


def parse_payload(payload: object) -> tuple[list[Normalised], int, int]:
    """(records, invalid, totalCount)"""
    recs, skipped, total = parse_payload_detailed(payload)
    return recs, len(skipped), total


def _post(body: dict, opener, timeout: float, retries: int = 3) -> object:
    url = _endpoint()
    host = urlparse(settings.jooble_base_url).hostname or "jooble.org"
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
                raise SourceError(f"Jooble ({host}) rate-limited the request (HTTP 429). Try again later.")
            if e.code in (401, 403, 404):
                raise SourceError(f"Jooble ({host}) rejected the API key ({last}). Check JOOBLE_API_KEY and verify JOOBLE_BASE_URL matches the country site where your key was issued.")
            if 400 <= e.code < 500:
                raise SourceError(f"Jooble ({host}) rejected the request ({last}).")
        except (urllib.error.URLError, TimeoutError, OSError):
            last = "network error or timeout"
        except (ValueError, UnicodeDecodeError):
            raise SourceError(f"Jooble ({host}) returned invalid JSON.")
        if attempt < retries - 1:
            time.sleep(delay)
            delay *= 2
    raise SourceError(f"Jooble ({host}) is unavailable ({last}).")


def verify_connection(keyword: str = "internship", location: str = "Islamabad", opener=urllib.request.urlopen) -> dict:
    """Single-request probe before any multi-keyword/location fan-out. Never exposes or logs JOOBLE_API_KEY."""
    host = urlparse(settings.jooble_base_url).hostname
    base = {
        "configured": bool(settings.jooble_api_key.strip()),
        "has_api_key": bool(settings.jooble_api_key.strip()),
        "base_url": settings.jooble_base_url,
        "host": host,
        "keywords": _split(settings.jooble_keywords),
        "locations": _split(settings.jooble_locations),
        "max_pages": settings.jooble_max_pages,
        "page_size": settings.jooble_page_size,
        "timeout_seconds": settings.jooble_timeout_seconds,
        "test_query": {"keywords": keyword, "location": location, "page": 1, "ResultOnPage": settings.jooble_page_size},
    }
    try:
        url = _endpoint()
    except SourceError as ex:
        return {**base, "ok": False, "http_status": None, "total_count": 0, "returned_jobs": 0, "valid_records": 0, "error": str(ex)}

    data = json.dumps(base["test_query"]).encode()
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "Content-Type": "application/json", "Accept": "application/json",
        "User-Agent": "InternshipPlacementSystem/1.0 (university FYP)"})
    try:
        with opener(req, timeout=settings.jooble_timeout_seconds) as r:
            status = getattr(r, "status", 200) or 200
            raw = json.loads(r.read(5_000_000).decode("utf-8"))
        recs, bad, total = parse_payload(raw)
        return {**base, "ok": True, "http_status": status, "total_count": total,
                "returned_jobs": len(recs) + bad, "valid_records": len(recs), "invalid_records": bad, "error": None}
    except urllib.error.HTTPError as e:
        msg = (f"Jooble ({host}) rejected the API key (HTTP {e.code}). Check JOOBLE_API_KEY and verify JOOBLE_BASE_URL matches the country site where your key was issued (e.g. https://pk.jooble.org/api vs https://jooble.org/api)."
               if e.code in (401, 403, 404) else f"Jooble ({host}) returned HTTP {e.code}.")
        return {**base, "ok": False, "http_status": e.code, "total_count": 0, "returned_jobs": 0, "valid_records": 0, "error": msg}
    except (urllib.error.URLError, TimeoutError, OSError):
        return {**base, "ok": False, "http_status": None, "total_count": 0, "returned_jobs": 0, "valid_records": 0,
                "error": f"Jooble ({host}) could not be reached (network error or timeout)."}
    except (ValueError, UnicodeDecodeError, SourceError) as ex:
        return {**base, "ok": False, "http_status": 200, "total_count": 0, "returned_jobs": 0, "valid_records": 0,
                "error": str(ex) if isinstance(ex, SourceError) else f"Jooble ({host}) returned invalid JSON."}


def fetch_candidates_detailed(opener=urllib.request.urlopen, pause: float = 0.5) -> tuple[list[Normalised], list[dict], dict]:
    """Every configured keyword x location, paginated (max_pages), de-duplicated by Jooble id.
    -> (records, skipped [{id, title, reason}], meta). Rows dropped because another keyword/location query already
    returned them are counted in meta["cross_query_duplicates"] so every raw row is accounted for.
    Always runs a single pre-flight request ('internship' in first configured location / Islamabad) first and aborts
    immediately if the key or country endpoint fails, so we never hammer Jooble across all keywords/locations."""
    kws = _split(settings.jooble_keywords) or ["internship"]
    locs = _split(settings.jooble_locations) or ["Islamabad"]
    first_kw = "internship" if "internship" in kws else kws[0]
    first_loc = "Islamabad" if "Islamabad" in locs else locs[0]

    preflight_payload = _post({"keywords": first_kw, "location": first_loc, "page": 1, "ResultOnPage": settings.jooble_page_size},
                              opener, settings.jooble_timeout_seconds)
    first_recs, first_skipped, first_total = parse_payload_detailed(preflight_payload)
    meta = {"requests": 1, "raw_rows": len(first_recs) + len(first_skipped), "cross_query_duplicates": 0}
    seen: dict[str, Normalised] = {}
    skipped = list(first_skipped)

    def keep(recs: list[Normalised]) -> None:
        for n in recs:
            if n.external_id in seen:
                meta["cross_query_duplicates"] += 1
            else:
                seen[n.external_id] = n

    keep(first_recs)
    for kw in kws:
        for loc in locs:
            for page in range(1, max(1, settings.jooble_max_pages) + 1):
                if kw == first_kw and loc == first_loc and page == 1:
                    recs, total = first_recs, first_total
                else:
                    time.sleep(pause)
                    payload = _post({"keywords": kw, "location": loc, "page": page, "ResultOnPage": settings.jooble_page_size},
                                    opener, settings.jooble_timeout_seconds)
                    recs, bad, total = parse_payload_detailed(payload)
                    meta["requests"] += 1
                    meta["raw_rows"] += len(recs) + len(bad)
                    skipped.extend(bad)
                    keep(recs)
                if not recs or page * settings.jooble_page_size >= total:
                    break
    log.info("jooble: %d unique records, %d skipped, %d cross-query duplicates", len(seen), len(skipped), meta["cross_query_duplicates"])
    return list(seen.values()), skipped, meta


def fetch_candidates(opener=urllib.request.urlopen, pause: float = 0.5) -> tuple[list[Normalised], int]:
    """Backwards-compatible: (records, invalid count)."""
    recs, skipped, _meta = fetch_candidates_detailed(opener, pause)
    return recs, len(skipped)
