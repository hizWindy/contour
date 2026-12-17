"""What the Actions page shows of each action's head start (PLAN-V38 T6-5, AI task 9), read from
`written_ahead` (`head_start.py` writes it once the minutes are sent). The page never asks AI,
Outlook or HubSpot when it opens.

- **Shown** while AI task 9 is on, on an open action, when its head start is ready and written
  by AI, and the action still says what it said, for the same owner, as when it was written.
- **Email drafted:** who it's to (names only), the subject and the body, for "Copy the email".
  Contour HQ never sends it.
- **Call prep ready:** the three lines, and the link to the full call prep on the company's page
  (Companies), for a person with the Companies and Call prep ticks.
- **Free times:** only while the owner's Outlook calendar is connected (Calendar says, from its
  own row, through core's hook), and only the times still an hour away at least that don't clash
  with a meeting the owner booked in Contour HQ since. None left: no line. Only the owner may
  send the invite: it goes from their own Outlook.
- **Meeting booked:** the invite went from here but the action isn't ticked yet (sending to
  HubSpot was off, or it didn't answer). The row says so, with no times, while the meeting is
  still in Calendar; the action's own tick finishes it. Cancelled since: no line.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Final
from urllib.parse import quote

from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import head_start_store
from apps.strategy_meeting.head_start_store import Shown
from apps.strategy_meeting.schemas import (
    StrategyFreeTimeOut,
    StrategyHeadStartCallOut,
    StrategyHeadStartEmailOut,
    StrategyHeadStartOut,
    StrategyHeadStartTimesOut,
)
from core import own_bookings
from core.config import Settings
from core.own_bookings import OwnBooking

NOTICE: Final = timedelta(hours=1)  # a free time this close isn't offered (as Calendar's own)
BOOKED_READ: Final = 50  # the owner's upcoming meetings read, to leave out a time booked since
OUR_NAME: Final = "Contour"
LABELS: Final = {"email": "Email drafted", "call": "Call prep ready"}
BOOKED_LABEL: Final = "Meeting booked"
KIND_WORDS: Final = {
    "email": "Email drafted by AI",
    "call": "Call prep by AI",
    "times": "Free times found by AI",
}
LENGTHS: Final = {30: "30-minute", 45: "45-minute", 60: "1-hour", 90: "90-minute", 120: "2-hour"}
DONE_WHEN_SENT: Final = "Sending it marks the action done."
LOGGED: Final = "The meeting is logged in HubSpot too"
PRE_READ: Final = "AI drafts its pre-read"
BOOK_TICK: Final = head_start_store.BOOK_TICK
PREP_TICKS: Final = ("companies.companies", "companies.call_prep")  # the company's page, its prep
SIGN_IN: Final = "Sign in to send the invite from your own Outlook."
NEEDS_TICK: Final = (
    "Sending an invite needs the Book meetings in Outlook tick. An admin can give it in Admin, "
    "People."
)


@dataclass(frozen=True)
class HeadStartLook:
    """What showing the head starts needs: whether AI task 9 is on, what the person may open and
    do, and the loaded projects (for Calendar's hook)."""

    on: bool
    settings: Settings
    specs: Sequence[Any]
    prep: bool  # the Companies and Call prep ticks: the call prep link. Sign-in off: yes
    books: bool  # the Book meetings in Outlook tick, and not a Viewer. Sign-in off: no


def times_label(count: int) -> str:
    """The row's line for free times: "3 free times to book", "1 free time to book"."""
    return "1 free time to book" if count == 1 else f"{count} free times to book"


def prep_link(company_id: Any, *, prep: bool) -> str | None:
    """The full call prep, on the company's page (Companies' own address)."""
    if not prep or not isinstance(company_id, str) or not company_id:
        return None
    return f"/companies/{quote(company_id, safe='')}?prep=1"


def _lower_first(title: str, company: str | None) -> str:
    """ "Site walk" as a sentence says it: "site walk". A name or a short form keeps its case."""
    first = title.split(" ", 1)[0]
    if company and title.lower().startswith(company.lower()):
        return title
    if len(first) > 1 and first[0].isupper() and first[1:].islower():
        return title[0].lower() + title[1:]
    return title


def invite_words(times: Mapping[str, Any]) -> str:
    """ "The invite goes to their CFO, Lena Sample: a 1-hour site walk at their Melbourne
    office. Sending it marks the action done."."""
    name = str(times.get("contact_name") or "them")
    role = times.get("job_title")
    who = f"their {role}, {name}" if isinstance(role, str) and role else name
    minutes = times.get("minutes")
    length = LENGTHS.get(minutes, f"{minutes}-minute") if isinstance(minutes, int) else "short"
    company = times.get("company_name")
    meeting = _lower_first(str(times.get("title") or "meeting"), company)
    city = times.get("city")
    where = {
        "their_office": f" at their {city} office" if city else " at their office",
        "our_office": " at our office",
        "online": " online",
    }.get(str(times.get("place_kind")), "")
    return f"The invite goes to {who}: a {length} {meeting}{where}. {DONE_WHEN_SENT}"


def then_words(settings: Settings, company_id: Any) -> str | None:
    """What else "Send the invite" does, as Calendar books it, in the sender's words (the page
    shows them after Calendar's own: "Your Outlook sends the invite ..."). Calendar logs the
    meeting in HubSpot while `calendar_log_to_hubspot` is on (`apps/calendar/booking.py`), and
    Companies drafts its pre-read while pre-reads are on (`meeting_forms_enabled`) and the
    meeting has a HubSpot company (`apps/companies/meeting_booked.py`). None: nothing else."""
    logged = settings.calendar_log_to_hubspot
    pre_read = settings.meeting_forms_enabled and isinstance(company_id, str) and bool(company_id)
    if logged and pre_read:
        return f"{LOGGED}, and {PRE_READ}."
    if logged or pre_read:
        return f"{LOGGED if logged else PRE_READ}."
    return None


def booked_words(when: str) -> str:
    """The row's words once the invite went from here and the action isn't ticked yet."""
    return f"Booked for {when}. The action isn't ticked yet."


def booking_title(times: Mapping[str, Any]) -> str:
    """The meeting's title in Outlook and on the invite: "Northwind and Contour: Site walk"."""
    title = str(times.get("title") or "Meeting")
    company = times.get("company_name")
    return (f"{company} and {OUR_NAME}: {title}" if company else title)[:300]


def _moment(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        found = datetime.fromisoformat(value)
    except ValueError:
        return None
    return found if found.tzinfo is not None else None


def saved_slots(slots: Iterable[Any]) -> list[StrategyFreeTimeOut]:
    """The free times saved on a head start, as Calendar found them."""
    kept: list[StrategyFreeTimeOut] = []
    for slot in slots:
        if not isinstance(slot, dict):
            continue
        starts, ends = _moment(slot.get("starts_at")), _moment(slot.get("ends_at"))
        if starts is not None and ends is not None and starts < ends:
            label = str(slot.get("label") or "")
            kept.append(StrategyFreeTimeOut(starts_at=starts, ends_at=ends, label=label))
    return kept


def open_slots(
    slots: Iterable[Any], *, now: datetime, booked: Sequence[OwnBooking]
) -> list[StrategyFreeTimeOut]:
    """The saved free times still on offer: an hour away at least, and clear of the meetings the
    owner booked since."""
    return [
        slot
        for slot in saved_slots(slots)
        if slot.starts_at >= now + NOTICE
        and not any(one.starts_at < slot.ends_at and slot.starts_at < one.ends_at for one in booked)
    ]


def still_fits(extra: Mapping[str, Any], what: str, owner_id: uuid.UUID | None) -> bool:
    """The action still says what it said, for the same owner, as when it was written."""
    owner = str(owner_id) if owner_id is not None else None
    return extra.get("what") == what and extra.get("owner_id") == owner


def same_action(one: Shown) -> bool:
    return still_fits(one.row.extra or {}, one.what, one.owner_id)


def _text(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def _first(name: str | None) -> str | None:
    words = (name or "").split()
    return words[0] if words else None


def _times(
    one: Shown,
    times: Mapping[str, Any],
    look: HeadStartLook,
    *,
    now: datetime,
    viewer_id: uuid.UUID | None,
    calendars: Mapping[uuid.UUID, Sequence[OwnBooking]],
) -> StrategyHeadStartTimesOut | None:
    owner_id = one.owner_id
    if owner_id is None or owner_id not in calendars:
        return None  # their Outlook isn't connected now: no free times offered
    before = (one.row.extra or {}).get("booking")
    booked: str | None = None
    slots: list[StrategyFreeTimeOut] = []
    if isinstance(before, dict):  # the invite went from here; the tick didn't
        meeting = next((it for it in calendars[owner_id] if str(it.id) == before.get("id")), None)
        if meeting is None:
            return None  # cancelled or over since: nothing to offer
        booked = booked_words(meeting.when_label)
    else:
        raw = times.get("slots")
        slots = open_slots(
            raw if isinstance(raw, list) else [], now=now, booked=calendars[owner_id]
        )
        if not slots:
            return None
    mine = viewer_id is not None and viewer_id == owner_id
    first = _first(one.owner_name)
    if mine:
        legend = "Free in your Outlook"
    else:
        legend = f"Free in {first}'s Outlook" if first else "Free in their Outlook"
    why_not: str | None = None
    if booked is not None:
        why_not = None  # nothing more to send: the row says it's booked
    elif viewer_id is None:
        why_not = SIGN_IN
    elif not mine:
        why_not = f"Only {first or 'its owner'} can send it, from their own Outlook."
    elif not look.books:
        why_not = NEEDS_TICK
    minutes = times.get("minutes")
    return StrategyHeadStartTimesOut(
        legend=legend,
        slots=slots,
        minutes=minutes if isinstance(minutes, int) and minutes > 0 else 60,
        title=booking_title(times),
        invite_words=invite_words(times),
        then_words=then_words(look.settings, (one.row.extra or {}).get("company_id")),
        can_send=booked is None and why_not is None,
        why_not=why_not,
        booked=booked,
    )


def head_start_out(
    one: Shown,
    look: HeadStartLook,
    *,
    now: datetime,
    viewer_id: uuid.UUID | None,
    calendars: Mapping[uuid.UUID, Sequence[OwnBooking]],
) -> StrategyHeadStartOut | None:
    """One head start as its row shows it (see the module text). None: none to show now."""
    extra = one.row.extra or {}
    kind = extra.get("kind")
    email: StrategyHeadStartEmailOut | None = None
    call: StrategyHeadStartCallOut | None = None
    times: StrategyHeadStartTimesOut | None = None
    label = ""
    if kind == "email" and isinstance(found := extra.get("email"), dict):
        raw = found.get("paragraphs")
        paragraphs = [text for text in raw if _text(text)] if isinstance(raw, list) else []
        subject = _text(found.get("subject"))
        if subject is None or not paragraphs:
            return None
        greeting = _text(found.get("greeting")) or "Hello,"
        sign_off = _text(found.get("sign_off")) or "Kind regards,"
        email = StrategyHeadStartEmailOut(
            to=_text(found.get("to")) or "",
            subject=subject,
            body="\n\n".join([greeting, *paragraphs, sign_off]),
        )
        label = LABELS["email"]
    elif kind == "call" and isinstance(found := extra.get("call"), dict):
        said = [_text(found.get(part)) for part in ("open_with", "ask", "have_ready")]
        open_with, ask, have_ready = said
        if open_with is None or ask is None or have_ready is None:
            return None
        call = StrategyHeadStartCallOut(
            open_with=open_with,
            ask=ask,
            have_ready=have_ready,
            prep_link=prep_link(extra.get("company_id"), prep=look.prep),
        )
        label = LABELS["call"]
    elif kind == "times" and isinstance(found := extra.get("times"), dict):
        times = _times(one, found, look, now=now, viewer_id=viewer_id, calendars=calendars)
        if times is None:
            return None
        label = BOOKED_LABEL if times.booked else times_label(len(times.slots))
    else:
        return None
    return StrategyHeadStartOut(
        kind=kind,
        label=label,
        kind_words=KIND_WORDS[kind],
        made_at=one.row.made_at,
        note=_text(extra.get("note")),
        email=email,
        call=call,
        times=times,
    )


async def read(
    session: AsyncSession,
    look: HeadStartLook | None,
    action_ids: Iterable[uuid.UUID],
    *,
    now: datetime,
    viewer_id: uuid.UUID | None,
) -> dict[uuid.UUID, StrategyHeadStartOut]:
    """The head starts these actions show now, by action (see the module text). Nothing while AI
    task 9 is off."""
    if look is None or not look.on:
        return {}
    found = {
        action_id: one
        for action_id, one in (await head_start_store.shown(session, action_ids)).items()
        if same_action(one)
    }
    owners = dict.fromkeys(
        one.owner_id
        for one in found.values()
        if (one.row.extra or {}).get("kind") == "times" and one.owner_id is not None
    )
    calendars: dict[uuid.UUID, Sequence[OwnBooking]] = {}
    for owner_id in owners:
        if owner_id is None:
            continue
        state = await own_bookings.can_book(session, look.specs, look.settings, owner_id)
        if state is not None and state.state == "connected":
            booked = await own_bookings.upcoming(
                session, look.specs, owner_id, now, limit=BOOKED_READ
            )
            calendars[owner_id] = booked or []
    shown: dict[uuid.UUID, StrategyHeadStartOut] = {}
    for action_id, one in found.items():
        out = head_start_out(one, look, now=now, viewer_id=viewer_id, calendars=calendars)
        if out is not None:
            shown[action_id] = out
    return shown
