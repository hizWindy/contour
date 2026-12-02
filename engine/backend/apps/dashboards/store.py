"""The Dashboards' reads of our HubSpot copy and the accounts (PLAN-V30 T3-1, T4-1, T4-2).

Core tables only (`core.hubspot_*`, `core.users`). Another project's tables are read through
core's hook (`gather.py`), never here. Reads only: ids, times, owners, amounts, stages, and the
names a row shows. No email address or phone number is read, and no deal's own text.

**A deal's last contact** (Sales' quiet deals) is counted as Today and the Deals tab count it
(the Companies project's `deals/checks.deal_facts` and `store.deals_to_nudge`): the newest of the
deal's last contacted, and its company's last contacted and last activity, as Melbourne days. A
test keeps the two the same. Whether a deal is open is HubSpot's own flag on its stage, as on the
Deals tab (`core.hubspot.deals`).
"""

import uuid
from collections.abc import Collection, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards.facts import Company, Deal, Meeting, SalesDeal
from apps.dashboards.stages import SALES_PIPELINES, bucket_of
from apps.dashboards.words import day_start, melbourne_day
from core.auth.models import User
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOwner,
    HubSpotOwnerTeam,
)

CHUNK: Final = 5_000  # ids in one IN list
CANCELLED: Final = frozenset({"CANCELED", "CANCELLED"})  # HubSpot's meeting outcome


@dataclass(frozen=True)
class CopiedCall:
    """A call in our HubSpot copy."""

    id: str
    company_id: str | None
    owner_id: str | None
    at: datetime
    contact_id: str | None


@dataclass(frozen=True)
class CreatedCompany:
    """A company HubSpot got on a day, with its owner."""

    id: str
    created: date
    owner_id: str


def _chunks(ids: Collection[str]) -> Iterator[list[str]]:
    ordered = sorted(ids)
    for start in range(0, len(ordered), CHUNK):
        yield ordered[start : start + CHUNK]


async def hubspot_calls(
    session: AsyncSession, since: datetime, until: datetime
) -> list[CopiedCall]:
    """The calls in our copy made after `since`, up to `until`."""
    rows = await session.execute(
        select(
            HubSpotCall.hubspot_id,
            HubSpotCall.hubspot_company_id,
            HubSpotCall.owner_id,
            HubSpotCall.called_at,
            HubSpotCall.hubspot_contact_id,
        ).where(HubSpotCall.called_at > since, HubSpotCall.called_at <= until)
    )
    return [
        CopiedCall(id=call_id, company_id=company, owner_id=owner, at=at, contact_id=contact)
        for call_id, company, owner, at, contact in rows.all()
        if at is not None
    ]


async def meetings(session: AsyncSession) -> list[Meeting]:
    """Every meeting in our copy (it keeps 90 days back to 60 ahead), cancelled ones marked."""
    rows = await session.execute(
        select(
            HubSpotMeeting.hubspot_id,
            HubSpotMeeting.hubspot_company_id,
            HubSpotMeeting.owner_id,
            HubSpotMeeting.starts_at,
            HubSpotMeeting.outcome,
        )
    )
    return [
        Meeting(
            id=meeting_id,
            company_id=company,
            owner_id=owner,
            starts_at=starts_at,
            cancelled=(outcome or "").strip().upper() in CANCELLED,
        )
        for meeting_id, company, owner, starts_at, outcome in rows.all()
    ]


async def created_companies(session: AsyncSession, first: date, last: date) -> list[CreatedCompany]:
    """The companies HubSpot got from day `first` to day `last`, that have an owner. One with no
    owner yet (like a company HubSpot made from a contact's email) isn't a lead anyone works."""
    rows = await session.execute(
        select(
            HubSpotCompany.hubspot_id, HubSpotCompany.created_in_hubspot, HubSpotCompany.owner_id
        ).where(
            HubSpotCompany.created_in_hubspot >= first,
            HubSpotCompany.created_in_hubspot <= last,
            HubSpotCompany.owner_id.is_not(None),
        )
    )
    return [
        CreatedCompany(id=company_id, created=created, owner_id=owner)
        for company_id, created, owner in rows.all()
        if created is not None and owner
    ]


async def companies(session: AsyncSession, ids: Collection[str]) -> dict[str, Company]:
    """These companies from our copy, by id. One our copy doesn't have is left out."""
    found: dict[str, Company] = {}
    for chunk in _chunks(ids):
        rows = await session.execute(
            select(
                HubSpotCompany.hubspot_id,
                HubSpotCompany.name,
                HubSpotCompany.owner_id,
                HubSpotCompany.hubspot_url,
            ).where(HubSpotCompany.hubspot_id.in_(chunk))
        )
        for company_id, name, owner, url in rows.all():
            found[company_id] = Company(id=company_id, name=name, owner_id=owner, hubspot_url=url)
    return found


async def deals(session: AsyncSession, company_ids: Collection[str]) -> list[Deal]:
    """These companies' deals in our copy, with the day each was opened."""
    found: list[Deal] = []
    for chunk in _chunks(company_ids):
        rows = await session.execute(
            select(
                HubSpotDeal.hubspot_deal_id,
                HubSpotDeal.hubspot_company_id,
                HubSpotDeal.created_in_hubspot,
            ).where(HubSpotDeal.hubspot_company_id.in_(chunk))
        )
        found += [
            Deal(id=deal_id, company_id=company, opened=opened)
            for deal_id, company, opened in rows.all()
        ]
    return found


async def owner_names(session: AsyncSession) -> dict[str, str]:
    """Every owner's name in our copy, by id (Contour has a few dozen)."""
    rows = await session.execute(select(HubSpotOwner.owner_id, HubSpotOwner.name))
    return {owner_id: name for owner_id, name in rows.all() if name}


async def team_owners(session: AsyncSession, team_name: str) -> frozenset[str]:
    """The owners in the HubSpot team with this name (case and spaces don't matter), less the
    archived ones. Empty when HubSpot has no such team."""
    wanted = " ".join(team_name.split()).lower()
    rows = await session.execute(
        select(HubSpotOwnerTeam.owner_id)
        .join(HubSpotOwner, HubSpotOwner.owner_id == HubSpotOwnerTeam.owner_id, isouter=True)
        .where(
            func.lower(
                func.btrim(func.regexp_replace(HubSpotOwnerTeam.team_name, r"\s+", " ", "g"))
            )
            == wanted,
            HubSpotOwner.archived.is_not(True),
        )
    )
    return frozenset(owner for owner in rows.scalars().all() if owner)


async def owner_links(session: AsyncSession, user_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Each account's HubSpot owner (PLAN-V17 T1-4), for the accounts linked to one."""
    if not user_ids:
        return {}
    rows = await session.execute(
        select(User.id, User.hubspot_owner_id).where(
            User.id.in_(sorted(set(user_ids))), User.hubspot_owner_id.is_not(None)
        )
    )
    return {user_id: owner for user_id, owner in rows.all() if owner}


# --- The Sales pipeline's deals (T4-2) ---------------------------------------------------------


def last_contact_day(
    deal_contacted: date | None,
    company_contacted: date | None,
    company_activity: datetime | None,
) -> date | None:
    """The newest of the deal's last contacted, and its company's last contacted and last
    activity (a Melbourne day): when anyone last talked to the company, as Today counts it."""
    days = [
        day
        for day in (
            deal_contacted,
            company_contacted,
            melbourne_day(company_activity) if company_activity is not None else None,
        )
        if day is not None
    ]
    return max(days) if days else None


async def sales_deals(session: AsyncSession, since: date) -> list[SalesDeal]:
    """The Sales and Whales Pipelines' deals the Sales pipeline may count: each one in a stage
    HubSpot doesn't mark closed, and each other one whose close date (or, with none, the day it
    entered its stage) is on or after `since`. Each with its stage's place and flag, and its
    company's last contact (see the module text)."""
    deal, stage, company = HubSpotDeal, HubSpotDealStage, HubSpotCompany
    # The pipeline's label in lower case with single spaces, as `stages.words_of` has it.
    pipeline = func.lower(func.btrim(func.regexp_replace(deal.pipeline, r"\s+", " ", "g")))
    rows = await session.execute(
        select(
            deal.hubspot_deal_id,
            deal.name,
            deal.hubspot_company_id,
            deal.pipeline,
            deal.stage,
            stage.display_order,
            stage.closed,
            deal.amount_aud,
            deal.close_date,
            deal.created_in_hubspot,
            deal.stage_entered_at,
            deal.owner_id,
            deal.last_contacted.label("deal_contacted"),
            deal.hubspot_url,
            company.last_contacted.label("company_contacted"),
            company.last_activity.label("company_activity"),
        )
        .select_from(deal)
        .outerjoin(stage, same_stage())
        .outerjoin(company, company.hubspot_id == deal.hubspot_company_id)
        .where(
            pipeline.in_(sorted(SALES_PIPELINES)),
            or_(
                stage.closed.is_(False),
                deal.close_date >= since,
                and_(deal.close_date.is_(None), deal.stage_entered_at >= day_start(since)),
            ),
        )
        .order_by(deal.hubspot_deal_id)
    )
    return [
        SalesDeal(
            id=row.hubspot_deal_id,
            name=row.name,
            company_id=row.hubspot_company_id,
            pipeline=row.pipeline,
            stage=row.stage,
            stage_order=row.display_order,
            bucket=bucket_of(row.stage, row.closed),
            amount=row.amount_aud,
            close_date=row.close_date,
            created=row.created_in_hubspot,
            stage_entered=row.stage_entered_at,
            owner_id=row.owner_id,
            last_contact=last_contact_day(
                row.deal_contacted, row.company_contacted, row.company_activity
            ),
            hubspot_url=row.hubspot_url,
        )
        for row in rows.all()
    ]


async def stages_known(session: AsyncSession) -> bool:
    """Our copy holds the pipelines' stages: a sync saved them (an export doesn't)."""
    found = await session.scalar(select(HubSpotDealStage.pipeline_id).limit(1))
    return found is not None
