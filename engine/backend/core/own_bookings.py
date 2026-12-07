"""A person's own booked meetings, and whether they can book, as a hook (PLAN-V35 T6-4).

The Assistant reads "Move my 2 pm with Sample Co to Thursday" and fills the review card. For
that it needs two things only Calendar knows: whether this person can book at all (Calendar set
up, their Outlook calendar connected), and which meetings they have booked. The Assistant lives
in another project, and a project never imports another, so Calendar hands both over in
`AppSpec.own_bookings`, and the Assistant asks through this module.

- **Nothing here books, moves or cancels.** The review card does that, through Calendar's own
  routes.
- **A reader reads its own tables only:** no Outlook request, no HubSpot request, no AI.
- **Never a guest's email:** a booking is told by its title, its time, its place and names.
- **A reader that fails** is logged (the project's name and the error's type only), and the
  answer says in plain words that it couldn't be read.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

# connected: the person can book. not_connected: they haven't connected their Outlook calendar.
# reconnect: Microsoft refused the saved sign-in, so they connect again. off: Calendar isn't set
# up on this server. failed: it couldn't be read just now.
BookState = Literal["connected", "not_connected", "reconnect", "off", "failed"]

FAILED_WORDS: Final = "Calendar couldn't be read just now. Try again in a moment."


@dataclass(frozen=True)
class CanBook:
    """Whether a person can book now. `words`: why not, in plain words; None when they can."""

    state: BookState
    words: str | None = None


@dataclass(frozen=True)
class OwnBooking:
    """One meeting a person booked, as another project may show it. Never the guest's email."""

    id: uuid.UUID
    title: str
    starts_at: datetime  # UTC
    ends_at: datetime  # UTC
    time_zone: str  # the zone it was booked in, like "Australia/Melbourne"
    when_label: str  # the start in that zone, ready to show: "Tue 8 Dec, 10:00 am"
    place_kind: str  # their_office, our_office, online or other
    place: str | None
    company_id: str | None  # HubSpot's ids
    company_name: str | None
    contact_id: str | None
    contact_name: str | None


@dataclass(frozen=True)
class OwnBookings:
    """The hook (see the module text).

    - `can_book(session, settings, user_id)`: whether this person can book now.
    - `upcoming(session, user_id, now, company_id, limit)`: their own meetings that hold time in
      the calendar and haven't ended, the soonest first, at most `limit`. With a `company_id`,
      only the ones with that HubSpot company.
    """

    can_book: Callable[[AsyncSession, Settings, uuid.UUID], Awaitable[CanBook]]
    upcoming: Callable[
        [AsyncSession, uuid.UUID, datetime, str | None, int], Awaitable[Sequence[OwnBooking]]
    ]


def desk_of(specs: "Sequence[AppSpec]") -> tuple[str, OwnBookings] | None:
    """The loaded project that books meetings, with its name, if any. Read with a default, so a
    stand-in that isn't a whole `AppSpec` adds nothing."""
    for spec in specs:
        hook = getattr(spec, "own_bookings", None)
        if isinstance(hook, OwnBookings):
            return str(getattr(spec, "name", "")), hook
    return None


async def can_book(
    session: AsyncSession, specs: "Sequence[AppSpec]", settings: Settings, user_id: uuid.UUID
) -> CanBook | None:
    """Whether this person can book now. None: no loaded project books meetings. Never raises."""
    desk = desk_of(specs)
    if desk is None:
        return None
    name, hook = desk
    try:
        async with session.begin_nested():
            return await hook.can_book(session, settings, user_id)
    except Exception as error:
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return CanBook("failed", FAILED_WORDS)


async def upcoming(
    session: AsyncSession,
    specs: "Sequence[AppSpec]",
    user_id: uuid.UUID,
    now: datetime,
    *,
    company_id: str | None = None,
    limit: int,
) -> list[OwnBooking] | None:
    """This person's own upcoming booked meetings, the soonest first, at most `limit`. None: no
    loaded project books meetings, or its reader failed. Never raises."""
    desk = desk_of(specs)
    if desk is None:
        return None
    name, hook = desk
    try:
        async with session.begin_nested():
            found = await hook.upcoming(session, user_id, now, company_id, limit)
    except Exception as error:
        log.warning("own_bookings_failed", extra={"app": name, "error": type(error).__name__})
        return None
    return list(found)[:limit]
