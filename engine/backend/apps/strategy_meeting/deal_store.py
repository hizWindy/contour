"""Open deals in Contour HQ's copy of HubSpot, as the key projects list adds them (PLAN-V38
choices 8 and 9): the suggested first list, "Add to Key projects" and its search. Read only.

An open deal is one in a stage HubSpot doesn't mark closed (`core.hubspot.deals.active_deals`).
A deal that is on the list is left out. One taken off is kept, with the time it was taken off,
so "Set up Key projects" can leave it unticked. A deal with no company in HubSpot isn't in the
copy at all (choice 10).
"""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Final

from sqlalchemy import Select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Project
from core.hubspot.deals import active_deals
from core.hubspot.models import HubSpotCompany, HubSpotDeal

SEARCH_MAX: Final = 100  # characters of a search


@dataclass(frozen=True)
class OpenDeal:
    """An open deal, its company's name, and when it was taken off the list (None: never on it,
    or never taken off)."""

    deal: HubSpotDeal
    company_name: str | None
    taken_off_at: datetime | None


def _open_deals() -> Select[HubSpotDeal, str | None, datetime | None]:
    """Open deals with their company's name and their project's state, if they ever had one."""
    return (
        active_deals()
        .add_columns(HubSpotCompany.name, Project.removed_at)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .outerjoin(Project, Project.hubspot_deal_id == HubSpotDeal.hubspot_deal_id)
    )


async def open_deal(session: AsyncSession, deal_id: str) -> OpenDeal | None:
    """One open deal, whether or not it is on the list. None: not in the copy, or closed."""
    row = (
        await session.execute(_open_deals().where(HubSpotDeal.hubspot_deal_id == deal_id))
    ).first()
    return OpenDeal(row[0], row[1], row[2]) if row is not None else None


async def not_listed(
    session: AsyncSession,
    *,
    most: int,
    min_amount: Decimal | None = None,
    text: str | None = None,
) -> list[OpenDeal]:
    """Open deals that aren't on the list, the biggest first. `min_amount`: in dollars, at least
    this. `text`: in the deal's or the company's name, in any case."""
    query = _open_deals().where(or_(Project.id.is_(None), Project.removed_at.is_not(None)))
    if min_amount is not None:
        query = query.where(HubSpotDeal.amount_aud >= min_amount)
    words = " ".join((text or "").split())[:SEARCH_MAX]
    if words:
        query = query.where(
            or_(
                HubSpotDeal.name.icontains(words, autoescape=True),
                HubSpotCompany.name.icontains(words, autoescape=True),
            )
        )
    rows = await session.execute(
        query.order_by(
            HubSpotDeal.amount_aud.desc().nulls_last(),
            HubSpotDeal.name,
            HubSpotDeal.hubspot_deal_id,
        ).limit(most)
    )
    return [OpenDeal(deal, company, taken_off) for deal, company, taken_off in rows.all()]
