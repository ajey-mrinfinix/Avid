import asyncio
import json
import logging
from time import perf_counter

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from ..db import Dictionary
from ..schemas import (
    TOKEN,
    CheckRequest,
    CheckResponse,
    ErrorResponse,
    Issue,
    normalize_word,
)
from ..services.gec import GrammarCorrection, GrammarUnavailable
from ..services.languagetool import LanguageTool, LanguageToolUnavailable
from ..services.merger import merge
from ..services.readability import readability, split_sentences
from ..services.spelling import Spelling
from ..services.style import Style, StyleResult, StyleUnavailable

router = APIRouter()
logger = logging.getLogger("uvicorn.error")


@router.post("/check", response_model=CheckResponse, responses={503: {"model": ErrorResponse}})
async def check(payload: CheckRequest, request: Request, deep: bool = False) -> CheckResponse:
    started = perf_counter()
    dictionary: Dictionary = request.app.state.dictionary
    spelling: Spelling | None = request.app.state.spelling
    tool: LanguageTool | None = request.app.state.languagetool
    style: Style | None = request.app.state.style
    gec: GrammarCorrection | None = request.app.state.gec
    text = payload.text
    tokens = list(TOKEN.finditer(text))
    if not text.strip():
        return CheckResponse(issues=[], stats=readability(text, [], []))
    if deep and gec is None:
        raise HTTPException(503, "Deep grammar is disabled. Set AVID_GEC_ENABLED=true after installing the model.")

    custom, allowed_names = await run_in_threadpool(dictionary.spelling_exceptions)

    async def spelling_issues() -> list[Issue]:
        if spelling is None:
            return []
        return await run_in_threadpool(spelling.check, tokens, custom)

    async def rule_issues() -> list[Issue]:
        if tool is None:
            return []
        return await tool.check(text, payload.language)

    async def analyze_style() -> StyleResult:
        if style is None:
            return StyleResult(sentences=split_sentences(text), issues=[])
        return await run_in_threadpool(style.check, text)

    try:
        rules, spellings, analysis = await asyncio.gather(rule_issues(), spelling_issues(), analyze_style())
    except LanguageToolUnavailable:
        logger.warning('{"event":"languagetool_unavailable"}')
        raise HTTPException(503, "Local LanguageTool is unavailable. Check GET /health.") from None
    except StyleUnavailable:
        logger.warning('{"event":"style_unavailable"}')
        raise HTTPException(503, "The local spaCy model is unavailable. Check AVID_SPACY_MODEL.") from None

    corrections: list[Issue] = []
    if deep and gec is not None:
        try:
            corrections = await run_in_threadpool(gec.check, text, analysis.sentences)
        except GrammarUnavailable:
            logger.warning('{"event":"deep_grammar_unavailable"}')
            raise HTTPException(503, "The local grammar model is unavailable. Check its path, dependencies, and device.") from None

    def keep(issue: Issue) -> bool:
        if issue.type != "spelling":
            return True
        original = text[issue.start:issue.end]
        return original not in allowed_names and normalize_word(original) not in custom

    stats = readability(text, [token.group() for token in tokens], analysis.sentences)
    contextual_grammar = [issue for issue in analysis.issues if issue.type == "grammar"]
    style_issues = [issue for issue in analysis.issues if issue.type != "grammar"]
    issues = merge([*contextual_grammar, *filter(keep, rules), *filter(keep, spellings),
                    *style_issues, *corrections])
    logger.info(json.dumps({
        "event": "check_complete",
        "elapsed_ms": round(1000 * (perf_counter() - started), 1),
        "character_count": stats.character_count,
        "issue_count": len(issues),
    }))
    return CheckResponse(issues=issues, stats=stats)
