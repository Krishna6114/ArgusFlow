from dotenv import load_dotenv
load_dotenv()

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "ArgusFlow"
    app_version: str = "0.1.0"
    environment: str = "development"  # development | production

    # Auth
    api_key: str = "argus-dev-key-change-me"

    # External AI / Cloud flags
    groq_api_key: str = ""
    cloud_mode: bool = False  # True on Render 512MB tier for lightweight fallback

    # Queue & Worker
    queue_max_size: int = 100
    max_job_history: int = 500

    # CORS (comma-separated in env, defaults to local Vite dev server)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()