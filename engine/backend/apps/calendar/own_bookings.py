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

Nothing here books, moves or cancels: the review card calls the booking routes.
"""

import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, connect
from apps.calendar.connect import CONNECT_FIRST, OFF_WORDS, RECONNECT_WORDS
from apps.calendar.free_times import label
from apps.calendar.microsoft import zone_of
from apps.calendar.tables import Booking
from core.config import Settings
from core.own_bookings import CanBook, OwnBooking, OwnBookings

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


DESK = OwnBookings(can_book=can_book, upcoming=upcoming)
