import re
from typing import TYPE_CHECKING

from ..schemas import Issue, make_issue

if TYPE_CHECKING:
    from spacy.tokens import Span, Token


PAST_TIME = re.compile(
    r"^(?:yesterday\b|last\s+(?:night|week(?:end)?|month|year|"
    r"monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)", re.IGNORECASE,
)
PAST_FORMS = {
    "arrive": "arrived", "begin": "began", "come": "came", "decide": "decided",
    "get": "got", "go": "went", "leave": "left", "look": "looked", "meet": "met",
    "rain": "rained", "see": "saw", "start": "started", "stop": "stopped",
    "take": "took", "walk": "walked",
}
PERSONAL_SUBJECTS = {"i", "you", "he", "she", "it", "we", "they"}
SUBJECT_DEPS = {"nsubj", "nsubjpass"}
PRESENT_TAGS = {"VB", "VBP", "VBZ"}


def correction(start: int, end: int, offset: int, rule: str, message: str, word: str) -> Issue:
    return make_issue(offset + start, offset + end, "grammar", message, [word], rule, "warning")


def coordinated_subject(token: "Token", sentence: "Span", offset: int) -> Issue | None:
    if token.lower_ != "me" or token.dep_ != "nsubj" or token.i + 2 >= sentence.end:
        return None
    connector = token.doc[token.i + 1]
    conjunct = next((child for child in token.rights if child.dep_ == "conj"), None)
    if connector.lower_ != "and" or conjunct is None or conjunct.left_edge.i <= connector.i:
        return None
    start = token.doc[token.i + 2].idx
    end = conjunct.right_edge.idx + len(conjunct.right_edge)
    phrase = sentence.doc.text[start:end] + " and I"
    if token.i == sentence.start:
        phrase = phrase[0].upper() + phrase[1:]
    return correction(token.idx, end, offset, "COORDINATED_SUBJECT",
                      "Use the subject pronoun ‘I’ in a compound subject.", phrase)


def existential_agreement(token: "Token", sentence: "Span", offset: int) -> Issue | None:
    if token.lower_ != "was" or token.i <= sentence.start or token.i + 1 >= sentence.end:
        return None
    doc = sentence.doc
    if doc[token.i - 1].lower_ not in {"there", "their"}:
        return None
    following = doc[token.i + 1: min(token.i + 6, sentence.end)]
    words = [part.lower_ for part in following]
    if words[0] in {"many", "several"} or words[:2] == ["a", "few"]:
        plural = True
    else:
        prefix = 2 if words[:2] == ["lots", "of"] else 3 if words[:3] == ["a", "lot", "of"] else 0
        noun = next((part for part in following[prefix:] if part.pos_ == "NOUN"), None) if prefix else None
        plural = noun is not None and noun.tag_ == "NNS"
    if not plural:
        return None
    return correction(token.idx, token.idx + len(token), offset, "EXISTENTIAL_AGREEMENT",
                      "Use ‘were’ with a plural subject.", "were")


def past_form(token: "Token") -> str | None:
    if token.pos_ != "VERB" or token.tag_ not in PRESENT_TAGS:
        return None
    if any(child.dep_ in {"aux", "auxpass"} for child in token.children):
        return None
    word = PAST_FORMS.get(token.lemma_)
    return word.capitalize() if word and token.text[0].isupper() else word


def past_narrative(sentence: "Span", offset: int) -> list[Issue]:
    issues: list[Issue] = []
    past = {token.i for token in sentence if token.tag_ == "VBD"}

    def flag(verb: "Token") -> None:
        replacement = past_form(verb)
        if replacement and verb.i not in past:
            past.add(verb.i)
            issues.append(correction(verb.idx, verb.idx + len(verb), offset, "NARRATIVE_PAST_TENSE",
                                     "Use the past tense to match this narrative.", replacement))

    root = sentence.root
    if PAST_TIME.match(sentence.text.lstrip()) and any(child.dep_ in SUBJECT_DEPS for child in root.children):
        flag(root)

    for token in sentence:
        if token.head.i not in past:
            continue
        if token.dep_ == "advcl" and any(
            child.dep_ == "mark" and child.lower_ in {"before", "until"} for child in token.children
        ) and any(child.dep_ in SUBJECT_DEPS for child in token.children):
            flag(token)
        if token.dep_ == "conj" and token.head.dep_ == "advcl":
            flag(token)

    if sentence[0].lower_ not in PERSONAL_SUBJECTS:
        return issues
    for token in sentence:
        if token.text != "," or token.i + 2 >= sentence.end:
            continue
        subject = sentence.doc[token.i + 1]
        verb = subject.head
        if (
            subject.lower_ not in PERSONAL_SUBJECTS or subject.dep_ not in SUBJECT_DEPS
            or verb.i != subject.i + 1
            or verb.tag_ not in PRESENT_TAGS | {"VBD"}
            or any(item.text == "," for item in sentence.doc[verb.i + 1:sentence.end])
            or not any(
                item.tag_ == "VBD" and any(child.dep_ in SUBJECT_DEPS for child in item.children)
                and not any(child.dep_ == "mark" for child in item.children)
                for item in sentence.doc[sentence.start:token.i]
            )
        ):
            continue
        issues.append(correction(token.idx, subject.idx + len(subject), offset, "COMMA_SPLICE",
                                 "Separate these independent clauses with a period.",
                                 ". " + subject.text.capitalize()))
        if subject.lower_ in {"he", "she", "it"} and verb.tag_ in {"VB", "VBP"}:
            flag(verb)
    return issues


def grammar_issues(sentence: "Span", offset: int) -> list[Issue]:
    issues = past_narrative(sentence, offset)
    for token in sentence:
        for issue in (coordinated_subject(token, sentence, offset),
                      existential_agreement(token, sentence, offset)):
            if issue is not None:
                issues.append(issue)
    return issues
