"""Call logs' Try again tab, read from our own tables (PLAN-V41 T3-1, choices 31 to 33): the calls
to ring again, in order, a page at a time. It asks HubSpot and Claude nothing, so it is free. The
rules are in `try_again.py`.

- **My calls** are the last 90 days': our HubSpot copy's, by my HubSpot user, and my own call
  notes, sent or not, each call once (`merge_calls`, as Today and Reporting count them). A call
  waiting in To confirm isn't in the copy, so without them the list would show someone I rang
  this morning. A meeting's notes aren't a call.
- **Who a call was to** is its HubSpot contact, or only its company when it names nobody. A call
  that names nobody is left out once I rang a named person there later: that person is listed.
- **A teammate's call** counts when somebody got through to that person since my try, and for the
  24 hours between two tries. So does a call that got through to the company and names nobody.
- **A meeting** takes someone off when it names them, or names nobody at their company: one ahead,
  or one since my newest try. Our copy's meetings, and my own bookings that aren't in it yet.
- **The client's city** is the company's own city in HubSpot, or its state's capital
  (`core/claude/place.py`). Neither: Melbourne's time, and the row says so (`city` is null).
- **How new it is** (`copied_until`): when our last good copy of HubSpot began. A call logged in
  HubSpot itself after that isn't here yet.
- **What shows from a note** goes through `core/scrub.py`: no email address, no phone number.
"""

import uuid
from collections import Counter, defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Final, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import try_again as rules
from apps.companies.accounts import store as accounts_store
from apps.companies.dashboard_facts import TRANSCRIPT, call_landed, hubspot_company
from apps.companies.helper_models import CallRest
from apps.companies.tables import CallNote
from apps.companies.today_tiles import note_line
from apps.companies.try_again import MELBOURNE, Limits, Part, PickUps, Ring
from apps.companies.weekly_compare import copied_at
from core import own_bookings
from core.apps import AppSpec
from core.auth.models import User
from core.bd_counts import CopiedCall, is_cancelled, merge_calls
from core.claude.place import City, capital_near
from core.config import Settings
from core.dashboard_facts import LoggedCall
from core.hubspot.activities import OUTCOME_NAMES
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotWrite,
)

PAGE_SIZE: Final = 25
PAGE_MAX: Final = 100
LOOK_BACK: Final = timedelta(days=90)  # for the tries in a row, and when people pick up for me
BOOKINGS_READ: Final = 200  # nobody has more meetings of their own ahead
NOTE_READ: Final = 1_000  # a note's first characters are enough for one line

TryAgainState = Literal["ready", "signed_out", "not_linked", "no_hubspot_user"]
# As My accounts says it (`accounts/words.py`).
NOT_LINKED: Final = (
    "Your account isn't linked to a HubSpot user yet, so there are no calls of yours to try "
    "again. An admin can link you in Admin, People."
)
NO_HUBSPOT_USER: Final = (
    "Your account has no HubSpot user, so there are no calls of yours to try again."
)
SIGNED_OUT: Final = "Nobody is signed in, so there are no calls of yours to try again."


# --- What the page gets --------------------------------------------------------------------------


class TryAgainItem(BaseModel):
    """Someone to ring again. Never an email address or a phone number."""

    key: str = Field(
        description="This row's own key, steady while the list changes: `contact:<HubSpot id>`, or "
        "`company:<company key>` when my call names nobody",
        examples=["contact:501"],
    )
    contact_id: str | None = Field(description="Their HubSpot contact. null: my call names nobody")
    person_name: str | None = Field(
        description="null: my call names nobody", examples=["Jo Sample"]
    )
    person_title: str | None = Field(examples=["Office manager"])
    company_key: str | None = Field(
        description="Their company's HubSpot id, or `lead:<id>`: what Log a call and Prep open "
        "with. null: HubSpot doesn't say where they work",
        examples=["201"],
    )
    company_name: str | None = Field(examples=["Sample Logistics"])
    last_at: datetime = Field(description="When my newest call was (UTC)")
    last_outcome: str = Field(
        description="How it went: No answer, Left voicemail, Left live message or Busy",
        examples=["No answer"],
    )
    last_note: str | None = Field(
        description="That call's note on one line, at most 140 characters, with email addresses "
        "and phone numbers left out. null: no note"
    )
    tries: int = Field(description="My tries in a row since anyone last got through", ge=1)
    suggestion: Literal["call", "email"] = Field(
        description="`email` after `try_again_most` tries in a row (a setting): `part` is then null"
    )
    part: Part | None = Field(
        description="The part of the client's day to try next: morning (9 to 12), midday (12 to 2) "
        "or afternoon (2 to 5)"
    )
    words: str = Field(
        description="Why, in one line, ready to show",
        examples=["You tried twice in the afternoon. Try a morning."],
    )
    good_now: bool = Field(
        description="It is that part of the day there right now. These rows come first"
    )
    city: str | None = Field(
        description="The capital whose clock counts, like Perth: the company's city, or its "
        "state's. null: HubSpot doesn't say, so it's Melbourne time, and the row says so"
    )
    time_zone: str = Field(description="That clock", examples=["Australia/Perth"])
    open_deal: bool = Field(description="Their company has an open deal")
    my_account: bool = Field(description="Their company is on my newest My accounts list")


class TryAgain(BaseModel):
    state: TryAgainState = Field(
        description="`ready`; or there is no list: nobody is signed in, my account isn't linked to "
        "HubSpot yet, or it has no HubSpot user"
    )
    sentence: str | None = Field(description="Why there is no list, in plain words")
    weekend: bool = Field(description="It's a weekend in Melbourne, so nobody is on the list")
    copied_until: datetime | None = Field(
        description="HubSpot's own calls are in the list up to this moment (UTC). A call logged in "
        "Contour counts at once. null: HubSpot was never copied"
    )
    total: int = Field(description="Everyone on the list now")
    good_now: int = Field(description="How many of them are good to ring right now: the first ones")
    limit: int
    offset: int
    items: list[TryAgainItem]


class StopTryingIn(BaseModel):
    """Who to stop ringing, as the list names them: the contact, or the company when the row has
    no contact."""

    contact_id: str | None = Field(default=None, pattern=r"^\d{1,32}$")
    company_key: str | None = Field(default=None, pattern=r"^(lead:)?[\w-]{1,58}$")


class StoppedTrying(BaseModel):
    id: uuid.UUID = Field(description="For Undo: DELETE it, and they're on the list again")


# --- My calls ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Called:
    """One call: who it was to, when, and how it went."""

    id: str  # "hubspot:<id>" or "contour:<id>"
    at: datetime
    outcome: str | None
    contact_id: str | None
    company_key: str | None
    mine: bool = True
    note_id: str | None = None  # my own note of it, when I logged it in Contour

    @property
    def who(self) -> str | None:
        if self.contact_id:
            return f"contact:{self.contact_id}"
        return f"company:{self.company_key}" if self.company_key else None

    @property
    def ring(self) -> Ring:
        return Ring(self.at, self.outcome, self.mine)


@dataclass
class Names:
    """What a call note says about who it was to, for someone our copy doesn't have."""

    people: dict[str, tuple[str, str | None]] = field(default_factory=dict)
    companies: dict[str, str] = field(default_factory=dict)


def _known(outcome: str | None) -> str | None:
    return outcome if outcome in OUTCOME_NAMES else None


async def my_calls(
    session: AsyncSession, user_id: uuid.UUID, owner: str, since: datetime, now: datetime
) -> tuple[list[Called], Names]:
    """Every call I made from `since` up to now, each once, and the names my notes give. Two
    queries."""
    note = CallNote
    noted = (
        await session.execute(
            select(
                note.id,
                note.company_key,
                note.company_name,
                note.contact_id,
                note.person_name,
                note.person_title,
                note.called_at,
                note.source,
                note.meeting_id,
                note.card["call"]["outcome"].astext.label("outcome"),
                HubSpotWrite.result,
            )
            .outerjoin(HubSpotWrite, HubSpotWrite.id == note.write_id)
            .where(note.made_by == user_id, note.called_at >= since, note.called_at <= now)
            .order_by(note.called_at)
        )
    ).all()
    names, logged = Names(), []
    of_note: dict[str, tuple[str | None, str | None]] = {}
    for row in noted:
        if row.contact_id and row.person_name:
            names.people[row.contact_id] = (row.person_name, row.person_title)
        if row.company_key and row.company_name:
            names.companies[row.company_key] = row.company_name
        of_note[str(row.id)] = (row.company_key, _known(row.outcome))
        logged.append(
            LoggedCall(
                id=str(row.id),
                made_by=user_id,
                hubspot_company_id=hubspot_company(row.company_key),
                called_at=row.called_at,
                contact_id=row.contact_id,
                hubspot_call_id=call_landed(row.result),
                meeting_notes=row.source == TRANSCRIPT or row.meeting_id is not None,
            )
        )
    call, contact = HubSpotCall, HubSpotContact
    mine = and_(call.owner_id == owner, call.called_at >= since, call.called_at <= now)
    sent = sorted({one.hubspot_call_id for one in logged if one.hubspot_call_id})
    found = await session.execute(
        select(
            call.hubspot_id,
            func.coalesce(call.hubspot_company_id, contact.hubspot_company_id).label("company"),
            call.hubspot_contact_id,
            call.called_at,
            call.outcome,
        )
        .outerjoin(contact, contact.hubspot_id == call.hubspot_contact_id)
        .where(or_(mine, call.hubspot_id.in_(sent)) if sent else mine)
    )
    copied, outcomes = [], {}
    for row in found:
        if row.called_at is None or row.called_at > now:
            continue
        outcomes[row.hubspot_id] = row.outcome
        copied.append(
            CopiedCall(row.hubspot_id, row.company, owner, row.called_at, row.hubspot_contact_id)
        )
    calls, _ = merge_calls(copied, logged, {user_id: owner}, now)
    my_note = {one.hubspot_call_id: one.id for one in logged if one.hubspot_call_id}
    merged = []
    for one in calls:
        source, _, key = one.key.partition(":")
        copy = source == "hubspot"
        company, outcome = (one.company_id, outcomes.get(key)) if copy else of_note[key]
        note_id = my_note.get(key) if copy else key
        merged.append(Called(one.key, one.at, outcome, one.contact_id, company, note_id=note_id))
    return merged, names


@dataclass
class Calls:
    """Calls by who they were to, and by company."""

    by_who: defaultdict[str, list[Called]] = field(default_factory=lambda: defaultdict(list))
    by_company: defaultdict[str, list[Called]] = field(default_factory=lambda: defaultdict(list))

    def add(self, calls: Iterable[Called]) -> None:
        for call in calls:
            if call.who is None:
                continue
            self.by_who[call.who].append(call)
            if call.company_key:
                self.by_company[call.company_key].append(call)

    def about(self, who: str, company_key: str | None) -> list[Called]:
        """Every call to them, and the ones to their company that may have been to them: a call
        that got through and names nobody. For a row with no person, every call that got through to
        the company counts, whoever answered."""
        found = list(self.by_who[who])
        if company_key:
            named = who.startswith("contact:")
            found += [
                call
                for call in self.by_company[company_key]
                if call.who != who
                and call.outcome == rules.REACHED
                and (call.contact_id is None or not named)
            ]
        return found

    def named_later(self, company_key: str, after: datetime) -> bool:
        """I rang a named person there after that."""
        return any(
            call.mine and call.contact_id and call.at > after
            for call in self.by_company[company_key]
        )


# --- What else the rules ask ---------------------------------------------------------------------


@dataclass(frozen=True)
class Place:
    name: str | None
    city: City | None

    @property
    def zone(self) -> ZoneInfo:
        return ZoneInfo(self.city.timezone) if self.city else MELBOURNE


NOWHERE: Final = Place(None, None)


async def _places(session: AsyncSession, keys: Collection[str]) -> dict[str, Place]:
    """Each HubSpot company's name, and the capital whose clock it goes by."""
    company = HubSpotCompany
    rows = await session.execute(
        select(company.hubspot_id, company.name, company.city, company.state).where(
            company.hubspot_id.in_(sorted(keys))
        )
    )
    return {key: Place(name, capital_near(city, state)) for key, name, city, state in rows.all()}


async def _by_others(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    owner: str,
    contacts: Collection[str],
    companies: Collection[str],
    since: datetime,
    now: datetime,
) -> list[Called]:
    """My teammates' calls to these people and companies since then: our copy's, and the ones they
    logged in Contour. A call that's in both is no problem: it says the same twice."""
    call, note = HubSpotCall, CallNote
    people, places = sorted(contacts), sorted(companies)
    copied = await session.execute(
        select(
            call.hubspot_id.label("id"),
            call.called_at,
            call.outcome,
            call.hubspot_contact_id.label("contact"),
            call.hubspot_company_id.label("company"),
        ).where(
            or_(call.hubspot_contact_id.in_(people), call.hubspot_company_id.in_(places)),
            call.called_at >= since,
            call.called_at <= now,
            call.owner_id.is_distinct_from(owner),
        )
    )
    logged = await session.execute(
        select(
            note.id,
            note.called_at,
            note.card["call"]["outcome"].astext.label("outcome"),
            note.contact_id.label("contact"),
            note.company_key.label("company"),
        ).where(
            or_(note.contact_id.in_(people), note.company_key.in_(places)),
            note.called_at >= since,
            note.called_at <= now,
            note.made_by.is_distinct_from(user_id),
            note.source != TRANSCRIPT,
            note.meeting_id.is_(None),
        )
    )
    return [
        Called(
            id=f"{source}:{row.id}",
            at=row.called_at,
            outcome=_known(row.outcome),
            contact_id=row.contact,
            company_key=row.company,
            mine=False,
        )
        for source, rows in (("hubspot", copied.all()), ("contour", logged.all()))
        for row in rows
    ]


@dataclass(frozen=True)
class Met:
    """A meeting: when it starts, with which company, and with whom."""

    at: datetime
    company_key: str | None
    contact_ids: tuple[str, ...]

    def with_them(self, contact_id: str | None, company_key: str | None) -> bool:
        if contact_id and contact_id in self.contact_ids:
            return True
        at_their_company = company_key is not None and self.company_key == company_key
        return at_their_company and (contact_id is None or not self.contact_ids)


async def _meetings(
    session: AsyncSession,
    specs: Sequence[AppSpec],
    *,
    user_id: uuid.UUID,
    contacts: Collection[str],
    companies: Collection[str],
    since: datetime,
    now: datetime,
) -> list[Met]:
    """The meetings with these people and companies since then, and every one ahead."""
    meeting = HubSpotMeeting
    rows = await session.execute(
        select(
            meeting.starts_at, meeting.hubspot_company_id, meeting.contact_ids, meeting.outcome
        ).where(
            meeting.starts_at >= since,
            or_(
                meeting.hubspot_company_id.in_(sorted(companies)),
                meeting.contact_ids.overlap(sorted(contacts)),
            ),
        )
    )
    found = [
        Met(starts_at, company, tuple(people or ()))
        for starts_at, company, people, outcome in rows.all()
        if not is_cancelled(outcome)
    ]
    booked = await own_bookings.upcoming(session, specs, user_id, now, limit=BOOKINGS_READ)
    return found + [
        Met(one.starts_at, one.company_id, (one.contact_id,) if one.contact_id else ())
        for one in booked or ()
    ]


async def _rests(session: AsyncSession, user_id: uuid.UUID) -> dict[str, datetime]:
    """Everyone I stopped ringing, and since when."""
    rows = await session.execute(
        select(CallRest.contact_id, CallRest.company_key, CallRest.stopped_at).where(
            CallRest.user_id == user_id
        )
    )
    return {
        f"contact:{contact}" if contact else f"company:{company}": stopped_at
        for contact, company, stopped_at in rows.all()
    }


async def _people(session: AsyncSession, ids: Collection[str]) -> dict[str, tuple[str, str | None]]:
    """These contacts' names and titles, from our copy."""
    contact = HubSpotContact
    rows = await session.execute(
        select(contact.hubspot_id, contact.name, contact.job_title).where(
            contact.hubspot_id.in_(sorted(ids))
        )
    )
    return {key: (name, title) for key, name, title in rows.all()}


async def _with_open_deal(session: AsyncSession, companies: Collection[str]) -> set[str]:
    """Which of these companies have a deal HubSpot doesn't mark closed (as on the Deals tab)."""
    rows = await session.scalars(
        select(HubSpotDeal.hubspot_company_id)
        .join(HubSpotDealStage, same_stage())
        .where(
            HubSpotDeal.hubspot_company_id.in_(sorted(companies)),
            HubSpotDealStage.closed.is_(False),
        )
        .distinct()
    )
    return {company for company in rows if company}


async def _my_accounts(session: AsyncSession, owner: str) -> set[str]:
    """My newest My accounts list: this month's, once its scan has run."""
    scan = await accounts_store.newest_covering(session, owner)
    if scan is None:
        return set()
    return set(await accounts_store.pick_ids(session, owner_id=owner, month=scan.month))


async def _picked_up(
    session: AsyncSession, zones: Mapping[str, ZoneInfo]
) -> dict[str, Counter[Part]]:
    """How often each of these companies picked up in each part of its own day, whoever rang."""
    call = HubSpotCall
    found: dict[str, Counter[Part]] = defaultdict(Counter)
    if not zones:
        return found
    rows = await session.execute(
        select(call.hubspot_company_id, call.called_at).where(
            call.hubspot_company_id.in_(sorted(zones)),
            call.outcome == rules.REACHED,
            call.called_at.is_not(None),
        )
    )
    for company, called_at in rows.all():
        if company is None or called_at is None:  # the query leaves them out already
            continue
        if (part := rules.part_at(called_at, zones[company])) is not None:
            found[company][part] += 1
    return found


def pick_ups(calls: Iterable[Called], places: Mapping[str, Place]) -> PickUps:
    """When people pick up for me, in their own city's time."""
    made: Counter[Part] = Counter()
    answered: Counter[Part] = Counter()
    for call in calls:
        reached = call.outcome == rules.REACHED
        if not (reached or call.outcome in rules.MISSED):
            continue
        zone = places.get(call.company_key or "", NOWHERE).zone
        if (part := rules.part_at(call.at, zone)) is not None:
            made[part] += 1
            answered[part] += reached
    return PickUps(made, answered)


# --- The list ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Row:
    """Someone on the list, before their name and their note are read."""

    who: str
    last: Called
    company_key: str | None
    tries: int
    suggestion: rules.Suggestion
    words: str
    good_now: bool
    place: Place
    open_deal: bool
    my_account: bool


def _nobody(state: TryAgainState, sentence: str, limit: int, offset: int) -> TryAgain:
    return TryAgain(
        state=state,
        sentence=sentence,
        weekend=False,
        copied_until=None,
        total=0,
        good_now=0,
        limit=limit,
        offset=offset,
        items=[],
    )


def limits_of(settings: Settings) -> Limits:
    return Limits(
        days=settings.try_again_days,
        most=settings.try_again_most,
        gap_hours=settings.try_again_gap_hours,
    )


async def find(
    session: AsyncSession,
    user: User,
    owner: str,
    specs: Sequence[AppSpec],
    limits: Limits,
    now: datetime,
) -> tuple[list[Row], Names]:
    """Everyone I could ring again now, the best first."""
    mine, names = await my_calls(session, user.id, owner, now - LOOK_BACK, now)
    calls = Calls()
    calls.add(mine)

    def off(who: str, company: str | None, *, met: bool, stopped: datetime | None) -> bool:
        rings = [call.ring for call in calls.about(who, company)]
        why = rules.why_off(rings, meeting=met, stopped_at=stopped, now=now, limits=limits)
        return why is not None

    # Who it could be by my own calls alone. The rest is asked about these people only.
    maybe: dict[str, Called] = {}
    for who, rung in list(calls.by_who.items()):
        last = max(rung, key=lambda call: call.at)
        # Their newest call may not say where they work. An older one may.
        company = last.company_key or next((c.company_key for c in rung if c.company_key), None)
        last = Called(last.id, last.at, last.outcome, last.contact_id, company)
        if off(who, company, met=False, stopped=None):
            continue
        if last.contact_id is None and company and calls.named_later(company, last.at):
            continue
        maybe[who] = last
    if not maybe:
        return [], names
    contacts = {last.contact_id for last in maybe.values() if last.contact_id}
    companies = {last.company_key for last in maybe.values() if last.company_key}
    since = min(last.at for last in maybe.values())
    calls.add(
        await _by_others(
            session,
            user_id=user.id,
            owner=owner,
            contacts=contacts,
            companies=companies,
            since=since,
            now=now,
        )
    )
    meetings = await _meetings(
        session,
        specs,
        user_id=user.id,
        contacts=contacts,
        companies=companies,
        since=since,
        now=now,
    )
    rests = await _rests(session, user.id)
    listed: dict[str, Called] = {}
    for who, last in maybe.items():
        met = any(
            one.at > last.at and one.with_them(last.contact_id, last.company_key)
            for one in meetings
        )
        if not off(who, last.company_key, met=met, stopped=rests.get(who)):
            listed[who] = last
    if not listed:
        return [], names

    places = await _places(session, {call.company_key for call in mine if call.company_key})
    here = {last.company_key for last in listed.values() if last.company_key}
    deals = await _with_open_deal(session, here)
    accounts = await _my_accounts(session, owner)
    me = pick_ups(mine, places)
    tried: dict[str, tuple[int, Counter[Part]]] = {}
    for who, last in listed.items():
        zone = places.get(last.company_key or "", NOWHERE).zone
        tries = rules.tries_in_a_row([c.ring for c in calls.about(who, last.company_key)])
        tried[who] = len(tries), rules.parts_tried(tries, zone)
    # Only someone tried in every part of the day needs to know when their company picked up.
    asked = {
        last.company_key: places.get(last.company_key, NOWHERE).zone
        for who, last in listed.items()
        if last.company_key and len(tried[who][1]) == len(rules.PARTS)
    }
    picked_up = await _picked_up(session, asked)

    found: list[Row] = []
    for who, last in listed.items():
        company = last.company_key
        place = places.get(company or "", NOWHERE)
        count, parts = tried[who]
        there = rules.part_now(now, place.zone)
        suggestion = rules.suggest(
            parts,
            count,
            now_part=there,
            them=picked_up.get(company or "", {}),
            me=me,
            most=limits.most,
        )
        found.append(
            Row(
                who=who,
                last=last,
                company_key=company,
                tries=count,
                suggestion=suggestion,
                words=rules.words_of(parts, count, suggestion),
                good_now=suggestion.part is not None and suggestion.part == there,
                place=place,
                open_deal=company in deals,
                my_account=company in accounts,
            )
        )
    found.sort(
        key=lambda row: rules.order_key(
            good_now=row.good_now,
            first=row.open_deal or row.my_account,
            last_at=row.last.at,
            key=row.who,
        )
    )
    return found, names


async def _notes(session: AsyncSession, rows: Sequence[Row]) -> dict[str, str | None]:
    """Each row's newest call's note, as it was written: by the call's own key."""
    ids: defaultdict[str, list[str]] = defaultdict(list)
    for row in rows:
        source, _, key = row.last.id.partition(":")
        ids[source].append(key)
    found: dict[str, str | None] = {}
    if ids["hubspot"]:
        call = HubSpotCall
        copied = await session.execute(
            select(call.hubspot_id, func.left(call.note, NOTE_READ)).where(
                call.hubspot_id.in_(ids["hubspot"])
            )
        )
        found.update({f"hubspot:{key}": text for key, text in copied.all()})
    if ids["contour"]:
        note = CallNote
        summary = func.nullif(func.btrim(note.card["call"]["summary"].astext), "")
        logged = await session.execute(
            select(note.id, func.left(func.coalesce(summary, note.text), NOTE_READ)).where(
                note.id.in_([uuid.UUID(key) for key in ids["contour"]])
            )
        )
        found.update({f"contour:{key}": text for key, text in logged.all()})
    return found


async def try_again(
    session: AsyncSession,
    *,
    user: User | None,
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
    limit: int,
    offset: int,
) -> TryAgain:
    """A page of my list."""
    if user is None:
        return _nobody("signed_out", SIGNED_OUT, limit, offset)
    if user.no_hubspot_user:
        return _nobody("no_hubspot_user", NO_HUBSPOT_USER, limit, offset)
    owner = user.hubspot_owner_id
    if not owner:
        return _nobody("not_linked", NOT_LINKED, limit, offset)
    weekend = rules.at_weekend(now)
    rows, names = (
        ([], Names())
        if weekend
        else await find(session, user, owner, specs, limits_of(settings), now)
    )
    shown = rows[offset : offset + limit]
    people = await _people(session, {r.last.contact_id for r in shown if r.last.contact_id})
    notes = await _notes(session, shown) if shown else {}
    return TryAgain(
        state="ready",
        sentence=None,
        weekend=weekend,
        copied_until=await copied_at(session),
        total=len(rows),
        good_now=sum(row.good_now for row in rows),
        limit=limit,
        offset=offset,
        items=[_item(row, people, names, notes) for row in shown],
    )


def _item(
    row: Row,
    people: Mapping[str, tuple[str, str | None]],
    names: Names,
    notes: Mapping[str, str | None],
) -> TryAgainItem:
    contact = row.last.contact_id or ""
    name, title = people.get(contact) or names.people.get(contact) or (None, None)
    return TryAgainItem(
        key=row.who,
        contact_id=row.last.contact_id,
        person_name=name,
        person_title=title,
        company_key=row.company_key,
        company_name=row.place.name or names.companies.get(row.company_key or ""),
        last_at=row.last.at,
        last_outcome=row.last.outcome or "",
        last_note=note_line(notes.get(row.last.id)),
        tries=row.tries,
        suggestion="call" if row.suggestion.part else "email",
        part=row.suggestion.part,
        words=row.words,
        good_now=row.good_now,
        city=row.place.city.name if row.place.city else None,
        time_zone=row.place.zone.key,
        open_deal=row.open_deal,
        my_account=row.my_account,
    )


# --- Stop trying, and Undo -----------------------------------------------------------------------


async def stop_trying(
    session: AsyncSession, user_id: uuid.UUID, body: StopTryingIn, now: datetime
) -> uuid.UUID:
    """Saves that I stop ringing them, with their names as they are now. Pressed twice, it's one
    row, with the newest time. The caller commits."""
    contact = body.contact_id
    company = body.company_key
    person = await session.scalar(
        select(HubSpotContact.name).where(HubSpotContact.hubspot_id == contact)
    )
    at = await session.scalar(
        select(HubSpotCompany.name).where(HubSpotCompany.hubspot_id == company)
    )
    values: dict[str, Any] = {
        "person_name": person,
        "company_name": at,
        "stopped_at": now,
    }
    new = insert(CallRest).values(
        id=uuid.uuid4(), user_id=user_id, contact_id=contact, company_key=company, **values
    )
    if contact:
        saved = new.on_conflict_do_update(
            index_elements=[CallRest.user_id, CallRest.contact_id],
            index_where=CallRest.contact_id.is_not(None),
            set_=values,
        )
    else:
        saved = new.on_conflict_do_update(
            index_elements=[CallRest.user_id, CallRest.company_key],
            index_where=CallRest.contact_id.is_(None),
            set_=values,
        )
    return (await session.execute(saved.returning(CallRest.id))).scalar_one()


async def undo_stop(session: AsyncSession, user_id: uuid.UUID, rest_id: uuid.UUID) -> None:
    """Takes my own "Stop trying" back. Twice is fine: it's gone. The caller commits."""
    await session.execute(
        delete(CallRest).where(CallRest.id == rest_id, CallRest.user_id == user_id)
    )
