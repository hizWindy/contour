"""Get email, Get phone and Save to HubSpot for one person on a lead card (PLAN-V34 T5-3 and
T5-4, choices 37 and 38).

The person is a row of the card's Who to call (apps/lead_finder/people.py), named by its `key`:
never a name or an id taken from the request. The card gives what the services need: the name,
the job title, the company's website, and each service's own id for the person. core/contacts
does the rest of Get email and Get phone: the switch (`contacts_on_click_ok`, checked first), the
month's cap, the click log and the call. Get email asks Core Signal's privacy rule first
(core/coresignal/privacy.py, through `kept_from_core_signal`): a lead whose company is in our
HubSpot copy, or may be, is refused before a click is booked, while HubSpot companies may not go
to Core Signal (PLAN-V29's L5, open with Levi), and the offer says why under the list. Save to
HubSpot is core/hubspot/contacts.py's, behind the same switch, for a lead whose company is in
HubSpot. This module reads the card and turns their refusals into plain words.

**Never kept:** the email and the phone are in the answer to the person who asked, and in HubSpot
once they save the person, and nowhere else. Not in the database, a log line, the click log or a
Claude request.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Self

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import lead_store
from apps.lead_finder.context import Origin
from apps.lead_finder.coresignal_company import kept_from_core_signal
from apps.lead_finder.people import KEY_CHARS, Person
from apps.lead_finder.schemas import LeadDetail
from core.api.errors import Problem
from core.api.hubspot import KEY_MISSING, write_problem
from core.api.models import OutModel
from core.config import Settings
from core.contacts import service
from core.contacts.clicks import CreditsUsedUp
from core.contacts.inbox import PhoneInbox, PhoneState
from core.contacts.models import ContactKind
from core.contacts.shapes import (
    EMAIL_SHAPE,
    MAX_EMAIL_CHARS,
    MAX_PHONE_CHARS,
    PHONE_SHAPE,
    is_phone,
)
from core.coresignal.client import CoreSignal
from core.coresignal.errors import CoreSignalError
from core.hubspot.client import HubSpotError, HubSpotMissingScope
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.contacts import NewContact, Outcome, save_contact
from core.hubspot.writer import WRITE_OFF, WriteInProgress
from core.signalhire.client import SignalHireError

log = logging.getLogger(__name__)

APP: Final = "lead_finder"
PERSON_KEY: Final = rf"^[0-9a-f]{{{KEY_CHARS}}}$"
# What Save to HubSpot takes is core/contacts/shapes.py's, the shapes Get email and Get phone
# read by, so a found email or phone can always be saved. HubSpot checks the rest. The values are
# never echoed back in an error (the 422 answer names the field only).
HUBSPOT_NOT_CONNECTED: Final = "HubSpot isn't connected yet. Ask an admin."
# Get email for a lead the privacy rule keeps from Core Signal (PLAN-V29's L5): the refusal's
# title and detail, and both as the offer's one line under the list
EMAIL_HELD_BACK_TITLE: Final = "Get email can't be used for this company yet"
EMAIL_HELD_BACK: Final = (
    "It is in HubSpot, or may be, and HubSpot companies go to Core Signal only after Levi's OK."
)
EMAIL_HELD_BACK_NOTE: Final = f"{EMAIL_HELD_BACK_TITLE}. {EMAIL_HELD_BACK}"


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
    held_back: str | None = Field(
        None,
        description="Why this kind can't be asked for the lead the offer was asked for: one line "
        "in plain words, said once under the list as it is. Get email for a company in HubSpot, "
        "or that may be, while HubSpot companies don't go to Core Signal (a click answers 409 "
        "`kept_from_core_signal`). Null when it can, and without a lead",
    )


class SaveOffer(OutModel):
    """Whether Save to HubSpot can go now (PLAN-V34 T5-4)."""

    can_save: bool = Field(
        description="On, you may send to HubSpot, HubSpot is connected and writing to it is "
        "switched on. The lead's company must be in HubSpot too, or the button says Send the "
        "company first"
    )
    waiting_for: str | None = Field(
        description="Why it can't go yet, in plain words, like Waiting for write access. Null "
        "when it can, or when it is off"
    )


class ContactsOffer(OutModel):
    """Whether Get email, Get phone and Save to HubSpot show, and what they cost."""

    on: bool = Field(
        description="Get email, Get phone and Save to HubSpot are switched on (Levi's OK). Off: "
        "the buttons don't show, and their routes answer 403 `contacts_off`"
    )
    can_click: bool = Field(description="On, and you may click: a Viewer can't")
    email: ContactPrice
    phone: ContactPrice
    save: SaveOffer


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


class ContactToSave(PersonPick):
    """Save to HubSpot: the person on the lead's Who to call, with the email and the phone Get
    email and Get phone found. They go to HubSpot and are never kept here."""

    email: str | None = Field(
        None,
        max_length=MAX_EMAIL_CHARS,
        pattern=EMAIL_SHAPE,
        description="The work email Get email found. Sent to HubSpot only: never kept or logged",
    )
    phone: str | None = Field(
        None,
        max_length=MAX_PHONE_CHARS,
        pattern=PHONE_SHAPE,
        description="The phone Get phone found, as it was shown, like (03) 9000 0000: 6 to 15 "
        "digits. Sent to HubSpot only: never kept or logged",
    )

    @field_validator("phone")
    @classmethod
    def _phone_digits(cls, value: str | None) -> str | None:
        if value is not None and not is_phone(value):
            raise ValueError("A phone has 6 to 15 digits.")
        return value

    @model_validator(mode="after")
    def _email_or_phone(self) -> Self:
        if not self.email and not self.phone:
            raise ValueError("Give the email or the phone a click found.")
        return self


class ContactSaveOut(OutModel):
    """How a Save to HubSpot went. Each save is one row in the HubSpot writes log."""

    outcome: Outcome = Field(
        description="saved (a new contact, linked to the company), already_in_hubspot (HubSpot "
        "had the email: that contact is linked to the company and left as it was), failed "
        "(saving again is safe) or uncertain (HubSpot didn't answer: check HubSpot before "
        "saving again)"
    )
    detail: str | None = Field(description="Why it failed or is uncertain, in plain words")
    contact_url: str | None = Field(
        description="The contact's page in HubSpot, when HubSpot's answer had it"
    )
    write_id: uuid.UUID = Field(description="Its row in the HubSpot writes log")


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


def email_held_back() -> Problem:
    return Problem(409, EMAIL_HELD_BACK_TITLE, EMAIL_HELD_BACK, code="kept_from_core_signal")


def send_company_first() -> Problem:
    return Problem(
        409,
        "Send the company first",
        "This company isn't in HubSpot yet. Send the lead to HubSpot, then save the person.",
        code="send_company_first",
    )


def contacts_permission_missing() -> Problem:
    return Problem(
        409,
        "HubSpot can't take people yet",
        "The HubSpot key can't save people as contacts yet. Ask an admin.",
        code="hubspot_contacts_missing",
    )


# --- The work ------------------------------------------------------------------------------------


async def offer(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    may_click: bool,
    may_send: bool,
    now: datetime,
    lead_id: uuid.UUID | None = None,
) -> ContactsOffer:
    """Whether the buttons show, what they cost, whether this month's credits are used up, and
    whether Save to HubSpot can go. Free: one sum of our own click log a kind, and no outside
    call. `may_send`: the person has the Send to HubSpot tick. With `lead_id`, Get email says
    whether Core Signal's privacy rule keeps that lead's company back: asked now, not at its
    research, since a company can reach HubSpot after it. Raises 404 for a lead that isn't
    there."""
    on = settings.contacts_on_click_ok
    email_held: str | None = None
    if lead_id is not None:
        lead, _ = await _lead_on(session, lead_id)
        if on and await _email_held_back(session, settings, lead):
            email_held = EMAIL_HELD_BACK_NOTE

    async def price(kind: ContactKind, held_back: str | None = None) -> ContactPrice:
        used_up = await service.month_used_up(session, settings, kind, now)
        return ContactPrice(
            credits=service.PRICES[kind],
            used_up=used_up,
            set_up=service.ready(settings, kind),
            held_back=held_back,
        )

    email, phone = await price("email", email_held), await price("phone")
    if session.in_transaction():
        await session.rollback()  # a read only: ends the transaction
    waiting_for: str | None = None
    if on and not hubspot_set_up(app):
        waiting_for = HUBSPOT_NOT_CONNECTED
    elif on and not settings.hubspot_write_enabled:
        waiting_for = WRITE_OFF
    can_save = on and may_click and may_send and waiting_for is None
    return ContactsOffer(
        on=on,
        can_click=on and may_click,
        email=email,
        phone=phone,
        save=SaveOffer(can_save=can_save, waiting_for=waiting_for),
    )


@dataclass(frozen=True)
class OnLead:
    """A lead's company as the buttons need it: its name and website, the company in HubSpot, and
    what Core Signal's privacy rule asks."""

    company: str
    website: str | None
    hubspot_id: str | None  # None until the company is in HubSpot (a maybe isn't)
    hubspot_name: str | None
    origin: Origin
    match_id: str | None  # the match's HubSpot id, a maybe's too: the privacy rule's
    maybe: bool  # the match is unsure (`possible_match`)


async def _lead_on(session: AsyncSession, lead_id: uuid.UUID) -> tuple[OnLead, LeadDetail]:
    """The lead's company, and its card. Ends the read's transaction, so no database connection
    waits while a service is asked."""
    detail: LeadDetail | None = await lead_store.get_detail(session, lead_id)
    if session.in_transaction():
        await session.rollback()  # a read only
    if detail is None:
        raise lead_not_found()
    match = detail.hubspot
    maybe = match.status == "possible_match"
    in_hubspot = bool(match.hubspot_id) and not maybe
    lead = OnLead(
        detail.company,
        detail.people_website,
        match.hubspot_id if in_hubspot else None,
        match.name if in_hubspot else None,
        detail.origin,
        match.hubspot_id or None,
        maybe,
    )
    return lead, detail


async def _person_on(session: AsyncSession, lead_id: uuid.UUID, key: str) -> tuple[OnLead, Person]:
    """The lead's company, and the person on it with this key."""
    lead, detail = await _lead_on(session, lead_id)
    person = detail.person_for(key)
    if person is None:
        raise person_not_found()
    return lead, person


async def _email_held_back(session: AsyncSession, settings: Settings, lead: OnLead) -> bool:
    """Whether Core Signal's privacy rule keeps this lead's company back (core/coresignal/
    privacy.py): it came from HubSpot, has a HubSpot id, its website is a HubSpot company's in our
    copy, or the match is a maybe, while HubSpot companies may not go (PLAN-V29's L5). Free: one
    query, whose transaction ends here. It fails closed: when it can't be checked, it is held
    back."""
    held = await kept_from_core_signal(
        session,
        settings,
        origin=lead.origin,
        hubspot_id=lead.match_id,
        website=lead.website,
        maybe=lead.maybe,
    )
    if session.in_transaction():
        await session.rollback()  # a read only
    return held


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
    """One person's work email, on a click (PLAN-V34 T5-3). Never kept. A company Core Signal's
    privacy rule keeps back is refused (409 `kept_from_core_signal`) before the click is booked,
    so nothing is sent and nothing is paid."""
    _on(settings)
    found_on, person = await _person_on(session, lead_id, key)
    if await _email_held_back(session, settings, found_on):
        raise email_held_back()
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
    found_on, person = await _person_on(session, lead_id, key)
    person_id = person.signalhire_id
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


async def save_to_hubspot(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    lead_id: uuid.UUID,
    body: ContactToSave,
) -> ContactSaveOut:
    """Saves one person on the lead to HubSpot as a contact, linked to the lead's company (PLAN-V34
    T5-4). The website holds the click 5 seconds with Undo first, then calls this once. The name
    and job title come from the card, the email and the phone from the request, and those two
    go to HubSpot only."""
    _on(settings)
    found_on, on_card = await _person_on(session, lead_id, body.person)
    if found_on.hubspot_id is None or not found_on.hubspot_id.strip().isdigit():
        raise send_company_first()
    person = NewContact(
        name=on_card.name,
        title=on_card.title,
        email=body.email,
        phone=body.phone,
    )
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise KEY_MISSING
            saved = await save_contact(
                session,
                hubspot,
                app=APP,
                ref=f"{lead_id}:{body.person}",
                company_id=found_on.hubspot_id,
                company_name=found_on.hubspot_name or found_on.company,
                person=person,
            )
    except HubSpotMissingScope as error:
        raise contacts_permission_missing() from error
    except (WriteInProgress, HubSpotError) as error:
        raise write_problem(error) from error
    log.info(
        "lead_contact_saved",
        extra={"lead_id": str(lead_id), "write_id": str(saved.write.id), "outcome": saved.outcome},
    )
    step = saved.write.steps[0] if saved.write.steps else None
    return ContactSaveOut(
        outcome=saved.outcome,
        detail=step.detail if step is not None and step.status != "done" else None,
        contact_url=saved.contact_url,
        write_id=saved.write.id,
    )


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
