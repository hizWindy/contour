"""Get email: one person's work email from Core Signal's Contact Enrichment API (PLAN-V34 T5-3,
choice 37). Only on a person's click, behind `contacts_on_click_ok` (core/contacts).

It costs `CONTACT_CREDITS` (10) a person, booked in Core Signal's call log under the purpose
`contacts` and the kind `contact`, inside the month's budget like every Core Signal call. The
person goes by Core Signal's own id for them when the company read gave one, else by the name and
the company's website. **TBC:** the address, the keys sent and the keys read are guesses from
what we know of the API, kept here in one place; the first real click at the laptop checks them.

What comes back is the email and its confidence, nothing else, and it is never kept: not in our
database, not in a log line, not in Core Signal's call log (which keeps the status and the
credits only), and never sent to Claude.
"""

import re
from dataclasses import dataclass
from typing import Any, Final

from core.contacts.shapes import MAX_EMAIL_CHARS, is_email

CONTACT_CREDITS: Final = 10  # a person (the plan, TBC with the account)
CONTACT_PATH: Final = "/contact_enrichment/enrich"  # TBC
# What is sent, by our name for it (TBC)
CONTACT_KEYS: Final = {"person": "member_id", "name": "full_name", "website": "company_website"}
EMAIL_KEYS: Final = ("work_email", "professional_email", "email")
CONFIDENCE_KEYS: Final = ("confidence", "email_confidence", "score", "status")
_EMAIL: Final = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")


@dataclass(frozen=True)
class WorkEmail:
    """A person's work email and how sure Core Signal is of it. Never kept, never logged."""

    email: str
    confidence: str | None  # like "95%" or "verified"; None when the answer doesn't say

    def __repr__(self) -> str:  # never written out by accident, like in a test's failure
        return "WorkEmail(email=<hidden>, confidence=...)"


@dataclass(frozen=True)
class EmailAnswer:
    """What one Get email call gave: the email, if any, and whether Core Signal charged it. Like
    Core Signal's call log, an answer (a 200) is charged, found or not; a 404 (a person it doesn't
    know) is not."""

    found: WorkEmail | None
    charged: bool


def contact_body(*, name: str, website: str | None, person_id: int | None) -> dict[str, str]:
    """What is sent for one person: Core Signal's id for them, else the name and the website."""
    if person_id is not None:
        return {CONTACT_KEYS["person"]: str(person_id)}
    body = {CONTACT_KEYS["name"]: name}
    if website:
        body[CONTACT_KEYS["website"]] = website
    return body


def _confidence(value: Any) -> str | None:
    """A number becomes a per cent (0.95 and 95 both give 95%); a word is kept, short."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        share = value * 100 if 0 <= value <= 1 else value
        return f"{round(share)}%" if 0 <= share <= 100 else None
    if isinstance(value, str) and value.strip():
        return " ".join(value.split())[:20]
    return None


def read_work_email(data: Any) -> WorkEmail | None:
    """The email in an answer, or None when it holds none. The first key that holds a plain email
    wins; a list of them gives its first. An email Save to HubSpot wouldn't take (one shape for
    both, core/contacts/shapes.py), like one whose name before the @ is over 64 characters, is
    passed over, so the card never shows an email it can't save. Nothing else is read."""
    items = data if isinstance(data, list) else [data]
    for item in items[:5]:
        if not isinstance(item, dict):
            continue
        for key in EMAIL_KEYS:
            value = item.get(key)
            found = value[0] if isinstance(value, list) and value else value
            if isinstance(found, dict):
                found = found.get("email") or found.get("value")
            if not isinstance(found, str) or len(found) > MAX_EMAIL_CHARS:
                continue
            email = found.strip().lower()
            if _EMAIL.fullmatch(email) and is_email(email):
                confidence = next(
                    (c for k in CONFIDENCE_KEYS if (c := _confidence(item.get(k))) is not None),
                    None,
                )
                return WorkEmail(email, confidence)
    return None
