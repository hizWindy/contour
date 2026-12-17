"""The invite email (PLAN-V37 choice 3), in Contour HQ's own look since 12 Dec 2026.

Al-khair's ask of 12 Dec: the invite went as plain text and looked bland, and it should look like
Contour HQ. The look is shared now, in `core.email.frame` (PLAN-V38 choice 22), and this module
keeps the invite's own words. Two copies of the same words go together (`core.email.sender`):

- **The text,** which every mail program can show. The log writes it, with the link masked.
- **The HTML,** like the sign-in and Welcome pages: the Welcome page's greeting, who added them
  (with their initials on a tile), one Navy button, what they sign in with and when the link ends,
  and the link to copy if the button doesn't work.

Never a password.

When the link ends is said as a day in Contour's own time zone (Melbourne's), like "Thursday 17
December": a person may open the email days after it was sent, so a day says more than "7 days".
"""

from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from core.auth.users import first_name
from core.email import frame
from core.hubspot.mapping import DEFAULT_TIME_ZONE

BUTTON = "Set your password"
STARTED = "Set your password to get started."
REPLY = "Questions, or not expecting this? Reply to this email."
IGNORE = "Not expecting this? You can ignore this email."


@dataclass(frozen=True)
class InviteEmail:
    subject: str
    text: str
    html: str


def until(ends_at: datetime) -> str:
    """When the link ends, as a day in Contour's own time zone: "Thursday 17 December"."""
    local = ends_at.astimezone(ZoneInfo(DEFAULT_TIME_ZONE))
    return f"{local:%A} {local.day} {local:%B}"


def subject(added_by: str | None) -> str:
    product = frame.PRODUCT
    return f"{added_by} added you to {product}" if added_by else f"You were added to {product}"


def welcome(name: str) -> str:
    first = first_name(name)
    return f"Welcome to {frame.PRODUCT}, {first}." if first else f"Welcome to {frame.PRODUCT}."


def build(
    *,
    name: str,
    added_by: str | None,
    link: str,
    login: str,
    to: str,
    ends_at: datetime,
    site: str,
    can_reply: bool,
) -> InviteEmail:
    """The invite email for one person. Pure: `name` is theirs, `added_by` who added them (None
    when nobody signed in did, like the command line), `link` the Welcome page's link with its
    code, `login` what they sign in with, `to` their address, `ends_at` when the link ends, `site`
    the website's address (for the header's pictures) and `can_reply` whether a reply reaches the
    Platform admin."""
    ends = until(ends_at)
    pieces = _pieces(
        name=name, added_by=added_by, link=link, login=login, ends=ends, can_reply=can_reply
    )
    return InviteEmail(
        subject=subject(added_by),
        text=frame.plain(pieces),
        html=frame.page(
            pieces,
            subject=subject(added_by),
            preview=f"{BUTTON} to get started. The link works once, until {ends}.",
            to=to,
            site=site,
            copy_link=link,
        ),
    )


def _pieces(
    *, name: str, added_by: str | None, link: str, login: str, ends: str, can_reply: bool
) -> list[frame.Piece]:
    """The invite's parts, in order. The text says two of them its own way: the line about who
    added them leads to the link, so the button says nothing there, and the facts are sentences."""
    who = f"{added_by} added you." if added_by else f"You were added to {frame.PRODUCT}."
    lead = f"{who} Set your password here:\n{link}"
    return [
        frame.title(welcome(name)),
        (
            frame.person(added_by, "added you.", under=STARTED, text=lead)
            if added_by
            else frame.paragraph(f"{who} {STARTED}", text=lead)
        ),
        frame.button(BUTTON, link, text=""),
        frame.facts(
            [("You'll sign in with", login), ("The link works", f"Once, until {ends}")],
            text=f"You'll sign in with {login}.\nThe link works once, until {ends}.",
        ),
        frame.note(REPLY if can_reply else IGNORE),
    ]
