"""What Finance tells Reporting about its claims (PLAN-V35 T2-5), through core's hook
(`core/dashboard_facts.py`). Reporting never imports this project.

One reader, `claims`: every claim that isn't paid yet (Sent or Approved), whatever its age,
because money that waits counts however old it is; and every other claim that was sent, paid or
spent in the window. Withdrawn and deleted claims are left out.

Each record holds ids, whole cents, days, the step and the category only. Never what a claim was
for, a note, the send-back note, a receipt, or a person's name: Reporting reads a name from
`core.users` itself.
"""

from datetime import datetime
from typing import Final

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.finance.tables import Category, Claim, Receipt
from core.claim_flags import OPEN_STATUSES, melbourne_day
from core.dashboard_facts import ClaimFact, DashboardFacts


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


FACTS: Final = DashboardFacts(app="finance", claims=claims)
