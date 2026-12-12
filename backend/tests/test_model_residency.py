from collections.abc import Callable

import pytest

from app.services import residency


def test_residency_extends_after_reuse_and_reloads_after_eviction(monkeypatch: pytest.MonkeyPatch) -> None:
    now = 0.0
    queued: list[tuple[float, Callable[[], None]]] = []
    released: list[float] = []

    class FakeTimer:
        daemon = False

        def __init__(self, delay: float, callback: Callable[[], None]) -> None:
            self.event = (now + delay, callback)

        def start(self) -> None:
            queued.append(self.event)

        def cancel(self) -> None:
            queued.remove(self.event)

    monkeypatch.setattr(residency, "Timer", FakeTimer)
    monkeypatch.setattr(residency, "monotonic", lambda: now)
    model = residency.ModelResidency(object, 30, lambda: released.append(now))

    with model.use() as first:
        assert not queued
    now = 20.0
    with model.use() as again:
        assert again is first
    now, expire = queued.pop()
    expire()
    assert now == 30 and released == []
    now, expire = queued.pop()
    expire()
    assert now == 50 and released == [50]
    with model.use() as second:
        assert second is not first
    model.close()
    assert queued == [] and released == [50, 50]


def test_zero_idle_timeout_keeps_model_warm_until_close() -> None:
    released: list[bool] = []
    model = residency.ModelResidency(object, 0, lambda: released.append(True))
    with model.use() as first:
        pass
    with model.use() as again:
        assert again is first
    assert released == []
    model.close()
    assert released == [True]
