"""The database code for `calendar.bookings` (PLAN-V35 T6-1): one row a meeting booked here.

Nothing here calls Outlook or HubSpot, and nothing here commits: the booking service does both.
Two reads are for the other projects, through the core's hooks (`core/booked_meetings.py`):
`by_hubspot_meetings` and `asked_for`.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any, Final

from sqlalchemy import ColumnElement, and_, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.tables import Booking
from core.booked_meetings import BookingRow, BookingsAsk, BookingWhat

# A booking that holds time in the calendar.
LIVE = ("booked", "moved")
TURNS_LOCK: Final = 7_244_811  # a Postgres advisory lock key, used with the person's id
# A booking Outlook has confirmed, and how it stands in the core's words. One that is still on its
# way, or that Outlook refused, isn't a meeting.
CONFIRMED: Final[dict[str, BookingWhat]] = {
    "booked": "booked",
    "moved": "moved",
    "cancelled": "cancelled",
}


async def get(
    session: AsyncSession, booking_id: uuid.UUID, *, lock: bool = False
) -> Booking | None:
    """The booking as the database has it now. `lock`: nobody else changes it until the transaction
    ends (PLAN-V41 T2-11). Hold it for our own database only, as `take_turns`."""
    return await session.get(Booking, booking_id, populate_existing=True, with_for_update=lock)


async def by_send_key(session: AsyncSession, user_id: uuid.UUID, send_key: str) -> Booking | None:
    found: Booking | None = await session.scalar(
        select(Booking)
        .where(Booking.user_id == user_id, Booking.send_key == send_key)
        .execution_options(populate_existing=True)
    )
    return found


async def add(session: AsyncSession, **values: Any) -> Booking:
    """Adds a booking, or gives back the one this person already made with this send key: two
    clicks at once make one row."""
    await session.execute(
        insert(Booking)
        .values(**values)
        .on_conflict_do_nothing(index_elements=[Booking.user_id, Booking.send_key])
    )
    found = await by_send_key(session, values["user_id"], values["send_key"])
    if found is None:  # pragma: no cover - the row was just written
        raise LookupError("the booking wasn't saved")
    return found


async def take_turns(session: AsyncSession, user_id: uuid.UUID) -> None:
    """One of this person's bookings at a time, until the transaction ends (PLAN-V41 T1-6): two
    cards that book one meeting at the same moment can't both find that nobody has. Hold it for
    our own database only, never while Outlook or HubSpot is asked."""
    lock = text("SELECT pg_advisory_xact_lock(CAST(:space AS integer), hashtext(:key))")
    await session.execute(lock, {"space": TURNS_LOCK, "key": str(user_id)})


async def same_meeting(
    session: AsyncSession,
    user_id: uuid.UUID,
    now: datetime,
    *,
    send_key: str,
    note_id: str | None,
    contact_id: str | None,
    starts_at: datetime,
) -> list[Booking]:
    """This person's other bookings of the same meeting, the first one first: from the same call
    note while its meeting isn't over, or with the same guest at the same start. A cancelled one
    isn't in it, and neither is `send_key`'s own."""
    same: list[ColumnElement[bool]] = []
    if note_id is not None:
        from_note = and_(Booking.source == "call_note", Booking.source_ref == note_id)
        same.append(and_(from_note, Booking.ends_at > now))
    if contact_id is not None:
        same.append(and_(Booking.hubspot_contact_id == contact_id, Booking.starts_at == starts_at))
    if not same:
        return []
    rows = await session.scalars(
        select(Booking)
        .where(
            Booking.user_id == user_id,
            Booking.send_key != send_key,
            Booking.status != "cancelled",
            or_(*same),
        )
        .order_by(Booking.created_at, Booking.id)
        .execution_options(populate_existing=True)
    )
    return list(rows)


async def drop(session: AsyncSession, row: Booking) -> None:
    """Deletes a booking that never reached Outlook: no invite went, so there is nothing to
    finish, move or cancel, and its send key is free for a new booking. Never a booked one."""
    if row.status in LIVE or row.status == "cancelled" or row.outlook_event_id:
        raise ValueError("a booked meeting's row is never deleted")
    await session.delete(row)
    await session.flush()


async def by_events(
    session: AsyncSession, user_id: uuid.UUID, event_ids: Sequence[str]
) -> dict[str, Booking]:
    """This person's bookings for these Outlook events, by the event's id: the week view's
    "booked here" mark."""
    if not event_ids:
        return {}
    rows = await session.scalars(
        select(Booking).where(
            Booking.user_id == user_id, Booking.outlook_event_id.in_(list(event_ids))
        )
    )
    return {row.outlook_event_id: row for row in rows if row.outlook_event_id}


async def keep_late_link(session: AsyncSession, booking_id: uuid.UUID, link: str) -> None:
    """Keeps a Teams link that came after the booking, only while it still stands on Teams with
    none: another read may have kept it, or a move may have changed the place, a moment ago."""
    await session.execute(
        update(Booking)
        .where(
            Booking.id == booking_id,
            Booking.status.in_(LIVE),
            Booking.place_kind == "online",
            Booking.online_with == "teams",
            Booking.join_url.is_(None),
        )
        .values(join_url=link)
        .execution_options(synchronize_session=False)
    )


async def between(
    session: AsyncSession,
    user_id: uuid.UUID,
    start: datetime,
    end: datetime,
    *,
    live_only: bool = True,
) -> list[Booking]:
    """This person's bookings that start in the window, the earliest first."""
    query = select(Booking).where(
        Booking.user_id == user_id, Booking.starts_at >= start, Booking.starts_at < end
    )
    if live_only:
        query = query.where(Booking.status.in_(LIVE))
    return list(await session.scalars(query.order_by(Booking.starts_at, Booking.id)))


async def starting(
    session: AsyncSession, user_id: uuid.UUID, after: datetime, until: datetime
) -> list[Booking]:
    """This person's live bookings that start after `after` and no later than `until`, the
    soonest first: the meetings a brief is due for."""
    return list(
        await session.scalars(
            select(Booking)
            .where(
                Booking.user_id == user_id,
                Booking.status.in_(LIVE),
                Booking.starts_at > after,
                Booking.starts_at <= until,
            )
            .order_by(Booking.starts_at, Booking.id)
        )
    )


async def mine(
    session: AsyncSession,
    user_id: uuid.UUID,
    now: datetime,
    *,
    when: str,
    limit: int,
    offset: int,
) -> tuple[list[Booking], int]:
    """One page of this person's bookings, and how many there are in all. `upcoming`: not
    ended and not cancelled, the soonest first. `past`: ended or cancelled, the newest first.
    `all`: every one, the newest first."""
    mine_only = Booking.user_id == user_id
    query = select(Booking).where(mine_only)
    count = select(func.count()).select_from(Booking).where(mine_only)
    if when == "upcoming":
        ahead = and_(Booking.ends_at > now, Booking.status != "cancelled")
        query = query.where(ahead).order_by(Booking.starts_at, Booking.id)
        count = count.where(ahead)
    elif when == "past":
        behind = or_(Booking.ends_at <= now, Booking.status == "cancelled")
        query = query.where(behind).order_by(Booking.starts_at.desc(), Booking.id)
        count = count.where(behind)
    else:
        query = query.order_by(Booking.starts_at.desc(), Booking.id)
    rows = list(await session.scalars(query.limit(limit).offset(offset)))
    return rows, int(await session.scalar(count) or 0)


async def upcoming_own(
    session: AsyncSession,
    user_id: uuid.UUID,
    now: datetime,
    *,
    company_id: str | None = None,
    limit: int,
) -> list[Booking]:
    """This person's own live bookings that haven't ended, the soonest first: the ones a move
    or a cancel can change. With a `company_id`, only that company's."""
    query = select(Booking).where(
        Booking.user_id == user_id, Booking.status.in_(LIVE), Booking.ends_at > now
    )
    if company_id is not None:
        query = query.where(Booking.hubspot_company_id == company_id)
    return list(await session.scalars(query.order_by(Booking.starts_at, Booking.id).limit(limit)))


async def for_company(
    session: AsyncSession, company_id: str, *, after: datetime, limit: int = 5
) -> list[Booking]:
    """A company's next booked meetings, whoever booked them (a company shows its next one)."""
    return list(
        await session.scalars(
            select(Booking)
            .where(
                Booking.hubspot_company_id == company_id,
                Booking.status.in_(LIVE),
                Booking.ends_at > after,
            )
            .order_by(Booking.starts_at, Booking.id)
            .limit(limit)
        )
    )


async def by_hubspot_meetings(session: AsyncSession, meeting_ids: Sequence[str]) -> set[str]:
    """Which of these HubSpot meetings were booked here: the Meetings list's "Booked here"."""
    if not meeting_ids:
        return set()
    rows = await session.scalars(
        select(Booking.hubspot_meeting_id).where(Booking.hubspot_meeting_id.in_(list(meeting_ids)))
    )
    return {row for row in rows if row}


def _as_read(row: Booking) -> BookingRow:
    """A booking as another project reads it."""
    return BookingRow(
        id=row.id,
        user_id=row.user_id,
        what=CONFIRMED[row.status],
        title=row.title,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        place_kind=row.place_kind,
        place=row.place,
        online_with=row.online_with,
        company_id=row.hubspot_company_id,
        company_name=row.company_name,
        contact_id=row.hubspot_contact_id,
        contact_name=row.contact_name,
        deal_id=row.hubspot_deal_id,
        hubspot_meeting_id=row.hubspot_meeting_id,
        hubspot_done=row.hubspot_state == "done",
        form_id=row.meeting_form_id,
        follow_up=row.follow_up,
        about=row.about,
        join_url=row.join_url,
    )


async def asked_for(session: AsyncSession, ask: BookingsAsk) -> list[BookingRow]:
    """The confirmed bookings another project asks for (PLAN-V41 T2-1), the soonest first."""
    wanted: list[ColumnElement[bool]] = []
    if ask.windows and (ask.user_ids is None or ask.user_ids):
        inside = or_(
            *(
                and_(Booking.starts_at >= start, Booking.starts_at < end)
                for start, end in ask.windows
            )
        )
        theirs = None if ask.user_ids is None else Booking.user_id.in_(list(ask.user_ids))
        wanted.append(inside if theirs is None else and_(inside, theirs))
    if ask.meeting_ids:
        wanted.append(Booking.hubspot_meeting_id.in_(list(ask.meeting_ids)))
    if ask.form_ids:
        wanted.append(Booking.meeting_form_id.in_(list(ask.form_ids)))
    if not wanted:
        return []
    rows = await session.scalars(
        select(Booking)
        .where(Booking.status.in_(list(CONFIRMED)), or_(*wanted))
        .order_by(Booking.starts_at, Booking.id)
    )
    return [_as_read(row) for row in rows]
