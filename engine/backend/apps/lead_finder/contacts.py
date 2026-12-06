"""Get email and Get phone for one person on a lead card (PLAN-V34 T5-3, choice 37).

The person is a row of the card's Who to call (apps/lead_finder/people.py), named by its `key`:
never a name or an id taken from the request. The card gives what the services need: the name,
the company's website, and each service's own id for the person. core/contacts does the rest: the
switch (`contacts_on_click_ok`, checked first), the month's cap, the click log and the call. This
module reads the card and turns their refusals into plain words.

**Never kept:** the email and the phone are in the answer to the person who asked and nowhere
else. Not in the database, a log line, the click log or a Claude request.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import lead_store
from apps.lead_finder.people import KEY_CHARS, Person
from apps.lead_finder.schemas import LeadDetail
from core.api.errors import Problem
from core.api.models import OutModel
from core.config import Settings
from core.contacts import service
from core.contacts.clicks import CreditsUsedUp
from core.contacts.inbox import PhoneInbox, PhoneState
from core.contacts.models import ContactKind
from core.coresignal.client import CoreSignal
from core.coresignal.errors import CoreSignalError
from core.signalhire.client import SignalHireError

APP: Final = "lead_finder"
PERSON_KEY: Final = rf"^[0-9a-f]{{{KEY_CHARS}}}$"


# --- What goes in and out ------------------------------------------------------------------------


class PersonPick(BaseModel):
    """Which person on the lead's Who to call."""

    model_config = ConfigDict(extra="forbid")

    person: str = Field(
        pattern=PERSON_KEY, description="The person's `key` on the lead's `people` list"
    )


class ContactPrice(OutModel):
    credits: int = Field(
        description="What one click costs: Core Signal's credits for an email, Signal Hire's for "
        "a phone. The button shows it, like Get email · 10 credits"
    )
    used_up: bool = Field(
        description="This month's credits are used up, or the month's cap is 0 (off): a click "
        "answers 429 `credits_used_up`"
    )
    set_up: bool = Field(
        description="The service is set up here: its key, and for a phone the live site's "
        "address. Not set up: a click answers 503 `contacts_not_set_up`"
    )


class ContactsOffer(OutModel):
    """Whether Get email and Get phone show, and what they cost."""

    on: bool = Field(
        description="Get email and Get phone are switched on (Levi's OK). Off: the buttons "
        "don't show, and their routes answer 403 `contacts_off`"
    )
    can_click: bool = Field(description="On, and you may click: a Viewer can't")
    email: ContactPrice
    phone: ContactPrice


class EmailOut(OutModel):
    """Get email's answer. Shown until the page closes; never kept."""

    email: str | None = Field(description="The work email, or null when Core Signal has none")
    confidence: str | None = Field(
        description="How sure Core Signal is, like 95% or verified, when it says"
    )
    credits: int = Field(description="What the click cost: 0 when nothing was charged")


class PhoneLookupOut(OutModel):
    """Get phone's lookup. The answer comes later: ask again by its `request_id` until it isn't
    `looking_up`. It waits 10 minutes at most, then it is gone (404)."""

    request_id: uuid.UUID
    status: PhoneState = Field(
        description="looking_up (show Looking up…), found, none (Signal Hire has no phone) or "
        "failed"
    )
    phone: str | None = Field(description="The phone, once found. Never kept")


# --- The words (PLAN-V15 "Words for errors") ----------------------------------------------------


def contacts_off() -> Problem:
    return Problem(
        403,
        "Get email and Get phone are off",
        "They aren't switched on yet. An admin can tell you when they are.",
        code="contacts_off",
    )


def lead_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that lead",
        "It may have been deleted. Open Results and pick it again.",
        code="lead_not_found",
    )


def person_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that person on this lead",
        "The lead may have been researched again. Open it again and pick the person.",
        code="person_not_found",
    )


def cant_look_up(kind: ContactKind) -> Problem:
    detail = (
        "Get email needs the company's website or Core Signal's record of them."
        if kind == "email"
        else "Get phone needs Signal Hire's record of them."
    )
    return Problem(409, "We can't look this person up", detail, code="cant_look_up")


def credits_used_up(kind: ContactKind) -> Problem:
    return Problem(429, "No credits left this month", service.USED_UP[kind], code="credits_used_up")


def not_set_up(kind: ContactKind) -> Problem:
    what = "Get email" if kind == "email" else "Get phone"
    return Problem(
        503,
        f"{what} isn't set up yet",
        f"{what} isn't connected here yet. Ask an admin.",
        code="contacts_not_set_up",
    )


def lookup_failed(title: str, detail: str) -> Problem:
    """The service didn't answer well, after the click was booked. Its own safe words."""
    return Problem(502, title, detail, code="lookup_failed")


def lookup_gone() -> Problem:
    return Problem(
        404,
        "This lookup has ended",
        "A phone waits 10 minutes at most. Click Get phone again if you still need it.",
        code="lookup_gone",
    )


# --- The work ------------------------------------------------------------------------------------


async def offer(
    session: AsyncSession, settings: Settings, *, may_click: bool, now: datetime
) -> ContactsOffer:
    """Whether the buttons show, what they cost, and whether this month's credits are used up.
    Free: one sum of our own click log a kind."""
    on = settings.contacts_on_click_ok

    async def price(kind: ContactKind) -> ContactPrice:
        used_up = await service.month_used_up(session, settings, kind, now)
        return ContactPrice(
            credits=service.PRICES[kind], used_up=used_up, set_up=service.ready(settings, kind)
        )

    email, phone = await price("email"), await price("phone")
    if session.in_transaction():
        await session.rollback()  # a read only: ends the transaction
    return ContactsOffer(on=on, can_click=on and may_click, email=email, phone=phone)


@dataclass(frozen=True)
class OnLead:
    """The person on a lead, with the company's name and website."""

    company: str
    website: str | None
    person: Person


async def _person_on(session: AsyncSession, lead_id: uuid.UUID, key: str) -> OnLead:
    """The person on the lead with this key. Ends the read's transaction, so no database
    connection waits while a service is asked."""
    detail: LeadDetail | None = await lead_store.get_detail(session, lead_id)
    if session.in_transaction():
        await session.rollback()  # a read only
    if detail is None:
        raise lead_not_found()
    person = detail.person_for(key)
    if person is None:
        raise person_not_found()
    return OnLead(detail.company, detail.people_website, person)


async def get_email(
    session: AsyncSession,
    coresignal: CoreSignal | None,
    settings: Settings,
    *,
    lead_id: uuid.UUID,
    key: str,
    user_id: uuid.UUID | None,
    now: datetime,
) -> EmailOut:
    """One person's work email, on a click (PLAN-V34 T5-3). Never kept."""
    _on(settings)
    found_on = await _person_on(session, lead_id, key)
    person = found_on.person
    if person.coresignal_id is None and not found_on.website:
        raise cant_look_up("email")
    asker = service.Asker(user_id, APP, str(lead_id), found_on.company)
    try:
        found = await service.get_email(
            session,
            coresignal,
            settings,
            asker,
            name=person.name,
            website=found_on.website,
            person_id=person.coresignal_id,
            now=now,
        )
    except service.NotSetUp as error:
        raise not_set_up(error.kind) from error
    except CreditsUsedUp as error:
        raise credits_used_up(error.kind) from error
    except CoreSignalError as error:
        raise lookup_failed(error.title, error.detail) from error
    return EmailOut(email=found.email, confidence=found.confidence, credits=found.credits)


async def ask_phone(
    session: AsyncSession,
    signalhire: service.PersonLookup | None,
    inbox: PhoneInbox,
    settings: Settings,
    *,
    lead_id: uuid.UUID,
    key: str,
    user_id: uuid.UUID | None,
    now: datetime,
) -> PhoneLookupOut:
    """Asks for one person's phone, on a click (PLAN-V34 T5-3): the answer comes later."""
    _on(settings)
    found_on = await _person_on(session, lead_id, key)
    person_id = found_on.person.signalhire_id
    if person_id is None:
        raise cant_look_up("phone")
    asker = service.Asker(user_id, APP, str(lead_id), found_on.company)
    try:
        waiting = await service.ask_phone(
            session, signalhire, inbox, settings, asker, person_id=person_id, now=now
        )
    except service.NotSetUp as error:
        raise not_set_up(error.kind) from error
    except CreditsUsedUp as error:
        raise credits_used_up(error.kind) from error
    except SignalHireError as error:
        raise lookup_failed(error.title, error.detail) from error
    return PhoneLookupOut(request_id=waiting.request_id, status=waiting.state, phone=None)


def phone_lookup(
    inbox: PhoneInbox, settings: Settings, *, request_id: uuid.UUID, user_id: uuid.UUID | None
) -> PhoneLookupOut:
    """Where one Get phone lookup is, for the person who asked only. Free."""
    _on(settings)
    waiting = inbox.get(request_id, user_id)
    if waiting is None:
        raise lookup_gone()
    status: PhoneState = waiting.state
    phone = waiting.phone if status == "found" else None
    return PhoneLookupOut(request_id=request_id, status=status, phone=phone)


def _on(settings: Settings) -> None:
    try:
        service.check_on(settings)
    except service.ContactsOff as error:
        raise contacts_off() from error
