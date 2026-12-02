"""Quarters for the Sales pipeline (PLAN-V30 T4-2, choice 25). Pure code over Melbourne days.

- **A quarter** starts on the first day of January, April, July or October.
- **Days gone** are the whole days before today: on 2 Dec, 62 of the quarter's 92 days are gone,
  so the pace for a $1.5M target is $1.01M (the plan's example). On the quarter's first day
  nothing is gone and the pace is $0, so won this quarter has no status that day (`metrics.py`).
- **The same point last quarter** is as many days after the last quarter's first day, at the same
  time of day: the change on a quarter's KPI compares like with like.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal

from apps.dashboards.words import MELBOURNE, melbourne_day

FIRST_MONTHS = (1, 4, 7, 10)


def quarter_start(day: date) -> date:
    """The quarter's first day: 1 Jan, 1 Apr, 1 Jul or 1 Oct."""
    return date(day.year, 3 * ((day.month - 1) // 3) + 1, 1)


def quarter_end(day: date) -> date:
    """The quarter's last day: 31 Mar, 30 Jun, 30 Sep or 31 Dec."""
    start = quarter_start(day)
    if start.month == 10:
        return date(start.year, 12, 31)
    return date(start.year, start.month + 3, 1) - timedelta(days=1)


def quarter_days(day: date) -> int:
    """How many days the quarter has: 90 to 92."""
    return (quarter_end(day) - quarter_start(day)).days + 1


def days_gone(day: date) -> int:
    """The quarter's whole days before this one: 0 on its first day."""
    return (day - quarter_start(day)).days


def share_gone(now: datetime) -> Decimal:
    """The share of the quarter gone at this moment, 0 to 1, for the pace line."""
    day = melbourne_day(now)
    return Decimal(days_gone(day)) / Decimal(quarter_days(day))


def same_point_last_quarter(now: datetime) -> datetime:
    """The same moment of last quarter: as many days after its first day (its last day at most),
    at the same Melbourne time of day."""
    local = now.astimezone(MELBOURNE)
    start = quarter_start(local.date())
    last = start - timedelta(days=1)
    day = min(quarter_start(last) + timedelta(days=days_gone(local.date())), last)
    return datetime(
        day.year,
        day.month,
        day.day,
        local.hour,
        local.minute,
        local.second,
        local.microsecond,
        tzinfo=MELBOURNE,
    )
