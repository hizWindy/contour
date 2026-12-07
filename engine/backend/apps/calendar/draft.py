"""The booking card's draft (PLAN-V35 T6-4, choices 42 and 44): who, when and where, checked
by code before anything is saved or sent.

Every way to book starts here: the Assistant's "Meeting with Jo at Northwind, Tuesday 10", a
call note's meeting part, call prep's free times and the Calendar tab. The caller sends what it
knows (ids, or words as they were said), and gets back the card: the guest from our copy of
HubSpot with their email, the time in the person's own time zone with any clash, the place, the
title and the invite's text, and what still stops Book it.

- **Who.** A contact id, or a name as said: looked up among the company's people in our copy
  (with no company, among everyone, by the whole name). One fit is the guest. None, or more
  than one, gives up to 5 people to pick from: code never picks between two. The email is read
  here from our copy for the person to see; the booking itself reads it again at the send. A
  contact our copy links to a different company than the card's stops it
  (`contact_not_at_company`), as the booking would.
- **When.** An exact start, or a day and a time as said, read by `core/said_when.py` in the
  person's own time zone (from Outlook, else Melbourne's) against the day it was said. A day
  with no time, or a time with no day, is missing: code never picks one. A move keeps the
  booking's own day or time when only the other was said. A time as a zero-padded 24-hour
  `HH:MM` ("06:30", what the card's time box sends) is the exact clock time; any other form
  is words as said, where "at 6" is 6 pm.
- **Where.** Their office (the address from our copy, when it has one), our office, online, or
  the person's own words.
- **The clash** is one read of Outlook (`times.clash`). A clash never stops the booking: it
  shows.

Free: no AI, and no HubSpot request.
"""

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking_store, connect, times
from apps.calendar.booking import PlaceKind, invite_text, wrong_company_words
from apps.calendar.booking_schemas import (
    BookingCompany,
    BookingDraftContact,
    BookingDraftDeal,
    BookingDraftIn,
    BookingDraftOut,
    BookingDraftProblem,
)
from apps.calendar.connect import CONNECT_FIRST, OFF_WORDS, RECONNECT_WORDS, Outlook
from apps.calendar.free_times import label
from apps.calendar.schemas import Clash, ClashIn, ConnectionState
from apps.calendar.tables import Booking
from core.config import Settings
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotDeal
from core.said_when import Unreadable, meeting_day, moment, read_clock, read_time, read_when

MOST_CHOICES: Final = 5
PEOPLE_READ: Final = 200  # the most of one company's people looked through for a name
OUR_NAME: Final = "Contour"
NO_TITLE: Final = f"Meeting with {OUR_NAME}"
WORD: Final = re.compile(r"[\w']+")

# What the card says, in plain words.
NOT_FOUND_WORDS: Final = "This meeting wasn't booked here."
CANCELLED_WORDS: Final = "This meeting was cancelled. Book a new one."
NOT_SENT_WORDS: Final = "This meeting isn't in Outlook yet. Send the booking again first."
NO_CONTACT_WORDS: Final = "This person isn't in our copy of HubSpot. Pick someone else."
NO_EMAIL_WORDS: Final = (
    "{name} has no email in HubSpot, so Outlook can't invite them. Add it in HubSpot first."
)
WHO_NOT_FOUND_WORDS: Final = "Nobody called {who} was found. Pick the person."
WHO_UNCLEAR_WORDS: Final = "More than one person fits {who}. Pick the person."
DAY_MISSING_WORDS: Final = "Which day? Pick the day."
TIME_MISSING_WORDS: Final = "What time? Pick the time."
DAY_UNREADABLE_WORDS: Final = "The day couldn't be read: {why}. Pick the day."
TIME_UNREADABLE_WORDS: Final = "The time couldn't be read. Pick the time."
IN_PAST_WORDS: Final = "That time has passed. Pick a later one."
STATE_PROBLEMS: Final = {
    "off": ("calendar_off", OFF_WORDS),
    "not_connected": ("outlook_not_connected", CONNECT_FIRST),
    "reconnect": ("outlook_reconnect", RECONNECT_WORDS),
}


@dataclass
class _Card:
    """The draft as it is built: what is known, and what stops Book it."""

    problems: list[BookingDraftProblem] = field(default_factory=list)

    def stop(self, code: str, words: str) -> None:
        if all(problem.code != code for problem in self.problems):
            self.problems.append(BookingDraftProblem(code=code, words=words))


# --- Who ----------------------------------------------------------------------------------------


def _squeezed(text: str) -> str:
    return " ".join(text.split()).casefold()


def fits(name: str, who: str) -> bool:
    """Whether every word said is a whole word of the name: "Jo" fits "Jo Sample", and "Jo
    Sam" doesn't."""
    said = WORD.findall(_squeezed(who))
    return bool(said) and set(said) <= set(WORD.findall(_squeezed(name)))


def matches(people: Sequence[HubSpotContact], who: str) -> list[HubSpotContact]:
    """The people a name as said fits: the ones with exactly that name, else every one whose
    name holds each word said."""
    exact = [person for person in people if _squeezed(person.name) == _squeezed(who)]
    return exact or [person for person in people if fits(person.name, who)]


def contact_out(row: HubSpotContact) -> BookingDraftContact:
    email = (row.email or "").strip()
    usable = "@" in email
    return BookingDraftContact(
        id=row.hubspot_id,
        name=row.name,
        job_title=row.job_title,
        email=email if usable else None,
        has_email=usable,
    )


async def _people(session: AsyncSession, company_id: str) -> list[HubSpotContact]:
    """A company's people, the ones talked to most recently first."""
    rows = await session.scalars(
        select(HubSpotContact)
        .where(HubSpotContact.hubspot_company_id == company_id)
        .order_by(
            HubSpotContact.last_activity.desc().nulls_last(),
            func.lower(HubSpotContact.name),
            HubSpotContact.hubspot_id,
        )
        .limit(PEOPLE_READ)
    )
    return list(rows)


async def _named(session: AsyncSession, who: str) -> list[HubSpotContact]:
    """Everyone in our copy with exactly this name (no company was given)."""
    rows = await session.scalars(
        select(HubSpotContact)
        .where(func.lower(HubSpotContact.name) == _squeezed(who))
        .order_by(HubSpotContact.last_activity.desc().nulls_last(), HubSpotContact.hubspot_id)
        .limit(MOST_CHOICES + 1)
    )
    return list(rows)


async def _who(
    session: AsyncSession,
    card: _Card,
    *,
    contact_id: str | None,
    who: str | None,
    company_id: str | None,
) -> tuple[HubSpotContact | None, list[HubSpotContact]]:
    """The guest, and the people to pick from when there isn't exactly one."""
    people = await _people(session, company_id) if company_id else []
    if contact_id is not None:
        found = await session.get(HubSpotContact, contact_id)
        if found is None:
            card.stop("contact_not_found", NO_CONTACT_WORDS)
            return None, people[:MOST_CHOICES]
        return found, []
    said = " ".join((who or "").split())
    if not said:
        return None, people[:MOST_CHOICES]  # nobody was named: the card offers the people
    fitting = matches(people, said) if company_id else await _named(session, said)
    if len(fitting) == 1:
        return fitting[0], []
    if not fitting:
        card.stop("contact_not_found", WHO_NOT_FOUND_WORDS.format(who=said))
        return None, people[:MOST_CHOICES]
    card.stop("contact_unclear", WHO_UNCLEAR_WORDS.format(who=said))
    return None, fitting[:MOST_CHOICES]


# --- When ---------------------------------------------------------------------------------------


def _blank(text: str | None) -> bool:
    return not (text or "").strip()


def read_start(
    card: _Card,
    *,
    starts_at: datetime | None,
    day: str | None,
    clock: str | None,
    said_at: datetime,
    zone: ZoneInfo,
    was: datetime | None = None,
) -> datetime | None:
    """The meeting's start as a UTC time, or None with why on the card. `said_at`: when the
    words were said, so "tuesday" counts from that day in the person's zone. `was`: a move's
    time now, which gives the day or the time of day that wasn't said."""
    if starts_at is not None:
        return starts_at.astimezone(UTC)
    if _blank(day) and _blank(clock) and was is not None:
        return was.astimezone(UTC)  # nothing new was said: the meeting's own time
    said_on = said_at.astimezone(zone).date()
    before = was.astimezone(zone) if was is not None else None
    on: date | None = before.date() if before is not None else None
    at: time | None = before.time().replace(second=0, microsecond=0) if before else None
    if not _blank(day):
        try:
            on, why = meeting_day(read_when(day or "", said_on), said_on)
        except Unreadable:
            on, why = None, "it isn't a day code can read"
        if on is None:
            card.stop("day_unreadable", DAY_UNREADABLE_WORDS.format(why=why))
    elif on is None:
        card.stop("day_missing", DAY_MISSING_WORDS)
    if not _blank(clock):
        try:
            # The card's time box (and a time code already read) is exact: 06:30 is the
            # morning. Anything else is words as said, where "at 6" is 6 pm.
            exact = read_clock(clock or "")
            at = exact if exact is not None else read_time(clock or "")
        except Unreadable:
            at = None
            card.stop("time_unreadable", TIME_UNREADABLE_WORDS)
        else:
            if at is None:
                card.stop("time_missing", TIME_MISSING_WORDS)
    elif at is None:
        card.stop("time_missing", TIME_MISSING_WORDS)
    if on is None or at is None:
        return None
    return moment(on, at, zone)


# --- Where, the title, the deal ------------------------------------------------------------------


def address_of(company: HubSpotCompany | None) -> str | None:
    """The company's address as one line, when our copy has a street."""
    if company is None or not (company.street or "").strip():
        return None
    region = " ".join(part for part in (company.state, company.postal_code) if part)
    parts = [company.street, company.city, region]
    return ", ".join(part.strip() for part in parts if part and part.strip())[:500] or None


def title_of(company: HubSpotCompany | None, contact: HubSpotContact | None) -> str:
    name = (company.name if company is not None else "") or (
        contact.name if contact is not None else ""
    )
    name = " ".join(name.split())
    return f"{name} and {OUR_NAME}"[:300] if name else NO_TITLE


async def _deal(
    session: AsyncSession, deal_id: str | None, company_id: str | None
) -> BookingDraftDeal | None:
    """The deal the meeting is linked to: the one asked for when it is this company's, else
    the company's only open deal. Two open deals: none, as code never picks one."""
    if company_id is None:
        return None
    if deal_id is not None:
        found = await session.get(HubSpotDeal, deal_id)
        if found is not None and found.hubspot_company_id == company_id:
            return BookingDraftDeal(id=found.hubspot_deal_id, name=found.name)
        return None
    rows = list(
        await session.scalars(
            active_deals().where(HubSpotDeal.hubspot_company_id == company_id).limit(2)
        )
    )
    if len(rows) != 1:
        return None
    return BookingDraftDeal(id=rows[0].hubspot_deal_id, name=rows[0].name)


# --- The draft ----------------------------------------------------------------------------------


async def _moved(
    session: AsyncSession, card: _Card, user_id: uuid.UUID, booking_id: uuid.UUID | None
) -> Booking | None:
    """The booking a move's draft changes: the person's own, booked and not cancelled."""
    if booking_id is None:
        return None
    row = await booking_store.get(session, booking_id)
    if row is None or row.user_id != user_id:
        card.stop("booking_not_found", NOT_FOUND_WORDS)
        return None
    if row.status == "cancelled":
        card.stop("booking_cancelled", CANCELLED_WORDS)
    elif row.status not in booking_store.LIVE:
        card.stop("booking_not_sent", NOT_SENT_WORDS)
    return row


async def build(
    session: AsyncSession,
    settings: Settings,
    outlook: Outlook | None,
    user_id: uuid.UUID,
    now: datetime,
    body: BookingDraftIn,
) -> BookingDraftOut:
    """The booking card for what is known so far. Nothing is saved or sent. Raises a
    `MicrosoftError` when Outlook can't be read for the clash."""
    card = _Card()
    was = await _moved(session, card, user_id, body.booking_id)
    zone_name = (
        await outlook.time_zone(session, user_id) if outlook is not None else times.DEFAULT_ZONE
    )
    zone = ZoneInfo(zone_name)

    company_id = body.company_id or (was.hubspot_company_id if was is not None else None)
    contact_id = body.contact_id
    if contact_id is None and _blank(body.who) and was is not None:
        contact_id = was.hubspot_contact_id
    contact, choices = await _who(
        session, card, contact_id=contact_id, who=body.who, company_id=company_id
    )
    if contact is not None:
        company_id = company_id or contact.hubspot_company_id
        if not contact_out(contact).has_email:
            card.stop("guest_no_email", NO_EMAIL_WORDS.format(name=contact.name or "This person"))
    company = await session.get(HubSpotCompany, company_id) if company_id else None
    # A new booking's guest belongs to its company: one our copy links to another company
    # stops the card, as the booking itself would (a contact with no company there passes).
    theirs = contact.hubspot_company_id if contact is not None else None
    if was is None and contact is not None and theirs and company_id and theirs != company_id:
        card.stop(
            "contact_not_at_company",
            wrong_company_words(contact.name, company.name if company is not None else None),
        )

    minutes = body.minutes or (
        round((was.ends_at - was.starts_at).total_seconds() / 60)
        if was is not None
        else settings.calendar_meeting_minutes
    )
    start = read_start(
        card,
        starts_at=body.starts_at,
        day=body.day,
        clock=body.time,
        said_at=body.said_at or now,
        zone=zone,
        was=was.starts_at if was is not None else None,
    )
    end = start + timedelta(minutes=minutes) if start is not None else None
    in_past = start is not None and start <= now
    if in_past:
        card.stop("in_past", IN_PAST_WORDS)

    place_kind: PlaceKind = body.place_kind or (
        was.place_kind if was is not None else "their_office"  # type: ignore[assignment]
    )
    place = " ".join((body.place or "").split()) or None
    if place is None and body.place_kind is None and was is not None:
        place = was.place
    if place is None and place_kind == "their_office":
        place = address_of(company)
    title = " ".join((body.title or "").split()) or (
        was.title if was is not None else title_of(company, contact)
    )
    deal_id = body.deal_id or (was.hubspot_deal_id if was is not None else None)

    state: ConnectionState
    clashes: list[Clash] = []
    outside = False
    if start is not None and end is not None and outlook is not None:
        found = await times.clash(
            session,
            settings,
            outlook,
            user_id,
            now,
            ClashIn(
                starts_at=start,
                ends_at=end,
                place_kind=place_kind,
                ignore_event_id=was.outlook_event_id if was is not None else None,
            ),
        )
        state, clashes, outside = found.state, found.clashes, found.outside_hours
    else:
        state = (await connect.status_for(session, settings, user_id)).state
    if state in STATE_PROBLEMS:
        card.stop(*STATE_PROBLEMS[state])

    return BookingDraftOut(
        ready=not card.problems,
        problems=card.problems,
        state=state,
        time_zone=zone_name,
        company=(
            BookingCompany(id=company_id, name=company.name if company is not None else None)
            if company_id
            else None
        ),
        contact=contact_out(contact) if contact is not None else None,
        contact_choices=[contact_out(person) for person in choices],
        deal=await _deal(session, deal_id, company_id),
        starts_at=start,
        ends_at=end,
        minutes=minutes,
        when_label=label(start, zone) if start is not None else None,
        place_kind=place_kind,
        place=place,
        title=title,
        invite_text=invite_text(title, place_kind, place),
        clashes=clashes,
        outside_hours=outside,
        in_past=in_past,
        log_to_hubspot=settings.calendar_log_to_hubspot,
    )
