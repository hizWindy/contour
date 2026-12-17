"""The realistic total's maths (PLAN-V38 T6-6, total_rules.py): chances and slips from the meetings'
copies, the range, and the projects most at risk. Pure: no database, no AI, exact fractions.
Made-up names only (Northwind).
"""

import uuid
from datetime import date, time
from fractions import Fraction

import pytest

from apps.strategy_meeting.cycle import Schedule
from apps.strategy_meeting.total_rules import (
    AtRiskView,
    Held,
    Likely,
    Seen,
    Slips,
    at_risk,
    code_lines,
    likely,
    meetings_left,
    name_of,
    quartile,
    seen_of,
    slips_of,
)

TODAY = date(2026, 12, 17)


def held(on: date, *rows: tuple[str, str, date | None, date | None]) -> Held:
    """A meeting and its copy: each row is (deal, section, strategy date, contract date)."""
    return Held(on, tuple(seen_of(*row) for row in rows))


def test_the_date_that_placed_a_row_is_read_by_its_group() -> None:
    assert seen_of("1", "bd_now", date(2026, 11, 1), date(2027, 2, 1)) == Seen(
        "1", "bd_now", date(2026, 11, 1)
    )
    assert seen_of("1", "bd_now", None, date(2027, 2, 1)) == Seen("1", "bd_now", date(2027, 2, 1))
    assert seen_of("2", "cr_now", date(2026, 11, 1), date(2026, 12, 1)) == Seen(
        "2", "cr_now", date(2026, 12, 1)
    )


def test_chances_and_slips_come_from_meetings_in_a_row_in_one_quarter() -> None:
    first = held(
        date(2026, 10, 6),
        ("1", "bd_now", date(2026, 11, 1), None),  # moves inside the quarter: no slip
        ("2", "cr_now", None, date(2026, 12, 1)),  # moves to January: a slip
        ("3", "bd_now", None, date(2026, 12, 20)),  # taken off by the next: no chance
        ("4", "bd_next", None, date(2027, 2, 1)),  # next quarter: no chance
        ("5", "cr_now", None, None),  # no date: no chance
        ("6", "cr_now", None, date(2026, 12, 5)),  # its date is cleared: no slip
    )
    second = held(
        date(2026, 10, 13),
        ("1", "bd_now", date(2026, 11, 10), None),
        ("2", "cr_next", None, date(2027, 1, 15)),
        ("4", "bd_next", None, date(2027, 2, 1)),
        ("5", "cr_now", None, None),
        ("6", "cr_now", None, None),
    )
    third = held(date(2026, 10, 20), ("1", "bd_now", date(2026, 11, 10), None))
    next_quarter = held(date(2027, 1, 5), ("1", "bd_now", date(2027, 4, 1), None))
    found = slips_of([third, next_quarter, first, second])  # in any order
    assert found == Slips(
        meetings=4,
        first_on=date(2026, 10, 6),
        pairs=2,
        chances=4,
        slipped=1,
        rates=(Fraction(1, 3),),  # the second pair has 1 chance: too few for the spread
    )
    assert found.rate == Fraction(1, 4)
    assert slips_of([]) == Slips(0, None, 0, 0, 0, ())
    assert slips_of([]).rate is None


@pytest.mark.parametrize(
    ("values", "q", "found"),
    [
        ([], Fraction(1, 4), Fraction(0)),
        ([Fraction(1, 2)], Fraction(3, 4), Fraction(1, 2)),
        (
            [Fraction(1, 2), Fraction(0), Fraction(1), Fraction(1, 4)],
            Fraction(1, 4),
            Fraction(3, 16),
        ),
        (
            [Fraction(1, 2), Fraction(0), Fraction(1), Fraction(1, 4)],
            Fraction(3, 4),
            Fraction(5, 8),
        ),
    ],
)
def test_a_quartile_falls_between_two_neighbours(
    values: list[Fraction], q: Fraction, found: Fraction
) -> None:
    assert quartile(values, q) == found


def slips(meetings: int = 12, *rates: Fraction) -> Slips:
    return Slips(meetings, date(2026, 9, 15), 11, 40, 4, rates)


RATES = (Fraction(0), Fraction(1, 10), Fraction(1, 5), Fraction(1, 2))


def test_the_range_from_the_slips() -> None:
    found = likely([1_000_000_000, 700_000_000, None], slips(12, *RATES), 2)
    # Lower quartile 3/40, upper 11/40. A$17M x (29/40)^2 = A$8,935,625 and x (37/40)^2 =
    # A$14,545,625, each to the nearest A$10,000.
    assert found == Likely(
        low_cents=894_000_000,
        high_cents=1_455_000_000,
        total_cents=1_700_000_000,
        worst_rate=Fraction(11, 40),
        best_rate=Fraction(3, 40),
        left=2,
    )


@pytest.mark.parametrize(
    ("values", "found_slips", "left"),
    [
        ([1_000_000_000], slips(11, *RATES), 2),  # 11 meetings: not yet
        ([1_000_000_000], slips(12, *RATES[:3]), 2),  # 3 pairs to learn the spread from
        ([None, 0], slips(12, *RATES), 2),  # nothing this quarter
        ([], slips(26, *RATES), 1),
    ],
)
def test_no_range_before_12_meetings_or_with_too_little(
    values: list[int | None], found_slips: Slips, left: int
) -> None:
    assert likely(values, found_slips, left) is None


def test_the_high_end_is_never_more_than_the_total() -> None:
    found = likely([1_234_567_890], slips(12, *([Fraction(0)] * 4)), 3)
    assert found is not None
    assert (found.low_cents, found.high_cents) == (1_234_567_890, 1_234_567_890)
    one = likely([1_000_000_000], slips(12, *RATES), 0)  # never fewer than one meeting left
    assert one is not None and one.left == 1


def test_the_meetings_left_this_quarter() -> None:
    weekly = Schedule(day="tuesday", at=time(9, 0), every="weekly")
    assert meetings_left(weekly, date(2026, 12, 22), date(2026, 12, 31)) == 2  # 22 and 29 Dec
    assert meetings_left(weekly, date(2026, 10, 6), date(2026, 12, 31)) == 13
    assert meetings_left(weekly, date(2027, 1, 5), date(2026, 12, 31)) == 1  # never fewer


def view(
    name: str,
    *,
    company: str | None = "Northwind",
    moves: int = 0,
    passed: bool = False,
    day: date | None = None,
    quiet: int | None = None,
    cents: int | None = 100_000_000,
) -> AtRiskView:
    return AtRiskView(
        project_id=uuid.uuid4(),
        company_name=company,
        deal_name=name,
        cents=cents,
        date_kind="close",
        day=day,
        passed=passed,
        moves=moves,
        quiet_days=quiet,
    )


def test_the_projects_most_at_risk_and_their_signs() -> None:
    views = [
        view("Northwind fit-out", moves=2, quiet=5),
        view("Level 4", company="Northwind Labs", passed=True, day=date(2026, 12, 5)),
        view("Northwind store", quiet=20),
        view("Northwind HQ", moves=1, passed=True, day=date(2026, 12, 1)),
        view("Northwind annex", quiet=13),  # under the quiet days: no sign
    ]
    found = at_risk(views, TODAY, quiet_days=14)
    assert [(name_of(risk.view), risk.sign, risk.words) for risk in found] == [
        ("Northwind fit-out", "moved", "date moved 2 times"),
        ("Northwind HQ", "moved", "date moved once"),
        ("Northwind Labs Level 4", "passed", "contract date passed on 5 Dec"),
    ]
    found = at_risk(views, TODAY, quiet_days=14, most=5)
    assert [risk.words for risk in found][3:] == ["quiet for 20 days"]
    assert at_risk([view("Northwind annex")], TODAY, quiet_days=14) == []


def test_a_project_is_named_by_its_company_once() -> None:
    assert name_of(view("Northwind fit-out")) == "Northwind fit-out"
    assert name_of(view("Level 4", company="Northwind Labs")) == "Northwind Labs Level 4"
    assert name_of(view("Level 4", company=None)) == "Level 4"


def test_codes_own_lines_under_why() -> None:
    found = likely([1_000_000_000, 700_000_000], slips(12, *RATES), 2)
    assert found is not None
    risks = at_risk(
        [
            view("Northwind fit-out", moves=2),
            view("Level 4", company="Northwind Labs", passed=True, day=date(2026, 12, 5)),
        ],
        TODAY,
        quiet_days=21,
    )
    assert code_lines(found, slips(12, *RATES), risks, TODAY) == [
        "Each project counts by its chance of staying in this quarter, learned from the 12 "
        "meetings since 15 Sep.",
        "4 of 40 dates slipped out of their quarter by the next meeting, and 2 meetings are "
        "left this quarter.",
        "Most at risk: Northwind fit-out (date moved 2 times) and Northwind Labs Level 4 "
        "(contract date passed on 5 Dec).",
    ]
    one = likely([1_000_000_000], slips(12, *RATES), 1)
    assert one is not None
    assert code_lines(one, slips(12, *RATES), [], TODAY)[1].endswith(
        "and 1 meeting is left this quarter."
    )
    assert len(code_lines(one, slips(12, *RATES), [], TODAY)) == 2
