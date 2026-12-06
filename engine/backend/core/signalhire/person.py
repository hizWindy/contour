"""Get phone: one person's phone from Signal Hire's Person API (PLAN-V34 T5-3, choice 37). Only on
a person's click, behind `contacts_on_click_ok` (core/contacts).

The ask (`HttpSignalHire.ask_contacts`) sends Signal Hire's own id for the person and our callback
address (`PUBLIC_ORIGIN` + `CALLBACK_ROUTE` + the secret, `signalhire_callback_secret`). It is
sent once and never asked again: a repeat could be charged twice. Signal Hire answers later, at
the callback address (core/api/signalhire.py), which reads it here (`read_callback`): for each
person, Signal Hire's id and the first phone, nothing else. The phone waits in memory for 10
minutes at most (core/contacts/inbox.py) and is never kept, logged or sent to Claude.

**TBC:** the address, the keys sent and the callback's shape follow what we know of Signal Hire's
docs (`items` and `callbackUrl`; an answer that lists each item with its `status` and its
`candidate`'s `contacts`), kept here in one place; the first real click checks them. So does the
price: `PHONE_CREDITS` a phone found.
"""

import hmac
import re
from dataclasses import dataclass, field
from typing import Any, Final

from core.config import Settings
from core.contacts.shapes import is_phone

PERSON_PATH: Final = "/candidate/search"  # TBC
CALLBACK_ROUTE: Final = "/api/v1/signalhire/person"
PHONE_CREDITS: Final = 1  # a phone found (TBC with the account)
SECRET_SHAPE: Final = re.compile(r"[A-Za-z0-9_-]{32,200}")
MAX_BODY_BYTES: Final = 64 * 1024
MAX_ITEMS: Final = 100
FOUND: Final = frozenset({"success", "found", "ok"})


@dataclass(frozen=True)
class PersonAnswer:
    """Signal Hire's answer for one person: its id for them, and the first phone, if any."""

    person_id: str
    found: bool
    phone: str | None = field(default=None, repr=False)


def usable_secret(settings: Settings) -> str | None:
    """The callback's secret, only when it is long and plain enough."""
    secret = settings.signalhire_callback_secret
    text = secret.get_secret_value().strip() if secret is not None else ""
    return text if SECRET_SHAPE.fullmatch(text) else None


def secret_matches(given: str, settings: Settings) -> bool:
    """Whether the address's secret is ours: in constant time, and never while contacts are off."""
    expected = usable_secret(settings)
    if not settings.contacts_on_click_ok or expected is None:
        return False
    return hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


def callback_address(settings: Settings) -> str | None:
    """Where Signal Hire posts its answer. None without a public address (a laptop) or a usable
    secret: Get phone isn't set up then."""
    secret = usable_secret(settings)
    if secret is None or not settings.public_origin:
        return None
    return f"{settings.public_origin}{CALLBACK_ROUTE}/{secret}"


class CallbackUnreadable(Exception):
    """The callback's body wasn't JSON in a shape we read."""


def _phone(contacts: Any) -> str | None:
    """The first contact of type phone that Save to HubSpot would take as it is (one shape for
    both, core/contacts/shapes.py), like "(03) 9000 0000". One that doesn't fit is passed over, so
    the card never shows a phone it can't save."""
    for contact in contacts[:20] if isinstance(contacts, list) else []:
        if not isinstance(contact, dict) or contact.get("type") != "phone":
            continue
        value = contact.get("value")
        if isinstance(value, str) and is_phone(value.strip()):
            return value.strip()
    return None


def read_callback(data: Any) -> list[PersonAnswer]:
    """Each person in Signal Hire's callback: its id for them and the first phone. Anything else
    (names, emails, profiles) is never read. Raises `CallbackUnreadable` for another shape."""
    items = data if isinstance(data, list) else [data] if isinstance(data, dict) else None
    if items is None:
        raise CallbackUnreadable
    answers: list[PersonAnswer] = []
    for item in items[:MAX_ITEMS]:
        if not isinstance(item, dict):
            continue
        person = item.get("item")
        if not isinstance(person, str | int) or isinstance(person, bool) or not str(person):
            continue
        candidate = item.get("candidate")
        contacts = candidate.get("contacts") if isinstance(candidate, dict) else None
        phone = _phone(contacts)
        status = str(item.get("status") or "").strip().casefold()
        found = status in FOUND and phone is not None
        answers.append(PersonAnswer(str(person)[:120], found, phone if found else None))
    return answers
