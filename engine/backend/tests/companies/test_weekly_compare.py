"""PLAN-V41 T3-2: compare with last week. Code only, so nothing here asks Claude or HubSpot.

- A week that is still going is counted up to our last copy of HubSpot, and the week before up to
  the same weekday and time. A finished week compares two whole weeks.
- Nothing is said on a Monday, before the first copy, or in somebody's first week.
- 7 days earlier is the same time on the clock, also when the clocks change (4 April 2027 and
  3 October 2027).
- The comparison counts as the report's own numbers do.
- A week with no report yet has its numbers too. The team's page compares totals only.

Made-up companies and people only.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import event

from apps.companies import weekly_compare
from apps.companies.helper_models import WeeklyReport
from apps.companies.tables import MeetingForm
from apps.companies.weekly_compare import (
    Compared,
    Three,
    Window,
    compare_week,
    count_three,
    span_of,
)
from apps.companies.weekly_week import Week, count_week
from core.auth.models import User
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotMeeting,
    HubSpotSync,
    HubSpotWrite,
)
from tests.companies.helpers import add, deal
from tests.companies.test_call_notes_history import a_note
from tests.companies.test_weekly_report import (
    API,
    TEAM,
    WEEK,
    browser,
    rep,
    settings,
)
from tests.core.auth_world import World

__all__ = ["settings"]  # a fixture of the weekly report's tests

HERE = ZoneInfo("Australia/Melbourne")


def at(day: date, hour: int, minute: int = 0) -> datetime:
    """A time on the clock in Melbourne."""
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=HERE)


NOV = date(2026, 11, 2)  # a Monday


def nov(day: int, hour: int) -> datetime:
    """A time in Melbourne in November 2026. Day -1 is 30 October."""
    return at(date(2026, 10, 31) + timedelta(days=day), hour)


# --- Which part of the two weeks -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("what", "now", "copied", "before"),
    [
        # While the week runs: up to the last copy, and the same weekday and time a week earlier.
        ("Friday", nov(6, 15), nov(6, 6), at(date(2026, 10, 30), 6)),
        ("Tuesday", nov(3, 9), nov(3, 6), at(date(2026, 10, 27), 6)),
        # An old copy holds less of the week, so less is compared.
        ("Friday, with no copy today", nov(6, 15), nov(4, 6), at(date(2026, 10, 28), 6)),
        # Over, but the copy is from Sunday: the rest of Sunday isn't here yet.
        ("Monday, before the copy", nov(9, 5), nov(8, 6), nov(1, 6)),
    ],
)
def test_a_week_that_runs_is_compared_up_to_our_last_copy(
    what: str, now: datetime, copied: datetime, before: datetime
) -> None:
    span = span_of(Week(NOV), now, copied)
    assert span is not None and not span.whole, what
    assert span.this == Window(at(NOV, 0), copied)
    assert span.before == Window(at(date(2026, 10, 26), 0), before)


@pytest.mark.parametrize(
    ("what", "now", "copied"),
    [
        ("a Monday, after the 6:00 am copy", nov(2, 9), nov(2, 6)),
        ("a Monday, after a copy someone asked for", nov(2, 16), nov(2, 15)),
        ("a Tuesday, when the last copy is Monday's", nov(3, 9), nov(2, 6)),
        ("a Wednesday, when the last copy is last week's", nov(4, 9), nov(-1, 6)),
        ("no copy yet", nov(6, 9), None),
    ],
)
def test_nothing_is_said_when_the_copy_holds_no_day_of_the_week(
    what: str, now: datetime, copied: datetime | None
) -> None:
    assert span_of(Week(NOV), now, copied) is None, what


def test_a_finished_week_is_compared_whole() -> None:
    span = span_of(Week(NOV), at(date(2026, 11, 9), 9), at(date(2026, 11, 9), 6))
    assert span is not None and span.whole
    step = timedelta(microseconds=1)
    assert span.this == Window(at(NOV, 0), at(date(2026, 11, 9), 0) - step)
    assert span.before == Window(at(date(2026, 10, 26), 0), at(NOV, 0) - step)


@pytest.mark.parametrize(
    ("monday", "this_offset", "before_offset"),
    [
        # Clocks go back on Sunday 4 April 2027, so the week after it is in winter time.
        (date(2027, 4, 5), 10, 11),
        # They go forward on Sunday 3 October 2027.
        (date(2027, 10, 4), 11, 10),
    ],
)
def test_7_days_earlier_is_the_same_time_on_the_clock(
    monday: date, this_offset: int, before_offset: int
) -> None:
    wednesday = monday + timedelta(days=2)
    copied = at(wednesday, 6).astimezone(UTC)  # as the database gives it
    span = span_of(Week(monday), copied + timedelta(hours=3), copied)
    assert span is not None
    assert span.this.until.utcoffset() == timedelta(hours=this_offset)
    assert span.before.until == at(wednesday - timedelta(days=7), 6)
    assert span.before.until.utcoffset() == timedelta(hours=before_offset)
    # The week in which the clocks change is 167 or 169 hours long, and still one whole week.
    change = Week(monday).previous()
    whole = span_of(change, at(monday, 9), at(monday, 6))
    assert whole is not None and whole.whole
    first, last = whole.this.since.astimezone(UTC), whole.this.until.astimezone(UTC)
    hours = round((last - first).total_seconds() / 3600)
    assert hours == (169 if this_offset == 10 else 167)


# --- Counting, with the database -----------------------------------------------------------------


async def copy_at(world: World, when: datetime) -> None:
    """One good copy of HubSpot that began then."""
    await add(
        world,
        HubSpotSync(
            mode="changes",
            trigger="schedule",
            status="done",
            started_at=when,
            finished_at=when + timedelta(minutes=2),
        ),
    )


def calls(owner: str | None, *times: datetime, start: int = 0) -> list[HubSpotCall]:
    return [
        HubSpotCall(hubspot_id=f"c{owner}{start + n}", owner_id=owner, called_at=when)
        for n, when in enumerate(times)
    ]


async def compared(world: World, user: User, week: Week, now: datetime) -> Compared | None:
    async with world.factory() as db:
        person = await db.get(User, user.id)
        assert person is not None
        return await compare_week(db, person, week, now)


async def started(world: World, user: User, when: datetime) -> None:
    async with world.factory() as db:
        person = await db.get(User, user.id)
        assert person is not None
        person.created_at = when
        await db.commit()


@pytest.mark.integration
async def test_this_week_is_compared_up_to_the_last_copy(world: World) -> None:
    jo = await rep(world, "jo")
    await started(world, jo, at(date(2026, 9, 1), 9))
    last, this = date(2026, 10, 26), NOV
    await add(
        world,
        HubSpotCompany(hubspot_id="202", name="Northwind", source="api"),
        *calls("o1", at(last, 10), at(last, 11), start=0),
        # Last Friday after 6:00 am: this Friday's calls aren't here yet, so these don't count.
        *calls("o1", *(at(last + timedelta(days=4), hour) for hour in (9, 10, 11)), start=10),
        *calls("o1", *(at(this, hour) for hour in (9, 10, 11, 12, 13)), start=20),
        # Someone else's calls are never mine.
        *calls("o2", at(this, 9), at(this, 10), start=30),
        # Logged in Contour after the copy: in my numbers, and not in the comparison.
        a_note(jo.id, at(this + timedelta(days=4), 8), "Rang Northwind.", company=("202", "N")),
    )
    await copy_at(world, at(this + timedelta(days=4), 6))
    now = at(this + timedelta(days=4), 9)
    found = await compared(world, jo, WEEK, now)
    assert found == Compared(Three(3, 0, 0), whole=False, until=at(this + timedelta(days=4), 6))
    async with world.factory() as db:
        assert (await count_week(db, jo, WEEK, now)).calls == 6


@pytest.mark.integration
async def test_the_comparison_counts_as_the_report_does(world: World) -> None:
    """`count_three` and `count_week` agree, on a week with a bit of everything: a call in both of
    our tables, a meeting's notes, a first meeting, a customer's catch-up, and a pre-read."""
    jo = await rep(world, "jo")
    pat = await rep(world, "pat", owner="o2")
    day = NOV + timedelta(days=1)
    write = HubSpotWrite(
        id=uuid.uuid4(),
        app="companies",
        subject="call_note:1",
        status="done",
        plan={},
        result={"steps": [{"step": "call", "status": "done", "hubspot_id": "co15"}]},
    )
    await add(
        world,
        HubSpotCompany(hubspot_id="201", name="Sample Logistics Pty Ltd", source="api"),
        HubSpotCompany(hubspot_id="202", name="Northwind", source="api"),
        write,
    )
    in_hubspot = a_note(jo.id, at(day, 15), "Sent to HubSpot.", company=("202", "N"))
    in_hubspot.write_id = write.id
    a_meeting = a_note(jo.id, at(day, 17), "A meeting's notes.", company=("202", "N"))
    a_meeting.source = "transcript"
    await add(
        world,
        *calls("o1", at(day, 9), at(day, 10), start=0),
        *calls("o1", at(day, 15), start=5),
        in_hubspot,
        a_note(jo.id, at(day, 16), "Not sent yet.", company=("202", "N")),
        a_meeting,
        HubSpotMeeting(
            hubspot_id="m1",
            hubspot_company_id="202",
            owner_id="o1",
            title="Northwind intro",
            starts_at=at(day, 11),
        ),
        HubSpotMeeting(
            hubspot_id="m2",
            hubspot_company_id="201",
            owner_id="o1",
            title="Catch-up",
            starts_at=at(day, 12),
        ),
        deal("801", "201", "Won", owner_id="o1", created_in_hubspot=date(2026, 5, 1)),
        MeetingForm(
            company_key="202",
            company_name="Northwind",
            title="Northwind intro",
            starts_at=at(day, 11),
            status="sent",
            sent_at=at(day, 8),
            sent_by=jo.id,
        ),
        *calls("o2", at(day, 9), start=40),
    )
    now = at(NOV + timedelta(days=4), 9)
    windows = [Window(WEEK.starts_at, now), Window(WEEK.previous().starts_at, WEEK.starts_at)]
    async with world.factory() as db:
        three = await count_three(db, [jo, pat], windows)
        for person in (jo, pat):
            own = await count_week(db, person, WEEK, now)
            assert three[person.id, 0] == Three(own.calls, own.first_meetings, own.pre_reads_sent)
            assert three[person.id, 1] == Three()
    assert three[jo.id, 0] == Three(calls=4, first_meetings=1, pre_reads_sent=1)
    assert three[pat.id, 0] == Three(calls=1)


@pytest.mark.integration
async def test_a_first_week_has_nothing_to_compare_with(world: World) -> None:
    jo = await rep(world, "jo")
    await started(world, jo, at(NOV, 9))
    await add(world, *calls("o1", at(NOV, 10)))
    await copy_at(world, at(NOV + timedelta(days=2), 6))
    now = at(NOV + timedelta(days=2), 9)
    assert await compared(world, jo, WEEK, now) is None
    # Somebody who rang clients before their account was made has a week before this one.
    await add(world, *calls("o1", at(date(2026, 10, 20), 10), start=50))
    assert await compared(world, jo, WEEK, now) == Compared(
        Three(1, 0, 0), whole=False, until=at(NOV + timedelta(days=2), 6)
    )


@pytest.mark.integration
async def test_a_finished_week_agrees_with_the_two_reports(world: World) -> None:
    """Two whole weeks. A report counted after its week's end is taken at its word, so the page's
    numbers and its comparison never disagree."""
    jo = await rep(world, "jo")
    await started(world, jo, at(date(2026, 9, 1), 9))
    await add(
        world,
        *calls("o1", *(at(NOV + timedelta(days=4), hour) for hour in (9, 17)), start=0),
        *calls("o1", at(date(2026, 10, 30), 17), start=10),
    )
    await copy_at(world, at(date(2026, 11, 9), 6))
    now = at(date(2026, 11, 9), 9)
    assert await compared(world, jo, WEEK, now) == Compared(Three(1, 0, 0), True, None)

    def report(start: date, count: int, counted: datetime) -> WeeklyReport:
        return WeeklyReport(
            user_id=jo.id,
            week_start=start,
            status="sent",
            trigger="job",
            numbers={"calls": count, "first_meetings": 0, "pre_reads_sent": 0, "deals_moved": 0},
            counted_at=counted,
            sent_at=counted,
        )

    # Counted on Monday, after the week's end: both reports are taken at their word.
    await add(world, report(NOV, 2, at(date(2026, 11, 9), 8)))
    await add(world, report(date(2026, 10, 26), 5, at(NOV, 11)))
    assert (await compared(world, jo, WEEK, now)) == Compared(Three(-3, 0, 0), True, None)


@pytest.mark.integration
async def test_a_report_is_compared_up_to_the_moment_it_was_counted(world: World) -> None:
    """The page says when its number was counted, so the line under it stops there too, whatever
    our copy has brought since."""
    jo = await rep(world, "jo")
    await started(world, jo, at(date(2026, 9, 1), 9))
    last, this, friday = date(2026, 10, 26), NOV, NOV + timedelta(days=4)
    await add(
        world,
        *calls("o1", at(last, 10), at(last + timedelta(days=4), 15), start=0),
        *calls("o1", at(this, 9), at(this, 10), at(friday, 11), start=20),
        *calls("o1", *(at(friday, hour) for hour in (14, 15, 16)), start=30),  # after the count
    )
    noon = at(friday, 12)
    report = WeeklyReport(
        user_id=jo.id,
        week_start=this,
        status="ready",
        trigger="job",
        numbers={"calls": 3, "first_meetings": 0, "pre_reads_sent": 0, "deals_moved": 0},
        counted_at=noon,
    )
    await add(world, report)
    await copy_at(world, at(friday, 17))
    upto_noon = Compared(Three(2, 0, 0), whole=False, until=noon.astimezone(UTC))
    assert await compared(world, jo, WEEK, at(friday, 18)) == upto_noon
    # On Monday before the numbers are counted again, it still stops there.
    await copy_at(world, at(date(2026, 11, 9), 6))
    assert await compared(world, jo, WEEK, at(date(2026, 11, 9), 7)) == upto_noon


# --- The routes ----------------------------------------------------------------------------------


@pytest.mark.integration
async def test_a_week_with_no_report_has_its_numbers_and_its_comparison(
    world: World, settings: dict[str, Any]
) -> None:
    jo = await rep(world, "jo")
    await started(world, jo, at(date(2026, 9, 1), 9))
    await add(
        world,
        *calls("o1", at(NOV, 10), at(NOV, 11)),
        *calls("o1", at(date(2026, 10, 26), 9), start=9),
    )
    await copy_at(world, at(NOV + timedelta(days=2), 6))
    world.clock.now = at(NOV + timedelta(days=2), 9).astimezone(UTC)
    async with browser(world, "jo") as client:
        answer = await client.get(f"{API}/numbers", params={"week_start": "2026-11-02"})
        assert answer.status_code == 200, answer.text
        assert answer.json() == {
            "week_start": "2026-11-02",
            "week_end": "2026-11-08",
            "numbers": {"calls": 2, "first_meetings": 0, "pre_reads_sent": 0, "deals_moved": 0},
            "change": {
                "calls": 1,
                "first_meetings": 0,
                "pre_reads_sent": 0,
                "until": "2026-11-03T19:00:00Z",
            },
        }
        # A Monday this week only, or in the year before: no other day, no week to come.
        for wrong in ("2026-11-03", "2026-11-09", "2025-10-27"):
            refused = await client.get(f"{API}/numbers", params={"week_start": wrong})
            assert (refused.status_code, refused.json()["code"]) == (422, "weekly_report_week")
        world.clock.now = at(NOV, 9).astimezone(UTC)
        monday = await client.get(f"{API}/numbers", params={"week_start": "2026-11-02"})
        assert monday.json()["change"] is None


@pytest.mark.integration
async def test_the_team_compares_totals_only(world: World, settings: dict[str, Any]) -> None:
    jo, pat, new = (
        await rep(world, "jo"),
        await rep(world, "pat", owner="o2"),
        await rep(world, "kim", owner="o3"),
    )
    await rep(world, "max", owner="o9", features=("dashboards.bd",))
    for person in (jo, pat):
        await started(world, person, at(date(2026, 9, 1), 9))
    await started(world, new, at(NOV, 9))
    last = date(2026, 10, 26)
    await add(
        world,
        *calls("o1", *(at(NOV, hour) for hour in (9, 10, 11))),
        *calls("o2", at(NOV, 9)),
        *calls("o3", *(at(NOV, hour) for hour in range(9, 17))),  # the first week of somebody new
        *calls("o1", at(last, 9), start=20),
        *calls("o2", *(at(last, hour) for hour in (9, 10)), start=20),
        *(
            WeeklyReport(user_id=one.id, week_start=NOV, status="ready", trigger="job", numbers={})
            for one in (jo, pat, new)
        ),
    )
    await copy_at(world, at(NOV + timedelta(days=4), 6))
    world.clock.now = at(NOV + timedelta(days=4), 12).astimezone(UTC)
    async with browser(world, "max") as boss:
        (week,) = (await boss.get(TEAM)).json()["weeks"]
        assert week["change"] == {
            "calls": 1,  # 4 this week, and 3 the week before, of Jo and Pat
            "first_meetings": 0,
            "pre_reads_sent": 0,
            "until": "2026-11-05T19:00:00Z",
        }
        assert all("change" not in report for report in week["reports"])  # nobody is ranked
        world.clock.now = at(NOV, 12).astimezone(UTC)
        (monday,) = (await boss.get(TEAM)).json()["weeks"]
        assert monday["change"] is None


@pytest.mark.integration
async def test_the_team_page_asks_as_often_for_ten_people_as_for_one(
    world: World, settings: dict[str, Any]
) -> None:
    """A page of weeks is counted in one go: its queries don't grow with the people or the weeks."""
    people: list[User] = []
    for n in range(6):
        person = await rep(world, f"rep{n}", owner=f"p{n}")
        await started(world, person, at(date(2026, 9, 1), 9))
        people.append(person)
    await copy_at(world, at(NOV + timedelta(days=4), 6))

    async def asked(team: Sequence[User], weeks: int) -> int:
        count = 0

        def one(*_: Any) -> None:
            nonlocal count
            count += 1

        async with world.factory() as db:
            engine = db.get_bind()
            event.listen(engine, "before_cursor_execute", one)
            try:
                of = {NOV - timedelta(days=7 * n): list(team) for n in range(weeks)}
                await weekly_compare.compare_team(db, of, at(NOV + timedelta(days=4), 9))
            finally:
                event.remove(engine, "before_cursor_execute", one)
        return count

    assert await asked(people, 4) == await asked(people[:1], 2) <= 12
