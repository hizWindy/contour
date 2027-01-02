"""Compare with last week (PLAN-V41 T3-2, choice 34): how three of a week's numbers stand against
the week before. Code only: no AI, and no HubSpot request.

- **Up to the same moment** (`span_of`). Calls logged in HubSpot itself reach us with its next
  copy. So a week that is still going is counted up to our last copy, and the week before up to
  the same weekday and time, by the clock in Melbourne (also in a week when the clocks change).
  Counting up to this minute would look like a drop.
- **Up to the report's own count** (`compare_week`). A report's numbers were counted at one moment,
  and the page says which. So its comparison never counts past that moment: the number and the line
  under it stand for the same days.
- **A finished week** compares two whole weeks, once a copy made after its end is here.
- **Nothing to say** on a Monday, because our copy holds no whole day of this week yet, and before
  our first copy.
- **Three numbers, not four.** Our copy keeps only a deal's newest stage, so a deal that moved last
  week and again this week counts only for this week. "Deals moved" can't be compared.
- **Somebody's first week** has nothing before it to compare with (`began_at`).
- **The same counting as the report's own numbers** (`weekly_week.count_week`): the same rules
  (`core/bd_counts.py`), read once for everyone and every week asked for (`count_three`), so the
  team's page asks the database no more often than one person's.
- **The team's total** (`compare_team`) is of the people on that week's list, each in both weeks.
  Nobody is ranked.
"""

import uuid
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Final

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import dashboard_facts, today_store
from apps.companies import weekly_store as store
from apps.companies.helper_models import WeeklyReport
from apps.companies.tables import CallNote, MeetingForm
from apps.companies.today_tiles import just_before
from apps.companies.weekly_week import MELBOURNE, Week, WeekNumbers
from core.auth.models import User
from core.bd_counts import (
    first_deal_days,
    first_meetings_in,
    first_meetings_of,
    held_by_company,
    melbourne_day,
    merge_calls,
)
from core.hubspot.models import HubSpotCall, HubSpotMeeting
from core.hubspot.sync import last_good

A_WEEK: Final = timedelta(days=7)


@dataclass(frozen=True)
class Window:
    """From `since` up to and including `until`."""

    since: datetime
    until: datetime


@dataclass(frozen=True)
class Span:
    """The same part of a week and of the week before it."""

    week: Week
    this: Window
    before: Window
    whole: bool  # both weeks are counted whole. False: up to `this.until`, our last copy


@dataclass(frozen=True)
class Three:
    """The three numbers that can be compared, or how they differ."""

    calls: int = 0
    first_meetings: int = 0
    pre_reads_sent: int = 0

    def __add__(self, other: "Three") -> "Three":
        return Three(
            self.calls + other.calls,
            self.first_meetings + other.first_meetings,
            self.pre_reads_sent + other.pre_reads_sent,
        )

    def less(self, other: "Three") -> "Three":
        """This week less the week before: 8 is 8 more, and -3 is 3 fewer."""
        return Three(
            self.calls - other.calls,
            self.first_meetings - other.first_meetings,
            self.pre_reads_sent - other.pre_reads_sent,
        )


@dataclass(frozen=True)
class Compared:
    """How a week stands against the week before."""

    change: Three
    whole: bool
    until: datetime | None  # the moment both were counted to. None: two whole weeks


def span_of(week: Week, now: datetime, copied_at: datetime | None) -> Span | None:
    """The part of the week, and of the week before, that our last copy of HubSpot holds (see the
    module text). None: nothing fair to compare yet."""
    if copied_at is None:
        return None
    before = week.previous()
    seen = min(now, copied_at)
    if seen >= week.ends_at:
        return Span(
            week,
            Window(week.starts_at, just_before(week.ends_at)),
            Window(before.starts_at, just_before(before.ends_at)),
            whole=True,
        )
    if melbourne_day(seen) <= week.start:
        return None
    # A clock time in Melbourne, moved by whole days: 6:00 am stays 6:00 am when the clocks change.
    here = seen.astimezone(MELBOURNE)
    return Span(
        week,
        Window(week.starts_at, here),
        Window(before.starts_at, here - A_WEEK),
        whole=False,
    )


async def copied_at(session: AsyncSession) -> datetime | None:
    """When our last good copy of HubSpot began: what was logged there later isn't here yet."""
    sync = await last_good(session)
    return sync.started_at if sync is not None else None


async def began_at(
    session: AsyncSession, people: Sequence[User], before: datetime
) -> dict[uuid.UUID, datetime]:
    """When each person began, as far as we know: their account, or a call, a meeting or a pre-read
    of theirs before it. Somebody may have rung clients for years before their account was made.
    An account made before `before` answers the question by itself, so the rest isn't asked."""
    began = {person.id: person.created_at for person in people}
    later = [person for person in people if person.created_at >= before]
    if not later:
        return began
    ids = [person.id for person in later]
    firsts: list[tuple[uuid.UUID, datetime | None]] = []
    for who, when in (
        (CallNote.made_by, CallNote.called_at),
        (MeetingForm.sent_by, MeetingForm.sent_at),
    ):
        rows = await session.execute(select(who, func.min(when)).where(who.in_(ids)).group_by(who))
        firsts.extend((person, first) for person, first in rows.all() if person is not None)
    mine = {person.hubspot_owner_id: person.id for person in later if person.hubspot_owner_id}
    if mine:
        for owner, when in (
            (HubSpotCall.owner_id, HubSpotCall.called_at),
            (HubSpotMeeting.owner_id, HubSpotMeeting.starts_at),
        ):
            found = await session.execute(
                select(owner, func.min(when)).where(owner.in_(sorted(mine))).group_by(owner)
            )
            firsts.extend((mine[one], first) for one, first in found.all() if one is not None)
    for person_id, first in firsts:
        if first is not None:
            began[person_id] = min(began[person_id], first)
    return began


async def count_three(
    session: AsyncSession, people: Sequence[User], windows: Sequence[Window]
) -> dict[tuple[uuid.UUID, int], Three]:
    """Each person's three numbers in each window, by (their id, the window's place). One read for
    all of them, and the same rules as `weekly_week.count_week`."""
    if not people or not windows:
        return {}
    since = min(window.since for window in windows)
    until = max(window.until for window in windows)
    sent = await session.execute(
        select(MeetingForm.sent_by, MeetingForm.sent_at).where(
            MeetingForm.status == "sent",
            MeetingForm.sent_by.in_([person.id for person in people]),
            MeetingForm.sent_at >= since,
            MeetingForm.sent_at <= until,
        )
    )
    pre_reads = [(who, at) for who, at in sent.all() if at is not None]
    owners = sorted({person.hubspot_owner_id for person in people if person.hubspot_owner_id})
    calls: list[tuple[str | None, datetime]] = []
    firsts, deal_days = [], {}
    if owners:
        logged = await dashboard_facts.calls_logged_by(session, owners, since, until)
        landed = {call.hubspot_call_id for call in logged if call.hubspot_call_id}
        copied = await today_store.copied_calls(
            session, owners=owners, since=since, until=until, ids=landed
        )
        linked = await session.execute(
            select(User.id, User.hubspot_owner_id).where(User.hubspot_owner_id.in_(owners))
        )
        links = {account: owner for account, owner in linked.all() if owner is not None}
        merged, _ = merge_calls(copied, logged, links, until)
        calls = [(call.owner_id, call.at) for call in merged]
        meetings, deals = await today_store.first_meeting_facts(
            session, owners=owners, since=since, until=until
        )
        firsts, deal_days = first_meetings_of(held_by_company(meetings)), first_deal_days(deals)
    found: dict[tuple[uuid.UUID, int], Three] = {}
    for place, window in enumerate(windows):
        called = Counter(owner for owner, at in calls if window.since <= at <= window.until)
        met = Counter(
            meeting.owner_id
            for meeting in first_meetings_in(
                firsts, deal_days, lambda _: True, just_before(window.since), window.until
            )
        )
        prepared = Counter(who for who, at in pre_reads if window.since <= at <= window.until)
        for person in people:
            owner = person.hubspot_owner_id
            found[person.id, place] = Three(
                calls=called[owner] if owner else 0,
                first_meetings=met[owner] if owner else 0,
                pre_reads_sent=prepared[person.id],
            )
    return found


def settled(report: WeeklyReport | None) -> Three | None:
    """A finished week's own numbers, once they were counted after its end: what its report says,
    so the comparison agrees with the two reports."""
    if report is None or report.counted_at is None:
        return None
    if report.counted_at < Week(report.week_start).ends_at:
        return None
    numbers = WeekNumbers.of(report.numbers)
    return Three(numbers.calls, numbers.first_meetings, numbers.pre_reads_sent)


async def compare_team(
    session: AsyncSession, people: Mapping[date, Sequence[User]], now: datetime
) -> dict[date, Compared]:
    """Each week's total against the week before, for the people of that week (by its Monday).
    Somebody in their first week isn't counted in either. A week with nothing fair to compare, or
    with nobody, isn't in the answer."""
    copied = await copied_at(session)
    spans = {
        start: span
        for start in people
        if people[start] and (span := span_of(Week(start), now, copied)) is not None
    }
    if not spans:
        return {}
    everyone = {person.id: person for start in spans for person in people[start]}
    began = await began_at(session, list(everyone.values()), Week(min(spans)).starts_at)
    windows = [window for span in spans.values() for window in (span.this, span.before)]
    counted = await count_three(session, list(everyone.values()), windows)
    weeks = {start for start, span in spans.items() if span.whole}
    saved = {
        (report.user_id, report.week_start): report
        for report in await store.reports_of(
            session, everyone, weeks | {Week(start).previous().start for start in weeks}
        )
    }
    answer: dict[date, Compared] = {}
    for place, (start, span) in enumerate(spans.items()):
        there = [one for one in people[start] if began[one.id] < span.week.starts_at]
        if not there:
            continue
        this, before = Three(), Three()
        for person in there:
            own = [counted[person.id, 2 * place], counted[person.id, 2 * place + 1]]
            if span.whole:
                for side, week in enumerate((span.week, span.week.previous())):
                    own[side] = settled(saved.get((person.id, week.start))) or own[side]
            this, before = this + own[0], before + own[1]
        until = None if span.whole else span.this.until.astimezone(UTC)
        answer[start] = Compared(this.less(before), span.whole, until)
    return answer


async def compare_week(
    session: AsyncSession, user: User, week: Week, now: datetime
) -> Compared | None:
    """One person's week against their week before, up to the moment their report's own numbers
    were counted. None: nothing fair to compare."""
    if not user.hubspot_owner_id:
        return None
    report = await store.of_week(session, user.id, week.start)
    if report is not None and report.counted_at is not None:
        now = min(now, report.counted_at)
    return (await compare_team(session, {week.start: [user]}, now)).get(week.start)
