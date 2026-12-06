"""Every Core Signal call, written down, and the month's credit budget (PLAN-V30 choice 12).

**The log.** Each request to Core Signal, free or paid, is one row: when, why (`Purpose`), what
kind of call (`CallKind`), Core Signal's answer, the credits it was charged, the credits Core
Signal says are left (`x-credits-remaining`), the error's title in our own words, and the run
that asked, if any. The client (`client.HttpCoreSignal`) writes every row itself, so no caller
can forget one; the caller only says the purpose.

**The month's budget.** Before a paid call, this month's credits so far and the call's own must
fit `coresignal_monthly_credits`. If they don't, nothing is written and nothing is sent: the
client raises `CoreSignalMonthSpent`. If they do, the call is written down at once as going,
with its credits counted, so two calls at once can't both take the last room. When the answer
comes, the row says what was really charged: only a 200 is charged, and a timeout keeps its
credits, since it may have been. A row that never gets its answer (the backend stopped mid-call)
keeps them too. A month is a Melbourne calendar month, like the other monthly caps.

`DbLedger` (core/coresignal/calls.py) keeps the rows in `core.coresignal_calls`. `MemoryLedger`
keeps them in memory, for tests and the fake backend, with the same budget rule.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Final, Literal, Protocol
from zoneinfo import ZoneInfo

from core.auth.clock import utcnow

# Why a call was made. The caller passes it: research (a Lead Finder research's growth numbers),
# trigger (PLAN-V30 T2-2), tracking (T2-3), check (Admin's Health row), alerts (T2-5) and
# contacts (Get email on a click, PLAN-V34 T5-3).
Purpose = Literal["research", "trigger", "tracking", "check", "alerts", "contacts"]
# What kind of call it was. contact: one person's work email (PLAN-V34 T5-3).
CallKind = Literal["search", "enrich", "collect", "job_search", "job_read", "subscribe", "contact"]
# Both in a fixed order, the order Admin lists them in (a test keeps them equal to the types).
PURPOSES: Final[tuple[Purpose, ...]] = (
    "research",
    "trigger",
    "tracking",
    "check",
    "alerts",
    "contacts",
)
CALL_KINDS: Final[tuple[CallKind, ...]] = (
    "search",
    "enrich",
    "collect",
    "job_search",
    "job_read",
    "subscribe",
    "contact",
)

MONTH_ZONE: Final = ZoneInfo("Australia/Melbourne")  # Melbourne months, like the other caps


@dataclass(frozen=True)
class Month:
    """One Melbourne calendar month: [start, end) in UTC, and its first day."""

    first: date
    start: datetime
    end: datetime

    @property
    def name(self) -> str:
        """Like 2026-12."""
        return f"{self.first:%Y-%m}"

    @property
    def next_first(self) -> date:
        """The first day of the month after, when the budget starts again."""
        return self.end.astimezone(MONTH_ZONE).date()


def month_of(moment: datetime) -> Month:
    """The Melbourne calendar month `moment` falls in."""
    local = moment.astimezone(MONTH_ZONE)
    first = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    following = (first + timedelta(days=32)).replace(day=1)
    return Month(first.date(), first.astimezone(UTC), following.astimezone(UTC))


def month_before(month: Month) -> Month:
    """The Melbourne calendar month before `month`."""
    return month_of(month.start - timedelta(days=1))


@dataclass(frozen=True)
class Call:
    """What one request to Core Signal did, for its row in the log."""

    kind: CallKind
    purpose: Purpose
    run_id: uuid.UUID | None
    at: datetime  # when it was sent
    status: int | None  # Core Signal's HTTP status. None: no answer (a timeout, or no connection)
    credits: int  # charged: the price for a 200, and for a timeout (it may have been), else 0
    credits_left: int | None  # Core Signal's own count after it, when the answer said
    error: str | None  # the error's title in our own words. None when it went well
    ms: int  # how long it took


@dataclass(frozen=True)
class OverBudget:
    """A paid call that doesn't fit this month's budget. Nothing was written or sent."""

    used: int  # this month's credits so far, calls still going included
    budget: int
    starts_again: date  # the first day of next month


class Ledger(Protocol):
    """Where every call is written down. The client never lets a failure here stop a call:
    `finish` and `record` may raise, and the client only logs it. `reserve` may raise too, when
    the budget can't be read: then the paid call isn't sent."""

    async def reserve(
        self, kind: CallKind, purpose: Purpose, run_id: uuid.UUID | None, credits: int
    ) -> int | OverBudget:
        """Before a paid call: this month's credits and `credits` must fit the budget. If they
        do, the call is written down as going, with `credits` counted, and its row's id comes
        back for `finish`. If they don't, nothing is written and `OverBudget` says why."""
        ...

    async def finish(self, ticket: int, call: Call) -> None:
        """After a paid call: what it was really charged, and how it went."""
        ...

    async def record(self, call: Call) -> None:
        """After a free call: its row."""
        ...


# --- In memory, for tests and the fake backend ------------------------------------------------


@dataclass
class CallRow:
    """One row of `MemoryLedger`. `done` is False while the call is going."""

    kind: CallKind
    purpose: Purpose
    run_id: uuid.UUID | None
    at: datetime
    credits: int
    status: int | None = None
    credits_left: int | None = None
    error: str | None = None
    ms: int | None = None
    done: bool = False


@dataclass
class MemoryLedger:
    """The log in memory, with the same budget rule as the database's. `monthly_credits` None
    means no budget. `fail` makes every write raise, to prove a broken log never stops a call."""

    monthly_credits: int | None = None
    clock: Callable[[], datetime] = utcnow
    rows: list[CallRow] = field(default_factory=list)
    fail: bool = False

    def used(self, month: Month, purpose: Purpose | None = None) -> int:
        """The month's credits, calls still going included."""
        return sum(
            row.credits
            for row in self.rows
            if month.start <= row.at < month.end and purpose in (None, row.purpose)
        )

    async def reserve(
        self, kind: CallKind, purpose: Purpose, run_id: uuid.UUID | None, credits: int
    ) -> int | OverBudget:
        if self.fail:
            raise RuntimeError("the log is broken")
        now = self.clock()
        month = month_of(now)
        used = self.used(month)
        if self.monthly_credits is not None and used + credits > self.monthly_credits:
            return OverBudget(used, self.monthly_credits, month.next_first)
        self.rows.append(CallRow(kind, purpose, run_id, now, credits))
        return len(self.rows) - 1

    async def finish(self, ticket: int, call: Call) -> None:
        if self.fail:
            raise RuntimeError("the log is broken")
        row = self.rows[ticket]
        row.status, row.credits, row.credits_left = call.status, call.credits, call.credits_left
        row.error, row.ms, row.done = call.error, call.ms, True

    async def record(self, call: Call) -> None:
        if self.fail:
            raise RuntimeError("the log is broken")
        self.rows.append(
            CallRow(
                call.kind,
                call.purpose,
                call.run_id,
                call.at,
                call.credits,
                status=call.status,
                credits_left=call.credits_left,
                error=call.error,
                ms=call.ms,
                done=True,
            )
        )
