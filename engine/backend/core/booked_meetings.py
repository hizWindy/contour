"""A meeting booked in Calendar, told to the other projects (PLAN-V35 choice 43).

After a booking is in Outlook (and in HubSpot, when that is on), Calendar tells every loaded
project that has `AppSpec.meeting_booked`. Companies starts the pre-read's draft there, so
Calendar never imports Companies and Companies never imports Calendar. The first id a hook gives
back is kept on the booking as its pre-read.

They are told again when the meeting moves, and when it is cancelled (PLAN-V41 T2-1).
`BookedMeeting.what` says which of the three it was, so a hook can leave one out: Companies starts
no pre-read for a cancelled meeting.

A hook reads and writes its own tables only. One that fails is logged (its kind only) and left
out: the booking stands.

Three more hooks go the other way, so nobody imports Calendar either:

- `AppSpec.booked_here`: which of these HubSpot meetings were booked in Contour HQ, for the
  Meetings list's "Booked here" mark (`booked_here`). Calendar answers from its bookings.
- `AppSpec.bookings`: the bookings themselves, by person and days (`read_bookings`, PLAN-V41
  T2-1), for a list that shows a meeting HubSpot doesn't have. Only bookings Outlook has
  confirmed: booked, moved or cancelled. One still on its way, or refused, isn't a meeting yet.
- `AppSpec.meetings_refreshed`: called after each read of HubSpot's meetings (the 15-minute
  refresh and Sync), with the app, a session and the time (`after_refresh`). Calendar marks the
  meetings to ask "How did it go?" about there, and Companies looks whether a week's summary has
  to be written again (PLAN-V41 T2-6). Each project gets its own session, saved after it. One
  that fails is logged and left out. A hook must not wait: it starts its work in the background.

**"How did it go?"** (PLAN-V41 T3-3). Its words go to HubSpot as a note, and our copy of HubSpot
holds no notes. So Calendar hands them to every loaded project that has `AppSpec.meeting_went`
(`tell_went`), once, when HubSpot has all of the answer. Companies reads what we promised there,
and drafts the thank-you email. A hook must not wait: it starts its work in the background. What
was written earlier is in the write that carried it: `follow_up_subject` names that write, and
`held_words` gives the person's own words back from its note.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import TYPE_CHECKING, Final, Literal

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

CALENDAR: Final = "calendar"  # the project that books, as its writes to HubSpot name it

# What happened to a booking, or how it stands now (PLAN-V41 T2-1).
BookingWhat = Literal["booked", "moved", "cancelled"]
# The answer to "How did it go?" (PLAN-V35 T6-8), and how the note it leaves in HubSpot starts.
Went = Literal["held", "no_show"]
WENT_WORDS: Final[Mapping[Went, str]] = {"held": "Meeting held", "no_show": "No-show"}


@dataclass(frozen=True)
class BookedMeeting:
    """What a project is told. Never the guest's email, and never the invite's text."""

    booking_id: uuid.UUID
    user_id: uuid.UUID  # who booked it
    title: str
    starts_at: datetime
    ends_at: datetime
    place_kind: str  # their_office, our_office, online or other
    place: str | None
    company_id: str | None  # HubSpot's ids
    company_name: str | None
    contact_id: str | None
    deal_id: str | None
    hubspot_meeting_id: str | None  # None: not logged in HubSpot (yet)
    # The pre-read this meeting already has: the project is told again because the meeting
    # moved or was cancelled, or because its HubSpot meeting arrived after the pre-read started.
    # None: it has none (the first time it is told, or none was started then).
    form_id: uuid.UUID | None = None
    # PLAN-V41 T2-1: which of the three it was. A cancelled one comes with its last time.
    what: BookingWhat = "booked"
    # teams, zoom or meet, for an online one that names it. One that moved to an office may still
    # have the one it was on. Never its link.
    online_with: str | None = None


@dataclass(frozen=True)
class BookingsAsk:
    """Which bookings to read: the ones that start in one of these `windows` (from each start, up
    to but not at its end), for these people or for everyone. `meeting_ids` and `form_ids` add
    the bookings of these HubSpot meetings and pre-reads, whoever booked them and whenever they
    start, so a meeting that moved in one place is still known for the same one."""

    windows: Sequence[tuple[datetime, datetime]] = ()
    user_ids: Collection[uuid.UUID] | None = None  # None: everyone's. Empty: nobody's
    meeting_ids: Collection[str] = ()
    form_ids: Collection[uuid.UUID] = ()


@dataclass(frozen=True)
class BookingRow:
    """One meeting booked in Contour HQ, as another project reads it. Never the guest's email.

    `join_url` is for the person who booked it and nobody else: whoever shows a booking checks
    `user_id` first. `about` is for Contour's own people, and never for the client."""

    id: uuid.UUID
    user_id: uuid.UUID | None  # who booked it. None: their account is gone
    what: BookingWhat  # how it stands
    title: str
    starts_at: datetime
    ends_at: datetime
    place_kind: str  # their_office, our_office, online or other
    place: str | None  # the address, or what was typed
    online_with: str | None  # teams, zoom or meet, for an online one that names it
    company_id: str | None  # HubSpot's ids, and two names to show
    company_name: str | None
    contact_id: str | None
    contact_name: str | None
    deal_id: str | None
    hubspot_meeting_id: str | None  # None: not logged in HubSpot (yet)
    # HubSpot has this booking as it stands here. So another time there is newer: someone changed
    # the meeting in HubSpot itself.
    hubspot_done: bool
    form_id: uuid.UUID | None  # its pre-read
    follow_up: str  # "How did it go?": none, asked, done or skipped
    about: str | None = field(default=None, repr=False)  # "What it's about"
    join_url: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class MeetingWent:
    """A booked meeting whose "How did it go?" was answered, once HubSpot has the answer (PLAN-V41
    T3-3). Never the guest's email. Its words are for Contour's own people: they never go to a
    log."""

    booking_id: uuid.UUID
    user_id: uuid.UUID | None  # who booked it, and answered
    went: Went
    title: str
    starts_at: datetime
    ends_at: datetime
    company_id: str  # HubSpot's ids, and two names to show
    company_name: str | None
    contact_id: str | None
    contact_name: str | None
    hubspot_meeting_id: str | None  # None: not logged in HubSpot
    notes: str = field(repr=False)  # what was written
    next_step: str | None = field(default=None, repr=False)
    # What the person said, when AI sorted `notes` from it a moment ago: they can have called
    # something private that the notes no longer do (T3-9). It is never shown, kept or sent.
    sorted_from: str = field(default="", repr=False)


type OnMeetingWent = Callable[[FastAPI, MeetingWent], object]
type OnMeetingBooked = Callable[[FastAPI, AsyncSession, BookedMeeting], Awaitable[uuid.UUID | None]]
type BookedHere = Callable[[AsyncSession, Sequence[str]], Awaitable[Collection[str]]]
type BookingsReader = Callable[[AsyncSession, BookingsAsk], Awaitable[Sequence[BookingRow]]]
type AskBookings = Callable[[AsyncSession, BookingsAsk], Awaitable[list[BookingRow]]]
type OnMeetingsRefreshed = Callable[[FastAPI, AsyncSession, datetime], Awaitable[object]]


async def tell_projects(
    app: FastAPI, session: AsyncSession, specs: Sequence["AppSpec"], booked: BookedMeeting
) -> uuid.UUID | None:
    """Tells each project with the hook, in the order they are loaded. Gives the first id a
    hook answers (the pre-read it started), or None. Never raises."""
    first: uuid.UUID | None = None
    for spec in specs:
        hook = spec.meeting_booked
        if hook is None:
            continue
        try:
            made = await hook(app, session, booked)
        except Exception as error:
            log.warning(
                "meeting_booked_hook_failed",
                extra={"app": spec.name, "error": type(error).__name__},
            )
            try:
                await session.rollback()
            except Exception:  # pragma: no cover - the session is gone
                log.warning("meeting_booked_hook_rollback_failed")
            continue
        if first is None and made is not None:
            first = made
    return first


def follow_up_subject(booking_id: uuid.UUID) -> str:
    """The one HubSpot write (`core.hubspot_writes`) that carries a booking's "How did it go?"."""
    return f"booking:{booking_id}:follow_up"


def held_words(note: str) -> str | None:
    """What the person wrote, from the note "How did it go?" left in HubSpot: without its first
    line, which says which meeting it was. None: the meeting wasn't held."""
    first, _, rest = note.partition("\n")
    return rest.strip() if first.startswith(f"{WENT_WORDS['held']}: ") else None


def tell_went(app: FastAPI, specs: Sequence["AppSpec"], went: MeetingWent) -> None:
    """Tells each project with the hook how a meeting went. Never raises: the answer is in HubSpot
    whatever a project does with it."""
    for spec in specs:
        if spec.meeting_went is None:
            continue
        try:
            spec.meeting_went(app, went)
        except Exception as error:
            log.warning(
                "meeting_went_hook_failed", extra={"app": spec.name, "error": type(error).__name__}
            )


async def booked_here(
    session: AsyncSession, specs: Sequence["AppSpec"], meeting_ids: Sequence[str]
) -> set[str]:
    """Which of these HubSpot meetings were booked in Contour HQ. A reader that fails adds
    nothing: the list still shows, without the mark. Never raises."""
    found: set[str] = set()
    if not meeting_ids:
        return found
    for spec in specs:
        reader = spec.booked_here
        if reader is None:
            continue
        try:
            async with session.begin_nested():
                found.update(await reader(session, meeting_ids))
        except Exception as error:
            log.warning(
                "booked_here_failed", extra={"app": spec.name, "error": type(error).__name__}
            )
    return found


async def read_bookings(
    session: AsyncSession, specs: Sequence["AppSpec"], ask: BookingsAsk
) -> list[BookingRow]:
    """The bookings asked for, the soonest first. A reader that fails adds nothing: the list
    still shows what it has from HubSpot. Never raises."""
    found: list[BookingRow] = []
    if not (ask.windows or ask.meeting_ids or ask.form_ids):
        return found
    for spec in specs:
        reader = spec.bookings
        if reader is None:
            continue
        try:
            async with session.begin_nested():
                found.extend(await reader(session, ask))
        except Exception as error:
            log.warning(
                "read_bookings_failed", extra={"app": spec.name, "error": type(error).__name__}
            )
    return sorted(found, key=lambda row: (row.starts_at, row.id))


def bookings_on(app: FastAPI) -> AskBookings:
    """`read_bookings` with this app's own projects, for a service that works in the background and
    has no request (PLAN-V41 T2-8: a pre-read's draft)."""

    async def ask(session: AsyncSession, wanted: BookingsAsk) -> list[BookingRow]:
        return await read_bookings(session, getattr(app.state, "apps", ()), wanted)

    return ask


async def after_refresh(
    app: FastAPI,
    sessions: async_sessionmaker[AsyncSession],
    specs: Sequence["AppSpec"],
    now: datetime,
) -> None:
    """Tells each project with the hook that HubSpot's meetings were just read. Each gets its
    own session, saved after it. Never raises."""
    for spec in specs:
        hook = spec.meetings_refreshed
        if hook is None:
            continue
        try:
            async with sessions() as session:
                await hook(app, session, now)
                await session.commit()
        except Exception as error:
            log.warning(
                "meetings_refreshed_hook_failed",
                extra={"app": spec.name, "error": type(error).__name__},
            )
