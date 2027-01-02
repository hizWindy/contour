"""Today's reads for its tiles (PLAN-V33 T4-1): the names of who is on my meetings, Since
yesterday's counts (the deals that moved, the pre-reads sent to me and the leads found), and My
week's facts from our HubSpot copy (my calls, and my companies' meetings and deals).

Our own tables and our HubSpot copy only: nothing here calls HubSpot or Claude. Each read is one
query, however many items Today has. Names, ids and times only: never an email address or a
phone number.
"""

import uuid
from collections.abc import Collection, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import (
    DateTime,
    String,
    and_,
    cast,
    column,
    exists,
    func,
    literal,
    or_,
    select,
    union_all,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from apps.companies.tables import MeetingForm
from core.bd_counts import CopiedCall, Deal, Meeting, is_cancelled
from core.company_leads import CompanyLeads
from core.hubspot.deals import same_stage
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOwner,
)

CONTOUR: str = "contour"
CLIENT: str = "client"


@dataclass(frozen=True)
class PeopleNames:
    """Names from our copy, by id: HubSpot users (Contour's people) and contacts (clients')."""

    owners: dict[str, str] = field(default_factory=dict)
    contacts: dict[str, str] = field(default_factory=dict)


async def people_names(
    session: AsyncSession, owner_ids: Iterable[str], contact_ids: Iterable[str]
) -> PeopleNames:
    """These HubSpot users' and contacts' names, in one query. One with no name is left out."""
    owners = sorted({owner for owner in owner_ids if owner})
    contacts = sorted({contact for contact in contact_ids if contact})
    parts = []
    if owners:
        parts.append(
            select(
                literal(CONTOUR, String).label("side"),
                HubSpotOwner.owner_id.label("id"),
                HubSpotOwner.name.label("name"),
            ).where(HubSpotOwner.owner_id.in_(owners))
        )
    if contacts:
        parts.append(
            select(
                literal(CLIENT, String).label("side"),
                HubSpotContact.hubspot_id.label("id"),
                HubSpotContact.name.label("name"),
            ).where(HubSpotContact.hubspot_id.in_(contacts))
        )
    if not parts:
        return PeopleNames()
    rows = await session.execute(parts[0] if len(parts) == 1 else union_all(*parts))
    found = PeopleNames()
    for side, key, name in rows.all():
        if name:
            (found.owners if side == CONTOUR else found.contacts)[key] = name
    return found


# --- Since yesterday (choice 23) -----------------------------------------------------------------


@dataclass(frozen=True)
class MovedDeal:
    """An active deal that entered its stage in the window."""

    id: str
    name: str
    stage: str | None
    moved_at: datetime
    company_key: str
    company_name: str


async def deals_moved(
    session: AsyncSession, *, owner_id: str | None, since: datetime, until: datetime, limit: int
) -> tuple[list[MovedDeal], int]:
    """The active deals (HubSpot doesn't mark the stage closed, as on the Deals tab) that entered
    their stage from `since` up to `until`, the newest first, at most `limit`, and how many there
    are in all, in one query. `owner_id` None: everyone's (sign-in off)."""
    deal = HubSpotDeal
    query = (
        select(
            deal.hubspot_deal_id,
            deal.name,
            deal.stage,
            deal.stage_entered_at,
            HubSpotCompany.hubspot_id,
            HubSpotCompany.name.label("company_name"),
            func.count().over().label("total"),
        )
        .select_from(deal)
        .join(HubSpotDealStage, same_stage())
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == deal.hubspot_company_id)
        .where(
            HubSpotDealStage.closed.is_(False),
            deal.stage_entered_at >= since,
            deal.stage_entered_at <= until,
        )
        .order_by(deal.stage_entered_at.desc(), deal.hubspot_deal_id)
        .limit(limit)
    )
    if owner_id is not None:
        query = query.where(deal.owner_id == owner_id)
    rows = (await session.execute(query)).all()
    moved = [
        MovedDeal(
            id=row.hubspot_deal_id,
            name=row.name,
            stage=row.stage,
            moved_at=row.stage_entered_at,
            company_key=row.hubspot_id,
            company_name=row.company_name,
        )
        for row in rows
    ]
    return moved, rows[0].total if rows else 0


def sent_to_me(address: str, owner_id: str | None) -> ColumnElement[bool]:
    """A pre-read's list of who got it (`sent_to`) names me: by my own address (kept in lower
    case; an older row kept it under `email`, see `FormRecipient`), or by my HubSpot user."""
    wanted: list[list[dict[str, Any]]] = [[{"address": address}], [{"email": address}]]
    if owner_id is not None:
        wanted.append([{"owner_id": owner_id}])
    return or_(*(MeetingForm.sent_to.contains(item) for item in wanted))


@dataclass(frozen=True)
class SentPreRead:
    id: uuid.UUID
    company_key: str


def sent_to_me_by_someone(
    address: str,
    owner_id: str | None,
    *,
    not_by: uuid.UUID,
    since: datetime,
    until: datetime,
) -> ColumnElement[bool]:
    """Someone else sent the pre-read to me from `since` up to `until` (PLAN-V33): its line for me
    in `sent_to` (by my address, my older `email`, or my HubSpot user) says when I got it (`at`)
    and who first sent it to me (`by`). A teammate may send someone's pre-read again, so the
    pre-read's own `sent_at` and `sent_by` are only for an older line without them."""
    entry = func.jsonb_array_elements(MeetingForm.sent_to).table_valued(column("value", JSONB))
    line = entry.c.value
    for_me = [line["address"].astext == address, line["email"].astext == address]
    if owner_id is not None:
        for_me.append(line["owner_id"].astext == owner_id)
    got_at = func.coalesce(cast(line["at"].astext, DateTime(timezone=True)), MeetingForm.sent_at)
    sent_by = func.coalesce(line["by"].astext, cast(MeetingForm.sent_by, String))
    return exists(
        select(literal(1))
        .select_from(entry)
        .where(
            or_(*for_me),
            got_at >= since,
            got_at <= until,
            sent_by.is_distinct_from(str(not_by)),
        )
    )


async def pre_reads_sent(
    session: AsyncSession,
    *,
    address: str,
    owner_id: str | None,
    not_by: uuid.UUID,
    leads: bool,
    since: datetime,
    until: datetime,
    limit: int,
) -> list[SentPreRead]:
    """The pre-reads someone else sent to me (by my address or my HubSpot user) from `since` up to
    `until`, the newest sent first, at most `limit`: not the ones `not_by` (me) sent me. `leads`
    False: none on a Lead Finder lead."""
    where = [
        MeetingForm.status == "sent",
        sent_to_me(address, owner_id),  # a quick check first: I'm on it at all
        sent_to_me_by_someone(address, owner_id, not_by=not_by, since=since, until=until),
    ]
    if not leads:
        where.append(MeetingForm.company_key.not_like("lead:%"))
    rows = await session.execute(
        select(MeetingForm.id, MeetingForm.company_key)
        .where(*where)
        .order_by(MeetingForm.sent_at.desc(), MeetingForm.id)
        .limit(limit)
    )
    return [SentPreRead(id=form_id, company_key=key) for form_id, key in rows.all()]


async def leads_found(
    session: AsyncSession, hook: CompanyLeads, since: datetime, until: datetime
) -> int:
    """How many of a project's companies not in HubSpot it found from `since` up to `until`, as
    the Companies page lists them (`lead_only`: for the Lead Finder, its good leads that weren't
    rejected or sent to HubSpot, each company's newest research)."""
    found = hook.lead_only().subquery("found")
    count = await session.scalar(
        select(func.count())
        .select_from(found)
        .where(found.c.found_at >= since, found.c.found_at <= until)
    )
    return count or 0


# --- My week (choice 24) -------------------------------------------------------------------------


async def copied_calls(
    session: AsyncSession,
    *,
    owners: Collection[str],
    since: datetime,
    until: datetime,
    ids: Collection[str],
) -> list[CopiedCall]:
    """The calls in our HubSpot copy that these HubSpot users made from `since` up to `until`, and
    the calls with these ids whenever they were made (the ones Contour's call logs became), in
    one query."""
    mine = and_(
        HubSpotCall.owner_id.in_(sorted(set(owners))),
        HubSpotCall.called_at >= since,
        HubSpotCall.called_at <= until,
    )
    wanted = sorted(set(ids))
    rows = await session.execute(
        select(
            HubSpotCall.hubspot_id,
            HubSpotCall.hubspot_company_id,
            HubSpotCall.owner_id,
            HubSpotCall.called_at,
            HubSpotCall.hubspot_contact_id,
        ).where(or_(mine, HubSpotCall.hubspot_id.in_(wanted)) if wanted else mine)
    )
    return [
        CopiedCall(id=call_id, company_id=company, owner_id=owner, at=at, contact_id=contact)
        for call_id, company, owner, at, contact in rows.all()
        if at is not None
    ]


async def first_meeting_facts(
    session: AsyncSession, *, owners: Collection[str], since: datetime, until: datetime
) -> tuple[list[Meeting], list[Deal]]:
    """Every meeting in our copy, and every deal, of the companies where one of these HubSpot
    users has a meeting from `since` up to `until`: what the first meeting rules need
    (`core/bd_counts.py`). Two queries."""
    mine = select(HubSpotMeeting.hubspot_company_id).where(
        HubSpotMeeting.owner_id.in_(sorted(set(owners))),
        HubSpotMeeting.starts_at >= since,
        HubSpotMeeting.starts_at <= until,
        HubSpotMeeting.hubspot_company_id.is_not(None),
    )
    meetings = await session.execute(
        select(
            HubSpotMeeting.hubspot_id,
            HubSpotMeeting.hubspot_company_id,
            HubSpotMeeting.owner_id,
            HubSpotMeeting.starts_at,
            HubSpotMeeting.outcome,
        ).where(HubSpotMeeting.hubspot_company_id.in_(mine))
    )
    deals = await session.execute(
        select(
            HubSpotDeal.hubspot_deal_id,
            HubSpotDeal.hubspot_company_id,
            HubSpotDeal.created_in_hubspot,
        ).where(HubSpotDeal.hubspot_company_id.in_(mine))
    )
    return (
        [
            Meeting(
                id=meeting_id,
                company_id=company,
                owner_id=owner,
                starts_at=starts_at,
                cancelled=is_cancelled(outcome),
            )
            for meeting_id, company, owner, starts_at, outcome in meetings.all()
        ],
        [
            Deal(id=deal_id, company_id=company, opened=opened)
            for deal_id, company, opened in deals.all()
        ],
    )
