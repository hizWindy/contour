"""The morning job for Part 6's texts about one project (PLAN-V38 T6-1, T6-2 and T6-4): each day
at 6:30 am, after the 6 am HubSpot copy, in the jobs lane.

1. News that matters (`news.py`): each company whose news is a week old, until its cap.
2. The win plans (`win_plan.py`): each project whose facts changed (it joined the list, a new
   call note, a newly finished Research report, this week's news), until its cap.
3. The handover notes still waiting since a move (`handover.py`): they are written right after
   the move, so this only finishes one a restart left.

Each AI task asks its own gate, so one that is off or at its cap never stops the others. It is on
to start, and costs nothing while AI's news and win plan are off: it then skips, with words.
"Run now" (Admin, Schedules) writes a new project's win plan at once.
"""

import asyncio
import contextlib
import logging
from datetime import datetime, time
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import handover, news, project_store, win_plan
from apps.strategy_meeting.ai_tasks import APP
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.honest import claude_of, sessions_of
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.today import PAGE
from core.ai_notes import HELPERS, Gate, daily_left, may_ask
from core.claude.client import Claude, configure_claude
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

JOB: Final = "strategy_meeting.win_plans"
TASK: Final = "strategy_texts_job"  # the job's task, on the app's state
TYPICAL_NEWS_USD: Final = Decimal("0.05")  # a company's news search with 2 web searches (TBC)
TYPICAL_WIN_PLAN_USD: Final = Decimal("0.03")  # a project's win plan (TBC)

STILL_RUNNING: Final = "This morning's news and win plans are still being written."
BOTH_OFF: Final = (
    "News that matters and the win plan aren't written by AI yet: both are switched off. An "
    "admin can switch them on in Admin, Settings."
)
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, TASK, None)
    return found


def _running(app: FastAPI) -> bool:
    task = _task(app)
    return task is not None and not task.done()


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


async def write_texts(app: FastAPI, settings: Settings, now: datetime) -> None:
    """News, then the win plans, then any handover note left waiting (see the module text).
    Each never raises."""
    specs = getattr(app.state, "apps", ())
    sessions = sessions_of(app)

    def claude() -> Claude:
        return claude_of(app)

    searched = await news.search_all(sessions, specs, settings, claude, now)
    written = await win_plan.write_all(sessions, specs, settings, claude, now)
    async with sessions() as session:
        handed = await handover.write_pending(session, settings, claude, now)
    log.info(
        "strategy_texts_done",
        extra={
            "news_asked": searched.asked,
            "news_gate": searched.gate,
            "win_plans_asked": written.asked,
            "win_plan_gate": written.gate,
            "handovers": handed.notes,
        },
    )


async def _write_safely(app: FastAPI, settings: Settings, now: datetime) -> None:
    """The background part: it never raises, so a fault is only a log line."""
    try:
        await write_texts(app, settings, now)
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("strategy_texts_failed")


async def start_job(context: JobContext) -> JobResult:
    if _running(context.app):
        raise JobSkipped(STILL_RUNNING)
    settings = await _settings(context.app)
    if not settings.ai_strategy_news_enabled and not settings.ai_strategy_win_plan_enabled:
        raise JobSkipped(BOTH_OFF)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    setattr(
        context.app.state,
        TASK,
        asyncio.create_task(
            _write_safely(context.app, settings, context.now), name="strategy-texts"
        ),
    )
    return JobResult(ref=f"strategy-texts:{today_of(context.now).isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def wait_for_texts(app: FastAPI) -> None:
    """Waits for the texts this backend is writing (tests, and a clean shutdown)."""
    task = _task(app)
    if task is not None:
        await asyncio.gather(task, return_exceptions=True)


async def _gates(
    session: AsyncSession, settings: Settings, now: datetime
) -> tuple[Gate, Gate, bool]:
    news_gate = await may_ask(session, settings, news.STEP, now=now)
    plan_gate = await may_ask(session, settings, win_plan.STEP, now=now)
    return news_gate, plan_gate, settings.hubspot_names_to_claude_ok


async def estimate_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_strategy_news_cap_usd + settings.ai_strategy_win_plan_cap_usd
    async with sessions_of(context.app)() as session:
        news_gate, plan_gate, names_ok = await _gates(session, settings, context.now)
        left = max(Decimal(0), await daily_left(session, settings))
        searching = news_gate.ok and names_ok
        due = len(await news.due(session, context.now)) if searching else 0
        projects = await project_store.count_on_list(session) if plan_gate.ok else 0
    news_left = news_gate.left_usd if searching else Decimal(0)
    plan_left = plan_gate.left_usd if plan_gate.ok else Decimal(0)
    words: list[str] = []
    if searching:
        words.append(
            f"News: about US${TYPICAL_NEWS_USD:.2f} a company (TBC), for the {due} "
            f"{'company' if due == 1 else 'companies'} due this week."
        )
    elif news_gate.ok:
        words.append(
            f"{HELPERS[news.STEP].name} needs HubSpot's names to go to AI, so it isn't searched."
        )
    else:
        words.append(news_gate.words or "")
    if plan_gate.ok:
        words.append(
            f"Win plans: about US${TYPICAL_WIN_PLAN_USD:.2f} a project (TBC), only for the ones "
            f"whose report, calls or news changed, of {projects} on the list."
        )
    else:
        words.append(plan_gate.words or "")
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=min(news_left, TYPICAL_NEWS_USD * due)
        + min(plan_left, TYPICAL_WIN_PLAN_USD * projects),
        worst_usd=news_left + plan_left,
        cap_usd=cap,
        daily_left_usd=left,
        basis=" ".join(word for word in words if word),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Searches the news that matters at each key project's company once a week, and writes "
        "the win plan of each project whose Research report, call notes or news changed, each "
        "while it is switched on. It also finishes a handover note a restart left. Opening a "
        "page never asks AI."
    )


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


JOBS: Final = (
    JobSpec(
        key=JOB,
        project=APP,
        title="Strategy meeting: news and win plans",
        start=start_job,
        running=job_running,
        # On: it skips, for free, while AI's news and win plan are off (both start off).
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 30)), enabled=True
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=(JOIN, RUN),  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage(PAGE, (JOIN, RUN)),),
    ),
)


async def stop_morning(app: FastAPI) -> None:
    """When the backend stops: the job stops. What was saved stays; the rest waits for the next
    morning."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
