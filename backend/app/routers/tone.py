from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from ..schemas import ErrorResponse, ToneRequest, ToneResponse
from ..services.tone import Tone, ToneUnavailable

router = APIRouter()


@router.post("/tone", response_model=ToneResponse, responses={503: {"model": ErrorResponse}})
async def check_tone(payload: ToneRequest, request: Request) -> ToneResponse:
    engine: Tone | None = request.app.state.tone
    if engine is None:
        raise HTTPException(503, "Tone is disabled. Set AVID_TONE_ENABLED=true after installing the local model.")
    text = payload.text
    if payload.selection is not None:
        text = text[payload.selection.start:payload.selection.end]
    try:
        return ToneResponse(tones=await run_in_threadpool(engine.check, text, payload.top_k))
    except ToneUnavailable:
        raise HTTPException(503, "The local tone model is unavailable. Check AVID_TONE_MODEL_PATH and its dependencies.") from None
