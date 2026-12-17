"""The meeting's week (PLAN-V38 T1-5, choices 6, 7, 15 and 21), as a table of cases: each day of a
weekly and a two-weekly meeting, a public holiday week with no meeting started, an open meeting,
the minutes waiting, and a meeting held a day early or late (T1-6). Pure: no database.

The week of 14 Dec 2026: Monday 14, Tuesday 15 (the meeting), ... Sunday 20, Monday 21.
"""

from datetime import UTC, date, datetime, time

import pytest

from apps.strategy_meeting.cycle import (
    COUNT_FROM,
    MOVED_DAYS,
    MeetingFacts,
    Phase,
    Schedule,
    day_before,
    first_on_or_after,
    held_for,
    is_meeting_day,
    next_meeting,
    schedule_of,
    starts_at,
    today_of,
    week_of,
    where_today,
)
from core.config import Settings

NINE = time(9, 0)
WEEKLY = Schedule(day="tuesday", at=NINE, every="weekly")
TWO_WEEKLY = Schedule(
    day="tuesday", at=NINE, every="every_two_weeks", count_from=date(2026, 12, 15)
)
NOTHING = MeetingFacts()
# The meeting on Tuesday 15 Dec ended, and its minutes aren't sent yet.
WAITING = MeetingFacts(last_held_on=date(2026, 12, 15), minutes_waiting=True)
# It ended, and its minutes were sent.
SENT = MeetingFacts(last_held_on=date(2026, 12, 15))
# Held a day early, on Monday 14 Dec, and ended. Its minutes aren't sent yet.
EARLY = MeetingFacts(last_held_on=date(2026, 12, 14), minutes_waiting=True)
# Held a day late, on Wednesday 16 Dec, and ended. Its minutes aren't sent yet.
LATE = MeetingFacts(last_held_on=date(2026, 12, 16), minutes_waiting=True)


def day(number: int) -> date:
    return date(2026, 12, number)


@pytest.mark.parametrize(
    ("today", "phase", "meeting_on"),
    [
        (day(14), "day_before", day(15)),  # Monday
        (day(15), "day", day(15)),  # Tuesday: the meeting, not started yet
        (day(16), "otherwise", day(22)),  # Wednesday ... Sunday
        (day(17), "otherwise", day(22)),
        (day(18), "otherwise", day(22)),
        (day(19), "otherwise", day(22)),
        (day(20), "otherwise", day(22)),
        (day(21), "day_before", day(22)),  # the next Monday
        (day(22), "day", day(22)),
    ],
)
def test_each_day_of_a_weekly_meeting(today: date, phase: Phase, meeting_on: date) -> None:
    assert where_today(WEEKLY, today, NOTHING, runs=True) == phase
    assert where_today(WEEKLY, today, NOTHING, runs=False) == phase
    assert next_meeting(WEEKLY, today, NOTHING) == meeting_on


@pytest.mark.parametrize(
    ("today", "runs", "facts", "phase", "meeting_on"),
    [
        # The meeting ended today: after, until the minutes are sent, for the Run tick.
        (day(15), True, WAITING, "after", day(22)),
        (day(15), False, WAITING, "otherwise", day(22)),
        (day(15), True, SENT, "otherwise", day(22)),
        (day(17), True, WAITING, "after", day(22)),
        (day(17), False, WAITING, "otherwise", day(22)),
        # The day before and the day of the next meeting come first.
        (day(21), True, WAITING, "day_before", day(22)),
        (day(22), True, WAITING, "day", day(22)),
        # A meeting is open: the day, whatever day it is (an extra meeting on Thursday).
        (day(17), False, MeetingFacts(open_on=day(17)), "day", day(17)),
        (day(15), True, MeetingFacts(open_on=day(15)), "day", day(15)),
    ],
)
def test_the_meetings_facts_move_the_week(
    today: date, runs: bool, facts: MeetingFacts, phase: Phase, meeting_on: date
) -> None:
    assert where_today(WEEKLY, today, facts, runs=runs) == phase
    assert next_meeting(WEEKLY, today, facts) == meeting_on


@pytest.mark.parametrize(
    ("today", "runs", "facts", "phase", "meeting_on"),
    [
        # Held a day early, on Monday: once it ends, nobody is asked to update for "tomorrow's"
        # meeting, and Tuesday offers no Start meeting.
        (day(14), True, MeetingFacts(open_on=day(14)), "day", day(14)),  # while it is open
        (day(14), True, EARLY, "after", day(22)),
        (day(14), False, EARLY, "otherwise", day(22)),
        (day(15), True, EARLY, "after", day(22)),
        (day(15), False, EARLY, "otherwise", day(22)),
        (day(15), True, MeetingFacts(last_held_on=day(14)), "otherwise", day(22)),  # sent
        (day(21), True, EARLY, "day_before", day(22)),  # the next meeting comes as usual
        (day(22), False, EARLY, "day", day(22)),
        # Held a day late, on Wednesday: it counts as Tuesday's, and next Tuesday's stays.
        (day(16), True, MeetingFacts(open_on=day(16)), "day", day(16)),
        (day(16), True, LATE, "after", day(22)),
        (day(16), False, LATE, "otherwise", day(22)),
        (day(21), False, LATE, "day_before", day(22)),
        (day(22), False, LATE, "day", day(22)),
    ],
)
def test_a_meeting_held_a_day_early_or_late_counts_as_its_days(
    today: date, runs: bool, facts: MeetingFacts, phase: Phase, meeting_on: date
) -> None:
    assert where_today(WEEKLY, today, facts, runs=runs) == phase
    assert next_meeting(WEEKLY, today, facts) == meeting_on


def test_a_meeting_counts_for_a_meeting_day_up_to_three_days_away() -> None:
    assert MOVED_DAYS == 3
    tuesday = day(15)
    assert held_for(tuesday, MeetingFacts(last_held_on=day(15)))
    assert held_for(tuesday, MeetingFacts(last_held_on=day(12)))  # the Saturday before
    assert not held_for(tuesday, MeetingFacts(last_held_on=day(11)))  # the Friday before
    assert held_for(tuesday, MeetingFacts(last_held_on=day(18)))  # the Friday after
    assert not held_for(tuesday, NOTHING)


def test_two_weekly_an_early_meeting_counts_and_one_in_the_week_between_is_extra() -> None:
    early = MeetingFacts(last_held_on=day(28))  # Monday, for Tuesday 29 Dec
    assert where_today(TWO_WEEKLY, day(29), early, runs=True) == "otherwise"
    assert next_meeting(TWO_WEEKLY, day(29), early) == date(2027, 1, 12)
    extra = MeetingFacts(last_held_on=day(22))  # Tuesday of the week between
    assert next_meeting(TWO_WEEKLY, day(23), extra) == day(29)
    assert where_today(TWO_WEEKLY, day(28), extra, runs=True) == "day_before"
    assert where_today(TWO_WEEKLY, day(29), extra, runs=True) == "day"


def test_a_public_holiday_week_with_no_meeting_started_rolls_on() -> None:
    """Tuesday 15 Dec passes with nobody pressing Start: nothing is left waiting. The last
    meeting held was the week before, and its minutes went out."""
    held_before = MeetingFacts(last_held_on=day(8))
    assert where_today(WEEKLY, day(15), held_before, runs=True) == "day"  # it could still start
    for today in (day(16), day(17), day(18), day(19), day(20)):
        assert where_today(WEEKLY, today, held_before, runs=True) == "otherwise"
        assert next_meeting(WEEKLY, today, held_before) == day(22)
    assert where_today(WEEKLY, day(21), held_before, runs=True) == "day_before"


@pytest.mark.parametrize(
    ("today", "phase", "meeting_on"),
    [
        (day(14), "day_before", day(15)),  # a meeting week
        (day(15), "day", day(15)),
        (day(16), "otherwise", day(29)),
        (day(21), "otherwise", day(29)),  # the week between: no day before
        (day(22), "otherwise", day(29)),  # and no meeting
        (day(23), "otherwise", day(29)),
        (day(28), "day_before", day(29)),
        (day(29), "day", day(29)),
        (date(2027, 1, 5), "otherwise", date(2027, 1, 12)),
        (date(2027, 1, 12), "day", date(2027, 1, 12)),
    ],
)
def test_each_day_of_a_two_weekly_meeting(today: date, phase: Phase, meeting_on: date) -> None:
    assert where_today(TWO_WEEKLY, today, NOTHING, runs=True) == phase
    assert next_meeting(TWO_WEEKLY, today, NOTHING) == meeting_on


def test_a_two_weekly_holiday_week_rolls_on_two_weeks() -> None:
    held_before = MeetingFacts(last_held_on=date(2026, 12, 1))
    assert next_meeting(TWO_WEEKLY, day(16), held_before) == day(29)
    assert where_today(TWO_WEEKLY, day(16), held_before, runs=True) == "otherwise"


def test_two_weekly_with_no_day_to_count_from_counts_from_a_fixed_week() -> None:
    blank = Schedule(day="tuesday", at=NINE, every="every_two_weeks")
    assert COUNT_FROM.weekday() == 0  # a Monday
    # 5 Jan 2026's week, then every second week: 15 Dec 2026 is 49 weeks on, 22 Dec 50.
    assert not is_meeting_day(blank, day(15))
    assert is_meeting_day(blank, day(22))
    assert first_on_or_after(blank, day(14)) == day(22)


def test_the_day_before_is_the_calendar_day_before() -> None:
    assert day_before(day(15)) == day(14)
    monday = Schedule(day="monday", at=NINE, every="weekly")
    assert day_before(first_on_or_after(monday, day(15))) == day(20)  # a Sunday (TBC)
    assert where_today(monday, day(20), NOTHING, runs=True) == "day_before"


def test_the_start_is_melbournes_time_in_utc_summer_and_winter() -> None:
    assert starts_at(WEEKLY, day(15)) == datetime(2026, 12, 14, 22, 0, tzinfo=UTC)  # AEDT
    assert starts_at(WEEKLY, date(2027, 6, 15)) == datetime(2027, 6, 14, 23, 0, tzinfo=UTC)


def test_today_and_the_week_are_melbournes() -> None:
    # 1 pm on Monday 14 Dec in UTC is midnight on Tuesday in Melbourne.
    assert today_of(datetime(2026, 12, 14, 13, 0, tzinfo=UTC)) == day(15)
    assert today_of(datetime(2026, 12, 14, 12, 59, tzinfo=UTC)) == day(14)
    assert week_of(day(17)) == (day(14), day(20))
    assert week_of(day(14)) == (day(14), day(20))


def test_the_schedule_comes_from_the_settings() -> None:
    assert schedule_of(Settings(_env_file=None)) == WEEKLY  # Tuesday, 9:00 am, weekly
    chosen = Settings(
        _env_file=None,
        strategy_meeting_day="thursday",
        strategy_meeting_time="14:30",
        strategy_meeting_every="every_two_weeks",
        strategy_meeting_count_from="2026-12-17",
    )
    assert schedule_of(chosen) == Schedule(
        day="thursday", at=time(14, 30), every="every_two_weeks", count_from=day(17)
    )
