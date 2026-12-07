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
from datetime import date, datetime, timedelta
from typing import Final

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards.facts import Company, Deal, Meeting, SalesDeal
from apps.dashboards.stages import SALES_PIPELINES, bucket_of
from apps.dashboards.words import day_start, melbourne_day
from core.auth.models import User
from core.bd_counts import CANCELLED as CANCELLED
from core.bd_counts import CopiedCall as CopiedCall
from core.bd_counts import is_cancelled
from core.hubspot.deal_stages import won_stage_sql as _won_stage
from core.hubspot.deal_stages import words_sql as _words_of
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOwner,
)

CHUNK: Final = 5_000  # ids in one IN list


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
            cancelled=is_cancelled(outcome),
        )
        for meeting_id, company, owner, starts_at, outcome in rows.all()
    ]


async def meetings_of(session: AsyncSession, company_ids: Collection[str]) -> list[Meeting]:
    """These companies' meetings in our copy, cancelled ones marked (Leads that worked, PLAN-V35
    T5-6: far fewer rows than every meeting)."""
    found: list[Meeting] = []
    for chunk in _chunks(company_ids):
        rows = await session.execute(
            select(
                HubSpotMeeting.hubspot_id,
                HubSpotMeeting.hubspot_company_id,
                HubSpotMeeting.owner_id,
                HubSpotMeeting.starts_at,
                HubSpotMeeting.outcome,
            ).where(HubSpotMeeting.hubspot_company_id.in_(chunk))
        )
        found += [
            Meeting(
                id=meeting_id,
                company_id=company,
                owner_id=owner,
                starts_at=starts_at,
                cancelled=is_cancelled(outcome),
            )
            for meeting_id, company, owner, starts_at, outcome in rows.all()
        ]
    return found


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


async def account_names(
    session: AsyncSession, user_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, str]:
    """Each account's name, for a claim's row (PLAN-V35 T2-5): never an email address."""
    if not user_ids:
        return {}
    rows = await session.execute(
        select(User.id, User.name).where(User.id.in_(sorted(set(user_ids))))
    )
    return {user_id: name for user_id, name in rows.all() if name}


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
    HubSpot doesn't mark closed, each other one whose close date (or, with none, the day it
    entered its stage) is on or after `since`, and each won one with neither day, which no
    quarter can count, so its notice can say so. Each with its stage's place and flag, and its
    company's last contact (see the module text)."""
    deal, stage, company = HubSpotDeal, HubSpotDealStage, HubSpotCompany
    pipeline = _words_of(deal.pipeline)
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
                and_(
                    deal.close_date.is_(None),
                    deal.stage_entered_at.is_(None),
                    _won_stage(deal.stage),
                ),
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


# --- The laptop's check (T4-4): what our copy holds, as numbers only ----------------------------


@dataclass(frozen=True)
class StageCount:
    """A stage of the Sales or Whales Pipeline, with every deal at it in our copy."""

    pipeline: str
    stage: str
    order: int
    closed: bool  # HubSpot's flag
    deals: int


@dataclass(frozen=True)
class CopyCounts:
    """What our copy of HubSpot holds, as numbers only, for `engine dashboards check`."""

    calls: int
    calls_recent: int  # in the 30 days to now
    calls_owner: int
    calls_company: int
    newest_call: datetime | None
    meetings: int
    meetings_cancelled: int
    meetings_no_company: int
    first_meeting: datetime | None
    last_meeting: datetime | None
    companies: int
    companies_owner: int
    accounts_linked: int  # accounts linked to a HubSpot user, for Just me
    pipelines: dict[str, int]  # each pipeline's label -> its deals in our copy ("" for none)
    stages: list[StageCount]  # the Sales and Whales Pipelines' stages, in order
    stage_unknown: int  # the two pipelines' deals whose stage our copy doesn't know


async def copy_counts(session: AsyncSession, now: datetime) -> CopyCounts:
    """Counts what our copy holds: a few queries over whole tables. No row, name or text leaves
    the database, and nothing is written."""
    call, meeting, company, deal = HubSpotCall, HubSpotMeeting, HubSpotCompany, HubSpotDeal
    calls = (
        await session.execute(
            select(
                func.count(),
                func.count().filter(call.called_at > now - timedelta(days=30)),
                func.count().filter(call.owner_id.is_not(None)),
                func.count().filter(call.hubspot_company_id.is_not(None)),
                func.max(call.called_at),
            ).select_from(call)
        )
    ).one()
    cancelled = func.upper(func.btrim(func.coalesce(meeting.outcome, ""))).in_(sorted(CANCELLED))
    meetings = (
        await session.execute(
            select(
                func.count(),
                func.count().filter(cancelled),
                func.count().filter(meeting.hubspot_company_id.is_(None)),
                func.min(meeting.starts_at),
                func.max(meeting.starts_at),
            ).select_from(meeting)
        )
    ).one()
    companies = (
        await session.execute(
            select(func.count(), func.count().filter(company.owner_id.is_not(None))).select_from(
                company
            )
        )
    ).one()
    linked = await session.scalar(
        select(func.count()).select_from(User).where(User.hubspot_owner_id.is_not(None))
    )
    pipelines = await session.execute(
        select(func.coalesce(deal.pipeline, ""), func.count()).group_by(deal.pipeline)
    )
    stage = HubSpotDealStage
    pipeline = _words_of(stage.pipeline)
    stages = await session.execute(
        select(
            stage.pipeline,
            stage.label,
            stage.display_order,
            stage.closed,
            func.count(deal.hubspot_deal_id),
        )
        .outerjoin(deal, same_stage())
        .where(pipeline.in_(sorted(SALES_PIPELINES)))
        .group_by(stage.pipeline, stage.label, stage.display_order, stage.closed, stage.stage_id)
        .order_by(stage.pipeline, stage.display_order, stage.label)
    )
    deal_pipeline = _words_of(deal.pipeline)
    unknown = await session.scalar(
        select(func.count())
        .select_from(deal)
        .outerjoin(stage, same_stage())
        .where(deal_pipeline.in_(sorted(SALES_PIPELINES)), stage.stage_id.is_(None))
    )
    return CopyCounts(
        calls=calls[0],
        calls_recent=calls[1],
        calls_owner=calls[2],
        calls_company=calls[3],
        newest_call=calls[4],
        meetings=meetings[0],
        meetings_cancelled=meetings[1],
        meetings_no_company=meetings[2],
        first_meeting=meetings[3],
        last_meeting=meetings[4],
        companies=companies[0],
        companies_owner=companies[1],
        accounts_linked=linked or 0,
        pipelines={label: count for label, count in pipelines.all()},
        stages=[
            StageCount(pipeline=pipe, stage=label, order=order, closed=closed, deals=count)
            for pipe, label, order, closed, count in stages.all()
        ],
        stage_unknown=unknown or 0,
    )
