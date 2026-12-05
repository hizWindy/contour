"""What Today's tiles need beyond the lists (PLAN-V33 T4-1, choices 21 to 25). Code's rules only:
no AI, and no HubSpot request. `today.py` puts them into Today's one answer.

- **Who is coming** (`attendees_of`): a meeting's Contour people first (its owner, then the other
  HubSpot users on it, never me), then the client's (its HubSpot contacts), by name, each once, at
  most 20. A name our copy doesn't have, "Name not on record", or one that holds an email address
  or a phone number, is left out.
- **The pre-read's state** (`pre_read_state`): ready (a draft to check, or sent), drafting, or
  not_started (none, or its last try failed).
- **The context** (`context_of`, `deal_context`): when anyone last talked to the company, what
  was said on its newest call (the note on one line, cut to 140 characters, TBC, with email
  addresses and phone numbers blanked), and the deal's value and stage. One query reads it for
  every item (`store.today_context`). A deal's own context is the deal itself, with its own last
  contact.
- **Each new part fails on its own** (`on_its_own`): it is read inside a savepoint, so a failure
  leaves it out (empty or null), the rest of Today still shows, and the signed-in account stays
  loaded for the parts after it. The log line holds the part's name and the error's type only.
"""

import logging
from collections.abc import Awaitable, Callable, Sequence
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_schemas import (
    PreReadState,
    TodayAttendee,
    TodayContext,
    TodayContextDeal,
    TodayLastCall,
)
from apps.companies.facts import scrub
from apps.companies.schemas import MeetingFormState
from apps.companies.store import CompanyContext
from apps.companies.today_store import PeopleNames
from core.hubspot.meetings import Meeting
from core.hubspot.people import NO_NAME

log = logging.getLogger(__name__)

ATTENDEES_CAP: Final = 20  # the most names a meeting lists
NOTE_LINE_CHARS: Final = 140  # a call's note on one line (TBC at the look)
CUT: Final = "…"


async def on_its_own[T](
    session: AsyncSession, part: str, read: Callable[[], Awaitable[T]], empty: T
) -> T:
    """One part of Today read on its own (see the module text): its answer, or `empty` when it
    fails."""
    try:
        async with session.begin_nested():
            return await read()
    except Exception as error:  # a fault here never stops the rest of Today
        log.warning("today_part_failed", extra={"part": part, "error": type(error).__name__})
        return empty


# --- Who is coming, and the pre-read -------------------------------------------------------------


def shown_name(name: str | None) -> str | None:
    """A name as Today may show it: None for no name, "Name not on record", or a name that holds
    an email address or a phone number (a contact saved with only an address, say)."""
    text = " ".join((name or "").split())
    if not text or text == NO_NAME or scrub(text) != text:
        return None
    return text


def meeting_people(meetings: Sequence[Meeting]) -> tuple[set[str], set[str]]:
    """The HubSpot users and contacts on these meetings, for one names read."""
    owners: set[str] = set()
    contacts: set[str] = set()
    for meeting in meetings:
        owners.update(owner for owner in [meeting.owner_id, *meeting.attendee_owner_ids] if owner)
        contacts.update(meeting.contact_ids)
    return owners, contacts


def attendees_of(meeting: Meeting, me: str | None, names: PeopleNames) -> list[TodayAttendee]:
    """Who is coming (see the module text)."""
    found: list[TodayAttendee] = []
    ours = [meeting.owner_id, *meeting.attendee_owner_ids]
    for key in dict.fromkeys(owner for owner in ours if owner and owner != me):
        if name := shown_name(names.owners.get(key)):
            found.append(TodayAttendee(name=name, side="contour"))
    for key in dict.fromkeys(meeting.contact_ids):
        if name := shown_name(names.contacts.get(key)):
            found.append(TodayAttendee(name=name, side="client"))
    return found[:ATTENDEES_CAP]


def pre_read_state(form: MeetingFormState | None) -> PreReadState:
    """ready, drafting or not_started (see the module text)."""
    if form is None or form.status == "failed":
        return "not_started"
    return "drafting" if form.status == "drafting" else "ready"


# --- The context ---------------------------------------------------------------------------------


def note_line(note: str | None) -> str | None:
    """A call's note on one line: spaces tidied, email addresses and phone numbers blanked, cut to
    140 characters. None when nothing is left."""
    line = scrub(" ".join((note or "").split()))
    if not line:
        return None
    if len(line) <= NOTE_LINE_CHARS:
        return line
    return f"{line[: NOTE_LINE_CHARS - len(CUT)].rstrip()}{CUT}"


def last_call_of(found: CompanyContext | None) -> TodayLastCall | None:
    if found is None or found.call_at is None:
        return None
    line = note_line(found.call_note)
    return TodayLastCall(called_at=found.call_at, note=line) if line else None


def context_of(found: CompanyContext | None) -> TodayContext | None:
    """An item's context from its company's (None: the company isn't in our copy)."""
    if found is None:
        return None
    deal = (
        TodayContextDeal(
            id=found.deal_id,
            name=found.deal_name or "",
            stage=found.deal_stage,
            amount_aud=found.deal_amount_aud,
        )
        if found.deal_id is not None
        else None
    )
    return TodayContext(last_contact=found.last_contact, last_call=last_call_of(found), deal=deal)


def deal_context(context: TodayContext | None, found: CompanyContext | None) -> TodayContext | None:
    """A deal's own context (the deal itself, with its own last contact) with its company's
    newest call added."""
    if context is None:
        return None
    return context.model_copy(update={"last_call": last_call_of(found)})
