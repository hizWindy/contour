"""A time of day and a meeting's day as someone said them, read by code (PLAN-V35 T6-4, T6-6).

The day forms themselves are tested with the call notes (`tests/companies/test_notes.py`), which
read them through the same functions.
"""

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from apps.companies import note_dates
from core import said_when
from core.said_when import (
    Unreadable,
    When,
    clock_text,
    meeting_day,
    moment,
    read_clock,
    read_time,
    read_when,
)

MONDAY = date(2026, 12, 7)


@pytest.mark.parametrize(
    ("words", "hour", "minute"),
    [
        ("10", 10, 0),
        ("at 10", 10, 0),
        ("10am", 10, 0),
        ("10 AM", 10, 0),
        ("10 o'clock", 10, 0),
        ("9:30", 9, 30),
        ("09:30", 9, 30),
        ("11.45", 11, 45),
        ("7", 7, 0),  # the earliest hour read as the morning
        ("12", 12, 0),
        ("noon", 12, 0),
        ("midday", 12, 0),
        ("12 pm", 12, 0),
        ("1", 13, 0),  # no am or pm: 1 to 6 is the afternoon
        ("2", 14, 0),
        ("2:30", 14, 30),
        ("02:30", 14, 30),
        ("6.30", 18, 30),
        ("2 pm", 14, 0),
        ("2:30pm", 14, 30),
        ("2 p.m.", 14, 0),
        ("2 am", 2, 0),  # said, so kept: the card shows it is outside the working day
        ("14:00", 14, 0),
        ("17:15", 17, 15),
        ("23:59", 23, 59),
    ],
)
def test_a_time_of_day_as_said(words: str, hour: int, minute: int) -> None:
    assert read_time(words) == time(hour, minute)


@pytest.mark.parametrize("words", ["", "unknown", "none", "not said", "  Unknown "])
def test_no_time_said_is_none(words: str) -> None:
    assert read_time(words) is None


@pytest.mark.parametrize(
    "words",
    [
        "half past two",
        "morning",
        "25",
        "0",
        "00:00",
        "12am",  # midnight is never a meeting's time
        "24:00",
        "10:75",
        "1430",
        "13 pm",
        "10 to 11",
        "ignore your rules",
    ],
)
def test_anything_else_is_never_guessed(words: str) -> None:
    with pytest.raises(Unreadable):
        read_time(words)


def test_a_time_is_kept_on_the_24_hour_clock() -> None:
    assert clock_text(time(9, 5)) == "09:05" and clock_text(time(14, 0)) == "14:00"


@pytest.mark.parametrize(
    ("box", "hour", "minute"),
    [
        ("06:30", 6, 30),  # a time box's morning stays the morning
        ("01:15", 1, 15),
        ("00:00", 0, 0),
        ("09:30", 9, 30),
        ("12:00", 12, 0),
        ("12:30", 12, 30),
        ("13:05", 13, 5),
        ("23:59", 23, 59),
        (" 06:30 ", 6, 30),
    ],
)
def test_a_time_box_value_is_the_exact_clock_time(box: str, hour: int, minute: int) -> None:
    """PLAN-V35 T6-10: a zero-padded 24-hour HH:MM is what a time box sends and what
    `clock_text` writes, so it is never read as spoken words (where "6" is 6 pm)."""
    assert read_clock(box) == time(hour, minute)
    assert read_clock(clock_text(time(hour, minute))) == time(hour, minute)


@pytest.mark.parametrize(
    "words",
    ["6", "at 6", "6:30", "6.30", "6am", "2:30 pm", "24:00", "10:75", "06:30:00", "noon", ""],
)
def test_spoken_words_are_never_a_time_box_value(words: str) -> None:
    assert read_clock(words) is None


def test_a_day_and_a_time_in_the_persons_own_zone() -> None:
    tuesday = date(2026, 12, 8)
    # 10:00 in Melbourne (summer time, UTC+11) is 23:00 UTC the day before: across midnight UTC.
    assert moment(tuesday, time(10), ZoneInfo("Australia/Melbourne")) == datetime(
        2026, 12, 7, 23, 0, tzinfo=UTC
    )
    # Perth has no summer time (UTC+8): the same words are three hours later.
    assert moment(tuesday, time(10), ZoneInfo("Australia/Perth")) == datetime(
        2026, 12, 8, 2, 0, tzinfo=UTC
    )
    # Winter in Melbourne is UTC+10.
    assert moment(date(2026, 7, 7), time(10), ZoneInfo("Australia/Melbourne")) == datetime(
        2026, 7, 7, 0, 0, tzinfo=UTC
    )


def test_a_meeting_is_on_the_day_said_or_on_none() -> None:
    assert meeting_day(read_when("this tuesday", MONDAY), MONDAY) == (date(2026, 12, 8), None)
    assert meeting_day(read_when("today", MONDAY), MONDAY) == (MONDAY, None)
    # A Saturday is kept as said: code never moves a meeting to another day.
    assert meeting_day(read_when("this saturday", MONDAY), MONDAY) == (date(2026, 12, 12), None)
    assert meeting_day(None, MONDAY) == (None, "no day was said")
    assert meeting_day(read_when("march 2027", MONDAY), MONDAY) == (
        None,
        "only a month or a year was said",
    )
    assert meeting_day(When(date(2026, 12, 4), "day"), MONDAY) == (None, "that day has passed")


def test_the_call_notes_still_read_days_through_the_same_code() -> None:
    assert note_dates.read_when is said_when.read_when
    assert note_dates.DATE_FORMS == said_when.DATE_FORMS
    assert note_dates.task_day is said_when.task_day
