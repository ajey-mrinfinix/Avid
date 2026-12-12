import logging
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from hmac import compare_digest
from sqlite3 import Error as SQLiteError
from time import perf_counter

import httpx
import uvicorn
from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from .config import CORS_PATTERN, Settings
from .db import Dictionary
from .routers import autofill, check, dictionary, health, integrations, rewrite, tone
from .services.gec import GrammarCorrection
from .services.languagetool import LanguageTool
from .services.rewrite import Rewrite
from .services.spelling import Spelling
from .services.style import Style
from .services.tone import Tone

logger = logging.getLogger("uvicorn.error")


class UTF8JSONResponse(JSONResponse):
    # Windows PowerShell uses the declared charset when decoding JSON.
    media_type = "application/json; charset=utf-8"


def create_app(
    config: Settings | None = None, *, transport: httpx.AsyncBaseTransport | None = None,
    ollama_transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    settings = config if config is not None else Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        store = Dictionary(settings.database_path)
        store.initialize()
        app.state.dictionary = store
        if settings.integration_admin_token:
            app.state.integrations = integrations.IntegrationStore(store)
            app.state.autofill = autofill.Presets(store).initialize()
        app.state.spelling = Spelling() if settings.symspell_enabled else None
        style = Style(settings.spacy_model) if settings.style_enabled else None
        if style is not None and settings.integration_admin_token:
            # Complete the managed desktop style engine's lazy load before the API can answer /health.
            started = perf_counter()
            await run_in_threadpool(style.check, "This is a local startup check.")
            logger.info("Style warm-up completed in %d ms", round(1000 * (perf_counter() - started)))
        app.state.style = style
        gec = (
            GrammarCorrection(settings.gec_model_path, settings.gec_device, settings.gec_prefix, settings.model_idle_seconds)
            if settings.gec_enabled else None
        )
        tone_model = Tone(settings.tone_model_path, settings.model_idle_seconds) if settings.tone_enabled else None
        app.state.gec = gec
        app.state.tone = tone_model
        async with httpx.AsyncClient(
            base_url=str(settings.languagetool_url),
            timeout=settings.languagetool_timeout,
            limits=httpx.Limits(max_connections=8, max_keepalive_connections=8),
            follow_redirects=False,
            trust_env=False,
            transport=transport,
        ) as client, httpx.AsyncClient(
            base_url=str(settings.ollama_url),
            timeout=httpx.Timeout(settings.ollama_timeout, connect=3.0),
            follow_redirects=False,
            trust_env=False,
            transport=ollama_transport,
        ) as ollama:
            app.state.languagetool = (
                LanguageTool(client, settings.languagetool_timeout)
                if settings.languagetool_enabled else None
            )
            app.state.rewrite = (
                Rewrite(ollama, settings.ollama_model, settings.ollama_keep_alive)
                if settings.rewrite_enabled else None
            )
            try:
                yield
            finally:
                if gec is not None:
                    gec.close()
                if tone_model is not None:
                    tone_model.close()

    app = FastAPI(
        title="Avid", version="0.3.0", lifespan=lifespan, docs_url=None, redoc_url=None,
        default_response_class=UTF8JSONResponse,
    )
    app.state.paused = bool(settings.api_token and settings.api_paused)
    app.state.integration_admin = settings.integration_admin_token
    app.state.integration_token = settings.api_token
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    if not settings.integration_admin_token:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=[settings.word_addin_origin],
            allow_origin_regex=CORS_PATTERN,
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Content-Type", "Authorization", "X-API-Key", "X-Avid-Origin"],
        )

    @app.middleware("http")
    async def reject_cross_site_writes(
        request: Request, call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        origin = request.headers.get("Origin")
        path = request.url.path
        managed = bool(settings.integration_admin_token)
        preflight = request.method == "OPTIONS"
        pairing = path == "/integrations/pair/confirm"
        claimed = request.headers.get("X-Avid-Origin") if managed and not pairing else None
        if claimed and origin and claimed != origin:
            return JSONResponse(status_code=403, content={"detail": "Unexpected integration origin."})
        client_origin = origin or claimed
        public = managed and (path == "/health" or pairing)
        cors = {}
        if managed and client_origin:
            store: integrations.IntegrationStore = request.app.state.integrations
            if client_origin not in store.state().origins and not (pairing and re.fullmatch(integrations.BROWSER_ORIGIN, client_origin)):
                return JSONResponse(status_code=403, content={"detail": "Pair this client in Avid Extensions."})
            cors = {"Access-Control-Allow-Origin": client_origin, "Vary": "Origin", "Cache-Control": "no-store"}
            if preflight:
                return Response(status_code=204, headers={
                    **cors, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
                    "Access-Control-Allow-Headers": "Content-Type, X-API-Key, X-Avid-Origin",
                    "Access-Control-Allow-Private-Network": "true",
                })
        if (request.method not in {"GET", "HEAD", "OPTIONS"} and origin is not None
                and origin != settings.word_addin_origin and re.fullmatch(CORS_PATTERN, origin) is None):
            return JSONResponse(status_code=403, content={"detail": "Avid only accepts requests from local clients."})
        if settings.api_token and not preflight and not public:
            header = request.headers.get("X-API-Key", "")
            legacy = not managed and compare_digest(
                request.headers.get("Authorization", "").encode(), f"Bearer {settings.api_token}".encode(),
            )
            if not compare_digest(header.encode(), settings.api_token.encode()) and not legacy:
                return JSONResponse(status_code=401, headers=cors, content={"detail": "Set the local Avid API token in this client."})
        if app.state.paused and request.url.path in {"/check", "/tone", "/rewrite"} and request.method != "OPTIONS":
            return JSONResponse(status_code=503, headers=cors, content={"detail": "Avid checking is paused."})
        response = await call_next(request)
        response.headers.update(cors)
        return response

    @app.post("/control/pause", include_in_schema=False)
    async def pause(paused: bool = Body(embed=True)) -> dict[str, bool]:
        if not settings.api_token:
            raise HTTPException(404)
        app.state.paused = paused
        return {"paused": paused}

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
        # The framework's default errors can echo excerpts from the submitted document.
        fields = [
            {"loc": entry["loc"], "type": entry["type"]}
            for entry in error.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": fields})

    @app.exception_handler(SQLiteError)
    async def dictionary_unavailable(_: Request, _error: SQLiteError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": "The local dictionary is unavailable."})

    app.include_router(check.router)
    app.include_router(dictionary.router)
    app.include_router(health.router)
    app.include_router(tone.router)
    app.include_router(rewrite.router)
    app.include_router(integrations.router)
    app.include_router(autofill.router)
    return app


def main() -> None:
    settings = Settings()
    uvicorn.run(create_app(settings), host="127.0.0.1", port=settings.api_port, access_log=False)


if __name__ == "__main__":
    main()
