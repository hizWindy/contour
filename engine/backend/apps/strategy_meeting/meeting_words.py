"""How the meeting and the minutes say their values (PLAN-V38 Part 4). Pure: no database.

A change the meeting agrees keeps its values in one plain form (`agreed_changes.from_value` and
`to_value`): a day as YYYY-MM-DD, an amount in whole dollars ("2400000"), a rating as its number
("4"). The screens and the emails say them in words (`shown`).
"""

from datetime import date, time
from decimal import Decimal, InvalidOperation
from typing import Final

from apps.strategy_meeting.meeting_order import MONTHS, WEEKDAYS

FIELD_LABELS: Final[dict[str, str]] = {
    "close_date": "Close date",
    "amount": "Amount",
    "strategy_date": "Strategy date",
    "rating": "Rating",
}
TASK_DUE_LABEL: Final = "Task's due date"
TASK_CLOSE_LABEL: Final = "Close the task"
DATE_FIELDS: Final = frozenset({"close_date", "strategy_date"})
RATING_MAX: Final = 5
AMOUNT_MAX_DOLLARS: Final = 1_000_000_000  # A$1 billion: the cents column's own limit


def day_words(day: date) -> str:
    """A day as a card says it: "Fri 29 Jan 2027"."""
    return f"{WEEKDAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]} {day.year}"


def money_words(cents: int) -> str:
    """Whole cents said in dollars, with no cents: "A$2,400,000"."""
    return f"A${cents // 100:,}"


def clock_words(at: time) -> str:
    """ "9:00 am", "2:05 pm"."""
    hour = at.hour % 12 or 12
    return f"{hour}:{at.minute:02d} {'am' if at.hour < 12 else 'pm'}"


def read_day(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value.strip()[:10])
    except ValueError:
        return None


def read_dollars(value: str | None) -> int | None:
    """Whole dollars from "2400000", "2,400,000" or "A$2,400,000". None: not an amount."""
    if not value:
        return None
    text = value.strip().upper().removeprefix("A$").removeprefix("$").replace(",", "")
    try:
        amount = Decimal(text)
    except InvalidOperation:
        return None
    if not amount.is_finite() or amount < 0 or amount > AMOUNT_MAX_DOLLARS:
        return None
    return int(amount.to_integral_value())


def read_rating(value: str | None) -> int | None:
    if not value:
        return None
    text = value.strip()
    if text.isascii() and text.isdigit() and 1 <= int(text) <= RATING_MAX:
        return int(text)
    return None


def plain_value(field: str, value: str | None) -> str | None:
    """A value in the one form a change keeps, or None when it isn't one."""
    if field in DATE_FIELDS:
        day = read_day(value)
        return day.isoformat() if day is not None else None
    if field == "amount":
        dollars = read_dollars(value)
        return str(dollars) if dollars is not None else None
    if field == "rating":
        rating = read_rating(value)
        return str(rating) if rating is not None else None
    return None


def shown(field: str | None, value: str | None) -> str | None:
    """A kept value, as the card says it: "Fri 29 Jan 2027", "A$2,400,000", "4 of 5"."""
    if value is None or field is None:
        return value
    if field in DATE_FIELDS or field == "task_due":
        day = read_day(value)
        return day_words(day) if day is not None else value
    if field == "amount":
        dollars = read_dollars(value)
        return money_words(dollars * 100) if dollars is not None else value
    if field == "rating":
        return f"{value} of {RATING_MAX}"
    return value


def done_words(done: int, total: int) -> str:
    """ "5 of 7 done"."""
    return f"{done} of {total} done"
