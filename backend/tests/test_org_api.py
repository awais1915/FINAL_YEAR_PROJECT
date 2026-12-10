"""Tests for Phase 4: Configurable Organisation API integration, pagination, retries, rate limits, and deduplication."""
import io
import json
import urllib.error

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.integrations import org_api
from app.integrations.jobicy import SourceError
from app.models import ExternalSource, Organisation
from app.services import sync
from tests.test_auth import auth_header, client


class _Resp:
    def __init__(self, data: bytes):
        self.data = data

    def read(self, n: int = -1) -> bytes:
        return self.data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def test_parse_org_payload_normalises_and_deduplicates():
    payload = {
        "organisations": [
            {
                "name": "Acme Software (Pvt.) Ltd",
                "website_url": "https://acme.example.com",
                "industry": "Software",
                "city": "Islamabad",
                "opportunities": [
                    {"id": "j-1", "title": "Python Backend Intern", "url": "https://acme.example.com/jobs/1", "jobType": ["Internship"]}
                ],
            },
            {
                "name": "acme software",
                "careers_url": "https://acme.example.com/careers",
                "country": "Pakistan",
            },
            {"name": ""},  # invalid
        ],
        "next": "https://api.example.com/orgs?page=2",
    }
    orgs, invalid, nxt = org_api.parse_org_payload(payload)
    assert len(orgs) == 1 and invalid == 1
    assert orgs[0].normalized_name == "acme software"
    assert orgs[0].website_url == "https://acme.example.com"
    assert orgs[0].careers_url == "https://acme.example.com/careers"
    assert len(orgs[0].opportunities) == 1
    assert nxt == "https://api.example.com/orgs?page=2"


def test_fetch_all_handles_pagination_auth_header_and_blocks_unsafe_redirect():
    seen_headers = []
    pages = {
        "https://api.partner.example/v1/orgs": {
            "items": [{"name": "Alpha Corp", "website": "https://alpha.example"}],
            "next_page_url": "/v1/orgs?page=2",
        },
        "https://api.partner.example/v1/orgs?page=2": {
            "items": [{"name": "Beta LLC", "website": "https://beta.example"}],
            "next_page_url": None,
        },
    }

    def opener(req, timeout):
        seen_headers.append(dict(req.header_items()))
        return _Resp(json.dumps(pages[req.full_url]).encode())

    orgs, invalid = org_api.fetch_all(
        "https://api.partner.example/v1/orgs",
        api_key="secret-token-xyz",
        auth_header="Authorization",
        auth_scheme="Bearer",
        max_pages=5,
        opener=opener,
    )
    assert [o.normalized_name for o in orgs] == ["alpha", "beta"] and invalid == 0
    assert any(v == "Bearer secret-token-xyz" for h in seen_headers for k, v in h.items() if k.lower() == "authorization")

    # Pagination link pointing to an untrusted host is refused
    bad_pages = {
        "https://api.partner.example/v1/orgs": {
            "items": [{"name": "Alpha Corp"}],
            "next": "https://evil.example.org/steal",
        }
    }
    with pytest.raises(SourceError, match="allow-list"):
        org_api.fetch_all("https://api.partner.example/v1/orgs", opener=lambda req, timeout: _Resp(json.dumps(bad_pages[req.full_url]).encode()))


def test_rate_limit_and_unconfigured_graceful_handling():
    with pytest.raises(SourceError, match="not configured"):
        org_api.fetch_all("")

    def rate_limited(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {}, io.BytesIO())

    with pytest.raises(SourceError, match="rate-limited"):
        org_api.fetch_all("https://api.partner.example/v1/orgs", retries=3, opener=rate_limited)


def test_sync_org_api_creates_and_updates_without_duplicates_and_hides_secrets():
    c = auth_header("coordinator")
    res = client.get("/api/coordinator/sources", headers=c).json()
    assert {s["key"] for s in res["items"]} == {"jobicy", "jooble", "remotive"}
    assert "org_api" in res
    assert "secret" not in json.dumps(res).lower()

    with SessionLocal() as db:
        sync.ensure_sources(db)
        src = db.get(ExternalSource, "org_api")
        src.permitted = True
        src.enabled = True
        src.last_run_at = None
        db.commit()

        sample = lambda: {  # noqa: E731
            "organisations": [
                {"name": "SyncTest Org Pvt Ltd", "city": "Lahore", "industry": "IT"},
                {"name": "synctest org", "website_url": "https://synctest.example.org"},
            ]
        }
        run1 = sync.run_sync(db, "org_api", fetcher=sample)
        assert run1.ok is True and run1.created == 1
        src.last_run_at = None
        db.commit()
        run2 = sync.run_sync(db, "org_api", fetcher=sample)
        assert run2.ok is True and run2.created == 0 and run2.duplicates >= 1

        # Clean up test org
        org = db.scalar(select(Organisation).where(Organisation.normalized_name == "synctest org"))
        if org:
            db.delete(org)
        src.enabled = False
        src.permitted = False
        db.commit()

