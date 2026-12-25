from functools import lru_cache
import re

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    app_env: str = "development"
    database_url: str
    jwt_secret: SecretStr | None = None
    session_secret: SecretStr | None = None
    jwt_issuer: str = "evexia"
    jwt_audience: str = "evexia-api"
    access_token_minutes: int = 45
    refresh_token_days: int = 7
    session_refresh_hours: int = 12
    super_admin_initial_password: SecretStr | None = None
    staff_encryption_keys: SecretStr | None = None
    staff_encryption_key_id: str = "primary"
    communication_encryption_keys: SecretStr | None = None
    communication_encryption_key_id: str = "primary"
    pr_encryption_keys: SecretStr | None = None
    pr_encryption_key_id: str = "primary"
    staff_email_index_key: SecretStr | None = None
    directory_encryption_keys: SecretStr | None = None
    directory_encryption_key_id: str = "primary"
    directory_index_key: SecretStr | None = None
    cors_origins: str = ""
    evexia_managed_preview: bool = False
    replit_dev_domain: str | None = None
    portal_bootstrap_hosts: str = ""
    trusted_proxy_peers: str = ""

    @property
    def bootstrap_hosts(self) -> tuple[str, ...]:
        from app.schemas.role_urls import canonical_hostname
        hosts = tuple(x.strip() for x in self.portal_bootstrap_hosts.split(",") if x.strip())
        if self.app_env == "production" and not hosts:
            raise ValueError("PORTAL_BOOTSTRAP_HOSTS requires exact operator-approved recovery hosts in production")
        if any(canonical_hostname(x) != x for x in hosts):
            raise ValueError("PORTAL_BOOTSTRAP_HOSTS must contain canonical exact hostnames")
        return hosts

    @property
    def proxy_peers(self) -> tuple[str, ...]:
        import ipaddress
        peers = tuple(x.strip() for x in self.trusted_proxy_peers.split(",") if x.strip())
        for peer in peers:
            ipaddress.ip_address(peer)
        return peers
    allow_public_registration: bool = False
    # Optional until recovery is enabled. Never infer the link origin from Host.
    password_recovery_url: str | None = None
    # Operator-pinned HTTPS page, never inferred from an incoming Host header.
    testimonial_consent_url: str | None = None
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from: str | None = None
    smtp_implicit_tls: bool = False
    s3_bucket: str | None = None
    s3_endpoint_url: str | None = None
    s3_region: str | None = None
    aws_access_key_id: SecretStr | None = None
    aws_secret_access_key: SecretStr | None = None
    max_upload_bytes: int = 20 * 1024 * 1024
    storage_backend: str = "local"
    # Optional so normal application startup does not require storage to be configured.
    # get_storage() fails explicitly if local storage is selected without this value.
    local_storage_root: str | None = None
    download_grant_seconds: int = 300
    # Maximum file operations per rolling 15-minute window, applied by the API layer.
    file_rate_limit: int = 30
    file_concurrency_limit: int = 4
    scanner_backend: str = "unavailable"
    clamd_host: str = "127.0.0.1"
    clamd_port: int = 3310
    scanner_timeout_seconds: int = 10
    file_request_timeout_seconds: int = 30
    # Explicit operator opt-in; preparing this adapter does not enable paid calls.
    stellergo_translation_enabled: bool = False
    stellergo_translation_api_key: SecretStr | None = None
    # Private reviewed seed package for explicit first-time Stellergo library setup.
    # Resolved only by authorized setup requests, never at startup.
    stellergo_seed_dir: str | None = None

    # Talk to Data: an outside AI service, off until a provider and key are set.
    # The key stays on the server and is never returned to any client.
    talk_to_data_provider: str | None = None  # "openai" or "anthropic"
    talk_to_data_model: str | None = None
    talk_to_data_api_key: SecretStr | None = None
    # Kept below the packaged web proxy's 60 second response timeout.
    talk_to_data_timeout_seconds: int = 50
    talk_to_data_daily_limit: int = 100  # questions per user in any 24 hours

    @field_validator("talk_to_data_timeout_seconds")
    @classmethod
    def bounded_talk_timeout(cls, value: int) -> int:
        if not 10 <= value <= 55:
            raise ValueError("TALK_TO_DATA_TIMEOUT_SECONDS must be between 10 and 55 seconds")
        return value

    @field_validator("talk_to_data_daily_limit")
    @classmethod
    def bounded_talk_limit(cls, value: int) -> int:
        if not 1 <= value <= 1000:
            raise ValueError("TALK_TO_DATA_DAILY_LIMIT must be between 1 and 1000 questions")
        return value

    @field_validator("app_env")
    @classmethod
    def valid_environment(cls, value: str) -> str:
        if value not in ("development", "test", "production"):
            raise ValueError("APP_ENV must be development, test, or production")
        return value

    @field_validator("storage_backend")
    @classmethod
    def valid_storage_backend(cls, value: str) -> str:
        if value not in ("local", "s3"):
            raise ValueError("STORAGE_BACKEND must be local or s3")
        return value

    @field_validator("scanner_backend")
    @classmethod
    def valid_scanner_backend(cls, value: str) -> str:
        if value not in ("clamd", "unavailable"):
            raise ValueError("SCANNER_BACKEND must be clamd or unavailable")
        return value

    @field_validator("local_storage_root")
    @classmethod
    def valid_local_storage_root(cls, value: str | None) -> str | None:
        if value is not None and (not value or not value.startswith("/") or "\x00" in value):
            raise ValueError("LOCAL_STORAGE_ROOT must be an explicit absolute path")
        return value

    @field_validator("clamd_host")
    @classmethod
    def valid_clamd_host(cls, value: str) -> str:
        if not value or not re.fullmatch(r"[A-Za-z0-9.-]+", value):
            raise ValueError("CLAMD_HOST must be a trusted hostname or IP address")
        return value

    @field_validator("access_token_minutes", "refresh_token_days", "max_upload_bytes")
    @classmethod
    def positive(cls, value: int) -> int:
        if value <= 0:
            raise ValueError("Security limits must be positive")
        return value

    @field_validator("access_token_minutes")
    @classmethod
    def bounded_access_minutes(cls, value: int) -> int:
        if not 1 <= value <= 60:
            raise ValueError("ACCESS_TOKEN_MINUTES must be between 1 and 60 minutes")
        return value

    @field_validator("refresh_token_days")
    @classmethod
    def bounded_refresh_days(cls, value: int) -> int:
        if not 1 <= value <= 30:
            raise ValueError("REFRESH_TOKEN_DAYS must be between 1 and 30 days")
        return value

    @field_validator("session_refresh_hours")
    @classmethod
    def bounded_session_hours(cls, value: int) -> int:
        if not 1 <= value <= 24:
            raise ValueError("SESSION_REFRESH_HOURS must be between 1 and 24 hours")
        return value

    @field_validator("max_upload_bytes")
    @classmethod
    def bounded_upload_size(cls, value: int) -> int:
        if not 1 <= value <= 100 * 1024 * 1024:
            raise ValueError("MAX_UPLOAD_BYTES must be between 1 byte and 100 MiB")
        return value

    @field_validator("download_grant_seconds")
    @classmethod
    def bounded_download_grant(cls, value: int) -> int:
        if not 1 <= value <= 900:
            raise ValueError("DOWNLOAD_GRANT_SECONDS must be between 1 and 900 seconds")
        return value

    @field_validator("file_rate_limit")
    @classmethod
    def bounded_file_rate_limit(cls, value: int) -> int:
        if not 1 <= value <= 1000:
            raise ValueError("FILE_RATE_LIMIT must be between 1 and 1000 operations per 15 minutes")
        return value

    @field_validator("file_concurrency_limit")
    @classmethod
    def bounded_file_concurrency(cls, value: int) -> int:
        if not 1 <= value <= 64:
            raise ValueError("FILE_CONCURRENCY_LIMIT must be between 1 and 64")
        return value

    @field_validator("clamd_port")
    @classmethod
    def valid_clamd_port(cls, value: int) -> int:
        if not 1 <= value <= 65535:
            raise ValueError("CLAMD_PORT must be between 1 and 65535")
        return value

    @field_validator("scanner_timeout_seconds")
    @classmethod
    def bounded_scanner_timeout(cls, value: int) -> int:
        if not 1 <= value <= 30:
            raise ValueError("SCANNER_TIMEOUT_SECONDS must be between 1 and 30 seconds")
        return value

    @field_validator("file_request_timeout_seconds")
    @classmethod
    def bounded_request_timeout(cls, value: int) -> int:
        if not 1 <= value <= 120:
            raise ValueError("FILE_REQUEST_TIMEOUT_SECONDS must be between 1 and 120 seconds")
        return value

    @property
    def signing_key(self) -> str:
        secret = self.jwt_secret or self.session_secret
        if secret is None or len(secret.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET or SESSION_SECRET must contain at least 32 characters")
        return secret.get_secret_value()

    @property
    def allowed_origins(self) -> list[str]:
        origins = [part.strip().rstrip("/") for part in self.cors_origins.split(",") if part.strip()]
        if any(not origin.startswith(("https://", "http://")) or "*" in origin for origin in origins):
            raise ValueError("CORS_ORIGINS must contain explicit http(s) origins, never wildcards")
        if self.app_env == "production" and any(origin.startswith("http://") for origin in origins):
            raise ValueError("Production CORS origins must use HTTPS")
        # Managed task previews receive a new platform hostname. Do not inherit
        # only an older workspace's allowlist, or cookie-origin checks reject
        # login/refresh before authentication. Never derive trust from a request.
        if self.app_env == "development" and self.evexia_managed_preview and self.replit_dev_domain:
            host = self.replit_dev_domain
            if (len(host) > 253 or not re.fullmatch(
                    r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
                    r"(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*", host)):
                raise ValueError("REPLIT_DEV_DOMAIN must be an exact development hostname")
            origin = f"https://{host}"
            if origin not in origins:
                origins.append(origin)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()