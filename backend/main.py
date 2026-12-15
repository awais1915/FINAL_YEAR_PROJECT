"""Entry point for Vercel (vercel.json -> services.backend.entrypoint = "main:app").

Locally keep using: uvicorn app.main:app --reload --port 8000
"""
from app.main import app  # noqa: F401
