"""The Meetings reads (PLAN-V17 T2-11): a rep's client meetings from HubSpot, each with where its
pre-read is; the counts for Home; one meeting with its pre-read; and a company's meetings. The
routes are in api_meetings.py.

- **From our copy,** through core's meeting reads (`core/hubspot/meetings.py`), injected as a
  `MeetingSource` so tests use made-up meetings. While HubSpot's meetings aren't read yet, the
  status says so.
- **Only client meetings:** one with no company, or with a company not in our copy, is left out.
  A cancelled one stays, with its outcome.
- **Whose** (PLAN-V18 T1-4): `all` (the default) is every client meeting, in time order. `mine`
  is the rep's own, by their HubSpot owner (`owner_of`): the ones they own or are on. `team` is
  the ones whose owner, or a Contour person on them, is in one of the rep's HubSpot teams
  (`teams_of`), the rep's own included. Each item says whether it is mine. With sign-in off
  nobody is signed in: All works, and My meetings and My team say why they are empty.
- **The search** is plain code: each word must start a word of the company's name, the title, or
  the date in words (Melbourne time). So "sample 26 nov", "thu" and "26/11" all work.
- **A pre-read's steps** (PLAN-V31 T2-2) come from its status and facts, as the website read them
  before (`form_stage`): reading HubSpot, writing the summaries, ready for you to check. While it
  drafts, its answer adds the usual time of a draft (`usual_seconds`, from the search log).
"""

import logging
import re
import uuid
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final, Protocol

from fastapi import FastAPI
from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.notes import MELBOURNE
from apps.companies.schemas import (
    FormFact,
    FormMeeting,
    FormRecipient,
    FormSummaries,
    FormSummary,
    HubSpotCopy,
    MeetingDetail,
    MeetingFormOut,
    MeetingFormState,
    MeetingGroup,
    MeetingItem,
    MeetingOwner,
    MeetingPage,
    MeetingsSyncOut,
    MeetingSummary,
    MeetingWhen,
    MeetingWho,
    NotesTab,
    NotesWait,
    TeamMember,
    TeamState,
    recipient_display_name,
)
from apps.companies.tables import CallNote, MeetingForm
from core.api.errors import Problem
from core.apps import AppSpec
from core.auth.features import feature_app, is_admin
from core.auth.models import User
from core.auth.sessions import AuthContext
from core.booked_meetings import BookingsAsk, booked_here, read_bookings
from core.config import Settings
from core.hubspot import activities, connection
from core.hubspot import meetings as hubspot_meetings
from core.hubspot import owners as hubspot_owners
from core.hubspot.meetings import Meeting, MeetingsStatus
from core.hubspot.models import HubSpotCompany, HubSpotOwner
from core.hubspot.owners import TeamsOf
from core.searches.usual import usual_seconds

log = logging.getLogger(__name__)

UPCOMING_DAYS: Final = 7  # Upcoming is the next 7 days
DRAFT_STEP: Final = "meetings:form"  # a draft's Claude request, in the search log
FORM_STEPS: Final = 3  # reading HubSpot, writing the summaries, ready for you to check
PAST_DAYS: Final = 30  # how far back Past looks (TBC)
COMPANY_UPCOMING: Final = 3  # a company's record shows its next three meetings
# ... and its last 20, as it does calls (PLAN-V40 T4-5). Only the record reads this: no AI
# request does, so a bigger number never makes a request longer.
COMPANY_PAST: Final = 20
CANCELLED: Final = frozenset({"canceled", "cancelled"})  # HubSpot writes "canceled"

# --- The words (PLAN-V15 "Words for errors") ---------------------------------------------------

NOT_READY = "Meetings can't be read from HubSpot yet."
STILL_WORKS = "You can still start a new pre-read."  # after any "not ready" sentence
NOT_LINKED = (
    "Your account isn't linked to a HubSpot owner yet, so My meetings is empty. All shows "
    "everyone's. An admin can link you in Admin, People."
)
NOT_LINKED_TEAM = (
    "Your account isn't linked to a HubSpot owner yet, so My team is empty. All shows "
    "everyone's. An admin can link you in Admin, People."
)
NO_TEAM = "You aren't in a HubSpot team yet, so My team is empty. All shows everyone's."
NO_TEAMS_IN_HUBSPOT = "HubSpot has no teams yet, so My team is empty. All shows everyone's."
NO_ACCOUNT = (
    "Nobody is signed in, so there are no meetings of your own to pick out. All shows everyone's."
)
SYNC_WAITING = f"{hubspot_meetings.WAITING_FOR_ACCESS} {STILL_WORKS}"
SYNC_FAILED_FIRST = (
    "HubSpot didn't answer, so no meetings could be read yet. Try Sync again in a minute."
)


def meeting_forms_off() -> Problem:
    return Problem(
        409,
        "Meetings are off",
        "Meetings and pre-reads are switched off. An admin can switch them on in Settings.",
        code="meeting_forms_off",
    )


def hubspot_not_connected() -> Problem:
    return Problem(
        503,
        "HubSpot isn't connected",
        f"{hubspot_meetings.NO_HUBSPOT} An admin can connect it on the HubSpot page in Admin.",
        code="hubspot_not_connected",
    )


def team_unavailable() -> Problem:
    return Problem(
        503,
        "Team list unavailable",
        "The team list couldn't be loaded right now. Try again in a moment.",
        code="team_unavailable",
    )


def meeting_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that meeting",
        "It may have moved or gone in HubSpot, or it isn't linked to a client company. Press "
        "Sync, then look for it again.",
        code="meeting_not_found",
    )


# --- The seam: core's meeting reads ------------------------------------------------------------


class Window(Protocol):
    async def __call__(
        self, session: AsyncSession, *, owner_id: str | None, days: int
    ) -> list[Meeting]: ...


class Between(Protocol):
    async def __call__(
        self,
        session: AsyncSession,
        windows: Sequence[tuple[datetime, datetime]] = (),
        *,
        owner_id: str | None = None,
        company_ids: Collection[str] | None = None,
        ids: Collection[str] = (),
    ) -> list[Meeting]: ...


class ForCompany(Protocol):
    async def __call__(self, session: AsyncSession, company_id: str) -> list[Meeting]: ...


class GetOne(Protocol):
    async def __call__(self, session: AsyncSession, meeting_id: str) -> Meeting | None: ...


class Status(Protocol):
    async def __call__(self, session: AsyncSession) -> MeetingsStatus: ...


class OwnerOf(Protocol):
    async def __call__(self, session: AsyncSession, user_id: uuid.UUID | None) -> str | None: ...


class RepOf(Protocol):
    async def __call__(self, session: AsyncSession, owner_id: str) -> tuple[str, str] | None: ...


class TeamsOfRead(Protocol):
    async def __call__(self, session: AsyncSession, owner_id: str | None) -> TeamsOf: ...


async def no_rep(session: AsyncSession, owner_id: str) -> tuple[str, str] | None:
    """No owner has a rep: a source that knows nobody (tests use it)."""
    return None


@dataclass(frozen=True)
class MeetingSource:
    """Core's meeting reads, the rep's HubSpot owner, the rep for an owner (their name and
    address: who gets "your pre-read is ready", and who is ticked when it is sent), and an
    owner's HubSpot teams (PLAN-V18), as Meetings uses them. A test gives made-up ones. It lives
    on `app.state.meeting_source`."""

    upcoming: Window = hubspot_meetings.upcoming
    past: Window = hubspot_meetings.past
    for_company: ForCompany = hubspot_meetings.for_company
    get: GetOne = hubspot_meetings.get
    status: Status = hubspot_meetings.status
    owner_of: OwnerOf = activities.owner_of
    rep_of_owner: RepOf = hubspot_owners.rep_of_owner  # the account linked to the owner
    teams_of: TeamsOfRead = hubspot_owners.teams_of  # an owner's teams and the owners in them
    between: Between = hubspot_meetings.between  # any days (PLAN-V41 T2-1, `meeting_range.py`)


# --- Groups and the search ------------------------------------------------------------------------

WEEKDAYS: Final = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
MONTHS: Final = (
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
)
WORD: Final = re.compile(r"[\w']+")
EDGES: Final = ".,;:!?()[]\"'"


def clock_words(moment: datetime, now: datetime) -> str:
    """A time as the page says it, in Melbourne time: "9:02 am" today, "9:02 am yesterday", or
    "9:02 am on 14 Nov"."""
    local, today = moment.astimezone(MELBOURNE), now.astimezone(MELBOURNE).date()
    words = f"{local.hour % 12 or 12}:{local.minute:02d} {'am' if local.hour < 12 else 'pm'}"
    if local.date() == today:
        return words
    if local.date() == today - timedelta(days=1):
        return f"{words} yesterday"
    return f"{words} on {local.day} {MONTHS[local.month - 1][:3].title()}"


def sync_problem(status: MeetingsStatus, now: datetime) -> str | None:
    """What went wrong with the newest read of HubSpot's meetings, in plain words, or None. The
    list stays as the last good read left it."""
    if status.last_read == "waiting":
        return SYNC_WAITING
    if status.last_read != "failed":
        return None
    if status.checked_at is None:
        return SYNC_FAILED_FIRST
    return (
        f"HubSpot didn't answer, so this list is from {clock_words(status.checked_at, now)}. "
        "Try Sync again in a minute."
    )


def group_of(starts_at: datetime, now: datetime) -> MeetingGroup:
    """An upcoming meeting's day, by the Melbourne date. The week ends on Sunday."""
    today = now.astimezone(MELBOURNE).date()
    day = starts_at.astimezone(MELBOURNE).date()
    if day <= today:
        return "today"
    if day == today + timedelta(days=1):
        return "tomorrow"
    sunday = today + timedelta(days=6 - today.weekday())
    return "this_week" if day <= sunday else "later"


def date_words(starts_at: datetime) -> list[str]:
    """The meeting's date as a person might type it, in Melbourne time: thursday, thu, 26, 26/11,
    nov, 2026-11-26 and so on."""
    local = starts_at.astimezone(MELBOURNE)
    weekday, month = WEEKDAYS[local.weekday()], MONTHS[local.month - 1]
    d, m, y = local.day, local.month, local.year
    return [
        weekday,
        weekday[:3],
        str(d),
        f"{d:02d}",
        month,
        month[:3],
        str(y),
        f"{d}/{m}",
        f"{d:02d}/{m:02d}",
        f"{d}/{m}/{y}",
        f"{d:02d}/{m:02d}/{y}",
        local.date().isoformat(),
    ]


def search_words(q: str | None) -> list[str]:
    """The words of a search, in lower case, without the marks around them."""
    found = (part.strip(EDGES).casefold() for part in (q or "").split())
    return [word for word in found if word]


def matches(meeting: Meeting, company_name: str, words: Sequence[str]) -> bool:
    """Every word starts a word of the company's name, the title, or the date in words."""
    if not words:
        return True
    tokens = WORD.findall(f"{company_name} {meeting.title}".casefold())
    tokens += date_words(meeting.starts_at)
    return all(any(token.startswith(word) for token in tokens) for word in words)


def cancelled(meeting: Meeting) -> bool:
    return (meeting.outcome or "").strip().casefold() in CANCELLED


# --- Reading -------------------------------------------------------------------------------------


async def my_owner(
    session: AsyncSession, auth: AuthContext | None, source: MeetingSource
) -> str | None:
    """The signed-in person's HubSpot owner, or None (sign-in off, or not linked yet)."""
    return await source.owner_of(session, auth.user.id) if auth is not None else None


async def company_names(session: AsyncSession, ids: Iterable[str | None]) -> dict[str, str]:
    wanted = {key for key in ids if key}
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotCompany.hubspot_id, HubSpotCompany.name).where(
            HubSpotCompany.hubspot_id.in_(wanted)
        )
    )
    return {key: name for key, name in rows.all()}


async def client_meetings(
    session: AsyncSession, meetings: Iterable[Meeting]
) -> list[tuple[Meeting, str]]:
    """The meetings linked to a company in our copy, each with the company's name."""
    found = [meeting for meeting in meetings if meeting.company_id]
    names = await company_names(session, (meeting.company_id for meeting in found))
    return [
        (meeting, names[meeting.company_id])
        for meeting in found
        if meeting.company_id is not None and meeting.company_id in names
    ]


def _form_state(
    form_id: uuid.UUID,
    status: str,
    sent_at: datetime | None,
    sent_to: list[object] | None,
) -> MeetingFormState:
    recipients = [
        FormRecipient.model_validate(item) for item in (sent_to or []) if isinstance(item, dict)
    ]
    return MeetingFormState(
        id=form_id,
        status=status,
        sent_at=sent_at,
        sent_count=len(recipients),
        sent_names=[recipient_display_name(r) for r in recipients[:2]],
    )


async def forms_of(
    session: AsyncSession, meeting_ids: Sequence[str]
) -> dict[str, MeetingFormState]:
    if not meeting_ids:
        return {}
    rows = await session.execute(
        select(
            MeetingForm.meeting_id,
            MeetingForm.id,
            MeetingForm.status,
            MeetingForm.sent_at,
            MeetingForm.sent_to,
        ).where(MeetingForm.meeting_id.in_(meeting_ids))
    )
    return {
        meeting_id: _form_state(form_id, status, sent_at, sent_to)
        for meeting_id, form_id, status, sent_at, sent_to in rows.all()
        if meeting_id is not None
    }


# A call note's states with something in HubSpot, and the ones Call logs keeps in "Needs a look".
IN_HUBSPOT: Final = ("logged", "partial")
NEEDS_A_LOOK: Final = ("failed", "uncertain")


@dataclass(frozen=True)
class NotesOn:
    """The call notes linked to one meeting (Log meeting)."""

    sent: bool = False  # one is in HubSpot, or a part of it
    # Who has one that isn't (None: nobody was signed in), and the tab of their Call logs it is in.
    waiting: frozenset[tuple[uuid.UUID | None, NotesTab]] = frozenset()

    def wait(self, user_id: uuid.UUID | None) -> NotesWait | None:
        """Where they wait while HubSpot has nothing of them: a tab of this person's own Call logs,
        or a teammate's. None: nothing of them waits."""
        if self.sent or not self.waiting:
            return None
        mine = {tab for writer, tab in self.waiting if writer == user_id}
        if not mine:
            return "teammate"
        return "to_confirm" if "to_confirm" in mine else "needs_look"


def all_notes(found: Iterable[NotesOn]) -> NotesOn:
    """The notes of one meeting that HubSpot has more than once, together."""
    every = list(found)
    return NotesOn(
        sent=any(notes.sent for notes in every),
        waiting=frozenset().union(*(notes.waiting for notes in every)),
    )


NO_NOTES: Final = NotesOn()


async def notes_on(session: AsyncSession, meeting_ids: Collection[str]) -> dict[str, NotesOn]:
    """The notes of each of these meetings that has any, in one read."""
    if not meeting_ids:
        return {}
    rows = await session.execute(
        select(CallNote.meeting_id, CallNote.made_by, CallNote.status)
        .where(CallNote.meeting_id.in_(meeting_ids))
        .distinct()
    )
    found: dict[str, NotesOn] = {}
    for meeting_id, made_by, status in rows:
        if meeting_id is None:  # the query never gives one
            continue
        tab: NotesTab = "needs_look" if status in NEEDS_A_LOOK else "to_confirm"
        one = (
            NotesOn(sent=True)
            if status in IN_HUBSPOT
            else NotesOn(waiting=frozenset({(made_by, tab)}))
        )
        found[meeting_id] = all_notes([found.get(meeting_id, NO_NOTES), one])
    return found


@dataclass(frozen=True)
class Row:
    meeting: Meeting
    company_name: str
    group: MeetingGroup | None
    typed: MeetingFormState | None = None  # a typed meeting's own pre-read


async def owner_names(session: AsyncSession, owner_ids: Iterable[str]) -> dict[str, str]:
    """Each HubSpot owner's name, from our copy, in one read."""
    wanted = {owner_id for owner_id in owner_ids if owner_id}
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotOwner.owner_id, HubSpotOwner.name).where(HubSpotOwner.owner_id.in_(wanted))
    )
    return {owner_id: name for owner_id, name in rows.all() if name}


def is_on(meeting: Meeting, owner: str) -> bool:
    """This HubSpot owner owns the meeting, or is on it as a Contour person."""
    return meeting.owner_id == owner or owner in meeting.attendee_owner_ids


def is_mine(meeting: Meeting, me: str | None) -> bool:
    """I own the meeting, or I am on it as a Contour person."""
    return me is not None and is_on(meeting, me)


async def owners_of(session: AsyncSession, meetings: Sequence[Meeting]) -> list[MeetingOwner]:
    """The people who own one of these meetings, by name, for the Owner filter. An owner our copy
    of HubSpot has no name for is left out: the filter couldn't say who they are."""
    names = await owner_names(session, (meeting.owner_id or "" for meeting in meetings))
    return sorted(
        (MeetingOwner(id=owner_id, name=name) for owner_id, name in names.items()),
        key=lambda owner: owner.name.lower(),
    )


async def items_of(
    session: AsyncSession,
    rows: Sequence[Row],
    *,
    me: str | None = None,
    user_id: uuid.UUID | None = None,
) -> list[MeetingItem]:
    """The rows as the list sends them. `me`: the asking rep's HubSpot owner, for `mine`.
    `user_id`: theirs in Contour HQ, for whose notes wait."""
    ids = [row.meeting.id for row in rows if row.typed is None]
    forms = await forms_of(session, ids)
    noted = await notes_on(session, ids)
    owners = await owner_names(session, (row.meeting.owner_id or "" for row in rows))
    return [
        MeetingItem(
            meeting=row.meeting,
            company_name=row.company_name,
            owner_name=owners.get(row.meeting.owner_id or ""),
            group=row.group,
            form=row.typed or forms.get(row.meeting.id),
            notes_logged=row.typed is None and row.meeting.id in noted,
            notes_wait=noted.get(row.meeting.id, NO_NOTES).wait(user_id)
            if row.typed is None
            else None,
            typed=row.typed is not None,
            mine=row.typed is not None or is_mine(row.meeting, me),
        )
        for row in rows
    ]


async def mark_booked_here(
    session: AsyncSession, specs: Sequence[AppSpec], items: Sequence[MeetingItem]
) -> None:
    """Sets `booked_here` on the meetings that were booked in Contour HQ's Calendar (PLAN-V35
    T6-7), and `answered` on the ones whose "How did it go?" was answered there (PLAN-V41 T3-9).
    Calendar answers through the core's hooks (`core/booked_meetings.py`), so Companies never
    imports it. With Calendar not loaded, or failing, no meeting is marked."""
    ids = [item.meeting.id for item in items if not item.typed and item.meeting.id]
    found = await booked_here(session, specs, ids)
    bookings = await read_bookings(session, specs, BookingsAsk(meeting_ids=found))
    answered = {row.hubspot_meeting_id for row in bookings if row.follow_up == "done"}
    for item in items:
        item.booked_here = not item.typed and item.meeting.id in found
        item.answered = item.booked_here and item.meeting.id in answered


@dataclass(frozen=True)
class Entry:
    """One meeting a list may show: from HubSpot, or typed in for "New pre-read"."""

    meeting: Meeting
    company_name: str
    typed: MeetingFormState | None = None


async def typed_meetings(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    upcoming: bool,
    now: datetime,
    days: int = UPCOMING_DAYS,
) -> list[Entry]:
    """My own pre-reads for meetings typed in ("New pre-read"), in the same window as the list:
    the next 7 days, or the last 30, by when the meeting starts. `days`: how far ahead, for
    Today, which also says my next meeting (PLAN-V41 T1-4). With sign-in off: the ones nobody
    signed in made. Each is shown as a meeting with no HubSpot id."""
    window = (
        (now, now + timedelta(days=days)) if upcoming else (now - timedelta(days=PAST_DAYS), now)
    )
    maker = (
        MeetingForm.made_by == auth.user.id if auth is not None else MeetingForm.made_by.is_(None)
    )
    forms = await session.scalars(
        select(MeetingForm).where(
            MeetingForm.meeting_id.is_(None),
            maker,
            MeetingForm.starts_at >= window[0],
            MeetingForm.starts_at < window[1],
        )
    )
    return [
        Entry(
            meeting=Meeting(
                id="",
                company_id=form.company_key,
                title=form.title,
                starts_at=form.starts_at,
                ends_at=form.ends_at,
                where=form.where,  # the table's check keeps it to the list
            ),
            company_name=form.company_name,
            typed=_form_state(form.id, form.status, form.sent_at, form.sent_to),
        )
        for form in forms
    ]


# --- For any days (PLAN-V41 T2-1, `meeting_range.py`) --------------------------------------------


@dataclass(frozen=True)
class ShortForm:
    """A pre-read without its text: which meeting it is for, and where it stands."""

    id: uuid.UUID
    meeting_id: str | None  # None: typed by hand, or for a booking HubSpot doesn't have
    company_key: str
    company_name: str
    title: str
    starts_at: datetime
    ends_at: datetime | None
    where: str
    status: str
    sent_at: datetime | None


async def _short_forms(session: AsyncSession, wanted: ColumnElement[bool]) -> list[ShortForm]:
    rows = await session.execute(
        select(
            MeetingForm.id,
            MeetingForm.meeting_id,
            MeetingForm.company_key,
            MeetingForm.company_name,
            MeetingForm.title,
            MeetingForm.starts_at,
            MeetingForm.ends_at,
            MeetingForm.where,
            MeetingForm.status,
            MeetingForm.sent_at,
        )
        .where(wanted)
        .order_by(MeetingForm.starts_at, MeetingForm.id)
    )
    return [ShortForm(**row) for row in rows.mappings()]


async def typed_between(
    session: AsyncSession,
    maker: uuid.UUID | None,
    windows: Sequence[tuple[datetime, datetime]],
) -> list[ShortForm]:
    """One person's own pre-reads with no HubSpot meeting, for a meeting that starts in one of
    the `windows`. With nobody signed in (None): the ones nobody signed in made."""
    if not windows:
        return []
    return await _short_forms(
        session,
        and_(
            MeetingForm.meeting_id.is_(None),
            MeetingForm.made_by == maker if maker is not None else MeetingForm.made_by.is_(None),
            or_(
                *(
                    and_(MeetingForm.starts_at >= start, MeetingForm.starts_at < end)
                    for start, end in windows
                )
            ),
        ),
    )


async def forms_for(
    session: AsyncSession, meeting_ids: Collection[str], form_ids: Collection[uuid.UUID]
) -> list[ShortForm]:
    """The pre-reads of these HubSpot meetings, and the ones with these ids."""
    wanted: list[ColumnElement[bool]] = []
    if meeting_ids:
        wanted.append(MeetingForm.meeting_id.in_(list(meeting_ids)))
    if form_ids:
        wanted.append(MeetingForm.id.in_(list(form_ids)))
    return await _short_forms(session, or_(*wanted)) if wanted else []


@dataclass(frozen=True)
class Person:
    """An account, as a meeting needs it: its name, and its HubSpot owner."""

    name: str
    owner_id: str | None


async def people_by_id(
    session: AsyncSession, user_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, Person]:
    """These accounts, for whose meeting a booking is."""
    if not user_ids:
        return {}
    rows = await session.execute(
        select(User.id, User.name, User.hubspot_owner_id).where(User.id.in_(list(user_ids)))
    )
    return {user_id: Person(name, owner_id) for user_id, name, owner_id in rows.all()}


def team_state_of(me: str | None, teams: TeamsOf) -> TeamState:
    """Whether My team can pick anything out: HubSpot has no teams, my account has no HubSpot
    owner (or nobody is signed in), I'm in no team, or ready."""
    if not teams.any_team:
        return "none_in_hubspot"
    if me is None:
        return "not_linked"
    return "ready" if teams.names else "no_team"


def why_empty(
    who: MeetingWho, auth: AuthContext | None, me: str | None, team: TeamState
) -> str | None:
    """Why My meetings or My team can't pick anything out, in plain words. None when it can,
    and always for All."""
    if who == "all":
        return None
    if auth is None:
        return NO_ACCOUNT
    if who == "mine":
        return NOT_LINKED if me is None else None
    return {
        "none_in_hubspot": NO_TEAMS_IN_HUBSPOT,
        "not_linked": NOT_LINKED_TEAM,
        "no_team": NO_TEAM,
        "ready": None,
    }[team]


def picked(meeting: Meeting, who: MeetingWho, me: str | None, team: frozenset[str]) -> bool:
    """Whether the filter shows this meeting: every one for All, mine for My meetings, and for
    My team one whose owner, or a Contour person on it, is in one of my teams."""
    if who == "all":
        return True
    if who == "mine":
        return is_mine(meeting, me)
    people = {meeting.owner_id, *meeting.attendee_owner_ids}
    return not team.isdisjoint(people)


async def list_meetings(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    source: MeetingSource,
    when: MeetingWhen,
    who: MeetingWho,
    q: str | None,
    limit: int,
    offset: int,
    now: datetime,
    owner: str | None = None,
) -> MeetingPage:
    """A page of client meetings: upcoming (the next 7 days, soonest first, grouped by day) or
    past (newest first), always in time order. Everyone's, mine, or my HubSpot team's (`who`).
    `owner` narrows that to the meetings one HubSpot owner owns or is on, signed in or not (the
    Owner filter), and `owners` names the people who own a meeting in the window, before `owner`
    and `q` narrow it. My own typed pre-reads join them, even while HubSpot's meetings aren't
    read; they are mine, so an `owner` other than me leaves them out."""
    status = await source.status(session)
    upcoming = when == "upcoming"
    me = await my_owner(session, auth, source)
    teams = await source.teams_of(session, me)
    team = team_state_of(me, teams)
    sentence: str | None = None
    entries: list[Entry] = []
    owners: list[MeetingOwner] = []
    if status.state != "ready":
        sentence = f"{status.sentence or NOT_READY} {STILL_WORKS}"
    else:
        sentence = why_empty(who, auth, me, team)
        if sentence is None:
            read = source.upcoming if upcoming else source.past
            found = await read(
                session, owner_id=None, days=UPCOMING_DAYS if upcoming else PAST_DAYS
            )
            shown = [meeting for meeting in found if picked(meeting, who, me, teams.members)]
            linked = await client_meetings(session, shown)
            # The choices come before `owner` narrows the list, so picking one never empties them.
            owners = await owners_of(session, [meeting for meeting, _ in linked])
            if owner is not None:
                linked = [(meeting, name) for meeting, name in linked if is_on(meeting, owner)]
            entries += [Entry(meeting, name) for meeting, name in linked]
    if owner is None or owner == me:
        entries += await typed_meetings(session, auth, upcoming=upcoming, now=now)
    words = search_words(q)
    entries = [entry for entry in entries if matches(entry.meeting, entry.company_name, words)]
    # Time order only (no "mine first"): soonest first, or newest first for past meetings.
    entries.sort(key=lambda entry: entry.meeting.starts_at, reverse=not upcoming)
    rows = [
        Row(
            entry.meeting,
            entry.company_name,
            group_of(entry.meeting.starts_at, now) if upcoming else None,
            entry.typed,
        )
        for entry in entries[offset : offset + limit]
    ]
    return MeetingPage(
        items=await items_of(session, rows, me=me, user_id=auth.user.id if auth else None),
        total=len(entries),
        meetings_state=status.state,
        sentence=sentence,
        who=who,
        linked=me is not None,
        team_state=team,
        team_names=list(teams.names),
        owners=owners,
        checked_at=status.checked_at,
        syncing=status.syncing,
        sync_problem=sync_problem(status, now),
    )


async def list_team(session: AsyncSession, auth: AuthContext | None) -> list[TeamMember]:
    """Active HubSpot owners ordered by name, marked with Contour account status (PLAN-V19 T1-7).

    Never returns email addresses. Raises 503 `team_unavailable` if the database read fails.
    """
    try:
        active = await hubspot_owners.active_owners(session, limit=hubspot_owners.OWNERS_CAP)
        user_rows = await session.execute(
            select(
                User.id,
                User.hubspot_owner_id,
                User.role,
                User.features,
                User.apps,
            ).where(User.active.is_(True), User.hubspot_owner_id.is_not(None))
        )
        my_owner = (
            await hubspot_owners.owner_id_of(session, auth.user.id) if auth is not None else None
        )
    except Exception as error:
        log.warning("team_list_failed", extra={"error": type(error).__name__})
        raise team_unavailable() from None

    linked_owners: set[str] = set()
    for _, owner_id, role, features, apps in user_rows.all():
        if owner_id is None:
            continue
        has_co = any(feature_app(f) == "companies" for f in (features or []))
        if is_admin(role) or has_co or "companies" in (apps or []):
            linked_owners.add(owner_id)

    me_id = my_owner.strip() if my_owner else None
    return [
        TeamMember(
            owner_id=owner.id,
            name=owner.name,
            has_account=owner.id in linked_owners,
            is_me=me_id is not None and owner.id == me_id,
        )
        for owner in active
    ]


async def sync_now(app: FastAPI) -> MeetingsSyncOut:
    """Sync on Meetings (PLAN-V18 T1-5): core reads HubSpot's meetings in the background, and
    this answers at once. 503 `hubspot_not_connected` when HubSpot isn't set up. A HubSpot
    failure doesn't fail this: the list's `sync_problem` says it."""
    try:
        answer = await connection.sync_meetings_now(app)
    except LookupError:
        raise hubspot_not_connected() from None
    return MeetingsSyncOut(state=answer.state, checked_at=answer.checked_at)


async def summary(
    session: AsyncSession, auth: AuthContext | None, *, source: MeetingSource, now: datetime
) -> MeetingSummary:
    """For Home: my upcoming meetings (the next 7 days) that need a pre-read (none, or one that
    failed), and those whose draft waits for me, my typed ones too. A cancelled meeting needs
    none."""
    states: list[str | None] = []
    if (await source.status(session)).state == "ready":
        owner = await my_owner(session, auth, source)
        if auth is None or owner is not None:
            found = await client_meetings(
                session, await source.upcoming(session, owner_id=owner, days=UPCOMING_DAYS)
            )
            meetings = [meeting for meeting, _ in found if not cancelled(meeting)]
            forms = await forms_of(session, [meeting.id for meeting in meetings])
            states += [forms[m.id].status if m.id in forms else None for m in meetings]
    typed = await typed_meetings(session, auth, upcoming=True, now=now)
    states += [entry.typed.status for entry in typed if entry.typed is not None]
    return MeetingSummary(
        need_pre_read=sum(state in (None, "failed") for state in states),
        draft_ready=sum(state == "draft" for state in states),
    )


async def meeting_detail(
    session: AsyncSession, meeting_id: str, *, source: MeetingSource
) -> MeetingDetail:
    """One client meeting, with its pre-read if it has one (404 otherwise)."""
    meeting = await source.get(session, meeting_id)
    found = await client_meetings(session, [meeting] if meeting is not None else [])
    if not found:
        raise meeting_not_found()
    meeting, company_name = found[0]
    form = await session.scalar(select(MeetingForm).where(MeetingForm.meeting_id == meeting.id))
    return MeetingDetail(
        meeting=meeting,
        company_name=company_name,
        form=await form_out(session, form) if form is not None else None,
    )


def in_meetings(starts_at: datetime, now: datetime) -> bool:
    """True when the Meetings page lists a meeting that starts then: in the next 7 days
    (Upcoming) or the last 30 (Past), the same windows `meeting_list` reads."""
    return now - timedelta(days=PAST_DAYS) <= starts_at < now + timedelta(days=UPCOMING_DAYS)


@dataclass(frozen=True)
class CompanyMeetings:
    """A company's meetings for its record, and whether it has older ones than these."""

    items: list[MeetingItem] = field(default_factory=list)
    more_past: bool = False


async def company_meetings(
    session: AsyncSession,
    key: str,
    *,
    source: MeetingSource,
    settings: Settings,
    now: datetime,
    me: str | None = None,
    user_id: uuid.UUID | None = None,
) -> CompanyMeetings:
    """A company's next three meetings, soonest first, then its last 20, newest first, each
    saying whether the Meetings page lists it (`in_meetings`). `more_past`: it has older past
    meetings in our copy than those 20. Empty while meetings are off or not read yet, and for a
    company not in HubSpot. `me`: the asking rep's HubSpot owner, for each item's `mine`.
    `user_id`: theirs in Contour HQ, for whose notes wait."""
    if not settings.meeting_forms_enabled or key.startswith("lead:"):
        return CompanyMeetings()
    if (await source.status(session)).state != "ready":
        return CompanyMeetings()
    names = await company_names(session, [key])
    if key not in names:
        return CompanyMeetings()
    found = await source.for_company(session, key)
    ahead = sorted((m for m in found if m.starts_at >= now), key=lambda m: m.starts_at)
    behind = sorted((m for m in found if m.starts_at < now), key=lambda m: m.starts_at)
    rows = [Row(m, names[key], group_of(m.starts_at, now)) for m in ahead[:COMPANY_UPCOMING]]
    rows += [Row(m, names[key], None) for m in reversed(behind[-COMPANY_PAST:])]
    items = await items_of(session, rows, me=me, user_id=user_id)
    for item in items:
        item.in_meetings = in_meetings(item.meeting.starts_at, now)
    return CompanyMeetings(items=items, more_past=len(behind) > COMPANY_PAST)


# --- A pre-read, as the routes send it ---------------------------------------------------------

EMPTY_SUMMARY: Final = FormSummary(text="", by="ai", sources=[])


def _summary(summaries: dict[str, object], name: str) -> FormSummary:
    found = summaries.get(name)
    return FormSummary.model_validate(found) if isinstance(found, dict) else EMPTY_SUMMARY


def form_stage(status: str, *, has_facts: bool) -> int:
    """How many of a pre-read's 3 steps are done (PLAN-V31 T2-2): drafting with no facts yet,
    HubSpot is being read (0); with its facts, the summaries are being written (1); a draft, or
    sent, all 3. A failed draft stops at the step it reached."""
    if status in ("drafting", "failed"):
        return 1 if has_facts else 0
    return FORM_STEPS


async def form_out(session: AsyncSession, form: MeetingForm) -> MeetingFormOut:
    sender = await session.get(User, form.sent_by) if form.sent_by is not None else None
    summaries = form.summaries if isinstance(form.summaries, dict) else {}
    drafting = form.status == "drafting"
    return MeetingFormOut(
        id=form.id,
        meeting=FormMeeting(
            meeting_id=form.meeting_id,
            company_key=form.company_key,
            company_name=form.company_name,
            title=form.title,
            starts_at=form.starts_at,
            ends_at=form.ends_at,
            where=form.where,  # the table's check keeps it to the list
        ),
        status=form.status,
        facts=[FormFact.model_validate(fact) for fact in form.facts if isinstance(fact, dict)],
        summaries=FormSummaries(
            what_they_do=_summary(summaries, "what_they_do"),
            what_we_know=_summary(summaries, "what_we_know"),
            talks_so_far=_summary(summaries, "talks_so_far"),
        ),
        next_step=form.next_step,
        going=form.going,
        sent_to=[FormRecipient.model_validate(to) for to in form.sent_to if isinstance(to, dict)],
        sent_at=form.sent_at,
        sent_by=sender.name if sender is not None else None,
        hubspot_copy=(
            HubSpotCopy(state=form.hubspot_copy, sentence=form.hubspot_copy_sentence)
            if form.hubspot_copy is not None
            else None
        ),
        cost_usd=form.cost_usd,
        error=form.error,
        stage=form_stage(form.status, has_facts=bool(form.facts)),
        usual_seconds=await usual_seconds(session, DRAFT_STEP) if drafting else None,
    )
