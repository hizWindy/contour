"""The key projects list's code rules (PLAN-V38 T2-1, choices 8 to 14), each with a table of
cases: quarters, sections, money and totals, moved dates, the "Talk about these first" reasons and
cards, what changed since the last meeting, and a mapped field's text. Pure: no database.

Today is Thursday 17 Dec 2026: this quarter is Oct to Dec 2026, the next Jan to Mar 2027.
"""

import uuid
from datetime import date
from decimal import Decimal

import pytest

from apps.strategy_meeting.rules import (
    GROUP_SECTIONS,
    SECTION_NAMES,
    Candidate,
    Change,
    ChangeCounts,
    Copy,
    GroupKey,
    Quarters,
    Reason,
    SectionKey,
    Signals,
    Total,
    cents_of,
    change_words,
    changes_of,
    count_changes,
    date_moves,
    day_in,
    flag_in,
    group_in,
    group_of_pipeline,
    pick_cards,
    place,
    rating_in,
    reasons_of,
    short_day,
    total_of,
    value_change,
)
from apps.strategy_meeting.tables import CENTS_MAX, SECTIONS
from core.quarters import next_quarter_start, quarter_end, quarter_start, quarter_words

TODAY = date(2026, 12, 17)
QUARTERS = Quarters.of(TODAY)


def test_quarters_are_three_months_from_january_april_july_and_october() -> None:
    assert (QUARTERS.this_first, QUARTERS.this_last) == (date(2026, 10, 1), date(2026, 12, 31))
    assert (QUARTERS.next_first, QUARTERS.next_last) == (date(2027, 1, 1), date(2027, 3, 31))
    assert (QUARTERS.this_words, QUARTERS.next_words) == ("Oct to Dec 2026", "Jan to Mar 2027")
    assert [quarter_words(date(2027, month, 9)) for month in (2, 5, 8, 11)] == [
        "Jan to Mar 2027",
        "Apr to Jun 2027",
        "Jul to Sep 2027",
        "Oct to Dec 2027",
    ]
    assert next_quarter_start(date(2027, 3, 31)) == date(2027, 4, 1)
    assert (quarter_start(date(2027, 5, 20)), quarter_end(date(2027, 5, 20))) == (
        date(2027, 4, 1),
        date(2027, 6, 30),
    )


def test_the_sections_are_the_tables_and_the_sheets() -> None:
    assert tuple(SECTION_NAMES) == SECTIONS
    assert [key for keys in GROUP_SECTIONS.values() for key in keys] == list(SECTIONS)
    assert SECTION_NAMES["cr_now"] == "To contract this quarter"
    assert SECTION_NAMES["bd_focus"] == "Focus follow-up projects"


@pytest.mark.parametrize(
    ("group", "focus", "strategy_on", "close_on", "section", "passed", "after_next"),
    [
        # CR goes by its close date ("Contract by").
        ("cr", False, None, date(2026, 12, 22), "cr_now", False, False),
        ("cr", False, date(2027, 6, 1), date(2026, 12, 22), "cr_now", False, False),
        ("cr", False, None, date(2027, 2, 1), "cr_next", False, False),
        ("cr", False, None, date(2026, 12, 17), "cr_now", False, False),  # today isn't past
        ("cr", False, None, date(2026, 12, 31), "cr_now", False, False),  # the quarter's last day
        ("cr", False, None, date(2027, 1, 1), "cr_next", False, False),
        # A date in the past stays in this quarter, flagged, even from an earlier quarter.
        ("cr", False, None, date(2026, 12, 5), "cr_now", True, False),
        ("cr", False, None, date(2026, 6, 30), "cr_now", True, False),
        # No date, or one after next quarter: next quarter, with its date shown.
        ("cr", False, None, None, "cr_next", False, False),
        ("cr", False, None, date(2027, 4, 1), "cr_next", False, True),
        ("cr", False, None, date(2028, 1, 9), "cr_next", False, True),
        # BD goes by its strategy date when it has one, else its close date.
        ("bd", False, date(2026, 12, 22), date(2027, 5, 1), "bd_now", False, False),
        ("bd", False, date(2027, 2, 22), date(2026, 12, 20), "bd_next", False, False),
        ("bd", False, None, date(2026, 12, 20), "bd_now", False, False),
        ("bd", False, date(2026, 11, 30), None, "bd_now", True, False),
        ("bd", False, None, None, "bd_next", False, False),
        ("bd", False, date(2027, 7, 1), None, "bd_next", False, True),
        # Focus follow-up sits in its own section, whatever its date. Its marks stay.
        ("bd", True, date(2026, 12, 22), None, "bd_focus", False, False),
        ("bd", True, None, None, "bd_focus", False, False),
        ("bd", True, date(2026, 11, 30), None, "bd_focus", True, False),
        ("bd", True, None, date(2027, 9, 1), "bd_focus", False, True),
        # Focus follow-up is BD only: a CR project marked so goes by its date.
        ("cr", True, None, date(2026, 12, 22), "cr_now", False, False),
    ],
)
def test_each_project_has_one_section_by_its_date(
    group: GroupKey,
    focus: bool,
    strategy_on: date | None,
    close_on: date | None,
    section: SectionKey,
    passed: bool,
    after_next: bool,
) -> None:
    placed = place(group, focus, strategy_on, close_on, QUARTERS)
    assert (placed.section, placed.date_passed, placed.after_next) == (section, passed, after_next)
    wanted = strategy_on if group == "bd" and strategy_on is not None else close_on
    assert placed.day == wanted
    assert placed.kind == ("strategy" if group == "bd" and strategy_on else "close")


@pytest.mark.parametrize(
    ("value", "cents"),
    [
        (None, None),
        (Decimal("2100000.00"), 210_000_000),
        (Decimal("1.505"), 151),  # half a cent goes up
        (Decimal(0), 0),
        (2_100_000, 210_000_000),
        ("2100000", 210_000_000),
        ("2,100,000", 210_000_000),
        ("A$2.1M", 210_000_000),
        ("$850k", 85_000_000),
        ("2.1 million", 210_000_000),
        ("AUD 1,250,000.50", 125_000_050),
        # Anything that isn't an amount counts as no value: it never breaks a total.
        ("TBC", None),
        ("", None),
        ("about 2M", None),
        ("2.1.1", None),
        ("-5", None),
        ("1e6", None),
        (Decimal("-1"), None),
        (Decimal("NaN"), None),
        (Decimal("Infinity"), None),
        (Decimal("1E+30"), None),
        (Decimal(CENTS_MAX) / 100 + 1, None),
        (True, None),
    ],
)
def test_a_value_is_whole_cents_or_none(
    value: Decimal | int | str | None, cents: int | None
) -> None:
    assert cents_of(value) == cents


def test_every_total_is_the_sum_of_its_rows_and_odd_values_never_break_one() -> None:
    values: list[Decimal | int | str | None] = [
        Decimal("2100000"),
        "TBC",  # typed as text: no value
        None,
        "A$1.5M",
        Decimal("NaN"),
        Decimal("-40000"),
        Decimal("399999.99"),
    ]
    rows = [cents_of(value) for value in values]
    total = total_of(rows)
    assert total == Total(count=7, cents=210_000_000 + 150_000_000 + 39_999_999, no_value=4)
    assert total.cents == sum(row for row in rows if row is not None)
    first, second = total_of(rows[:3]), total_of(rows[3:])
    assert first.plus(second) == total
    assert total_of([]) == Total(0, 0, 0)


@pytest.mark.parametrize(
    ("values", "moves"),
    [
        ([], 0),
        ([date(2026, 12, 12)], 0),
        ([date(2026, 12, 12), date(2026, 12, 12)], 0),
        ([date(2026, 12, 12), date(2026, 12, 22)], 1),
        ([date(2026, 12, 12), date(2026, 12, 22), date(2027, 1, 5)], 2),
        ([date(2026, 12, 12), None, date(2026, 12, 22)], 1),  # an empty date isn't a move
        ([None, date(2026, 12, 12), None], 0),
        ([date(2026, 12, 12), date(2026, 12, 22), date(2026, 12, 12)], 2),  # back again counts
    ],
)
def test_a_date_moves_each_time_it_differs_from_the_one_before(
    values: list[date | None], moves: int
) -> None:
    assert date_moves(values) == moves


def signals(**changes: object) -> Signals:
    values: dict[str, object] = {
        "put_first": False,
        "date_kind": "close",
        "day": date(2027, 2, 1),
        "day_from": "HubSpot",
        "history": (),
        "last_activity": date(2026, 12, 15),
        "created_on": date(2026, 6, 1),
        "has_next_action": True,
        "next_action_on": date(2026, 12, 20),
        "next_action_from": "Contour HQ",
    }
    values.update(changes)
    return Signals(**values)  # type: ignore[arg-type]


def reasons(**changes: object) -> list[tuple[str, str, str]]:
    found = reasons_of(signals(**changes), TODAY, quiet_weeks=3, moved_times=2)
    return [(reason.kind, reason.words, reason.source) for reason in found]


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({}, []),  # nothing to talk about first
        (
            {"day": date(2026, 12, 5)},
            [("date_passed", "Contract by passed 12 days ago.", "HubSpot: contract by 5 Dec")],
        ),
        (
            {"day": date(2026, 12, 16)},
            [("date_passed", "Contract by passed yesterday.", "HubSpot: contract by 16 Dec")],
        ),
        (
            {"date_kind": "strategy", "day": date(2026, 11, 30), "day_from": "Contour HQ"},
            [
                (
                    "date_passed",
                    "Strategy date passed 17 days ago.",
                    "Contour HQ: strategy date 30 Nov",
                )
            ],
        ),
        (
            {"next_action_on": date(2026, 12, 12)},
            [
                (
                    "late_action",
                    "Its next action is 5 days late.",
                    "Contour HQ: action due 12 Dec, still open",
                )
            ],
        ),
        (
            {"history": (date(2026, 12, 12), date(2026, 12, 22)), "day": date(2027, 1, 5)},
            [
                (
                    "moved",
                    "Contract by moved 2 times.",
                    "HubSpot: contract by was 12 Dec, then 22 Dec, now 5 Jan 2027",
                )
            ],
        ),
        ({"history": (date(2027, 2, 1),)}, []),  # the same date: no move
        (
            {"last_activity": date(2026, 11, 26)},
            [
                (
                    "quiet",
                    "No calls, emails or meetings for 21 days.",
                    "HubSpot: last activity on 26 Nov",
                )
            ],
        ),
        ({"last_activity": date(2026, 11, 27)}, []),  # 20 days: not 3 weeks yet
        (
            {"last_activity": None},
            [
                (
                    "quiet",
                    "No calls, emails or meetings in HubSpot yet.",
                    "HubSpot: no activity on the deal",
                )
            ],
        ),
        ({"last_activity": None, "created_on": date(2026, 12, 10)}, []),  # a new deal
        ({"last_activity": None, "created_on": None}, []),  # nothing to go on
        (
            {"has_next_action": False, "next_action_on": None},
            [
                (
                    "no_next_action",
                    "No next action.",
                    "Contour HQ and HubSpot: no next action or next step",
                )
            ],
        ),
        (
            {"put_first": True},
            [
                (
                    "put_first",
                    "The last meeting asked to talk about it first.",
                    "Contour HQ: put first for this meeting",
                )
            ],
        ),
    ],
)
def test_code_writes_each_reason_to_talk_about_a_project_first(
    changes: dict[str, object], expected: list[tuple[str, str, str]]
) -> None:
    assert reasons(**changes) == expected


def test_reasons_come_strongest_first() -> None:
    found = reasons(
        put_first=True,
        day=date(2026, 12, 5),
        next_action_on=date(2026, 12, 12),
        last_activity=date(2026, 11, 1),
        history=(date(2026, 11, 20), date(2026, 11, 28)),
    )
    assert [kind for kind, _, _ in found] == [
        "put_first",
        "date_passed",
        "late_action",
        "moved",
        "quiet",
    ]


def candidate(name: str, *kinds: str, cents: int | None = None) -> Candidate:
    return Candidate(
        uuid.uuid5(uuid.NAMESPACE_URL, name),
        tuple(Reason(kind, f"{kind}.", "") for kind in kinds),  # type: ignore[arg-type]
        cents,
        name,
    )


def test_the_cards_are_the_put_first_then_the_most_reasons_up_to_the_rule() -> None:
    cards = pick_cards(
        [
            candidate("Northwind quiet", "quiet", cents=900_000_000),
            candidate("Northwind nothing"),
            candidate("Northwind two", "date_passed", "no_next_action", cents=100),
            candidate("Northwind passed big", "date_passed", cents=500_000_000),
            candidate("Northwind passed small", "date_passed", cents=100_000_000),
            candidate("Northwind first", "put_first"),
            candidate("Northwind late", "late_action", cents=None),
        ],
        3,
    )
    assert [card.name for card in cards] == [
        "Northwind first",  # put first by the last meeting, on top of the rule's number
        "Northwind two",  # two reasons
        "Northwind passed big",  # a passed date, then the bigger value
        "Northwind passed small",
    ]
    assert pick_cards([candidate("Northwind nothing")], 4) == []


def test_what_changed_since_the_last_meeting() -> None:
    then = Copy("9", "bd_now", 380_000_000, date(2026, 12, 12), date(2027, 2, 1))
    assert changes_of(None, then) == (Change("new"),)
    assert changes_of(then, then) == ()
    now = Copy("9", "bd_next", 420_000_000, date(2026, 12, 22), date(2027, 2, 1))
    found = changes_of(then, now)
    assert [change.kind for change in found] == ["value", "strategy_on", "section"]
    assert value_change(found) == 40_000_000
    assert found[1] == Change("strategy_on", from_on=date(2026, 12, 12), to_on=date(2026, 12, 22))
    appeared = changes_of(Copy("9", "bd_now", None, None, None), Copy("9", "bd_now", 5, None, None))
    assert appeared[0].value_up and value_change(appeared) is None
    gone = changes_of(Copy("9", "bd_now", 5, None, None), Copy("9", "bd_now", None, None, None))
    assert not gone[0].value_up


def test_the_tiles_words_count_each_kind_once_a_project() -> None:
    rows = [
        (Change("new"),),
        (Change("new"),),
        (Change("value", from_cents=1, to_cents=2), Change("close_on")),
        (Change("value", from_cents=None, to_cents=2),),
        (Change("strategy_on"), Change("close_on")),
        (Change("value", from_cents=5, to_cents=2), Change("section")),
        (),
    ]
    counts = count_changes(rows, taken_off=1)
    assert counts == ChangeCounts(
        projects=6,
        new=2,
        taken_off=1,
        values_up=2,
        values_down=1,
        dates_moved=2,
        sections_moved=1,
    )
    assert change_words(counts) == (
        "2 new, 1 taken off, 2 values up, 1 value down, 2 dates moved and 1 moved section."
    )
    assert change_words(ChangeCounts(new=2, values_up=2, dates_moved=2)) == (
        "2 new, 2 values up and 2 dates moved."
    )
    assert change_words(ChangeCounts(dates_moved=1)) == "1 date moved."
    assert change_words(ChangeCounts()) == "Nothing changed."


@pytest.mark.parametrize(
    ("pipeline", "group"),
    [
        ("Whales Pipeline", "bd"),
        ("  whales   pipeline ", "bd"),
        ("Sales Pipeline", "cr"),
        ("sales pipeline", "cr"),
        ("Partners", "bd"),
        (None, "bd"),
    ],
)
def test_a_deal_starts_in_a_group_guessed_from_its_pipeline(
    pipeline: str | None, group: str
) -> None:
    assert group_of_pipeline(pipeline) == group


def test_a_mapped_fields_text() -> None:
    assert [group_in(text) for text in ("BD", "Client relations", "cr ", "sales", None)] == [
        "bd",
        "cr",
        "cr",
        None,
        None,
    ]
    assert [flag_in(text) for text in ("Yes", "true", "0", "off", "maybe", None)] == [
        True,
        True,
        False,
        False,
        None,
        None,
    ]
    assert [rating_in(text) for text in ("4", "4.0", "4/5", "3 of 5", "6", "four", None)] == [
        4,
        4,
        4,
        3,
        None,
        None,
        None,
    ]
    assert day_in("2026-12-22") == date(2026, 12, 22)
    assert day_in("2026-12-22T00:00:00+00:00") == date(2026, 12, 22)
    assert day_in("1798502400000") == date(2026, 12, 29)  # HubSpot's milliseconds
    assert [day_in(text) for text in ("", None, "22/12/2026", "soon", "9" * 30)] == [None] * 5


def test_a_day_on_the_page() -> None:
    assert short_day(date(2026, 12, 5), TODAY) == "5 Dec"
    assert short_day(date(2027, 1, 5), TODAY) == "5 Jan 2027"
