"""The AI helpers' samples for `engine ai-check --own` (PLAN-V41 T3-9): for each of the seven, a few
requests as the helper itself builds them. Free: it only reads the database, and asks Claude,
HubSpot and Outlook nothing. The command is in `core/ai_check.py`.

Most come from our copy of HubSpot. On the laptop that copy has everyone's calls and meetings, and
maybe one account, so a helper that works for a person gets HubSpot's owners (`ai_check_store.py`).

- **The week's summary:** the people with the most client meetings still to come this week, then
  next week. With too few, earlier weeks as they looked when the job ran on their Monday. Two
  things are left out: their open tasks, which are in HubSpot itself (this asks nobody), and what
  is only in Contour HQ, like a booking that isn't in HubSpot yet.
- **What we promised:** the notes its morning job would read first, one for each company before a
  second one. With fewer companies met soon than samples, the ones called last come next.
- **Thank-you email:** the newest meetings that were held and have notes, one for each company. The
  email itself is only written from what was sent from Contour HQ, and the laptop has little of
  that. So HubSpot's own notes stand in for somebody's answer to "How did it go?".
- **Plan my day** and **the team's summary:** made up (`ai_check_made_up.py`).
- **The weekly report fills itself in:** the weeks with the most notes of each person, and of each
  week the weekday whose fill has the most new ones. The days before it count as read.
- **Call tips:** the people with enough calls and two best ones, by the helper's own rule.

`hubspot_names_to_claude_ok` counts here as it does for the helpers: while it is off, the requests
hide the names. Nothing here is logged: a sample holds names and the words of notes.
"""

import uuid
from collections import Counter
from collections.abc import Callable, Iterable, Iterator, Sequence
from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import ai_check_made_up as made_up
from apps.companies import ai_check_store as picks
from apps.companies import (
    call_tips,
    day_plan,
    promises,
    team_summary,
    thank_you,
    week_summary,
    weekly_fill,
)
from apps.companies.call_tips_job import request_for
from apps.companies.known_names import NO_NAMES
from apps.companies.meeting_range import Asking, client_meetings_between, days_from
from apps.companies.meeting_store import MeetingSource
from apps.companies.named_companies import read_company_names
from apps.companies.promises_job import met_soon, notes_to_read, worth_reading
from apps.companies.promises_store import Note, people_named
from apps.companies.store import called_last
from apps.companies.thank_you_store import only_contact
from apps.companies.week_summary_gather import (
    WEEK_DAYS,
    MyWeek,
    gather_from_tables,
    monday_of,
)
from apps.companies.weekly_report import names_said, questions_of
from apps.companies.weekly_week import Week, week_notes
from core.ai_check import SampleRequest
from core.ai_notes import MELBOURNE, day_words
from core.config import Settings
from core.hubspot.meetings import MeetingsStatus

# When two of the jobs run, in Melbourne. A sample of an earlier day is read as it was then.
SUMMED_UP_AT: Final = time(6, 40)
FILLED_AT: Final = time(17)
WEEKS_BACK: Final = 12  # our copy has the meetings of the last 90 days
CALLED_LAST: Final = 100  # companies looked through for notes, when few are met soon
HELD_LAST: Final = 200  # meetings looked through for one of each company
SINCE: Final = timedelta(days=90)  # how far back a week of notes may be


def _now() -> datetime:
    """The time now. A test has its own."""
    return datetime.now(UTC)


def _melbourne(day: date, clock: time) -> datetime:
    return datetime.combine(day, clock, tzinfo=MELBOURNE)


def _in_turns[Item](items: Iterable[Item], whose: Callable[[Item], str]) -> list[Item]:
    """One of each before a second one of any, so a few samples are of as many as they can be. Else
    their order stays."""
    had: Counter[str] = Counter()
    turns: list[tuple[int, Item]] = []
    for item in items:
        turns.append((had[whose(item)], item))
        had[whose(item)] += 1
    return [item for _, item in sorted(turns, key=lambda turn: turn[0])]


# --- The week's summary --------------------------------------------------------------------------


def _weeks(now: datetime) -> Iterator[tuple[date, datetime]]:
    """Each week to look at, by its Monday, and the time it is looked at from."""
    this_week = monday_of(now.astimezone(MELBOURNE).date())
    yield this_week, now
    yield this_week + timedelta(weeks=1), now
    for back in range(1, WEEKS_BACK + 1):
        monday = this_week - timedelta(weeks=back)
        yield monday, _melbourne(monday, SUMMED_UP_AT)


async def _everyones_week(session: AsyncSession, monday: date, now: datetime) -> list[MyWeek]:
    """That week of each HubSpot owner with a client meeting still to come, the most first."""
    found = await client_meetings_between(
        session,
        (),  # no project's bookings: our copy of HubSpot has the meetings
        source=MeetingSource(),
        asking=Asking(uuid.uuid4()),  # nobody, so no pre-read that somebody typed by hand
        windows=[days_from(monday, WEEK_DAYS, MELBOURNE)],
    )
    owners = {
        owner
        for meeting in found
        for copy in meeting.copies
        for owner in (copy.owner_id, *copy.attendee_owner_ids)
        if owner
    }
    weeks: list[MyWeek] = []
    for owner, person in (await picks.people_of(session, owners)).items():
        asking = Asking(person.id, person.name, owner)
        mine = tuple(one for one in found if one.is_for("mine", asking) and not one.cancelled)
        weeks.append(MyWeek(monday, MELBOURNE, asking, MeetingsStatus(state="ready"), mine))
    to_come = [week for week in weeks if week.to_come(now)]
    return sorted(to_come, key=lambda week: -len(week.to_come(now)))


async def week_summary_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` weeks, as `week_summary_gather.gather` and its runner build them."""
    picked: list[tuple[MyWeek, datetime]] = []
    for monday, at in _weeks(_now()):
        if len(picked) >= count:
            break
        picked += [(mine, at) for mine in await _everyones_week(session, monday, at)]
    samples: list[SampleRequest] = []
    for mine, at in picked[:count]:
        found = await gather_from_tables(session, mine, settings, at)
        request = week_summary.build_request(
            found.week, names_ok=settings.hubspot_names_to_claude_ok, candidates=found.names
        )
        subject = f"{mine.asking.name}, the week of {day_words(mine.monday)}"
        samples.append(SampleRequest(subject, week_summary.prompt().text, request.text))
    return samples


# --- What we promised, and the thank-you email ---------------------------------------------------


async def promise_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` notes, as the morning job reads them (`promises.Reader`)."""
    now = _now()
    soon = await met_soon(session, (), MeetingSource(), now)
    notes = await notes_to_read(session, (), soon, now)
    if len({note.company_key for note in notes}) < count:
        called = [key for key, _ in await called_last(session, CALLED_LAST) if key not in soon]
        more = await notes_to_read(session, (), dict.fromkeys(called, now), now)
        notes += sorted(more, key=lambda note: called.index(note.company_key))
    named = await read_company_names(session)
    samples: list[SampleRequest] = []
    for note in _in_turns(notes, lambda note: note.company_key)[:count]:
        request = promises.build_request(
            note,
            names_ok=settings.hubspot_names_to_claude_ok,
            people=await people_named(session, note.company_key, note.text),
            named=named,
        )
        samples.append(SampleRequest(note.company_name, promises.prompt().text, request.text))
    return samples


async def thank_you_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` meetings, as `ThankYouWriter` asks about one."""
    newest: dict[str, tuple[Note, list[str]]] = {}
    for note, contacts in await picks.held_lately(session, _now(), most=HELD_LAST):
        if worth_reading(note):
            newest.setdefault(note.company_key, (note, contacts))
    named = await read_company_names(session)
    samples: list[SampleRequest] = []
    for note, contacts in list(newest.values())[:count]:
        _, person = await only_contact(session, contacts)
        people = await people_named(session, note.company_key, note.text)
        request = thank_you.build_request(
            [note],
            names_ok=settings.hubspot_names_to_claude_ok,
            people=[*people, *([person] if person else [])],
            named=named,
        )
        samples.append(SampleRequest(note.company_name, thank_you.prompt().text, request.text))
    return samples


# --- The two that are made up --------------------------------------------------------------------


async def day_plan_samples(
    _session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` made-up days, as `DayPlanRunner` asks about one."""
    samples: list[SampleRequest] = []
    for what, day in made_up.days(settings)[:count]:
        request = day_plan.build_request(
            day, names_ok=settings.hubspot_names_to_claude_ok, candidates=made_up.NAMES
        )
        samples.append(SampleRequest(what, day_plan.prompt().text, request.text))
    return samples


async def team_summary_samples(
    _session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` made-up weeks of sent reports, as `team_summary.write_summary` asks."""
    samples: list[SampleRequest] = []
    for what, week, reports in made_up.team_weeks(settings)[:count]:
        request = team_summary.build_request(
            week=week,
            reports=reports,
            candidates=made_up.NAMES,
            names_ok=settings.hubspot_names_to_claude_ok,
        )
        samples.append(SampleRequest(what, team_summary.prompt().text, request.text))
    return samples


# --- The weekly report fills itself in -----------------------------------------------------------


type NotedWeek = tuple[str, Week, list[datetime]]  # an owner, a week, and when its notes are from


def _fullest_weeks(noted: Iterable[tuple[str, datetime]]) -> list[NotedWeek]:
    """The weeks with the most notes first, the newest of two alike, and one week of each owner
    before a second one of any."""
    times: dict[tuple[str, Week], list[datetime]] = {}
    for owner, at in noted:
        times.setdefault((owner, Week.of(at)), []).append(at)
    weeks = [(owner, week, when) for (owner, week), when in times.items()]
    weeks.sort(key=lambda one: (-len(one[2]), -one[1].start.toordinal(), one[0]))
    return _in_turns(weeks, lambda one: one[0])


def _fullest_fill(
    week: Week, times: Sequence[datetime], now: datetime
) -> tuple[datetime, datetime] | None:
    """(the fill before it, the fill) of the weekday whose fill has the most new notes, the last of
    two alike. None: no fill of that week has had any by now."""
    friday_to_friday = (-3, 0, 1, 2, 3, 4)  # the fill before Monday's is last week's Friday
    fills = [_melbourne(week.start + timedelta(days=day), FILLED_AT) for day in friday_to_friday]
    days = [
        (sum(before < at <= fill for at in times), (before, fill))
        for before, fill in pairwise(fills)
        if fill <= now
    ]
    new, fullest = max(days, default=(0, None))
    return fullest if new else None


async def weekly_fill_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` days of somebody's week, as `weekly_fill.fill_one` asks about one."""
    now = _now()
    weeks = _fullest_weeks(await picks.noted(session, now - SINCE, now))
    people = await picks.people_of(session, {owner for owner, _, _ in weeks})
    samples: list[SampleRequest] = []
    for owner, week, times in weeks:
        if len(samples) == count:
            break
        fill = _fullest_fill(week, times, now)
        if fill is None:
            continue
        before, at = fill
        notes = await week_notes(
            session,
            people[owner],
            week,
            at,
            most_calls=weekly_fill.WEEK_CALLS,
            most_meetings=weekly_fill.WEEK_MEETINGS,
        )
        unread = weekly_fill.to_read(notes, [note.id for note in notes if note.at <= before])
        if not unread:
            continue  # its meetings were cancelled
        names_ok = settings.hubspot_names_to_claude_ok
        request = weekly_fill.build_fill(
            week=week,
            questions=questions_of(settings),
            unread=unread,
            notes=notes,
            names_ok=names_ok,
            candidates=NO_NAMES if names_ok else await names_said(session, unread),
        )
        subject = f"{people[owner].name}, {day_words(at.date())}"
        samples.append(SampleRequest(subject, weekly_fill.prompt().text, request.text))
    return samples


# --- Call tips -----------------------------------------------------------------------------------


async def call_tips_samples(
    session: AsyncSession, settings: Settings, count: int
) -> list[SampleRequest]:
    """At most `count` people, as the call tips job asks about one."""
    now = _now()
    owners = await picks.callers(
        session, now - call_tips.LOOK_BACK, now, at_least=call_tips.ENOUGH_CALLS
    )
    people = await picks.people_of(session, owners)
    samples: list[SampleRequest] = []
    for owner in owners:
        if len(samples) == count:
            break
        request = await request_for(session, people[owner].id, owner, settings, now)
        if request is not None:
            samples.append(SampleRequest(people[owner].name, call_tips.prompt().text, request.text))
    return samples
