"""Get email and Get phone on a click (PLAN-V34 T5-3, choice 37), for any project.

A project resolves the person on its own record (the Lead Finder: a row of the lead card's people,
by its key) and calls here with what the services need: the name, the company's website, and each
service's own id for the person. Nothing is taken from the request itself.

- **Off unless `contacts_on_click_ok`** (env-only, Levi's OK, L3): `ContactsOff` before anything.
- **The month's cap:** each click is booked first, at its price, in the click log
  (core/contacts/clicks.py); past the cap (0, the default, means off) it is `CreditsUsedUp` and
  nothing is sent.
- **Get email** asks Core Signal's Contact Enrichment (core/coresignal/contacts.py) and answers at
  once: the email and its confidence. The session's transaction is ended before Core Signal is
  asked, so no database connection waits on it.
- **Get phone** asks Signal Hire's Person API with our callback address, and the lookup waits in
  memory (core/contacts/inbox.py) until the callback answers it (`phone_answered`), 10 minutes at
  most. The website asks by the request id.

**Never kept:** the email and the phone are in the answer to the person who asked and nowhere
else: not in the database (the click log has no column for them), not in a log line (each line
here holds the kind, the status and the credits), not in Core Signal's call log, and never sent to
Claude.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings
from core.contacts.clicks import reserve, settle, used_up
from core.contacts.inbox import PhoneInbox, Waiting
from core.contacts.models import ContactKind
from core.coresignal.client import CoreSignal
from core.coresignal.contacts import CONTACT_CREDITS, EmailAnswer
from core.coresignal.errors import CoreSignalError
from core.signalhire.client import SignalHireError, SignalHireMaybeCharged
from core.signalhire.person import PHONE_CREDITS, PersonAnswer, callback_address

log = logging.getLogger(__name__)

PRICES: Final[dict[ContactKind, int]] = {"email": CONTACT_CREDITS, "phone": PHONE_CREDITS}
# The cap's words (PLAN-V34 T5-3): the same for a cap of 0 and a cap that is used up
USED_UP: Final[dict[ContactKind, str]] = {
    "email": "This month's email credits are used up. Ask an admin.",
    "phone": "This month's phone credits are used up. Ask an admin.",
}


class ContactsOff(Exception):
    """`contacts_on_click_ok` is off: nothing is looked up."""


class NotSetUp(Exception):
    """The service isn't set up here: no key, or for a phone no callback address."""

    def __init__(self, kind: ContactKind) -> None:
        super().__init__(kind)
        self.kind = kind


class PersonLookup(Protocol):
    """Signal Hire's Person API, as Get phone uses it (core/signalhire/client.py)."""

    async def ask_contacts(self, person_id: str, callback_url: str) -> str | None: ...


@dataclass(frozen=True)
class Asker:
    """Who clicked, and for which company: what the click log keeps."""

    user_id: uuid.UUID | None
    app: str
    ref: str
    company: str


@dataclass(frozen=True)
class EmailFound:
    """Get email's answer: the email (None when Core Signal has none), its confidence and the
    credits the click cost. Never kept; its `repr` never shows the email."""

    email: str | None
    confidence: str | None
    credits: int

    def __repr__(self) -> str:
        return f"EmailFound(found={self.email is not None}, credits={self.credits})"


def cap_of(settings: Settings, kind: ContactKind) -> int:
    return (
        settings.contact_email_month_credits
        if kind == "email"
        else settings.contact_phone_month_credits
    )


def ready(settings: Settings, kind: ContactKind) -> bool:
    """Whether the service is set up: its key, and for a phone a callback address."""
    if kind == "email":
        key = settings.coresignal_api_key
        return key is not None and bool(key.get_secret_value().strip())
    key = settings.signalhire_api_key
    has_key = key is not None and bool(key.get_secret_value().strip())
    return has_key and callback_address(settings) is not None


async def month_used_up(
    session: AsyncSession, settings: Settings, kind: ContactKind, now: datetime
) -> bool:
    """Whether one more click of `kind` wouldn't fit this month's cap. Free: one query."""
    return await used_up(session, kind, price=PRICES[kind], cap=cap_of(settings, kind), now=now)


def check_on(settings: Settings) -> None:
    """Raises `ContactsOff` while contacts on a click are off. First, before anything is read."""
    if not settings.contacts_on_click_ok:
        raise ContactsOff


async def get_email(
    session: AsyncSession,
    coresignal: CoreSignal | None,
    settings: Settings,
    asker: Asker,
    *,
    name: str,
    website: str | None,
    person_id: int | None,
    now: datetime,
) -> EmailFound:
    """One person's work email, on a click. Raises `ContactsOff`, `NotSetUp`, `CreditsUsedUp`,
    or a `CoreSignalError` once the click is booked and settled."""
    check_on(settings)
    if coresignal is None:
        raise NotSetUp("email")
    click = await reserve(
        session,
        kind="email",
        price=CONTACT_CREDITS,
        cap=settings.contact_email_month_credits,
        user_id=asker.user_id,
        app=asker.app,
        ref=asker.ref,
        company=asker.company,
        now=now,
    )
    click_id = click.id
    try:
        answer: EmailAnswer = await coresignal.work_email(
            name=name, website=website, person_id=person_id
        )
    except CoreSignalError as error:
        # One that may have been charged keeps its credits, as Core Signal's call log does
        await settle(
            session,
            click_id,
            status="failed",
            credits=CONTACT_CREDITS if error.maybe_charged else 0,
        )
        log.info("contact_click", extra={"kind": "email", "status": "failed"})
        raise
    # Core Signal charges an answer (a 200), found or not, and nothing for a 404, as its call log
    # books them (TBC with the first real click)
    found = answer.found
    status: Literal["found", "none"] = "found" if found is not None else "none"
    credits = CONTACT_CREDITS if answer.charged else 0
    await settle(session, click_id, status=status, credits=credits)
    log.info("contact_click", extra={"kind": "email", "status": status, "credits": credits})
    if found is None:
        return EmailFound(None, None, credits)
    return EmailFound(found.email, found.confidence, credits)


async def ask_phone(
    session: AsyncSession,
    signalhire: PersonLookup | None,
    inbox: PhoneInbox,
    settings: Settings,
    asker: Asker,
    *,
    person_id: str,
    now: datetime,
) -> Waiting:
    """Asks for one person's phone, on a click: the lookup waits in `inbox` for the callback.
    Raises `ContactsOff`, `NotSetUp`, `CreditsUsedUp`, or a `SignalHireError` once the click is
    booked and settled."""
    check_on(settings)
    address = callback_address(settings)
    if signalhire is None or address is None:
        raise NotSetUp("phone")
    click = await reserve(
        session,
        kind="phone",
        price=PHONE_CREDITS,
        cap=settings.contact_phone_month_credits,
        user_id=asker.user_id,
        app=asker.app,
        ref=asker.ref,
        company=asker.company,
        now=now,
    )
    waiting = inbox.add(user_id=asker.user_id, person_id=person_id, click_id=click.id)
    try:
        await signalhire.ask_contacts(person_id, address)
    except SignalHireError as error:
        inbox.fail(waiting.request_id)
        # Sent once. A timeout or a 5xx may have been charged, so it keeps its credit booked;
        # a refusal (or never reached) gives it back.
        kept = PHONE_CREDITS if isinstance(error, SignalHireMaybeCharged) else 0
        await settle(session, click.id, status="failed", credits=kept)
        log.info("contact_click", extra={"kind": "phone", "status": "failed"})
        raise
    log.info("contact_click", extra={"kind": "phone", "status": "asked"})
    return waiting


async def phone_answered(
    session: AsyncSession, inbox: PhoneInbox, answers: list[PersonAnswer]
) -> int:
    """Signal Hire's callback: each person's phone goes to the lookups waiting for them, and
    their clicks are settled (a phone found keeps its credit). How many lookups took an answer."""
    taken = 0
    for answer in answers:
        for waiting in inbox.answer(answer.person_id, answer.phone):
            taken += 1
            if waiting.click_id is not None:
                found = answer.phone is not None
                await settle(
                    session,
                    waiting.click_id,
                    status="found" if found else "none",
                    credits=PHONE_CREDITS if found else 0,
                )
    log.info("contact_phone_answers", extra={"people": len(answers), "taken": taken})
    return taken
