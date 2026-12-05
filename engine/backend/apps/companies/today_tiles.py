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
- **Since yesterday** (`since_yesterday`, choice 23) covers the time since the last working day
  began, Melbourne time: yesterday, and on a Sunday or a Monday since Friday (`since_window`).
  Public holidays aren't known (TBC). Four counts, each with the page it opens, each read on its
  own; a count of none is left out, and with none at all the part is null:
  - **new leads**: the Lead Finder's good leads found in the window, for everyone (leads have no
    owner), only with its Results tick. It counts the leads the Companies page lists (its
    `lead_only` hook: pass or Director review, not rejected or sent to HubSpot), so a project is
    never imported. Its link is the Results page from that day;
  - **deals that moved**: my open deals (HubSpot's closed flag, as on the Deals tab) whose stage
    began in the window, the newest 3 named;
  - **news on my companies**: the companies with big moves Core Signal saw in the window, of
    those Jump on this now shows (`moves_for_person`);
  - **pre-reads sent to me** in the window, by when they were sent, but the ones I sent.
- **Each new part fails on its own** (`on_its_own`): it is read inside a savepoint, so a failure
  leaves it out (empty or null), the rest of Today still shows, and the signed-in account stays
  loaded for the parts after it. The log line holds the part's name and the error's type only.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from urllib.parse import quote
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import note_store, today_store
from apps.companies.assistant_schemas import (
    PreReadState,
    SinceCount,
    SinceDeal,
    SinceDeals,
    TodayAttendee,
    TodayCompany,
    TodayContext,
    TodayContextDeal,
    TodayLastCall,
    TodaySince,
)
from apps.companies.facts import scrub
from apps.companies.schemas import MeetingFormState
from apps.companies.store import CompanyContext
from apps.companies.today_store import PeopleNames
from core.auth.features import feature_app
from core.company_leads import CompanyLeads
from core.coresignal.changes import MOST_ROWS, moves_for_person
from core.hubspot.meetings import Meeting
from core.hubspot.people import NO_NAME

log = logging.getLogger(__name__)

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
ATTENDEES_CAP: Final = 20  # the most names a meeting lists
NOTE_LINE_CHARS: Final = 140  # a call's note on one line (TBC at the look)
CUT: Final = "…"
RESULTS_TICK: Final = "lead_finder.results"  # the Lead Finder's Results tick
SINCE_DEALS_CAP: Final = 3  # the deals that moved, named
PRE_READS_READ: Final = 100  # the most pre-reads sent to me that Since yesterday reads
DAY_NAMES: Final = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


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


# --- Since yesterday (choice 23) -----------------------------------------------------------------


@dataclass(frozen=True)
class SinceWindow:
    """Since the last working day began, Melbourne time."""

    start: datetime  # 00:00 that day, Melbourne time
    day: date
    words: str  # "Since yesterday", or "Since Friday" on a Sunday or a Monday


def since_window(now: datetime) -> SinceWindow:
    """The last working day: yesterday from Tuesday to Saturday, Friday on a Sunday or a Monday.
    Public holidays aren't known (TBC)."""
    today = now.astimezone(MELBOURNE).date()
    back = {0: 3, 6: 2}.get(today.weekday(), 1)  # Monday: Friday; Sunday: Friday
    day = today - timedelta(days=back)
    words = "Since yesterday" if back == 1 else f"Since {DAY_NAMES[day.weekday()]}"
    return SinceWindow(start=datetime.combine(day, time(0), tzinfo=MELBOURNE), day=day, words=words)


@dataclass(frozen=True)
class Viewer:
    """Who is asking, read before any part (PLAN-V33 T4-1): the account, and the pages it may
    open. With sign-in off there is no account and every page is open."""

    user_id: uuid.UUID | None
    address: str | None  # the account's own address, only to find the pre-reads sent to it
    owner_id: str | None  # its HubSpot user
    results: bool  # the Lead Finder's Results tick
    companies: bool  # the Companies page
    deals: bool  # the Deals tab
    pre_reads: bool  # Today shows it the pre-reads sent to it (the Meetings tick)


def app_link(link: str | None) -> str | None:
    """A page of this app: a path, never another site (`//host` or `/\\host` too)."""
    if not link or not link.startswith("/") or link.startswith(("//", "/\\")):
        return None
    return link


def company_link(key: str, viewer: Viewer) -> str | None:
    return f"/companies/{quote(key, safe='')}" if viewer.companies else None


async def new_leads(
    session: AsyncSession,
    viewer: Viewer,
    leads: Sequence[CompanyLeads],
    window: SinceWindow,
    now: datetime,
) -> SinceCount | None:
    """The Lead Finder's good leads found in the window, only with its Results tick."""
    if not viewer.results:
        return None
    hook = next((hook for hook in leads if hook.app == feature_app(RESULTS_TICK)), None)
    if hook is None:
        return None
    count = await today_store.leads_found(session, hook, window.start, now)
    if not count:
        return None
    since = window.day.isoformat()
    return SinceCount(
        count=count,
        link=f"/results?result=pass&result=director_review&created_since={since}",
    )


async def deals_moved(
    session: AsyncSession, viewer: Viewer, *, everyone: bool, window: SinceWindow, now: datetime
) -> SinceDeals | None:
    """My open deals whose stage began in the window (everyone's with sign-in off)."""
    if viewer.owner_id is None and not everyone:
        return None
    moved, total = await today_store.deals_moved(
        session,
        owner_id=None if everyone else viewer.owner_id,
        since=window.start,
        until=now,
        limit=SINCE_DEALS_CAP,
    )
    if not total:
        return None
    link: str | None = None
    if viewer.deals:
        link = f"/deals/{quote(moved[0].id, safe='')}" if total == 1 else "/deals"
    elif total == 1:
        link = company_link(moved[0].company_key, viewer)
    return SinceDeals(
        count=total,
        deals=[
            SinceDeal(
                id=deal.id,
                name=deal.name,
                company=TodayCompany(key=deal.company_key, name=deal.company_name),
                stage=deal.stage,
                moved_at=deal.moved_at,
            )
            for deal in moved
        ],
        link=link,
    )


async def news(
    session: AsyncSession,
    viewer: Viewer,
    *,
    everyone: bool,
    leads: Sequence[CompanyLeads],
    window: SinceWindow,
) -> SinceCount | None:
    """The companies with big moves seen in the window, of those Jump on this now shows."""
    found = await moves_for_person(
        session,
        owner_id=viewer.owner_id,
        apps=[hook.app for hook in leads],
        since=window.start,
        everyone=everyone,
        limit=MOST_ROWS,
    )
    companies = {
        item.hubspot_id or f"{item.app}:{item.link or item.domain or item.id}": item
        for item in reversed(found)  # the newest wins
    }
    if not companies:
        return None
    link: str | None = None
    if len(companies) == 1:
        [item] = companies.values()
        link = company_link(item.hubspot_id, viewer) if item.hubspot_id else app_link(item.link)
    return SinceCount(count=len(companies), link=link)


async def pre_reads_to_me(
    session: AsyncSession,
    viewer: Viewer,
    *,
    leads: Sequence[CompanyLeads],
    window: SinceWindow,
    now: datetime,
) -> SinceCount | None:
    """The pre-reads sent to me in the window, but the ones I sent. One on a Lead Finder lead
    only when I may see the lead, as Today's list of them."""
    if not viewer.pre_reads or viewer.user_id is None or viewer.address is None:
        return None
    rows = await today_store.pre_reads_sent(
        session,
        to_me=today_store.sent_to_me(viewer.address, viewer.owner_id),
        not_by=viewer.user_id,
        leads=bool(leads),
        since=window.start,
        until=now,
        limit=PRE_READS_READ,
    )
    shown = [
        row
        for row in rows
        if not row.company_key.startswith("lead:")
        or await note_store.company_named(session, row.company_key, leads) is not None
    ]
    if not shown:
        return None
    link = f"/assistant/meetings/{shown[0].id}" if len(shown) == 1 else "/assistant/meetings"
    return SinceCount(count=len(shown), link=link)


async def since_yesterday(
    session: AsyncSession,
    viewer: Viewer,
    *,
    everyone: bool,
    leads: Sequence[CompanyLeads],
    now: datetime,
) -> TodaySince | None:
    """Since yesterday (see the module text). None: nothing to say."""
    window = since_window(now)
    found_leads = await on_its_own(
        session, "since_new_leads", lambda: new_leads(session, viewer, leads, window, now), None
    )
    moved = await on_its_own(
        session,
        "since_deals_moved",
        lambda: deals_moved(session, viewer, everyone=everyone, window=window, now=now),
        None,
    )
    in_the_news = await on_its_own(
        session,
        "since_news",
        lambda: news(session, viewer, everyone=everyone, leads=leads, window=window),
        None,
    )
    sent = await on_its_own(
        session,
        "since_pre_reads",
        lambda: pre_reads_to_me(session, viewer, leads=leads, window=window, now=now),
        None,
    )
    if found_leads is None and moved is None and in_the_news is None and sent is None:
        return None
    return TodaySince(
        start=window.start.astimezone(UTC),
        day=window.day,
        words=window.words,
        new_leads=found_leads,
        deals_moved=moved,
        news=in_the_news,
        pre_reads=sent,
    )
