"""The dates in a call note, worked out by code (PLAN-V17 T2-4).

The reader itself lives in the core now (`core/said_when.py`, PLAN-V35 T6-6), so Calendar reads
a day the same way without importing Companies. This module keeps the names Companies' code has
always imported.
"""

from core.said_when import (
    DATE_FORMS,
    FIRST_YEAR,
    LAST_YEAR,
    MONTHS,
    NO_DATE,
    WEEKDAYS,
    Precision,
    Unreadable,
    When,
    next_working_day,
    read_when,
    task_day,
    working_day,
)

__all__ = [
    "DATE_FORMS",
    "FIRST_YEAR",
    "LAST_YEAR",
    "MONTHS",
    "NO_DATE",
    "WEEKDAYS",
    "Precision",
    "Unreadable",
    "When",
    "next_working_day",
    "read_when",
    "task_day",
    "working_day",
]
