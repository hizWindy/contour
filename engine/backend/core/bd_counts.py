"""How calls and first meetings are counted (PLAN-V30 T4-1; in core since PLAN-V33 T4-1). Pure
code over plain facts: no database here.

Reporting's BD pipeline (`apps/dashboards`) counts a team's calls and first meetings, and Today's
My week (`apps/companies/today_tiles.py`) counts one person's. A project never imports another, so
the rules they share live here, and both count the same way.

- **Each call once** (`merge_calls`): our HubSpot copy's calls, then each call logged in Contour
  whose call isn't in our copy. Contour puts a call it sends into our copy at once
  (`core/hubspot/activities.py`), so that one is counted from the copy. A meeting's notes logged
  as a call (Log meeting) are neither a call made nor, in our copy, a HubSpot call.
- **A call log's owner** is its maker's HubSpot user (PLAN-V17 T1-4); one by an account with no
  link has no owner.
- **Calls thin**: our copy has no call of its own (one Contour didn't send) in the last 30 days
  (`ACTIVE_DAYS`). HubSpot's calls may not be copied (the key's contacts scope, PLAN-V29).
- **A first meeting** is a company's first meeting in our copy that wasn't cancelled
  (`first_meetings_of`), with a company that had no deal opened before the meeting's day, in
  Melbourne (`is_lead`): a customer's catch-up is not a first meeting, and a company with a deal
  is Sales' work. Our copy keeps meetings from 90 days back, so a company last met before that
  counts again (TBC).
- **A window** is `(since, until]`: after `since`, up to and including `until`, as Reporting
  counts every window.
"""

import uuid
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Final, Literal
from zoneinfo import ZoneInfo

from core.dashboard_facts import LoggedCall

Source = Literal["hubspot", "contour"]

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
ACTIVE_DAYS: Final = 30  # an owner with a call or a meeting in this many days counts as a rep
CANCELLED: Final = frozenset({"CANCELED", "CANCELLED"})  # HubSpot's meeting outcome


@dataclass(frozen=True)
class CopiedCall:
    """A call in our HubSpot copy."""

    id: str
    company_id: str | None
    owner_id: str | None
    at: datetime
    contact_id: str | None


@dataclass(frozen=True)
class Call:
    """One call, HubSpot's or Contour's, counted once."""

    key: str  # "hubspot:<id>" or "contour:<id>"
    company_id: str | None
    owner_id: str | None  # who made it, as a HubSpot owner (a call log: its maker's link)
    at: datetime
    contact_id: str | None
    source: Source


@dataclass(frozen=True)
class Meeting:
    """One HubSpot meeting from our copy."""

    id: str
    company_id: str | None
    owner_id: str | None
    starts_at: datetime
    cancelled: bool


@dataclass(frozen=True)
class Deal:
    """A HubSpot deal: its company and the day it was opened."""

    id: str
    company_id: str
    opened: date | None


def melbourne_day(at: datetime) -> date:
    """The day it is in Melbourne at that moment."""
    return at.astimezone(MELBOURNE).date()


def is_cancelled(outcome: str | None) -> bool:
    """HubSpot's outcome says the meeting was cancelled (either spelling, any case)."""
    return (outcome or "").strip().upper() in CANCELLED


def merge_calls(
    copied: Sequence[CopiedCall],
    logged: Sequence[LoggedCall],
    links: Mapping[uuid.UUID, str],
    now: datetime,
) -> tuple[list[Call], bool]:
    """(every call once, whether our copy's own calls are thin). See the module text. `links`:
    each account's HubSpot owner, for the call logs' owners."""
    meeting_notes = {c.hubspot_call_id for c in logged if c.meeting_notes and c.hubspot_call_id}
    sent_by_contour = {c.hubspot_call_id for c in logged if c.hubspot_call_id}
    in_copy = {call.id for call in copied}
    calls = [
        Call(
            key=f"hubspot:{call.id}",
            company_id=call.company_id,
            owner_id=call.owner_id,
            at=call.at,
            contact_id=call.contact_id,
            source="hubspot",
        )
        for call in copied
        if call.id not in meeting_notes
    ]
    for note in logged:
        if note.meeting_notes or (note.hubspot_call_id and note.hubspot_call_id in in_copy):
            continue
        calls.append(
            Call(
                key=f"contour:{note.id}",
                company_id=note.hubspot_company_id,
                owner_id=links.get(note.made_by) if note.made_by is not None else None,
                at=note.called_at,
                contact_id=note.contact_id,
                source="contour",
            )
        )
    recent = now - timedelta(days=ACTIVE_DAYS)
    own = [call for call in copied if call.id not in sent_by_contour and recent < call.at <= now]
    return calls, not own


def held_by_company(meetings: Iterable[Meeting]) -> dict[str, list[Meeting]]:
    """Each company's meetings that weren't cancelled, oldest first (then by id)."""
    held = sorted(
        (meeting for meeting in meetings if not meeting.cancelled),
        key=lambda meeting: (meeting.starts_at, meeting.id),
    )
    found: defaultdict[str, list[Meeting]] = defaultdict(list)
    for meeting in held:
        if meeting.company_id:
            found[meeting.company_id].append(meeting)
    return dict(found)


def first_meetings_of(held: Mapping[str, Sequence[Meeting]]) -> list[Meeting]:
    """Each company's first meeting in our copy (`held_by_company`), oldest first: the only one
    that can be a first meeting."""
    return sorted(
        (meetings[0] for meetings in held.values() if meetings),
        key=lambda meeting: (meeting.starts_at, meeting.id),
    )


def first_deal_days(deals: Iterable[Deal]) -> dict[str, date]:
    """The day each company's first deal was opened. A deal with no day doesn't count."""
    found: dict[str, date] = {}
    for deal in deals:
        if deal.opened is not None:
            known = found.get(deal.company_id)
            found[deal.company_id] = deal.opened if known is None else min(known, deal.opened)
    return found


def is_lead(first_deal_day: date | None, day: date) -> bool:
    """No deal was opened with the company before that day."""
    return first_deal_day is None or first_deal_day >= day


def first_meetings_in(
    firsts: Iterable[Meeting],
    first_deal_day: Mapping[str, date],
    counted: Callable[[str | None], bool],
    since: datetime,
    until: datetime,
) -> list[Meeting]:
    """The first meetings with new leads that start after `since`, up to `until`, in the order
    given: of `firsts` (`first_meetings_of`), those owned by someone `counted`, with a company that
    had no deal before the meeting's day (see the module text)."""
    return [
        meeting
        for meeting in firsts
        if meeting.company_id is not None
        and since < meeting.starts_at <= until
        and counted(meeting.owner_id)
        and is_lead(first_deal_day.get(meeting.company_id), melbourne_day(meeting.starts_at))
    ]
