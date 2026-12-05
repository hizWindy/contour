"""Deals from our copy of HubSpot (PLAN-V29 T5-5): each deal with its company and the contacts on
it, as the checks read them (`checks.deal_facts`). It reads our copy only, never HubSpot.

- **Active** means HubSpot doesn't mark the deal's stage closed (`core.hubspot.deals`, choice 30).
  A deal whose stage our copy doesn't know (an export row) isn't active.
- **Contacts** are None while our copy holds no contacts, or no links between deals and
  contacts, at all: the key can't read contacts yet (A4), so the checks that need them wait
  instead of guessing. Once both are copied, a deal with no link has no contacts.
- **The list** reads every active deal for one owner (or everyone) in three queries: the deals
  with their companies, the contacts on them, and nothing per deal.
- **Calls** (PLAN-V32 T2-3): each contact's newest logged call, for all of a deal's contacts in
  one query (`last_calls`), and whether a call with the company was logged on a day
  (`called_on`), for "Since your last contact · call on 2 Nov".
"""

import re
from collections import defaultdict
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals.checks import MELBOURNE, DealFacts, deal_facts
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotOwner,
)


@dataclass(frozen=True)
class DealRecord:
    """One deal as our copy has it: the deal, its company, the contacts on it (None while none
    are copied), and whether it is active."""

    deal: HubSpotDeal
    company: HubSpotCompany | None
    contacts: tuple[HubSpotContact, ...] | None
    active: bool

    @property
    def facts(self) -> DealFacts:
        return deal_facts(self.deal, company=self.company, contacts=self.contacts)


async def contacts_copied(session: AsyncSession) -> bool:
    """Whether our copy holds contacts and links between deals and contacts at all."""
    contact = await session.scalar(select(HubSpotContact.hubspot_id).limit(1))
    if contact is None:
        return False
    link = await session.scalar(select(HubSpotDealContact.hubspot_deal_id).limit(1))
    return link is not None


def _contacts_where(on: ColumnElement[bool]) -> Select[str, HubSpotContact]:
    """The contacts on the deals `on` picks, by name (no name last), each with its deal."""
    return (
        select(HubSpotDealContact.hubspot_deal_id, HubSpotContact)
        .join(HubSpotContact, HubSpotContact.hubspot_id == HubSpotDealContact.hubspot_contact_id)
        .where(on)
        .order_by(HubSpotContact.name.asc().nulls_last(), HubSpotContact.hubspot_id)
    )


async def deal_contacts(session: AsyncSession, deal_id: str) -> tuple[HubSpotContact, ...] | None:
    """The contacts on one deal, or None while our copy holds no contacts at all."""
    if not await contacts_copied(session):
        return None
    rows = await session.execute(_contacts_where(HubSpotDealContact.hubspot_deal_id == deal_id))
    return tuple(contact for _, contact in rows.all())


@dataclass(frozen=True)
class LastCall:
    """A contact's newest logged call: when, and how it went, as HubSpot says it."""

    called_at: datetime
    outcome: str | None  # like "Connected" or "No answer"


async def last_calls(session: AsyncSession, contact_ids: Collection[str]) -> dict[str, LastCall]:
    """Each contact's newest call with a time, by contact id, in one query for them all. A
    contact with no call logged isn't in it."""
    ids = sorted({contact_id for contact_id in contact_ids if contact_id})
    if not ids:
        return {}
    rows = await session.execute(
        select(HubSpotCall.hubspot_contact_id, HubSpotCall.called_at, HubSpotCall.outcome)
        .where(HubSpotCall.hubspot_contact_id.in_(ids), HubSpotCall.called_at.is_not(None))
        .ext(distinct_on(HubSpotCall.hubspot_contact_id))
        .order_by(
            HubSpotCall.hubspot_contact_id,
            HubSpotCall.called_at.desc(),
            HubSpotCall.hubspot_id.desc(),
        )
    )
    return {
        contact_id: LastCall(called_at=called_at, outcome=outcome)
        for contact_id, called_at, outcome in rows.all()
        if contact_id is not None and called_at is not None
    }


async def called_on(session: AsyncSession, company_id: str, day: date) -> bool:
    """Whether a call with the company is logged on that Melbourne day."""
    start = datetime.combine(day, time(), tzinfo=MELBOURNE)
    end = datetime.combine(day + timedelta(days=1), time(), tzinfo=MELBOURNE)
    found = await session.scalar(
        select(HubSpotCall.hubspot_id)
        .where(
            HubSpotCall.hubspot_company_id == company_id,
            HubSpotCall.called_at >= start,
            HubSpotCall.called_at < end,
        )
        .limit(1)
    )
    return found is not None


async def is_active(session: AsyncSession, deal: HubSpotDeal) -> bool:
    """Whether HubSpot marks the deal's stage open. A stage our copy doesn't know isn't."""
    closed = await session.scalar(
        select(HubSpotDealStage.closed).where(
            HubSpotDealStage.pipeline_id == deal.pipeline_id,
            HubSpotDealStage.stage_id == deal.stage_id,
        )
    )
    return closed is False


async def one_deal(session: AsyncSession, deal_id: str) -> DealRecord | None:
    """One deal in our copy, active or not, or None when our copy hasn't it."""
    deal = await session.get(HubSpotDeal, deal_id)
    if deal is None:
        return None
    company = await session.get(HubSpotCompany, deal.hubspot_company_id)
    return DealRecord(
        deal=deal,
        company=company,
        contacts=await deal_contacts(session, deal_id),
        active=await is_active(session, deal),
    )


def _active(owner_id: str | None) -> Select[str]:
    """The ids of the active deals: one owner's, or everyone's with `owner_id` None."""
    found = (
        select(HubSpotDeal.hubspot_deal_id)
        .join(HubSpotDealStage, same_stage())
        .where(HubSpotDealStage.closed.is_(False))
    )
    return found.where(HubSpotDeal.owner_id == owner_id) if owner_id is not None else found


async def latest_active(session: AsyncSession, limit: int) -> list[str]:
    """The ids of the active deals changed last in HubSpot, newest first, at most `limit`: the
    deal reviews `engine ai-check` tries (PLAN-V31 T1-6)."""
    found = await session.scalars(
        _active(None)
        .order_by(HubSpotDeal.hubspot_updated_at.desc().nulls_last(), HubSpotDeal.hubspot_deal_id)
        .limit(limit)
    )
    return list(found)


async def active_records(
    session: AsyncSession,
    *,
    owner_id: str | None,
    where: ColumnElement[bool] | None = None,
    limit: int | None = None,
) -> list[DealRecord]:
    """Every active deal of one owner (or everyone's, with `owner_id` None), with its company
    and the contacts on it, in no order: the caller sorts by the checks. `where` keeps only the
    deals it picks, at most `limit`."""
    ids = _active(owner_id)
    if where is not None:
        ids = ids.where(where)
    if limit is not None:
        ids = ids.order_by(HubSpotDeal.hubspot_deal_id).limit(limit)
    rows = await session.execute(
        select(HubSpotDeal, HubSpotCompany)
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(HubSpotDeal.hubspot_deal_id.in_(ids))
    )
    pairs = rows.all()
    contacts: dict[str, list[HubSpotContact]] | None = None
    if await contacts_copied(session):
        contacts = defaultdict(list)
        linked = _contacts_where(HubSpotDealContact.hubspot_deal_id.in_(ids))
        for deal_id, contact in (await session.execute(linked)).all():
            contacts[deal_id].append(contact)
    return [
        DealRecord(
            deal=deal,
            company=company,
            contacts=None if contacts is None else tuple(contacts.get(deal.hubspot_deal_id, ())),
            active=True,
        )
        for deal, company in pairs
    ]


MATCH_MAX = 50  # the most deals a command's words may pick
WORD = re.compile(r"[^\W_]+")  # a word: letters and digits


def _like(words: str) -> str:
    """`words` as an ILIKE pattern that finds them anywhere, with % and _ taken literally."""
    escaped = words.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def active_matching(
    session: AsyncSession, *, company_keys: Sequence[str], words: str
) -> list[DealRecord]:
    """The active deals of these companies, and those whose own name holds every word of 2 letters
    or more (the Assistant's `open_deal`, PLAN-V29 T5-6), at most `MATCH_MAX`, with their
    companies and the contacts on them, in no order."""
    wanted: list[ColumnElement[bool]] = []
    if company_keys:
        wanted.append(HubSpotDeal.hubspot_company_id.in_(sorted(set(company_keys))))
    tokens = [token for token in WORD.findall(words.casefold()) if len(token) >= 2]
    if tokens:  # every word in the deal's name: "Northwind fit-out" finds "Northwind - Fitout"
        wanted.append(
            and_(*(HubSpotDeal.name.ilike(_like(token), escape="\\") for token in tokens))
        )
    if not wanted:
        return []
    return await active_records(session, owner_id=None, where=or_(*wanted), limit=MATCH_MAX)


async def active_counts(session: AsyncSession) -> dict[str | None, int]:
    """How many active deals each owner has (None: deals with no owner)."""
    rows = await session.execute(
        select(HubSpotDeal.owner_id, func.count())
        .join(HubSpotDealStage, same_stage())
        .where(HubSpotDealStage.closed.is_(False))
        .group_by(HubSpotDeal.owner_id)
    )
    return {owner_id: count for owner_id, count in rows.all()}


async def owner_names(session: AsyncSession, ids: Sequence[str]) -> dict[str, str | None]:
    """Owner id -> name, from our copy of HubSpot's owners."""
    wanted = sorted({owner for owner in ids if owner})
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotOwner.owner_id, HubSpotOwner.name).where(HubSpotOwner.owner_id.in_(wanted))
    )
    return {owner_id: name for owner_id, name in rows.all()}
