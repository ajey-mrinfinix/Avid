import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app
from app.schemas import ToneScore
from app.services import tone


def local_settings(path: Path, **kwargs: bool) -> Settings:
    return Settings(
        _env_file=None, database_path=path / "dictionary.sqlite3",
        languagetool_enabled=False, symspell_enabled=False, **kwargs,
    )


def test_tone_selection_unicode_ranking_and_lazy_load(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    loads: list[Path] = []
    selections: list[str] = []

    def load(path: Path) -> tone.Predict:
        loads.append(path)

        def predict(text: str) -> list[ToneScore]:
            selections.append(text)
            return [
                ToneScore(label="sadness", confidence=0.1),
                ToneScore(label="joy", confidence=0.7),
                ToneScore(label="surprise", confidence=0.2),
            ]

        return predict

    monkeypatch.setattr(tone, "load_predictor", load)
    source = "😀 Feeling delighted today."
    config = local_settings(tmp_path, tone_enabled=True)
    with TestClient(create_app(config), base_url="http://localhost") as client:
        assert not loads
        payload = {"text": source, "selection": {"start": 2, "end": 19}, "top_k": 2}
        for _ in range(2):
            response = client.post("/tone", json=payload)
            assert response.status_code == 200
            assert response.json() == {"tones": [
                {"label": "joy", "confidence": 0.7}, {"label": "surprise", "confidence": 0.2},
            ]}
        assert client.post("/tone", json={"text": source, "selection": {"start": 2, "end": 29}}).status_code == 422
        assert client.post("/tone", json={"text": "  "}).status_code == 422
    assert loads == [config.tone_model_path]
    assert selections == ["Feeling delighted", "Feeling delighted"]


def test_local_tone_missing_file_returns_503(tmp_path: Path) -> None:
    config = local_settings(tmp_path, tone_enabled=True).model_copy(
        update={"tone_model_path": tmp_path / "missing"},
    )
    with TestClient(create_app(config), base_url="http://localhost") as client:
        response = client.post("/tone", json={"text": "I am delighted."})
        assert response.status_code == 503
        assert "AVID_TONE_MODEL_PATH" in response.json()["detail"]


def test_rewrite_json_and_sse_return_three_variants(tmp_path: Path) -> None:
    generated: list[dict[str, object]] = []

    def ollama(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "127.0.0.1"
        payload = json.loads(request.content)
        if request.url.path == "/api/show":
            assert list(payload) == ["model"]
            return httpx.Response(200, json={"model_info": {"general.architecture": "qwen2"}})
        assert request.url.path == "/api/generate"
        assert payload["prompt"] == "Please send the draft. 😀"
        assert "Preserve its meaning" in payload["system"]
        generated.append(payload)
        index = payload["options"]["seed"] - 40
        version = f"Draft version {index}. 😀"
        if payload["stream"]:
            lines = [
                {"response": version[:5], "done": False},
                {"response": version[5:], "done": False},
                {"done": True},
            ]
            return httpx.Response(200, text="\n".join(json.dumps(line) for line in lines))
        return httpx.Response(200, json={"response": version, "done": True})

    config = local_settings(tmp_path, rewrite_enabled=True)
    app = create_app(config, ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        payload = {"text": "Please send the draft. 😀", "mode": "formal"}
        expected = [f"Draft version {index}. 😀" for index in range(1, 4)]
        result = client.post("/rewrite", json=payload)
        assert result.json() == {"variants": expected}
        assert result.headers["content-type"] == "application/json; charset=utf-8"

        result = client.post("/rewrite", json={**payload, "stream": True})
        assert result.headers["content-type"].startswith("text/event-stream")
        frames = [block.splitlines() for block in result.text.strip().split("\n\n")]
        assert [frame[0] for frame in frames] == ["event: token", "event: token", "event: variant"] * 3 + ["event: done"]
        variants = [json.loads(line[1][6:]) for line in frames if line[0] == "event: variant"]
        assert variants == [{"index": index, "text": text} for index, text in enumerate(expected)]
        assert client.post("/rewrite", json={**payload, "mode": "invalid"}).status_code == 422
        assert client.post("/rewrite", json={**payload, "text": "😀" * 701}).status_code == 422
        assert len({payload["system"] for payload in generated}) == 3
    assert len(generated) == 6


@pytest.mark.parametrize("stream", [False, True])
def test_quick_rewrite_runs_one_generation(tmp_path: Path, stream: bool) -> None:
    generated: list[int] = []

    def ollama(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"model_info": {"general.architecture": "qwen2"}})
        payload = json.loads(request.content)
        generated.append(payload["options"]["seed"])
        complete = {"response": "The cat is asleep.", "done": True}
        return httpx.Response(200, json=complete)

    config = local_settings(tmp_path, rewrite_enabled=True)
    app = create_app(config, ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        payload = {"text": "The cat are asleep.", "mode": "fix", "variants": 1, "stream": stream}
        response = client.post("/rewrite", json=payload)
        assert response.status_code == 200
        if stream:
            assert response.text.count("event: variant\n") == 1
            assert 'event: done\ndata: {"count": 1}' in response.text
        else:
            assert response.json() == {"variants": ["The cat is asleep."]}
        assert client.post("/rewrite", json={**payload, "variants": 4}).status_code == 422
    assert generated == [41]


@pytest.mark.parametrize(("condition", "detail"), [
    ("unavailable", "Start the local Ollama server"),
    ("not_installed", "ollama pull"),
    ("remote", "Cloud models are disabled"),
])
def test_rewrite_preflight_rejects_unavailable_or_remote_models(
    tmp_path: Path, condition: str, detail: str,
) -> None:
    def ollama(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/show"
        assert b"private draft" not in request.content
        if condition == "unavailable":
            raise httpx.ConnectError("offline", request=request)
        if condition == "not_installed":
            return httpx.Response(404, json={"error": "model not found"})
        return httpx.Response(200, json={
            "remote_host": "https://ollama.com", "remote_model": "qwen", "model_info": None,
        })

    config = local_settings(tmp_path, rewrite_enabled=True)
    app = create_app(config, ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post("/rewrite", json={"text": "private draft", "mode": "fix", "stream": True})
        assert response.status_code == 503
        assert detail in response.json()["detail"]


def test_stream_sends_terminal_error_when_ollama_disconnects(tmp_path: Path) -> None:
    def ollama(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"model_info": {"general.architecture": "qwen2"}})
        return httpx.Response(200, text='{"response": "partial", "done": false}\n')

    config = local_settings(tmp_path, rewrite_enabled=True)
    app = create_app(config, ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post("/rewrite", json={"text": "A draft.", "mode": "fix", "stream": True})
        assert response.status_code == 200
        assert "event: token" in response.text
        assert "event: error" in response.text
        assert "event: done" not in response.text


@pytest.mark.parametrize("recoverable", [True, False])
def test_stream_recovers_or_skips_an_interrupted_second_variant(
    tmp_path: Path, recoverable: bool,
) -> None:
    generated: list[int] = []

    def ollama(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"model_info": {"general.architecture": "qwen2"}})
        options = json.loads(request.content)["options"]
        seed = options["seed"]
        generated.append(seed)
        if seed == 42:
            chunks = [{"response": "Partial second", "done": False},
                      {"done": True, "done_reason": "length"}]
        elif seed == 59:
            assert options["num_predict"] > 1024
            chunks = [{"response": "Recovered second", "done": recoverable}]
        else:
            chunks = [{"response": f"Completed {seed}", "done": True}]
        return httpx.Response(200, text="\n".join(json.dumps(chunk) for chunk in chunks))

    app = create_app(local_settings(tmp_path, rewrite_enabled=True), ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post("/rewrite", json={"text": "A draft.", "mode": "formal", "stream": True})
        assert response.status_code == 200
        frames = [frame.splitlines() for frame in response.text.strip().split("\n\n")]
        versions = [json.loads(lines[1][6:]) for lines in frames if lines[0] == "event: variant"]
        assert [item["text"] for item in versions] == (
            ["Completed 41", "Recovered second", "Completed 43"] if recoverable else ["Completed 41", "Completed 43"]
        )
        assert "event: reset" in response.text
        assert ("event: variant_error" in response.text) is not recoverable
        assert frames[-1] == ["event: done", f'data: {{"count": {3 if recoverable else 2}}}']
    assert generated == [41, 42, 59, 43]


def test_json_retries_duplicate_variant(tmp_path: Path) -> None:
    def ollama(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/show":
            return httpx.Response(200, json={"model_info": {"general.architecture": "qwen2"}})
        payload = json.loads(request.content)
        seed = payload["options"]["seed"]
        if seed == 59:
            assert "previous openings" in payload["system"]
        return httpx.Response(200, json={
            "response": {41: "First.", 42: "First.", 59: "Second.", 43: "Third."}[seed],
            "done": True,
        })

    app = create_app(local_settings(tmp_path, rewrite_enabled=True), ollama_transport=httpx.MockTransport(ollama))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post("/rewrite", json={"text": "A draft.", "mode": "formal"})
        assert response.json() == {"variants": ["First.", "Second.", "Third."]}


@pytest.mark.parametrize(("field", "value"), [
    ("ollama_url", "https://example.com"),
    ("ollama_url", "http://localhost.evil.test:11434"),
    ("ollama_model", "qwen:cloud"),
])
def test_settings_require_local_ollama(field: str, value: str) -> None:
    with pytest.raises(ValidationError):
        Settings.model_validate({field: value})
