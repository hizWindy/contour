"""Free times, the week's events and the clash check, for one person (PLAN-V35 T6-3).

The service between the routes (`api_times.py`) and the pure rules (`free_times.py`): it reads
the person's Outlook events through `Outlook`, marks the ones booked here, and answers what the
screens show. A person who isn't connected gets a plain state ("connect first"), not an error.

**Kept for 30 seconds** (PLAN-V41 T1-3, `kept_events.py`): the week view and the clash check read
whole weeks and share what they read. So trying three times in one week reads Outlook once, and a
time picked on the week is checked at once. Free times are read from Outlook each time and never
kept: they are offered to a client, so they must be free now, not 30 seconds ago.

Free: no Claude, and at most one read of Outlook a call.
"""

import re
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, time, timedelta
from functools import partial
from typing import Final
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, bookings, free_times
from apps.calendar.booking import Context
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
from apps.calendar.outlook_changes import keep_up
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
from apps.calendar.tables import Booking
from core.config import Settings

DEFAULT_ZONE: Final = "Australia/Melbourne"
DAY: Final = timedelta(days=1)
WEEK_DAYS: Final = 7
MOST_DAYS: Final = 42  # a month on the screen: six weeks (PLAN-V41 T2-1)
NOT_BUSY: Final = free_times.NOT_BUSY


def state_of(error: Exception) -> tuple[ConnectionState, str]:
    """Why a person's calendar can't be read: the state, and it in plain words."""
    if isinstance(error, CalendarOff):
        return "off", OFF_WORDS
    if isinstance(error, NeedsReconnect):
        return "reconnect", RECONNECT_WORDS
    return "not_connected", CONNECT_FIRST


def _hours(settings: Settings) -> Hours:
    return Hours.of(settings.calendar_day_start, settings.calendar_day_end)


def outside_hours(start: datetime, end: datetime, zone: ZoneInfo, settings: Settings) -> bool:
    """Whether a meeting falls outside the working day of Calendar's settings. By code only, so
    the booking card's draft says it without asking Outlook."""
    return free_times.outside_hours(start, end, zone, _hours(settings))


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


async def _kept_events(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook,
    user_id: uuid.UUID,
    now: datetime,
    begins: datetime,
    ends: datetime,
) -> tuple[Event, ...]:
    """The person's events from `begins` to `ends` and a day either side, at most 30 seconds old:
    the ones kept, else read from Outlook and kept. A meeting near either end needs the day past
    it: its travel time and its own end can cross midnight, and an all-day event's midnights are
    UTC's, not the person's. Our own table is read first, each time, so nothing kept answers for
    someone who isn't connected, or for an account they no longer use."""
    sign_in = await outlook.sign_in_of(session, settings, user_id)

    async def read() -> list[Event]:
        return await _events(session, settings, outlook, user_id, now, begins - DAY, ends + DAY)

    await session.commit()  # no connection is held while Outlook answers, whoever asked it
    return await outlook.kept.get(user_id, (sign_in, begins, ends), now, read)


async def best(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    *,
    minutes: int | None = None,
    place_kind: str = "their_office",
    day: date | None = None,
) -> FreeTimesOut:
    """The best 3 free times over the next 5 working days, or from `day`, the one that was picked,
    with that day's best two first (PLAN-V41 T2-11). Raises a `MicrosoftError` when Outlook can't
    be read."""
    pick = partial(free_times.best_slots, first=day)
    return await _free(session, settings, outlook, user_id, now, pick, minutes, place_kind, day)


async def one_each(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    *,
    most: int,
    minutes: int | None = None,
    place_kind: str = "their_office",
) -> FreeTimesOut:
    """Up to `most` free times over the same 5 working days, for that many different meetings:
    none is at a time that another one took (PLAN-V41 T2-10). One read of Outlook, however many.
    Raises a `MicrosoftError` when Outlook can't be read."""
    pick = partial(free_times.one_each, most=most)
    return await _free(session, settings, outlook, user_id, now, pick, minutes, place_kind)


async def _free(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    pick: Callable[..., list[free_times.Slot]],
    minutes: int | None,
    place_kind: str,
    day: date | None = None,
) -> FreeTimesOut:
    """The free times that `pick` takes from one read of the next 5 working days, or of the 5 from
    `day`."""
    length = minutes or settings.calendar_meeting_minutes
    if outlook is None:
        return FreeTimesOut(
            state="off", time_zone=DEFAULT_ZONE, minutes=length, slots=[], error=OFF_WORDS
        )
    zone_name = await outlook.time_zone(session, user_id)
    zone = ZoneInfo(zone_name)
    start, end = free_times.window(now, zone, first=day)
    try:
        events = await _events(session, settings, outlook, user_id, now, start, end)
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = state_of(error)
        return FreeTimesOut(state=state, time_zone=zone_name, minutes=length, slots=[], error=words)
    blocks = free_times.busy_blocks(events, zone, settings.calendar_office_words)
    slots = pick(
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


async def busy(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    begins: datetime,
    ends: datetime,
) -> list[free_times.Block]:
    """The stretches between two moments that are taken in the person's own calendar, as free
    times count them, the earliest first (PLAN-V41 T3-5). Raises `CalendarOff`, `NotConnected` or
    `NeedsReconnect` when there is no calendar to read, and a `MicrosoftError` when Outlook can't
    be read."""
    if outlook is None:
        raise CalendarOff
    zone = ZoneInfo(await outlook.time_zone(session, user_id))
    events = await _kept_events(session, settings, outlook, user_id, now, begins, ends)
    blocks = free_times.busy_blocks(events, zone, settings.calendar_office_words)
    return [block for block in blocks if block.start < ends and block.end > begins]


def week_window(
    moment: datetime, zone: ZoneInfo, start: date | None = None, days: int = WEEK_DAYS
) -> tuple[datetime, datetime]:
    """A week, or `days` days, from `start` (a day in the person's time zone), else from the
    Monday of the week that holds `moment`."""
    day = moment.astimezone(zone).date()
    first = start or day - timedelta(days=day.weekday())
    begins = datetime.combine(first, time.min, tzinfo=zone).astimezone(UTC)
    last = first + timedelta(days=days)
    ends = datetime.combine(last, time.min, tzinfo=zone).astimezone(UTC)
    return begins, ends


def all_day_days(event: Event) -> tuple[date, date]:
    """The days an all-day event covers: its first day, and the day after its last. Its two
    times are midnights that name days, not moments (`microsoft.Event`)."""
    first, after = event.start.astimezone(UTC).date(), event.end.astimezone(UTC).date()
    return first, max(after, first + timedelta(days=1))


def in_week(event: Event, begins: datetime, ends: datetime, zone: ZoneInfo) -> bool:
    """Whether an event belongs to the days from `begins` to `ends`, two midnights in the
    person's time zone. What was read holds a day more either side. A timed event belongs when it
    starts in them, or is still going as they begin. An all-day event belongs to its own days: as
    midnight-to-midnight UTC, the one of the day before is still going when the week starts east
    of UTC, and the one of the day after has begun when it ends west of UTC."""
    if event.all_day:
        starts, after = all_day_days(event)
        return starts < ends.astimezone(zone).date() and after > begins.astimezone(zone).date()
    return event.start < ends and (event.start >= begins or event.end > begins)


def shown_place(event: Event, booking: Booking | None) -> str | None:
    """The event's place, as the week shows it. A booking's pasted Zoom or Google Meet link stays
    out of it (PLAN-V41 T2-8): it is long, and Join opens it. So it says "Zoom"."""
    link = booking.join_url if booking is not None else None
    if not link or not event.place:
        return event.place
    return re.sub(rf":?\s*{re.escape(link)}", "", event.place).strip(" ,") or None


async def week(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    *,
    start: date | None = None,
    days: int = WEEK_DAYS,
    fresh: bool = False,
    app: FastAPI | None = None,
) -> WeekOut:
    """The week's events for the week view, or those of `days` days for a day or a month: the
    person's own Outlook events, each with only its start, end, title and place, and whether it
    is a client meeting booked here. `fresh` (Sync) empties what is kept of this person's events
    first, so it reads Outlook again. What changed in Outlook itself is then kept on the bookings
    (`outlook_changes.py`), and told to the projects of `app`."""
    zone_name = await outlook.time_zone(session, user_id) if outlook is not None else DEFAULT_ZONE
    zone = ZoneInfo(zone_name)
    begins, ends = week_window(now, zone, start, days)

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
    if fresh:
        outlook.kept.drop(user_id)
    try:
        found = await _kept_events(session, settings, outlook, user_id, now, begins, ends)
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = state_of(error)
        return answer(state, [], words)
    events = [
        event for event in found if not event.cancelled and in_week(event, begins, ends, zone)
    ]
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
                place=shown_place(event, booking),
                busy=kind not in NOT_BUSY,
                tentative=kind == "tentative",
                booked_here=booking is not None,
                booking_id=booking.id if booking is not None else None,
                company_name=booking.company_name if booking is not None else None,
                outlook_link=outlook_link(event.link),
            )
        )
    ctx = Context(
        session=session,
        settings=settings,
        outlook=outlook,
        hubspot=None,  # a read never writes there
        user_id=user_id,
        now=now,
        app=app,
        specs=app.state.apps if app is not None else (),
    )
    await keep_up(ctx, events, booked)
    return answer("connected", shown, None)


async def _event_of(
    session: AsyncSession, user_id: uuid.UUID, booking_id: uuid.UUID | None
) -> str | None:
    """Outlook's id for the event of my own booking. None for one that isn't mine or isn't there:
    the check then answers as it does without a booking, and says nothing about it."""
    row = await bookings.one(session, user_id, booking_id) if booking_id is not None else None
    return row.outlook_event_id if row is not None else None


async def clash(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    body: ClashIn,
) -> ClashOut:
    """Whether one time is free: what it would clash with (an event, or an event's travel
    time), and whether it is outside the working day or in the past. It looks in the whole week
    that holds the time, kept for 30 seconds. A booking being moved never clashes with itself."""
    start, end = body.starts_at.astimezone(UTC), body.ends_at.astimezone(UTC)
    in_past = start < now
    if outlook is None:
        return ClashOut(
            state="off", clashes=[], outside_hours=False, in_past=in_past, error=OFF_WORDS
        )
    zone = ZoneInfo(await outlook.time_zone(session, user_id))
    outside = outside_hours(start, end, zone, settings)
    moving = await _event_of(session, user_id, body.booking_id)
    begins, ends = week_window(start, zone)
    try:
        events = await _kept_events(
            session, settings, outlook, user_id, now, begins, max(ends, end)
        )
    except (CalendarOff, NotConnected, NeedsReconnect) as error:
        state, words = state_of(error)
        return ClashOut(
            state=state, clashes=[], outside_hours=outside, in_past=in_past, error=words
        )
    others = [event for event in events if event.id != moving]
    blocks = free_times.busy_blocks(others, zone, settings.calendar_office_words)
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
