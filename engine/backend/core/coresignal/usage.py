"""Core Signal's use, for Admin (PLAN-V30 choices 11 and 12): this month's credits against the
month's budget, the months before by purpose, Core Signal's own balance and the newest error.

All of it is read from the call log (`core.coresignal_calls`), so it is free and asks Core
Signal nothing. A month is a Melbourne calendar month. The budget's level is `ok`, `amber` from
80% of the budget, and `stopped` once a company read (14 credits) no longer fits: paid company
reads then wait for next month. `GET /coresignal/usage` (core/api/coresignal.py) sends it, and
Admin's Health row (core/health/checks.py) says it in words.
"""

from datetime import date, datetime
from typing import Final, Literal

from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.models import OutModel
from core.coresignal import calls
from core.coresignal.client import CREDITS_PER_COMPANY
from core.coresignal.ledger import PURPOSES, Purpose, month_before, month_of

AMBER_PER_CENT: Final = 80
Level = Literal["ok", "amber", "stopped"]


class PurposeUse(OutModel):
    purpose: Purpose
    calls: int = Field(description="Requests to Core Signal, free and paid")
    credits: int = Field(description="Credits charged, and held by paid calls still going")


class MonthUse(OutModel):
    month: str = Field(examples=["2026-12"], description="A Melbourne calendar month")
    calls: int
    credits: int
    by_purpose: list[PurposeUse] = Field(
        description="Every purpose, in a fixed order: research, trigger, tracking, check, alerts"
    )


class CoreSignalUsage(OutModel):
    month: str = Field(examples=["2026-12"], description="This Melbourne calendar month")
    budget: int = Field(description="The most credits a month may use, set on the server")
    used: int = Field(description="This month's credits so far, paid calls still going included")
    left: int = Field(description="What is left of the month's budget")
    used_per_cent: int = Field(description="`used` as a share of `budget`, rounded down")
    level: Level = Field(
        description="ok; amber from 80% of the budget; stopped once a company read (14 credits) "
        "no longer fits, so paid company reads wait for next month"
    )
    starts_again: date = Field(description="The first day of next month, when the budget resets")
    credits_left: int | None = Field(
        description="Core Signal's own count of the account's credits, from its newest answer "
        "that gave it (each paid answer does). Empty before the first"
    )
    credits_left_at: datetime | None
    last_error: str | None = Field(
        description="This month's newest failed call, in plain words",
        examples=["Too many requests to Core Signal"],
    )
    last_error_at: datetime | None
    words: str = Field(examples=["660 used of 2,000 this month."])
    months: list[MonthUse] = Field(description="This month first, then the months before it")


def level_of(used: int, budget: int) -> Level:
    """`stopped` once a company read no longer fits, `amber` from 80%, else `ok`."""
    if used + CREDITS_PER_COMPANY > budget:
        return "stopped"
    if used * 100 >= AMBER_PER_CENT * budget:
        return "amber"
    return "ok"


def per_cent(used: int, budget: int) -> int:
    """`used` as a whole per cent of `budget`, rounded down. 100 for a budget of 0."""
    return 100 if budget <= 0 else used * 100 // budget


def usage_words(used: int, budget: int) -> str:
    """ "660 used of 2,000 this month." """
    return f"{used:,} used of {budget:,} this month."


async def usage_of(
    session: AsyncSession, *, budget: int, now: datetime, months: int = 3
) -> CoreSignalUsage:
    """This month's use and the `months` before it all together (`months` counts this one)."""
    this = month_of(now)
    first = this
    for _ in range(max(1, months) - 1):
        first = month_before(first)
    rows = await calls.use_by_month(session, first, this)
    balance = await calls.newest_balance(session)
    error = await calls.newest_error(session, this.start)
    listed: list[MonthUse] = []
    month = this
    while True:
        here = {row.purpose: row for row in rows if row.month == month.first}
        by_purpose = [
            PurposeUse(
                purpose=purpose,
                calls=here[purpose].calls if purpose in here else 0,
                credits=here[purpose].credits if purpose in here else 0,
            )
            for purpose in PURPOSES
        ]
        listed.append(
            MonthUse(
                month=month.name,
                calls=sum(item.calls for item in by_purpose),
                credits=sum(item.credits for item in by_purpose),
                by_purpose=by_purpose,
            )
        )
        if month.first <= first.first:
            break
        month = month_before(month)
    used = listed[0].credits
    return CoreSignalUsage(
        month=this.name,
        budget=budget,
        used=used,
        left=max(0, budget - used),
        used_per_cent=per_cent(used, budget),
        level=level_of(used, budget),
        starts_again=this.next_first,
        credits_left=balance[0] if balance else None,
        credits_left_at=balance[1] if balance else None,
        last_error=error[0] if error else None,
        last_error_at=error[1] if error else None,
        words=usage_words(used, budget),
        months=listed,
    )
