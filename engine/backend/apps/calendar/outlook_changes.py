"""What changed in Outlook itself (PLAN-V41 T2-11). A meeting booked here can change there too. The
week's read (`times.week`) has each event already, so it brings the bookings up to date: Outlook is
asked nothing more.

- **A Teams link that came late.** Outlook makes the link a moment after the meeting, or the person
  adds one there, as the card tells them to. It is kept on the booking while the booking is on
  Teams and has none. It is https (`microsoft.py`), and never logged.

The week is answered whatever happens here: what goes wrong is logged, with the booking's id only.
"""

import logging
from collections.abc import Mapping, Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store as store
from apps.calendar.microsoft import Event
from apps.calendar.tables import Booking

log = logging.getLogger(__name__)


def late_link(row: Booking, event: Event) -> str | None:
    """The link Outlook has for a booked Teams meeting that has none here."""
    on_teams = row.place_kind == "online" and row.online_with == "teams"
    if row.status not in store.LIVE or not on_teams or row.join_url is not None:
        return None
    return event.join_url


async def keep_up(
    session: AsyncSession, events: Sequence[Event], booked: Mapping[str, Booking]
) -> None:
    """Brings the bookings of these events up to date. `booked` has them by the event's id. Never
    raises."""
    pairs = [(booked[event.id], event) for event in events if event.id in booked]
    links = [(row.id, link) for row, event in pairs if (link := late_link(row, event)) is not None]
    for booking_id, link in links:
        try:
            await store.keep_late_link(session, booking_id, link)
            await session.commit()
        except Exception as error:  # the week is shown all the same
            await session.rollback()
            log.warning(
                "calendar_late_link_not_kept",
                extra={"booking_id": str(booking_id), "error": type(error).__name__},
            )
