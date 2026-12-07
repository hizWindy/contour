"""Working days of a month (PLAN-V35 choice 25): when a month's card statement is due.

A working day is Monday to Friday. Public holidays aren't known (TBC), so a holiday counts as a
working day. Pure code: no clock and no database. Finance and Reporting both use it, so the due
day on the Card coding page, on Today and on the report is one rule.
"""

from datetime import date, timedelta
from typing import Final

SATURDAY: Final = 5


def month_start(day: date) -> date:
    """The first day of the day's month."""
    return day.replace(day=1)


def next_month(day: date) -> date:
    """The first day of the month after the day's month."""
    return date(day.year + 1, 1, 1) if day.month == 12 else date(day.year, day.month + 1, 1)


def previous_month(day: date) -> date:
    """The first day of the month before the day's month."""
    return date(day.year - 1, 12, 1) if day.month == 1 else date(day.year, day.month - 1, 1)


def is_working_day(day: date) -> bool:
    return day.weekday() < SATURDAY


def nth_working_day(month: date, n: int) -> date:
    """The nth working day (Monday to Friday) of this month. `n` starts at 1. A month has at
    least 20, so any n from 1 to 20 stays inside the month."""
    if not 1 <= n <= 20:
        raise ValueError("The working day is a number from 1 to 20")
    day = month_start(month)
    seen = 0
    while True:
        if is_working_day(day):
            seen += 1
            if seen == n:
                return day
        day += timedelta(days=1)


def statement_due(statement_month: date, working_day: int) -> date:
    """When this month's card statement is due: the nth working day of the next month."""
    return nth_working_day(next_month(statement_month), working_day)


def statement_opens(statement_month: date) -> date:
    """The day a month's card statement starts to be asked for: the 1st working day of the next
    month."""
    return nth_working_day(next_month(statement_month), 1)
