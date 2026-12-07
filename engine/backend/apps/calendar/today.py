"""Calendar's items on Today (PLAN-V35 T6-7 and T6-8), through the core's hook
(`core/today_items.py`, `AppSpec.today_items`).

- **The brief, an hour before** a booked client meeting: "Brief: Northwind, 2:00 pm", with one
  line built by code from saved data (who's coming, the last contact, the deal, news since:
  `brief.py`). It shows from an hour before the start until the meeting starts.
- **"How did it go?"** for each client meeting that ended 15 minutes ago with no outcome
  (`follow_up.due`), until the rep answers or skips it.

Only for the person who booked the meeting, with the Book meetings tick, and never for a
Viewer. It reads our own tables only: no Claude, no HubSpot request, no Outlook request. It
never writes. At most 5 items: the briefs first, the soonest first.
"""

from datetime import datetime, timedelta
from math import ceil
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, brief, follow_up
from apps.calendar.booking_schemas import BookingOut
from apps.calendar.bookings import booking_out
from apps.calendar.connect import BOOK_TICK
from apps.calendar.microsoft import zone_of
from apps.calendar.tables import Booking
from core.today_items import PER_PROJECT, TodayAsk, TodayItem

BRIEF_BEFORE: Final = timedelta(hours=1)  # choice 45
BRIEFS_MOST: Final = 3
PAGE: Final = "/calendar"
BRIEF_KIND: Final = "meeting_brief"
FOLLOW_UP_KIND: Final = "meeting_follow_up"
HOW_DID_IT_GO: Final = "How did it go?"


def clock_words(moment: datetime, zone: ZoneInfo) -> str:
    """'2:00 pm', in the person's time zone."""
    local = moment.astimezone(zone)
    half = "am" if local.hour < 12 else "pm"
    return f"{local.hour % 12 or 12}:{local.minute:02d} {half}"


def starts_in(start: datetime, now: datetime) -> str:
    """'Starts in 1 hour', or the minutes left."""
    minutes = max(1, ceil((start - now).total_seconds() / 60))
    if minutes >= 60:
        return "Starts in 1 hour."
    return f"Starts in {minutes} minute{'' if minutes == 1 else 's'}."


def _name(row: Booking) -> str:
    return " ".join((row.company_name or row.contact_name or row.title).split())


def brief_link(row: Booking) -> str:
    return f"{PAGE}?booking={row.id}"


def follow_up_link(row: Booking) -> str:
    return f"{PAGE}?follow_up={row.id}"


async def _brief_item(
    session: AsyncSession, row: Booking, shown: BookingOut, now: datetime
) -> TodayItem:
    zone = ZoneInfo(zone_of(row.time_zone))
    built = await brief.build(session, row, shown, now)
    return TodayItem(
        key=f"brief:{row.id}",
        kind=BRIEF_KIND,
        title=f"Brief: {_name(row)}, {clock_words(row.starts_at, zone)}",
        line=f"{starts_in(row.starts_at, now)} {built.line}".strip(),
        link=brief_link(row),
        place="next_up",
        due_at=row.starts_at,
        weight=90,
        button="Open brief",
        needs=(BOOK_TICK,),
    )


def _follow_up_item(row: Booking) -> TodayItem:
    zone = ZoneInfo(zone_of(row.time_zone))
    who = f" with {row.contact_name}" if row.contact_name else ""
    return TodayItem(
        key=f"follow_up:{row.id}",
        kind=FOLLOW_UP_KIND,
        title=f"{HOW_DID_IT_GO} {_name(row)}",
        line=(
            f"Your {clock_words(row.starts_at, zone)} meeting{who} on "
            f"{brief.day_words(row.starts_at, zone)}. Say what happened, in about 20 seconds."
        ),
        link=follow_up_link(row),
        place="next_up",
        weight=70,
        button="Answer",
        needs=(BOOK_TICK,),
    )


async def today_items(session: AsyncSession, ask: TodayAsk) -> list[TodayItem]:
    """My briefs for the meetings that start within the hour, then my meetings to follow up."""
    user_id = ask.user_id
    if user_id is None or ask.viewer or not ask.may(BOOK_TICK):
        return []
    now = ask.now
    soon = await booking_store.starting(session, user_id, now, now + BRIEF_BEFORE)
    items = [
        await _brief_item(session, row, booking_out(row), now)
        for row in soon[:BRIEFS_MOST]
        if row.hubspot_company_id is not None
    ]
    asked = await follow_up.due(session, user_id, now, limit=PER_PROJECT)
    items += [_follow_up_item(row) for row in asked]
    return items[:PER_PROJECT]
