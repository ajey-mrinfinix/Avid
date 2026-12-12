import re
import sys
from collections.abc import Callable, Sequence
from difflib import SequenceMatcher
from pathlib import Path
from typing import Literal

from ..schemas import TOKEN, Issue, make_issue
from .readability import Sentence
from .residency import ModelResidency

Device = Literal["auto", "cuda", "cpu"]
Predict = Callable[[list[str]], list[str | None]]
MAX_INPUT_TOKENS = 256
BATCH_SIZE = 4
EDIT_TOKENS = re.compile(r"\w+(?:['’]\w+)*|\s+|[^\w\s]")


class GrammarUnavailable(Exception):
    pass


def corrections(original: str, corrected: str, offset: int) -> list[Issue]:
    if not corrected or original == corrected:
        return []
    original_tokens = list(EDIT_TOKENS.finditer(original))
    corrected_tokens = list(EDIT_TOKENS.finditer(corrected))
    before = [token.start() for token in original_tokens] + [len(original)]
    after = [token.start() for token in corrected_tokens] + [len(corrected)]
    matcher = SequenceMatcher(
        None, [token.group() for token in original_tokens],
        [token.group() for token in corrected_tokens], autojunk=False,
    )
    return [
        make_issue(
            offset + before[start], offset + before[end], "grammar", "Suggested grammar correction.",
            [corrected[after[replacement_start]:after[replacement_end]]], "T5_GRAMMAR", "warning",
        )
        for tag, start, end, replacement_start, replacement_end in matcher.get_opcodes()
        if tag != "equal"
    ]


def load_predictor(path: Path, device: Device, prefix: str) -> Predict:
    if not path.is_dir():
        raise GrammarUnavailable
    import torch
    from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

    use_cuda = device != "cpu" and torch.cuda.is_available()
    if device == "cuda" and not use_cuda:
        raise GrammarUnavailable
    target = torch.device("cuda" if use_cuda else "cpu")
    tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True, trust_remote_code=False)
    model = AutoModelForSeq2SeqLM.from_pretrained(
        path, local_files_only=True, trust_remote_code=False,
        dtype=torch.float16 if use_cuda else torch.float32,
    ).to(target)
    model.eval()

    def predict(sentences: list[str]) -> list[str | None]:
        results: list[str | None] = [None] * len(sentences)
        inputs = tokenizer(
            [prefix + sentence for sentence in sentences], truncation=False, verbose=False,
        )
        eligible = [
            (index, {"input_ids": ids, "attention_mask": mask})
            for index, (ids, mask) in enumerate(zip(inputs.input_ids, inputs.attention_mask, strict=True))
            if len(ids) <= MAX_INPUT_TOKENS
        ]
        if eligible:
            batch = tokenizer.pad([item for _, item in eligible], return_tensors="pt").to(target)
            with torch.inference_mode():
                generated = model.generate(**batch, num_beams=4, max_new_tokens=MAX_INPUT_TOKENS)
            sequences = generated.tolist()
            decoded = tokenizer.batch_decode(sequences, skip_special_tokens=True)
            for (index, _), ids, value in zip(eligible, sequences, decoded, strict=True):
                if tokenizer.eos_token_id in ids:
                    results[index] = value.strip()
        return results

    return predict


def release_cuda_cache() -> None:
    torch = sys.modules.get("torch")
    if torch is not None and torch.cuda.is_initialized():
        torch.cuda.empty_cache()


class GrammarCorrection:
    def __init__(self, path: Path, device: Device, prefix: str, idle_seconds: float = 30) -> None:
        self._model = ModelResidency(lambda: load_predictor(path, device, prefix), idle_seconds,
                                     release_cuda_cache if device != "cpu" else None)

    def close(self) -> None:
        self._model.close()

    def check(self, text: str, sentences: Sequence[Sentence]) -> list[Issue]:
        issues: list[Issue] = []
        eligible = [span for span in sentences if TOKEN.search(text, span.start, span.end)]
        if not eligible:
            return issues

        # Limit concurrent GPU allocations and share one lazy model instance.
        try:
            with self._model.use() as predict:
                for start in range(0, len(eligible), BATCH_SIZE):
                    spans = eligible[start:start + BATCH_SIZE]
                    originals = [text[span.start:span.end] for span in spans]
                    predictions = predict(originals)
                    for span, original, corrected in zip(spans, originals, predictions, strict=True):
                        if corrected is not None:
                            issues.extend(corrections(original, corrected, span.start))
        except (ImportError, OSError, RuntimeError, ValueError):
            raise GrammarUnavailable from None
        return issues
