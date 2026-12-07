"""The database code for `calendar.bookings` (PLAN-V35 T6-1): one row a meeting booked here.

Nothing here calls Outlook or HubSpot, and nothing here commits: the booking service does both.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.tables import Booking

# A booking that holds time in the calendar.
LIVE = ("booked", "moved")


async def get(session: AsyncSession, booking_id: uuid.UUID) -> Booking | None:
    """The booking as the database has it now."""
    return await session.get(Booking, booking_id, populate_existing=True)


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
