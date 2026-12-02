"""Plain words for the Dashboards: days, numbers, money and plurals (PLAN-V30 "Words on screen").

Days are Melbourne days. Numbers come as exact decimals and go out as words a person reads at a
glance: "12", "42%", "A$1.5M", "1.2x", "9 days ago", "on Tue 9 Dec".

Money is written exactly as the website writes it on the same page (`formatMoney` in the
website's `lib/money.ts`, compact, in Australian dollars, no cents), so a card's number and the
sentence under it never read two ways: "A$900K", "A$1.01M", "A$9,800".
"""

from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final
from zoneinfo import ZoneInfo

MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
WHOLE: Final = Decimal("1")
ONE_PLACE: Final = Decimal("0.1")

# Money, as the website's `formatMoney` reads and writes it: millionths of a dollar, short from
# A$10,000 up, with K, M or B.
AUD: Final = "A$"
MICROS: Final = 1_000_000
COMPACT_FROM: Final = 10_000 * MICROS
COMPACT_STEPS: Final[tuple[tuple[int, str], ...]] = ((10**9, "B"), (10**6, "M"), (10**3, "K"))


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


def _micros(value: Decimal) -> int:
    """The amount in millionths of a dollar, rounded half up at the sixth place, as the website
    reads a Decimal string (`parseMoney`)."""
    return int(value.scaleb(6).quantize(WHOLE, rounding=ROUND_HALF_UP))


def _compact(magnitude: int) -> str | None:
    """From A$10,000 up: three figures and K, M or B, like "12.3K", "1.01M" or "150M" (the
    website's `compactDigits`). Half up on the exact amount, trailing zeros dropped, and a round
    up that reaches 1,000 is the next letter: 999,600 is "1M", never "1000K". None under 10,000."""
    if magnitude < COMPACT_FROM:
        return None
    for place, (size, letter) in enumerate(COMPACT_STEPS):
        unit = size * MICROS
        if magnitude < unit:
            continue
        whole_units = magnitude // unit
        places = 0 if whole_units >= 100 else 1 if whole_units >= 10 else 2
        scale = 10**places
        step = unit // scale
        rounded = (magnitude + step // 2) // step
        if rounded >= 1_000 * scale and place > 0:
            return f"1{COMPACT_STEPS[place - 1][1]}"
        fraction = str(rounded % scale).zfill(places).rstrip("0")
        return f"{rounded // scale}{f'.{fraction}' if fraction else ''}{letter}"
    return None


def money_text(value: Decimal) -> str:
    """Australian dollars as the website writes them on a dashboard (see the module text):
    "A$1.01M", "A$1.5M", "A$350K", "A$9,800" or "-A$25K". Under A$10,000 in whole dollars."""
    micros = _micros(value)
    negative = micros < 0
    magnitude = -micros if negative else micros
    short = _compact(magnitude)
    if short is not None:
        return f"{'-' if negative else ''}{AUD}{short}"
    dollars = (magnitude + MICROS // 2) // MICROS
    return f"{'-' if negative and dollars else ''}{AUD}{dollars:,}"


def plural(count: int, one: str, many: str) -> str:
    """The word for this many: "1 lead", "2 leads"."""
    return one if count == 1 else many
