from pathlib import Path
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
_ENV_FILE = _BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE) if _ENV_FILE.exists() else ".env",
        extra="ignore",
    )

    # Database: either a full DATABASE_URL (hosted Postgres) or the discrete parts (local).
    database_url_override: str = ""  # env: DATABASE_URL_OVERRIDE
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_user: str = "postgres"
    postgres_password: str = ""
    postgres_db: str = "internship_placement"

    jwt_secret: str = "dev-only-secret-change-in-production-min-32-chars"
    jwt_expire_minutes: int = 480
    cors_origins: str = "http://localhost:5173"

    upload_dir: str = "storage"  # outside any public/static directory; set an absolute path in production
    cv_max_bytes: int = 5 * 1024 * 1024
    ai_model: str = "bge-small"  # bge-small | minilm | bge-base | tfidf (fallback is automatic if the model is unavailable)

    env: str = "development"  # development | staging | production
    auth_mode: str = "demo"  # demo | microsoft
    # Demo auth is allowed in "development"; in "staging" only with this explicit flag; never in "production".
    demo_auth_staging_enabled: bool = False

    # Development seed passwords (read only by the seed script; never used by request handling)
    demo_student_password: str = ""
    demo_supervisor_password: str = ""
    demo_coordinator_password: str = ""

    # Microsoft Entra ID (not configured; requires CUST IT)
    ms_tenant_id: str = ""
    ms_client_id: str = ""
    ms_client_secret: str = ""
    ms_redirect_uri: str = ""

    # Configurable external organisation / opportunity API integration (Phase 4)
    org_api_base_url: str = ""
    org_api_key: str = ""
    org_api_auth_header: str = "Authorization"
    org_api_auth_scheme: str = "Bearer"
    org_api_timeout_seconds: float = 10.0
    org_api_max_retries: int = 3
    org_api_max_pages: int = 5
    org_api_allowed_hosts: str = ""  # comma-separated hostnames; if blank, derived from org_api_base_url

    # Optional external LLM for role-specific chatbot synthesis (Phase 5); falls back to grounded deterministic synthesis
    chatbot_llm_provider: str = ""  # "" | "openai_compatible"
    chatbot_llm_base_url: str = ""
    chatbot_llm_api_key: str = ""
    chatbot_llm_model: str = "gpt-4o-mini"
    chatbot_llm_timeout_seconds: float = 12.0

    @property
    def database_url(self) -> str:
        if self.database_url_override:
            url = self.database_url_override
            if url.startswith("postgres://"):
                url = "postgresql://" + url[len("postgres://"):]
            if url.startswith("postgresql://"):
                url = "postgresql+psycopg://" + url[len("postgresql://"):]
            return url
        pw = quote_plus(self.postgres_password)
        return (
            f"postgresql+psycopg://{self.postgres_user}:{pw}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def demo_auth_active(self) -> bool:
        return self.auth_mode == "demo"

    @property
    def microsoft_configured(self) -> bool:
        return all([self.ms_tenant_id, self.ms_client_id, self.ms_client_secret, self.ms_redirect_uri])

    @property
    def org_api_configured(self) -> bool:
        return bool(self.org_api_base_url.strip())

    @property
    def chatbot_llm_configured(self) -> bool:
        return bool(self.chatbot_llm_provider.strip() and self.chatbot_llm_base_url.strip())

    def validate_runtime(self) -> None:
        """Refuse insecure combinations instead of silently falling back."""
        if self.env not in {"development", "staging", "production"}:
            raise RuntimeError("ENV must be development, staging or production")
        if self.auth_mode not in {"demo", "microsoft"}:
            raise RuntimeError("AUTH_MODE must be demo or microsoft")
        if self.auth_mode == "demo":
            if self.env == "production":
                raise RuntimeError("AUTH_MODE=demo is not allowed when ENV=production")
            if self.env == "staging" and not self.demo_auth_staging_enabled:
                raise RuntimeError("AUTH_MODE=demo in staging requires DEMO_AUTH_STAGING_ENABLED=true")
        if self.auth_mode == "microsoft" and not self.microsoft_configured:
            raise RuntimeError("AUTH_MODE=microsoft requires MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_REDIRECT_URI")
        if self.env != "development":
            if len(self.jwt_secret) < 32:
                raise RuntimeError("JWT_SECRET must be at least 32 characters outside development")
            if "*" in self.cors_origins:
                raise RuntimeError("CORS_ORIGINS must not contain * outside development")


settings = Settings()
