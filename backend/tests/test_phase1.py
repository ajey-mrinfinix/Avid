from collections.abc import Iterator
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app
from app.schemas import Issue, IssueType, make_issue
from app.services.languagetool import CHUNK_SIZE, chunks
from app.services.merger import merge


def issue(start: int, end: int, kind: IssueType, suggestion: str) -> Issue:
    return make_issue(start, end, kind, kind, [suggestion], kind, "warning")


def test_merge_priorities_duplicates_and_insertions() -> None:
    spelling = issue(3, 6, "spelling", "one")
    result = merge([
        issue(1, 7, "grammar", "phrase"),
        issue(3, 6, "style", "style"),
        spelling,
        issue(3, 6, "spelling", "two"),
        issue(4, 4, "punctuation", ","),
        issue(6, 6, "punctuation", "."),
        issue(7, 9, "style", "style"),
    ])
    assert [(value.start, value.end, value.type) for value in result] == [
        (3, 6, "spelling"), (6, 6, "punctuation"), (7, 9, "style"),
    ]
    assert result[0].id == spelling.id
    assert result[0].suggestions == ["one", "two"]


def test_chunk_boundaries_preserve_text() -> None:
    text = "x " * 1400 + "\r\n\r\n" + "😀" * 4500 + " a"
    parts = list(chunks(text))
    assert parts[1][0] == 2804
    assert all(len(chunk) <= CHUNK_SIZE for _, chunk in parts)
    assert all(text[start:start + len(chunk)] == chunk for start, chunk in parts)
    assert "".join(chunk for _, chunk in parts) == text


@pytest.fixture(scope="module")
def spelling_client(tmp_path_factory: pytest.TempPathFactory) -> Iterator[TestClient]:
    config = Settings(
        _env_file=None,
        database_path=tmp_path_factory.mktemp("data") / "avid.sqlite3",
        languagetool_enabled=False,
    )
    with TestClient(create_app(config), base_url="http://localhost") as client:
        yield client


def test_symspell_and_dictionary_crud(spelling_client: TestClient) -> None:
    client = spelling_client
    payload = {"text": "😀 Memebers arrived."}
    response = client.post("/check", json=payload)
    assert response.status_code == 200
    result = response.json()
    assert result["stats"]["word_count"] == 2
    assert result["stats"]["character_count"] == len(payload["text"])
    issue = result["issues"][0]
    assert issue["rule_id"] == "SYMSPELL"
    assert payload["text"][issue["start"]:issue["end"]] == "Memebers"
    assert "Members" in issue["suggestions"]

    assert client.post("/dictionary", json={"word": "Memebers"}).status_code == 204
    assert client.post("/dictionary", json={"word": "memebers"}).status_code == 204
    assert client.get("/dictionary").json() == {"words": ["Memebers"]}
    assert client.post("/check", json=payload).json()["issues"] == []
    assert client.request("DELETE", "/dictionary", json={"word": "MEMEBERS"}).status_code == 204
    assert client.get("/dictionary").json() == {"words": []}
    assert client.post("/check", json=payload).json()["issues"]


def test_symspell_recognizes_both_neighborhood_spellings(spelling_client: TestClient) -> None:
    result = spelling_client.post("/check", json={
        "text": "Neighborhood and neighbourhood. Neighboring and neighbouring neighborhoods and neighbourhoods.",
    })
    assert result.status_code == 200
    assert result.json()["issues"] == []


def test_name_exception_is_exact_and_keeps_grammar_checks(tmp_path: Path) -> None:
    source = "Memebers arrived. memebers arrived. Memebres arrived."

    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v2/check"
        matches = []
        for word in ("Memebers", "memebers", "Memebres"):
            matches.append({
                "offset": source.index(word), "length": len(word), "message": "Possible spelling issue.",
                "rule": {"id": "TEST_SPELLING", "issueType": "misspelling"},
            })
        matches.append({
            "offset": 0, "length": len("Memebers"), "message": "Check grammar here.",
            "rule": {"id": "TEST_GRAMMAR", "issueType": "grammar"},
        })
        return httpx.Response(200, json={"matches": matches})

    settings = Settings(_env_file=None, database_path=tmp_path / "avid.sqlite3")
    app = create_app(settings, transport=httpx.MockTransport(upstream))
    with TestClient(app, base_url="http://localhost") as client:
        result = client.post("/check", json={"text": source}).json()["issues"]
        assert [item["type"] for item in result] == ["spelling", "spelling", "spelling"]
        assert client.post("/dictionary/names", json={"word": "Memebers"}).status_code == 204
        assert client.get("/dictionary").json() == {"words": []}
        assert client.get("/dictionary/names").json() == {"words": ["Memebers"]}
        result = client.post("/check", json={"text": source}).json()["issues"]
        assert [(source[item["start"]:item["end"]], item["type"]) for item in result] == [
            ("Memebers", "grammar"), ("memebers", "spelling"), ("Memebres", "spelling"),
        ]
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/dictionary/names").json() == {"words": ["Memebers"]}
        assert client.request("DELETE", "/dictionary/names", json={"word": "memebers"}).status_code == 204
        assert client.get("/dictionary/names").json() == {"words": ["Memebers"]}
        assert client.request("DELETE", "/dictionary/names", json={"word": "Memebers"}).status_code == 204
        assert client.get("/dictionary/names").json() == {"words": []}


def test_input_validation_health_and_cors(spelling_client: TestClient) -> None:
    client = spelling_client
    assert client.get("/health").json() == {
        "status": "ok", "languagetool": "disabled", "symspell": "ready", "dictionary": "ready",
    }
    assert client.post("/check", json={"text": ""}).json() == {
        "issues": [], "stats": {
            "word_count": 0, "character_count": 0, "sentence_count": 0, "reading_time_minutes": 0.0,
            "average_sentence_length": None, "flesch_reading_ease": None, "flesch_kincaid_grade": None,
        },
    }
    invalid = client.post("/check", json={"text": "private", "language": "private"})
    assert invalid.status_code == 422
    assert "private" not in invalid.text
    assert client.post("/check", json={"text": "x" * 100_001}).status_code == 422
    assert client.post("/dictionary", json={"word": "two words"}).status_code == 422
    assert client.get("/health", headers={"Host": "malicious.example"}).status_code == 400
    for origin in ("http://localhost:5173", "chrome-extension://" + "a" * 32, "https://localhost:3000"):
        preflight = client.options("/check", headers={
            "Origin": origin, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        })
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == origin
    assert "access-control-allow-origin" not in client.get(
        "/health", headers={"Origin": "http://localhost.example"},
    ).headers


def test_languagetool_offsets_long_text_and_custom_dictionary(tmp_path: Path) -> None:
    sent: list[str] = []

    def upstream(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "127.0.0.1"
        if request.url.path == "/v2/languages":
            return httpx.Response(200, json=[])
        assert request.url.path == "/v2/check"
        form = parse_qs(request.content.decode())
        assert form["language"] == ["en-GB"]
        chunk = form["text"][0]
        sent.append(chunk)
        matches = []
        if "neologismx" in chunk:
            before, _, _ = chunk.partition("neologismx")
            matches.append({
                "offset": len(before.encode("utf-16-le")) // 2,
                "length": len("neologismx"),
                "message": "Unknown spelling ‘neologismx’.",
                "rule": {"id": "TEST_SPELL", "issueType": "misspelling"},
                "replacements": [{"value": "neologism"}],
            })
        return httpx.Response(200, json={"matches": matches})

    config = Settings(_env_file=None, database_path=tmp_path / "avid.sqlite3", symspell_enabled=False)
    app = create_app(config, transport=httpx.MockTransport(upstream))
    text = "word " * 900 + "\n\n😀 neologismx."
    payload = {"text": text, "language": "en-IN"}
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/health").json()["languagetool"] == "ready"
        response = client.post("/check", json=payload)
        assert response.status_code == 200
        assert response.headers["content-type"] == "application/json; charset=utf-8"
        result = response.json()["issues"][0]
        assert result["message"] == "Unknown spelling ‘neologismx’."
        assert result["start"] == text.index("neologismx")
        assert text[result["start"]:result["end"]] == "neologismx"
        assert len(sent) > 1
        assert "".join(sent) == text
        assert client.post("/dictionary", json={"word": "NEOLOGISMX"}).status_code == 204
        assert client.post("/check", json=payload).json()["issues"] == []
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/dictionary").json() == {"words": ["NEOLOGISMX"]}


def test_languagetool_failure_does_not_follow_redirects(tmp_path: Path) -> None:
    def redirect(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "127.0.0.1"
        return httpx.Response(302, headers={"Location": "https://example.org/"})

    config = Settings(_env_file=None, database_path=tmp_path / "avid.sqlite3", symspell_enabled=False)
    app = create_app(config, transport=httpx.MockTransport(redirect))
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/health").json()["status"] == "degraded"
        assert client.post("/check", json={"text": "Example"}).status_code == 503
        assert client.post("/check", json={"text": " "}).status_code == 200


@pytest.mark.parametrize("url", [
    "https://example.org", "http://127.0.0.1.example.org",
    "http://user@localhost:8081", "http://localhost:8081/check",
])
def test_only_loopback_languagetool_urls(url: str) -> None:
    with pytest.raises(ValidationError):
        Settings.model_validate({"languagetool_url": url})
