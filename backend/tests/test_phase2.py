from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.schemas import TOKEN
from app.services import gec
from app.services.readability import Sentence, readability, split_sentences
from app.services.style import sentence_issues


def test_style_phrase_repetition_and_sentence_length() -> None:
    text = "😀 In order to write write well, " + "one two " * 13 + "end."
    issues = sentence_issues(text, Sentence(0, len(text)))
    by_rule = {issue.rule_id: issue for issue in issues}
    phrase = by_rule["STYLE_WORDY_PHRASE"]
    assert text[phrase.start:phrase.end] == "In order to"
    assert phrase.suggestions == ["To"]
    repeated = by_rule["STYLE_REPEATED_WORD"]
    assert text[repeated.start:repeated.end] == " write"
    assert repeated.suggestions == [""]
    assert "STYLE_LONG_SENTENCE" in by_rule


def test_readability_and_sentence_offsets() -> None:
    text = "  A cat sat.\r\n\r\n We ran. 😀 "
    spans = split_sentences(text)
    assert [text[span.start:span.end] for span in spans] == ["A cat sat.", "We ran.", "😀"]
    result = readability(text, TOKEN.findall(text), spans)
    assert result.sentence_count == 2
    assert result.word_count == 5
    assert result.average_sentence_length == 2.5
    assert result.reading_time_minutes == pytest.approx(0.021)
    assert result.flesch_reading_ease == pytest.approx(119.7)
    assert result.flesch_kincaid_grade == pytest.approx(-2.81)


@pytest.mark.parametrize(("original", "corrected"), [
    ("He go home.", "He goes home."),
    ("I saw the the moon.", "I saw the moon."),
    ("The cat are ready.", "The cat is ready."),
])
def test_grammar_diff_can_be_applied(original: str, corrected: str) -> None:
    prefix = "😀 "
    document = prefix + original
    edits = gec.corrections(original, corrected, len(prefix))
    assert edits
    for edit in reversed(edits):
        document = document[:edit.start] + edit.suggestions[0] + document[edit.end:]
    assert document == prefix + corrected


def test_deep_check_loads_once_and_uses_original_offsets(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    loads: list[Path] = []
    predictions: list[list[str]] = []

    def load(path: Path, device: gec.Device, prefix: str) -> gec.Predict:
        loads.append(path)
        assert device == "cpu"
        assert prefix == "grammar: "

        def predict(sentences: list[str]) -> list[str | None]:
            predictions.append(sentences)
            return [sentence.replace("go home", "goes home") for sentence in sentences]

        return predict

    monkeypatch.setattr(gec, "load_predictor", load)
    config = Settings(
        _env_file=None,
        database_path=tmp_path / "dictionary.sqlite3",
        languagetool_enabled=False, symspell_enabled=False, style_enabled=False,
        gec_enabled=True, gec_model_path=tmp_path / "model", gec_device="cpu",
    )
    text = "First sentence.\n\n😀 He go home."
    with TestClient(create_app(config), base_url="http://localhost") as client:
        shallow = client.post("/check", json={"text": text})
        assert shallow.json()["issues"] == []
        assert shallow.json()["stats"]["sentence_count"] == 2
        assert not loads
        for _ in range(2):
            deep = client.post("/check?deep=true", json={"text": text})
            assert deep.status_code == 200
            issue = deep.json()["issues"][0]
            assert issue["rule_id"] == "T5_GRAMMAR"
            assert text[issue["start"]:issue["end"]] == "go"
            assert issue["suggestions"] == ["goes"]
    assert loads == [tmp_path / "model"]
    assert predictions == [["First sentence.", "😀 He go home."]] * 2


def test_missing_model_returns_actionable_error(tmp_path: Path) -> None:
    config = Settings(
        _env_file=None,
        database_path=tmp_path / "dictionary.sqlite3", gec_model_path=tmp_path / "missing",
        languagetool_enabled=False, symspell_enabled=False, style_enabled=False, gec_enabled=True,
    )
    with TestClient(create_app(config), base_url="http://localhost") as client:
        response = client.post("/check?deep=true", json={"text": "A sentence."})
        assert response.status_code == 503
        assert "local grammar model" in response.json()["detail"]
