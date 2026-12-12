import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.db import Dictionary
from app.main import create_app
from app.schemas import Issue, make_issue
from app.services.languagetool import CHUNK_SIZE, ToolResponse, chunks, to_issues
from app.services.merger import merge


def test_utf16_offsets_skip_surrogate_halves_and_preserve_combining_marks() -> None:
    text = "😀 e\N{COMBINING ACUTE ACCENT} 👩\N{ZERO WIDTH JOINER}💻 typo"
    target = text.index("typo")
    valid = len(text[:target].encode("utf-16-le")) // 2
    response = ToolResponse.model_validate({"matches": [
        {"offset": offset, "length": length, "message": "Test", "rule": {"id": "RULE"}}
        for offset, length in ((1, 1), (0, 1), (valid, 4), (valid + 3, 9))
    ]})
    restored = list(to_issues(20, text, response))
    assert [(item.start, item.end) for item in restored] == [(20 + target, 24 + target)]


@pytest.mark.parametrize("apostrophe", ["'", "’"])
@pytest.mark.parametrize("negative", [True, False])
def test_partial_auxiliary_suggestions_show_the_whole_contraction(apostrophe: str, negative: bool) -> None:
    suffix = f"n{apostrophe}t" if negative else ""
    text = f"😀 She do{suffix} like coffee in the morning."
    start = text.index("do")
    response = ToolResponse.model_validate({"matches": [{
        "offset": len(text[:start].encode("utf-16-le")) // 2,
        "length": 2,
        "message": "Subject–verb agreement",
        "rule": {"id": "HE_VERB_AGR", "category": {"id": "GRAMMAR"}},
        "replacements": [{"value": "does"}, {"value": "did"}],
    }]})
    [issue] = to_issues(0, text, response)
    assert text[issue.start:issue.end] == f"do{suffix}"
    assert issue.suggestions == [f"does{suffix}", f"did{suffix}"]
    if negative:
        assert text[:issue.start] + issue.suggestions[0] + text[issue.end:] == (
            f"😀 She doesn{apostrophe}t like coffee in the morning."
        )


def test_chunks_skip_blank_chunks_without_shifting_later_offsets() -> None:
    text = " " * CHUNK_SIZE + "😀" * (CHUNK_SIZE - 2) + "x\n" + "Next paragraph."
    parts = list(chunks(text))
    assert [start for start, _ in parts] == [CHUNK_SIZE, 2 * CHUNK_SIZE]
    assert "".join(chunk for _, chunk in parts) == text[CHUNK_SIZE:]


def test_merge_allows_adjacent_insertions_and_prioritizes_rule_based_grammar() -> None:
    def insertion(index: int, rule: str) -> Issue:
        return make_issue(index, index, "punctuation", rule, [","], rule, "warning")

    rule = make_issue(2, 6, "grammar", "Rule", ["good"], "LOCAL_RULE", "warning")
    overlapping_generated = make_issue(3, 4, "grammar", "Model", ["x"], "T5_GRAMMAR", "warning")
    before, inside, after = insertion(2, "BEFORE"), insertion(4, "INSIDE"), insertion(6, "AFTER")
    assert merge([overlapping_generated, rule, before, inside, after]) == [before, rule, after]


def test_dictionary_normalizes_apostrophes_and_case_but_preserves_exact_names(tmp_path: Path) -> None:
    path = tmp_path / "dictionary.sqlite3"
    original = Dictionary(path)
    original.initialize()
    original.add("Name’s")
    original.add("name's")
    original.add_name("Name’s")
    reopened = Dictionary(path)
    assert reopened.words() == ["Name’s"]
    assert reopened.spelling_exceptions() == ({"name's"}, {"Name’s"})
    reopened.remove("NAME'S")
    assert reopened.spelling_exceptions() == (set(), {"Name’s"})


@pytest.fixture
def client(tmp_path: Path):
    settings = Settings(_env_file=None, database_path=tmp_path / "avid.sqlite3", languagetool_enabled=False,
                        symspell_enabled=False)
    with TestClient(create_app(settings), base_url="http://localhost") as session:
        yield session


def test_whitespace_deep_check_returns_empty_without_loading_a_model(client: TestClient) -> None:
    response = client.post("/check?deep=true", json={"text": " \t\n\u2003"})
    assert response.status_code == 200
    assert response.json()["issues"] == []
    assert response.json()["stats"]["word_count"] == 0


def test_desktop_token_and_persisted_pause(tmp_path: Path) -> None:
    settings = Settings(_env_file=None, database_path=tmp_path / "avid.sqlite3", languagetool_enabled=False,
                        symspell_enabled=False, api_token="test-desktop-token", api_paused=True)
    headers = {"Authorization": "Bearer test-desktop-token"}
    with TestClient(create_app(settings), base_url="http://localhost") as session:
        assert session.get("/health").status_code == 401
        assert session.get("/health", headers=headers).status_code == 200
        assert session.post("/check", headers=headers, json={"text": ""}).status_code == 503
        assert session.post("/control/pause", json={"paused": False}).status_code == 401
        assert session.post("/control/pause", headers=headers, json={"paused": False}).json() == {"paused": False}
        assert session.post("/check", headers=headers, json={"text": ""}).status_code == 200


@pytest.mark.parametrize("path", ["/check", "/tone", "/rewrite"])
def test_unpaired_surrogate_is_a_private_validation_error(client: TestClient, path: str) -> None:
    payload = json.dumps({"text": "AvidPrivateMarker\ud800", "mode": "fix"})
    response = client.post(path, content=payload, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert "AvidPrivateMarker" not in response.text


def test_cross_site_simple_request_cannot_mutate_dictionary(client: TestClient) -> None:
    path = "/dictionary"
    word = {"word": "AvidBoundary"}
    response = client.post(path, content=json.dumps(word), headers={"Origin": "https://untrusted.invalid"})
    assert response.status_code == 403
    assert client.get(path).json() == {"words": []}
    assert client.post(path, json=word, headers={"Origin": "http://localhost:5173"}).status_code == 204
    assert client.get(path).json() == {"words": [word["word"]]}


def test_rejects_an_external_word_origin() -> None:
    with pytest.raises(ValidationError, match="loopback"):
        Settings(word_addin_origin="https://external.invalid")
