"""Reporting's two jobs that write notes ahead (PLAN-V35 T5-4 and T5-6). Both are off until a
person switches them on in Admin, Schedules.

- **`dashboards.what_changed`**, each Monday at 7:00 Melbourne time: for each report with a note
  of its own (`notes.NOTED`), it counts the report for the whole team, saves code's own lines,
  then asks Claude for its 2 or 3 lines, one report after the other.
- **`dashboards.leads_worked`**, each day at 7:15 Melbourne time. A schedule can't say "the 1st
  of the month", so it comes due each day and writes nothing once this month's row is there: in
  effect it runs on the 1st, and catches up when the backend was down that morning.

Both work the same way:

1. **Once a period.** A week (or a month) that has its rows is left alone, so a second start, or
   two at once, write one row and ask Claude nothing more (`note_store.add`).
   **Unless the row has no AI text** and AI may be asked now (`may_retake`): then a start takes
   the same row for one more go (`note_store.retake`, one statement), with the lines as they
   count now. So a note written while the helper was switched off isn't final: once it is on,
   "Run now" writes it with AI. A start on time only takes a row the gate refused (off, or at a
   limit), which cost nothing; "Run now" also takes one where Claude failed or its lines didn't
   pass. A row with AI text is never taken, so AI text is never paid for twice.
2. **Code's lines first.** They are saved before Claude is asked, so the page always has
   something to show.
3. **Claude only inside the gate** (`note_runner.py`): while the helper is off or at a cap, the
   job still runs, for free, and code's lines stay with one plain line saying why.
4. **One report's fault never stops the next.** Log lines hold counts only: never a name.
"""

import asyncio
import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.dashboards import leads_worked, notes, service
from apps.dashboards import note_store as store
from apps.dashboards.cache import report_cache
from apps.dashboards.modules import MODULES, find
from apps.dashboards.note_runner import STUCK, STUCK_MINUTES, note_runner, sessions_of
from apps.dashboards.tables import DashboardNote
from core.ai_notes import HELPERS, HelperKey, daily_left, may_ask
from core.auth.features import DASHBOARD_FEATURES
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

WHAT_CHANGED_JOB: Final = "dashboards.what_changed"
LEADS_WORKED_JOB: Final = "dashboards.leads_worked"
NOTE_USD: Final = Decimal("0.015")  # one note: a small request and a few lines back (TBC)
MONDAY: Final = 0

WEEK_WRITTEN: Final = "This week's notes are written already. The next ones are on Monday."
MONTH_WRITTEN: Final = (
    "This month's Leads that worked is written already. The next one is on the 1st."
)
WEEK_OURS: Final = "This week's notes are written from our own count."
MONTH_OURS: Final = "This month's Leads that worked is written from our own count."
STILL_WRITING: Final = "The notes are still being written."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."
FREE: Final = "It is still written, from our own count, for free."


@dataclass
class Written:
    """What one start of a job did: counts only."""

    made: int = 0  # notes this start made
    skipped: int = 0  # had the period's note already, or nothing to write about
    failed: int = 0  # couldn't be counted: the log says why

    def log_extra(self) -> dict[str, int]:
        return {"made": self.made, "skipped": self.skipped, "failed": self.failed}


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


async def _end_stuck(app: FastAPI) -> None:
    """A note a restart left waiting for Claude keeps code's lines, and says why. A note the
    other job is writing right now is slow, not stuck, and is left alone."""
    stuck = datetime.now(UTC) - timedelta(minutes=STUCK_MINUTES)
    async with sessions_of(app)() as session:
        await store.fail_stuck(
            session,
            before=stuck,
            why=STUCK,
            now=datetime.now(UTC),
            skip=note_runner(app).busy(),
        )
        await session.commit()


def _task(app: FastAPI, name: str) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, name, None)
    return found


def _running(app: FastAPI, name: str) -> bool:
    task = _task(app, name)
    return task is not None and not task.done()


# --- A period's rows, and which of them a start may write -----------------------------------------


def may_retake(row: DashboardNote, *, by_hand: bool) -> bool:
    """A saved note a start may write once more: it has no AI text and nobody is writing it. A
    start on time takes only one the gate refused (the helper was off or at a limit, so nothing
    was paid). "Run now" takes any: a person chose to try again."""
    if row.ai_written or row.status == "drafting":
        return False
    return by_hand or bool((row.facts or {}).get("gate"))


@dataclass(frozen=True)
class Due:
    """What a start would write for one period, by report."""

    new: tuple[str, ...] = ()  # no note yet
    again: tuple[tuple[str, uuid.UUID], ...] = ()  # a note with no AI text, to take once more
    ours: bool = False  # a note with no AI text stays as it is: AI can't be asked now
    gate_words: str | None = None  # why AI can't be asked now, in plain words

    @property
    def nothing(self) -> bool:
        return not self.new and not self.again

    def retake_of(self, module: str) -> uuid.UUID | None:
        return next((note_id for key, note_id in self.again if key == module), None)


async def due(
    app: FastAPI,
    settings: Settings,
    *,
    helper: HelperKey,
    modules: Sequence[str],
    kind: str,
    period: date,
    by_hand: bool,
    now: datetime,
) -> Due:
    """Which of these reports' notes for the period a start would write now (see the module
    text). Reads the saved rows and the gate: asks Claude nothing."""
    async with sessions_of(app)() as session:
        rows = await store.of_period(session, modules=modules, kind=kind, period_start=period)
        open_rows = [row for row in rows if may_retake(row, by_hand=by_hand)]
        gate = await may_ask(session, settings, helper, now=now) if open_rows else None
    saved = {row.module for row in rows}
    new = tuple(key for key in modules if key not in saved)
    if gate is None or not gate.ok:
        return Due(new=new, ours=bool(open_rows), gate_words=gate.words if gate else None)
    return Due(new=new, again=tuple((row.module, row.id) for row in open_rows))


def written_words(found: Due, *, written: str, ours: str) -> str:
    """Why a start has nothing to write, for the Schedules page."""
    if found.ours and found.gate_words:
        return f"{ours} {found.gate_words}"
    return written


# --- What changed: each Monday -------------------------------------------------------------------

WEEK_TASK: Final = "what_changed_job"


async def week_due(app: FastAPI, settings: Settings, now: datetime, *, by_hand: bool) -> Due:
    return await due(
        app,
        settings,
        helper="what_changed",
        modules=notes.NOTED,
        kind=notes.KIND,
        period=notes.week_start(now),
        by_hand=by_hand,
        now=now,
    )


async def write_week(
    app: FastAPI, settings: Settings, now: datetime | None = None, *, by_hand: bool = False
) -> Written:
    """One start of the Monday job, to the end: each report's note, one after the other."""
    now = now or datetime.now(UTC)
    period = notes.week_start(now)
    sessions = sessions_of(app)
    runner = note_runner(app)
    specs = list(getattr(app.state, "apps", []))
    done = Written()
    await _end_stuck(app)
    found = await week_due(app, settings, now, by_hand=by_hand)
    for key in notes.NOTED:
        module = find(key, MODULES)
        if module is None:
            continue
        retake = found.retake_of(key)
        try:
            async with sessions() as session:
                if key not in found.new and retake is None:
                    done.skipped += 1
                    continue
                # The whole team's numbers, through the same 5-minute memory as the page.
                dashboard = await service.counted(
                    module,
                    cache=report_cache(app),
                    session=session,
                    specs=specs,
                    settings=settings,
                    now=now,
                    scope="team",
                    owner_id=None,
                )
                changes = notes.changes_of(dashboard, now)
                made = (
                    await notes.start_note(session, changes, period, retake=retake)
                    if changes
                    else None
                )
        except Exception:
            log.exception("what_changed_report_failed", extra={"dashboard": key})
            done.failed += 1
            continue
        if made is None:
            done.skipped += 1
            continue
        note_id, request = made
        await runner.run(note_id, request, settings, now=now)
        done.made += 1
    log.info("what_changed_done", extra=done.log_extra())
    return done


async def start_what_changed(context: JobContext) -> JobResult:
    app = context.app
    if _running(app, WEEK_TASK):
        raise JobSkipped(STILL_WRITING)
    settings = await _settings(app)
    found = await week_due(app, settings, context.now, by_hand=context.by_hand)
    if found.nothing:
        raise JobSkipped(written_words(found, written=WEEK_WRITTEN, ours=WEEK_OURS))
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    setattr(
        app.state,
        WEEK_TASK,
        asyncio.create_task(
            write_week(app, settings, context.now, by_hand=context.by_hand), name="what-changed"
        ),
    )
    return JobResult(ref=f"what-changed:{notes.week_start(context.now).isoformat()}")


async def what_changed_running(context: JobContext) -> bool:
    return _running(context.app, WEEK_TASK)


# --- Leads that worked: once a month -------------------------------------------------------------

MONTH_TASK: Final = "leads_worked_job"


async def month_due(app: FastAPI, settings: Settings, now: datetime, *, by_hand: bool) -> Due:
    return await due(
        app,
        settings,
        helper="leads_worked",
        modules=[leads_worked.MODULE],
        kind=leads_worked.KIND,
        period=leads_worked.month_of(now),
        by_hand=by_hand,
        now=now,
    )


async def write_month(
    app: FastAPI, settings: Settings, now: datetime | None = None, *, by_hand: bool = False
) -> Written:
    """One start of the monthly job, to the end: the month's counts, then Claude's lines."""
    now = now or datetime.now(UTC)
    specs = list(getattr(app.state, "apps", []))
    done = Written()
    await _end_stuck(app)
    found = await month_due(app, settings, now, by_hand=by_hand)
    if found.nothing:
        done.skipped += 1
        log.info("leads_worked_done", extra=done.log_extra())
        return done
    try:
        async with sessions_of(app)() as session:
            made = await leads_worked.start_month(
                session, specs, now, retake=found.retake_of(leads_worked.MODULE)
            )
    except Exception:
        log.exception("leads_worked_month_failed")
        done.failed += 1
        return done
    if made is None:
        done.skipped += 1
    else:
        note_id, request = made
        await note_runner(app).run(note_id, request, settings, now=now)
        done.made += 1
    log.info("leads_worked_done", extra=done.log_extra())
    return done


async def start_leads_worked(context: JobContext) -> JobResult:
    app = context.app
    if _running(app, MONTH_TASK):
        raise JobSkipped(STILL_WRITING)
    settings = await _settings(app)
    found = await month_due(app, settings, context.now, by_hand=context.by_hand)
    if found.nothing:
        raise JobSkipped(written_words(found, written=MONTH_WRITTEN, ours=MONTH_OURS))
    configure_claude(settings)
    setattr(
        app.state,
        MONTH_TASK,
        asyncio.create_task(
            write_month(app, settings, context.now, by_hand=context.by_hand), name="leads-worked"
        ),
    )
    return JobResult(ref=f"leads-worked:{leads_worked.month_of(context.now).isoformat()}")


async def leads_worked_running(context: JobContext) -> bool:
    return _running(context.app, MONTH_TASK)


# --- What a start costs --------------------------------------------------------------------------


async def _estimate(
    context: JobContext, helper: HelperKey, *, requests: int, written: bool, each: str
) -> JobEstimate:
    """A start's cost: nothing when the period is written or the gate is shut (the job still
    runs, for free), else a small request a note, inside the helper's own limit for the day."""
    settings = await _settings(context.app)
    cap = Decimal(getattr(settings, HELPERS[helper].cap))
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, helper, now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    zero = Decimal(0)
    if written or not gate.ok:
        basis = (
            "It is written already for this period, so a start now writes nothing."
            if written
            else f"{gate.words} {FREE}"
        )
        return JobEstimate(
            valid=True,
            problem=None,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=basis,
        )
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=min(gate.left_usd, NOTE_USD * requests),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=f"About US${NOTE_USD:.3f} {each} (TBC), inside {HELPERS[helper].name}'s own limit "
        "for the day.",
    )


async def estimate_what_changed(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    found = await week_due(context.app, settings, context.now, by_hand=context.by_hand)
    return await _estimate(
        context,
        "what_changed",
        requests=len(found.new) + len(found.again),
        written=found.nothing,
        each=f"a report, for {len(notes.NOTED)} reports",
    )


async def estimate_leads_worked(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    found = await month_due(context.app, settings, context.now, by_hand=context.by_hand)
    return await _estimate(
        context,
        "leads_worked",
        requests=1,
        written=found.nothing,
        each="a month",
    )


def describe_what_changed(settings: dict[str, Any]) -> str:
    return (
        "Writes the lines under the BD pipeline's and the Sales pipeline's answer: what moved "
        "since last week, why, and one thing to do. Our own count writes them, and AI rewrites "
        "them when that is switched on. Once a week: a second start writes nothing, unless a "
        "note has no AI lines yet and AI can write them now."
    )


def describe_leads_worked(settings: dict[str, Any]) -> str:
    return (
        "Counts which sources, signs and industries brought the leads that became meetings "
        "and deals, for Leads that worked under BD pipeline. It comes due each day and "
        "writes once a month, on the 1st. AI writes its three lines when that is switched on."
    )


JOBS: Final = (
    JobSpec(
        key=WHAT_CHANGED_JOB,
        project="dashboards",
        title="What changed: the notes under each report",
        start=start_what_changed,
        running=what_changed_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="weeks", at=time(7, 0), weekday=MONDAY), enabled=False
        ),
        estimate=estimate_what_changed,
        describe=describe_what_changed,
        check_settings=_no_choices,
        ticks=DASHBOARD_FEATURES,  # any Reporting tick (PLAN-V36 choice 18)
        pages=(JobPage("/reporting", DASHBOARD_FEATURES),),
    ),
    JobSpec(
        key=LEADS_WORKED_JOB,
        project="dashboards",
        title="Leads that worked: the month's count",
        start=start_leads_worked,
        running=leads_worked_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(7, 15)), enabled=False
        ),
        estimate=estimate_leads_worked,
        describe=describe_leads_worked,
        check_settings=_no_choices,
        ticks=DASHBOARD_FEATURES,
        # Leads that worked is under BD pipeline, else Reporting (PLAN-V36 T5-3)
        pages=(
            JobPage("/reporting/bd", ("dashboards.bd",)),
            JobPage("/reporting", DASHBOARD_FEATURES),
        ),
    ),
)


async def stop_report_notes(app: FastAPI) -> None:
    """When the backend stops: both jobs stop, and the note being written keeps code's lines."""
    for name in (WEEK_TASK, MONTH_TASK):
        task = _task(app, name)
        if task is not None and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
