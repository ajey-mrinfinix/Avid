from fastapi import APIRouter, Request, Response

from ..db import Dictionary
from ..schemas import DictionaryResponse, DictionaryWord

router = APIRouter(prefix="/dictionary")


@router.get("")
def list_words(request: Request) -> DictionaryResponse:
    dictionary: Dictionary = request.app.state.dictionary
    return DictionaryResponse(words=dictionary.words())


@router.post("", status_code=204)
def add_word(payload: DictionaryWord, request: Request) -> Response:
    dictionary: Dictionary = request.app.state.dictionary
    dictionary.add(payload.word)
    return Response(status_code=204)


@router.delete("", status_code=204)
def delete_word(payload: DictionaryWord, request: Request) -> Response:
    dictionary: Dictionary = request.app.state.dictionary
    dictionary.remove(payload.word)
    return Response(status_code=204)


@router.get("/names")
def list_names(request: Request) -> DictionaryResponse:
    dictionary: Dictionary = request.app.state.dictionary
    return DictionaryResponse(words=dictionary.names())


@router.post("/names", status_code=204)
def add_name(payload: DictionaryWord, request: Request) -> Response:
    dictionary: Dictionary = request.app.state.dictionary
    dictionary.add_name(payload.word)
    return Response(status_code=204)


@router.delete("/names", status_code=204)
def delete_name(payload: DictionaryWord, request: Request) -> Response:
    dictionary: Dictionary = request.app.state.dictionary
    dictionary.remove_name(payload.word)
    return Response(status_code=204)
