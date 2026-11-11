"""Configurable external Organisation & Opportunity API adapter (Phase 4).

All credentials and URLs come from environment variables (`ORG_API_*` in `app.core.config.settings`).
Secrets are never logged or returned in error messages. When `ORG_API_BASE_URL` is not set, the system
functions normally and reports the connector as unconfigured.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

from app.core.config import settings
from app.domain.opportunities import is_safe_url, normalize_name
from app.integrations.jobicy import Normalised, SourceError, clean_text, normalise as normalise_job

SOURCE = "org_api"


@dataclass
class NormalisedOrg:
    name: str
    normalized_name: str
    website_url: str | None = None
    careers_url: str | None = None
    description: str | None = None
    industry: str | None = None
    city: str | None = None
    country: str | None = None
    opportunities: list[Normalised] = field(default_factory=list)


def _allowed_hosts(base_url: str, configured_hosts: str) -> set[str]:
    hosts = {h.strip().lower() for h in (configured_hosts or "").split(",") if h.strip()}
    parsed = urllib.parse.urlparse(base_url.strip())
    if parsed.hostname:
        hosts.add(parsed.hostname.lower())
    return hosts


def _validate_target_url(url: str, allowed_hosts: set[str]) -> None:
    if not is_safe_url(url):
        raise SourceError("Configured API URL is not a valid public HTTP(S) address.")
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https":
        raise SourceError("External API URL must use HTTPS.")
    if (parsed.hostname or "").lower() not in allowed_hosts:
        raise SourceError("External API redirect or pagination host is not on the allow-list.")


def _build_headers(api_key: str, auth_header: str, auth_scheme: str) -> dict[str, str]:
    headers = {
        "User-Agent": "InternshipPlacementSystem/1.0 (university FYP)",
        "Accept": "application/json",
    }
    key = (api_key or "").strip()
    if key:
        hdr = (auth_header or "Authorization").strip()
        scheme = (auth_scheme or "").strip()
        headers[hdr] = f"{scheme} {key}".strip() if scheme else key
    return headers


def normalise_org(raw: dict) -> NormalisedOrg | None:
    """Normalise an external organisation record (and any nested or flat opportunities)."""
    if not isinstance(raw, dict):
        return None
    name = clean_text(raw.get("name") or raw.get("organisation_name") or raw.get("companyName") or raw.get("company"), 200)
    norm = normalize_name(name)
    if not name or not norm:
        return None
    web = str(raw.get("website_url") or raw.get("website") or raw.get("url") or "").strip()
    careers = str(raw.get("careers_url") or raw.get("careers") or "").strip()
    opps: list[Normalised] = []
    raw_jobs = raw.get("opportunities") or raw.get("jobs") or []
    if isinstance(raw_jobs, list):
        for j in raw_jobs:
            if isinstance(j, dict):
                merged = {"companyName": name, **j}
                nj = normalise_job(merged)
                if nj is not None:
                    opps.append(nj)
    # Also support flat opportunity record where the row itself is a job listing
    if not opps and (raw.get("jobTitle") or raw.get("title")) and (raw.get("id") or raw.get("external_id")):
        flat = {"id": raw.get("id") or raw.get("external_id"), "companyName": name, **raw}
        nj = normalise_job(flat)
        if nj is not None:
            opps.append(nj)
    return NormalisedOrg(
        name=name,
        normalized_name=norm,
        website_url=web if is_safe_url(web) else None,
        careers_url=careers if is_safe_url(careers) else None,
        description=clean_text(raw.get("description") or raw.get("about"), 2000) or None,
        industry=clean_text(raw.get("industry") or raw.get("sector"), 100) or None,
        city=clean_text(raw.get("city") or raw.get("location"), 100) or None,
        country=clean_text(raw.get("country"), 100) or None,
        opportunities=opps,
    )


def parse_org_payload(payload: object) -> tuple[list[NormalisedOrg], int, str | None]:
    """Return (valid_orgs, invalid_count, next_page_url). Supports list or dict envelopes."""
    items: list | None = None
    next_url: str | None = None
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        for k in ("organisations", "organizations", "companies", "items", "results", "data", "jobs"):
            if isinstance(payload.get(k), list):
                items = payload[k]
                break
        nxt = payload.get("next") or payload.get("next_page_url") or (payload.get("pagination") or {}).get("next") if isinstance(payload.get("pagination"), dict) else (payload.get("next") or payload.get("next_page_url"))
        if isinstance(nxt, str) and nxt.strip():
            next_url = nxt.strip()
    if items is None:
        raise SourceError("Unexpected response format from the organisation API.")

    seen: dict[str, NormalisedOrg] = {}
    invalid = 0
    for row in items:
        org = normalise_org(row) if isinstance(row, dict) else None
        if org is None:
            invalid += 1
            continue
        if org.normalized_name in seen:
            existing = seen[org.normalized_name]
            existing.website_url = existing.website_url or org.website_url
            existing.careers_url = existing.careers_url or org.careers_url
            existing.description = existing.description or org.description
            existing.industry = existing.industry or org.industry
            existing.city = existing.city or org.city
            existing.country = existing.country or org.country
            existing.opportunities.extend(org.opportunities)
        else:
            seen[org.normalized_name] = org
    return list(seen.values()), invalid, next_url


def fetch_page(
    url: str,
    *,
    api_key: str = "",
    auth_header: str = "Authorization",
    auth_scheme: str = "Bearer",
    allowed_hosts: set[str] | None = None,
    timeout: float = 10.0,
    retries: int = 3,
    opener=urllib.request.urlopen,
) -> object:
    hosts = allowed_hosts if allowed_hosts is not None else _allowed_hosts(url, settings.org_api_allowed_hosts)
    _validate_target_url(url, hosts)
    headers = _build_headers(api_key, auth_header, auth_scheme)
    delay, last = 1.0, "unknown error"
    for attempt in range(max(1, retries)):
        try:
            req = urllib.request.Request(url, headers=headers)
            with opener(req, timeout=timeout) as r:
                return json.loads(r.read(5_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code == 429:
                raise SourceError("The organisation API rate-limited the request (HTTP 429). Try again later.")
            if e.code in (401, 403):
                raise SourceError(f"The organisation API rejected the credentials ({last}). Check ORG_API_KEY in .env.")
            if 400 <= e.code < 500:
                raise SourceError(f"The organisation API rejected the request ({last}).")
        except (urllib.error.URLError, TimeoutError, OSError):
            last = "network error or timeout"
        except (ValueError, UnicodeDecodeError):
            raise SourceError("The organisation API returned invalid JSON.")
        if attempt < retries - 1:
            time.sleep(delay)
            delay *= 2
    raise SourceError(f"The organisation API is unavailable ({last}).")


def fetch_all(
    base_url: str | None = None,
    *,
    api_key: str | None = None,
    auth_header: str | None = None,
    auth_scheme: str | None = None,
    timeout: float | None = None,
    retries: int | None = None,
    max_pages: int | None = None,
    opener=urllib.request.urlopen,
) -> tuple[list[NormalisedOrg], int]:
    """Fetch up to `max_pages` pages from the configured organisation API and merge deduplicated records."""
    url = (base_url if base_url is not None else settings.org_api_base_url).strip()
    if not url:
        raise SourceError("Organisation API is not configured. Set ORG_API_BASE_URL (and ORG_API_KEY if required) in backend/.env.")
    key = api_key if api_key is not None else settings.org_api_key
    hdr = auth_header if auth_header is not None else settings.org_api_auth_header
    scheme = auth_scheme if auth_scheme is not None else settings.org_api_auth_scheme
    to = timeout if timeout is not None else settings.org_api_timeout_seconds
    rt = retries if retries is not None else settings.org_api_max_retries
    mp = max_pages if max_pages is not None else settings.org_api_max_pages
    hosts = _allowed_hosts(url, settings.org_api_allowed_hosts)

    merged: dict[str, NormalisedOrg] = {}
    total_invalid = 0
    visited: set[str] = set()
    cur_url: str | None = url
    for _ in range(max(1, mp)):
        if not cur_url or cur_url in visited:
            break
        visited.add(cur_url)
        payload = fetch_page(cur_url, api_key=key, auth_header=hdr, auth_scheme=scheme, allowed_hosts=hosts, timeout=to, retries=rt, opener=opener)
        orgs, bad, next_url = parse_org_payload(payload)
        total_invalid += bad
        for o in orgs:
            if o.normalized_name in merged:
                ex = merged[o.normalized_name]
                ex.website_url = ex.website_url or o.website_url
                ex.careers_url = ex.careers_url or o.careers_url
                ex.description = ex.description or o.description
                ex.industry = ex.industry or o.industry
                ex.city = ex.city or o.city
                ex.country = ex.country or o.country
                ex.opportunities.extend(o.opportunities)
            else:
                merged[o.normalized_name] = o
        cur_url = urllib.parse.urljoin(cur_url, next_url) if next_url else None
    return list(merged.values()), total_invalid


def status_summary() -> dict:
    """Safe status summary for Coordinator UI / logs (never exposes ORG_API_KEY)."""
    url = settings.org_api_base_url.strip()
    parsed = urllib.parse.urlparse(url) if url else None
    return {
        "configured": settings.org_api_configured,
        "host": parsed.hostname if parsed and parsed.hostname else None,
        "has_api_key": bool(settings.org_api_key.strip()),
        "auth_header": settings.org_api_auth_header,
        "timeout_seconds": settings.org_api_timeout_seconds,
        "max_retries": settings.org_api_max_retries,
        "max_pages": settings.org_api_max_pages,
        "required_env": ["ORG_API_BASE_URL", "ORG_API_KEY"],
    }

