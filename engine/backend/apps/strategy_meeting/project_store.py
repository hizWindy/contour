"""The key projects list's table (`strategy_meeting.projects`), with each project's deal from
Contour HQ's copy of HubSpot. Part 1 reads it; Part 2 adds the list's writes (add, move, take
off) and the grid's reads.
"""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Project
from core.hubspot.models import HubSpotDeal


@dataclass(frozen=True)
class OnList:
    """A project on the list, and its deal as the copy has it (None: not in the copy now)."""

    project: Project
    deal: HubSpotDeal | None


async def on_list(session: AsyncSession) -> list[OnList]:
    """Every project on the list now (never one taken off), by deal name."""
    rows = await session.execute(
        select(Project, HubSpotDeal)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == Project.hubspot_deal_id)
        .where(Project.removed_at.is_(None))
        .order_by(Project.deal_name, Project.id)
    )
    return [OnList(project, deal) for project, deal in rows.all()]
