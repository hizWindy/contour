"""A meeting booked in Calendar, told to the other projects (PLAN-V35 choice 43).

After a booking is in Outlook (and in HubSpot, when that is on), Calendar tells every loaded
project that has `AppSpec.meeting_booked`. Companies starts the pre-read's draft there, so
Calendar never imports Companies and Companies never imports Calendar. The first id a hook gives
back is kept on the booking as its pre-read.

A hook reads and writes its own tables only. One that fails is logged (its kind only) and left
out: the booking stands.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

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


type OnMeetingBooked = Callable[[FastAPI, AsyncSession, BookedMeeting], Awaitable[uuid.UUID | None]]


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
