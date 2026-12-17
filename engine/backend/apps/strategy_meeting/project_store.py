"""The key projects list's tables (`strategy_meeting.projects` and its history,
`strategy_meeting.project_changes`), with each project's deal from Contour HQ's copy of HubSpot.
Part 1 reads the list; Part 2 adds the grid's reads and the list's writes (add, move, take off),
each with its line in the history.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import NAME_MAX, Project, ProjectChange
from core.hubspot.models import HubSpotCompany, HubSpotDeal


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


# --- Part 2: the grid's reads --------------------------------------------------------------------


@dataclass(frozen=True)
class Listed:
    """A project on the list, its deal as the copy has it, and the deal's company's name and
    city (None: not in the copy now)."""

    project: Project
    deal: HubSpotDeal | None
    company_name: str | None
    city: str | None


def _with_company() -> Select[Project, HubSpotDeal, str, str | None]:
    return (
        select(Project, HubSpotDeal, HubSpotCompany.name, HubSpotCompany.city)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == Project.hubspot_deal_id)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
    )


async def listed(session: AsyncSession) -> list[Listed]:
    """Every project on the list now, with its deal and company, by deal name."""
    rows = await session.execute(
        _with_company().where(Project.removed_at.is_(None)).order_by(Project.deal_name, Project.id)
    )
    return [Listed(project, deal, name, city) for project, deal, name, city in rows.all()]


async def listed_by_ids(
    session: AsyncSession, project_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, Listed]:
    """These projects, on the list or taken off since, with their deal and company, by id."""
    if not project_ids:
        return {}
    rows = await session.execute(_with_company().where(Project.id.in_(project_ids)))
    return {
        project.id: Listed(project, deal, name, city) for project, deal, name, city in rows.all()
    }


async def by_id(
    session: AsyncSession, project_id: uuid.UUID, *, lock: bool = False
) -> Project | None:
    """A project by its id, on the list or not. `lock`: held until the commit, for a change."""
    query = select(Project).where(Project.id == project_id)
    found: Project | None = await session.scalar(query.with_for_update() if lock else query)
    return found


async def by_deal(session: AsyncSession, deal_id: str, *, lock: bool = False) -> Project | None:
    """The project for a HubSpot deal, on the list or once on it."""
    query = select(Project).where(Project.hubspot_deal_id == deal_id)
    found: Project | None = await session.scalar(query.with_for_update() if lock else query)
    return found


async def by_deals(session: AsyncSession, deal_ids: list[str]) -> dict[str, Project]:
    """The projects for these deals, on the list or once on it, by deal id."""
    if not deal_ids:
        return {}
    rows = await session.scalars(select(Project).where(Project.hubspot_deal_id.in_(deal_ids)))
    return {project.hubspot_deal_id: project for project in rows}


async def count_on_list(session: AsyncSession) -> int:
    found = await session.scalar(
        select(func.count()).select_from(Project).where(Project.removed_at.is_(None))
    )
    return int(found or 0)


async def history(
    session: AsyncSession, project_id: uuid.UUID, *, most: int
) -> list[ProjectChange]:
    """A project's changes, newest first."""
    rows = await session.scalars(
        select(ProjectChange)
        .where(ProjectChange.project_id == project_id)
        .order_by(ProjectChange.changed_at.desc(), ProjectChange.id)
        .limit(most)
    )
    return list(rows)


# --- Part 2: the list's writes -------------------------------------------------------------------


def note(
    session: AsyncSession,
    project_id: uuid.UUID,
    field: str,
    before: str | None,
    after: str | None,
    *,
    by: uuid.UUID | None,
    via: str,
    at: datetime,
    update_id: uuid.UUID | None = None,
) -> None:
    """Adds one line to the list's history (`tables.PROJECT_FIELDS`, `tables.CHANGE_VIA`).
    `update_id`: the status update it came from (`via` update)."""
    session.add(
        ProjectChange(
            project_id=project_id,
            changed_by=by,
            changed_at=at,
            field=field,
            from_value=before,
            to_value=after,
            via=via,
            update_id=update_id,
        )
    )


def _clean(name: str | None) -> str | None:
    """A name as the table keeps it: on one line, trimmed and cut to fit. None when empty."""
    return " ".join((name or "").split())[:NAME_MAX].strip() or None


def names_of(deal_name: str, company_name: str | None) -> tuple[str, str | None]:
    """A deal's and company's names as the table keeps them. A deal with no name is kept as
    "Deal" (the table needs one)."""
    return _clean(deal_name) or "Deal", _clean(company_name)


async def refresh_names(session: AsyncSession) -> int:
    """Saves the copy's deal and company names on every project still in it, so a row reads right
    if its deal leaves the copy. A name the copy doesn't have keeps the one saved. It isn't a
    change to the list: no history, no new version. The caller commits."""
    rows = await session.execute(
        select(
            Project.id,
            Project.deal_name,
            Project.company_name,
            HubSpotDeal.name,
            HubSpotCompany.name,
        )
        .join(HubSpotDeal, HubSpotDeal.hubspot_deal_id == Project.hubspot_deal_id)
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
    )
    changed = 0
    for project_id, kept_deal, kept_company, deal_name, company_name in rows.all():
        deal, company = _clean(deal_name) or kept_deal, _clean(company_name) or kept_company
        if (deal, company) != (kept_deal, kept_company):
            await session.execute(
                update(Project)
                .where(Project.id == project_id)
                .values(deal_name=deal, company_name=company)
                .execution_options(synchronize_session=False)
            )
            changed += 1
    return changed
