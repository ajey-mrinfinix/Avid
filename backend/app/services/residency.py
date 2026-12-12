from collections.abc import Callable, Iterator
from contextlib import contextmanager
from threading import Lock, Timer
from time import monotonic
from typing import Generic, TypeVar

Predictor = TypeVar("Predictor")


class ModelResidency(Generic[Predictor]):
    """Serialize inference and release a lazy predictor after its last use."""

    def __init__(self, load: Callable[[], Predictor], idle_seconds: float,
                 after_release: Callable[[], None] | None = None) -> None:
        self._load = load
        self._idle_seconds = idle_seconds
        self._after_release = after_release
        self._predictor: Predictor | None = None
        self._timer: Timer | None = None
        self._expires = 0.0
        self._lock = Lock()

    @contextmanager
    def use(self) -> Iterator[Predictor]:
        with self._lock:
            if self._predictor is None:
                self._predictor = self._load()
            try:
                yield self._predictor
            finally:
                self._expires = monotonic() + self._idle_seconds
                if self._idle_seconds and self._timer is None:
                    self._schedule(self._idle_seconds)

    def _schedule(self, delay: float) -> None:
        self._timer = Timer(delay, self._expire)
        self._timer.daemon = True
        self._timer.start()

    def _expire(self) -> None:
        with self._lock:
            self._timer = None
            if self._predictor is None:
                return
            remaining = self._expires - monotonic()
            if remaining > 0:
                self._schedule(remaining)
            else:
                self._release()

    def _release(self) -> None:
        if self._predictor is not None:
            self._predictor = None
            if self._after_release is not None:
                self._after_release()

    def close(self) -> None:
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None
            self._release()
