"""Plan my day, made (PLAN-V41 T3-5, choices 37 and 41). There are two ways in:

- **The job** `companies.day_plans`, each weekday at 6:55 Melbourne time, before the day starts.
  Off until a person switches it on in Admin, Schedules. It plans the day of everyone with a
  HubSpot user who can do a task in Contour (`day_plan_store.gets_plan`), one after the other.
- **"Plan the rest of my day"** on Tasks (`api_day_plan.py`): a person's own day, from now, 6 times
  a day at most.

For each person (`DayPlanRunner`):

1. Their late and due tasks are read from HubSpot, and the busy times from their own Outlook
   calendar, side by side. Each gets 10 seconds. No database connection waits for HubSpot.
2. Our own tables add their client meetings of the day, and what we know about each task's company.
3. Code's plan is saved (`day_plan.fit`), so Tasks has something to show at once.
4. Claude puts the tasks in order, when the helper is on and inside its caps (`day_plan.ask_order`),
   and there are two tasks or more with room for one. If it can't, code's plan stays, with one plain
   line that says why.

**When HubSpot doesn't answer,** the plan has the meetings and the gaps, and says that the tasks are
missing. Claude isn't asked. "Try again" on Tasks, and "Run now" in Admin, make it again.

**When Outlook doesn't answer,** or isn't connected, the plan goes by the client meetings alone. A
failure is said in one plain line. No connection isn't a failure, so it says nothing.

It only reads HubSpot and Outlook. One person's fault never stops the next. Log lines hold counts
and codes only: never a name.
"""

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Final
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import day_plan_store as store
from apps.companies.day_plan import (
    CAP_REACHED,
    DAILY_LIMIT,
    OFF,
    TASKS_MOST,
    Day,
    NextMeeting,
    NoOrder,
    Order,
    Plan,
    PlanMeeting,
    Promised,
    Taken,
    TaskFacts,
    all_taken,
    ask_order,
    build_request,
    fit,
    free_gaps,
    in_page_order,
    own_order,
    prompt,
    typed_texts,
    working_day,
)
from apps.companies.helper_models import Promise
from apps.companies.known_names import NO_NAMES, candidates_for
from apps.companies.meeting_range import (
    Asking,
    ClientMeeting,
    client_meetings_between,
    days_from,
)
from apps.companies.meeting_store import MeetingSource, ShortForm, company_names
from apps.companies.tasks_page import TasksCopy
from apps.companies.weekly_compare import copied_at
from apps.companies.weekly_report import claude_of, sessions_of
from core.ai_notes import MELBOURNE, Gate, GateCode, daily_left, may_ask
from core.apps import AppSpec
from core.auth.models import User
from core.booked_meetings import BookingRow
from core.claude.budget import Budget
from core.claude.client import configure_claude
from core.config import Settings
from core.hubspot.client import HubSpotError
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.tasks import OpenTask, TaskItem, TaskRead, open_tasks
from core.own_bookings import FAILED_WORDS, BusyTimes, busy_times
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

log = logging.getLogger(__name__)

JOB: Final = "companies.day_plans"
PAGE_LINK: Final = "/assistant/tasks"  # where the plan shows
TICKS: Final = ("companies.call_logs", "companies.meetings")  # either one opens Tasks
TYPICAL_USD: Final = Decimal("0.025")  # the plan's estimate: about US$5 a month for 10 (TBC)
READ_SECONDS: Final = 10.0  # the most one read of HubSpot or Outlook may take, as in First calls
# A few more than a plan takes: some of them may have been done here a moment ago.
TASKS_READ: Final = TASKS_MOST + 10
STEPS: Final = 2  # reading the tasks, then putting them in order
STUCK: Final = timedelta(minutes=5)  # a plan still being made after this was left by a restart
SATURDAY: Final = 5

# --- Words for a person (plain words: never a setting's name) -------------------------------------

STOPPED: Final = "Contour stopped while your day was being planned. Plan it again."
STUCK_WORDS: Final = "Contour restarted while your day was being planned. Plan it again."
SERVER_FAULT: Final = "Something went wrong on our side, so your day wasn't planned. Plan it again."
GATE_WORDS: Final[Mapping[GateCode, str]] = {
    "off": OFF,
    "cap": CAP_REACHED,
    "daily_limit": DAILY_LIMIT,
}

WEEKEND: Final = "It's the weekend. Days are planned on weekdays."
DAY_OVER: Final = "The working day is over. Days are planned in working hours."
NOBODY: Final = (
    "Nobody gets a plan yet. They are for people with a HubSpot user and Call logs or Meetings: an "
    "admin can set that up in Admin, People."
)
NO_HUBSPOT: Final = "HubSpot isn't connected, so there are no tasks to plan."
STILL_RUNNING: Final = "This morning's plans are still being made."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."


# --- Who, and which hours ------------------------------------------------------------------------


@dataclass(frozen=True)
class Person:
    """Whose day it is."""

    user_id: uuid.UUID
    name: str
    owner_id: str  # their HubSpot owner

    @classmethod
    def of(cls, user: User) -> "Person":
        return cls(user.id, user.name, user.hubspot_owner_id or "")


@dataclass(frozen=True)
class Hours:
    """What is left of a person's working day."""

    today: date  # Melbourne's day, as on Tasks
    zone: ZoneInfo  # the person's own clock
    starts_at: datetime
    ends_at: datetime

    @property
    def weekend(self) -> bool:
        return self.today.weekday() >= SATURDAY

    @property
    def over(self) -> bool:
        return self.starts_at >= self.ends_at


async def hours_of(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    user_id: uuid.UUID | None,
    settings: Settings,
    now: datetime,
) -> Hours:
    """The person's working day, from now on, by Calendar's own hours and their own time zone."""
    zone = await zone_for(session, specs, user_id)
    today = now.astimezone(MELBOURNE).date()
    starts_at, ends_at = working_day(
        today, now, zone, start=settings.calendar_day_start, end=settings.calendar_day_end
    )
    return Hours(today, zone, starts_at, ends_at)


def specs_of(app: FastAPI) -> list[AppSpec]:
    return list(getattr(app.state, "apps", []))


# --- Their tasks, from HubSpot -------------------------------------------------------------------


@dataclass(frozen=True)
class TasksRead:
    """A person's tasks for the day, in the Tasks page's order. `unread`: HubSpot didn't answer, so
    they are missing, not absent."""

    tasks: tuple[OpenTask, ...] = ()
    more: int = 0  # late ones past the 15, left out
    unread: bool = False


def laid_over(
    read: TaskRead, changed: Iterable[TaskItem], owner_id: str, before: datetime
) -> TasksRead:
    """HubSpot's answer with the changes of the last 2 minutes made here, which its search may not
    show yet: a task done or moved on is out, and a new one or one brought forward is in."""
    tasks = {task.id: task for task in read.tasks}
    for item in changed:
        known = tasks.pop(item.id, None)
        if item.done or item.owner_id != owner_id or item.due_at is None or item.due_at >= before:
            continue
        tasks[item.id] = OpenTask(
            id=item.id,
            subject=item.subject,
            kind=item.kind,
            status=item.status,
            priority=item.priority,
            due_at=item.due_at,
            owner_id=owner_id,
            company_id=item.company_id or (known.company_id if known is not None else None),
            url=item.url,
        )
    latest = sorted(tasks.values(), key=lambda one: (one.due_at, len(one.id), one.id), reverse=True)
    kept = latest[:TASKS_MOST]
    return TasksRead(tuple(reversed(kept)), read.more + len(latest) - len(kept))


async def tasks_due(app: FastAPI, owner_id: str, now: datetime) -> TasksRead:
    """The owner's open HubSpot tasks that are late or due today (Melbourne's day). Call it with no
    database connection held. Never raises."""
    tomorrow = now.astimezone(MELBOURNE).date() + timedelta(days=1)
    before = datetime.combine(tomorrow, time(0), tzinfo=MELBOURNE)
    try:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return TasksRead(unread=True)
            read = await open_tasks(hubspot, owner_id, due_before=before, limit=TASKS_READ)
    except (HubSpotError, TimeoutError) as error:
        log.warning("day_plan_tasks_unread", extra={"error": type(error).__name__})
        return TasksRead(unread=True)
    copy: TasksCopy | None = getattr(app.state, "tasks_page", None)
    return laid_over(read, copy.changed(now) if copy is not None else (), owner_id, before)


# --- When they are busy --------------------------------------------------------------------------


async def own_calendar(
    app: FastAPI, person: Person, hours: Hours, settings: Settings, now: datetime
) -> BusyTimes | None:
    """When the person's own calendar has something in their working day, with what is just before
    and after it, for its travel. None: no project tells. Never raises."""
    around = timedelta(minutes=settings.calendar_travel_minutes)
    try:
        async with asyncio.timeout(READ_SECONDS), sessions_of(app)() as session:
            return await busy_times(
                session,
                specs_of(app),
                app,
                settings,
                person.user_id,
                now,
                begins=hours.starts_at - around,
                ends=hours.ends_at + around,
            )
    except TimeoutError:
        log.warning("day_plan_calendar_unread", extra={"error": "TimeoutError"})
        return BusyTimes("failed", FAILED_WORDS)


def somewhere_else(item: ClientMeeting, office_words: Collection[str]) -> bool:
    """Whether getting to a client meeting takes travel, as free times count it: it has a place,
    and that isn't online and isn't our own office."""
    one = item.says
    if isinstance(one, BookingRow):
        if one.place_kind in ("online", "our_office"):
            return False
        if one.place_kind == "their_office":
            return True
        place = one.place
    elif isinstance(one, ShortForm) or one.where != "in_person":
        return False  # a pre-read typed by hand doesn't say where
    else:
        place = one.location
    place = (place or "").strip().casefold()
    return bool(place) and not any(
        word.strip().casefold() in place for word in office_words if word.strip()
    )


def meeting_taken(item: ClientMeeting, settings: Settings) -> Taken:
    """A client meeting as time that is taken. One with no end counts as a normal meeting."""
    starts_at, ends_at = item.says.starts_at, item.says.ends_at
    if ends_at is None or ends_at <= starts_at:
        ends_at = starts_at + timedelta(minutes=settings.calendar_meeting_minutes)
    return Taken(
        starts_at,
        ends_at,
        somewhere_else(item, settings.calendar_office_words),
        PlanMeeting(key=item.key, company_key=item.company_key, company_name=item.company_name),
    )


# --- Everything code knows about the day ---------------------------------------------------------


@dataclass(frozen=True)
class Gathered:
    day: Day
    tasks: TasksRead
    meetings: int = 0
    calendar: str | None = None  # the calendar's state, like "connected". None: no project tells
    copied_at: datetime | None = None  # how new our copy of HubSpot is

    def counts(self, plan: Plan) -> dict[str, Any]:
        """What the row keeps of it: counts and codes only, never a name."""
        return {
            "tasks": len(self.tasks.tasks),
            "more": self.tasks.more,
            "meetings": self.meetings,
            "calendar": self.calendar,
            "placed": plan.placed,
            "did_not_fit": len(plan.did_not_fit),
        }


def _source(app: FastAPI) -> MeetingSource:
    source: MeetingSource | None = getattr(app.state, "meeting_source", None)
    if source is None:
        source = MeetingSource()
        app.state.meeting_source = source
    return source


async def _todays_meetings(
    session: AsyncSession, app: FastAPI, person: Person, hours: Hours
) -> list[ClientMeeting]:
    """The person's own client meetings of the day, as Calendar shows them."""
    source = _source(app)
    asking = Asking(person.user_id, person.name, person.owner_id)
    status = await source.status(session)
    found = await client_meetings_between(
        session,
        specs_of(app),
        source=source,
        asking=asking,
        windows=[days_from(hours.today, 1, hours.zone)],
        hubspot_ready=status.state == "ready",
    )
    return [item for item in found if item.is_for("mine", asking) and not item.cancelled]


def _promised(promise: Promise, person: Person) -> Promised:
    """A promise as a task tells it. It is the person's own by the same rule as "From your call" in
    a meeting's list: the call or the meeting is theirs in HubSpot, or they logged it here."""
    return Promised(
        promise.words,
        promise.said_at.astimezone(MELBOURNE).date(),
        promise.due_on,
        mine=promise.owner_id == person.owner_id or promise.user_id == person.user_id,
        id=promise.id,
    )


async def _about(
    session: AsyncSession,
    person: Person,
    tasks: Sequence[OpenTask],
    today: Sequence[ClientMeeting],
    zone: ZoneInfo,
    now: datetime,
    *,
    promises_on: bool,
) -> tuple[list[TaskFacts], list[str]]:
    """What we know about each task, and the names of the people at the tasks' companies.
    `promises_on`: What we promised is switched on. Switched off, it says nothing anywhere."""
    names = await company_names(session, (task.company_id for task in tasks))
    if not tasks:
        return [], []
    meetings = await store.next_meetings(session, names, person.owner_id, now) if names else {}
    for item in today:  # a booking can be newer than our copy of HubSpot
        key, starts_at = item.company_key, item.says.starts_at
        if (
            key in names
            and starts_at > now
            and (key not in meetings or starts_at < meetings[key][0])
        ):
            meetings[key] = (starts_at, True)
    stages = await store.open_stages(session, names, person.owner_id) if names else {}
    kept = await store.promises_of(session, [task.id for task in tasks]) if promises_on else {}
    people = await store.people_names(session, names) if names else []
    facts: list[TaskFacts] = []
    for task in tasks:
        company = task.company_id or ""
        met, promise = meetings.get(company), kept.get(task.id)
        facts.append(
            TaskFacts(
                task=task,
                company=names.get(company),
                meeting=NextMeeting(met[0].astimezone(zone).date(), met[1]) if met else None,
                stage=stages.get(company),
                promise=_promised(promise, person) if promise is not None else None,
            )
        )
    return facts, people


def task_minutes(settings: Settings) -> dict[str, int]:
    """How long each kind of task takes, as in Settings."""
    return {
        "call": settings.plan_call_minutes,
        "email": settings.plan_email_minutes,
        "todo": settings.plan_task_minutes,
    }


async def gather(
    app: FastAPI, person: Person, hours: Hours, settings: Settings, now: datetime
) -> Gathered:
    """Everything code knows about the person's day. HubSpot and Outlook are asked side by side,
    then our own tables."""
    tasks, calendar = await asyncio.gather(
        tasks_due(app, person.owner_id, now), own_calendar(app, person, hours, settings, now)
    )
    async with sessions_of(app)() as session:
        meetings = await _todays_meetings(session, app, person, hours)
        facts, people = await _about(
            session,
            person,
            tasks.tasks,
            meetings,
            hours.zone,
            now,
            promises_on=settings.ai_promises_enabled,
        )
        copied = await copied_at(session)
    busy = [
        Taken(one.starts_at, one.ends_at, one.travel)
        for one in (calendar.times if calendar is not None else ())
    ]
    day = Day(
        today=hours.today,
        zone=hours.zone,
        starts_at=hours.starts_at,
        ends_at=hours.ends_at,
        tasks=tuple(in_page_order(facts)),
        taken=tuple(all_taken([meeting_taken(item, settings) for item in meetings], busy)),
        travel=timedelta(minutes=settings.calendar_travel_minutes),
        minutes=task_minutes(settings),
        people=tuple(people),
    )
    return Gathered(
        day=day,
        tasks=tasks,
        meetings=len(meetings),
        calendar=calendar.state if calendar is not None else None,
        copied_at=copied,
    )


# --- Making one ----------------------------------------------------------------------------------


def saved(plan: Plan) -> store.Saved:
    return store.Saved(
        items=[item.model_dump(mode="json", exclude_none=True) for item in plan.items],
        did_not_fit=[task.model_dump(mode="json", exclude_none=True) for task in plan.did_not_fit],
    )


def worth_asking(day: Day) -> bool:
    """Whether an order from Claude would change anything: two tasks or more, and room for one."""
    if len(day.tasks) < 2:
        return False
    shortest = min(day.length(facts.task.kind) for facts in day.tasks)
    return any(gap.ends_at - gap.starts_at >= timedelta(minutes=shortest) for gap in free_gaps(day))


class DayPlanRunner:
    """Makes day plans, and knows which are being made in this backend."""

    def __init__(self, app: FastAPI) -> None:
        self._app = app
        self._tasks: dict[uuid.UUID, asyncio.Task[bool]] = {}
        self._busy: set[uuid.UUID] = set()

    def running(self, plan_id: uuid.UUID) -> bool:
        task = self._tasks.get(plan_id)
        return (task is not None and not task.done()) or plan_id in self._busy

    def start(
        self, plan_id: uuid.UUID, person: Person, hours: Hours, settings: Settings, now: datetime
    ) -> asyncio.Task[bool]:
        """Makes the plan in the background ("Plan the rest of my day")."""
        task = asyncio.create_task(
            self.run(plan_id, person, hours, settings, now), name=f"day-plan-{plan_id}"
        )
        self._tasks[plan_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(plan_id, None))
        return task

    async def wait(self) -> None:
        """Waits for every plan that is being made (tests, and a clean shutdown)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks.values()), return_exceptions=True)

    async def stop(self, *, wait_seconds: float = 5.0) -> None:
        """Stops every plan this runner started, for a clean shutdown: each keeps what was saved,
        and says so in plain words (`STOPPED`)."""
        running = list(self._tasks.values())
        for task in running:
            task.cancel()
        if running:
            await asyncio.wait(running, timeout=wait_seconds)

    async def run(
        self, plan_id: uuid.UUID, person: Person, hours: Hours, settings: Settings, now: datetime
    ) -> bool:
        """Makes one plan to the end. Whether it went well. It never raises: after a problem the
        row keeps the plan that was saved last, with one plain line."""
        self._busy.add(plan_id)
        try:
            return await self._run(plan_id, person, hours, settings, now)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(plan_id, STOPPED, code="stopped"))
            raise
        except NoOrder as error:
            await self._fail(plan_id, error.detail, code=error.code)
        except Exception:
            log.exception("day_plan_failed", extra={"plan_id": str(plan_id)})
            with contextlib.suppress(Exception):
                await self._fail(plan_id, SERVER_FAULT, code="server")
        finally:
            self._busy.discard(plan_id)
        return False

    async def _fail(self, plan_id: uuid.UUID, why: str, *, code: str) -> None:
        async with sessions_of(self._app)() as session:
            await store.finish(
                session,
                plan_id,
                status="failed",
                error=why,
                facts={"error_code": code},
                now=datetime.now(UTC),
            )
            await session.commit()

    async def _run(
        self, plan_id: uuid.UUID, person: Person, hours: Hours, settings: Settings, now: datetime
    ) -> bool:
        sessions = sessions_of(self._app)
        found = await gather(self._app, person, hours, settings, now)
        plan = fit(found.day, own_order(found.day))
        asks = worth_asking(found.day)
        async with sessions() as session:
            kept = await store.save_own(
                session,
                plan_id,
                saved(plan),
                facts=found.counts(plan),
                tasks_missing=found.tasks.unread,
                planned_from=hours.starts_at,
                copied_at=found.copied_at,
                now=datetime.now(UTC),
            )
            if not kept:
                return False  # the person was deleted, or another start took it over
            await session.commit()
            gate: Gate | None = await may_ask(session, settings, "day_plan", now=now)
            if not asks:
                gate = None  # code's order is the only one there is
            if gate is None or not gate.ok:
                await store.finish(
                    session,
                    plan_id,
                    status="ready",
                    error=GATE_WORDS.get(gate.code, gate.words) if gate is not None else None,
                    facts={"gate": gate.code if gate is not None else "not_asked"},
                    now=datetime.now(UTC),
                )
                await session.commit()
                return True
            names_ok = settings.hubspot_names_to_claude_ok
            said = " ".join(typed_texts(found.day))
            candidates = NO_NAMES if names_ok else await candidates_for(session, said)
        request = await asyncio.to_thread(
            build_request, found.day, names_ok=names_ok, candidates=candidates
        )
        order = await ask_order(
            sessions,
            lambda: claude_of(self._app),
            plan_id,
            request,
            settings,
            Budget(cap_usd=gate.left_usd, max_searches=0),
        )
        await self._save_order(plan_id, found, order, names_ok=names_ok)
        return True

    async def _save_order(
        self, plan_id: uuid.UUID, found: Gathered, order: Order, *, names_ok: bool
    ) -> None:
        plan = fit(found.day, order)
        counts = {
            **found.counts(plan),
            "chosen": order.chosen,
            "written": order.written,
            "refused": order.refused,
            "dropped": order.dropped,
            "names_ok": names_ok,
            "prompt_version": prompt().version,
        }
        async with sessions_of(self._app)() as session:
            await store.finish(
                session,
                plan_id,
                status="ready",
                facts=counts,
                plan=saved(plan),
                now=datetime.now(UTC),
            )
            await session.commit()


def day_plan_runner(app: FastAPI) -> DayPlanRunner:
    """The app's runner, made on first use. The backend stops it when it stops."""
    runner: DayPlanRunner | None = getattr(app.state, "day_plan_runner", None)
    if runner is None:
        runner = DayPlanRunner(app)
        app.state.day_plan_runner = runner
    return runner


# --- The job -------------------------------------------------------------------------------------


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "day_plans_job", None)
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
class Planned:
    people: int = 0
    made: int = 0
    skipped: int = 0  # had today's plan already, or their working day is over
    failed: int = 0  # code's plan stays, when there was one: the log says why

    def log_extra(self) -> dict[str, int]:
        return {
            "people": self.people,
            "made": self.made,
            "skipped": self.skipped,
            "failed": self.failed,
        }


async def plan_all(
    app: FastAPI, settings: Settings, now: datetime | None = None, *, by_hand: bool = False
) -> Planned:
    """One start of the job, to the end: each person's day, one after the other. `by_hand` ("Run
    now"): a plan made without the tasks is made again."""
    now = now or datetime.now(UTC)
    sessions = sessions_of(app)
    runner = day_plan_runner(app)
    async with sessions() as session:
        people = [Person.of(user) for user in await store.people(session)]
    done = Planned(people=len(people))
    for person in people:
        try:
            async with sessions() as session:
                hours = await hours_of(session, specs_of(app), person.user_id, settings, now)
                taken = None
                if not hours.over:
                    taken = await store.take(
                        session,
                        person.user_id,
                        hours.today,
                        now=now,
                        stuck_before=now - STUCK,
                        missing_too=by_hand,
                    )
                    await session.commit()
        except Exception:
            log.exception("day_plan_person_failed")
            done.failed += 1
            continue
        if taken is None:
            done.skipped += 1
        elif await runner.run(taken, person, hours, settings, now):
            done.made += 1
        else:
            done.failed += 1
    log.info("day_plans_done", extra=done.log_extra())
    return done


async def start_job(context: JobContext) -> JobResult:
    app = context.app
    today = context.now.astimezone(MELBOURNE).date()
    if today.weekday() >= SATURDAY:
        raise JobSkipped(WEEKEND)
    if not hubspot_set_up(app):
        raise JobSkipped(NO_HUBSPOT)
    settings = await _settings(app)
    if _running(app):
        raise JobSkipped(STILL_RUNNING)
    async with sessions_of(app)() as session:
        people = await store.people(session)
    if not people:
        raise JobSkipped(NOBODY)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    app.state.day_plans_job = asyncio.create_task(
        plan_all(app, settings, context.now, by_hand=context.by_hand), name="day-plans"
    )
    return JobResult(ref=f"day-plans:{today.isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    app = context.app
    settings = await _settings(app)
    cap = settings.ai_day_plan_cap_usd
    async with sessions_of(app)() as session:
        people = len(await store.people(session))
        gate = await may_ask(session, settings, "day_plan", now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
    problem = NOBODY if not people else None
    if not hubspot_set_up(app):
        problem = NO_HUBSPOT
    if not gate.ok:
        # It still starts: the plans are made in code's own order, and cost nothing.
        return JobEstimate(
            valid=True,
            problem=problem,
            typical_usd=Decimal(0),
            worst_usd=Decimal(0),
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} The plans are still made, in the order tasks are due, for free.",
        )
    return JobEstimate(
        valid=True,
        problem=problem,
        typical_usd=min(gate.left_usd, TYPICAL_USD * people),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.3f} a person (TBC), for {people} "
            f"{'person' if people == 1 else 'people'}, inside Plan my day's own limit for the day. "
            "Someone with fewer than two tasks costs nothing."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Puts each person's tasks that are late or due today into the gaps between their meetings. "
        "AI picks the order, with a short reason for each, when that is switched on. The plan "
        "shows at the top of Tasks."
    )


JOBS: Final = (
    JobSpec(
        key=JOB,
        project="companies",
        title="Plan my day: each person's tasks for the day",
        start=start_job,
        running=job_running,
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 55)), enabled=False
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=TICKS,  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage(PAGE_LINK, TICKS),),
    ),
)


async def stop_day_plans(app: FastAPI) -> None:
    """When the backend stops: the job stops, and so does each plan a person asked for. The one
    being made keeps code's plan when it was saved, with one plain line (`STOPPED`)."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    runner: DayPlanRunner | None = getattr(app.state, "day_plan_runner", None)
    if runner is not None:
        await runner.stop()
