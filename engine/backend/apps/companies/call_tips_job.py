"""The call tips job (PLAN-V41 T3-8, choice 40): `companies.call_tips`, Mondays at 7:30 Melbourne
time. Off until a person switches it on in Admin, Schedules.

For everyone with a HubSpot user and Call logs whose tips are 4 weeks old, or who has none yet, one
after the other:

1. Code reads their calls and picks the best ones (`call_tips.best_of`). With too few, nothing is
   asked and nothing is saved: their page says why (`call_tips.my_tips`).
2. Code takes their row (`call_tips_store.take`), so two starts at once pay once.
3. Claude names up to 3 habits, inside the helper's own cap for the day, and code checks and counts
   them (`call_tips.Writer`). When that fails, their tips from before stay, and the next Monday
   tries again.

There are no tips without AI, so with the helper switched off or at its cap the job says so and
starts nothing. One person's fault never stops the next. Log lines hold counts and codes only:
never a name, and never a word of anyone's tips.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, time
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import call_tips_store as store
from apps.companies.call_tips import (
    BEST_READ,
    CALLS_AT_LEAST,
    DUE_AFTER,
    ENOUGH_CALLS,
    LOOK_BACK,
    OTHERS_READ,
    STUCK,
    Request,
    Writer,
    after_calls,
    best_of,
    build_request,
)
from apps.companies.known_names import NO_NAMES, candidates_for
from apps.companies.weekly_compare import copied_at
from apps.companies.weekly_report import claude_of, sessions_of
from core.ai_notes import MELBOURNE, daily_left, may_ask
from core.auth.models import User
from core.claude.budget import Budget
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

JOB: Final = "companies.call_tips"
TYPICAL_USD: Final = Decimal("0.05")  # the plan's estimate: about US$0.50 a month for 10 (TBC)
MONDAY: Final = 0

NOBODY: Final = (
    "Nobody gets call tips yet. They are for people with a HubSpot user and Call logs: an admin "
    "can set that up in Admin, People."
)
NOBODY_DUE: Final = "Everyone's call tips are less than 4 weeks old."
STILL_RUNNING: Final = "The last start is still writing call tips."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "call_tips_job", None)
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


async def due_people(app: FastAPI, now: datetime) -> tuple[list[User], int]:
    """(whose tips are due, how many people get tips at all)."""
    async with sessions_of(app)() as session:
        people = await store.people(session)
        new = await store.not_due(session, after=now - DUE_AFTER)
    return [user for user in people if user.id not in new], len(people)


@dataclass
class Written:
    people: int = 0  # whose tips were due
    written: int = 0
    too_few: int = 0  # too few calls, or too few best ones
    skipped: int = 0  # another start took theirs, or they were deleted meanwhile
    failed: int = 0
    stopped: str | None = None  # why the rest weren't asked for: a code, like "cap"

    def log_extra(self) -> dict[str, int | str | None]:
        return {
            "people": self.people,
            "written": self.written,
            "too_few": self.too_few,
            "skipped": self.skipped,
            "failed": self.failed,
            "stopped": self.stopped,
        }


async def request_for(
    session: AsyncSession, user_id: uuid.UUID, owner_id: str, settings: Settings, now: datetime
) -> Request | None:
    """What to ask for this person, by their HubSpot owner. None: too few calls, or too few best
    ones. `engine ai-check --own` takes its samples with it too."""
    calls = await store.connected_calls(session, user_id, owner_id, now - LOOK_BACK, now)
    if len(calls) < ENOUGH_CALLS:
        return None
    best, others = best_of(calls, await after_calls(session, calls, now))
    if len(best) < CALLS_AT_LEAST:
        return None
    best, others = best[:BEST_READ], others[:OTHERS_READ]
    names_ok = settings.hubspot_names_to_claude_ok
    said = " ".join(call.note for call in (*best, *others))
    return await asyncio.to_thread(  # 50 long notes are cleaned off the event loop
        build_request,
        best,
        others,
        names_ok=names_ok,
        candidates=NO_NAMES if names_ok else await candidates_for(session, said),
        copied_at=await copied_at(session),
    )


async def write_all(app: FastAPI, settings: Settings, now: datetime | None = None) -> Written:
    """One start of the job, to the end: each person's tips, one after the other."""
    now = now or datetime.now(UTC)
    sessions = sessions_of(app)
    writer = Writer(sessions, lambda: claude_of(app))
    due, _ = await due_people(app, now)
    done = Written(people=len(due))
    for user in due:
        try:
            async with sessions() as session:
                gate = await may_ask(session, settings, "call_tips", now=now)
            if not gate.ok:
                # The people who are left get theirs the next time.
                done.stopped = gate.code
                break
            async with sessions() as session:
                owner = user.hubspot_owner_id or ""
                request = await request_for(session, user.id, owner, settings, now)
            if request is None:
                done.too_few += 1
                continue
            async with sessions() as session:
                taken = await store.take(
                    session, user.id, due_before=now - DUE_AFTER, stuck_before=now - STUCK, now=now
                )
                await session.commit()
        except Exception:
            log.exception("call_tips_person_failed")
            done.failed += 1
            continue
        if taken is None:
            done.skipped += 1
            continue
        budget = Budget(cap_usd=gate.left_usd, max_searches=0)
        if await writer.write(taken, request, settings, budget):
            done.written += 1
        else:
            done.failed += 1
    log.info("call_tips_done", extra=done.log_extra())
    return done


async def start_job(context: JobContext) -> JobResult:
    app = context.app
    settings = await _settings(app)
    if _running(app):
        raise JobSkipped(STILL_RUNNING)
    due, people = await due_people(app, context.now)
    if not due:
        raise JobSkipped(NOBODY_DUE if people else NOBODY)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    async with sessions_of(app)() as session:
        gate = await may_ask(session, settings, "call_tips", now=context.now)
    if not gate.ok:
        raise JobSkipped(gate.words or "")
    app.state.call_tips_job = asyncio.create_task(
        write_all(app, settings, context.now), name="call-tips"
    )
    return JobResult(ref=f"call-tips:{context.now.astimezone(MELBOURNE).date().isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    due, people = await due_people(context.app, context.now)
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, "call_tips", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    problem = gate.words if not gate.ok else None
    if not due:
        problem = NOBODY_DUE if people else NOBODY
    some = len(due)
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=min(gate.left_usd, TYPICAL_USD * some) if gate.ok else Decimal(0),
        worst_usd=gate.left_usd if gate.ok and due else Decimal(0),
        cap_usd=settings.ai_call_tips_cap_usd,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a person (TBC), for {some} "
            f"{'person' if some == 1 else 'people'} at most, inside Call tips' own limit for the "
            "day. Someone with too few calls costs nothing."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Finds up to three things each rep's best calls share, from their own call notes. Each "
        "person gets new ones every 4 weeks, and only they can read theirs, in Call logs, History."
    )


JOBS: Final = (
    JobSpec(
        key=JOB,
        project="companies",
        title="Call tips: what your best calls share",
        start=start_job,
        running=job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(7, 30), weekday=MONDAY), enabled=False
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=("companies.call_logs",),  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage("/assistant/call-logs?tab=history", ("companies.call_logs",)),),
    ),
)


async def stop_call_tips(app: FastAPI) -> None:
    """When the backend stops: the job stops, and the tips it was writing keep the ones from
    before, with one plain line (`call_tips.STOPPED`)."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
