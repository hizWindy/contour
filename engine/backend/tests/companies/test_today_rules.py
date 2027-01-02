"""Today's tiles' rules (PLAN-V33 T4-1) as pure code: no database, no HubSpot and no Claude.

- Since yesterday starts at 00:00, Melbourne time, on the last working day: on a Monday, Friday.
- Who is coming lists names only, never me, and never a name that is an address or a number.
- A call's note becomes one line, with email addresses and phone numbers blanked.
- My week counts calls from 00:00 on Monday and first meetings from the 1st, Melbourne time.
- My next meeting (PLAN-V41 T1-4) is the first one after today, up to 14 days ahead, by Melbourne
  days; while which meetings are mine can't be told, it says only that.

Made-up people only (Jo Sample, Lee Sample).
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

import pytest

from apps.companies.meeting_store import Entry
from apps.companies.schemas import MeetingFormState
from apps.companies.today import MEETING_DAYS_READ, day_of, next_after, next_meeting_of
from apps.companies.today_store import PeopleNames
from apps.companies.today_tiles import (
    app_link,
    attendees_of,
    just_before,
    note_line,
    pre_read_state,
    shown_name,
    since_window,
    week_window,
)
from core.hubspot.meetings import Meeting
from core.hubspot.people import NO_NAME

# --- Since yesterday's window --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("today", "day", "words"),
    [
        ("2026-11-09", "2026-11-06", "Since Friday"),  # Monday
        ("2026-11-10", "2026-11-09", "Since yesterday"),  # Tuesday
        ("2026-11-11", "2026-11-10", "Since yesterday"),
        ("2026-11-12", "2026-11-11", "Since yesterday"),
        ("2026-11-13", "2026-11-12", "Since yesterday"),  # Friday
        ("2026-11-14", "2026-11-13", "Since yesterday"),  # Saturday: Friday was yesterday
        ("2026-11-15", "2026-11-13", "Since Friday"),  # Sunday
    ],
)
def test_since_yesterday_starts_at_midnight_on_the_last_working_day(
    today: str, day: str, words: str
) -> None:
    window = since_window(datetime.fromisoformat(f"{today}T10:00:00+11:00"))
    assert (window.day.isoformat(), window.words) == (day, words)
    assert window.start == datetime.fromisoformat(f"{day}T00:00:00+11:00")


def test_on_a_monday_it_counts_from_the_start_of_friday_in_melbourne_whatever_utc_says() -> None:
    window = since_window(datetime(2026, 11, 8, 23, 30, tzinfo=UTC))  # 10:30 am Monday, Melbourne
    assert window.start == datetime(2026, 11, 5, 13, 0, tzinfo=UTC)  # 00:00 Friday, Melbourne
    late = since_window(datetime(2026, 11, 9, 12, 59, tzinfo=UTC))  # 11:59 pm Monday, Melbourne
    assert late.start == window.start


def test_the_window_starts_at_midnight_across_daylight_saving() -> None:
    """Melbourne's clocks went forward at 2 am on Sunday 4 Oct 2026: Friday 2 Oct was +10:00."""
    window = since_window(datetime.fromisoformat("2026-10-05T09:00:00+11:00"))
    assert window.start == datetime.fromisoformat("2026-10-02T00:00:00+10:00")


# --- Who is coming, and the pre-read -------------------------------------------------------------


def test_who_is_coming_is_names_only_never_me_each_once() -> None:
    meeting = Meeting(
        id="9201",
        company_id="201",
        owner_id="o1",
        title="Walk-through",
        starts_at=datetime(2026, 11, 4, 10, tzinfo=UTC),
        attendee_owner_ids=["o2", "o1", "o2", "o3"],
        contact_ids=["c1", "c2", "c3", "c1"],
    )
    names = PeopleNames(
        owners={"o1": "Mia Sample", "o2": "Lee Sample"},
        contacts={"c1": "Jo Sample", "c2": NO_NAME, "c3": "jo@sample.com.au"},
    )
    assert [(a.name, a.side) for a in attendees_of(meeting, "o1", names)] == [
        ("Lee Sample", "contour"),
        ("Jo Sample", "client"),
    ]
    # With sign-in off nobody is "me": the owner is on it too.
    assert [a.name for a in attendees_of(meeting, None, names)] == [
        "Mia Sample",
        "Lee Sample",
        "Jo Sample",
    ]


@pytest.mark.parametrize(
    ("name", "shown"),
    [
        ("Jo  Sample", "Jo Sample"),
        (None, None),
        ("  ", None),
        (NO_NAME, None),
        ("jo@sample.com.au", None),
        ("Jo Sample 0412 345 678", None),
    ],
)
def test_a_name_with_an_address_or_a_number_is_left_out(
    name: str | None, shown: str | None
) -> None:
    assert shown_name(name) == shown


@pytest.mark.parametrize(
    ("status", "state"),
    [
        (None, "not_started"),
        ("failed", "not_started"),
        ("drafting", "drafting"),
        ("draft", "ready"),
        ("sent", "ready"),
    ],
)
def test_the_pre_reads_state(status: str | None, state: str) -> None:
    form = (
        None
        if status is None
        else MeetingFormState.model_validate(
            {"id": "6f1c5b3e-8f5e-4d36-9a55-1c2d3e4f5a6b", "status": status}
        )
    )
    assert pre_read_state(form) == state


# --- A call's note on one line -------------------------------------------------------------------


def test_a_calls_note_is_one_line_with_contact_details_blanked_and_cut() -> None:
    assert note_line("Send the floor plan.\n\n  Ring 03 9123 4567") == (
        "Send the floor plan. Ring [number left out]"
    )
    assert note_line("Email jo@sample.com.au the quote") == "Email [email left out] the quote"
    long = note_line("word " * 60)
    assert long is not None and len(long) == 140 and long.endswith("…")
    assert note_line(" \n ") is None and note_line(None) is None


def test_a_link_is_a_page_of_this_app_only() -> None:
    assert app_link("/leads/1") == "/leads/1"
    for elsewhere in ("https://sample.com.au", "//sample.com.au", "/\\sample.com.au", "", None):
        assert app_link(elsewhere) is None


# --- My week's windows ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("now", "week_start", "month_start"),
    [
        ("2026-11-04T20:00:00+11:00", "2026-11-02T00:00:00+11:00", "2026-11-01T00:00:00+11:00"),
        ("2026-11-02T00:00:00+11:00", "2026-11-02T00:00:00+11:00", "2026-11-01T00:00:00+11:00"),
        ("2026-11-08T23:59:00+11:00", "2026-11-02T00:00:00+11:00", "2026-11-01T00:00:00+11:00"),
        # Melbourne's clocks went forward on Sunday 4 Oct 2026: that week began at +10:00
        ("2026-10-07T09:00:00+11:00", "2026-10-05T00:00:00+11:00", "2026-10-01T00:00:00+10:00"),
        ("2026-10-04T09:00:00+11:00", "2026-09-28T00:00:00+10:00", "2026-10-01T00:00:00+10:00"),
    ],
)
def test_my_week_counts_from_monday_and_the_1st_in_melbourne(
    now: str, week_start: str, month_start: str
) -> None:
    window = week_window(datetime.fromisoformat(now))
    assert window.week_start == datetime.fromisoformat(week_start)
    assert window.month_start == datetime.fromisoformat(month_start)


def test_a_window_from_just_before_a_moment_starts_at_it() -> None:
    """Reporting counts `(since, until]`: a meeting at 00:00 on the 1st counts this month, and
    nothing a microsecond before it (the database's finest step) does."""
    first = datetime(2026, 10, 31, 13, tzinfo=UTC)  # 00:00 on Sunday 1 Nov, Melbourne time
    since = just_before(first)
    assert since < first and first - since == timedelta(microseconds=1)


# --- My next meeting (PLAN-V41 T1-4) -------------------------------------------------------------

WEDNESDAY = date(2026, 11, 4)


def ahead(meeting_id: str, at: str) -> Entry:
    """A client meeting at this Melbourne time, like 2026-11-05T10:00."""
    meeting = Meeting(
        id=meeting_id,
        company_id="201",
        title=f"Meeting {meeting_id}",
        starts_at=datetime.fromisoformat(f"{at}:00+11:00").astimezone(UTC),
    )
    return Entry(meeting=meeting, company_name="Sample Logistics Pty Ltd")


@pytest.mark.parametrize(
    ("meetings", "found"),
    [
        ([], None),
        ([("1", "2026-11-04T09:00"), ("2", "2026-11-04T23:59")], None),  # today's, past or not
        ([("1", "2026-11-05T00:00")], "1"),  # tomorrow in Melbourne, still today in UTC
        ([("1", "2026-11-09T10:00"), ("2", "2026-11-06T16:00")], "2"),  # the soonest, in any order
        ([("1", "2026-11-04T17:00"), ("2", "2026-11-12T10:00")], "2"),  # after today's own
        ([("2", "2026-11-06T10:00"), ("1", "2026-11-06T10:00")], "1"),  # at one time, by id
        ([("1", "2026-11-18T23:59")], "1"),  # the 14th day, to its last minute
        ([("1", "2026-11-19T00:00")], None),  # the 15th
    ],
)
def test_my_next_meeting_is_the_first_after_today_up_to_14_days_ahead(
    meetings: Sequence[tuple[str, str]], found: str | None
) -> None:
    entry = next_after([ahead(*one) for one in meetings], WEDNESDAY)
    assert (entry.meeting.id if entry else None) == found


def test_my_meetings_are_read_to_the_end_of_the_14th_day() -> None:
    """From any moment of today, the days read hold the 14th day's last meeting."""
    midnight = datetime.fromisoformat("2026-11-04T00:00:00+11:00")
    last = datetime.fromisoformat("2026-11-18T23:59:00+11:00")
    assert day_of(midnight) == WEDNESDAY
    assert midnight + timedelta(days=MEETING_DAYS_READ) > last


def test_my_next_meeting_says_found_none_or_not_known() -> None:
    friday = ahead("9205", "2026-11-06T09:00")
    found = next_meeting_of([friday], WEDNESDAY, known=True)
    assert found.state == "found" and found.meeting is not None
    assert found.meeting.model_dump() == {
        "title": "Meeting 9205",
        "starts_at": friday.meeting.starts_at,
        "company": {"key": "201", "name": "Sample Logistics Pty Ltd"},
    }
    none = next_meeting_of([], WEDNESDAY, known=True)
    assert (none.state, none.meeting) == ("none", None)
    # One I typed in doesn't make it known: a sooner one in HubSpot could be missing.
    unsure = next_meeting_of([friday], WEDNESDAY, known=False)
    assert (unsure.state, unsure.meeting) == ("not_known", None)
