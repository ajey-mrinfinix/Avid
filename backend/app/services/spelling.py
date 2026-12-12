from collections.abc import Iterable
from functools import lru_cache
from importlib.resources import as_file, files
from re import Match

from symspellpy import SymSpell, Verbosity

from ..schemas import Issue, make_issue, normalize_word

NEIGHBOUR_FORMS = (
    "neighbour", "neighbours", "neighbouring", "neighbourhood",
    "neighbourhoods", "neighbourly", "neighbourliness",
)


class Spelling:
    def __init__(self) -> None:
        self.engine = SymSpell(max_dictionary_edit_distance=2)
        dictionary = files("symspellpy").joinpath("frequency_dictionary_en_82_765.txt")
        with as_file(dictionary) as path:
            if not self.engine.load_dictionary(path, 0, 1):
                raise RuntimeError("Could not load the SymSpell dictionary")
        # Both families are valid for general spelling. LanguageTool applies the chosen dialect.
        for british in NEIGHBOUR_FORMS:
            american = british.replace("neighbour", "neighbor", 1)
            if american not in self.engine.words:
                self.engine.create_dictionary_entry(american, self.engine.words.get(british, 1))
        self.candidates = lru_cache(maxsize=4096)(self._candidates)

    def _candidates(self, word: str) -> tuple[str, ...]:
        results = self.engine.lookup(word, Verbosity.CLOSEST)
        if results and results[0].distance == 0:
            return ()
        return tuple(result.term for result in results[:5])

    def check(self, tokens: Iterable[Match[str]], custom: set[str]) -> list[Issue]:
        issues: list[Issue] = []
        for token in tokens:
            original = token.group()
            word = normalize_word(original)
            if (
                not word.isascii() or not 3 <= len(word) <= 32
                or not original[1:].islower() or word in custom
            ):
                continue
            suggestions = list(self.candidates(word))
            if not suggestions:
                continue
            if original[0].isupper():
                suggestions = [candidate.capitalize() for candidate in suggestions]
            issues.append(make_issue(
                token.start(), token.end(), "spelling", "Possible spelling mistake.",
                suggestions, "SYMSPELL", "warning",
            ))
        return issues
