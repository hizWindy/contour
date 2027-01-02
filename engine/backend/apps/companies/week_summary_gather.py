"""A person's week for its summary (PLAN-V41 T2-6): their client meetings as they are now, and
everything we know about the ones still to come.

- **The week** (`read_week`) comes from Calendar's own reader (`meeting_range.py`), in the person's
  own time zone, without the cancelled ones. `MyWeek.fingerprint` says whether it changed since a
  summary was written: which meetings there are, when, and what they're about.
- **What we know** (`gather`): our own tables and copy of HubSpot (`week_summary_store.py`), and the
  person's open tasks, read live, side by side. HubSpot gets 10 seconds, and no database connection
  waits for it. If it doesn't answer, the summary goes without the tasks and says so.
  `gather_from_tables` is the same without the tasks, for the samples of `engine ai-check --own`.
- **What the row keeps** (`to_save`, `written_of`): each meeting's lines, and their sources once.
  A promise is kept with its id: a line that rests on it goes once the promise isn't open any more
  (`Written.without`).

It asks Claude nothing and writes nothing. `week_summary_job.py` writes the summaries, and
`api_week_summary.py` shows them.
"""

import asyncio
import hashlib
import json
import logging
import uuid
from collections import defaultdict
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import week_summary_store as store
from apps.companies.day_plan_store import people_names
from apps.companies.helper_models import WeekSummary
from apps.companies.known_names import NO_NAMES, NameCandidates, candidates_for
from apps.companies.meeting_range import (
    Asking,
    ClientMeeting,
    client_meetings_between,
    days_from,
    rows_of,
)
from apps.companies.meeting_store import MeetingSource
from apps.companies.schemas import MeetingRangeItem
from apps.companies.week_summary import (
    MEETINGS_MOST,
    Known,
    Lines,
    Meeting,
    SourceKind,
    Summary,
    Week,
    source_label,
    typed_texts,
)
from apps.companies.weekly_compare import copied_at
from apps.companies.weekly_report import sessions_of
from core.ai_notes import MELBOURNE, day_words
from core.apps import AppSpec
from core.auth.models import User
from core.booked_meetings import BookingRow
from core.config import Settings
from core.hubspot.client import HubSpotError
from core.hubspot.connection import open_hubspot
from core.hubspot.meetings import MeetingsStatus
from core.hubspot.tasks import TaskItem, open_tasks_of
from core.person_zone import zone_for

log = logging.getLogger(__name__)

WEEK_DAYS: Final = 7
READ_SECONDS: Final = 10.0  # the most HubSpot's tasks may take, as in First calls
TASKS_MOST: Final = 3  # for one company


# --- The app's parts ------------------------------------------------------------------------------


def specs_of(app: FastAPI) -> list[AppSpec]:
    return list(getattr(app.state, "apps", []))


def _source(app: FastAPI) -> MeetingSource:
    """The app's meeting reads, as Calendar uses them."""
    found: MeetingSource | None = getattr(app.state, "meeting_source", None)
    return found or MeetingSource()


def now_of(app: FastAPI) -> datetime:
    """The time now, as the routes see it (a test moves `app.state.clock`)."""
    clock: Callable[[], datetime] | None = getattr(app.state, "clock", None)
    return clock() if clock is not None else datetime.now(UTC)


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


# --- A person's week, as it is now ----------------------------------------------------------------


@dataclass(frozen=True)
class Person:
    """Whose week it is."""

    user_id: uuid.UUID
    name: str
    owner_id: str | None  # their HubSpot owner

    @classmethod
    def of(cls, user: User) -> "Person":
        return cls(user.id, user.name, user.hubspot_owner_id)


@dataclass(frozen=True)
class MyWeek:
    """A person's client meetings of one week, the soonest first. A cancelled one isn't in it."""

    monday: date
    zone: ZoneInfo  # the person's own clock
    asking: Asking
    status: MeetingsStatus  # of our copy of HubSpot's meetings
    items: tuple[ClientMeeting, ...]

    @property
    def days(self) -> tuple[date, ...]:
        return tuple(item.says.starts_at.astimezone(self.zone).date() for item in self.items)

    def to_come(self, now: datetime) -> list[ClientMeeting]:
        return [item for item in self.items if item.says.starts_at > now]

    @property
    def fingerprint(self) -> str:
        """What the summary depends on: which meetings there are, when, and what they're about."""
        said = [
            (
                item.key,
                item.says.starts_at.astimezone(UTC).isoformat(),
                item.says.ends_at.astimezone(UTC).isoformat() if item.says.ends_at else None,
                item.says.title,
                about_of(item),
                item.company_key,
            )
            for item in self.items
        ]
        return hashlib.sha256(json.dumps(said).encode()).hexdigest()


async def read_week(
    session: AsyncSession,
    app: FastAPI,
    person: Person,
    monday: date,
    *,
    specs: Sequence[AppSpec] | None = None,
) -> MyWeek:
    """The person's client meetings of the week, as Calendar shows them. `specs`: the projects a
    page may show (`demo.shown_apps`). Left out: all that are loaded."""
    specs, source = specs_of(app) if specs is None else specs, _source(app)
    zone = await zone_for(session, specs, person.user_id)
    status = await source.status(session)
    asking = Asking(person.user_id, person.name, person.owner_id)
    found = await client_meetings_between(
        session,
        specs,
        source=source,
        asking=asking,
        windows=[days_from(monday, WEEK_DAYS, zone)],
        hubspot_ready=status.state == "ready",
    )
    mine = [item for item in found if item.is_for("mine", asking) and not item.cancelled]
    return MyWeek(monday, zone, asking, status, tuple(mine))


def about_of(item: ClientMeeting) -> str | None:
    """ "What it's about", in the words of the person who booked it."""
    said = (item.booking.about or "").strip() if item.booking is not None else ""
    return said or None


PLACES: Final[Mapping[str, str]] = {
    "online": "online",
    "their_office": "at their office",
    "our_office": "at our office",
    "in_person": "in person",
}


def where_of(item: ClientMeeting) -> str | None:
    """Where it is, in words Claude may read: never an address."""
    one = item.says
    return PLACES.get(one.place_kind if isinstance(one, BookingRow) else one.where)


# --- Everything code knows about it ---------------------------------------------------------------


@dataclass(frozen=True)
class Gathered:
    mine: MyWeek
    week: Week
    names: NameCandidates  # of our copy, in what goes, while names may not go to Claude
    tasks_missing: bool = False
    copied_at: datetime | None = None  # how new our copy of HubSpot is


def _task(task: TaskItem, today: date) -> Known:
    day = task.due_at.astimezone(MELBOURNE).date() if task.due_at is not None else None
    if day is None:
        says = "an open task of yours with no due date"
    elif day < today:
        says = f"a task of yours that is late: it was due on {day_words(day)}"
    else:
        says = f"an open task of yours, due on {day_words(day)}"
    return Known("task", says, task.subject, day, task.url)


async def my_tasks(
    app: FastAPI, person: Person, companies: Sequence[str], now: datetime
) -> dict[str, list[Known]] | None:
    """The person's open HubSpot tasks with each of these companies, the soonest due first. None:
    HubSpot didn't answer. Call it with no database connection held. Never raises."""
    if person.owner_id is None or not companies:
        return {}
    today = now.astimezone(MELBOURNE).date()
    week_ends = datetime.combine(
        monday_of(today) + timedelta(days=WEEK_DAYS), time(0), tzinfo=MELBOURNE
    )
    try:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return {}  # HubSpot isn't connected: there are none to miss
            read = await open_tasks_of(hubspot, [person.owner_id], week_ends=week_ends)
    except (HubSpotError, TimeoutError) as error:
        log.warning("week_summary_tasks_unread", extra={"error": type(error).__name__})
        return None
    found: defaultdict[str, list[Known]] = defaultdict(list)
    last = datetime.max.replace(tzinfo=UTC)
    for task in sorted(read.tasks, key=lambda one: (one.due_at or last, one.id)):
        company = task.company_id or ""
        if company in companies and len(found[company]) < TASKS_MOST:
            found[company].append(_task(task, today))
    return found


type ToCome = list[tuple[ClientMeeting, MeetingRangeItem]]  # a meeting, and what Calendar shows


async def _to_come(session: AsyncSession, mine: MyWeek, now: datetime) -> ToCome:
    """The meetings the summary is about: the next ones of the week."""
    asked = mine.to_come(now)[:MEETINGS_MOST]
    rows = await rows_of(session, asked, asking=mine.asking, call_notes=False, now=now)
    return list(zip(asked, rows, strict=True))


def _companies(asked: ToCome) -> list[str]:
    return sorted({item.company_key for item, _ in asked if item.company_key})


@dataclass(frozen=True)
class OurTables:
    """What our own tables and copy of HubSpot say about the companies they meet."""

    known: Mapping[str, Sequence[Known]]  # by the company's HubSpot id
    people: Sequence[str]  # everyone at these companies
    copied_at: datetime | None


async def _our_tables(
    session: AsyncSession,
    companies: Sequence[str],
    owner_id: str | None,
    settings: Settings,
    now: datetime,
) -> OurTables:
    promises = settings.ai_promises_enabled
    return OurTables(
        known=await store.known_about(
            session, companies, owner_id=owner_id, now=now, promises=promises
        ),
        people=await people_names(session, companies) if companies else [],
        copied_at=await copied_at(session),
    )


async def gather(
    app: FastAPI, person: Person, monday: date, settings: Settings, now: datetime
) -> Gathered:
    """Everything code knows about the person's week, for the meetings still to come."""
    sessions = sessions_of(app)
    async with sessions() as session:
        mine = await read_week(session, app, person, monday)
        asked = await _to_come(session, mine, now)
    companies = _companies(asked)

    async def our_tables() -> OurTables:
        async with sessions() as session:
            return await _our_tables(session, companies, person.owner_id, settings, now)

    tasks, ours = await asyncio.gather(my_tasks(app, person, companies, now), our_tables())
    async with sessions() as session:
        return await _gathered(session, mine, asked, ours, tasks, settings)


async def gather_from_tables(
    session: AsyncSession, mine: MyWeek, settings: Settings, now: datetime
) -> Gathered:
    """The same about a week that is read already, without the person's open tasks: those are in
    HubSpot itself, and this asks nobody."""
    asked = await _to_come(session, mine, now)
    ours = await _our_tables(session, _companies(asked), mine.asking.owner_id, settings, now)
    return await _gathered(session, mine, asked, ours, {}, settings)


async def _gathered(
    session: AsyncSession,
    mine: MyWeek,
    asked: ToCome,
    ours: OurTables,
    tasks: Mapping[str, Sequence[Known]] | None,
    settings: Settings,
) -> Gathered:
    """All of it together, and which names of our HubSpot copy may be in it. `tasks`: None when
    HubSpot didn't answer."""
    meetings = tuple(
        Meeting(
            key=item.key,
            title=row.title,
            starts_at=row.starts_at,
            ends_at=row.ends_at,
            where=where_of(item),
            company=row.company_name,
            people=tuple(row.people),
            about=about_of(item),
            known=(
                *ours.known.get(item.company_key or "", ()),
                *(tasks or {}).get(item.company_key or "", ()),
            ),
        )
        for item, row in asked
    )
    week = Week(mine.monday, mine.zone, mine.days, meetings, tuple(ours.people))
    names = NO_NAMES
    if not settings.hubspot_names_to_claude_ok:
        names = await candidates_for(session, " ".join(typed_texts(week)))
    return Gathered(
        mine=mine,
        week=week,
        names=names,
        tasks_missing=tasks is None,
        copied_at=ours.copied_at,
    )


# --- What the row keeps ---------------------------------------------------------------------------


class SavedSource(BaseModel):
    """A fact a line rests on, as the page shows it."""

    kind: SourceKind
    label: str
    link: str | None = None
    promise: uuid.UUID | None = None  # a promise's own id


class SavedLines(BaseModel):
    """What is written about one meeting. Its sources are places in the row's own list."""

    key: str
    company: str | None = None  # its HubSpot id then: another one's lines never show for it
    about: str | None = None
    about_sources: list[int] = []
    suggestion: str | None = None
    suggestion_sources: list[int] = []
    nothing: bool = False  # nothing was saved about its company


@dataclass(frozen=True)
class Written:
    """One meeting's lines, with their sources in full."""

    lines: SavedLines
    about_sources: tuple[SavedSource, ...]
    suggestion_sources: tuple[SavedSource, ...]

    @property
    def promises(self) -> frozenset[uuid.UUID]:
        """The promises its lines rest on."""
        every = (*self.about_sources, *self.suggestion_sources)
        return frozenset(one.promise for one in every if one.promise is not None)

    def without(self, settled: Collection[uuid.UUID]) -> "Written":
        """The same, less each line that rests on one of these promises."""
        lines, about, suggestion = self.lines, self.about_sources, self.suggestion_sources
        if any(one.promise in settled for one in about):
            lines, about = lines.model_copy(update={"about": None}), ()
        if any(one.promise in settled for one in suggestion):
            lines, suggestion = lines.model_copy(update={"suggestion": None}), ()
        return self if lines is self.lines else Written(lines, about, suggestion)


def written_of(row: WeekSummary | None) -> dict[str, Written]:
    """What a row says, by the meeting's key. One that can't be read says nothing."""
    if row is None:
        return {}
    try:
        sources = [SavedSource.model_validate(one) for one in row.sources]
        every = [SavedLines.model_validate(one) for one in row.meetings]
        return {
            one.key: Written(
                one,
                tuple(sources[place] for place in one.about_sources),
                tuple(sources[place] for place in one.suggestion_sources),
            )
            for one in every
        }
    except (ValidationError, IndexError):
        log.warning("week_summary_bad_row")  # and nothing of what it holds
        return {}


def to_save(
    summary: Summary, found: Gathered, before: Mapping[str, Written], today: date
) -> tuple[list[SavedLines], list[SavedSource]]:
    """The row's lines and sources: the new ones, and what was written before about the week's
    other meetings. One that is over was written about while it was still to come."""
    sources: list[SavedSource] = []

    def places(every: Sequence[SavedSource]) -> list[int]:
        sources.extend(one for one in every if one not in sources)
        return [sources.index(one) for one in every]

    def of(ids: Sequence[str]) -> list[int]:
        known = [summary.sources[one] for one in ids]
        return places(
            [
                SavedSource(
                    kind=one.kind,
                    label=source_label(one, today),
                    link=one.link,
                    promise=one.promise,
                )
                for one in known
            ]
        )

    asked = {meeting.key: meeting for meeting in found.week.meetings}
    lines: list[SavedLines] = []
    for item in found.mine.items:
        meeting, old = asked.get(item.key), before.get(item.key)
        if meeting is not None:
            new = summary.meetings.get(item.key, Lines())
            lines.append(
                SavedLines(
                    key=item.key,
                    company=item.company_key,
                    about=new.about,
                    about_sources=of(new.about_sources),
                    suggestion=new.suggestion,
                    suggestion_sources=of(new.suggestion_sources),
                    nothing=not meeting.known,
                )
            )
        elif old is not None and old.lines.company == item.company_key:
            kept = {
                "about_sources": places(old.about_sources),
                "suggestion_sources": places(old.suggestion_sources),
            }
            lines.append(old.lines.model_copy(update=kept))
    return lines, sources
