"""The usual time of one step's Claude request, for "Usually about 20 seconds" (PLAN-V31 T2-2,
choices 12 and 14).

A running AI task's answer carries `usual_seconds`: the median time of its step's requests over
the last 30 days, from the request log (`service.step_times`). Under 5 timed requests it is None,
and the website says nothing about time.

The pages ask every 2 seconds while a task runs, so each step's answer is kept in this process
for a minute (`KEEP_SECONDS`): at most one small query a step a minute. Each backend keeps its own
copy, and a new request takes up to a minute to count. Tests call `forget()` first.
"""

import time
from collections.abc import Callable
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from core.searches.service import step_times

KEEP_SECONDS: Final = 60.0

# step -> (when it was read, on the monotonic clock; the usual seconds, or None)
_kept: dict[str, tuple[float, int | None]] = {}


def as_seconds(usual_ms: int | None) -> int | None:
    """Milliseconds to whole seconds, never under 1. None stays None."""
    if usual_ms is None:
        return None
    return max(1, round(usual_ms / 1000))


async def usual_seconds(
    session: AsyncSession, step: str, *, clock: Callable[[], float] = time.monotonic
) -> int | None:
    """The step's usual time in seconds, like 20 for "prep:script", or None under 5 timed
    requests. Read from the log at most once a minute; a step never logged is None."""
    now = clock()
    kept = _kept.get(step)
    if kept is not None and now - kept[0] < KEEP_SECONDS:
        return kept[1]
    seconds = as_seconds((await step_times(session, [step]))[step].usual_ms)
    _kept[step] = (now, seconds)
    return seconds


def forget() -> None:
    """Drops every kept time, so the next ask reads the log again (tests)."""
    _kept.clear()
