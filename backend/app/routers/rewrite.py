import json
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from ..schemas import ErrorResponse, RewriteRequest, RewriteResponse
from ..services.rewrite import Rewrite, RewriteFailure

router = APIRouter()


def sse(event: str, data: dict[str, object]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def variant_updates(
    engine: Rewrite, payload: RewriteRequest, index: int, completed: list[str],
) -> AsyncGenerator[tuple[Literal["token", "reset", "variant"], str], None]:
    extended = False
    avoid: list[str] = []
    for attempt in range(2):
        pieces: list[str] = []
        try:
            async with aclosing(engine.generate(
                payload.text, payload.mode, index, stream=payload.stream,
                attempt=attempt, extended=extended, avoid=avoid,
            )) as tokens:
                async for token in tokens:
                    pieces.append(token)
                    if payload.stream:
                        yield "token", token
            text = "".join(pieces).strip()
            if not text:
                raise RewriteFailure(502, "Ollama returned an empty rewrite.")
        except RewriteFailure as error:
            if attempt or error.status not in {502, 504}:
                raise
            extended = error.hit_limit
        else:
            if attempt or payload.mode == "fix" or not any(
                text.split() == previous.split() for previous in completed
            ):
                yield "variant", text
                return
            avoid = completed
        if payload.stream:
            yield "reset", ""


async def variant_events(engine: Rewrite, payload: RewriteRequest) -> AsyncIterator[str]:
    completed: list[str] = []
    last_error: RewriteFailure | None = None
    try:
        for index in range(payload.variants):
            try:
                async with aclosing(variant_updates(engine, payload, index, completed)) as updates:
                    async for kind, text in updates:
                        if kind == "variant":
                            completed.append(text)
                        yield sse(kind, {"index": index, "text": text})
            except RewriteFailure as error:
                if error.status == 503:
                    raise
                last_error = error
                yield sse("variant_error", {"index": index, "detail": error.detail})
        if not completed and last_error is not None:
            raise last_error
        yield sse("done", {"count": len(completed)})
    except RewriteFailure as error:
        yield sse("error", {"detail": error.detail, "status": error.status})


@router.post(
    "/rewrite", response_model=RewriteResponse,
    responses={
        200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
        504: {"model": ErrorResponse},
    },
)
async def rewrite(payload: RewriteRequest, request: Request) -> RewriteResponse | StreamingResponse:
    engine: Rewrite | None = request.app.state.rewrite
    if engine is None:
        raise HTTPException(503, "Rewrites are disabled. Set AVID_REWRITE_ENABLED=true after setting up Ollama.")
    try:
        await engine.ensure_local_model()
        if payload.stream:
            return StreamingResponse(
                variant_events(engine, payload), media_type="text/event-stream",
                headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
            )
        variants: list[str] = []
        for index in range(payload.variants):
            async for kind, text in variant_updates(engine, payload, index, variants):
                if kind == "variant":
                    variants.append(text)
        return RewriteResponse(variants=variants)
    except RewriteFailure as error:
        raise HTTPException(error.status, error.detail) from None
