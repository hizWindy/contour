"""Deals with no next meeting (PLAN-V41 T2-10, choices 17 and 27): the signed-in person's own open
deals that no meeting is coming up for, at most 5 of them, each with a free time to book. The route
is `GET /companies/deals/no-next-meeting` (`api_deals.py`). The line at the top of Calendar has the
number alone (`how_many`), in `GET /companies/meetings/range`. No AI, and HubSpot is never asked.

- **The rule** (`with_no_next_meeting`, pure code). An open deal of mine is on the list, unless:
  - its company has a meeting that hasn't started and isn't cancelled, with anyone at Contour. Our
    copy of a meeting holds its company and never its deal, so one meeting with a company takes
    all its deals off;
  - a meeting booked here is for the deal itself, whatever company it names;
  - HubSpot has a next activity on the deal, today or later, as the Admin score counts it.
- **The same meetings as the rest of Calendar** (`meeting_range.client_meetings_between`): our copy
  of HubSpot, the bookings made in Contour HQ and my own typed pre-reads. So a deal leaves the list
  as soon as its meeting is booked here, or is in our copy.
- **How far it sees.** Our copy holds 60 days ahead, and the list says so (`days_ahead`). A booking
  made here counts however far ahead it is.
- **The order** (TBC): the soonest close date first, from today on. Then the close dates that have
  passed, the newest first, because those are in HubSpot to be fixed. Then the deals with none.
- **The free times** come from one read of my own Outlook calendar at most, through the core's hook
  (`core/own_bookings.py`), so Companies never imports Calendar. Each deal gets its own, so all of
  them can be booked. The read gets 10 seconds, and there is none when the list is empty. Without
  it the deals still come, and `times` says why there are no times.
"""

import asyncio
import logging
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Final, Literal

from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals import store
from apps.companies.deals.checks import MELBOURNE
from apps.companies.deals.store import OpenDeal
from apps.companies.deals.visibility import DealAccess
from apps.companies.meeting_range import (
    NEXT_WITHIN,
    Asking,
    ClientMeeting,
    client_meetings_between,
)
from apps.companies.meeting_store import NOT_READY, MeetingSource
from apps.companies.today_tiles import shown_name
from core import own_bookings
from core.api.access import can_feature
from core.api.models import OutModel
from core.apps import AppSpec
from core.auth.sessions import AuthContext
from core.config import Settings
from core.hubspot.meetings import DAYS_AHEAD
from core.hubspot.owners import hubspot_user
from core.own_bookings import DEFAULT_ZONE, FAILED_WORDS, FreeSlot, FreeTimes

log = logging.getLogger(__name__)

MOST: Final = 5  # deals on the list, and free times asked for (TBC)
OUTLOOK_SECONDS: Final = 10.0  # the most one read of Outlook may take, as in Plan my day
PLACE: Final = "their_office"  # the form's own default, with travel before and after
DEALS: Final = "companies.deals"
BOOK: Final = "calendar.book"

NoMeetingState = Literal["ready", "signed_out", "not_linked", "no_hubspot_user", "waiting"]
DealTimesState = Literal["connected", "not_connected", "reconnect", "off", "no_access", "failed"]

# --- The words -----------------------------------------------------------------------------------

SIGNED_OUT: Final = "Nobody is signed in, so there are no deals of yours to check."
NOT_LINKED: Final = (
    "Your account isn't linked to a HubSpot user yet, so there are no deals of yours to check. An "
    "admin can link you in Admin, People."
)
NO_HUBSPOT_USER: Final = (
    "Your account has no HubSpot user, so there are no deals of yours to check."
)
CANT_TELL: Final = "Until then, nobody can tell which deals have no next meeting."
NO_TICK: Final = (
    "Booking a meeting needs the Book meetings in Outlook tick. An admin can give it in Admin, "
    "People."
)
VIEWER: Final = "Viewers can look at these deals, but can't book a meeting."
CALENDAR_OFF: Final = "Calendar isn't set up here, so there are no free times to suggest."
NO_ROOM: Final = "Your next 5 working days have no more free time. Pick a later time when you book."


# --- What the page gets --------------------------------------------------------------------------


class DealTime(OutModel):
    """A free time in my own calendar, for one deal."""

    starts_at: datetime = Field(description="UTC. The booking form opens with it")
    ends_at: datetime = Field(description="UTC")
    label: str = Field(
        description="The start in my time zone, ready to show", examples=["Thu 7 Jan, 10:00 am"]
    )


class DealToMeet(OutModel):
    """An open deal of mine with no next meeting. Never an email address or a phone number."""

    deal_id: str = Field(description="HubSpot's deal id, for its page and the booking form")
    name: str
    company_key: str = Field(description="Its company's HubSpot id, for the booking form")
    company_name: str
    stage: str | None = Field(description="The stage's label, like 'Qualified Deal'")
    amount_aud: Decimal | None
    close_date: date | None = Field(description="It can have passed")
    contact_id: str | None = Field(
        description="Who to invite: the only person on the deal who works at its company. null: "
        "there is nobody, or more than one, so the form offers the company's people"
    )
    contact_name: str | None = Field(description="null also when HubSpot has no name for them")
    time: DealTime | None = Field(
        description="Its own free time. null: `times.sentence` says why, and the form still opens"
    )


class DealTimes(OutModel):
    """Where the free times come from, or why there are none."""

    state: DealTimesState = Field(
        description=(
            "connected: my Outlook calendar was read. not_connected or reconnect: show Connect "
            "Outlook in place of Book. off: Calendar isn't set up here. no_access: I may not book "
            "(no tick, or a Viewer), so show neither. failed: Outlook didn't answer in time, and "
            "Book still opens the form"
        )
    )
    sentence: str | None = Field(
        description="Why a deal has no time, in plain words. null: each of them has one"
    )
    time_zone: str = Field(description="My own, from Outlook", examples=["Australia/Melbourne"])
    minutes: int = Field(description="How long each of them is: the Calendar setting")


class NoNextMeeting(OutModel):
    """My open deals with no next meeting."""

    state: NoMeetingState = Field(
        description=(
            "ready; or there is no list, and `sentence` says why: signed_out, not_linked (my "
            "account isn't linked to a HubSpot user yet), no_hubspot_user, or waiting (HubSpot's "
            "meetings aren't in our copy yet, so nobody can tell)"
        )
    )
    sentence: str | None = Field(description="Why there is no list, in plain words")
    days_ahead: int = Field(
        description="How far ahead our copy of HubSpot sees, for 'in the next 60 days'",
        examples=[60],
    )
    total: int = Field(description="How many of my open deals have no next meeting")
    items: list[DealToMeet] = Field(description="The first 5 of them, the soonest close date first")
    times: DealTimes | None = Field(description="null: the list is empty, so Outlook wasn't read")


# --- The rule (pure code) ------------------------------------------------------------------------


def has_next_activity(deal: OpenDeal, today: date) -> bool:
    return deal.next_activity is not None and deal.next_activity >= today


def _by_close_date(deal: OpenDeal, today: date) -> tuple[int, int, str, str]:
    close = deal.close_date
    if close is None:
        when = (2, 0)
    else:
        when = (0, (close - today).days) if close >= today else (1, (today - close).days)
    return (*when, deal.name.casefold(), deal.id)


def with_no_next_meeting(
    deals: Iterable[OpenDeal], ahead: Iterable[ClientMeeting], today: date
) -> list[OpenDeal]:
    """The deals nothing is coming up for, in the list's order (see the module text). `ahead`: the
    client meetings that haven't started, the cancelled ones too. `today`: Melbourne's."""
    coming = [meeting for meeting in ahead if not meeting.cancelled]
    met = {company for meeting in coming for company in meeting.company_ids}
    booked = {meeting.booking.deal_id for meeting in coming if meeting.booking is not None}
    left = [
        deal
        for deal in deals
        if deal.company_id not in met
        and deal.id not in booked
        and not has_next_activity(deal, today)
    ]
    return sorted(left, key=lambda deal: _by_close_date(deal, today))


# --- Reading -------------------------------------------------------------------------------------


async def _mine(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    auth: AuthContext,
    owner_id: str,
    *,
    source: MeetingSource,
    now: datetime,
) -> list[OpenDeal]:
    """All my open deals with no next meeting, in order. Our own tables only."""
    today = now.astimezone(MELBOURNE).date()
    deals = [
        deal
        for deal in await store.open_deals(session, owner_id)
        if not has_next_activity(deal, today)
    ]
    if not deals:
        return []
    ahead = await client_meetings_between(
        session,
        specs,
        source=source,
        asking=Asking(auth.user.id, auth.user.name, owner_id),
        windows=[(now, now + NEXT_WITHIN)],
        company_ids={deal.company_id for deal in deals},
    )
    return with_no_next_meeting(deals, ahead, today)


async def how_many(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    auth: AuthContext | None,
    *,
    source: MeetingSource,
    ready: bool,
    now: datetime,
) -> int | None:
    """The number alone, for the line at the top of Calendar (choice 17). None: I have no Deals
    tick, no deals can be mine, or HubSpot's meetings aren't in our copy yet (`ready`)."""
    access = DealAccess.of(auth)
    if auth is None or access.me is None or not ready or not can_feature(auth, DEALS):
        return None
    return len(await _mine(session, specs, auth, access.me, source=source, now=now))


@dataclass(frozen=True)
class _Times:
    about: DealTimes
    slots: tuple[FreeSlot, ...] = ()


async def _times(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    app: Any,
    access: DealAccess,
    settings: Settings,
    now: datetime,
    most: int,
) -> _Times:
    """A free time for each of `most` deals, from one read of Outlook at most, or why there are
    none. Nothing else is read from the session after it."""
    minutes = settings.calendar_meeting_minutes

    def none(state: DealTimesState, sentence: str) -> _Times:
        return _Times(
            DealTimes(state=state, sentence=sentence, time_zone=DEFAULT_ZONE, minutes=minutes)
        )

    if access.auth is None or not can_feature(access.auth, BOOK):
        return none("no_access", NO_TICK)
    if access.reads_only:
        return none("no_access", VIEWER)
    found: FreeTimes | None
    try:
        async with asyncio.timeout(OUTLOOK_SECONDS):
            found = await own_bookings.free_times(
                session,
                specs,
                app,
                settings,
                access.auth.user.id,
                now,
                minutes=minutes,
                place_kind=PLACE,
                most=most,
            )
    except TimeoutError:
        await session.rollback()
        log.warning("deal_times_unread", extra={"error": "TimeoutError"})
        return none("failed", FAILED_WORDS)
    if found is None:
        return none("off", CALENDAR_OFF)
    short = found.state == "connected" and len(found.slots) < most
    about = DealTimes(
        state=found.state,
        sentence=NO_ROOM if short else found.words,
        time_zone=found.time_zone,
        minutes=found.minutes,
    )
    return _Times(about, found.slots)


async def no_next_meeting(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    app: Any,
    access: DealAccess,
    *,
    source: MeetingSource,
    settings: Settings,
    now: datetime,
) -> NoNextMeeting:
    """My open deals with no next meeting: how many, and the first 5 with a free time each."""

    def nothing(state: NoMeetingState, sentence: str | None) -> NoNextMeeting:
        return NoNextMeeting(
            state=state, sentence=sentence, days_ahead=DAYS_AHEAD, total=0, items=[], times=None
        )

    auth, me = access.auth, access.me
    if auth is None:
        return nothing("signed_out", SIGNED_OUT)
    if me is None:
        if hubspot_user(auth.user) == "none":
            return nothing("no_hubspot_user", NO_HUBSPOT_USER)
        return nothing("not_linked", NOT_LINKED)
    status = await source.status(session)
    if status.state != "ready":
        return nothing("waiting", f"{status.sentence or NOT_READY} {CANT_TELL}")
    found = await _mine(session, specs, auth, me, source=source, now=now)
    shown = found[:MOST]
    if not shown:
        return nothing("ready", None)
    people = await store.only_contacts(session, [deal.id for deal in shown])
    times = await _times(session, specs, app, access, settings, now, len(shown))
    slots = [*times.slots, *(None for _ in shown)]
    return NoNextMeeting(
        state="ready",
        sentence=None,
        days_ahead=DAYS_AHEAD,
        total=len(found),
        items=[
            _item(deal, people.get(deal.id), slot) for deal, slot in zip(shown, slots, strict=False)
        ],
        times=times.about,
    )


def _item(deal: OpenDeal, person: tuple[str, str] | None, slot: FreeSlot | None) -> DealToMeet:
    contact_id, name = person or (None, None)
    return DealToMeet(
        deal_id=deal.id,
        name=deal.name,
        company_key=deal.company_id,
        company_name=deal.company_name,
        stage=deal.stage,
        amount_aud=deal.amount_aud,
        close_date=deal.close_date,
        contact_id=contact_id,
        contact_name=shown_name(name),
        time=DealTime(starts_at=slot.starts_at, ends_at=slot.ends_at, label=slot.label)
        if slot is not None
        else None,
    )
