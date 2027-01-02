"""Tells the core about Calendar (PLAN-V35 Part 6): its name, routes, tables and hooks.

Calendar connects each person's own Outlook calendar (Microsoft's sign-in, tokens saved locked),
finds free times by code, and books, moves and cancels client meetings in Outlook and HubSpot.
It adds two kinds of item to Today: the brief an hour before a booked meeting (built by code),
and "How did it go?" after one. It calls Claude for one thing only: sorting a rep's answer to
"How did it go?" (`follow_up.py`, its row in Admin's AI tasks). While the Microsoft app's keys
aren't set, every route answers in plain words that Calendar isn't set up.

It never imports another project, and none imports it. The core's hooks join them: the
pre-read starts through `meeting_booked`, Meetings' "Booked here" mark reads `booked_here`, the
client meetings of any days read the bookings through `bookings` (PLAN-V41 T2-1),
"How did it go?" is marked after each meetings refresh through `meetings_refreshed`, a call
note reads the rep's time zone through `person_zone`, and the Assistant's book, move and cancel
cards read whether a person can book and their own bookings through `own_bookings`. A deleted
person's Outlook keys go through `person_deleted` (PLAN-V37 choice 10).

- `router`: the routes behind the "Book meetings in Outlook" tick (and an Admin's Disconnect).
- `public_router`: the one route Microsoft sends the browser back to. It has no session, checks
  its own single-use state, and is listed by its address in `core.api.guard.PUBLIC`.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import (
    api_bookings,
    api_connect,
    api_times,
    booking_store,
    connect,
    connection_store,
    follow_up,
    own_bookings,
    today,
)
from apps.calendar.ai_tasks import SPEND_KINDS, TASKS
from apps.calendar.connect import Outlook
from apps.calendar.data_tables import DATA_TABLES
from apps.calendar.health import outlook_facts
from apps.calendar.microsoft import known_zone
from core.apps import AppSpec
from core.hubspot.check import MEETINGS_WRITE_SCOPE
from core.hubspot.needs import HubSpotNeeds

router = APIRouter()
router.include_router(api_connect.router)
router.include_router(api_times.router)
router.include_router(api_bookings.router)

# What Calendar uses HubSpot for. The guest's name and email come from our own copy, so it reads
# nothing live. It writes the meeting a rep books, moves or cancels (PLAN-V35 T6-1).
HUBSPOT_NEEDS = HubSpotNeeds(
    write=(MEETINGS_WRITE_SCOPE,),
    uses=(
        "Adds a meeting a rep books in Outlook from Contour HQ, linked to the person, the "
        "company and the deal, and moves it or marks it cancelled when the rep does. After the "
        "meeting it saves how it went, a note and the follow-up tasks."
    ),
)


async def person_zone(session: AsyncSession, user_id: uuid.UUID) -> str | None:
    """The person's time zone from their Outlook calendar, or None when they haven't connected."""
    row = await connection_store.get(session, user_id)
    return known_zone(row.time_zone) if row is not None else None


async def meetings_refreshed(app: FastAPI, session: AsyncSession, now: datetime) -> int:
    """With each read of HubSpot's meetings (every 15 minutes, and Sync): the meetings to ask
    "How did it go?" about are marked, and sign-ins nobody finished are tidied away. Says how
    many meetings were asked about. The caller commits."""
    await connection_store.tidy_sign_ins(session, now)
    return await follow_up.mark_due(session, now)


async def person_deleted(app: FastAPI, session: AsyncSession, user_id: uuid.UUID) -> list[str]:
    """PLAN-V37 choice 10: a deleted person's saved Outlook keys go, as with Disconnect, in the
    Delete's own transaction. Meetings already booked stay in Outlook and HubSpot. Restore
    doesn't bring the keys back: the person connects again."""
    outlook: Outlook | None = getattr(app.state, "outlook", None)
    if outlook is not None:  # never while a renewal is saving new keys
        gone = await outlook.disconnect(session, user_id)
    else:
        gone = await connect.forget(session, user_id)
    return ["outlook_calendar"] if gone else []


async def close_outlook(app: FastAPI) -> None:
    """At backend stop: the Microsoft client is closed."""
    outlook: Outlook | None = getattr(app.state, "outlook", None)
    if outlook is not None:
        await outlook.aclose()


APP = AppSpec(
    name="calendar",
    title="Calendar",
    route_prefix="/calendar",
    db_schema="calendar",
    router=router,
    public_router=api_connect.public_router,
    check_rules=lambda: None,  # it has no rules files
    tables_module="apps.calendar.tables",
    hubspot_needs=HUBSPOT_NEEDS,
    data_tables=DATA_TABLES,
    on_shutdown=close_outlook,
    outlook_health=outlook_facts,
    ai_tasks=TASKS,  # sorting an answer to "How did it go?" (T6-8)
    spend_kinds=SPEND_KINDS,
    today_items=today.today_items,  # the brief before, and "How did it go?" after
    booked_here=booking_store.by_hubspot_meetings,  # Meetings' "Booked here" mark
    bookings=booking_store.asked_for,  # the client meetings of any days (PLAN-V41 T2-1)
    meetings_refreshed=meetings_refreshed,  # with the 15-minute meetings refresh
    person_zone=person_zone,
    own_bookings=own_bookings.DESK,  # the Assistant's book, move and cancel cards (T6-4)
    person_deleted=person_deleted,  # PLAN-V37: a deleted person's Outlook keys go
)
