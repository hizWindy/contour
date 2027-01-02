"""When the week's summary is written (PLAN-V41 T2-6, choices 18 and 41). Nobody waits for it: the
page only reads what is saved. There are three ways in:

- **The job** `companies.week_summaries`, each weekday at 6:40 Melbourne time: this week's for each
  person with a client meeting still to come, and on a Friday next week's too. It first waits for
  What we promised to end, 10 minutes at most, so it reads the morning's new promises. Off until a
  person switches it on in Admin, Schedules.
- **After a change.** Calendar says when a meeting is booked, moved or cancelled, and each read of
  HubSpot's meetings says that it is done (`core/booked_meetings.py`). `look` then compares the
  week's meetings with the ones the summary was written from (`MyWeek.fingerprint`: which ones,
  when, and what they are about). It is written again 3 minutes after the last change, 4 times a
  day at most. A timer that a restart lost starts again with the next read, and until then the page
  says that meetings changed, because it compares them itself.
- **"Write it again"** on Calendar (`api_week_summary.py`), 6 times a day at most.

For each summary (`WeekSummaryRunner`), code reads everything it knows (`week_summary_gather.py`),
then Claude is asked once (`week_summary.py`), inside the helper's own cap for the day.

**When it can't be written,** the text from before stays, with one plain line that says why. One
person's fault never stops the next. Log lines hold counts and codes only: never a name.
"""

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final

from fastapi import FastAPI

from apps.companies import promises_job
from apps.companies import week_summary_store as store
from apps.companies.ai_tasks import WEEK_SUMMARY
from apps.companies.prep import claude_words
from apps.companies.week_summary import (
    Request,
    Summary,
    WeekSummaryAnswer,
    build_request,
    check_answer,
    prompt,
)
from apps.companies.week_summary_gather import (
    WEEK_DAYS,
    Person,
    gather,
    monday_of,
    now_of,
    read_week,
    specs_of,
    to_save,
    written_of,
)
from apps.companies.weekly_report import claude_of, sessions_of
from core import work
from core.ai_notes import MELBOURNE, GateCode, daily_left, may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.auth.models import User
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeError, Reply, SecondTry, after_cut_off, configure_claude
from core.config import Settings
from core.person_zone import zone_for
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
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "week_summary"  # in the request log, which the helper's day cap reads
JOB: Final = "companies.week_summaries"
PAGE_LINK: Final = "/calendar"  # where the summary opens (`summary_link`)
STEPS: Final = 2  # reading the meetings, then writing
FRIDAY: Final = 4
TYPICAL_USD: Final = Decimal("0.03")  # one summary (TBC): the plan counts US$7 a month for 10

STUCK: Final = timedelta(minutes=5)  # one still being written after this was left by a restart
SETTLES: Final = timedelta(minutes=3)  # from the last change to writing it again
PROMISES_WAIT: Final = timedelta(minutes=10)
LOOK_EVERY: Final = timedelta(seconds=2)  # while it waits for What we promised
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------
# Why there is no new text. The page adds what it shows in its place.

OFF: Final = "AI is off for this."
CAP_REACHED: Final = "The week's summary has reached its AI limit for today."
DAILY_LIMIT: Final = "Claude has reached today's limit for all of Contour."
INCOMPLETE: Final = "Claude's answer came back incomplete."
NOTHING_KEPT: Final = "What AI wrote didn't pass our checks."
STOPPED: Final = "Contour stopped while this was being written."
STUCK_WORDS: Final = "Contour restarted while this was being written."
SERVER_FAULT: Final = "Something went wrong on our side while this was being written."
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude was busy.",
    "unreachable": "Our server couldn't reach Claude.",
    "claude_setup": "Claude isn't set up correctly. An admin needs to check the Claude key.",
    "timeout": "Claude took too long to answer.",
    "claude_error": "Claude couldn't write this.",
}
GATE_WORDS: Final[Mapping[GateCode, str]] = {
    "off": OFF,
    "cap": CAP_REACHED,
    "daily_limit": DAILY_LIMIT,
}

WEEKEND: Final = "It's the weekend. The week's summaries are written on weekdays."
NOBODY: Final = (
    "Nobody gets a summary yet. They are for people with Meetings and Calendar: an admin can set "
    "that up in Admin, People."
)
STILL_RUNNING: Final = "This morning's summaries are still being written."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


def summary_link(week_start: date) -> str:
    """The week's Summary, open on Calendar."""
    return f"{PAGE_LINK}?summary={week_start.isoformat()}"


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


# --- Asking Claude --------------------------------------------------------------------------------


class NotWritten(Exception):
    """There is no new text. The reason in plain words, its code, and whether it was one of the
    day's tries: Claude did answer, and nothing in it could be used."""

    def __init__(self, detail: str, *, code: str, counts: bool = False) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code
        self.counts = counts


async def _ask(
    app: FastAPI,
    row_id: uuid.UUID,
    budget: Budget,
    *,
    text: str,
    task: AITaskSettings,
    again: SecondTry | None = None,
) -> Reply[WeekSummaryAnswer]:
    """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
    budget.check()
    instructions = prompt()
    with work.waiting_as(f"week_summary:{row_id}"):
        reply = await claude_of(app).ask(
            system=instructions.text,
            prompt=text,
            form=WeekSummaryAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    async with sessions_of(app)() as session:
        # No subject: the request log never names a person or a company for this helper.
        log_reply(
            session, reply, app=APP, step=STEP, job_id=row_id, prompt_version=instructions.version
        )
        await store.add_cost(session, row_id, reply.cost_usd)
        await session.commit()
    return reply


async def ask_summary(
    app: FastAPI, row_id: uuid.UUID, request: Request, settings: Settings, budget: Budget
) -> Summary:
    """Claude's summary of one person's week, checked. `NotWritten` when there is none to use."""
    task = ai_task_settings(settings, WEEK_SUMMARY)
    try:
        reply = await _ask(app, row_id, budget, text=request.text, task=task)
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            text = request.text if again is not None else request.text + FORM_MISS
            reply = await _ask(app, row_id, budget, text=text, task=task, again=again)
    except BudgetSpent as error:
        daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
        words = DAILY_LIMIT if daily else CAP_REACHED
        raise NotWritten(words, code="daily_limit" if daily else "cap") from error
    except ClaudeError as error:
        # The technical words go to the log; the page gets plain ones.
        log.warning("week_summary_no_answer", extra={"id": str(row_id), "why": str(error)})
        code, _ = claude_words(error)
        raise NotWritten(CLAUDE_WORDS[code], code=code) from error
    if reply.parsed is None:
        raise NotWritten(INCOMPLETE, code="incomplete", counts=True)
    summary = await asyncio.to_thread(check_answer, reply.parsed, request)
    if summary.empty:
        raise NotWritten(NOTHING_KEPT, code="checks", counts=True)
    return summary


# --- Writing one, and waiting after a change ------------------------------------------------------

type PersonWeek = tuple[uuid.UUID, date]


@dataclass(frozen=True)
class Waiting:
    """A week whose meetings changed: it is written again when its timer ends."""

    timer: asyncio.Task[None]
    fingerprint: str  # of the meetings at the last look


class WeekSummaryRunner:
    """Writes summaries, knows which are being written in this backend, and waits after a change
    until the meetings have settled. `settles` is for a test."""

    def __init__(self, app: FastAPI, *, settles: timedelta = SETTLES) -> None:
        self._app = app
        self._settles = settles
        self._tasks: dict[uuid.UUID, asyncio.Task[bool]] = {}
        self._busy: set[uuid.UUID] = set()
        self._looks: set[asyncio.Task[None]] = set()
        self._waiting: dict[PersonWeek, Waiting] = {}
        self._stopping = False

    def running(self, row_id: uuid.UUID) -> bool:
        task = self._tasks.get(row_id)
        return (task is not None and not task.done()) or row_id in self._busy

    def start(
        self, row_id: uuid.UUID, person: Person, monday: date, settings: Settings, now: datetime
    ) -> asyncio.Task[bool]:
        """Writes one in the background ("Write it again")."""
        task = asyncio.create_task(
            self.run(row_id, person, monday, settings, now), name=f"week-summary-{row_id}"
        )
        self._tasks[row_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(row_id, None))
        return task

    def look(self, user_id: uuid.UUID | None = None, starts_at: datetime | None = None) -> None:
        """A meeting of this person changed, or anybody's did (None). `starts_at`: when one they
        booked here starts, so a week with no summary yet gets one too. It only starts a look in
        the background, in the jobs' lane and behind the others."""
        if self._stopping:
            return
        with work.doing(work.Work(lane="jobs", behind=True)):
            task = asyncio.create_task(self._look(user_id, starts_at), name="week-summaries-look")
        self._looks.add(task)
        task.add_done_callback(self._looks.discard)

    async def wait(self) -> None:
        """Waits for every look, every timer and every summary (tests)."""
        while going := [*self._looks, *self._tasks.values(), *self._timers()]:
            await asyncio.gather(*going, return_exceptions=True)

    async def stop(self, *, wait_seconds: float = 5.0) -> None:
        """Stops everything this runner started, for a clean shutdown. A summary that is being
        written keeps the text from before, and says so in plain words (`STOPPED`)."""
        self._stopping = True
        going: list[asyncio.Task[Any]] = [*self._looks, *self._timers(), *self._tasks.values()]
        for task in going:
            task.cancel()
        if going:
            await asyncio.wait(going, timeout=wait_seconds)

    def _timers(self) -> list[asyncio.Task[None]]:
        return [one.timer for one in self._waiting.values()]

    # After a change

    async def _look(self, user_id: uuid.UUID | None, starts_at: datetime | None) -> None:
        """Compares each saved summary of this week and later with the meetings as they are now.
        One that differs is marked, and its timer starts again. Never raises."""
        try:
            settings = await _settings(self._app)
            if not settings.ai_week_summary_enabled:
                return
            now, sessions = now_of(self._app), sessions_of(self._app)
            # A person's own week can end some hours after Melbourne's.
            since = monday_of(now.astimezone(MELBOURNE).date() - timedelta(days=1))
            async with sessions() as session:
                weeks = await store.saved_weeks(session, since, user_id=user_id)
                if user_id is not None and starts_at is not None:
                    zone = await zone_for(session, specs_of(self._app), user_id)
                    booked = monday_of(starts_at.astimezone(zone).date())
                    if booked == monday_of(now.astimezone(zone).date()):
                        weeks.append((user_id, booked))
            for person, monday in dict.fromkeys(weeks):
                await self._compare(person, monday, now)
        except Exception as error:
            log.warning("week_summary_look_failed", extra={"error": type(error).__name__})

    async def _compare(self, user_id: uuid.UUID, monday: date, now: datetime) -> None:
        key = (user_id, monday)
        async with sessions_of(self._app)() as session:
            user = await session.get(User, user_id)
            if user is None or not store.gets_summary(user):
                return
            row = await store.of_week(session, user_id, monday)
            mine = await read_week(session, self._app, Person.of(user), monday)
            if (row is not None and row.fingerprint == mine.fingerprint) or not mine.to_come(now):
                if row is not None and row.changed_at is not None:
                    await store.mark_changed(session, user_id, monday, None)  # it changed back
                    await session.commit()
                self._forget(key)
                return
            await store.mark_changed(session, user_id, monday, now)
            await session.commit()
        waiting = self._waiting.get(key)
        if waiting is None or waiting.fingerprint != mine.fingerprint:
            self._start_timer(key, mine.fingerprint)

    def _forget(self, key: PersonWeek) -> None:
        waiting = self._waiting.pop(key, None)
        if waiting is not None:
            waiting.timer.cancel()

    def _start_timer(self, key: PersonWeek, fingerprint: str) -> None:
        """From now on, until the meetings have settled."""
        self._forget(key)
        if not self._stopping:
            timer = asyncio.create_task(self._when_settled(key), name="week-summary-settles")
            self._waiting[key] = Waiting(timer, fingerprint)

    async def _when_settled(self, key: PersonWeek) -> None:
        await asyncio.sleep(self._settles.total_seconds())
        waiting = self._waiting.pop(key)  # from here on, a new change starts its own timer
        try:
            await self._write_again(key, waiting.fingerprint)
        except Exception as error:
            log.warning("week_summary_change_failed", extra={"error": type(error).__name__})

    async def _write_again(self, key: PersonWeek, fingerprint: str) -> None:
        """The meetings have settled: the week is written again, unless the day's 4 are used."""
        app, (user_id, monday) = self._app, key
        settings, now = await _settings(app), now_of(app)
        if not settings.ai_week_summary_enabled:
            return
        async with sessions_of(app)() as session:
            user = await session.get(User, user_id)
            row = await store.of_week(session, user_id, monday)
            if user is None or not store.gets_summary(user):
                return
            if row is not None and row.status == "drafting" and row.started_at >= now - STUCK:
                self._start_timer(key, fingerprint)  # one is being written: after it
                return
            if row is not None and row.changed_at is None:
                return  # it was written again in the meantime
            taken = await store.take(
                session, user_id, monday, "change", now=now, stuck_before=now - STUCK
            )
            person = Person.of(user)
            await session.commit()
        if taken is not None:
            await self.run(taken, person, monday, settings, now)

    # Writing one

    async def run(
        self, row_id: uuid.UUID, person: Person, monday: date, settings: Settings, now: datetime
    ) -> bool:
        """Writes one summary to the end. Whether it went well. It never raises: after a problem
        the row keeps the text from before, with one plain line."""
        self._busy.add(row_id)
        try:
            return await self._run(row_id, person, monday, settings, now)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(row_id, NotWritten(STOPPED, code="stopped")))
            raise
        except NotWritten as error:
            await self._fail(row_id, error)
        except Exception:
            log.exception("week_summary_failed", extra={"id": str(row_id)})
            with contextlib.suppress(Exception):
                await self._fail(row_id, NotWritten(SERVER_FAULT, code="server"))
        finally:
            self._busy.discard(row_id)
        return False

    async def _fail(self, row_id: uuid.UUID, why: NotWritten) -> None:
        async with sessions_of(self._app)() as session:
            await store.fail(
                session,
                row_id,
                why.detail,
                code=why.code,
                counts=why.counts,
                now=now_of(self._app),
            )
            await session.commit()

    async def _run(
        self, row_id: uuid.UUID, person: Person, monday: date, settings: Settings, now: datetime
    ) -> bool:
        app, sessions = self._app, sessions_of(self._app)
        async with sessions() as session:
            gate = await may_ask(session, settings, "week_summary", now=now)
        if not gate.ok:
            raise NotWritten(GATE_WORDS.get(gate.code, gate.words or OFF), code=gate.code)
        found = await gather(app, person, monday, settings, now)
        async with sessions() as session:
            if not found.week.meetings:
                saved = await store.keep_as_it_is(
                    session, row_id, fingerprint=found.mine.fingerprint, now=now_of(self._app)
                )
            else:
                saved = await store.reading_done(session, row_id)
            await session.commit()
        if not saved or not found.week.meetings:
            return saved  # False: the person was deleted, or another start took it over
        request = await asyncio.to_thread(
            build_request,
            found.week,
            names_ok=settings.hubspot_names_to_claude_ok,
            candidates=found.names,
        )
        budget = Budget(cap_usd=gate.left_usd, max_searches=0)
        summary = await ask_summary(app, row_id, request, settings, budget)
        today = now.astimezone(found.mine.zone).date()
        async with sessions() as session:
            before = written_of(await store.of_week(session, person.user_id, monday))
            lines, sources = to_save(summary, found, before, today)
            saved = await store.finish(
                session,
                row_id,
                headline=summary.week,
                meetings=[one.model_dump(mode="json") for one in lines],
                sources=[one.model_dump(mode="json") for one in sources],
                facts={
                    "meetings": len(found.mine.items),
                    "asked": len(found.week.meetings),
                    "known": sum(len(one.known) for one in found.week.meetings),
                    "suggestions": sum(one.suggestion is not None for one in lines),
                    "refused": summary.refused,
                    "dropped": summary.dropped,
                    "names_ok": settings.hubspot_names_to_claude_ok,
                    "prompt_version": prompt().version,
                },
                tasks_missing=found.tasks_missing,
                copied_at=found.copied_at,
                fingerprint=found.mine.fingerprint,
                now=now_of(self._app),
            )
            await session.commit()
        return saved


def week_summary_runner(app: FastAPI) -> WeekSummaryRunner:
    """The app's runner, made on first use. The backend stops it when it stops."""
    runner: WeekSummaryRunner | None = getattr(app.state, "week_summary_runner", None)
    if runner is None:
        runner = WeekSummaryRunner(app)
        app.state.week_summary_runner = runner
    return runner


def meetings_changed(
    app: FastAPI,
    settings: Settings,
    user_id: uuid.UUID | None = None,
    starts_at: datetime | None = None,
) -> None:
    """A meeting was booked, moved or cancelled here, or HubSpot's meetings were just read (see
    `WeekSummaryRunner.look`). Nothing starts while the helper is off. It never waits."""
    if settings.ai_week_summary_enabled:
        week_summary_runner(app).look(user_id, starts_at)


# --- The job --------------------------------------------------------------------------------------


def _going(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "week_summaries_job", None)
    return found if found is not None and not found.done() else None


def _running(app: FastAPI) -> bool:
    return _going(app) is not None


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


@dataclass
class Done:
    """What one start of the job did, in numbers."""

    people: int = 0
    written: int = 0
    skipped: int = 0  # no client meeting still to come, or written today already
    failed: int = 0  # the text from before stays: the log says why
    left: int = 0  # not reached: the helper's cap for the day, or the daily limit

    def log_extra(self) -> dict[str, int]:
        return {
            "people": self.people,
            "written": self.written,
            "skipped": self.skipped,
            "failed": self.failed,
            "left": self.left,
        }


def mondays_of(today: date) -> tuple[date, ...]:
    """The weeks a start of the job writes: this one, and on a Friday the next one too."""
    monday = monday_of(today)
    following = monday + timedelta(days=WEEK_DAYS)
    return (monday, following) if today.weekday() == FRIDAY else (monday,)


async def after_promises(context: JobContext, *, most: timedelta = PROMISES_WAIT) -> bool:
    """Waits while What we promised is reading this morning's notes. Whether it has ended."""
    began = asyncio.get_running_loop().time()
    while await promises_job.job_running(context):
        if asyncio.get_running_loop().time() - began >= most.total_seconds():
            log.info("week_summaries_did_not_wait_longer")
            return False
        await asyncio.sleep(LOOK_EVERY.total_seconds())
    return True


async def write_all(app: FastAPI, settings: Settings, now: datetime) -> Done:
    """Everyone's week, one person after the other: this week's first, then next week's."""
    sessions, runner = sessions_of(app), week_summary_runner(app)
    async with sessions() as session:
        people = [Person.of(user) for user in await store.people(session)]
    done = Done(people=len(people))
    todo = [
        (person, monday)
        for monday in mondays_of(now.astimezone(MELBOURNE).date())
        for person in people
    ]
    for number, (person, monday) in enumerate(todo):
        try:
            async with sessions() as session:
                if not (await may_ask(session, settings, "week_summary", now=now)).ok:
                    done.left = len(todo) - number
                    break
                mine = await read_week(session, app, person, monday)
                taken = None
                if mine.to_come(now):
                    taken = await store.take(
                        session, person.user_id, monday, "job", now=now, stuck_before=now - STUCK
                    )
                    await session.commit()
        except Exception:
            log.exception("week_summary_person_failed")
            done.failed += 1
            continue
        if taken is None:
            done.skipped += 1
        elif await runner.run(taken, person, monday, settings, now):
            done.written += 1
        else:
            done.failed += 1
    log.info("week_summaries_done", extra=done.log_extra())
    return done


async def _write_all_after(context: JobContext, settings: Settings) -> Done:
    await after_promises(context)
    return await write_all(context.app, settings, context.now)


async def start_job(context: JobContext) -> JobResult:
    app, today = context.app, context.now.astimezone(MELBOURNE).date()
    if today.weekday() > FRIDAY:
        raise JobSkipped(WEEKEND)
    settings = await _settings(app)
    if _running(app):
        raise JobSkipped(STILL_RUNNING)
    async with sessions_of(app)() as session:
        gate = await may_ask(session, settings, "week_summary", now=context.now)
        people = await store.people(session)
    if not gate.ok:
        raise JobSkipped(gate.words or OFF)
    if not people:
        raise JobSkipped(NOBODY)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    app.state.week_summaries_job = asyncio.create_task(
        _write_all_after(context, settings), name="week-summaries"
    )
    return JobResult(ref=f"week-summaries:{today.isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    app, now = context.app, context.now
    settings = await _settings(app)
    async with sessions_of(app)() as session:
        gate = await may_ask(session, settings, "week_summary", now=now)
        left = max(Decimal(0), await daily_left(session, settings))
        people = len(await store.people(session))
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=gate.words if not gate.ok else None if people else NOBODY,
        typical_usd=min(gate.left_usd, TYPICAL_USD * people) if gate.ok else zero,
        worst_usd=gate.left_usd if gate.ok and people else zero,
        cap_usd=settings.ai_week_summary_cap_usd,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a person (TBC), for {people} "
            f"{'person' if people == 1 else 'people'}, and twice that on a Friday, when next week "
            "is written too. Inside the week's summary's own limit for the day. Someone with no "
            "client meeting still to come costs nothing."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Writes each person's summary of their client meetings this week: what each one is about, "
        "and one suggestion from what we know. On a Friday it writes next week's too. It shows on "
        "Calendar, under Summary."
    )


JOBS: Final = (
    JobSpec(
        key=JOB,
        project="companies",
        title="Your week: each person's client meetings, summed up",
        start=start_job,
        running=job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 40)), enabled=False
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=("companies.meetings",),  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage(PAGE_LINK, ("calendar.book",)),),
    ),
)


async def stop_week_summaries(app: FastAPI) -> None:
    """When the backend stops: the job stops, and so does everything the runner started."""
    task = _going(app)
    if task is not None:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    runner: WeekSummaryRunner | None = getattr(app.state, "week_summary_runner", None)
    if runner is not None:
        await runner.stop()
