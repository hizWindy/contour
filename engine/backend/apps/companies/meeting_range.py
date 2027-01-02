"""Client meetings for any days, each one once, with its one step (PLAN-V41 T2-1, choices 11 to 14
and 17). The route is in `api_meetings.py`, and the step's rules are in `meeting_step.py`.

Calendar's three looks, the line at the top and the week's summary all read this, so they always
agree. No AI, and no wait for HubSpot or Outlook: our own tables only.

- **Where they come from** (choice 12): our copy of HubSpot, the bookings made in Contour HQ, and
  the asking person's own pre-reads typed by hand. Calendar gives its bookings through the core's
  hook (`core/booked_meetings.py`), so Companies never imports it.
- **One meeting, one row** (choice 13, `join`). A booking and its HubSpot meeting are one. Without
  that link, the same start and the same title are one meeting when the company is the same too
  (or, when one of them names none, when the person who booked it is on the other). That joins a
  booking with the copy HubSpot made of it from Outlook, and a typed pre-read with its meeting. A
  cancelled meeting booked again for the same time stays apart from the new one. Everyone's are
  joined, and only then is it decided whose each one is: so My meetings, My team and All show the
  same row for the same meeting, with the same step.
- **Which one is believed.** A booking says its own title, time and place: that is what the invite
  says. When someone moved the meeting in HubSpot itself (HubSpot had the booking as it stands, and
  starts it at another time), HubSpot is newer and wins. A "How did it go?" skipped for the old time
  then says nothing about the new one.
- **Only client meetings.** A HubSpot meeting with no company in our copy is left out, as on
  Meetings. A booking with no company shows to the person who booked it, and to nobody else.
- **What nobody sees:** an email address or a phone number. A link in the place is left out. The
  link that joins an online meeting shows only to the person who booked it.
- **The line at the top** is always about the asking person and now, from the same rows.
"""

import uuid
from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import meeting_store
from apps.companies.meeting_form import GOOGLE_MEET, ZOOM
from apps.companies.meeting_step import (
    FOLLOW_UP_FOR,
    StepFacts,
    button_of,
    follow_up_of,
    is_cancelled,
    is_final,
    step_of,
)
from apps.companies.meeting_store import (
    NO_NOTES,
    MeetingSource,
    NotesOn,
    Person,
    ShortForm,
    all_notes,
)
from apps.companies.schemas import (
    MeetingButton,
    MeetingPlatform,
    MeetingPreRead,
    MeetingRange,
    MeetingRangeItem,
    MeetingTopLine,
    MeetingWho,
    NotesWait,
    TeamState,
)
from apps.companies.today_store import PeopleNames, people_names
from apps.companies.today_tiles import shown_name
from core.apps import AppSpec
from core.auth.sessions import AuthContext
from core.booked_meetings import BookingRow, BookingsAsk, read_bookings
from core.config import Settings
from core.hubspot import meetings as hubspot_meetings
from core.hubspot.meetings import LINK, VIDEO, Meeting, MeetingsStatus, MeetingWhere
from core.person_zone import zone_for
from core.scrub import scrub

MOST_DAYS: Final = 42
WEEK_DAYS: Final = 7
# How far ahead the line at the top looks for my next meeting. HubSpot's copy ends after 60 days;
# a booking can be later.
NEXT_WITHIN: Final = timedelta(days=366)
MINUTE: Final = timedelta(minutes=1)
# A meeting that ended in the last 7 days can have started a day before them.
STARTED_BEFORE: Final = FOLLOW_UP_FOR + timedelta(days=1)
# HubSpot starts it this far from its booking: someone moved it there. As in Calendar's follow-up.
MOVED_BY: Final = MINUTE
MOST_PEOPLE: Final = 3  # names on a row
PLACE_CHARS: Final = 200
OFFICES: Final = frozenset({"their_office", "our_office"})
# With more than one pre-read for a meeting, the one that is furthest.
FURTHEST: Final = {"sent": 0, "draft": 1, "drafting": 2, "failed": 3}
PLATFORMS: Final[dict[str, MeetingPlatform]] = {"teams": "teams", "zoom": "zoom", "meet": "meet"}
WHERE: Final[dict[str, MeetingWhere]] = {"online": "online", "in_person": "in_person"}

# --- The words -----------------------------------------------------------------------------------

STILL_SHOW = "The ones booked or typed in here still show."  # after any "not ready" sentence
NOT_LINKED = (
    "Your account isn't linked to a HubSpot owner yet, so this shows only the meetings you booked "
    "or typed in here. An admin can link you in Admin, People."
)

type Window = tuple[datetime, datetime]


@dataclass(frozen=True)
class Asking:
    """Who asks."""

    user_id: uuid.UUID | None = None  # None: nobody is signed in
    name: str | None = None
    owner_id: str | None = None  # their HubSpot owner
    team: frozenset[str] = frozenset()  # the owners in their HubSpot teams


# --- One meeting, from up to three places --------------------------------------------------------


@dataclass(eq=False)
class ClientMeeting:
    """One client meeting, joined."""

    copies: list[Meeting] = field(default_factory=list)  # in HubSpot: the booking's own first
    booking: BookingRow | None = None
    booker: Person | None = None
    forms: list[ShortForm] = field(default_factory=list)  # the asking person's own, typed by hand
    # Once `settle` has run:
    company_key: str | None = None  # None: no company we have a name for
    company_name: str | None = None
    company_here: bool = False  # the company is in our copy of HubSpot
    meeting_id: str | None = None  # HubSpot's meeting, while our copy has it as a client's

    @property
    def moved_there(self) -> bool:
        """Someone moved it in HubSpot itself."""
        booking = self.booking
        if booking is None or not booking.hubspot_done or not self.copies:
            return False
        copy = self.copies[0]
        away = abs(copy.starts_at - booking.starts_at)
        return copy.id == booking.hubspot_meeting_id and away >= MOVED_BY

    @property
    def says(self) -> BookingRow | Meeting | ShortForm:
        """Where its title, times and place come from."""
        if self.booking is not None and not self.moved_there:
            return self.booking
        return self.copies[0] if self.copies else self.forms[0]

    @property
    def by_hand(self) -> bool:
        """A pre-read typed by hand, and nothing else: no HubSpot meeting and no booking."""
        return self.booking is None and not self.copies

    @property
    def cancelled(self) -> bool:
        if self.booking is not None and self.booking.what == "cancelled":
            return True
        return bool(self.copies) and is_cancelled(self.copies[0].outcome)

    @property
    def company_ids(self) -> list[str]:
        """The companies it names, known to us or not. HubSpot can have a booking's meeting under
        another one first."""
        named = [copy.company_id for copy in self.copies]
        named += [self.booking.company_id] if self.booking is not None else []
        named += [form.company_key for form in self.forms]
        return [key for key in named if key]

    @property
    def company_id(self) -> str | None:
        """The one it goes by."""
        return next(iter(self.company_ids), None)

    @property
    def key(self) -> str:
        if self.booking is not None:
            return f"booking:{self.booking.id}"
        return f"meeting:{self.copies[0].id}" if self.copies else f"form:{self.forms[0].id}"

    def settle(self, names: Mapping[str, str]) -> None:
        """Its company, by the name in our copy, else the one kept with the booking or the typed
        pre-read. And its HubSpot meeting: one with no company in our copy can't have a pre-read
        or a log of its own, as on Meetings."""
        named: list[tuple[str | None, str | None]] = [(c.company_id, None) for c in self.copies]
        if self.booking is not None:
            named.append((self.booking.company_id, self.booking.company_name))
        named += [(form.company_key, form.company_name) for form in self.forms]
        for key, kept in named:
            name = (names.get(key) or kept) if key else None
            if name:
                self.company_key, self.company_name = key, name
                self.company_here = key in names
                break
        self.meeting_id = next((c.id for c in self.copies if (c.company_id or "") in names), None)

    def booked_by(self, user_id: uuid.UUID | None) -> bool:
        return user_id is not None and self.booking is not None and self.booking.user_id == user_id

    def is_mine(self, asking: Asking) -> bool:
        """I booked it, I own it or am on it in HubSpot, or I typed its pre-read."""
        if self.forms or self.booked_by(asking.user_id):
            return True
        return any(meeting_store.is_mine(copy, asking.owner_id) for copy in self.copies)

    def is_for(self, who: MeetingWho, asking: Asking) -> bool:
        """Whether My meetings, My team or All shows it."""
        if self.company_key is None and not self.booked_by(asking.user_id):
            return False  # not a client's, as far as anyone else can tell
        if who == "all" or (who == "team" and not asking.team):
            return who == "all"  # with no team there is nothing to pick out
        if self.is_mine(asking):
            return True
        people = {owner for c in self.copies for owner in (c.owner_id, *c.attendee_owner_ids)}
        people.add(self.booker.owner_id if self.booker is not None else None)
        return who == "team" and not asking.team.isdisjoint(people)


# --- Joining (pure code) -------------------------------------------------------------------------


def words_of(text: str) -> str:
    """One line with no email address and no phone number."""
    return " ".join(scrub(text).split())


def _minute(moment: datetime) -> datetime:
    return moment.replace(second=0, microsecond=0)


def _look(one: BookingRow | Meeting | ShortForm) -> tuple[datetime, str]:
    """What two records of the same meeting share: its start, to the minute, and its title."""
    return _minute(one.starts_at), words_of(one.title).casefold()


def _fits(item: ClientMeeting, company: str | None, owner: str | None = None) -> bool:
    """Whether two that look the same are one meeting: with the same company, or, when one of them
    names none, with the person who booked it (`owner`) on the other."""
    theirs = item.company_id
    if theirs is not None and company is not None:
        return theirs == company
    return any(meeting_store.is_mine(copy, owner) for copy in item.copies)


def join(
    meetings: Sequence[Meeting],
    bookings: Sequence[BookingRow],
    typed: Sequence[ShortForm],
    people: Mapping[uuid.UUID, Person],
) -> list[ClientMeeting]:
    """Each meeting once (see the module text)."""
    found: list[ClientMeeting] = []
    looks: defaultdict[tuple[datetime, str], list[ClientMeeting]] = defaultdict(list)

    def add(item: ClientMeeting) -> None:
        found.append(item)
        looks[_look(item.says)].append(item)

    def booker_of(booking: BookingRow) -> Person | None:
        return people.get(booking.user_id) if booking.user_id is not None else None

    # A booking and its own HubSpot meeting.
    linked = {row.hubspot_meeting_id: row for row in bookings if row.hubspot_meeting_id}
    alone: list[Meeting] = []
    joined: set[uuid.UUID] = set()
    for meeting in meetings:
        booking = linked.get(meeting.id)
        if booking is None:
            alone.append(meeting)
            continue
        joined.add(booking.id)
        add(ClientMeeting([meeting], booking, booker_of(booking)))

    # HubSpot's other meetings. One that looks like another is the same meeting, kept there twice.
    for meeting in alone:
        gone = is_cancelled(meeting.outcome)
        alike = (
            item
            for item in looks[_look(meeting)]
            if item.cancelled == gone and _fits(item, meeting.company_id)
        )
        twin = next(alike, None)
        if twin is None:
            add(ClientMeeting([meeting]))
        else:
            twin.copies.append(meeting)

    # The other bookings. The cancelled ones go first, so each takes the meeting that was cancelled.
    loose = [row for row in bookings if row.id not in joined]
    for booking in sorted(loose, key=lambda row: row.what != "cancelled"):
        booker = booker_of(booking)
        owner = booker.owner_id if booker is not None else None
        gone = booking.what == "cancelled"
        free = [
            item
            for item in looks[_look(booking)]
            if item.booking is None and _fits(item, booking.company_id, owner)
        ]
        if free:
            item = min(free, key=lambda one: one.cancelled != gone)
            item.booking, item.booker = booking, booker
        else:
            add(ClientMeeting(booking=booking, booker=booker))

    # My own typed pre-reads.
    by_form = {item.booking.form_id: item for item in found if item.booking is not None}
    for form in typed:
        home = by_form.get(form.id)
        if home is None:
            same = [item for item in looks[_look(form)] if _fits(item, form.company_key)]
            home = min(same, key=lambda one: one.cancelled, default=None)
        if home is None:
            add(ClientMeeting(forms=[form]))
        else:
            home.forms.append(form)
    return found


# --- Reading -------------------------------------------------------------------------------------


def within(moment: datetime, windows: Sequence[Window]) -> bool:
    return any(start <= moment < end for start, end in windows)


async def client_meetings_between(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    *,
    source: MeetingSource,
    asking: Asking,
    windows: Sequence[Window],
    hubspot_ready: bool = True,
    only_mine: bool = False,
    company_ids: Collection[str] | None = None,
) -> list[ClientMeeting]:
    """The client meetings that start in one of the `windows` and that the asking person may see,
    the soonest first. `ClientMeeting.is_for` then says which are theirs or their team's. One that
    moved in one place only is read from both, so it shows at its newest time and nowhere else.

    `only_mine` reads the asking person's own only, for a long stretch of days. What a teammate's
    record would add to one of them is then not there. `company_ids` reads only these companies'
    meetings from our copy of HubSpot, for a caller that looks at no others (PLAN-V41 T2-10). The
    bookings and the typed pre-reads are few, so all of them still come."""
    typed = await meeting_store.typed_between(session, asking.user_id, windows)
    meetings: list[Meeting] = []
    if hubspot_ready and (asking.owner_id is not None or not only_mine):
        owner = asking.owner_id if only_mine else None
        meetings = await source.between(session, windows, owner_id=owner, company_ids=company_ids)
    me = [asking.user_id] if asking.user_id is not None else []
    bookings = await read_bookings(
        session,
        specs,
        BookingsAsk(
            windows=windows,
            user_ids=me if only_mine else None,
            meeting_ids=[meeting.id for meeting in meetings],
            form_ids=[form.id for form in typed],
        ),
    )
    here = {meeting.id for meeting in meetings}
    there = {row.hubspot_meeting_id for row in bookings if row.hubspot_meeting_id} - here
    if hubspot_ready and there:
        meetings += await source.between(session, ids=there)
    people = await meeting_store.people_by_id(
        session, {row.user_id for row in bookings if row.user_id is not None}
    )
    found = join(meetings, bookings, typed, people)
    names = await meeting_store.company_names(
        session,
        [
            *(meeting.company_id for meeting in meetings),
            *(booking.company_id for booking in bookings),
            *(form.company_key for form in typed),
        ],
    )
    for item in found:
        item.settle(names)
    whose: MeetingWho = "mine" if only_mine else "all"
    shown = [
        item
        for item in found
        if within(item.says.starts_at, windows) and item.is_for(whose, asking)
    ]
    return sorted(shown, key=lambda item: (item.says.starts_at, item.key))


# --- The rows ------------------------------------------------------------------------------------


def _said(item: ClientMeeting) -> tuple[MeetingWhere, str | None, MeetingPlatform | None]:
    """How it is held, where in the record's own words, and the platform, as far as it says."""
    one = item.says
    if isinstance(one, BookingRow):
        if one.place_kind == "online":
            return "online", one.place, PLATFORMS.get(one.online_with or "")
        office = one.place_kind in OFFICES
        return (
            "in_person" if office else hubspot_meetings.where_of(None, one.place),
            one.place,
            None,
        )
    if isinstance(one, Meeting):
        return one.where, one.location, None
    return WHERE.get(one.where, "unknown"), None, None


def _where(item: ClientMeeting) -> tuple[MeetingWhere, MeetingPlatform | None, str | None]:
    """How it is held, the platform of an online one, and the place in words. An online meeting
    in HubSpot, or typed by hand, is Teams unless it names another, as everywhere in the app
    (`meeting_form.where_words`). A booking names its own platform, or none."""
    where, said, platform = _said(item)
    words = said or ""
    if where != "online":
        return where, None, words_of(LINK.sub(" ", words))[:PLACE_CHARS] or None
    if platform is None:
        if ZOOM.search(words):
            platform = "zoom"
        elif GOOGLE_MEET.search(words):
            platform = "meet"
        elif item.says is not item.booking or VIDEO.search(words):
            platform = "teams"
    return where, platform, None


def _client_people(item: ClientMeeting, names: PeopleNames) -> tuple[list[str], int]:
    """Up to 3 of the client's people by name, and how many more there are."""
    booking = item.booking
    contacts = next((copy.contact_ids for copy in item.copies if copy.contact_ids), [])
    found = dict(names.contacts)
    if booking is not None and booking.contact_name:
        guest = booking.contact_id or ""
        found.setdefault(guest, booking.contact_name)
        contacts = contacts or [guest]
    shown = [name for name in (shown_name(found.get(contact)) for contact in contacts) if name]
    people = shown[:MOST_PEOPLE]
    return people, len(contacts) - len(people)


def _owner_name(item: ClientMeeting, names: PeopleNames, asking: Asking) -> str | None:
    """Whose it is: its HubSpot owner, else who booked it, else the person who typed it."""
    owner = next((copy.owner_id for copy in item.copies if copy.owner_id), None)
    booker = item.booker.name if item.booker is not None else None
    return shown_name(
        names.owners.get(owner or "") or booker or (asking.name if item.forms else None)
    )


def _pre_read(forms: Collection[ShortForm]) -> MeetingPreRead | None:
    """Its pre-read. With more than one, the one that is furthest."""
    form = min(forms, key=lambda f: (FURTHEST.get(f.status, 4), f.meeting_id is None), default=None)
    if form is None:
        return None
    return MeetingPreRead(id=form.id, status=form.status, sent_at=form.sent_at)


def _facts(
    item: ClientMeeting,
    pre_read: MeetingPreRead | None,
    notes: NotesOn,
    notes_wait: NotesWait | None,
) -> StepFacts:
    """What decides its step."""
    booking, client = item.booking, item.company_key is not None
    outcomes = [copy.outcome for copy in item.copies]
    answer = booking.follow_up if booking is not None else "none"
    return StepFacts(
        starts_at=item.says.starts_at,
        ends_at=item.says.ends_at,
        pre_read=pre_read.status if pre_read is not None else None,
        notes=notes.sent,
        notes_wait=notes_wait is not None,
        answer="none" if answer == "skipped" and item.moved_there else answer,
        outcome=next(filter(is_final, outcomes), outcomes[0] if outcomes else None),
        cancelled=booking is not None and booking.what == "cancelled",
        pre_read_here=client,
        follow_up_here=client and not item.by_hand,
    )


def _write_up(
    item: ClientMeeting,
    asking: Asking,
    *,
    notes_wait: NotesWait | None,
    call_notes: bool,
    now: datetime,
) -> MeetingButton | None:
    """How the asking person says what happened: "How did it go?" on their own booking, "Log
    meeting" on another meeting of theirs that is in HubSpot, and nothing on a teammate's. A
    booking that HubSpot moved to an earlier time can't be asked about until its own has passed.
    Notes that wait are only to be sent, by the one who wrote them."""
    if notes_wait is not None:
        return "send_notes" if call_notes and notes_wait != "teammate" else None
    if item.booking is not None and item.booked_by(asking.user_id) and item.booking.ends_at <= now:
        return "how_did_it_go"
    if item.meeting_id is not None and item.is_mine(asking) and call_notes:
        return "log_meeting"
    return None


def _row(
    item: ClientMeeting,
    *,
    forms: Collection[ShortForm],
    notes: NotesOn,
    names: PeopleNames,
    asking: Asking,
    call_notes: bool,
    now: datetime,
) -> MeetingRangeItem:
    booking = item.booking
    mine, own = item.is_mine(asking), booking if item.booked_by(asking.user_id) else None
    pre_read = _pre_read(forms)
    notes_wait = notes.wait(asking.user_id)
    facts = _facts(item, pre_read, notes, notes_wait)
    step = step_of(facts, now)
    where, platform, place = _where(item)
    people, more_people = _client_people(item, names)
    joins = own is not None and own.place_kind == "online" and step != "cancelled"
    return MeetingRangeItem(
        key=item.key,
        meeting_id=item.meeting_id,
        booking_id=own.id if own is not None else None,
        title=words_of(item.says.title) or "Meeting",
        starts_at=item.says.starts_at,
        ends_at=item.says.ends_at,
        company_key=item.company_key,
        company_name=words_of(item.company_name) if item.company_name else None,
        where=where,
        platform=platform,
        place=place,
        people=people,
        more_people=more_people,
        pre_read=pre_read,
        follow_up=follow_up_of(facts, now),
        step=step,
        button=button_of(
            step,
            pre_read=pre_read is not None,
            can_draft=item.company_here and (item.meeting_id is not None or mine),
            follow_up=_write_up(
                item, asking, notes_wait=notes_wait, call_notes=call_notes, now=now
            ),
        ),
        owner_name=_owner_name(item, names, asking),
        mine=mine,
        booked_here=booking is not None,
        typed=item.by_hand,
        join_url=own.join_url if own is not None and joins else None,
        notes_wait=notes_wait,
    )


async def rows_of(
    session: AsyncSession,
    items: Sequence[ClientMeeting],
    *,
    asking: Asking,
    call_notes: bool,
    now: datetime,
) -> list[MeetingRangeItem]:
    """These meetings as rows, in the same order: their pre-reads, notes and names, in a few reads
    for all of them."""
    ids = [copy.id for item in items for copy in item.copies]
    booked = {item.booking.form_id for item in items if item.booking is not None}
    found = await meeting_store.forms_for(session, ids, {key for key in booked if key is not None})
    by_meeting = {form.meeting_id: form for form in found if form.meeting_id is not None}
    by_id = {form.id: form for form in found}
    noted = await meeting_store.notes_on(session, ids)
    contacts = {contact for item in items for copy in item.copies for contact in copy.contact_ids}
    contacts |= {
        item.booking.contact_id
        for item in items
        if item.booking is not None and item.booking.contact_id
    }
    owners = {copy.owner_id for item in items for copy in item.copies if copy.owner_id}
    names = await people_names(session, owners, contacts)
    rows: list[MeetingRangeItem] = []
    for item in items:
        forms = {form.id: form for form in item.forms}
        if item.booking is not None and item.booking.form_id in by_id:
            forms[item.booking.form_id] = by_id[item.booking.form_id]
        for copy in item.copies:
            if copy.id in by_meeting:
                forms[by_meeting[copy.id].id] = by_meeting[copy.id]
        rows.append(
            _row(
                item,
                forms=forms.values(),
                notes=all_notes(noted.get(copy.id, NO_NOTES) for copy in item.copies),
                names=names,
                asking=asking,
                call_notes=call_notes,
                now=now,
            )
        )
    return rows


# --- The answer ----------------------------------------------------------------------------------


def days_from(first: date, days: int, zone: ZoneInfo) -> Window:
    """From the first day's midnight to the midnight after the last, in this time zone."""
    start, end = (
        datetime.combine(day, time.min, tzinfo=zone).astimezone(UTC)
        for day in (first, first + timedelta(days=days))
    )
    return start, end


def what_is_missing(
    status: MeetingsStatus,
    who: MeetingWho,
    auth: AuthContext | None,
    me: str | None,
    team: TeamState,
) -> str | None:
    """Why this can't show everything asked for, in one plain sentence, or None."""
    if who == "team" and team != "ready":
        return meeting_store.why_empty(who, auth, me, team)
    if status.state != "ready":
        return f"{status.sentence or meeting_store.NOT_READY} {STILL_SHOW}"
    if who == "mine" and auth is not None and me is None:
        return NOT_LINKED
    return meeting_store.why_empty(who, auth, me, team)


def _waiting(rows: Sequence[MeetingRangeItem], recent: Window) -> list[MeetingRangeItem]:
    """The ones still to follow up, whatever days were asked for."""
    return [
        row for row in rows if row.step == "needs_follow_up" and within(row.starts_at, [recent])
    ]


async def read_range(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    auth: AuthContext | None,
    *,
    source: MeetingSource,
    settings: Settings,
    who: MeetingWho,
    start: date | None,
    days: int,
    now: datetime,
) -> MeetingRange:
    """Client meetings for `days` days from `start` (this week's Monday when left out), and the
    line at the top."""
    me = await meeting_store.my_owner(session, auth, source)
    user_id = auth.user.id if auth is not None else None
    zone = await zone_for(session, specs, user_id)
    status = await source.status(session)
    teams = await source.teams_of(session, me)
    team_state = meeting_store.team_state_of(me, teams)
    asking = Asking(user_id, auth.user.name if auth is not None else None, me, teams.members)

    today = now.astimezone(zone).date()
    monday = today - timedelta(days=today.weekday())
    first = start or monday
    asked, week = days_from(first, days, zone), days_from(monday, WEEK_DAYS, zone)
    recent = (now - STARTED_BEFORE, now)

    async def read(windows: Sequence[Window], *, only_mine: bool = False) -> list[ClientMeeting]:
        return await client_meetings_between(
            session,
            specs,
            source=source,
            asking=asking,
            windows=windows,
            hubspot_ready=status.state == "ready",
            only_mine=only_mine,
        )

    # When my next meeting is. It can be far ahead, so only mine are read for it.
    ahead = await read([(now, now + NEXT_WITHIN)], only_mine=True)
    next_at = [_minute(item.says.starts_at) for item in ahead if not item.cancelled][:1]
    found = await read([week, recent, asked, *((at, at + MINUTE) for at in next_at)])
    picked = {item.key for item in found if item.is_for(who, asking)}
    rows = await rows_of(
        session,
        [item for item in found if item.key in picked or item.is_mine(asking)],
        asking=asking,
        call_notes=settings.call_notes_enabled,
        now=now,
    )
    shown = [row for row in rows if row.key in picked]
    mine = [row for row in rows if row.mine]  # for the line at the top, whoever's were asked for

    my_week = [row for row in mine if within(row.starts_at, [week])]
    coming = (row for row in mine if row.starts_at >= now and row.step != "cancelled")
    held_from, held_to = hubspot_meetings.window(now)
    return MeetingRange(
        start=first,
        days=days,
        time_zone=zone.key,
        starts_at=asked[0],
        ends_at=asked[1],
        who=who,
        items=[row for row in shown if within(row.starts_at, [asked])],
        follow_ups=_waiting(shown, recent),
        done_this_week=sum(row.step == "done" and within(row.starts_at, [week]) for row in shown),
        top=MeetingTopLine(
            week_start=monday,
            next=next(coming, None),
            this_week=sum(row.step != "cancelled" for row in my_week),
            pre_reads_missing=sum(row.step == "to_prepare" for row in my_week),
            follow_ups_waiting=len(_waiting(mine, recent)),
        ),
        held_from=held_from.astimezone(zone).date(),
        held_to=held_to.astimezone(zone).date(),
        meetings_state=status.state,
        sentence=what_is_missing(status, who, auth, me, team_state),
        linked=me is not None,
        team_state=team_state,
        team_names=list(teams.names),
        checked_at=status.checked_at,
        syncing=status.syncing,
        sync_problem=meeting_store.sync_problem(status, now),
    )
