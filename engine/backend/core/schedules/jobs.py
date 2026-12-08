"""What can run on a schedule: a `JobSpec` is what a project (or the core) offers. PLAN-V6 D1.

A project lists its jobs in its `AppSpec` (`jobs=(JobSpec(...),)`), the way it lists its run kinds.
The core adds its own (the HubSpot sync, in `core_jobs.py`). A job's `start` begins the work and
returns at once, like starting a run does: it doesn't wait for the work to finish. It answers with
the id of the run or sync it made, or raises `JobSkipped` with a reason a person can read.

`default` is the schedule made for the job at the first start (it is never made again, and never
changed by the next start, so a person's edits and switch-offs stay).

`JobContext.by_hand` is True for "Run now" and False for a start on time, so a job may treat the
two apart (PLAN-V29 T4-4: My accounts' monthly scan skips a finished month on time, never by
hand). With sign-in off nobody is signed in either way, so the person can't tell them apart.

Who sees a job run, in the top bar's Running list (PLAN-V36 T5-1, choices 17 and 18): `ticks`, like
`AiWorkPart`'s. Someone with one of them sees the job while it runs, by its title, its start and
`link` only. No ticks means the Platform admin only, like "Old sign-in records". `link` is the
website page that shows what the job does, a page its ticks open; a callable gets the last start's
`ref` (a Lead Finder run's id). None: Admin, Schedules.

Three more hooks serve the Schedules page (PLAN-V6 D3). All are optional:
- `estimate`: what one start costs and whether it would start now (`JobEstimate`). A job that costs
  nothing answers with zeros, so the page can say "Free"; a job with no hook shows no estimate.
- `describe`: the saved choices in one plain sentence.
- `check_settings`: checks the choices a person saved and returns them cleaned, or raises
  `JobSettingsError` with a message a person can read.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from fastapi import FastAPI

from core.schedules.calc import Cadence


@dataclass(frozen=True)
class JobContext:
    """What a job is given when it starts."""

    app: FastAPI
    schedule_id: uuid.UUID
    settings: dict[str, Any]  # the schedule's own choices (JSON)
    now: datetime
    by_hand: bool = False  # "Run now", not a start on time


@dataclass(frozen=True)
class JobResult:
    ref: str  # the run id or the sync id, as text: the Schedules page links to it


class JobSkipped(Exception):
    """The job didn't start, for a reason a person can read ("It is still running"). Not an error:
    the schedule waits for its next time."""

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(reason)


class JobSettingsError(ValueError):
    """The choices saved for a job can't be used. The message is for a person to read."""


@dataclass(frozen=True)
class JobEstimate:
    """What one start of a job costs, and whether it would start now. Money is US dollars."""

    valid: bool  # False when the saved choices can't be used
    problem: str | None  # why it wouldn't start now, in plain words. None when it would
    typical_usd: Decimal  # a typical start. 0 for a job that costs nothing
    worst_usd: Decimal  # the most a start can cost: its own limits stop it there
    cap_usd: Decimal  # the limit for one start
    daily_left_usd: Decimal  # what is left of today's limit
    basis: str = ""  # where the prices come from, in plain words


@dataclass(frozen=True)
class DefaultSchedule:
    cadence: Cadence
    enabled: bool
    settings: dict[str, Any] = field(default_factory=dict)


JobStart = Callable[[JobContext], Awaitable[JobResult]]
JobRunning = Callable[[JobContext], Awaitable[bool]]
JobEstimateFn = Callable[[JobContext], Awaitable[JobEstimate]]
JobDescribe = Callable[[dict[str, Any]], str]
JobCheckSettings = Callable[[dict[str, Any]], dict[str, Any]]
JobLink = Callable[[str | None], str]  # the page, from the last start's `ref`


@dataclass(frozen=True)
class JobSpec:
    key: str  # like "lead_finder.discovery"
    project: str  # "lead_finder", or "core"
    title: str  # what the Schedules page shows
    start: JobStart
    # True while the work the last start began is still going. A schedule that comes due then is
    # skipped, with a note, and waits for its next time.
    running: JobRunning | None = None
    default: DefaultSchedule | None = None
    estimate: JobEstimateFn | None = None
    describe: JobDescribe | None = None
    check_settings: JobCheckSettings | None = None
    # Who sees it run in the top bar's Running list: anyone with one of these ticks. None: the
    # Platform admin only (PLAN-V36 choice 17).
    ticks: tuple[str, ...] = ()
    # The page its row opens there. None: Admin, Schedules.
    link: str | JobLink | None = None


# --- A job that does all its work inside `start` ----------------------------------------------
# Like "Old sign-in records" and "Ops: jobs from won deals": `start` answers once the work is
# done, so the job runs while a start is under way. `at_work` marks that, in this backend only,
# and `running_while_at_work` is the job's `running` hook (PLAN-V36 T5-1).


def _at_work(app: FastAPI) -> set[str]:
    keys: set[str] | None = getattr(app.state, "jobs_at_work", None)
    if keys is None:
        keys = set()
        app.state.jobs_at_work = keys
    return keys


@contextmanager
def at_work(app: FastAPI, key: str) -> Iterator[None]:
    """The job `key` runs until the block ends, however it ends."""
    keys = _at_work(app)
    keys.add(key)
    try:
        yield
    finally:
        keys.discard(key)


def running_while_at_work(key: str) -> JobRunning:
    """The `running` hook of a job whose `start` does all its work: True while one is under way."""

    async def running(context: JobContext) -> bool:
        return key in _at_work(context.app)

    return running
