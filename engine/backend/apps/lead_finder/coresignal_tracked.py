"""The Lead Finder's companies for Core Signal's monthly tracking (PLAN-V30 choice 15, T2-3),
through `AppSpec.coresignal_tracked` (core/coresignal/tracked.py).

**Open leads** (TBC with Levi, L4): each company's newest research, not from the test set and not
deleted (PLAN-V34 T1-3: the newest of its leads that aren't in the recycle bin), with a
website, still open (new or watching: not rejected, not sent to HubSpot), not a Drop, and either
tier A or B, or a Watch (the result Watch, or a lead a person put on watch). Tier A reads first,
then B, then Watch.

A watchlist lead (it came from our HubSpot copy) or one matched to a HubSpot company is marked as
a HubSpot company, so the core reads it only while HubSpot companies may go to Core Signal. So is
a lead whose match is still a maybe (`possible_match`): the privacy rule fails closed (PLAN-V30's
review, TBC with Al-khair), until a person settles it on the lead card. Free: one query on the
leads table.
"""

from typing import Final

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.tables import Lead
from core.coresignal.tracked import TrackedCompany, TrackedKind

APP: Final = "lead_finder"
OPEN: Final = ("new", "watching")
MAYBE: Final = "possible_match"  # an unsure HubSpot match, held back like a HubSpot company
TIERS: Final[dict[str | None, TrackedKind]] = {"A": "lead_a", "B": "lead_b"}


async def tracked_leads(session: AsyncSession) -> list[TrackedCompany]:
    """The open leads to read again each month (see the module text)."""
    newest = (
        select(
            Lead.id,
            Lead.company,
            Lead.domain,
            Lead.tier,
            Lead.result,
            Lead.status,
            Lead.origin,
            Lead.hubspot_id,
            Lead.hubspot_status,
        )
        .where(Lead.is_test.is_(False), Lead.deleted_at.is_(None))
        .ext(distinct_on(Lead.company_key))
        .order_by(Lead.company_key, Lead.created_at.desc(), Lead.id)
        .subquery("newest")
    )
    rows = await session.execute(
        select(newest)
        .where(
            newest.c.domain.is_not(None),
            newest.c.status.in_(OPEN),
            newest.c.result != "drop",
            or_(
                newest.c.tier.in_(tuple(key for key in TIERS if key is not None)),
                newest.c.result == "watch",
                newest.c.status == "watching",
            ),
        )
        .order_by(newest.c.domain)
    )
    return [
        TrackedCompany(
            kind=TIERS.get(row.tier, "lead_watch"),
            domain=row.domain,
            hubspot_id=row.hubspot_id,
            from_hubspot=row.origin == "hubspot"
            or row.hubspot_id is not None
            or row.hubspot_status == MAYBE,
            name=row.company,
            link=f"/leads/{row.id}",
            app=APP,
        )
        for row in rows
    ]
