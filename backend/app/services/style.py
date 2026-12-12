import re
from dataclasses import dataclass
from itertools import pairwise
from threading import Lock
from typing import TYPE_CHECKING

from ..schemas import TOKEN, Issue, make_issue, normalize_word
from .grammar import grammar_issues
from .languagetool import chunks
from .readability import Sentence, append_sentence

if TYPE_CHECKING:
    from spacy.language import Language
    from spacy.tokens import Span


PHRASES = {
    "at this point in time": "now",
    "due to the fact that": "because",
    "in order to": "to",
    "in the event that": "if",
    "a large number of": "many",
    "for the purpose of": "for",
    "has the ability to": "can",
    "make an attempt to": "try to",
}
WORDY = re.compile(
    r"(?<!\w)(?:" + "|".join(re.escape(phrase).replace(r"\ ", r"[ \t]+") for phrase in PHRASES) + r")(?!\w)",
    re.IGNORECASE,
)
WEAK_ADVERBS = frozenset({"actually", "basically", "extremely", "really", "simply", "very"})
PASSIVE = frozenset({"auxpass", "aux:pass"})


class StyleUnavailable(Exception):
    pass


@dataclass
class StyleResult:
    sentences: list[Sentence]
    issues: list[Issue]


def style_issue(start: int, end: int, rule: str, message: str, suggestion: str | None = None) -> Issue:
    return make_issue(
        start, end, "style", message, [] if suggestion is None else [suggestion], rule, "info",
    )


def sentence_issues(text: str, sentence: Sentence) -> list[Issue]:
    result: list[Issue] = []
    words = list(TOKEN.finditer(text, sentence.start, sentence.end))
    if len(words) > 30:
        result.append(style_issue(
            sentence.start, sentence.end, "STYLE_LONG_SENTENCE",
            "This sentence contains more than 30 words. Consider splitting it.",
        ))
    for first, second in pairwise(words):
        if (
            normalize_word(first.group()) == normalize_word(second.group())
            and text[first.end():second.start()].isspace()
        ):
            result.append(style_issue(
                first.end(), second.end(), "STYLE_REPEATED_WORD", "Remove the repeated word.", "",
            ))
    for phrase in WORDY.finditer(text, sentence.start, sentence.end):
        original = phrase.group()
        replacement = PHRASES[" ".join(original.lower().split())]
        if original.isupper():
            replacement = replacement.upper()
        elif original[0].isupper():
            replacement = replacement.capitalize()
        result.append(style_issue(
            phrase.start(), phrase.end(), "STYLE_WORDY_PHRASE", "Consider a shorter phrase.", replacement,
        ))
    return result


def syntax_issues(sentence: "Span", offset: int) -> list[Issue]:
    results: list[Issue] = []
    for token in sentence:
        if token.dep_ in PASSIVE:
            start = min(token.idx, token.head.idx)
            end = max(token.idx + len(token), token.head.idx + len(token.head))
            results.append(style_issue(
                offset + start, offset + end, "STYLE_PASSIVE_VOICE", "Consider using the active voice.",
            ))
        if token.pos_ == "ADV" and token.lower_ in WEAK_ADVERBS:
            results.append(style_issue(
                offset + token.idx, offset + token.idx + len(token), "STYLE_WEAK_ADVERB",
                "Consider removing this adverb or using a stronger word.",
            ))
    return results


class Style:
    def __init__(self, model_name: str) -> None:
        self.model_name = model_name
        self._model: Language | None = None
        self._lock = Lock()

    def check(self, text: str) -> StyleResult:
        sentences: list[Sentence] = []
        issues: list[Issue] = []
        with self._lock:
            if self._model is None:
                try:
                    import spacy

                    self._model = spacy.load(self.model_name, disable=["ner"])
                    if "parser" not in self._model.pipe_names:
                        self._model = None
                        raise StyleUnavailable
                except (ImportError, OSError, ValueError):
                    raise StyleUnavailable from None
            portions = list(chunks(text))
            docs = self._model.pipe((chunk for _, chunk in portions), batch_size=4)
            for (offset, _), doc in zip(portions, docs, strict=True):
                for span in doc.sents:
                    append_sentence(sentences, text, offset + span.start_char, offset + span.end_char)
                    issues.extend(syntax_issues(span, offset))
                    issues.extend(grammar_issues(span, offset))
        for sentence in sentences:
            issues.extend(sentence_issues(text, sentence))
        return StyleResult(sentences=sentences, issues=issues)
