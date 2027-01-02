"""What changed in Outlook itself (PLAN-V41 T2-11). A meeting booked here can change there too. The
week's read (`times.week`) has each event already, so it brings the bookings up to date: Outlook is
asked nothing more.

- **A Teams link that came late.** Outlook makes the link a moment after the meeting, or the person
  adds one there, as the card tells them to. It is kept on the booking while the booking is on
  Teams and has none. It is https (`microsoft.py`), and never logged.
- **A meeting moved there** moves its booking (`moved_there` says which), and the other projects are
  told, as after a move made here: the pre-read says the new day. No invite goes out, because
  Outlook sent its own. A read never writes to HubSpot: a meeting that is there waits for the
  person's Finish, which sends the new time and asks Outlook nothing.
- **Only what has settled.** A change made here that is on its way, or a moment old, is left alone:
  what was read from Outlook may be older than it, and would move the meeting back.

Not seen (**TBC**): a new place, and a meeting deleted there. One that is missing from these days
may be in another week, and is followed once those days are read.

The week is answered whatever happens here: what goes wrong is logged, with the booking's id only.
"""

import logging
import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any, Final

from apps.calendar import booking_store as store
from apps.calendar.booking import Context, _pre_read, _save
from apps.calendar.microsoft import Event
from apps.calendar.tables import Booking

log = logging.getLogger(__name__)

SETTLED: Final = timedelta(minutes=2)  # longer than what was read is kept, and than a slow move
MOVED_BY: Final = timedelta(minutes=1)  # Outlook may drop the seconds
HUBSPOT_BEHIND: Final = "It was moved in Outlook. HubSpot still has the old time."


def late_link(row: Booking, event: Event) -> str | None:
    """The link Outlook has for a booked Teams meeting that has none here."""
    on_teams = row.place_kind == "online" and row.online_with == "teams"
    if row.status not in store.LIVE or not on_teams or row.join_url is not None:
        return None
    return event.join_url


def moved_there(row: Booking, event: Event, now: datetime) -> bool:
    """Whether a booked meeting was moved in Outlook itself: it stands, nothing about it is on its
    way or has just changed, and its event has another start or end. An event that became all day,
    or a series, no longer says when this meeting is."""
    if row.status not in store.LIVE or row.pending_change or row.updated_at > now - SETTLED:
        return False
    if event.all_day or event.cancelled or event.repeats or event.end <= event.start:
        return False
    return max(abs(event.start - row.starts_at), abs(event.end - row.ends_at)) >= MOVED_BY


async def _follow(ctx: Context, booking_id: uuid.UUID, event: Event) -> None:
    """Moves the booking to where Outlook has it. Looked at again under its lock: another read, or
    a move made here, may have been first."""
    row = await store.get(ctx.session, booking_id, lock=True)
    if row is None or not moved_there(row, event, ctx.now):
        await ctx.session.commit()
        return
    behind: dict[str, Any] = {}
    if row.hubspot_state != "off" and row.hubspot_meeting_id is not None:
        behind = {"hubspot_state": "waiting", "error": HUBSPOT_BEHIND}
    await _save(
        ctx,
        row,
        status="moved",
        starts_at=event.start,
        ends_at=event.end,
        last_change_key=str(uuid.uuid4()),  # each move is its own write in HubSpot
        follow_up="done" if row.follow_up == "done" else "none",  # as `booking.move`
        **behind,
    )
    log.info("calendar_moved_in_outlook", extra={"booking_id": str(booking_id)})
    await _pre_read(ctx, row)


async def keep_up(ctx: Context, events: Sequence[Event], booked: Mapping[str, Booking]) -> None:
    """Brings the bookings of these events up to date. `booked` has them by the event's id. Never
    raises."""
    pairs = [(booked[event.id], event) for event in events if event.id in booked]
    links = [(row.id, link) for row, event in pairs if (link := late_link(row, event)) is not None]
    moves = [(row.id, event) for row, event in pairs if moved_there(row, event, ctx.now)]
    for booking_id, link in links:
        try:
            await store.keep_late_link(ctx.session, booking_id, link)
            await ctx.session.commit()
        except Exception as error:  # the week is shown all the same
            await _not_kept(ctx, "calendar_late_link_not_kept", booking_id, error)
    for booking_id, event in moves:
        try:
            await _follow(ctx, booking_id, event)
        except Exception as error:
            await _not_kept(ctx, "calendar_move_not_followed", booking_id, error)


async def _not_kept(ctx: Context, what: str, booking_id: uuid.UUID, error: Exception) -> None:
    await ctx.session.rollback()
    log.warning(what, extra={"booking_id": str(booking_id), "error": type(error).__name__})
