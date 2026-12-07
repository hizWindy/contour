"""A meeting booked in Calendar, told to the other projects (PLAN-V35 choice 43).

After a booking is in Outlook (and in HubSpot, when that is on), Calendar tells every loaded
project that has `AppSpec.meeting_booked`. Companies starts the pre-read's draft there, so
Calendar never imports Companies and Companies never imports Calendar. The first id a hook gives
back is kept on the booking as its pre-read.

A hook reads and writes its own tables only. One that fails is logged (its kind only) and left
out: the booking stands.

Two more hooks go the other way, so nobody imports Calendar either:

- `AppSpec.booked_here`: which of these HubSpot meetings were booked in Contour HQ, for the
  Meetings list's "Booked here" mark (`booked_here`). Calendar answers from its bookings.
- `AppSpec.meetings_refreshed`: called after each read of HubSpot's meetings (the 15-minute
  refresh and Sync), with a session and the time (`after_refresh`). Calendar marks the meetings
  to ask "How did it go?" about there. Each project gets its own session, saved after it. One
  that fails is logged and left out.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class BookedMeeting:
    """What a project is told. Never the guest's email, and never the invite's text."""

    booking_id: uuid.UUID
    user_id: uuid.UUID  # who booked it
    title: str
    starts_at: datetime
    ends_at: datetime
    place_kind: str  # their_office, our_office, online or other
    place: str | None
    company_id: str | None  # HubSpot's ids
    company_name: str | None
    contact_id: str | None
    deal_id: str | None
    hubspot_meeting_id: str | None  # None: not logged in HubSpot (yet)
    # The pre-read this meeting already has: the project is told again because the meeting
    # moved, or because its HubSpot meeting arrived after the pre-read started. None: the first
    # time it is told.
    form_id: uuid.UUID | None = None


type OnMeetingBooked = Callable[[FastAPI, AsyncSession, BookedMeeting], Awaitable[uuid.UUID | None]]
type BookedHere = Callable[[AsyncSession, Sequence[str]], Awaitable[Collection[str]]]
type OnMeetingsRefreshed = Callable[[AsyncSession, datetime], Awaitable[object]]


async def tell_projects(
    app: FastAPI, session: AsyncSession, specs: Sequence["AppSpec"], booked: BookedMeeting
) -> uuid.UUID | None:
    """Tells each project with the hook, in the order they are loaded. Gives the first id a
    hook answers (the pre-read it started), or None. Never raises."""
    first: uuid.UUID | None = None
    for spec in specs:
        hook = spec.meeting_booked
        if hook is None:
            continue
        try:
            made = await hook(app, session, booked)
        except Exception as error:
            log.warning(
                "meeting_booked_hook_failed",
                extra={"app": spec.name, "error": type(error).__name__},
            )
            try:
                await session.rollback()
            except Exception:  # pragma: no cover - the session is gone
                log.warning("meeting_booked_hook_rollback_failed")
            continue
        if first is None and made is not None:
            first = made
    return first


async def booked_here(
    session: AsyncSession, specs: Sequence["AppSpec"], meeting_ids: Sequence[str]
) -> set[str]:
    """Which of these HubSpot meetings were booked in Contour HQ. A reader that fails adds
    nothing: the list still shows, without the mark. Never raises."""
    found: set[str] = set()
    if not meeting_ids:
        return found
    for spec in specs:
        reader = spec.booked_here
        if reader is None:
            continue
        try:
            async with session.begin_nested():
                found.update(await reader(session, meeting_ids))
        except Exception as error:
            log.warning(
                "booked_here_failed", extra={"app": spec.name, "error": type(error).__name__}
            )
    return found


async def after_refresh(
    sessions: async_sessionmaker[AsyncSession], specs: Sequence["AppSpec"], now: datetime
) -> None:
    """Tells each project with the hook that HubSpot's meetings were just read. Each gets its
    own session, saved after it. Never raises."""
    for spec in specs:
        hook = spec.meetings_refreshed
        if hook is None:
            continue
        try:
            async with sessions() as session:
                await hook(session, now)
                await session.commit()
        except Exception as error:
            log.warning(
                "meetings_refreshed_hook_failed",
                extra={"app": spec.name, "error": type(error).__name__},
            )
