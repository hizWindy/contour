"""The monthly check as a schedule (PLAN-V38 T6-3, AI task 7): `strategy_meeting.list_check`,
"Strategy meeting: keep the list right". The work itself is `list_check.py`.

- **When:** a schedule can say "every N days or weeks", not "the first Monday of the month". So it
  comes due every Monday at 7:20 am Melbourne time (TBC), and a start on time skips a month whose
  check is done (`check_rules.month_done`): it runs on the first Monday of each month, and on a
  later Monday only while AI's part is missing and AI could add it now. "Run now" checks again at
  any time; with the same facts, AI is asked nothing.
- **On to start** (TBC): code's part is free, and AI's part costs money only once AI task 7 is
  switched on, inside its cap for the day.
- **The estimate:** about US$0.05 a request of 20 deals (TBC), for the deals AI would judge.

While it works it shows in the top bar's Running list to the Run tick, and links to Key projects
(PLAN-V36 T5-1). Log lines hold counts and codes only: never a name.
"""

import asyncio
import contextlib
import logging
import math
from datetime import time
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.strategy_meeting import written_store
from apps.strategy_meeting.ai_tasks import APP
from apps.strategy_meeting.check_rules import KIND, month_done, month_key, next_month, saved_of
from apps.strategy_meeting.cycle import MELBOURNE, today_of
from apps.strategy_meeting.drafts import claude_of, sessions_of
from apps.strategy_meeting.list_check import (
    DEALS_A_REQUEST,
    STEP,
    TYPICAL_USD,
    check_list,
    gather,
)
from apps.strategy_meeting.now import RUN
from apps.strategy_meeting.today import PAGE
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

JOB: Final = "strategy_meeting.list_check"
TICKS: Final = (RUN,)  # the tile and the pop-up are the Run tick's
STILL_RUNNING: Final = "The monthly check is still running."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def done_words(done_on: str, following: str) -> str:
    return (
        f"This month's check was done on {done_on}. The next one is on the first Monday of "
        f"{following}. Run now checks again."
    )


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "strategy_list_check_job", None)
    return found


def _running(app: FastAPI) -> bool:
    task = _task(app)
    return task is not None and not task.done()


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


async def _check_safely(app: FastAPI, settings: Settings, context: JobContext) -> None:
    """The background part: it never raises, so a fault is only a log line."""
    try:
        await check_list(sessions_of(app), lambda: claude_of(app), settings, context.now)
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("strategy_list_check_failed")


async def start_job(context: JobContext) -> JobResult:
    app = context.app
    if _running(app):
        raise JobSkipped(STILL_RUNNING)
    settings = await _settings(app)
    today = today_of(context.now)
    month = month_key(today)
    if not context.by_hand:
        async with sessions_of(app)() as session:
            row = await written_store.by_subject(session, KIND, month)
            gate = await may_ask(session, settings, STEP, now=context.now)
            await session.commit()
        saved = saved_of(row.extra) if row is not None else None
        if row is not None and month_done(
            month=month,
            saved_month=saved.month if saved is not None else None,
            status=row.status,
            ai_written=row.ai_written,
            ai_open=gate.ok,
        ):
            made = row.made_at.astimezone(MELBOURNE).date() if row.made_at else today
            raise JobSkipped(done_words(f"{made.day} {made:%B}", f"{next_month(today):%B}"))
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    app.state.strategy_list_check_job = asyncio.create_task(
        _check_safely(app, settings, context), name="strategy-list-check"
    )
    return JobResult(ref=f"strategy-list-check:{month}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_strategy_list_check_cap_usd
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, STEP, now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
        count = len((await gather(session, settings, context.now)).for_ai()) if gate.ok else 0
        await session.commit()
    zero = Decimal(0)
    problem = STILL_RUNNING if _running(context.app) else None
    if not gate.ok:
        return JobEstimate(
            valid=True,
            problem=problem,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} Code still checks the value and the timing, for free.",
        )
    requests = math.ceil(count / DEALS_A_REQUEST)
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=min(gate.left_usd, TYPICAL_USD * requests),
        worst_usd=gate.left_usd if requests else zero,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a request of up to {DEALS_A_REQUEST} deals (TBC), for "
            f"{count} {'deal' if count == 1 else 'deals'} AI would judge, inside Keep the list "
            "right's own limit for the day. With the same facts as this month's check, nothing."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Once a month, on the first Monday, checks every open deal and every key project against "
        "the list's five rules. Code checks the value and the timing; when AI's Keep the list "
        "right is on, AI judges the other three. Its suggestions wait in Key projects: nothing "
        "joins or leaves the list until a person clicks."
    )


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


JOBS: Final = (
    JobSpec(
        key=JOB,
        project=APP,
        title="Strategy meeting: keep the list right",
        start=start_job,
        running=job_running,
        # On: code's part is free (AI task 7 starts off). Each Monday; a done month is skipped.
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", weekday=0, at=time(7, 20)), enabled=True
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=TICKS,  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage(PAGE, TICKS),),
    ),
)


async def stop_check(app: FastAPI) -> None:
    """When the backend stops: the check stops. Nothing on the list was changed by it."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
