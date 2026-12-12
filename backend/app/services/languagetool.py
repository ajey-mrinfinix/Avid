import asyncio
import re
from collections.abc import Iterator
from itertools import accumulate

import httpx
from pydantic import BaseModel, Field, ValidationError

from ..schemas import Issue, IssueType, Language, Severity, make_issue

CHUNK_SIZE = 4_000
PARAGRAPH_BREAK = re.compile(r"\n[ \t\r]*\n")
WHITESPACE = re.compile(r"\s+")
NEGATIVE_SUFFIX = re.compile(r"n['’]t(?![\w'’])", re.IGNORECASE)
DO_FORMS = {"do", "does", "did"}


class RuleCategory(BaseModel):
    id: str = ""


class Rule(BaseModel):
    id: str
    issueType: str = ""
    category: RuleCategory = Field(default_factory=RuleCategory)


class Replacement(BaseModel):
    value: str


class Match(BaseModel):
    offset: int = Field(ge=0)
    length: int = Field(ge=0)
    message: str
    rule: Rule
    replacements: list[Replacement] = Field(default_factory=list)


class ToolResponse(BaseModel):
    matches: list[Match]


class LanguageToolUnavailable(Exception):
    pass


def chunks(text: str) -> Iterator[tuple[int, str]]:
    start = 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        if end < len(text):
            window = text[start:end]
            # Keep a short trailing paragraph with the next chunk when possible.
            for pattern in (PARAGRAPH_BREAK, WHITESPACE):
                boundary = max((match.end() for match in pattern.finditer(window)), default=0)
                if boundary >= CHUNK_SIZE // 2:
                    end = start + boundary
                    break
        if text[start:end].strip():
            yield start, text[start:end]
        start = end


def classify(rule: Rule) -> tuple[IssueType, Severity]:
    category = rule.category.id.upper()
    kind = rule.issueType.lower()
    if kind in {"misspelling", "typographical"} and (
        kind == "misspelling" or category == "TYPOS"
    ):
        return "spelling", "error"
    if category in {"PUNCTUATION", "TYPOGRAPHY"} or kind == "typographical":
        return "punctuation", "warning"
    if category in {"GRAMMAR", "CONFUSED_WORDS", "CASING"} or kind in {"grammar", "duplication"}:
        return "grammar", "error"
    if kind in {"style", "register", "locale-violation"} or category in {"STYLE", "REDUNDANCY"}:
        return "style", "info"
    return "grammar", "warning"


def to_issues(document_offset: int, text: str, response: ToolResponse) -> Iterator[Issue]:
    # LanguageTool reports Java UTF-16 offsets. Avid returns Python code-point indices.
    boundaries = {
        unit: index
        for index, unit in enumerate(accumulate(
            (1 + (ord(char) > 0xFFFF) for char in text), initial=0,
        ))
    }
    for match in response.matches:
        start = boundaries.get(match.offset)
        end = boundaries.get(match.offset + match.length)
        if start is None or end is None:
            continue
        kind, severity = classify(match.rule)
        suggestions = list(dict.fromkeys(item.value for item in match.replacements))
        if (
            kind == "grammar"
            and text[start:end].lower() in DO_FORMS
            and suggestions
            and all(value.lower() in DO_FORMS for value in suggestions)
            and (suffix := NEGATIVE_SUFFIX.match(text, end))
        ):
            # Show the complete word when LanguageTool only marks its auxiliary.
            end = suffix.end()
            suggestions = [value + suffix[0] for value in suggestions]
        yield make_issue(
            document_offset + start, document_offset + end, kind, match.message,
            suggestions, match.rule.id, severity,
        )


class LanguageTool:
    def __init__(self, client: httpx.AsyncClient, timeout: float) -> None:
        self.client = client
        self.timeout = timeout

    async def ready(self) -> bool:
        try:
            response = await self.client.get("v2/languages", timeout=min(self.timeout, 0.5))
            return response.is_success
        except httpx.HTTPError:
            return False

    async def check(self, text: str, language: Language) -> list[Issue]:
        # The embedded distribution provides British spelling for this locale.
        upstream_language = "en-GB" if language == "en-IN" else language
        issues: list[Issue] = []
        try:
            for start, chunk in chunks(text):
                async with asyncio.timeout(self.timeout):
                    response = await self.client.post(
                        "v2/check", data={"text": chunk, "language": upstream_language},
                    )
                response.raise_for_status()
                checked = ToolResponse.model_validate_json(response.content)
                issues.extend(to_issues(start, chunk, checked))
        except (httpx.HTTPError, ValidationError, TimeoutError):
            raise LanguageToolUnavailable from None
        return issues
