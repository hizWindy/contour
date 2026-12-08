"""The first calls job (PLAN-V35 T5-3, choice 34): `companies.first_calls`, each weekday at 6:50
Melbourne time. Off until a person switches it on in Admin, Schedules.

For everyone who gets a weekly report (choice 33's list: a HubSpot user and Call logs), one after
the other:

1. The late tasks are read from HubSpot (read only, 10 seconds at most, no database connection
   held).
2. Code makes the candidates and saves the day's list with code's top 3 in it
   (`first_calls.start_day`). A person who has today's list already is left alone, so a second
   start, or two at once, asks Claude nothing more.
3. Claude picks 3 and writes why now and the first line, when the helper is on and inside its
   caps (`first_calls.FirstCallsRunner`). Otherwise code's 3 stay, with one plain line saying why.

**When HubSpot was too slow** for someone's late tasks, their list is saved without them and
says so. A start on time leaves it for the day. "Run now" reads the tasks again for those lists
only: if they can be read and change the candidates, the list is made again (and Claude asked
again, inside the same caps); if they change nothing, the list stays and stops saying so.

One person's fault never stops the next. Log lines hold counts and reasons only: never a name.
"""

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.companies import first_calls_store as store
from apps.companies.first_calls import (
    STUCK,
    STUCK_MINUTES,
    day_of,
    first_calls_runner,
    retake_day,
    sessions_of,
    start_day,
    tasks_unread,
)
from apps.companies.first_calls_candidates import gather, late_tasks
from apps.companies.weekly_report import reporters
from core.ai_notes import MELBOURNE, daily_left, may_ask
from core.claude.client import configure_claude
from core.config import Settings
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

log = logging.getLogger(__name__)

JOB: Final = "companies.first_calls"
TYPICAL_USD: Final = Decimal("0.01")  # the plan's estimate: about 1 US cent a rep a day (TBC)

WEEKEND: Final = "It's the weekend. First calls are picked on weekdays."
NOBODY: Final = (
    "Nobody gets first calls yet. They are for people with a HubSpot user and Call logs: an "
    "admin can set that up in Admin, People."
)
STILL_RUNNING: Final = "This morning's first calls are still being picked."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "first_calls_job", None)
    return found


def _running(app: FastAPI) -> bool:
    task = _task(app)
    return task is not None and not task.done()


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


@dataclass
class Picked:
    people: int = 0
    made: int = 0  # lists this start made
    skipped: int = 0  # had today's list already, or another start made it
    failed: int = 0  # couldn't be put together: the log says why

    def log_extra(self) -> dict[str, int]:
        return {
            "people": self.people,
            "made": self.made,
            "skipped": self.skipped,
            "failed": self.failed,
        }


async def pick_all(
    app: FastAPI, settings: Settings, now: datetime | None = None, *, by_hand: bool = False
) -> Picked:
    """One start of the job, to the end: each person's first calls, one after the other.
    `by_hand` ("Run now"): a list made without the late tasks is made again (see the module
    text)."""
    now = now or datetime.now(UTC)
    day = day_of(now)
    sessions = sessions_of(app)
    runner = first_calls_runner(app)
    specs = list(getattr(app.state, "apps", []))
    done = Picked()
    async with sessions() as session:
        # A list a restart left waiting for Claude keeps code's three, and says why.
        stuck = datetime.now(UTC) - timedelta(minutes=STUCK_MINUTES)
        await store.fail_stuck(session, before=stuck, why=STUCK, now=datetime.now(UTC))
        await session.commit()
        people = await reporters(session)
    done.people = len(people)
    for user in people:
        try:
            async with sessions() as session:
                saved = await store.of_day(session, user.id, day)
            again = (
                saved is not None and by_hand and saved.status != "drafting" and tasks_unread(saved)
            )
            if saved is not None and not again:
                done.skipped += 1
                continue
            # HubSpot is asked with no database connection held.
            read = await late_tasks(app, user.hubspot_owner_id or "", now)
            if saved is not None and read.unread:
                done.skipped += 1  # still too slow: the list stays, and still says so
                continue
            async with sessions() as session:
                found = await gather(
                    session, user, tasks=read.tasks, specs=specs, settings=settings, now=now
                )
                if saved is None:
                    made = await start_day(
                        session,
                        user.id,
                        day,
                        found.candidates,
                        counts=found.counts,
                        tasks_unread=read.unread,
                    )
                else:
                    made = await retake_day(session, saved, found.candidates, counts=found.counts)
        except Exception:
            log.exception("first_calls_person_failed")
            done.failed += 1
            continue
        if made is None:
            done.skipped += 1
            continue
        await runner.run(made, settings, now=now)
        done.made += 1
    log.info("first_calls_done", extra=done.log_extra())
    return done


async def start_job(context: JobContext) -> JobResult:
    if context.now.astimezone(MELBOURNE).weekday() >= 5:
        raise JobSkipped(WEEKEND)
    settings = await _settings(context.app)
    if _running(context.app):
        raise JobSkipped(STILL_RUNNING)
    async with sessions_of(context.app)() as session:
        people = await reporters(session)
    if not people:
        raise JobSkipped(NOBODY)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    context.app.state.first_calls_job = asyncio.create_task(
        pick_all(context.app, settings, context.now, by_hand=context.by_hand),
        name="first-calls",
    )
    return JobResult(ref=f"first-calls:{day_of(context.now).isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_first_calls_cap_usd
    async with sessions_of(context.app)() as session:
        people = len(await reporters(session))
        gate = await may_ask(session, settings, "first_calls", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    zero = Decimal(0)
    if not gate.ok:
        # It still starts: the lists are made by our own rules, and cost nothing.
        return JobEstimate(
            valid=True,
            problem=NOBODY if not people else None,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} The lists are still made, by our own rules, for free.",
        )
    return JobEstimate(
        valid=True,
        problem=NOBODY if not people else None,
        typical_usd=min(gate.left_usd, TYPICAL_USD * people),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a person (TBC), for {people} "
            f"{'person' if people == 1 else 'people'}, inside First calls' own limit for the day."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Picks each rep's three first calls of the day from their late tasks, deals that need a "
        "nudge, Worth a call list and new leads. AI chooses the three and writes a first line "
        "when that is switched on. They show on Today and in call prep."
    )


JOBS: Final = (
    JobSpec(
        key=JOB,
        project="companies",
        title="First calls: who to call today",
        start=start_job,
        running=job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 50)), enabled=False
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=("companies.call_logs",),  # who sees it run (PLAN-V36 choice 18)
        # Today, where the three show
        pages=(JobPage("/assistant", ("companies.call_logs", "companies.meetings")),),
    ),
)


async def stop_first_calls(app: FastAPI) -> None:
    """When the backend stops: the job stops, and the list it was on keeps code's three."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
