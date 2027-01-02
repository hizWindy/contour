"""A person's own booked meetings, and whether they can book, as a hook (PLAN-V35 T6-4).

The Assistant reads "Move my 2 pm with Sample Co to Thursday" and fills the review card. For
that it needs two things only Calendar knows: whether this person can book at all (Calendar set
up, their Outlook calendar connected), and which meetings they have booked. The Assistant lives
in another project, and a project never imports another, so Calendar hands both over in
`AppSpec.own_bookings`, and the Assistant asks through this module.

- **The two readers never book, move or cancel.** The review card does that, through Calendar's
  own routes. Each reads its own tables only: no Outlook request, no HubSpot request, no AI.
- **Free times and a booking for another project's button** (PLAN-V38 T6-5, optional parts of
  the hook): the Strategy meeting's head start offers 3 free times on an action and books one
  after a person confirms. `free_times` reads the person's own Outlook calendar, and `book` books
  through Calendar's one booking path (Outlook, then HubSpot, then the pre-read), under a send
  key, so a second click books nothing new. Both commit the session as they go, so a caller
  commits its own work first. Neither ever asks AI.
- **Free times for several meetings at once** (PLAN-V41 T2-10): "Deals with no next meeting" asks
  `free_times` with `most`, and gets up to that many, one for each deal, none at a time that
  another one took. It is still one read of Outlook. Left out, it is the best 3 for one meeting.
- **When a person is busy** (PLAN-V41 T3-5, an optional part): Plan my day puts tasks into the gaps
  of the day. `busy_times` gives the start and the end of each event in the person's own Outlook
  calendar, and whether there is travel around it. Never a title, a place or who is on it.
- **Never a guest's email:** a booking is told by its title, its time, its place and names, and
  asked for by HubSpot's ids. The project that books reads the address from our copy of HubSpot.
- **A hook that fails** is logged (the project's name and the error's type only), and the answer
  says in plain words that it couldn't be read, or didn't book.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any, Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

# connected: the person can book. not_connected: they haven't connected their Outlook calendar.
# reconnect: Microsoft refused the saved sign-in, so they connect again. off: Calendar isn't set
# up on this server. failed: it couldn't be read just now.
BookState = Literal["connected", "not_connected", "reconnect", "off", "failed"]

FAILED_WORDS: Final = "Calendar couldn't be read just now. Try again in a moment."
BOOK_FAILED_WORDS: Final = "Calendar couldn't book it just now. Try again in a moment."
DEFAULT_ZONE: Final = "Australia/Melbourne"


@dataclass(frozen=True)
class CanBook:
    """Whether a person can book now. `words`: why not, in plain words; None when they can."""

    state: BookState
    words: str | None = None


@dataclass(frozen=True)
class FreeSlot:
    """One free time in a person's own calendar, picked by code."""

    starts_at: datetime  # UTC
    ends_at: datetime  # UTC
    label: str  # the start in the person's time zone, ready to show: "Thu 18 Dec, 10:00 am"


@dataclass(frozen=True)
class FreeTimes:
    """The best free times in a person's own calendar (PLAN-V38 T6-5). With none, `state` and
    `words` say why: Calendar is off, they aren't connected, they connect again, or it couldn't
    be read."""

    state: BookState
    words: str | None
    time_zone: str
    minutes: int
    slots: tuple[FreeSlot, ...] = ()


@dataclass(frozen=True)
class BookAsk:
    """A meeting to book in a person's own calendar, with HubSpot's ids for the company, the
    guest and the deal. Never an email: the project that books reads the guest's address from our
    copy of HubSpot as it sends the invite."""

    send_key: str  # the same key again books nothing new (8 to 80 letters, digits, ".", ":", "-")
    source_ref: str | None  # what it was booked from, like "strategy-action:<id>"
    title: str
    starts_at: datetime
    ends_at: datetime
    place_kind: str  # their_office, our_office, online or other
    place: str | None
    company_id: str | None
    contact_id: str | None
    deal_id: str | None


@dataclass(frozen=True)
class Booked:
    """What one booking did. `booked`: Outlook made the event and sent the invite. Otherwise
    `status`, `code`, `title` and `words` say why not, in plain words: a caller answers with
    them as they are."""

    booked: bool
    booking_id: uuid.UUID | None = None
    when_label: str | None = None  # the start in the person's time zone, once booked
    status: int = 200
    code: str | None = None
    title: str | None = None
    words: str | None = None


@dataclass(frozen=True)
class BusyTime:
    """One stretch that is taken in a person's own calendar. Only that: never what it is."""

    starts_at: datetime  # UTC
    ends_at: datetime  # UTC
    travel: bool = False  # it is somewhere else, so there is travel before and after it


@dataclass(frozen=True)
class BusyTimes:
    """When a person is busy (PLAN-V41 T3-5). `connected` with no times is a free calendar. In any
    other state the calendar wasn't read, and `words` says why."""

    state: BookState
    words: str | None = None
    times: tuple[BusyTime, ...] = ()


# The optional parts of the hook (PLAN-V38 T6-5). The app is the backend's own, for its Outlook
# service and its HubSpot connection.
FreeTimesReader = Callable[
    [AsyncSession, Any, Settings, uuid.UUID, datetime, int, str, int | None], Awaitable[FreeTimes]
]
Booker = Callable[[AsyncSession, Any, Settings, uuid.UUID, datetime, BookAsk], Awaitable[Booked]]
BusyReader = Callable[
    [AsyncSession, Any, Settings, uuid.UUID, datetime, datetime, datetime], Awaitable[BusyTimes]
]


@dataclass(frozen=True)
class OwnBooking:
    """One meeting a person booked, as another project may show it. Never the guest's email."""

    id: uuid.UUID
    title: str
    starts_at: datetime  # UTC
    ends_at: datetime  # UTC
    time_zone: str  # the zone it was booked in, like "Australia/Melbourne"
    when_label: str  # the start in that zone, ready to show: "Tue 8 Dec, 10:00 am"
    place_kind: str  # their_office, our_office, online or other
    place: str | None
    company_id: str | None  # HubSpot's ids
    company_name: str | None
    contact_id: str | None
    contact_name: str | None


@dataclass(frozen=True)
class OwnBookings:
    """The hook (see the module text).

    - `can_book(session, settings, user_id)`: whether this person can book now.
    - `upcoming(session, user_id, now, company_id, limit)`: their own meetings that hold time in
      the calendar and haven't ended, the soonest first, at most `limit`. With a `company_id`,
      only the ones with that HubSpot company.
    - `free_times(session, app, settings, user_id, now, minutes, place_kind, most)`, optional: the
      best free times in their own Outlook calendar for a meeting this long, there. With `most`,
      one for each of that many meetings.
    - `book(session, app, settings, user_id, now, ask)`, optional: books the meeting in their own
      Outlook calendar, after a person confirmed it.
    - `busy(session, app, settings, user_id, now, begins, ends)`, optional: when they are busy
      between two moments.
    """

    can_book: Callable[[AsyncSession, Settings, uuid.UUID], Awaitable[CanBook]]
    upcoming: Callable[
        [AsyncSession, uuid.UUID, datetime, str | None, int], Awaitable[Sequence[OwnBooking]]
    ]
    free_times: FreeTimesReader | None = None
    book: Booker | None = None
    busy: BusyReader | None = None


def desk_of(specs: "Sequence[AppSpec]") -> tuple[str, OwnBookings] | None:
    """The loaded project that books meetings, with its name, if any. Read with a default, so a
    stand-in that isn't a whole `AppSpec` adds nothing."""
    for spec in specs:
        hook = getattr(spec, "own_bookings", None)
        if isinstance(hook, OwnBookings):
            return str(getattr(spec, "name", "")), hook
    return None


async def can_book(
    session: AsyncSession, specs: "Sequence[AppSpec]", settings: Settings, user_id: uuid.UUID
) -> CanBook | None:
    """Whether this person can book now. None: no loaded project books meetings. Never raises."""
    desk = desk_of(specs)
    if desk is None:
        return None
    name, hook = desk
    try:
        async with session.begin_nested():
            return await hook.can_book(session, settings, user_id)
    except Exception as error:
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return CanBook("failed", FAILED_WORDS)


async def upcoming(
    session: AsyncSession,
    specs: "Sequence[AppSpec]",
    user_id: uuid.UUID,
    now: datetime,
    *,
    company_id: str | None = None,
    limit: int,
) -> list[OwnBooking] | None:
    """This person's own upcoming booked meetings, the soonest first, at most `limit`. None: no
    loaded project books meetings, or its reader failed. Never raises."""
    desk = desk_of(specs)
    if desk is None:
        return None
    name, hook = desk
    try:
        async with session.begin_nested():
            found = await hook.upcoming(session, user_id, now, company_id, limit)
    except Exception as error:
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return None
    return list(found)[:limit]


# --- Free times and a booking, for another project's button (PLAN-V38 T6-5) ----------------------


async def free_times(
    session: AsyncSession,
    specs: "Sequence[AppSpec]",
    app: Any,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    *,
    minutes: int,
    place_kind: str,
    most: int | None = None,
) -> FreeTimes | None:
    """The best free times in this person's own calendar: 3 to choose from for one meeting, or,
    with `most`, up to that many, one for each of that many meetings and none at the same time as
    another. None: no loaded project books meetings, or it doesn't offer free times. It may ask
    Outlook, once however many, and commits the session as it goes, so the caller commits its own
    work first. Never raises: a failure is logged by its kind only, and the answer says it
    couldn't be read."""
    desk = desk_of(specs)
    reader = desk[1].free_times if desk is not None else None
    if desk is None or reader is None:
        return None
    name = desk[0]
    try:
        return await reader(session, app, settings, user_id, now, minutes, place_kind, most)
    except Exception as error:
        await session.rollback()
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return FreeTimes("failed", FAILED_WORDS, DEFAULT_ZONE, minutes)


async def book(
    session: AsyncSession,
    specs: "Sequence[AppSpec]",
    app: Any,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    ask: BookAsk,
) -> Booked | None:
    """Books the meeting in this person's own calendar, once a person confirmed it. None: no
    loaded project books meetings. It asks Outlook and HubSpot, and commits the session as it
    goes, so the caller commits its own work first. The same send key again books nothing new.
    Never raises: a failure is logged by its kind only, and the answer says it didn't book."""
    desk = desk_of(specs)
    booker = desk[1].book if desk is not None else None
    if desk is None or booker is None:
        return None
    name = desk[0]
    try:
        return await booker(session, app, settings, user_id, now, ask)
    except Exception as error:
        await session.rollback()
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return Booked(
            False,
            status=503,
            code="calendar_failed",
            title="Calendar didn't answer",
            words=BOOK_FAILED_WORDS,
        )


# --- When a person is busy, for Plan my day (PLAN-V41 T3-5) --------------------------------------


async def busy_times(
    session: AsyncSession,
    specs: "Sequence[AppSpec]",
    app: Any,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    *,
    begins: datetime,
    ends: datetime,
) -> BusyTimes | None:
    """When this person is busy between two moments, from their own calendar. None: no loaded
    project books meetings, or it doesn't tell. It may ask Outlook, and commits the session as it
    goes, so the caller commits its own work first. Never raises: a failure is logged by its kind
    only, and the answer says the calendar couldn't be read."""
    desk = desk_of(specs)
    reader = desk[1].busy if desk is not None else None
    if desk is None or reader is None:
        return None
    name = desk[0]
    try:
        return await reader(session, app, settings, user_id, now, begins, ends)
    except Exception as error:
        await session.rollback()
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return BusyTimes("failed", FAILED_WORDS)
