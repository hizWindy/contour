"""Working days of a month (PLAN-V35 choice 25): the card statement's due day."""

from datetime import date

import pytest

from core.working_days import (
    next_month,
    nth_working_day,
    previous_month,
    statement_due,
    statement_opens,
)


@pytest.mark.parametrize(
    ("month", "n", "day"),
    [
        (date(2026, 12, 1), 1, date(2026, 12, 1)),  # December 2026 starts on a Tuesday
        (date(2026, 12, 1), 5, date(2026, 12, 7)),  # Tue, Wed, Thu, Fri, then Monday
        (date(2026, 12, 17), 5, date(2026, 12, 7)),  # any day of the month names the month
        (date(2026, 8, 1), 1, date(2026, 8, 3)),  # August 2026 starts on a Saturday
        (date(2026, 8, 1), 5, date(2026, 8, 7)),
        (date(2026, 11, 1), 1, date(2026, 11, 2)),  # November 2026 starts on a Sunday
        (date(2027, 2, 1), 20, date(2027, 2, 26)),  # the shortest month still has 20
    ],
)
def test_the_nth_working_day_skips_weekends(month: date, n: int, day: date) -> None:
    assert nth_working_day(month, n) == day


@pytest.mark.parametrize("n", [0, -1, 21])
def test_a_working_day_outside_1_to_20_is_refused(n: int) -> None:
    with pytest.raises(ValueError, match="1 to 20"):
        nth_working_day(date(2026, 12, 1), n)


def test_months_roll_over_the_year() -> None:
    assert next_month(date(2026, 12, 15)) == date(2027, 1, 1)
    assert next_month(date(2026, 1, 31)) == date(2026, 2, 1)
    assert previous_month(date(2027, 1, 9)) == date(2026, 12, 1)
    assert previous_month(date(2026, 3, 31)) == date(2026, 2, 1)


def test_a_statement_is_due_on_the_nth_working_day_of_the_next_month() -> None:
    november = date(2026, 11, 1)
    assert statement_opens(november) == date(2026, 12, 1)
    assert statement_due(november, 5) == date(2026, 12, 7)
    assert statement_due(november, 1) == date(2026, 12, 1)
    # December's is due in January: the 1st is a Friday, so the 5th working day is the 7th.
    assert statement_due(date(2026, 12, 1), 5) == date(2027, 1, 7)
