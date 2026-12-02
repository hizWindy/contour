"""My accounts' picks for Core Signal's monthly tracking (PLAN-V30 choice 15, T2-3), through
`AppSpec.coresignal_tracked` (core/coresignal/tracked.py).

Each HubSpot owner's newest list of picks (`companies.account_picks`), with each company's website
from our HubSpot copy. Every pick is a HubSpot company, so the core reads none of them while
HubSpot companies may not go to Core Signal (TBC with Levi). Which companies is TBC with Levi
(L4). Free: one query.
"""

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.accounts.models import AccountPick
from core.coresignal.tracked import TrackedCompany
from core.hubspot.models import HubSpotCompany


async def tracked_picks(session: AsyncSession) -> list[TrackedCompany]:
    """Every owner's newest picks, best first, each company once."""
    newest = (
        select(AccountPick.owner_id, func.max(AccountPick.month).label("month"))
        .group_by(AccountPick.owner_id)
        .subquery("newest")
    )
    rows = await session.execute(
        select(
            AccountPick.hubspot_id,
            AccountPick.company_name,
            HubSpotCompany.domain,
            HubSpotCompany.name,
        )
        .join(
            newest,
            and_(AccountPick.owner_id == newest.c.owner_id, AccountPick.month == newest.c.month),
        )
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == AccountPick.hubspot_id)
        .order_by(AccountPick.rank, AccountPick.hubspot_id)
    )
    found: dict[str, TrackedCompany] = {}
    for row in rows:
        found.setdefault(
            row.hubspot_id,
            TrackedCompany(
                kind="pick",
                domain=row.domain,
                hubspot_id=row.hubspot_id,
                from_hubspot=True,
                name=row.name or row.company_name,
            ),
        )
    return list(found.values())
