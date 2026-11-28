"""Pure start-up safety checks (kept free of pydantic so they are unit-testable anywhere)."""
from __future__ import annotations

DEFAULT_JWT_SECRET = "dev-only-secret-change-in-production-min-32-chars"
WEAK_PASSWORDS = {"", "123", "1234", "12345", "123456", "postgres", "password", "admin", "root", "changeme", "change-me", "change_me"}


def runtime_problems(*, env: str, auth_mode: str, demo_staging: bool, microsoft_configured: bool, jwt_secret: str,
                     cors_origins: str, postgres_password: str = "x" * 12, database_url_override: bool = False,
                     livekit_secret: str = "") -> list[str]:
    """Return every reason the configuration is unsafe for this environment (empty list = OK)."""
    p: list[str] = []
    if env not in {"development", "staging", "production"}:
        p.append("ENV must be development, staging or production")
    if auth_mode not in {"demo", "microsoft"}:
        p.append("AUTH_MODE must be demo or microsoft")
    if auth_mode == "demo":
        if env == "production":
            p.append("AUTH_MODE=demo is not allowed when ENV=production")
        if env == "staging" and not demo_staging:
            p.append("AUTH_MODE=demo in staging requires DEMO_AUTH_STAGING_ENABLED=true")
    if auth_mode == "microsoft" and not microsoft_configured:
        p.append("AUTH_MODE=microsoft requires MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_REDIRECT_URI")
    if env != "development":
        if len(jwt_secret) < 32:
            p.append("JWT_SECRET must be at least 32 characters outside development")
        if jwt_secret == DEFAULT_JWT_SECRET or "change" in jwt_secret.lower() or "dev-only" in jwt_secret.lower():
            p.append("JWT_SECRET is still a placeholder/default value; generate a random one")
        if "*" in cors_origins:
            p.append("CORS_ORIGINS must not contain * outside development")
        if not database_url_override and postgres_password.strip().lower() in WEAK_PASSWORDS:
            p.append("POSTGRES_PASSWORD is empty or a well-known weak value")
        if livekit_secret and len(livekit_secret) < 32:
            p.append("LIVEKIT_API_SECRET must be at least 32 characters")
    return p
