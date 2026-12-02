"""Plain words for the Dashboards: days, numbers, money and plurals (PLAN-V30 "Words on screen").

Days are Melbourne days. Numbers come as exact decimals and go out as words a person reads at a
glance: "12", "42%", "$1.5M", "1.2x", "9 days ago", "on Tue 9 Dec".
"""

from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final
from zoneinfo import ZoneInfo

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
WHOLE: Final = Decimal("1")
ONE_PLACE: Final = Decimal("0.1")
TWO_PLACES: Final = Decimal("0.01")


def melbourne_day(at: datetime) -> date:
    """The day it is in Melbourne at that moment."""
    return at.astimezone(MELBOURNE).date()


def day_start(day: date) -> datetime:
    """Midnight in Melbourne at the start of that day."""
    return datetime(day.year, day.month, day.day, tzinfo=MELBOURNE)


def days_between(earlier: datetime, later: datetime) -> int:
    """Whole Melbourne days from one moment's day to the other's (0 on the same day)."""
    return (melbourne_day(later) - melbourne_day(earlier)).days


def short_day(day: date) -> str:
    """Like "9 Dec"."""
    return f"{day.day} {day:%b}"


def ago(at: datetime, now: datetime) -> str:
    """When something was, from now: "today", "yesterday" or "9 days ago"."""
    days = days_between(at, now)
    if days <= 0:
        return "today"
    if days == 1:
        return "yesterday"
    return f"{days} days ago"


def day_ago(day: date, today: date) -> str:
    """How long ago a day was, from today: "today", "yesterday" or "9 days ago"."""
    days = (today - day).days
    if days <= 0:
        return "today"
    if days == 1:
        return "yesterday"
    return f"{days} days ago"


def on_day(at: datetime, now: datetime) -> str:
    """When something is or was, for a meeting: "today", "tomorrow", "yesterday" or "on Tue 9
    Dec"."""
    days = days_between(now, at)
    if days == 0:
        return "today"
    if days == 1:
        return "tomorrow"
    if days == -1:
        return "yesterday"
    day = melbourne_day(at)
    return f"on {day:%a} {short_day(day)}"


def next_working_day(now: datetime) -> date:
    """The next Monday to Friday after today, in Melbourne. Public holidays aren't known (TBC)."""
    day = melbourne_day(now) + timedelta(days=1)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day


def whole(value: Decimal) -> Decimal:
    return value.quantize(WHOLE, rounding=ROUND_HALF_UP)


def count_text(value: Decimal | int) -> str:
    """A count, like "12" or "1,204". A share of one, like 0.9 a week, keeps its place."""
    number = Decimal(value)
    if number == whole(number):
        return f"{int(whole(number)):,}"
    return f"{number.quantize(ONE_PLACE, rounding=ROUND_HALF_UP):,}"


def percent_text(value: Decimal) -> str:
    """A share out of 100, like "42%"."""
    return f"{int(whole(value))}%"


def ratio_text(value: Decimal) -> str:
    """A ratio with one place, like "1.2x" or "0.8x"."""
    return f"{value.quantize(ONE_PLACE, rounding=ROUND_HALF_UP):,}x"


def money_text(value: Decimal) -> str:
    """Australian dollars at a glance: "$1.01M", "$1.5M", "$350k" or "$900". Millions keep two
    places, so a quarter's pace reads as the plan has it ($1.01M)."""
    sign = "-" if value < 0 else ""
    size = abs(value)
    if whole(size / 1_000) >= 1_000:  # $999,600 is "$1M", never "$1000k"
        millions = (size / 1_000_000).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        text = f"{millions:f}".rstrip("0").rstrip(".")
        return f"{sign}${text}M"
    if whole(size) >= 1_000:
        return f"{sign}${int(whole(size / 1_000))}k"
    return f"{sign}${int(whole(size))}"


def plural(count: int, one: str, many: str) -> str:
    """The word for this many: "1 lead", "2 leads"."""
    return one if count == 1 else many
