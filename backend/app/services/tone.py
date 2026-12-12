from collections.abc import Callable
from pathlib import Path

from ..schemas import ToneScore
from .residency import ModelResidency

Predict = Callable[[str], list[ToneScore]]
BATCH_SIZE = 8


class ToneUnavailable(Exception):
    pass


def load_predictor(path: Path) -> Predict:
    if not path.is_dir():
        raise ToneUnavailable
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True, trust_remote_code=False)
    model = AutoModelForSequenceClassification.from_pretrained(
        path, local_files_only=True, trust_remote_code=False,
    ).to("cpu").eval()
    max_length = min(512, model.config.max_position_embeddings)
    special_tokens = tokenizer.num_special_tokens_to_add(pair=False)

    def predict(text: str) -> list[ToneScore]:
        # Average window probabilities, weighted by the source tokens in each window.
        windows = tokenizer(
            text, truncation=True, max_length=max_length,
            return_overflowing_tokens=True, return_attention_mask=True,
            padding=True, return_tensors="pt", verbose=False,
        )
        totals = torch.zeros(model.config.num_labels)
        weight = 0
        with torch.inference_mode():
            for ids, mask in zip(
                windows.input_ids.split(BATCH_SIZE), windows.attention_mask.split(BATCH_SIZE), strict=True,
            ):
                weights = (mask.sum(dim=1) - special_tokens).clamp_min(1)
                logits = model(input_ids=ids, attention_mask=mask).logits
                probabilities = logits.float().softmax(dim=-1)
                totals += (probabilities * weights[:, None]).sum(dim=0)
                weight += int(weights.sum())
        return [
            ToneScore(label=model.config.id2label[index], confidence=score)
            for index, score in enumerate((totals / weight).tolist())
        ]

    return predict


class Tone:
    def __init__(self, path: Path, idle_seconds: float = 30) -> None:
        self._model = ModelResidency(lambda: load_predictor(path), idle_seconds)

    def close(self) -> None:
        self._model.close()

    def check(self, text: str, top_k: int) -> list[ToneScore]:
        # Reuse a single local model and bound concurrent inference on the CPU.
        try:
            with self._model.use() as predict:
                scores = predict(text)
        except (ImportError, OSError, ValueError, RuntimeError):
            raise ToneUnavailable from None
        return sorted(scores, key=lambda item: (-item.confidence, item.label))[:top_k]
