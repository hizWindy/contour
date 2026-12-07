"""What Finance tells Reporting (PLAN-V35 T2-5 and T3-5), through core's hook
(`core/dashboard_facts.py`). Reporting never imports this project.

**Card coding** (`card`): how the card lines stand today. Each statement month's lines counted
by step, with its missing receipts: the newest month with a statement, the calendar month before
it, and every older month that still has a line not exported (12 at most). And the spend by
account for the newest month and the month before. Counts, whole cents and an account's code and
name only: never a line's description, a card holder, a note or a receipt. A few small queries.

**Claims**, one reader, `claims`: every claim that isn't paid yet (Sent or Approved), whatever
its age, because money that waits counts however old it is; and every other claim that was sent,
paid or spent in the window. Withdrawn and deleted claims are left out.

Each record holds ids, whole cents, days, the step and the category only. Never what a claim was
for, a note, the send-back note, a receipt, or a person's name: Reporting reads a name from
`core.users` itself.
"""

from datetime import date, datetime
from typing import Final

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance import statement_store
from apps.finance.statement_store import Stats
from apps.finance.tables import Category, Claim, Receipt
from core.claim_flags import OPEN_STATUSES, melbourne_day
from core.dashboard_facts import (
    CardFacts,
    CardMonthFact,
    CardSpendFact,
    ClaimFact,
    DashboardFacts,
)
from core.working_days import previous_month

OPEN_MONTHS_MAX: Final = 12  # the most older months with lines not exported that are told


async def claims(session: AsyncSession, since: datetime, until: datetime) -> list[ClaimFact]:
    """The claims Reporting counts (see the module text), the oldest sent first."""
    since_day = melbourne_day(since)
    has_receipt = exists(select(Receipt.id).where(Receipt.claim_id == Claim.id))
    in_window = or_(
        Claim.status.in_(OPEN_STATUSES),
        and_(Claim.sent_at > since, Claim.sent_at <= until),
        Claim.paid_on >= since_day,
        Claim.spent_on >= since_day,
    )
    found = await session.execute(
        select(
            Claim.id,
            Claim.person_id,
            Claim.status,
            Claim.spent_on,
            Claim.category,
            Category.name,
            Claim.amount_cents,
            Claim.sent_at,
            Claim.paid_on,
            has_receipt.label("has_receipt"),
        )
        .join(Category, Category.key == Claim.category)
        .where(Claim.deleted_at.is_(None), Claim.status != "withdrawn", in_window)
        .order_by(Claim.sent_at, Claim.id)
    )
    return [
        ClaimFact(
            id=str(row.id),
            person_id=row.person_id,
            status=row.status,
            spent_on=row.spent_on,
            category=row.category,
            category_name=row.name,
            amount_cents=row.amount_cents,
            sent_at=row.sent_at,
            paid_on=row.paid_on,
            has_receipt=bool(row.has_receipt),
        )
        for row in found
    ]


def _month_fact(month: date, stats: Stats) -> CardMonthFact:
    return CardMonthFact(
        month=month,
        lines=stats.lines,
        to_code=stats.to_code,
        coded=stats.coded,
        exported=stats.exported,
        missing_receipts=stats.missing_receipts,
    )


async def card(session: AsyncSession, now: datetime) -> CardFacts:
    """How the card lines stand today (see the module text)."""
    today = melbourne_day(now)
    newest = await statement_store.month_stats(session, limit=1)
    if not newest:
        return CardFacts(today=today)
    (this_month,) = newest
    before = previous_month(this_month)
    months = dict(newest)
    months.update(await statement_store.month_stats(session, months=[before], limit=1))
    months.update(await statement_store.open_months(session, limit=OPEN_MONTHS_MAX))
    spend = await statement_store.spend_by_account(session, [this_month, before])
    return CardFacts(
        today=today,
        months=tuple(
            _month_fact(month, stats) for month, stats in sorted(months.items(), reverse=True)
        ),
        spend=tuple(
            CardSpendFact(
                month=month, account_code=code, account_name=name, amount_cents=cents, lines=lines
            )
            for month, code, name, cents, lines in spend
        ),
    )


FACTS: Final = DashboardFacts(app="finance", claims=claims, card=card)
