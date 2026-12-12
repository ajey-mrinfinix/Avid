from pathlib import Path

import pytest

from app.config import Settings
from app.services.style import Style


def test_detects_contextual_grammar_in_past_narrative(tmp_path: Path) -> None:
    pytest.importorskip("spacy")
    pytest.importorskip("en_core_web_sm")
    text = (
        "last saturday morning me and my brother decide to go to the park for a walk. "
        "their was lots of people there, playing soccer and eating ice cream. "
        "i seen a small dog chasing it's tail near the fountain, it look so funny! "
        "we stayed for like two hour's before the sky get dark and start raining heavily."
    )
    model = Settings(_env_file=None, database_path=tmp_path / "qa.sqlite3").spacy_model
    engine = Style(model)
    result = engine.check(text)
    corrected = {
        text[issue.start:issue.end]: issue.suggestions[0]
        for issue in result.issues if issue.type == "grammar"
    }
    assert corrected == {
        "me and my brother": "my brother and I", "decide": "decided", "was": "were",
        ", it": ". It", "look": "looked", "get": "got", "start": "started",
    }

    grammatical = (
        "Last Saturday morning my brother and I went to the park. "
        "There was lots of water in the fountain. After I went home, I slept."
    )
    assert not [item for item in engine.check(grammatical).issues if item.type == "grammar"]
