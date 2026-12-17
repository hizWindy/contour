"""Quarters: 3-month blocks that start on the first day of January, April, July and October.

Shared by Reporting's Sales pipeline (PLAN-V30 T4-2) and the Strategy meeting's key projects
(PLAN-V38 choice 11), so "this quarter" means one thing in both tabs. Pure: days only, no clock.
Whether Contour calls them calendar or financial-year quarters is TBC, so screens name their
months ("Oct to Dec 2026"), never a quarter's number.
"""

from datetime import date, timedelta
from typing import Final

FIRST_MONTHS: Final = (1, 4, 7, 10)


def quarter_start(day: date) -> date:
    """The quarter's first day: 1 Jan, 1 Apr, 1 Jul or 1 Oct."""
    return date(day.year, 3 * ((day.month - 1) // 3) + 1, 1)


def quarter_end(day: date) -> date:
    """The quarter's last day: 31 Mar, 30 Jun, 30 Sep or 31 Dec."""
    start = quarter_start(day)
    if start.month == 10:
        return date(start.year, 12, 31)
    return date(start.year, start.month + 3, 1) - timedelta(days=1)


def next_quarter_start(day: date) -> date:
    """The first day of the quarter after `day`'s."""
    return quarter_end(day) + timedelta(days=1)


def quarter_words(day: date) -> str:
    """`day`'s quarter by its months, like "Oct to Dec 2026"."""
    start, end = quarter_start(day), quarter_end(day)
    return f"{start:%b} to {end:%b} {end.year}"
