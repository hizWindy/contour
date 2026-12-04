"""A running AI task's usual time (PLAN-V31 T2-2, choices 12 and 14): `core/searches/usual.py`.

The median of its step's requests over 30 days, from the request log, read at most once a minute
for each step. Under 5 timed requests: None. The log's own query (`step_times`) has its tests in
test_v31_ai_tasks.py; here it is replaced, so no database is needed.
"""

from collections.abc import Iterable

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.searches import usual
from core.searches.service import StepTimes


class Log:
    """The request log's answer for each step, counting the reads."""

    def __init__(self, usual_ms: dict[str, int | None]) -> None:
        self.usual_ms = usual_ms
        self.reads: list[str] = []

    async def __call__(self, session: AsyncSession, steps: Iterable[str]) -> dict[str, StepTimes]:
        found: dict[str, StepTimes] = {}
        for step in steps:
            self.reads.append(step)
            ms = self.usual_ms.get(step)
            timed = 0 if ms is None else 9
            found[step] = StepTimes(step, requests=timed, timed=timed, usual_ms=ms, failures=0)
        return found


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def log(monkeypatch: pytest.MonkeyPatch) -> Log:
    found = Log({"prep:web": 21_400, "deal_review": 47_600, "notes:sort": None})
    monkeypatch.setattr(usual, "step_times", found)
    return found


def test_milliseconds_become_whole_seconds_never_under_1() -> None:
    assert usual.as_seconds(None) is None
    assert usual.as_seconds(21_400) == 21
    assert usual.as_seconds(47_600) == 48
    assert usual.as_seconds(300) == 1
    assert usual.as_seconds(0) == 1


async def test_a_steps_usual_time_is_read_at_most_once_a_minute(log: Log) -> None:
    clock = Clock()
    session = AsyncSession()

    assert await usual.usual_seconds(session, "prep:web", clock=clock) == 21
    clock.now += 59
    log.usual_ms["prep:web"] = 30_000  # a new request: counted after the minute
    assert await usual.usual_seconds(session, "prep:web", clock=clock) == 21
    assert log.reads == ["prep:web"]

    clock.now += 1
    assert await usual.usual_seconds(session, "prep:web", clock=clock) == 30
    assert log.reads == ["prep:web", "prep:web"]


async def test_each_step_is_kept_on_its_own_and_none_is_kept_too(log: Log) -> None:
    clock = Clock()
    session = AsyncSession()

    assert await usual.usual_seconds(session, "deal_review", clock=clock) == 48
    assert await usual.usual_seconds(session, "notes:sort", clock=clock) is None  # under 5 timed
    assert await usual.usual_seconds(session, "notes:sort", clock=clock) is None
    assert log.reads == ["deal_review", "notes:sort"]

    usual.forget()
    assert await usual.usual_seconds(session, "deal_review", clock=clock) == 48
    assert log.reads == ["deal_review", "notes:sort", "deal_review"]
