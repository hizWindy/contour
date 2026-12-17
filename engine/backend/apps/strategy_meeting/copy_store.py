"""What status updates read from Contour HQ's copy of HubSpot (PLAN-V38 choice 19): a project's
company's calls (a call note sent from Contour HQ is copied there at once) and meetings, and the
contacts on them. Part 6 reads the companies too (`companies`), for the win plan's Research
report and the news. Read only, and never a contact's email or phone number.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotMeeting,
)

CANCELLED = "CANCELED"  # HubSpot's word for a meeting that didn't happen


@dataclass(frozen=True)
class Contact:
    """A contact as a draft may name them: their name and job title, nothing else."""

    name: str
    job_title: str | None


async def calls_between(
    session: AsyncSession, company_id: str, since: datetime, until: datetime, *, most: int
) -> list[HubSpotCall]:
    """The company's calls from `since` up to `until`, newest first, at most `most`."""
    rows = await session.scalars(
        select(HubSpotCall)
        .where(
            HubSpotCall.hubspot_company_id == company_id,
            HubSpotCall.called_at.is_not(None),
            HubSpotCall.called_at > since,
            HubSpotCall.called_at <= until,
        )
        .order_by(HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id)
        .limit(most)
    )
    return list(rows)


async def meetings_between(
    session: AsyncSession, company_id: str, since: datetime, until: datetime, *, most: int
) -> list[HubSpotMeeting]:
    """The company's meetings that started from `since` up to `until`, newest first, at most
    `most`. A cancelled one is left out: it didn't happen."""
    rows = await session.scalars(
        select(HubSpotMeeting)
        .where(
            HubSpotMeeting.hubspot_company_id == company_id,
            HubSpotMeeting.starts_at > since,
            HubSpotMeeting.starts_at <= until,
            or_(HubSpotMeeting.outcome.is_(None), HubSpotMeeting.outcome != CANCELLED),
        )
        .order_by(HubSpotMeeting.starts_at.desc(), HubSpotMeeting.hubspot_id)
        .limit(most)
    )
    return list(rows)


async def contacts(session: AsyncSession, ids: Iterable[str | None]) -> dict[str, Contact]:
    """These contacts' names and job titles, by id. One not in the copy is left out."""
    wanted = list(dict.fromkeys(item for item in ids if item))
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotContact.hubspot_id, HubSpotContact.name, HubSpotContact.job_title).where(
            HubSpotContact.hubspot_id.in_(wanted)
        )
    )
    return {
        contact_id: Contact(name=name, job_title=job_title)
        for contact_id, name, job_title in rows.all()
    }


@dataclass(frozen=True)
class Company:
    """A company as the copy has it: its id, name, city and website's domain. Never its phone."""

    hubspot_id: str
    name: str
    city: str | None
    domain: str | None


async def companies(session: AsyncSession, ids: Iterable[str | None]) -> dict[str, Company]:
    """These companies, by id. One not in the copy is left out."""
    wanted = list(dict.fromkeys(item for item in ids if item))
    if not wanted:
        return {}
    rows = await session.execute(
        select(
            HubSpotCompany.hubspot_id,
            HubSpotCompany.name,
            HubSpotCompany.city,
            HubSpotCompany.domain,
        ).where(HubSpotCompany.hubspot_id.in_(wanted))
    )
    return {
        company_id: Company(hubspot_id=company_id, name=name, city=city, domain=domain)
        for company_id, name, city, domain in rows.all()
    }


async def company_of_deal(session: AsyncSession, deal_id: str) -> str | None:
    """The HubSpot id of a deal's company in the copy. None: not in the copy, or no company."""
    found: str | None = await session.scalar(
        select(HubSpotDeal.hubspot_company_id).where(HubSpotDeal.hubspot_deal_id == deal_id)
    )
    return found
