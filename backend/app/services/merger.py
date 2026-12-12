from collections.abc import Iterable

from ..schemas import Issue, IssueType

PRIORITY: tuple[IssueType, ...] = ("spelling", "grammar", "punctuation", "style", "clarity")


def merge(issues: Iterable[Issue]) -> list[Issue]:
    unique: dict[tuple[int, int, IssueType], Issue] = {}
    for issue in issues:
        key = (issue.start, issue.end, issue.type)
        previous = unique.get(key)
        if previous is None:
            unique[key] = issue
        else:
            suggestions = list(dict.fromkeys(previous.suggestions + issue.suggestions))
            unique[key] = previous.model_copy(update={"suggestions": suggestions})

    # Character cells and their boundaries alternate. Insertions at span edges coexist.
    occupied = bytearray(2 * max((issue.end for issue in unique.values()), default=0) + 1)
    selected: list[Issue] = []
    for issue in sorted(unique.values(), key=lambda item: (
        PRIORITY.index(item.type), item.rule_id == "T5_GRAMMAR", item.end - item.start, item.start, item.rule_id,
    )):
        start = 2 * issue.start
        stop = 2 * issue.end
        span = slice(start, start + 1) if start == stop else slice(start + 1, stop)
        if occupied.find(b"\x01", span.start, span.stop) == -1:
            occupied[span] = b"\x01" * (span.stop - span.start)
            selected.append(issue)
    return sorted(selected, key=lambda issue: (issue.start, issue.end))
