from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from ..db import Dictionary
from ..schemas import EngineStatus, HealthResponse
from ..services.languagetool import LanguageTool

router = APIRouter()


@router.get("/health")
async def health(request: Request) -> HealthResponse:
    tool: LanguageTool | None = request.app.state.languagetool
    dictionary: Dictionary = request.app.state.dictionary
    languagetool: EngineStatus = "disabled"
    if tool is not None:
        languagetool = "ready" if await tool.ready() else "unavailable"
    dictionary_status: EngineStatus = (
        "ready" if await run_in_threadpool(dictionary.ready) else "unavailable"
    )
    degraded = "unavailable" in (languagetool, dictionary_status)
    return HealthResponse(
        status="degraded" if degraded else "ok",
        languagetool=languagetool,
        symspell="ready" if request.app.state.spelling is not None else "disabled",
        dictionary=dictionary_status,
    )
