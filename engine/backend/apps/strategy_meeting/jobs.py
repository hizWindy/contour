"""The Strategy meeting's jobs (PLAN-V38 T3-1, choice 19). One so far: the drafts.

**The drafts** (`strategy_meeting.drafts`, daily at 7:00 am Melbourne time, off until a person
switches it on in Admin, Schedules): on the day before a meeting (`cycle.day_before`, from the
meeting's own settings, so moving the meeting moves the drafts), it writes a draft for each
project on the list that isn't ready (`drafts.draft_all`). Any other day a start on time is
skipped, with the reason in plain words. "Run now" drafts for the next meeting, any day.

It costs nothing while AI's drafts are switched off: each draft is code's own then. While it
works it shows in the top bar's Running list to anyone with a Strategy meeting tick, and links to
Status updates (PLAN-V36 T5-1).

**One start at a time** (PLAN-V38 T3-5): the "still running" check and the task's start are one
step, under a lock, as the account scan's are (PLAN-V29 T4-4). So two presses of Run now at once,
or Run now as the schedule fires, start one job, and the second says it is still running. Each
draft is also claimed in the database before Claude is asked (`drafts.py`), so it is paid for
once.

Log lines hold counts and reasons only: never a name.
"""

import asyncio
import logging
from datetime import time
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.strategy_meeting import project_store
from apps.strategy_meeting.cycle import day_before
from apps.strategy_meeting.drafts import HELPER, draft_all, sessions_of
from apps.strategy_meeting.now import JOIN, RUN, Week, read_standing, read_week
from apps.strategy_meeting.today import UPDATES_PAGE
from core.ai_notes import daily_left, may_ask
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

DRAFTS_JOB: Final = "strategy_meeting.drafts"
TICKS: Final = (JOIN, RUN)
TYPICAL_DRAFT_USD: Final = Decimal("0.02")  # the plan's estimate: about 2 US cents a project

# What the Schedules page says (plain words, PLAN-V15 "Words for errors").
STILL_RUNNING: Final = "The last start is still running."
NOT_THE_DAY: Final = (
    "Tomorrow isn't a strategy meeting day, so there is nothing to draft. The drafts are written "
    "the day before each meeting."
)
NO_PROJECTS: Final = "There are no key projects on the list yet, so there is nothing to draft."
ALL_READY: Final = "Every key project is ready for the next meeting, so there is nothing to draft."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def _state(app: FastAPI) -> dict[str, asyncio.Task[Any]]:
    """The task of each job that is running now, in this backend."""
    state: dict[str, asyncio.Task[Any]] | None = getattr(app.state, "strategy_meeting_jobs", None)
    if state is None:
        state = {}
        app.state.strategy_meeting_jobs = state
    return state


def _running(app: FastAPI, key: str) -> bool:
    task = _state(app).get(key)
    return task is not None and not task.done()


def _starting(app: FastAPI) -> asyncio.Lock:
    """Held from the "still running" check to the task's start, so two starts take turns."""
    lock: asyncio.Lock | None = getattr(app.state, "strategy_meeting_starting", None)
    if lock is None:
        lock = asyncio.Lock()
        app.state.strategy_meeting_starting = lock
    return lock


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


async def _waiting(app: FastAPI, settings: Settings, context: JobContext) -> tuple[int, int, Week]:
    """How many projects are on the list, how many aren't ready, and the meeting's week."""
    async with sessions_of(app)() as session:
        week = await read_week(session, settings, context.now)
        standing = await read_standing(session, settings, week)
        listed = len(await project_store.on_list(session))
    return listed, sum(1 for item in standing if not item.ready), week


async def start_drafts_job(context: JobContext) -> JobResult:
    """Starts the drafts in the background and answers at once (see the module text). A second
    start while one runs, or while one is starting, starts nothing."""
    app = context.app
    async with _starting(app):
        if _running(app, DRAFTS_JOB):
            raise JobSkipped(STILL_RUNNING)
        settings = await _settings(app)
        listed, waiting, week = await _waiting(app, settings, context)
        if not context.by_hand and week.today != day_before(week.meeting_on):
            raise JobSkipped(NOT_THE_DAY)
        if not listed:
            raise JobSkipped(NO_PROJECTS)
        if not waiting:
            raise JobSkipped(ALL_READY)
        configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
        _state(app)[DRAFTS_JOB] = asyncio.create_task(
            draft_all(app, settings, now=context.now), name="strategy-meeting-drafts"
        )
    log.info("strategy_drafts_started", extra={"waiting": waiting, "by_hand": context.by_hand})
    return JobResult(ref=f"strategy-drafts:{week.meeting_on.isoformat()}")


async def drafts_job_running(context: JobContext) -> bool:
    return _running(context.app, DRAFTS_JOB)


async def wait_for_drafts(app: FastAPI) -> None:
    """Waits for the drafts this backend is writing (tests, and a clean shutdown)."""
    task = _state(app).get(DRAFTS_JOB)
    if task is not None:
        await asyncio.gather(task, return_exceptions=True)


async def estimate_drafts_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_strategy_drafts_cap_usd
    _, waiting, _ = await _waiting(context.app, settings, context)
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, HELPER, now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    zero = Decimal(0)
    if not gate.ok:
        # It still starts: each draft is code's own, and costs nothing.
        return JobEstimate(
            valid=True,
            problem=None,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} The drafts are still written, without AI, for free.",
        )
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=min(gate.left_usd, TYPICAL_DRAFT_USD * waiting),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_DRAFT_USD:.2f} a project (TBC), for the {waiting} "
            f"{'project' if waiting == 1 else 'projects'} not ready now, inside the drafts' own "
            "limit for the day."
        ),
    )


def describe_drafts_job(settings: dict[str, Any]) -> str:
    return (
        "The day before each strategy meeting, drafts the status update and next action of each "
        "key project that isn't ready, from its calls and meetings: AI's draft when that is "
        "switched on, else the last update and what changed since. Each rep checks and saves "
        "their own."
    )


JOBS: Final[tuple[JobSpec, ...]] = (
    JobSpec(
        key=DRAFTS_JOB,
        project="strategy_meeting",
        title="Strategy meeting: status update drafts",
        start=start_drafts_job,
        running=drafts_job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(7, 0)), enabled=False
        ),
        estimate=estimate_drafts_job,
        describe=describe_drafts_job,
        check_settings=_no_choices,
        ticks=TICKS,
        pages=(JobPage(UPDATES_PAGE, TICKS),),
    ),
)
