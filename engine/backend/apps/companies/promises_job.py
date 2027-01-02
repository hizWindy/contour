"""When notes are read for what we promised (PLAN-V41 T3-3, choices 35 and 41).

**The job** (`companies.promises`), each weekday at 6:35 Melbourne time, before the week's summary
(6:40, which waits for it). Off until a person switches it on in Admin, Schedules.

1. **Which companies:** the ones with a client meeting in the next 7 days, whoever's it is: in
   HubSpot, booked in Contour HQ, or a pre-read typed by hand. A cancelled one doesn't count.
2. **Which notes:** theirs from the last 90 days that nobody read (`notes_to_read`), for the
   soonest meeting first, and there the newest first. Each is read once (`promises_store.py`).
3. **One after the other,** inside the helper's own cap for the day. At the cap it stops, and the
   next morning goes on. It stops too when Claude isn't there, or after 3 notes in a row that
   couldn't be read.
4. **Their tasks** are asked for in HubSpot last, once, 10 seconds at most (`promises_tasks.py`).

**After a send** (`note_sent` and `meeting_went`), the note of a call, a logged meeting or "How did
it go?" is read at once in the background, whatever the company, and then that company's tasks are
looked at. Nobody waits for it, so its requests go behind the jobs' others, as a deal's review made
again does.

With the helper switched off or at its cap, nothing is read and nothing is kept as read: the job
finds the same notes later, once the company is met. One note's fault never stops the next. Log
lines hold counts and codes only: never a name, and never a word of a note.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import promises_store as store
from apps.companies.asked_note import QUOTE_WORDS
from apps.companies.meeting_range import Asking, client_meetings_between
from apps.companies.meeting_store import MeetingSource, company_names
from apps.companies.named_companies import read_company_names
from apps.companies.note_words import words_in
from apps.companies.promises import (
    LOOK_BACK,
    NOT_THE_NOTE,
    STOPPED,
    STUCK,
    TAKEN,
    NoteRead,
    Reader,
)
from apps.companies.promises_store import Answered, Note
from apps.companies.promises_tasks import TasksChecked, check_tasks
from apps.companies.weekly_report import claude_of, sessions_of
from core import work
from core.ai_notes import MELBOURNE, daily_left, may_ask
from core.apps import AppSpec
from core.booked_meetings import BookingsAsk, MeetingWent, read_bookings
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

JOB: Final = "companies.promises"
AHEAD: Final = timedelta(days=7)  # a company with a meeting this soon
IN_A_ROW: Final = 3  # notes that couldn't be read, one after the other, before it stops
TYPICAL_USD: Final = Decimal("0.01")  # one note (TBC): the plan counts about US$4 a month

WEEKEND: Final = "It's the weekend. What we promised is read on weekdays."
STILL_RUNNING: Final = "This morning's notes are still being read."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


# --- The app's parts -----------------------------------------------------------------------------


@dataclass
class _State:
    """What runs in this backend."""

    job: asyncio.Task[Any] | None = None
    after: set[asyncio.Task[Any]] = field(default_factory=set)  # notes being read after a send
    stopping: bool = False


def _state(app: FastAPI) -> _State:
    state: _State | None = getattr(app.state, "promises", None)
    if state is None:
        state = app.state.promises = _State()
    return state


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


def _now(app: FastAPI) -> datetime:
    """The time now, as the routes see it (a test moves `app.state.clock`)."""
    clock: Callable[[], datetime] | None = getattr(app.state, "clock", None)
    return clock() if clock is not None else datetime.now(UTC)


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


# --- Which notes ---------------------------------------------------------------------------------


async def met_soon(
    session: AsyncSession, specs: Sequence[AppSpec], source: MeetingSource, now: datetime
) -> dict[str, datetime]:
    """Each HubSpot company we meet in the next 7 days, and when first."""
    window = (now, now + AHEAD)
    meetings = await client_meetings_between(
        session, specs, source=source, asking=Asking(), windows=[window]
    )
    found = [
        (meeting.company_key, meeting.says.starts_at)
        for meeting in meetings
        if meeting.company_key is not None and meeting.company_here and not meeting.cancelled
    ]
    typed = await store.typed_soon(session, *window)
    here = await company_names(session, [key for key, _ in typed])
    found += [(key, at) for key, at in typed if key in here]
    soon: dict[str, datetime] = {}
    for key, at in sorted(found, key=lambda one: one[1]):
        soon.setdefault(key, at)
    return soon


async def _bookings(
    session: AsyncSession, specs: Sequence[AppSpec], companies: Mapping[str, str], now: datetime
) -> tuple[list[Answered], set[str]]:
    """Of the meetings booked in Contour HQ with these companies (id -> name) in the last 90 days:
    the ones whose "How did it go?" was answered, and the ones that were moved (by HubSpot's id)."""
    rows = await read_bookings(session, specs, BookingsAsk(windows=[(now - LOOK_BACK, now)]))
    answered = [
        Answered(
            booking_id=row.id,
            company_key=row.company_id,
            company_name=companies[row.company_id],
            starts_at=row.starts_at,
            user_id=row.user_id,
            meeting_id=row.hubspot_meeting_id,
        )
        for row in rows
        if row.follow_up == "done" and row.company_id is not None and row.company_id in companies
    ]
    moved = {row.hubspot_meeting_id for row in rows if row.what == "moved"}
    return answered, {meeting_id for meeting_id in moved if meeting_id is not None}


def worth_reading(note: Note) -> bool:
    """A note too short to show a promise isn't asked about."""
    return len(words_in(note.text)) >= QUOTE_WORDS


async def notes_to_read(
    session: AsyncSession, specs: Sequence[AppSpec], soon: Mapping[str, datetime], now: datetime
) -> list[Note]:
    """The notes about these companies that nobody read: for the soonest meeting first, and there
    the newest first."""
    since, stuck_before = now - LOOK_BACK, datetime.now(UTC) - STUCK
    answered, moved = await _bookings(session, specs, await company_names(session, soon), now)
    asked = {"since": since, "now": now, "stuck_before": stuck_before}
    found = {
        (note.source, note.source_id): note
        for note in (
            *await store.copied_calls(session, soon, **asked),
            *await store.copied_meetings(session, soon, **asked, moved_here=moved),
        )
    }
    ours = [
        *await store.sent_notes(session, await store.sent_here(session, soon, since=since)),
        *await store.follow_up_notes(session, answered),
    ]
    done = {
        (source, source_id)
        for source in {note.source for note in ours}
        for source_id in await store.settled(
            session,
            source,
            {note.source_id for note in ours if note.source == source},
            stuck_before,
        )
    }
    # A call sent from Contour HQ is in HubSpot's copy too: the rep's own words win.
    for note in ours:
        if (note.source, note.source_id) not in done:
            found[note.source, note.source_id] = note
    return sorted(
        (note for note in found.values() if worth_reading(note)),
        key=lambda note: (soon[note.company_key], note.company_key, -note.said_at.timestamp()),
    )


# --- Reading them --------------------------------------------------------------------------------


@dataclass
class Done:
    """What one start of the job did."""

    companies: int = 0  # met soon
    notes: int = 0  # that nobody had read
    read: int = 0
    promises: int = 0
    failed: int = 0
    stopped: str | None = None  # why the rest wasn't read: a code, like "cap"

    def count(self, one: NoteRead) -> None:
        if one.promises is not None:
            self.read += 1
            self.promises += one.promises
        else:
            self.failed += one.why_not != TAKEN.why_not

    def log_extra(self) -> dict[str, int | str | bool | None]:
        return {
            "companies": self.companies,
            "notes": self.notes,
            "read": self.read,
            "promises": self.promises,
            "failed": self.failed,
            "stopped": self.stopped,
        }


async def _read_each(
    app: FastAPI, notes: Sequence[Note], settings: Settings, done: Done, now: datetime
) -> None:
    """Reads the notes one after the other, as far as the helper may ask."""
    if not notes:
        return
    sessions = sessions_of(app)
    async with sessions() as session:
        named = await read_company_names(session)
    reader = Reader(sessions, lambda: claude_of(app), named)
    failed_in_a_row = 0
    for note in notes:
        async with sessions() as session:
            gate = await may_ask(session, settings, "promises", now=now)
        if not gate.ok:
            done.stopped = gate.code
            return
        one = await reader.read(note, settings, Budget(cap_usd=gate.left_usd, max_searches=0))
        done.count(one)
        if one.promises is not None:
            failed_in_a_row = 0
        elif one.why_not != TAKEN.why_not:
            failed_in_a_row += 1
        if one.why_not in NOT_THE_NOTE or failed_in_a_row == IN_A_ROW:
            done.stopped = one.why_not
            return


def _specs(app: FastAPI) -> list[AppSpec]:
    return list(getattr(app.state, "apps", []))


def _source(app: FastAPI) -> MeetingSource:
    """The app's meeting reads, as Meetings uses them."""
    found: MeetingSource | None = getattr(app.state, "meeting_source", None)
    return found or MeetingSource()


async def read_all(app: FastAPI, settings: Settings, now: datetime | None = None) -> Done:
    """One start of the job, to the end."""
    now = now or datetime.now(UTC)
    sessions = sessions_of(app)
    done = Done()
    tasks = TasksChecked()
    try:
        async with sessions() as session:
            # What a restart left half read is free to be read again.
            clock = datetime.now(UTC)
            await store.fail_stuck(session, before=clock - STUCK, why=STOPPED, now=clock)
            await session.commit()
            soon = await met_soon(session, _specs(app), _source(app), now)
            notes = await notes_to_read(session, _specs(app), soon, now)
        done.companies, done.notes = len(soon), len(notes)
        await _read_each(app, notes, settings, done, now)
        tasks = await check_tasks(app, sessions, soon, since=now - LOOK_BACK, every_task=True)
    except Exception:
        log.exception("promises_failed", extra=done.log_extra())
        return done
    log.info("promises_done", extra={**done.log_extra(), **tasks.log_extra()})
    return done


# --- After a send --------------------------------------------------------------------------------

type Find = Callable[[AsyncSession], Awaitable[Sequence[Note]]]


async def _read_now(app: FastAPI, find: Find) -> Done:
    """Reads what was just sent, if the helper may ask now, and looks at that company's tasks."""
    sessions = sessions_of(app)
    done = Done()
    try:
        settings, now = await _settings(app), _now(app)
        async with sessions() as session:
            gate = await may_ask(session, settings, "promises", now=now)
            # Nothing is kept as read while it may not ask: the job finds the note later.
            notes = [note for note in await find(session) if worth_reading(note)] if gate.ok else []
        await _read_each(app, notes, settings, done, now)
        if done.read:
            at = {note.company_key for note in notes}
            await check_tasks(app, sessions, at, since=now - LOOK_BACK)
    except Exception:
        log.exception("promises_after_send_failed")
    return done


def _soon(app: FastAPI, find: Find) -> asyncio.Task[Done] | None:
    """Starts that work in the background. Never waits, never raises. The task comes back for a
    test, or None when the backend is stopping."""
    state = _state(app)
    if state.stopping:
        return None
    with work.doing(work.Work(lane="jobs", behind=True)):
        task = asyncio.create_task(_read_now(app, find), name="promises-after-send")
    state.after.add(task)
    task.add_done_callback(state.after.discard)
    return task


def note_sent(app: FastAPI, note_id: uuid.UUID) -> asyncio.Task[Done] | None:
    """A call or a meeting logged in Contour HQ is in HubSpot."""

    async def find(session: AsyncSession) -> Sequence[Note]:
        return await store.sent_notes(session, [note_id])

    return _soon(app, find)


def meeting_went(app: FastAPI, went: MeetingWent) -> asyncio.Task[Done] | None:
    """ "How did it go?" was answered, and HubSpot has the answer (`core/booked_meetings.py`)."""
    if went.went != "held":
        return None

    async def find(session: AsyncSession) -> Sequence[Note]:
        names = await company_names(session, [went.company_id])
        name = names.get(went.company_id) or went.company_name
        if not name:
            return []
        return await store.follow_up_notes(
            session,
            [
                Answered(
                    booking_id=went.booking_id,
                    company_key=went.company_id,
                    company_name=name,
                    starts_at=went.starts_at,
                    user_id=went.user_id,
                    meeting_id=went.hubspot_meeting_id,
                )
            ],
        )

    return _soon(app, find)


# --- The schedule --------------------------------------------------------------------------------


def _running(app: FastAPI) -> bool:
    job = _state(app).job
    return job is not None and not job.done()


async def start_job(context: JobContext) -> JobResult:
    app, today = context.app, context.now.astimezone(MELBOURNE).date()
    if today.weekday() >= 5:
        raise JobSkipped(WEEKEND)
    settings = await _settings(app)
    if _running(app):
        raise JobSkipped(STILL_RUNNING)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    async with sessions_of(app)() as session:
        gate = await may_ask(session, settings, "promises", now=context.now)
    if not gate.ok:
        raise JobSkipped(gate.words or "")
    _state(app).job = asyncio.create_task(read_all(app, settings, context.now), name="promises")
    return JobResult(ref=f"promises:{today.isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    app, now = context.app, context.now
    settings = await _settings(app)
    async with sessions_of(app)() as session:
        gate = await may_ask(session, settings, "promises", now=now)
        left = max(Decimal(0), await daily_left(session, settings))
        soon = await met_soon(session, _specs(app), _source(app), now)
        notes = len(await notes_to_read(session, _specs(app), soon, now))
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=None if gate.ok else gate.words,
        typical_usd=min(gate.left_usd, TYPICAL_USD * notes) if gate.ok else zero,
        worst_usd=gate.left_usd if gate.ok and notes else zero,
        cap_usd=settings.ai_promises_cap_usd,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a note (TBC), for {notes} "
            f"{'note' if notes == 1 else 'notes'} about {len(soon)} "
            f"{'company' if len(soon) == 1 else 'companies'} you meet in the next 7 days, inside "
            "What we promised's own limit for the day."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Reads the notes of calls and meetings with each company you meet in the next 7 days, and "
        "lists what Contour said it would do. Each note is read once. The list shows on the "
        "meeting, on its pre-read and in its brief."
    )


JOBS: Final = (
    JobSpec(
        key=JOB,
        project="companies",
        title="What we promised: promises in your notes",
        start=start_job,
        running=job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 35)), enabled=False
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=("companies.meetings",),  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage("/assistant/meetings", ("companies.meetings",)),),
    ),
)


async def stop_promises(app: FastAPI) -> None:
    """When the backend stops: nothing new is read, and a note being read is free to be read again
    (`promises.STOPPED`)."""
    state = _state(app)
    state.stopping = True
    going = [task for task in (state.job, *state.after) if task is not None and not task.done()]
    for task in going:
        task.cancel()
    await asyncio.gather(*going, return_exceptions=True)
