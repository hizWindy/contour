"""The newsletters' job (PLAN-V34 T3-2, choice 22): `sources.newsletters.read`.

- **When:** weekday mornings at 6:30 Melbourne time, after Property Daily's feed (6:15). It is off
  until a person switches it on (Admin, Schedules). A start on time skips Saturday and Sunday;
  "Run now" reads on any day.
- **What:** it reads the RSS or Atom file of each outlet switched on in `outlets.yaml`, and keeps
  each new item once (`read.py`). It skips itself, with the reason in plain words, while no outlet
  is on, or while its last start is still running.
- **Cost:** none. It reads RSS files and asks Claude nothing (Claude reads the headlines in T3-3).

It starts the reading in the background and returns at once, as Property Daily's jobs do, with the
ref `newsletters:<date>`. The backend's shutdown stops it with the other sources' work.
"""

import asyncio
import logging
from datetime import time
from decimal import Decimal
from typing import Any, Final
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.db.engine import get_sessionmaker
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobResult,
    JobSettingsError,
    JobSkipped,
    JobSpec,
)
from core.sources.newsletters.outlets import newsletter_outlets
from core.sources.newsletters.read import JOB_KEY, read_newsletters
from core.sources.service import get_sources

log = logging.getLogger(__name__)

ZONE: Final = ZoneInfo("Australia/Melbourne")
AT: Final = time(6, 30)  # after Property Daily's feed, at 6:15
WEEKEND: Final = "It's the weekend. The newsletters are read on weekday mornings."
NONE_ON: Final = (
    "No newsletter is switched on yet. One goes on in its outlets file, after its terms are read."
)
STILL_RUNNING: Final = "Its last start is still running."
NO_CHOICES: Final = "This job has no choices. The newsletters it reads are in its outlets file."
FILE_PROBLEM: Final = "The newsletters' outlets file can't be read. A developer needs to fix it."


def _sessions(app: FastAPI | None) -> async_sessionmaker[AsyncSession]:
    found = getattr(getattr(app, "state", None), "session_factory", None)
    return found if isinstance(found, async_sessionmaker) else get_sessionmaker()


async def start(context: JobContext) -> JobResult:
    sources = get_sources()
    running = sources.tasks.get(JOB_KEY)
    if running is not None and not running.done():
        raise JobSkipped(STILL_RUNNING)
    today = context.now.astimezone(ZONE)
    if not context.by_hand and today.weekday() >= 5:
        raise JobSkipped(WEEKEND)
    outlets = newsletter_outlets().on
    if not outlets:
        raise JobSkipped(NONE_ON)
    sessions = _sessions(context.app)

    async def work() -> object:
        try:
            return await read_newsletters(outlets, sessions=sessions)
        except Exception:
            log.exception("newsletters_job_failed", extra={"job": JOB_KEY})
            return None

    sources.tasks[JOB_KEY] = asyncio.create_task(work(), name=JOB_KEY)
    return JobResult(ref=f"newsletters:{today.date().isoformat()}")


async def running(context: JobContext) -> bool:
    task = get_sources().tasks.get(JOB_KEY)
    return task is not None and not task.done()


async def estimate(context: JobContext) -> JobEstimate:
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=zero,
        worst_usd=zero,
        cap_usd=zero,
        daily_left_usd=zero,
        basis="Reading the newsletters' RSS files is free: it asks Claude nothing.",
    )


def describe(settings: dict[str, Any]) -> str:
    try:
        found = newsletter_outlets()
    except Exception:  # a wrong file must not break the Schedules page
        return FILE_PROBLEM
    on, every = len(found.on), len(found.outlets)
    return f"Reads the RSS file of each newsletter switched on: {on} of {every} are on."


def check_settings(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


JOB: Final = JobSpec(
    key=JOB_KEY,
    project="core",
    title="Read the newsletters",
    start=start,
    running=running,
    estimate=estimate,
    describe=describe,
    check_settings=check_settings,
    default=DefaultSchedule(cadence=Cadence(every=1, unit="days", at=AT), enabled=False),
)
