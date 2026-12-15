from pathlib import Path
from urllib.parse import quote_plus

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
_ENV_FILE = _BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE) if _ENV_FILE.exists() else ".env",
        extra="ignore",
    )

    # Database: either a full DATABASE_URL (hosted Postgres) or the discrete parts (local).
    # env: DATABASE_URL_OVERRIDE, or DATABASE_URL as set by the Vercel/Neon integration
    database_url_override: str = Field("", validation_alias=AliasChoices("DATABASE_URL_OVERRIDE", "DATABASE_URL"))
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
    ml_models_dir: str = "models"  # trained-model folders (one per model id) copied here from Google Colab; see ml/README.md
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

    # Jooble (https://jooble.org/api/about, free key by e-mail). The key is part of the request path: never log full URLs.
    jooble_api_key: str = ""
    jooble_base_url: str = "https://jooble.org/api"  # keys are per country site, e.g. https://pk.jooble.org/api if issued there
    jooble_keywords: str = "internship,intern,trainee"
    jooble_locations: str = "Islamabad,Rawalpindi,Lahore,Karachi,Peshawar,Pakistan"
    jooble_max_pages: int = 2
    jooble_page_size: int = 50
    jooble_timeout_seconds: float = 15.0
    # In-process scheduler (alternative to Windows Task Scheduler / cron running `python -m app.services.sync`).
    sync_scheduler_enabled: bool = False
    sync_check_minutes: int = 60
    # Synchronised records without a deadline disappear from the Student Portal if their source stops listing them.
    external_max_age_days: int = 60

    # Optional external LLM for role-specific chatbot synthesis (Phase 5); falls back to grounded deterministic synthesis
    # AI chatbot provider (see docs/CHATBOT_ARCHITECTURE.md). ollama = local open-source model; openai_compatible = any hosted/self-hosted
    # OpenAI-style API (e.g. Gemini's compatibility endpoint); none = no AI model (the assistant says so and shows database summaries only).
    chatbot_provider: str = ""
    chatbot_model: str = ""
    ollama_base_url: str = "http://localhost:11434"
    chatbot_api_base_url: str = ""
    chatbot_api_key: str = ""
    chatbot_timeout_seconds: float = 60.0
    # Hosted providers: database records are NOT sent unless this is true. Local (Ollama) models always receive the permitted context.
    chatbot_share_context: bool = False

    # Built-in meeting platform (self-hosted LiveKit SFU). The API secret stays on the server and is never sent to a browser.
    livekit_url: str = ""            # WebSocket URL browsers connect to, e.g. wss://meet.example.com
    livekit_http_url: str = ""       # server-to-server URL for moderation, e.g. http://localhost:7880
    livekit_api_key: str = ""
    livekit_api_secret: str = ""
    meeting_token_ttl_seconds: int = 3600

    @property
    def livekit_configured(self) -> bool:
        return bool(self.livekit_url and self.livekit_api_key and self.livekit_api_secret)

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

    def validate_runtime(self) -> None:
        """Refuse insecure combinations instead of silently falling back."""
        from app.core.runtime_checks import runtime_problems
        problems = runtime_problems(
            env=self.env, auth_mode=self.auth_mode, demo_staging=self.demo_auth_staging_enabled, microsoft_configured=self.microsoft_configured,
            jwt_secret=self.jwt_secret, cors_origins=self.cors_origins, postgres_password=self.postgres_password,
            database_url_override=bool(self.database_url_override), livekit_secret=self.livekit_api_secret)
        if problems:
            raise RuntimeError("Unsafe configuration: " + "; ".join(problems))


settings = Settings()
