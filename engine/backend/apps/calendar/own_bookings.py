"""What Calendar tells the Assistant (PLAN-V35 T6-4), through core's hook
(`core/own_bookings.py`): whether a person can book now, and their own upcoming bookings.

The Assistant's "Move my 2 pm with Sample Co to Thursday" needs to know which booking is meant
before its review card opens. Companies never imports Calendar, so these two readers are handed
over in `AppSpec.own_bookings`.

- **Free and quick:** each is one read of Calendar's own tables. No Outlook request, so the
  Assistant's answer never waits on Microsoft.
- **Only the person's own bookings,** as on Calendar's own lists (`bookings.py`), and only the
  ones a move or a cancel can change: booked or moved, and not ended.
- **Never a token, and never the guest's email.**

The two readers book, move and cancel nothing: the review card calls the booking routes.

**Free times and booking for another project's button** (PLAN-V38 T6-5): the Strategy meeting's
head start offers free times on an action, and "Send the invite" books one. Both go through the
same code as Calendar's own routes: `times.best` (the best 3 free times over the next 5 working
days, picked by code) and `booking.book` (Outlook, then HubSpot, then the pre-read, under a send
key, so a second click books nothing new). Both check Calendar's own rule first: the person may
book (`connect.may_book`). What went wrong comes back in Calendar's own plain words, never
Microsoft's or HubSpot's. Never a token, and never the guest's email. A caller that asks for
several meetings' times at once (`most`, PLAN-V41 T2-10) gets one for each (`times.one_each`).

**When a person is busy** (PLAN-V41 T3-5): Plan my day asks for one day of their own Outlook
calendar, and gets the start and the end of each event, and whether it takes travel. It reads the
events as the week view does, kept for 30 seconds, and a booking empties what is kept: so a plan
made right after a booking keeps clear of it.
"""

import asyncio
import uuid
from datetime import datetime
from functools import partial
from typing import Any, Final
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, connect, times
from apps.calendar.booking import UNSURE_WORDS, BookIn, BookingProblem, Context, PlaceKind
from apps.calendar.booking import book as book_meeting
from apps.calendar.connect import (
    CONNECT_FIRST,
    OFF_WORDS,
    RECONNECT_WORDS,
    CalendarOff,
    NeedsReconnect,
    NotConnected,
    may_book,
)
from apps.calendar.deps import outlook_of_app
from apps.calendar.free_times import label
from apps.calendar.microsoft import MicrosoftError, zone_of
from apps.calendar.tables import Booking
from core.auth.models import User
from core.config import Settings
from core.hubspot.connection import open_hubspot
from core.own_bookings import (
    BookAsk,
    Booked,
    BusyTime,
    BusyTimes,
    CanBook,
    FreeSlot,
    FreeTimes,
    OwnBooking,
    OwnBookings,
)

# Why a person can't book, as Calendar's own routes say it.
WHY_NOT = {"off": OFF_WORDS, "not_connected": CONNECT_FIRST, "reconnect": RECONNECT_WORDS}


async def can_book(session: AsyncSession, settings: Settings, user_id: uuid.UUID) -> CanBook:
    """Whether this person can book now: Calendar is set up and their Outlook calendar is
    connected. Read from our own row, so Microsoft isn't asked."""
    state = (await connect.status_for(session, settings, user_id)).state
    if state == "connected":
        return CanBook("connected")
    return CanBook(state, WHY_NOT[state])


def own(row: Booking) -> OwnBooking:
    zone_name = zone_of(row.time_zone)
    return OwnBooking(
        id=row.id,
        title=row.title,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        time_zone=zone_name,
        when_label=label(row.starts_at, ZoneInfo(zone_name)),
        place_kind=row.place_kind,
        place=row.place,
        company_id=row.hubspot_company_id,
        company_name=row.company_name,
        contact_id=row.hubspot_contact_id,
        contact_name=row.contact_name,
    )


async def upcoming(
    session: AsyncSession, user_id: uuid.UUID, now: datetime, company_id: str | None, limit: int
) -> list[OwnBooking]:
    """This person's own bookings a move or a cancel can change, the soonest first."""
    rows = await booking_store.upcoming_own(
        session, user_id, now, company_id=company_id, limit=limit
    )
    return [own(row) for row in rows]


# --- Free times and booking, for another project's button (PLAN-V38 T6-5) ----------------------

PLACE_KINDS: Final[tuple[PlaceKind, ...]] = ("their_office", "our_office", "online", "other")
UNSURE_STATUS: Final = 503
NOT_VALID_WORDS: Final = "This meeting can't be booked as it is. Book it in Calendar instead."
CANCELLED_WORDS: Final = "This meeting was booked and then cancelled. Book a new one in Calendar."
NOT_ALLOWED_WORDS: Final = (
    "Booking a meeting in Outlook needs the Book meetings in Outlook tick. An admin can give it "
    "in Admin, People."
)


async def _allowed(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> bool:
    """Calendar's own rule, as its routes have it: the account may book (`connect.may_book`)."""
    user = await session.get(User, user_id)
    return user is not None and user.deleted_at is None and may_book(user, now)


async def free_times(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    minutes: int,
    place_kind: str,
    most: int | None,
) -> FreeTimes:
    """The best 3 free times in this person's own Outlook calendar, as Calendar's own route
    finds them, or with `most` one for each of that many meetings. Outlook not answering comes
    back as "failed", in Calendar's own words."""
    place: PlaceKind = next((kind for kind in PLACE_KINDS if kind == place_kind), "their_office")
    if not await _allowed(session, user_id, now):
        return FreeTimes("failed", NOT_ALLOWED_WORDS, times.DEFAULT_ZONE, minutes)
    find = times.best if most is None else partial(times.one_each, most=most)
    try:
        found = await find(
            session,
            settings,
            outlook_of_app(app, settings),
            user_id,
            now,
            minutes=minutes,
            place_kind=place,
        )
    except MicrosoftError as error:
        return FreeTimes("failed", f"{error.title}. {error.detail}", times.DEFAULT_ZONE, minutes)
    return FreeTimes(
        state=found.state,
        words=found.error,
        time_zone=found.time_zone,
        minutes=found.minutes,
        slots=tuple(FreeSlot(slot.starts_at, slot.ends_at, slot.label) for slot in found.slots),
    )


def _refused(status: int, code: str, title: str, words: str) -> Booked:
    return Booked(False, status=status, code=code, title=title, words=words)


async def book(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    ask: BookAsk,
) -> Booked:
    """Books the meeting through Calendar's one booking path (`booking.book`), as a person
    confirmed it. The answer is Calendar's own: booked, or why not in plain words."""
    outlook = outlook_of_app(app, settings)
    if outlook is None:
        return _refused(409, "calendar_off", "Calendar isn't set up yet", OFF_WORDS)
    if not await _allowed(session, user_id, now):
        return _refused(403, "booking_not_allowed", "You can't book meetings", NOT_ALLOWED_WORDS)
    place: PlaceKind = next((kind for kind in PLACE_KINDS if kind == ask.place_kind), "other")
    try:
        body = BookIn(
            send_key=ask.send_key,
            source="calendar",
            source_ref=ask.source_ref,
            title=ask.title,
            starts_at=ask.starts_at,
            ends_at=ask.ends_at,
            place_kind=place,
            place=ask.place,
            company_id=ask.company_id,
            contact_id=ask.contact_id,
            deal_id=ask.deal_id,
        )
    except ValidationError:
        return _refused(422, "booking_invalid", "This meeting can't be booked", NOT_VALID_WORDS)
    specs: Any = getattr(app.state, "apps", ())
    try:
        async with open_hubspot(app) as hubspot:
            row = await book_meeting(
                Context(
                    session=session,
                    settings=settings,
                    outlook=outlook,
                    hubspot=hubspot,
                    user_id=user_id,
                    now=now,
                    app=app,
                    specs=specs,
                    pause=getattr(app.state, "calendar_pause", asyncio.sleep),
                ),
                body,
            )
    except BookingProblem as error:
        return _refused(error.status, error.code, error.title, error.detail)
    except CalendarOff:
        return _refused(409, "calendar_off", "Calendar isn't set up yet", OFF_WORDS)
    except NotConnected:
        return _refused(409, "outlook_not_connected", "Connect Outlook calendar", CONNECT_FIRST)
    except NeedsReconnect:
        return _refused(409, "outlook_reconnect", "Outlook needs reconnecting", RECONNECT_WORDS)
    except MicrosoftError as error:
        return _refused(503, "outlook_unavailable", error.title, error.detail)
    when = label(row.starts_at, ZoneInfo(zone_of(row.time_zone)))
    if row.status in booking_store.LIVE:
        return Booked(True, booking_id=row.id, when_label=when)
    if row.status == "cancelled":  # this key's meeting was booked, then cancelled
        return _refused(409, "booking_cancelled", "Already cancelled", CANCELLED_WORDS)
    # Outlook didn't answer in time: the same key again looks first, so it books once.
    return Booked(
        False,
        booking_id=row.id,
        when_label=when,
        status=UNSURE_STATUS,
        code="outlook_unsure",
        title="Outlook didn't answer in time",
        words=UNSURE_WORDS,
    )


# --- When a person is busy, for Plan my day (PLAN-V41 T3-5) --------------------------------------


async def busy(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    user_id: uuid.UUID,
    now: datetime,
    begins: datetime,
    ends: datetime,
) -> BusyTimes:
    """When this person is busy between two moments, by their own Outlook calendar. Someone who
    may not use Calendar (any more) counts as not connected: their calendar isn't read."""
    if not await _allowed(session, user_id, now):
        return BusyTimes("not_connected", NOT_ALLOWED_WORDS)
    outlook = outlook_of_app(app, settings)
    try:
        found = await times.busy(session, settings, outlook, user_id, now, begins, ends)
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        return BusyTimes(*times.state_of(error))
    except MicrosoftError as error:
        return BusyTimes("failed", f"{error.title}. {error.detail}")
    return BusyTimes(
        "connected",
        times=tuple(BusyTime(block.start, block.end, block.elsewhere) for block in found),
    )


DESK = OwnBookings(
    can_book=can_book, upcoming=upcoming, free_times=free_times, book=book, busy=busy
)
