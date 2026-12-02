"""The Core Signal call log in the database, `core.coresignal_calls` (PLAN-V30 T1-2).

`DbLedger` is the client's ledger (core/coresignal/ledger.py). Each write opens its own short
session, so no database connection is held while Core Signal answers. A paid call's room in the
month's budget is checked and taken under a Postgres advisory lock, so two calls at once, in this
backend or from a command line, can't both take the month's last room.

The queries give Admin its numbers: a month's credits, the months by purpose, the newest balance
Core Signal gave, the newest error, and whether Core Signal says the plan's credits are used up.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy import func, literal_column, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.auth.clock import utcnow
from core.coresignal.ledger import Call, CallKind, Month, OverBudget, Purpose, month_of
from core.coresignal.models import CoreSignalCall

# A Postgres advisory lock key: one budget check at a time (the keys in use are listed in
# core/prefs/service.py).
CREDITS_LOCK: Final = 7_244_601
# The month in Melbourne, written into the SQL itself: Postgres groups by an expression only when
# the select and the GROUP BY spell it the same way, which two bound parameters never do.
_LOCAL_MONTH = func.date_trunc(
    literal_column("'month'"),
    func.timezone(literal_column("'Australia/Melbourne'"), CoreSignalCall.at),
)


class DbLedger:
    """The call log in `core.coresignal_calls`, with the month's budget (`monthly_credits`)."""

    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        *,
        monthly_credits: int,
        clock: Callable[[], datetime] = utcnow,
    ) -> None:
        self.sessions = sessions
        self.monthly_credits = monthly_credits
        self.clock = clock

    async def reserve(
        self, kind: CallKind, purpose: Purpose, run_id: uuid.UUID | None, credits: int
    ) -> int | OverBudget:
        now = self.clock()
        month = month_of(now)
        async with self.sessions.begin() as session:
            await session.execute(select(func.pg_advisory_xact_lock(CREDITS_LOCK)))
            used = await month_credits(session, month)
            if used + credits > self.monthly_credits:
                return OverBudget(used, self.monthly_credits, month.next_first)
            row = CoreSignalCall(at=now, purpose=purpose, kind=kind, credits=credits, run_id=run_id)
            session.add(row)
            await session.flush()
            return row.id

    async def finish(self, ticket: int, call: Call) -> None:
        async with self.sessions.begin() as session:
            await session.execute(
                update(CoreSignalCall)
                .where(CoreSignalCall.id == ticket)
                .values(
                    status=call.status,
                    credits=call.credits,
                    credits_left=call.credits_left,
                    error=call.error,
                    ms=call.ms,
                )
            )

    async def record(self, call: Call) -> None:
        async with self.sessions.begin() as session:
            session.add(
                CoreSignalCall(
                    at=call.at,
                    purpose=call.purpose,
                    kind=call.kind,
                    status=call.status,
                    credits=call.credits,
                    credits_left=call.credits_left,
                    error=call.error,
                    run_id=call.run_id,
                    ms=call.ms,
                )
            )


# --- Reading the log -----------------------------------------------------------------------------


async def month_credits(session: AsyncSession, month: Month, purpose: Purpose | None = None) -> int:
    """The month's credits: what was charged, and what paid calls still going may be."""
    query = select(func.coalesce(func.sum(CoreSignalCall.credits), 0)).where(
        CoreSignalCall.at >= month.start, CoreSignalCall.at < month.end
    )
    if purpose is not None:
        query = query.where(CoreSignalCall.purpose == purpose)
    return int(await session.scalar(query) or 0)


@dataclass(frozen=True)
class PurposeMonth:
    """One purpose's calls and credits in one Melbourne month."""

    month: date  # the month's first day
    purpose: str
    calls: int
    credits: int


async def use_by_month(session: AsyncSession, first: Month, last: Month) -> list[PurposeMonth]:
    """Each Melbourne month's calls and credits by purpose, from `first` to `last` included."""
    rows = await session.execute(
        select(
            _LOCAL_MONTH.label("month"),
            CoreSignalCall.purpose,
            func.count().label("calls"),
            func.coalesce(func.sum(CoreSignalCall.credits), 0).label("credits"),
        )
        .where(CoreSignalCall.at >= first.start, CoreSignalCall.at < last.end)
        .group_by(_LOCAL_MONTH, CoreSignalCall.purpose)
    )
    return [
        PurposeMonth(row.month.date(), row.purpose, int(row.calls), int(row.credits))
        for row in rows
    ]


async def newest_balance(session: AsyncSession) -> tuple[int, datetime] | None:
    """The credits Core Signal said were left in its newest answer that said, and when."""
    row = (
        await session.execute(
            select(CoreSignalCall.credits_left, CoreSignalCall.at)
            .where(CoreSignalCall.credits_left.is_not(None))
            .order_by(CoreSignalCall.at.desc(), CoreSignalCall.id.desc())
            .limit(1)
        )
    ).first()
    if row is None or row.credits_left is None:
        return None
    return int(row.credits_left), row.at


PAID_KINDS: Final = ("enrich", "collect", "job_read")  # the calls that cost credits


async def out_of_credits(session: AsyncSession, month: Month) -> bool:
    """Whether Core Signal says the plan's credits are used up (PLAN-V30's review): this month's
    newest paid call that has an answer got a 402, or its newest balance said 0. Health's free
    check is a search, which never says so. A paid read that works afterwards clears it."""
    status = await session.scalar(
        select(CoreSignalCall.status)
        .where(
            CoreSignalCall.kind.in_(PAID_KINDS),
            CoreSignalCall.status.is_not(None),
            CoreSignalCall.at >= month.start,
            CoreSignalCall.at < month.end,
        )
        .order_by(CoreSignalCall.at.desc(), CoreSignalCall.id.desc())
        .limit(1)
    )
    if status == 402:
        return True
    balance = await newest_balance(session)
    return balance is not None and balance[0] == 0


async def newest_error(session: AsyncSession, since: datetime) -> tuple[str, datetime] | None:
    """The newest call since `since` that failed: its error's title, and when."""
    row = (
        await session.execute(
            select(CoreSignalCall.error, CoreSignalCall.at)
            .where(CoreSignalCall.error.is_not(None), CoreSignalCall.at >= since)
            .order_by(CoreSignalCall.at.desc(), CoreSignalCall.id.desc())
            .limit(1)
        )
    ).first()
    if row is None or row.error is None:
        return None
    return str(row.error), row.at
