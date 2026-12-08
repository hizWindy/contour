"""The newsletters' job (PLAN-V34 T3-2, choice 22): `sources.newsletters.read`.

- **When:** weekday mornings at 6:30 Melbourne time, after Property Daily's feed (6:15). It is off
  until a person switches it on (Admin, Schedules). A start on time skips Saturday and Sunday;
  "Run now" reads on any day.
- **What:** it reads the RSS or Atom file of each outlet switched on in `outlets.yaml`, and keeps
  each new item once (`read.py`). Then Claude reads the new headlines in one request, and each
  company it finds becomes a record (`find.py`, PLAN-V34 T3-3). It skips itself, with the reason
  in plain words, while no outlet is on, or while its last start is still running.
- **Cost:** reading the files is free. The headlines' read costs about a cent with the cheapest
  model, and at most `newsletters_cap_usd` (US$1) a Melbourne day: at it, Claude reads no more
  headlines that day, and the log says so. One read could cost up to about US$0.36 if a dearer
  model answers (`find.worst_cost_usd`): that is what the cap keeps free, and the estimate's most.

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

from core.auth.features import APP_FEATURES
from core.claude.client import get_claude
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.prefs.service import effective_settings
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSkipped,
    JobSpec,
)
from core.sources.newsletters.find import Sign, find_companies, spent_today, worst_cost_usd
from core.sources.newsletters.listing import FILE_PROBLEM
from core.sources.newsletters.outlets import Outlet, newsletter_outlets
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
TYPICAL_USD: Final = Decimal("0.01")  # one headlines' read with the cheapest model (TBC)


def _sessions(app: FastAPI | None) -> async_sessionmaker[AsyncSession]:
    found = getattr(getattr(app, "state", None), "session_factory", None)
    return found if isinstance(found, async_sessionmaker) else get_sessionmaker()


def signs_of(app: FastAPI | None) -> list[Sign]:
    """The growth signs the projects give (`AppSpec.news_signs`), each once, in their order. A
    project whose hook fails gives none, with a line in the log: the read goes on."""
    signs: dict[str, Sign] = {}
    for spec in getattr(getattr(app, "state", None), "apps", None) or []:
        if spec.news_signs is None:
            continue
        try:
            pairs = list(spec.news_signs())
        except Exception:
            log.exception("newsletters_signs_failed", extra={"job": JOB_KEY, "app": spec.name})
            continue
        for sign_id, label in pairs:
            signs.setdefault(sign_id, Sign(id=sign_id, label=label))
    return list(signs.values())


async def _settings(sessions: async_sessionmaker[AsyncSession]) -> Settings:
    async with sessions() as session:
        return await effective_settings(session)


async def read_and_find(
    outlets: list[Outlet], sessions: async_sessionmaker[AsyncSession], app: FastAPI | None
) -> None:
    """The morning's work: the files first, then Claude reads the new headlines. A failure of the
    second never undoes the first."""
    await read_newsletters(outlets, sessions=sessions)
    try:
        await find_companies(
            outlets,
            sessions=sessions,
            claude=get_claude(),
            settings=await _settings(sessions),
            signs=signs_of(app),
        )
    except Exception:
        log.exception("newsletters_find_failed", extra={"job": JOB_KEY})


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
            await read_and_find(outlets, sessions, context.app)
        except Exception:
            log.exception("newsletters_job_failed", extra={"job": JOB_KEY})
        return None

    sources.tasks[JOB_KEY] = asyncio.create_task(work(), name=JOB_KEY)
    return JobResult(ref=f"newsletters:{today.date().isoformat()}")


async def running(context: JobContext) -> bool:
    task = get_sources().tasks.get(JOB_KEY)
    return task is not None and not task.done()


async def estimate(context: JobContext) -> JobEstimate:
    """Reading the files is free. Claude's read of the headlines costs about a cent, and at most
    what is left of `newsletters_cap_usd` today. A spent cap doesn't stop a start: the files are
    still read, and the headlines wait for the next morning."""
    sessions = _sessions(context.app)
    settings = await _settings(sessions)
    async with sessions() as session:
        spent = await spent_today(session, context.now)
    cap = settings.newsletters_cap_usd
    left = max(Decimal(0), cap - spent)
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=min(TYPICAL_USD, left),
        worst_usd=min(worst_cost_usd(signs_of(context.app)), left),
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            "Reading the newsletters' RSS files is free. Claude reads the new headlines once, "
            f"with the cheapest model: about US${TYPICAL_USD:.2f} (TBC), within the newsletters' "
            "daily limit."
        ),
    )


def describe(settings: dict[str, Any]) -> str:
    try:
        found = newsletter_outlets()
    except Exception:  # a wrong file must not break the Schedules page
        return FILE_PROBLEM
    on, every = len(found.on), len(found.outlets)
    return (
        f"Reads the RSS file of each newsletter switched on ({on} of {every} are on), then Claude "
        "reads the new headlines for companies with a growth sign, a lease or a move."
    )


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
    # Who sees it run (PLAN-V36 choice 18): any Lead Finder tick. Its companies reach Results.
    ticks=APP_FEATURES["lead_finder"],
    pages=(JobPage("/results", ("lead_finder.results",)),),
)
