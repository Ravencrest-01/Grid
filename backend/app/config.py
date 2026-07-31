from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    database_url: str = "postgresql://gridsight:gridsight@localhost:5433/gridsight"
    ingest_token: str = "dev-ingest-token"
    cors_origins: str = "http://localhost:5173"

    # Supabase. These reach the REST/Auth API, not Postgres — the database
    # connection is database_url above, carrying a different credential.
    # jwks_url is here for a future token-verifying auth layer; nothing reads
    # it yet, and the backend still ships unauthenticated by design.
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""
    supabase_jwks_url: str = ""

    # Anomaly engine (batch 4)
    anomaly_threshold: float = 0.6
    alert_cooldown_s: int = 300

    # Live pipeline (batch 3)
    heartbeat_s: int = 15
    client_queue_max: int = 200

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
