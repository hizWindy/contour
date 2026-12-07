"""Free times, the week's events and the clash check, for one person (PLAN-V35 T6-3).

The service between the routes (`api_times.py`) and the pure rules (`free_times.py`): it reads
the person's Outlook events through `Outlook`, marks the ones booked here, and answers what the
screens show. A person who isn't connected gets a plain state ("connect first"), not an error.
Free: no Claude, and one read of Outlook a call.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, free_times
from apps.calendar.connect import (
    CONNECT_FIRST,
    OFF_WORDS,
    RECONNECT_WORDS,
    CalendarOff,
    NeedsReconnect,
    NotConnected,
    Outlook,
)
from apps.calendar.free_times import Hours
from apps.calendar.links import outlook_link
from apps.calendar.microsoft import Event, Microsoft
from apps.calendar.schemas import (
    Clash,
    ClashIn,
    ClashOut,
    ConnectionState,
    FreeTimesOut,
    Slot,
    WeekEvent,
    WeekOut,
)
from core.config import Settings

DEFAULT_ZONE: Final = "Australia/Melbourne"
WEEK: Final = timedelta(days=7)
NOT_BUSY: Final = free_times.NOT_BUSY


def _state(error: Exception) -> tuple[ConnectionState, str]:
    if isinstance(error, CalendarOff):
        return "off", OFF_WORDS
    if isinstance(error, NeedsReconnect):
        return "reconnect", RECONNECT_WORDS
    return "not_connected", CONNECT_FIRST


def _hours(settings: Settings) -> Hours:
    return Hours.of(settings.calendar_day_start, settings.calendar_day_end)


async def _events(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook,
    user_id: uuid.UUID,
    now: datetime,
    start: datetime,
    end: datetime,
) -> list[Event]:
    async def read(client: Microsoft, access: str) -> list[Event]:
        return await client.events(access, start, end)

    return await outlook.call(session, settings, user_id, now, read)


async def best(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    *,
    minutes: int | None = None,
    place_kind: str = "their_office",
) -> FreeTimesOut:
    """The best 3 free times over the next 5 working days. Raises a `MicrosoftError` when
    Outlook can't be read."""
    length = minutes or settings.calendar_meeting_minutes
    if outlook is None:
        return FreeTimesOut(
            state="off", time_zone=DEFAULT_ZONE, minutes=length, slots=[], error=OFF_WORDS
        )
    zone_name = await outlook.time_zone(session, user_id)
    zone = ZoneInfo(zone_name)
    start, end = free_times.window(now, zone)
    try:
        events = await _events(session, settings, outlook, user_id, now, start, end)
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = _state(error)
        return FreeTimesOut(state=state, time_zone=zone_name, minutes=length, slots=[], error=words)
    blocks = free_times.busy_blocks(events, zone, settings.calendar_office_words)
    slots = free_times.best_slots(
        blocks,
        now=now,
        zone=zone,
        hours=_hours(settings),
        minutes=length,
        travel_minutes=settings.calendar_travel_minutes,
        elsewhere=place_kind in free_times.ELSEWHERE_KINDS,
    )
    return FreeTimesOut(
        state="connected",
        time_zone=zone_name,
        minutes=length,
        slots=[
            Slot(
                starts_at=slot.start,
                ends_at=slot.end,
                day=slot.day.isoformat(),
                label=free_times.label(slot.start, zone),
            )
            for slot in slots
        ],
        error=None,
    )


def week_window(now: datetime, zone: ZoneInfo, start: date | None) -> tuple[datetime, datetime]:
    """Seven days from `start` (a day in the person's time zone), else from this week's Monday."""
    today = now.astimezone(zone).date()
    first = start or today - timedelta(days=today.weekday())
    begins = datetime.combine(first, time.min, tzinfo=zone).astimezone(UTC)
    ends = datetime.combine(first + WEEK, time.min, tzinfo=zone).astimezone(UTC)
    return begins, ends


def all_day_days(event: Event) -> tuple[date, date]:
    """The days an all-day event covers: its first day, and the day after its last. Its two
    times are midnights that name days, not moments (`microsoft.Event`)."""
    first, after = event.start.astimezone(UTC).date(), event.end.astimezone(UTC).date()
    return first, max(after, first + timedelta(days=1))


def in_week(event: Event, first: date) -> bool:
    """Whether an event Outlook sent belongs to the 7 days from `first`. A timed event does:
    Outlook sends only the ones that touch the window. An all-day event belongs to its own
    days: Outlook also sends the one of the day before the week (east of UTC, the week starts
    while that day's midnight-to-midnight UTC is still going), or of the day after it (west of
    UTC), and those are left out."""
    if not event.all_day:
        return True
    starts, after = all_day_days(event)
    return starts < first + WEEK and after > first


async def week(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    *,
    start: date | None = None,
) -> WeekOut:
    """The week's events for the week view: the person's own Outlook events, each with only
    its start, end, title and place, and whether it is a client meeting booked here."""
    zone_name = await outlook.time_zone(session, user_id) if outlook is not None else DEFAULT_ZONE
    zone = ZoneInfo(zone_name)
    begins, ends = week_window(now, zone, start)

    def answer(state: ConnectionState, events: list[WeekEvent], words: str | None) -> WeekOut:
        return WeekOut(
            state=state,
            time_zone=zone_name,
            starts_at=begins,
            ends_at=ends,
            day_start=settings.calendar_day_start,
            day_end=settings.calendar_day_end,
            events=events,
            error=words,
        )

    if outlook is None:
        return answer("off", [], OFF_WORDS)
    try:
        events = await _events(session, settings, outlook, user_id, now, begins, ends)
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = _state(error)
        return answer(state, [], words)
    first_day = begins.astimezone(zone).date()
    events = [event for event in events if not event.cancelled and in_week(event, first_day)]
    booked = await booking_store.by_events(session, user_id, [event.id for event in events])
    shown: list[WeekEvent] = []
    for event in events:
        booking = booked.get(event.id)
        kind = event.show_as.strip().lower()
        shown.append(
            WeekEvent(
                id=event.id,
                title=event.title or "Busy",
                starts_at=event.start,
                ends_at=event.end,
                all_day=event.all_day,
                place=event.place,
                busy=kind not in NOT_BUSY,
                tentative=kind == "tentative",
                booked_here=booking is not None,
                booking_id=booking.id if booking is not None else None,
                company_name=booking.company_name if booking is not None else None,
                outlook_link=outlook_link(event.link),
            )
        )
    return answer("connected", shown, None)


async def clash(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    body: ClashIn,
) -> ClashOut:
    """Whether one time is free: what it would clash with (an event, or an event's travel
    time), and whether it is outside the working day or in the past."""
    start, end = body.starts_at.astimezone(UTC), body.ends_at.astimezone(UTC)
    in_past = start < now
    if outlook is None:
        return ClashOut(
            state="off", clashes=[], outside_hours=False, in_past=in_past, error=OFF_WORDS
        )
    zone = ZoneInfo(await outlook.time_zone(session, user_id))
    outside = free_times.outside_hours(start, end, zone, _hours(settings))
    travel = timedelta(minutes=settings.calendar_travel_minutes)
    # All-day events come back with the window they touch, so a day either side is enough.
    try:
        events = await _events(
            session, settings, outlook, user_id, now, start - travel - WEEK / 7, end + travel
        )
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = _state(error)
        return ClashOut(
            state=state, clashes=[], outside_hours=outside, in_past=in_past, error=words
        )
    blocks = free_times.busy_blocks(events, zone, settings.calendar_office_words)
    found = free_times.clashes(
        start,
        end,
        blocks,
        travel_minutes=settings.calendar_travel_minutes,
        elsewhere=body.place_kind in free_times.ELSEWHERE_KINDS,
        ignore_event_id=body.ignore_event_id,
    )
    return ClashOut(
        state="connected",
        clashes=[
            Clash(
                title=item.block.title or "Busy",
                starts_at=item.block.start,
                ends_at=item.block.end,
                travel=item.travel,
            )
            for item in found
        ],
        outside_hours=outside,
        in_past=in_past,
        error=None,
    )
