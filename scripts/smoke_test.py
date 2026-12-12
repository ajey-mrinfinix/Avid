"""Verify a running Avid backend with synthetic text over loopback."""

import argparse
import json
import math
import sys
from pathlib import Path
from statistics import median
from time import perf_counter
from typing import get_args
from uuid import uuid4

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from pydantic import AnyHttpUrl

from app.config import loopback_url
from app.schemas import (
    CheckResponse,
    DictionaryResponse,
    ErrorResponse,
    HealthResponse,
    RewriteMode,
    RewriteResponse,
    ToneResponse,
)

FIRST = "She dont likes the the apple, its very unique."
SECOND = "The report was written by me and it was being reviewed by the team in order to make a decision."
UNICODE = "A café opens at noon. 😀 The memebers are here."
LONG = "The team reviewed its planning notes.\n\n" * 332 + "😀 Memebers came early today. She dont agree either."
PERF_TEXT = ("The editor checked the overnight notes. Everyone agreed that the final draft was clear and ready to "
             "share with the rest of the team. The coordinator saved a copy of the report in the shared folder. ")
PERF_TEXT = " ".join((PERF_TEXT.split() * 20)[:500])


def check(client: httpx.Client, text: str, *, deep: bool = False) -> CheckResponse:
    response = client.post("/check", params={"deep": str(deep).lower()}, json={"text": text, "language": "en-US"})
    response.raise_for_status()
    result = CheckResponse.model_validate_json(response.content)
    assert result.stats.character_count == len(text)
    assert all(0 <= item.start <= item.end <= len(text) for item in result.issues)
    assert [(item.start, item.end) for item in result.issues] == sorted((item.start, item.end) for item in result.issues)
    return result


def proofread(client: httpx.Client) -> None:
    for text, expected in ((FIRST, ("dont", "the the")), (SECOND, ("in order to",)),
                           (UNICODE, ("memebers",)), (LONG, ("Memebers", "dont"))):
        result = check(client, text)
        for fragment in expected:
            assert any(item.suggestions and fragment.casefold() in text[item.start:item.end].casefold()
                       for item in result.issues), (fragment, [(text[i.start:i.end], i.suggestions) for i in result.issues])
        if text == LONG:
            assert result.stats.word_count == 2000
        print(f"Proofreading {len(text)} code points and {result.stats.word_count} words: {len(result.issues)} issues", flush=True)
    assert check(client, "").stats.word_count == 0
    assert not check(client, " \t\n").issues
    assert check(client, "The AvidVerificationPrivateCanary arrived safely yesterday.").stats.word_count == 5
    print("Empty and whitespace-only input passed.", flush=True)


def dictionary(client: httpx.Client) -> None:
    word = "Avid" + uuid4().hex[:12].translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))
    for path, stored in (("/dictionary", word), ("/dictionary/names", word.title())):
        dictionary_entry(client, path, stored)


def dictionary_entry(client: httpx.Client, path: str, stored: str) -> None:
    def words() -> list[str]:
        response = client.get(path)
        response.raise_for_status()
        return DictionaryResponse.model_validate_json(response.content).words

    initial = words()
    text = f"I met {stored} yesterday."

    def flagged() -> bool:
        return any(item.type == "spelling" and text[item.start:item.end] == stored for item in check(client, text).issues)

    assert flagged(), f"The test spelling was not flagged before adding it to {path}"
    assert stored not in initial
    try:
        assert client.post(path, json={"word": stored}).status_code == 204
        assert client.post(path, json={"word": stored}).status_code == 204
        assert len(words()) == len(initial) + 1
        assert not flagged()
    finally:
        assert client.request("DELETE", path, json={"word": stored}).status_code == 204
    assert words() == initial
    assert flagged()
    print(f"{path}: create, read, idempotent add, suppression and delete passed.", flush=True)


def models(client: httpx.Client) -> None:
    result = check(client, "They is playing outside. The dogs walks fast.", deep=True)
    assert result.issues and all(item.suggestions for item in result.issues)
    print("Deep grammar returned valid corrections.", flush=True)
    text = "😀 I am delighted that we won! The rest is background."
    response = client.post("/tone", json={"text": text, "selection": {"start": 2, "end": text.index(" The rest")}, "top_k": 3})
    response.raise_for_status()
    scores = ToneResponse.model_validate_json(response.content).tones
    assert len(scores) == 3 and scores[0].label == "joy"
    assert [item.confidence for item in scores] == sorted((item.confidence for item in scores), reverse=True)
    print("Tone selection returned joy and valid scores.", flush=True)


def rewrites(client: httpx.Client) -> None:
    source = "Please send the draft tomorrow so we can review it at our meeting."
    for mode in get_args(RewriteMode):
        response = client.post("/rewrite", json={"mode": mode, "text": source if mode != "fix" else "The cat are asleep."})
        response.raise_for_status()
        variants = RewriteResponse.model_validate_json(response.content).variants
        assert all(item.strip() and any(char.isalpha() for char in item) for item in variants)
        print(f"Rewrite {mode}: {len(variants)} complete versions", flush=True)
    with client.stream("POST", "/rewrite", json={"mode": "fix", "text": "The cat are asleep.", "stream": True}) as response:
        response.raise_for_status()
        event = ""
        completed = 0
        done = False
        for line in response.iter_lines():
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
                assert event != "error", data
                if event == "variant":
                    assert data["text"].strip()
                    completed += 1
                elif event == "done":
                    assert completed == data["count"] > 0
                    done = True
        assert done
    print("Rewrite SSE delivered completed versions and a terminal event.", flush=True)


def offline(client: httpx.Client) -> None:
    for stream in (False, True):
        response = client.post("/rewrite", json={"mode": "fix", "text": "The cat are asleep.", "stream": stream})
        assert response.status_code == 503, response.status_code
        assert "Ollama" in ErrorResponse.model_validate_json(response.content).detail
    assert check(client, UNICODE).issues
    print("Stopped Ollama returns HTTP 503 for both rewrite modes. Proofreading stays available.", flush=True)


def cors(client: httpx.Client) -> None:
    for origin, expected in (("http://127.0.0.1:5173", 200), ("chrome-extension://" + "a" * 32, 200),
                             ("https://attacker.invalid", 400), ("http://localhost.attacker.invalid", 400)):
        response = client.options("/check", headers={"Origin": origin, "Access-Control-Request-Method": "POST",
                                                     "Access-Control-Request-Headers": "content-type"})
        assert response.status_code == expected
        assert response.headers.get("access-control-allow-origin") == (origin if expected == 200 else None)
    assert client.post("/check", content=json.dumps({"text": "AvidBoundary"}),
                       headers={"Origin": "https://attacker.invalid"}).status_code == 403
    print("CORS allows the local web editor and extension and rejects external origins.", flush=True)


def performance(client: httpx.Client) -> None:
    for _ in range(3):
        assert check(client, PERF_TEXT).stats.word_count == 500
    timings = []
    for _ in range(20):
        started = perf_counter()
        assert check(client, PERF_TEXT).stats.word_count == 500
        timings.append(1000 * (perf_counter() - started))
    p95 = sorted(timings)[math.ceil(0.95 * len(timings)) - 1]
    print(json.dumps({"words": 500, "samples": 20, "p50_ms": round(median(timings), 2), "p95_ms": round(p95, 2),
                      "measurements_ms": [round(item, 2) for item in timings]}), flush=True)
    assert p95 < 300, f"p95 {p95:.2f} ms exceeded the 300 ms target"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--only", choices=("checks", "models", "rewrites", "offline", "performance"))
    args = parser.parse_args()
    api = str(loopback_url(AnyHttpUrl(args.api), "Smoke test"))
    with httpx.Client(base_url=api, trust_env=False, follow_redirects=False, timeout=600) as client:
        health = client.get("/health", timeout=5)
        health.raise_for_status()
        assert HealthResponse.model_validate_json(health.content).status == "ok"
        if args.only in (None, "checks"):
            proofread(client)
            dictionary(client)
            cors(client)
        if args.only in (None, "models"):
            models(client)
        if args.only in (None, "rewrites"):
            rewrites(client)
        if args.only == "offline":
            offline(client)
        if args.only == "performance":
            performance(client)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
