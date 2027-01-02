"""A booking as a screen shows it, and a person's own bookings (PLAN-V35 T6-4).

A person sees and changes only the meetings they booked themselves, an Admin too: each invite
goes from the booker's own Outlook calendar, so nobody else can move or cancel it. The guest is
shown by name, never by email. So the link to join an online meeting (PLAN-V41 T2-8) is only ever in
the booker's own answers.
"""

import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store
from apps.calendar.booking import UNSENT
from apps.calendar.booking_schemas import (
    BookingCompany,
    BookingContact,
    BookingOut,
    BookingPage,
    BookingWhen,
)
from apps.calendar.free_times import label
from apps.calendar.links import outlook_link
from apps.calendar.microsoft import zone_of
from apps.calendar.platforms import where_it_is
from apps.calendar.tables import Booking


def waits_for_outlook(row: Booking) -> bool:
    """Outlook's half is missing: it never answered, it refused the booking, or a move or a
    cancel is on its way."""
    return row.status in UNSENT or row.pending_change is not None


def needs_finish(row: Booking) -> bool:
    """Something is half-done, so the booking is in Calendar's "Bookings to finish": Outlook's
    half, or HubSpot's."""
    return waits_for_outlook(row) or row.hubspot_state in ("waiting", "failed")


def booking_out(row: Booking) -> BookingOut:
    """The booking, for the person who booked it and nobody else."""
    zone_name = zone_of(row.time_zone)
    where = where_it_is(row)
    return BookingOut(
        id=row.id,
        status=row.status,
        source=row.source,
        source_ref=row.source_ref,
        title=row.title,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        time_zone=zone_name,
        when_label=label(row.starts_at, ZoneInfo(zone_name)),
        place_kind=where.kind,
        place=where.place,
        online_with=where.online_with,
        join_url=where.join_url,
        link_missing=row.status in booking_store.LIVE and where.wants_teams_link,
        about=row.about,
        about_in_invite=row.about_in_invite,
        company=(
            BookingCompany(id=row.hubspot_company_id, name=row.company_name)
            if row.hubspot_company_id
            else None
        ),
        contact=(
            BookingContact(id=row.hubspot_contact_id, name=row.contact_name)
            if row.hubspot_contact_id
            else None
        ),
        deal_id=row.hubspot_deal_id,
        outlook_link=outlook_link(row.outlook_link),
        hubspot_state=row.hubspot_state,
        hubspot_meeting_id=row.hubspot_meeting_id,
        meeting_form_id=row.meeting_form_id,
        follow_up=row.follow_up,
        needs_finish=needs_finish(row),
        error=row.error,
        cancelled_at=row.cancelled_at,
        created_at=row.created_at,
    )


async def one(session: AsyncSession, user_id: uuid.UUID, booking_id: uuid.UUID) -> Booking | None:
    """My booking, or None: someone else's is as if it weren't there."""
    row = await booking_store.get(session, booking_id)
    return row if row is not None and row.user_id == user_id else None


async def mine(
    session: AsyncSession,
    user_id: uuid.UUID,
    now: datetime,
    *,
    when: BookingWhen,
    limit: int,
    offset: int,
) -> BookingPage:
    rows, total = await booking_store.mine(
        session, user_id, now, when=when, limit=limit, offset=offset
    )
    return BookingPage(
        items=[booking_out(row) for row in rows], total=total, limit=limit, offset=offset
    )
