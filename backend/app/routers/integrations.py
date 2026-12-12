import json
import re
import secrets
from collections.abc import Callable
from hmac import compare_digest
from threading import Lock
from time import time
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from ..db import Dictionary
from ..schemas import Goals, Language

router = APIRouter(prefix="/integrations")
BROWSER_ORIGIN = r"chrome-extension://[a-p]{32}"
WORD_ORIGIN = "https://localhost:3010"
Integration = Literal["browser", "word"]


class Preferences(BaseModel):
    underlines: bool = True
    rewrite: bool = True
    tone: bool = True
    auto_check: bool = True
    language: Language | None = None
    goals: Goals | None = None


class Heartbeat(BaseModel):
    integration: Integration
    version: str = Field(pattern=r"^[0-9]{1,5}(?:\.[0-9]{1,5}){0,3}$")
    browser: Literal["Chrome", "Edge", "Brave", "Chromium"] | None = None


class PairCode(BaseModel):
    code: str = Field(pattern=r"^[0-9]{6}$")


class SiteUpdate(BaseModel):
    domain: str | None = Field(default=None, max_length=253)
    enabled: bool | None = None
    allow_only: bool | None = None
    visit: bool = False

    @field_validator("domain")
    @classmethod
    def domain_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().rstrip(".").lower()
        try:
            value = value.encode("idna").decode()
        except UnicodeError as error:
            raise ValueError("Enter a hostname without a scheme or path.") from error
        if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*", value):
            raise ValueError("Enter a hostname without a scheme or path.")
        return value


class Site(BaseModel):
    enabled: bool | None = None
    last_used: float | None = None


class Seen(Heartbeat):
    last_seen: float


def default_preferences() -> dict[Integration, Preferences]:
    return {"browser": Preferences(), "word": Preferences(auto_check=False)}


class State(BaseModel):
    origins: list[str] = Field(default_factory=list)
    clients: dict[str, Seen] = Field(default_factory=dict)
    sites: dict[str, Site] = Field(default_factory=dict)
    allow_only: bool = False
    preferences: dict[Integration, Preferences] = Field(default_factory=default_preferences)


class Configuration(BaseModel):
    integration: Integration | None = None
    preferences: Preferences | None = None
    add_origin: str | None = None
    remove_origin: str | None = None


class IntegrationStore:
    def __init__(self, store: Dictionary, clock: Callable[[], float] = time) -> None:
        self.store = store
        self.clock = clock
        self.lock = Lock()
        self.code = ""
        self.deadline = 0.0
        self.attempts = 0
        with store.connection() as db:
            db.execute("CREATE TABLE IF NOT EXISTS integration_state (id INTEGER PRIMARY KEY, state TEXT NOT NULL)")

    def state(self, update: Callable[[State], None] | None = None) -> State:
        with self.store.connection() as db:
            if update:
                db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT state FROM integration_state WHERE id = 1").fetchone()
            state = State.model_validate(json.loads(row[0])) if row else State()
            if update:
                update(state)
                db.execute("INSERT OR REPLACE INTO integration_state VALUES (1, ?)", (state.model_dump_json(),))
            return state

    def issue_code(self) -> tuple[str, float]:
        with self.lock:
            self.code = f"{secrets.randbelow(1_000_000):06}"
            self.deadline = self.clock() + 120
            self.attempts = 8
            return self.code, self.deadline

    def redeem(self, code: str, origin: str) -> bool:
        with self.lock:
            if not self.code or self.clock() >= self.deadline or not self.attempts:
                return False
            self.attempts -= 1
            if not compare_digest(code, self.code):
                return False
            self.state(lambda state: register(state, origin))
            self.code = ""
            return True


def register(state: State, origin: str) -> None:
    if origin not in state.origins:
        if len(state.origins) >= 32:
            raise HTTPException(409, "Remove an old integration before adding another.")
        state.origins.append(origin)


def store_for(request: Request) -> IntegrationStore:
    if not request.app.state.integration_admin:
        raise HTTPException(404, "Integrations are managed by the Avid desktop app.")
    store: IntegrationStore = request.app.state.integrations
    return store


def admin(request: Request) -> IntegrationStore:
    store = store_for(request)
    supplied = request.headers.get("X-Avid-Admin", "")
    if not compare_digest(supplied.encode(), request.app.state.integration_admin.encode()):
        raise HTTPException(403, "Use the Avid desktop Extensions tab.")
    return store


@router.post("/pair/start")
def pair_start(request: Request, response: Response) -> dict[str, str | float]:
    code, deadline = admin(request).issue_code()
    response.headers["Cache-Control"] = "no-store"
    return {"code": code, "expires_at": deadline}


@router.post("/pair/confirm")
def pair_confirm(body: PairCode, request: Request, response: Response) -> dict[str, str]:
    origin = request.headers.get("Origin", "")
    if not re.fullmatch(BROWSER_ORIGIN, origin) or not store_for(request).redeem(body.code, origin):
        raise HTTPException(400, "The code is invalid, expired, or already used.")
    response.headers["Cache-Control"] = "no-store"
    return {"token": request.app.state.integration_token}


@router.post("/heartbeat")
def heartbeat(body: Heartbeat, request: Request) -> State:
    store = store_for(request)
    origin = request.headers.get("Origin") or request.headers.get("X-Avid-Origin", "")
    valid = re.fullmatch(BROWSER_ORIGIN, origin) if body.integration == "browser" else origin == WORD_ORIGIN
    if not valid:
        raise HTTPException(403, "Unexpected integration origin.")

    def touch(state: State) -> None:
        if origin not in state.origins:
            raise HTTPException(403, "Pair this integration from Avid.")
        state.clients[origin] = Seen(**body.model_dump(), last_seen=store.clock())

    return store.state(touch)


@router.get("/status")
def status(request: Request) -> State:
    return store_for(request).state()


@router.put("/status")
def configure(body: Configuration, request: Request) -> State:
    def edit(state: State) -> None:
        if body.add_origin:
            if body.add_origin != WORD_ORIGIN and not re.fullmatch(BROWSER_ORIGIN, body.add_origin):
                raise HTTPException(422, "Enter a Chromium extension ID or the local Word origin.")
            register(state, body.add_origin)
        if body.remove_origin in state.origins:
            state.origins.remove(body.remove_origin)
            state.clients.pop(body.remove_origin, None)
        if body.integration and body.preferences is not None:
            state.preferences[body.integration] = body.preferences

    return admin(request).state(edit)


@router.get("/sites")
def sites(request: Request) -> State:
    return store_for(request).state()


@router.put("/sites")
def update_site(body: SiteUpdate, request: Request) -> State:
    store = admin(request) if body.allow_only is not None else store_for(request)

    def edit(state: State) -> None:
        if body.allow_only is not None:
            state.allow_only = body.allow_only
        if body.domain:
            if len(state.sites) >= 500 and body.domain not in state.sites:
                raise HTTPException(409, "Avid stores up to 500 site entries.")
            site = state.sites.setdefault(body.domain, Site())
            if body.enabled is not None:
                site.enabled = body.enabled
            if body.visit:
                site.last_used = store.clock()

    return store.state(edit)
