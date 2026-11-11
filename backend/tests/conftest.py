"""Test harness: runs the whole suite against a DEDICATED PostgreSQL database (default `internship_test`).

The database is created on first use, migrated with Alembic (so migrations are exercised) and seeded with the same
demo data as development. Your development database is never touched. Override the name with TEST_POSTGRES_DB.

This module must set the environment BEFORE anything imports `app`.
"""
import os
from pathlib import Path

TEST_DB = os.environ.get("TEST_POSTGRES_DB", "internship_test")
os.environ["POSTGRES_DB"] = TEST_DB
os.environ["DATABASE_URL_OVERRIDE"] = ""  # never let a hosted/production URL from .env leak into tests
os.environ["ENV"] = "development"
os.environ["AUTH_MODE"] = "demo"
os.environ.setdefault("CHATBOT_LLM_PROVIDER", "")  # tests use the deterministic (no external LLM) generator
os.environ["ORG_API_BASE_URL"] = ""

import psycopg  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402

from app.core.config import settings  # noqa: E402

BACKEND = Path(__file__).resolve().parent.parent


def _ensure_database() -> None:
    try:
        with psycopg.connect(host=settings.postgres_host, port=settings.postgres_port, user=settings.postgres_user,
                             password=settings.postgres_password, dbname="postgres", autocommit=True) as conn:
            if not conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (TEST_DB,)).fetchone():
                conn.execute(f'CREATE DATABASE "{TEST_DB}"')
    except psycopg.OperationalError as e:  # pragma: no cover
        pytest.exit(f"Cannot reach PostgreSQL to prepare the test database '{TEST_DB}': {e}", returncode=2)


_PURE_DIRS = {"domain", "ai"}  # pure-Python unit tests: no database needed


@pytest.fixture(scope="session")
def _prepared_database():
    assert settings.postgres_db == TEST_DB, "tests must never run against the development database"
    _ensure_database()
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    command.upgrade(cfg, "head")
    from app import seed
    from app.db import SessionLocal
    from sqlalchemy import text

    with SessionLocal() as db:
        for tbl in ("placements", "offers", "application_history", "applications", "activity_logs", "evaluations"):
            db.execute(text(f"DELETE FROM {tbl}"))
        db.commit()

    seed.main()
    yield


@pytest.fixture(autouse=True)
def _test_database(request):
    if _PURE_DIRS & set(request.node.path.parts):
        return
    request.getfixturevalue("_prepared_database")


@pytest.fixture()
def td():
    """Throw-away data factory (students, supervisors, batches) removed after the test."""
    from tests.helpers import TestData

    data = TestData()
    yield data
    data.purge()
