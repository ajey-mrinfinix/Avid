import re
from collections.abc import Sequence
from dataclasses import dataclass

from ..schemas import TOKEN, CheckStats

BREAKS = re.compile(r"""[.!?]+["'”’)]*(?=\s|$)|\r?\n[ \t]*\r?\n""")
VOWELS = re.compile(r"[aeiouy]+")
WORDS_PER_MINUTE = 238


@dataclass(frozen=True)
class Sentence:
    start: int
    end: int


def split_sentences(text: str) -> list[Sentence]:
    result: list[Sentence] = []
    start = 0
    for boundary in BREAKS.finditer(text):
        end = boundary.end()
        append_sentence(result, text, start, end)
        start = end
    append_sentence(result, text, start, len(text))
    return result


def append_sentence(result: list[Sentence], text: str, start: int, end: int) -> None:
    raw = text[start:end]
    trimmed = raw.strip()
    if trimmed:
        offset = start + len(raw) - len(raw.lstrip())
        result.append(Sentence(offset, offset + len(trimmed)))


def syllables(word: str) -> int:
    word = word.lower()
    groups = len(VOWELS.findall(word))
    if word.endswith("e") and not re.search(r"[^aeiouy]le$", word):
        groups -= 1
    return max(1, groups)


def readability(text: str, words: Sequence[str], sentences: Sequence[Sentence]) -> CheckStats:
    word_count = len(words)
    sentence_count = sum(TOKEN.search(text, span.start, span.end) is not None for span in sentences)
    stats = CheckStats(
        word_count=word_count, character_count=len(text), sentence_count=sentence_count,
        reading_time_minutes=round(word_count / WORDS_PER_MINUTE, 3),
    )
    if sentence_count and word_count:
        words_per_sentence = word_count / sentence_count
        syllables_per_word = sum(map(syllables, words)) / word_count
        stats.average_sentence_length = round(words_per_sentence, 2)
        stats.flesch_reading_ease = round(206.835 - 1.015 * words_per_sentence - 84.6 * syllables_per_word, 2)
        stats.flesch_kincaid_grade = round(0.39 * words_per_sentence + 11.8 * syllables_per_word - 15.59, 2)
    return stats
