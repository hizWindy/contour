"""What the monthly check reads (PLAN-V38 T6-3, AI task 7, "Keep the list right"): Contour HQ's
copy of HubSpot around the open deals and the projects on the list. Read only.

- **Each deal:** its company, value, pipeline, stage and whether HubSpot marks that stage closed
  (None while our copy doesn't know the stage), when it was made, and its next step.
- **Each company:** its industry, size (HubSpot's employees and LinkedIn's Australian staff),
  city, lifecycle stage, description, its offices and the soonest lease end from today on.
- **The work with each company** over the last 180 days (TBC): calls (and how many connected)
  and meetings held, with the last of each, and the job titles of the people on the deal.

Never a contact's name, email address or phone number: only counts, days and job titles.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Final

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.evidence_store import NOT_HELD
from apps.strategy_meeting.rules import cents_of
from core.ai_notes import strip_contacts
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOffice,
)

TITLES_MOST: Final = 5  # job titles of the people on one deal
TITLE_MAX: Final = 80


@dataclass(frozen=True)
class DealFacts:
    """One deal in the copy, as the check reads it."""

    deal_id: str
    company_id: str
    deal_name: str
    cents: int | None  # its value
    pipeline: str | None
    stage: str | None
    closed: bool | None  # HubSpot marks its stage closed. None: our copy doesn't know the stage
    created_on: date | None
    next_step: str | None


async def deal_facts(session: AsyncSession, deal_ids: Iterable[str]) -> dict[str, DealFacts]:
    """The deals of these ids that are in the copy, by id."""
    ids = sorted(set(deal_ids))
    if not ids:
        return {}
    rows = await session.execute(
        select(HubSpotDeal, HubSpotDealStage.closed)
        .outerjoin(HubSpotDealStage, same_stage())
        .where(HubSpotDeal.hubspot_deal_id.in_(ids))
    )
    found: dict[str, DealFacts] = {}
    for deal, closed in rows.all():
        found[deal.hubspot_deal_id] = DealFacts(
            deal_id=deal.hubspot_deal_id,
            company_id=deal.hubspot_company_id,
            deal_name=deal.name,
            cents=cents_of(deal.amount_aud),
            pipeline=deal.pipeline,
            stage=deal.stage,
            closed=closed,
            created_on=deal.created_in_hubspot,
            next_step=deal.next_step,
        )
    return found


@dataclass(frozen=True)
class CompanyFacts:
    """One company in the copy, as the check reads it."""

    company_id: str
    name: str
    city: str | None
    state: str | None
    industry: str | None
    employees: int | None
    staff_au: int | None  # LinkedIn's staff in Australia
    lifecycle_stage: str | None
    created_on: date | None
    description: str | None
    offices: int
    lease_ends_on: date | None  # the soonest lease end of its offices, from today on


async def company_facts(
    session: AsyncSession, company_ids: Iterable[str], today: date
) -> dict[str, CompanyFacts]:
    """The companies of these ids that are in the copy, by id."""
    ids = sorted(set(company_ids))
    if not ids:
        return {}
    offices = {
        company: (int(count or 0), soonest)
        for company, count, soonest in (
            await session.execute(
                select(
                    HubSpotOffice.hubspot_company_id,
                    func.count(),
                    func.min(HubSpotOffice.lease_expiry).filter(
                        HubSpotOffice.lease_expiry >= today
                    ),
                )
                .where(HubSpotOffice.hubspot_company_id.in_(ids))
                .group_by(HubSpotOffice.hubspot_company_id)
            )
        ).all()
    }
    found: dict[str, CompanyFacts] = {}
    for company in await session.scalars(
        select(HubSpotCompany).where(HubSpotCompany.hubspot_id.in_(ids))
    ):
        count, soonest = offices.get(company.hubspot_id, (0, None))
        found[company.hubspot_id] = CompanyFacts(
            company_id=company.hubspot_id,
            name=company.name,
            city=company.city,
            state=company.state,
            industry=company.industry,
            employees=company.employees,
            staff_au=company.linkedin_staff_au,
            lifecycle_stage=company.lifecycle_stage,
            created_on=company.created_in_hubspot,
            description=company.description,
            offices=count,
            lease_ends_on=soonest,
        )
    return found


@dataclass(frozen=True)
class Activity:
    """The work with one company over the check's window."""

    calls: int = 0
    connected: int = 0  # calls whose outcome is Connected
    meetings: int = 0  # held: not cancelled, missed or moved
    last_call_at: datetime | None = None
    last_meeting_at: datetime | None = None


async def activity(
    session: AsyncSession, company_ids: Iterable[str], *, since: datetime, until: datetime
) -> dict[str, Activity]:
    """Calls and meetings held with these companies from `since` to `until`, by company id. A
    company with none isn't in the answer."""
    ids = sorted(set(company_ids))
    if not ids:
        return {}
    calls = {
        company: (int(count or 0), int(connected or 0), last)
        for company, count, connected, last in (
            await session.execute(
                select(
                    HubSpotCall.hubspot_company_id,
                    func.count(),
                    func.count().filter(func.lower(HubSpotCall.outcome) == "connected"),
                    func.max(HubSpotCall.called_at),
                )
                .where(
                    HubSpotCall.hubspot_company_id.in_(ids),
                    HubSpotCall.called_at >= since,
                    HubSpotCall.called_at <= until,
                )
                .group_by(HubSpotCall.hubspot_company_id)
            )
        ).all()
        if company is not None
    }
    meetings = {
        company: (int(count or 0), last)
        for company, count, last in (
            await session.execute(
                select(
                    HubSpotMeeting.hubspot_company_id,
                    func.count(),
                    func.max(HubSpotMeeting.starts_at),
                )
                .where(
                    HubSpotMeeting.hubspot_company_id.in_(ids),
                    HubSpotMeeting.starts_at >= since,
                    HubSpotMeeting.starts_at <= until,
                    or_(
                        HubSpotMeeting.outcome.is_(None),
                        func.upper(HubSpotMeeting.outcome).not_in(NOT_HELD),
                    ),
                )
                .group_by(HubSpotMeeting.hubspot_company_id)
            )
        ).all()
        if company is not None
    }
    found: dict[str, Activity] = {}
    for company in set(calls) | set(meetings):
        call_count, connected, last_call = calls.get(company, (0, 0, None))
        meeting_count, last_meeting = meetings.get(company, (0, None))
        found[company] = Activity(
            calls=call_count,
            connected=connected,
            meetings=meeting_count,
            last_call_at=last_call,
            last_meeting_at=last_meeting,
        )
    return found


async def deal_titles(
    session: AsyncSession, deal_ids: Iterable[str], *, most: int = TITLES_MOST
) -> dict[str, tuple[str, ...]]:
    """The job titles of the people on each deal, each once, `most` at most a deal. Never a name,
    an email address or a phone number."""
    ids = sorted(set(deal_ids))
    if not ids:
        return {}
    rows = await session.execute(
        select(HubSpotDealContact.hubspot_deal_id, HubSpotContact.job_title)
        .join(HubSpotContact, HubSpotContact.hubspot_id == HubSpotDealContact.hubspot_contact_id)
        .where(
            HubSpotDealContact.hubspot_deal_id.in_(ids),
            HubSpotContact.job_title.is_not(None),
        )
        .order_by(HubSpotDealContact.hubspot_deal_id, HubSpotContact.job_title)
    )
    titles: dict[str, list[str]] = defaultdict(list)
    for deal_id, title in rows.all():
        text = " ".join(strip_contacts(title or "").split())[:TITLE_MAX]  # as the other tasks do
        if text and text not in titles[deal_id] and len(titles[deal_id]) < most:
            titles[deal_id].append(text)
    return {deal_id: tuple(found) for deal_id, found in titles.items()}
