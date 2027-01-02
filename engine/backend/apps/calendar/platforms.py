"""Where a meeting is, and where an online one is held (PLAN-V41 T2-8, choices 20 to 24). Pure
rules, one place for the card's draft, a booking and a move: nothing here asks Outlook or reads a
table.

- **Microsoft Teams** makes its own link: Outlook does it, when a booking asks for one. **Zoom** and
  **Google Meet** take a link somebody pastes: https only, and short enough for a meeting's place.
  One that isn't on the platform's own site is taken too, and the card says so in a quiet line.
- **An online meeting that names no platform gets Teams** (`where_for`). It is filled in before the
  same-booking check, so the same meeting sent again finds the first one. One whose place was
  typed stays as it was typed: those words say how to join it.
- **A call on another service, like Webex** (T2-11), is "Other" with its link, and nothing else. The
  link is kept as the one to join, so the meeting is online and names no platform. The card shows it
  as it was typed (`as_typed`). A Zoom or Google Meet link typed there is on that platform, as if it
  was picked. With words beside it, a link is part of a place.
- **The place says the platform** (`place_text`), so our copy of HubSpot reads the meeting as
  online. A pasted link goes into Outlook's place and the invite's text. It never goes to HubSpot,
  where everyone reads it, and neither does one typed beside words (`place_without_links`): a link
  is only for the person who booked.
- **A moved meeting keeps its link** (choice 24). Outlook can't take a Teams link off a meeting, and
  a move never sends the invite's text, so a pasted link stays in it. So an online meeting that
  moves to an office keeps its platform and its link here, and has them again if it moves back.
- **"What it's about"** (`about_text`) is kept with no email address and no phone number, like every
  text a person types here. A link to join in it stays, like one for Webex. It is in the invite
  only when the person said so.
"""

import re
from dataclasses import dataclass, field, replace
from typing import Final, Literal, cast
from urllib.parse import urlsplit

from apps.calendar.links import https_link
from apps.calendar.tables import ABOUT_MAX_CHARS, Booking
from core.scrub import MEETING_SITES, scrub

PlaceKind = Literal["their_office", "our_office", "online", "other"]
OnlineWith = Literal["teams", "zoom", "meet"]
ProblemCode = Literal["link_missing", "link_unreadable", "link_too_long"]
WarningCode = Literal["teams_not_allowed", "link_not_its_own", "link_kept", "contact_left_out"]

NAMES: Final[dict[str, str]] = {"teams": "Microsoft Teams", "zoom": "Zoom", "meet": "Google Meet"}
PASTED: Final[tuple[OnlineWith, ...]] = ("zoom", "meet")  # the two whose link is pasted
# The sites a pasted platform's own links are on, and everything under them, like us02web.zoom.us.
OWN_SITES: Final[dict[str, tuple[str, ...]]] = {one: MEETING_SITES[one] for one in PASTED}
SITE: Final = re.compile(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+")
# Outlook's place holds 255 letters at most (TBC at the laptop), and the link goes into it.
PLACE_MAX: Final = 255

PLACE_WORDS: Final = {
    "their_office": "At your office",
    "our_office": "At our office",
    "online": "Online",
    "other": "",
}
# The place when nothing was typed.
PLAIN_PLACES: Final = {
    "online": "Online",
    "our_office": "Our office",
    "their_office": "Their office",
}

# What the API says of a place that is sent (T2-11).
PLACE_SENT: Final = (
    "The address, or a few words. With `other`, one https link and nothing else is a call on "
    "another service, like Webex: the meeting is online, with that link to join"
)
# What the card says, in plain words.
LINK_MISSING: Final = "Paste the {name} link, or pick Microsoft Teams."
LINK_UNREADABLE: Final = "That isn't a whole {name} link. It starts with https://. Paste it again."
LINK_TOO_LONG: Final = "That link is too long for an invite. Copy it from {name} itself."
TOO_LONG_TO_MOVE: Final = (  # only Outlook's place is sent with a move, never the invite's text
    "That link is too long to send with a move. Use a shorter one, or cancel this meeting and book "
    "it again."
)
TEAMS_NOT_ALLOWED: Final = (
    "Your Outlook account can't make Teams meetings, so this one gets no link. You can add one in "
    "Outlook after you book."
)
LINK_NOT_ITS_OWN: Final = "This link isn't on {name}'s own site. Check it. You can still book."
TEAMS_KEPT: Final = "It keeps its Teams link, because Outlook can't take it off a meeting."
LINK_KEPT: Final = "The invite's text still has the old {name} link."
NO_NAME: Final = "meeting"  # "the old meeting link": one on a service that isn't named
CONTACT_LEFT_OUT: Final = 'An email address or a phone number in "What it\'s about" is left out.'


@dataclass(frozen=True)
class LinkProblem:
    """Why a meeting can't be booked there, in plain words."""

    code: ProblemCode
    words: str


@dataclass(frozen=True)
class CardWarning:
    """Something to know before booking. It never stops a booking."""

    code: WarningCode
    words: str


@dataclass(frozen=True)
class Where:
    """Where a meeting is, or is moving to. `join_url` is the link we have: a pasted one, or the one
    Outlook made before. A new Teams meeting has none yet."""

    kind: PlaceKind
    place: str | None = None  # the address, or a few words, as typed
    online_with: OnlineWith | None = None
    join_url: str | None = field(default=None, repr=False)
    problem: LinkProblem | None = None

    @property
    def wants_teams_link(self) -> bool:
        """It is on Microsoft Teams and has no link yet: Outlook is asked to make one."""
        return self.kind == "online" and self.online_with == "teams" and self.join_url is None


def tidy(text: str | None) -> str | None:
    return (text or "").strip() or None


def kind_said(place_kind: PlaceKind | None, online_with: OnlineWith | None) -> PlaceKind | None:
    """Where a meeting is, as far as it was said: a platform with no place means online. None:
    nobody said, so a move leaves the meeting where it is."""
    if place_kind is None and online_with is not None:
        return "online"
    return place_kind


def _pasted(online_with: OnlineWith, text: str | None) -> tuple[str | None, LinkProblem | None]:
    """The link that was pasted for Zoom or Google Meet, or why it can't be used."""
    name = NAMES[online_with]
    if tidy(text) is None:
        return None, LinkProblem("link_missing", LINK_MISSING.format(name=name))
    link = https_link(text)
    if link is None:
        return None, LinkProblem("link_unreadable", LINK_UNREADABLE.format(name=name))
    if len(f"{name}: {link}") > PLACE_MAX:
        return None, LinkProblem("link_unreadable", LINK_TOO_LONG.format(name=name))
    return link, None


def where_for(
    place_kind: PlaceKind,
    place: str | None,
    online_with: OnlineWith | None,
    join_url: str | None,
    *,
    was: Booking | None = None,
) -> Where:
    """Where a meeting is, from what was sent. `was`: the booking that moves there, whose platform
    counts when none is named. The platform and the link are read for an online meeting only."""
    typed = tidy(place)
    had = where_it_is(was) if was is not None else Where("other")
    unnamed = place_kind == "other" or (place_kind == "online" and online_with is None)
    alone = https_link(typed) if unnamed else None
    if alone is not None:  # a link is all that was typed: a call on another service, like Webex
        ours = (one for one in PASTED if is_its_own(one, alone) and _pasted(one, alone)[1] is None)
        found = Where("online", None, next(ours, None), alone)
        new = was is not None and alone != had.join_url
        if new and alone not in (place_text("online", None, found.online_with, alone) or ""):
            return replace(found, problem=LinkProblem("link_too_long", TOO_LONG_TO_MOVE))
        return found
    if place_kind != "online":
        return Where(place_kind, typed, had.online_with, had.join_url)
    named = online_with or had.online_with
    if named is None and typed is not None:
        return Where("online", typed)
    platform: OnlineWith = named or "teams"
    kept = had.join_url if platform == had.online_with else None
    if platform == "teams":  # Outlook makes the link: one that was sent is never read
        return Where("online", typed, "teams", kept)
    if tidy(join_url) is None and kept is not None:
        return Where("online", typed, platform, kept)
    link, problem = _pasted(platform, join_url)
    return Where("online", typed, platform, link, problem)


def where_it_is(row: Booking) -> Where:
    """Where a booking is now."""
    return Where(
        cast(PlaceKind, row.place_kind),
        row.place,
        cast(OnlineWith | None, row.online_with),
        row.join_url,
    )


def as_typed(where: Where) -> Where:
    """Where a meeting is, as the card shows it and sends it back: a call on another service is
    "Other" with its link."""
    if where.kind == "online" and where.online_with is None and where.join_url is not None:
        return Where("other", where.join_url)
    return where


def is_its_own(online_with: str, link: str) -> bool:
    """Whether a pasted link is on the platform's own site."""
    site = (urlsplit(link).hostname or "").lower()
    return SITE.fullmatch(site) is not None and any(
        site == own or site.endswith(f".{own}") for own in OWN_SITES.get(online_with, ())
    )


# --- The words in Outlook, the invite and HubSpot -------------------------------------------------


def _platform(online_with: str, join_url: str | None) -> str:
    """Like "Microsoft Teams", or "Zoom: https://…" when its pasted link goes along. A Teams link
    never does: Outlook puts it in the invite itself."""
    name = NAMES[online_with]
    return f"{name}: {join_url}" if join_url and online_with != "teams" else name


def place_text(
    place_kind: str, place: str | None, online_with: str | None = None, join_url: str | None = None
) -> str | None:
    """What Outlook and HubSpot show as the place. `join_url` is given for Outlook only. Long words
    are cut to what Outlook holds, never the link before them. The invite's text has them whole."""
    typed = tidy(place)
    shown = typed or PLAIN_PLACES.get(place_kind)
    if place_kind == "online" and online_with is None and join_url is not None:
        said = f"{PLAIN_PLACES['online']}: {join_url}"  # too long for the place, the invite has it
        return said if len(said) <= PLACE_MAX else PLAIN_PLACES["online"]
    if place_kind == "online" and online_with is not None:
        said = _platform(online_with, join_url)
        shown = f"{said}, {typed}" if typed else said
    if shown is None or len(shown) <= PLACE_MAX:
        return shown
    return f"{shown[: PLACE_MAX - 3].rstrip(' ,')}..."


def where_text(
    place_kind: str, place: str | None, online_with: str | None = None, join_url: str | None = None
) -> str:
    """Where it is, as the invite's text says it to the client."""
    typed = tidy(place) or ""
    if place_kind == "online" and online_with is None and join_url is not None:
        return f"{PLACE_WORDS['online']}: {join_url}"
    if place_kind == "online" and online_with is not None:
        said = f"Online, on {_platform(online_with, join_url)}"
        return f"{said}\n{typed}" if typed else said
    if place_kind in ("their_office", "our_office") and typed:
        return f"{PLACE_WORDS[place_kind]}: {typed}"
    # "Online, by phone", as the pre-read says it.
    return ", ".join(part for part in (PLACE_WORDS.get(place_kind, ""), typed) if part)


# --- What it's about ------------------------------------------------------------------------------


def about_text(text: str | None) -> str | None:
    """The words of "What it's about" as they are kept: each line tidied, no email address and no
    phone number, and never longer than their column. None when there are none."""
    said = scrub(text or "", keep_links=True)
    lines = [" ".join(line.split()) for line in said.splitlines()]
    kept = "\n".join(line for line in lines if line)
    return kept[:ABOUT_MAX_CHARS].rstrip() or None


def has_contact_details(text: str | None) -> bool:
    return bool(text) and scrub(text or "", keep_links=True) != text


# --- What to know before booking ------------------------------------------------------------------


def warnings_for(
    where: Where, *, teams_ok: bool | None, was: Booking | None = None, about: str | None = None
) -> list[CardWarning]:
    """What the card says in a quiet line. None of it stops a booking."""
    found: list[CardWarning] = []
    if where.wants_teams_link and teams_ok is False:
        found.append(CardWarning("teams_not_allowed", TEAMS_NOT_ALLOWED))
    pasted = where.kind == "online" and where.online_with in OWN_SITES and where.join_url
    if pasted and not is_its_own(where.online_with or "", where.join_url or ""):
        name = NAMES[where.online_with or ""]
        found.append(CardWarning("link_not_its_own", LINK_NOT_ITS_OWN.format(name=name)))
    kept = _left_behind(where, was)
    if kept is not None:
        found.append(CardWarning("link_kept", kept))
    if has_contact_details(about):
        found.append(CardWarning("contact_left_out", CONTACT_LEFT_OUT))
    return found


def _left_behind(where: Where, was: Booking | None) -> str | None:
    """What the card says when an online meeting moves and its old link stays where it was: in
    Outlook for Teams, in the invite's text for a pasted one."""
    if was is None or was.place_kind != "online" or not was.join_url:
        return None
    if where.kind == "online" and where.join_url == was.join_url:
        return None  # it is still there, with the same link
    if was.online_with == "teams":
        return TEAMS_KEPT
    return LINK_KEPT.format(name=NAMES.get(was.online_with or "", NO_NAME))
