import ctypes
import re
from datetime import date
from typing import Self
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..db import Dictionary
from .integrations import BROWSER_ORIGIN, admin, store_for

router = APIRouter(prefix="/integrations/autofill")


class Fields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, str_max_length=250)

    name: str = ""
    given_name: str = ""
    family_name: str = ""
    dob: str = ""
    email: str = ""
    phone: str = ""
    address1: str = ""
    address2: str = ""
    city: str = ""
    region: str = ""
    postal_code: str = ""
    country: str = ""
    country_code: str = ""

    @field_validator("dob")
    @classmethod
    def birthday(cls, value: str) -> str:
        if value:
            birthday = date.fromisoformat(value)
            if birthday.isoformat() != value or birthday > date.today() or birthday.year < 1900:
                raise ValueError("Enter a valid date of birth.")
        return value

    @field_validator("country_code")
    @classmethod
    def iso_country(cls, value: str) -> str:
        if value and not re.fullmatch("[A-Za-z]{2}", value):
            raise ValueError("Enter a two-letter country code.")
        return value.upper()


class Draft(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    id: UUID | None = None
    label: str = Field(min_length=1, max_length=60)
    fields: Fields


class Preset(Draft):
    id: UUID


class Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]
    size: int
    data: int


def protect(value: bytes, decrypt: bool = False) -> bytes:
    # Windows DPAPI protects these records with the current Windows account.
    try:
        crypt = ctypes.WinDLL("crypt32", use_last_error=True)
        release = ctypes.WinDLL("kernel32").LocalFree
        release.argtypes = [ctypes.c_void_p]
        release.restype = ctypes.c_void_p
        operation = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
        operation.argtypes = [
            ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
            ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(Blob),
        ]
        operation.restype = ctypes.c_int
        source = ctypes.create_string_buffer(value)
        incoming = Blob(len(value), ctypes.addressof(source))
        outgoing = Blob()
        if not operation(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(outgoing)):
            raise OSError(ctypes.get_last_error())
        try:
            return ctypes.string_at(outgoing.data, outgoing.size)
        finally:
            release(outgoing.data)
    except (AttributeError, OSError) as error:
        raise HTTPException(503, "Avid could not open the Windows-protected Autofill storage.") from error


class Presets:
    def __init__(self, database: Dictionary) -> None:
        self.database = database

    def initialize(self) -> Self:
        with self.database.connection() as db:
            db.execute("CREATE TABLE IF NOT EXISTS autofill (id TEXT PRIMARY KEY, preset BLOB NOT NULL)")
        return self

    def list(self) -> list[Preset]:
        with self.database.connection() as db:
            rows = db.execute("SELECT preset FROM autofill ORDER BY rowid").fetchall()
        return [Preset.model_validate_json(protect(raw, decrypt=True)) for (raw,) in rows]

    def save(self, draft: Draft) -> Preset:
        if not any(draft.fields.model_dump().values()):
            raise HTTPException(422, "Enter at least one preset detail.")
        preset = Preset(id=draft.id or uuid4(), label=draft.label, fields=draft.fields)
        encrypted = protect(preset.model_dump_json().encode("utf-8"))
        with self.database.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            if draft.id:
                result = db.execute("UPDATE autofill SET preset = ? WHERE id = ?", (encrypted, str(preset.id)))
                if not result.rowcount:
                    raise HTTPException(404, "This preset was deleted.")
            else:
                if db.execute("SELECT COUNT(*) FROM autofill").fetchone()[0] >= 20:
                    raise HTTPException(409, "You can save up to 20 Autofill presets.")
                db.execute("INSERT INTO autofill VALUES (?, ?)", (str(preset.id), encrypted))
        return preset

    def delete(self, preset_id: UUID) -> None:
        with self.database.connection() as db:
            db.execute("DELETE FROM autofill WHERE id = ?", (str(preset_id),))


@router.get("")
def list_presets(request: Request, response: Response) -> list[Preset]:
    admin(request)
    response.headers["Cache-Control"] = "no-store"
    presets: Presets = request.app.state.autofill
    return presets.list()


@router.get("/browser")
def browser_presets(request: Request, response: Response) -> list[Preset]:
    store = store_for(request)
    origin = request.headers.get("Origin") or request.headers.get("X-Avid-Origin", "")
    if not re.fullmatch(BROWSER_ORIGIN, origin) or origin not in store.state().origins:
        raise HTTPException(403, "Pair the browser extension in Avid first.")
    response.headers["Cache-Control"] = "no-store"
    presets: Presets = request.app.state.autofill
    return presets.list()


@router.put("")
def save_preset(body: Draft, request: Request, response: Response) -> Preset:
    admin(request)
    response.headers["Cache-Control"] = "no-store"
    presets: Presets = request.app.state.autofill
    return presets.save(body)


@router.delete("", status_code=204)
def delete_preset(id: UUID, request: Request) -> Response:
    admin(request)
    presets: Presets = request.app.state.autofill
    presets.delete(id)
    return Response(status_code=204)
