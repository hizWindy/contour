"""A claim's flags, by code (PLAN-V35 choice 17): the one place that says what each means.

Finance (`apps/finance`) shows them on its lists, and Reporting's Claims module
(`apps/dashboards`) counts them as "Problems to check". Neither project imports the other, so the
rule lives here, as shared counts do in `core/bd_counts.py`. Pure code: no database, no clock of
its own.

- `no_receipt`: the claim has no receipt.
- `over_limit`: its amount is more than the claim limit (the `claim_limit_aud` setting, A$500 to
  start, TBC in the side-by-side week). A claim of exactly the limit is not over it.
- `waiting`: it is not paid yet (sent or approved) and was sent 8 or more Melbourne days ago
  (`WAIT_DAYS`). Days are counted in Melbourne days: sent at 11 pm on the 1st, it has waited 1 day
  from midnight, and 8 days on the 9th.

The first two are facts about the claim, so they show on a paid claim too. `waiting` only shows
while someone still has to act.
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal, get_args
from zoneinfo import ZoneInfo

Flag = Literal["no_receipt", "over_limit", "waiting"]
FLAGS: Final[tuple[Flag, ...]] = get_args(Flag)
FLAG_WORDS: Final[dict[Flag, str]] = {
    "no_receipt": "No receipt",
    "over_limit": "Over the limit",
    "waiting": "Waiting 8 days",
}

WAIT_DAYS: Final = 8  # the words on screen say "Waiting 8 days", so this is not a setting
OPEN_STATUSES: Final = ("sent", "approved")  # not paid yet, and with Finance
MELBOURNE: Final = ZoneInfo("Australia/Melbourne")
CENTS: Final = Decimal(100)


def melbourne_day(at: datetime) -> date:
    """The day it is in Melbourne at that moment."""
    return at.astimezone(MELBOURNE).date()


def days_waited(sent_at: datetime, now: datetime) -> int:
    """Whole Melbourne days from the day a claim was sent to today (0 on the same day)."""
    return max((melbourne_day(now) - melbourne_day(sent_at)).days, 0)


def waiting_before(now: datetime, days: int = WAIT_DAYS) -> datetime:
    """A claim sent before this moment has waited `days` Melbourne days or more: midnight in
    Melbourne at the start of the day `days - 1` days ago, in UTC. So the database can pick the
    waiting claims with one comparison, and agrees with `days_waited`."""
    first_too_new = melbourne_day(now) - timedelta(days=days - 1)
    start = datetime(first_too_new.year, first_too_new.month, first_too_new.day, tzinfo=MELBOURNE)
    return start.astimezone(UTC)


def limit_cents(limit_aud: Decimal) -> int:
    """The claim limit in whole cents."""
    return int((Decimal(limit_aud) * CENTS).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def flags_of(
    *,
    status: str,
    amount_cents: int,
    has_receipt: bool,
    sent_at: datetime,
    now: datetime,
    limit: int,
) -> tuple[Flag, ...]:
    """A claim's flags, in `FLAGS`' order (see the module text). `limit` is in cents."""
    found: list[Flag] = []
    if not has_receipt:
        found.append("no_receipt")
    if amount_cents > limit:
        found.append("over_limit")
    if status in OPEN_STATUSES and days_waited(sent_at, now) >= WAIT_DAYS:
        found.append("waiting")
    return tuple(found)


def words(flags: Sequence[Flag]) -> list[str]:
    """The flags as the words on screen."""
    return [FLAG_WORDS[flag] for flag in flags]
