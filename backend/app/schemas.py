import re
from hashlib import blake2s
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

Language = Literal["en-US", "en-GB", "en-IN"]
IssueType = Literal["spelling", "grammar", "punctuation", "style", "clarity"]
Severity = Literal["error", "warning", "info"]
EngineStatus = Literal["ready", "unavailable", "disabled"]
TOKEN = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")


def normalize_word(word: str) -> str:
    return word.replace("’", "'").casefold()


class Goals(BaseModel):
    audience: str = Field(default="general", max_length=80)
    formality: str = Field(default="neutral", max_length=80)
    domain: str = Field(default="general", max_length=80)


class CheckRequest(BaseModel):
    text: str = Field(max_length=100_000)
    language: Language = "en-US"
    goals: Goals = Field(default_factory=Goals)

    @field_validator("text")
    @classmethod
    def valid_unicode(cls, value: str) -> str:
        value.encode("utf-8")
        return value


class Issue(BaseModel):
    id: str
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    type: IssueType
    message: str
    suggestions: list[str]
    rule_id: str
    severity: Severity


def make_issue(
    start: int, end: int, kind: IssueType, message: str,
    suggestions: list[str], rule_id: str, severity: Severity,
) -> Issue:
    identity = f"{start}:{end}:{kind}:{rule_id}"
    return Issue(
        id=blake2s(identity.encode(), digest_size=12).hexdigest(),
        start=start, end=end, type=kind, message=message,
        suggestions=suggestions, rule_id=rule_id, severity=severity,
    )


class CheckStats(BaseModel):
    word_count: int
    character_count: int
    sentence_count: int = 0
    reading_time_minutes: float = 0.0
    average_sentence_length: float | None = None
    flesch_reading_ease: float | None = None
    flesch_kincaid_grade: float | None = None


class CheckResponse(BaseModel):
    issues: list[Issue]
    stats: CheckStats


class DictionaryWord(BaseModel):
    word: str = Field(max_length=100)

    @field_validator("word")
    @classmethod
    def single_word(cls, value: str) -> str:
        word = value.strip()
        if not TOKEN.fullmatch(word):
            raise ValueError("Use a single word, optionally containing apostrophes")
        return word


class DictionaryResponse(BaseModel):
    words: list[str]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    languagetool: EngineStatus
    symspell: EngineStatus
    dictionary: EngineStatus


class ErrorResponse(BaseModel):
    detail: str


class TextSelection(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=1)


class ToneRequest(BaseModel):
    text: str = Field(min_length=1, max_length=100_000)
    selection: TextSelection | None = None
    top_k: int = Field(default=3, ge=1, le=6)

    @model_validator(mode="after")
    def validate_text(self) -> "ToneRequest":
        self.text.encode("utf-8")
        selected = self.text
        if self.selection is not None:
            start, end = self.selection.start, self.selection.end
            if not start < end <= len(self.text):
                raise ValueError("Selection must be a nonempty range within the text")
            selected = self.text[start:end]
        if not selected.strip():
            raise ValueError("Provide text containing at least one non-whitespace character")
        return self


class ToneScore(BaseModel):
    label: str
    confidence: float = Field(ge=0, le=1)


class ToneResponse(BaseModel):
    tones: list[ToneScore]


RewriteMode = Literal["fix", "shorten", "expand", "formal", "casual", "friendly", "confident"]
MAX_REWRITE_BYTES = 2800


class RewriteRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_REWRITE_BYTES)
    mode: RewriteMode
    stream: bool = False
    variants: int = Field(default=3, ge=1, le=3)

    @field_validator("text")
    @classmethod
    def valid_source(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Provide text containing at least one non-whitespace character")
        if len(value.encode("utf-8")) > MAX_REWRITE_BYTES:
            raise ValueError("Select up to 2800 UTF-8 bytes for a rewrite")
        return value


class RewriteResponse(BaseModel):
    variants: list[str] = Field(min_length=1, max_length=3)
