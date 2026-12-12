from pathlib import Path
from typing import Literal

from pydantic import AnyHttpUrl, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

CORS_PATTERN = r"https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?|chrome-extension://[a-p]{32}"


def loopback_url(url: AnyHttpUrl, service: str) -> AnyHttpUrl:
    if (
        url.host not in {"127.0.0.1", "[::1]", "localhost"}
        or url.username is not None or url.password is not None
        or url.path not in {"", "/"}
        or url.query is not None or url.fragment is not None
    ):
        raise ValueError(f"{service} requires a loopback URL without credentials or a path")
    if url.host == "localhost":
        return AnyHttpUrl(f"{url.scheme}://127.0.0.1:{url.port}")
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AVID_", env_file=".env", extra="ignore")

    api_port: int = Field(8000, ge=1, le=65535)
    api_token: str = Field(default="", max_length=256)
    integration_admin_token: str = Field(default="", max_length=256)
    api_paused: bool = False
    database_path: Path = Path("data/avid.sqlite3")
    languagetool_url: AnyHttpUrl = AnyHttpUrl("http://127.0.0.1:8081")
    languagetool_timeout: float = Field(10.0, gt=0, le=30)
    languagetool_enabled: bool = True
    symspell_enabled: bool = True
    style_enabled: bool = False
    spacy_model: str = "en_core_web_sm"
    gec_enabled: bool = False
    gec_model_path: Path = Path("models/t5-base-grammar-correction")
    gec_device: Literal["auto", "cuda", "cpu"] = "auto"
    gec_prefix: str = "grammar: "
    tone_enabled: bool = False
    tone_model_path: Path = Path("models/distilbert-emotion")
    model_idle_seconds: int = Field(30, ge=0, le=3600)
    rewrite_enabled: bool = False
    ollama_url: AnyHttpUrl = AnyHttpUrl("http://127.0.0.1:11434")
    ollama_model: str = Field(
        default="qwen2.5:7b-instruct-q4_K_M",
        max_length=128,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]*(?::[A-Za-z0-9][A-Za-z0-9_.-]*)?$",
    )
    ollama_timeout: float = Field(180.0, gt=0, le=600)
    ollama_keep_alive: int = Field(30, ge=0, le=3600)
    word_addin_origin: str = "https://localhost:3010"

    @field_validator("languagetool_url")
    @classmethod
    def local_url(cls, url: AnyHttpUrl) -> AnyHttpUrl:
        return loopback_url(url, "LanguageTool")

    @field_validator("ollama_url")
    @classmethod
    def local_ollama_url(cls, url: AnyHttpUrl) -> AnyHttpUrl:
        return loopback_url(url, "Ollama")

    @field_validator("ollama_model")
    @classmethod
    def local_ollama_model(cls, model: str) -> str:
        if model.casefold().endswith((":cloud", "-cloud")):
            raise ValueError("Choose a locally installed Ollama model")
        return model

    @field_validator("word_addin_origin")
    @classmethod
    def origin(cls, value: str) -> str:
        url = AnyHttpUrl(value)
        if (
            url.host not in {"127.0.0.1", "[::1]", "localhost"}
            or url.path not in {"", "/"}
            or url.query is not None or url.fragment is not None
            or url.username is not None or url.password is not None
        ):
            raise ValueError("Use a loopback Word add-in origin without credentials or a path")
        return str(url).rstrip("/")
