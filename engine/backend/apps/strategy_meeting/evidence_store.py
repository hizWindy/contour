"""What AI task 5, keep Actions honest, reads (PLAN-V38 T5-2): the open actions to check, and
Contour HQ's copy of HubSpot around them. Read only.

- **The actions:** open ones with no "Looks done" showing, the soonest due first. Proof must be
  newer than the meeting that agreed it, and newer than a person's Not yet.
- **Calls** on the action's company (their title and note), **meetings** held there (not
  cancelled, missed or moved; their title and notes), and **the deal's changes**: a new stage,
  and a value or close date that differs from the meeting's own copy of the deal.
- **Contacts' names** at those companies, so they can be hidden from Claude while HubSpot's
  names may not go to it.

Never a contact's email address or phone number.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Final, Literal

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.action_store import deal_of, shows_proof
from apps.strategy_meeting.tables import Action, Meeting, MeetingProject, Project
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotMeeting,
)

SUBJECTS_MAX: Final = 100  # open actions one start checks at most (TBC: five requests' worth)
SAID_READ: Final = 500  # the newest calls, and the newest meetings, one start reads
NAMES_READ: Final = 2_000  # contacts' names read to hide them
# A meeting that didn't happen as planned is no proof.
NOT_HELD: Final = ("CANCELED", "CANCELLED", "NO_SHOW", "RESCHEDULED")


@dataclass(frozen=True)
class Subject:
    """An open action to check, with its deal and company."""

    id: uuid.UUID
    what: str
    due_on: date
    owner_id: uuid.UUID | None
    meeting_id: uuid.UUID
    meeting_on: date
    since: datetime  # proof must be newer: the meeting's start, or a person's Not yet
    deal_id: str | None
    deal_name: str | None
    company_id: str | None
    company_name: str | None


async def subjects(session: AsyncSession, *, limit: int = SUBJECTS_MAX) -> list[Subject]:
    """Open actions with no "Looks done" showing, the soonest due first."""
    rows = await session.execute(
        select(
            Action.id,
            Action.what,
            Action.due_on,
            Action.owner_id,
            Action.meeting_id,
            Meeting.meeting_on,
            Meeting.started_at,
            Action.looks_done_dismissed_at,
            deal_of(),
            func.coalesce(HubSpotDeal.name, Project.deal_name),
            HubSpotDeal.hubspot_company_id,
            func.coalesce(HubSpotCompany.name, Project.company_name),
        )
        .join(Meeting, Meeting.id == Action.meeting_id)
        .outerjoin(Project, Project.id == Action.project_id)
        .outerjoin(HubSpotDeal, HubSpotDeal.hubspot_deal_id == deal_of())
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(Action.status == "open", ~shows_proof())
        .order_by(Action.due_on, Action.id)
        .limit(limit)
    )
    found: list[Subject] = []
    for row in rows.all():
        started, dismissed = row[6], row[7]
        found.append(
            Subject(
                id=row[0],
                what=row[1],
                due_on=row[2],
                owner_id=row[3],
                meeting_id=row[4],
                meeting_on=row[5],
                since=max(started, dismissed) if dismissed is not None else started,
                deal_id=row[8],
                deal_name=row[9],
                company_id=row[10],
                company_name=row[11],
            )
        )
    return found


@dataclass(frozen=True)
class Said:
    """A call or a meeting at one company, as the copy has it."""

    kind: Literal["call", "meeting"]
    key: str  # HubSpot's id
    company_id: str
    at: datetime
    who: str | None  # a call's rep, by name (Contour's own people). Never sent to Claude
    title: str | None
    text: str | None  # a call's note, or a meeting's notes


async def said_at(
    session: AsyncSession, company_ids: Iterable[str], *, after: datetime, before: datetime
) -> list[Said]:
    """The calls made and the meetings held at these companies after `after` and up to
    `before`, the newest first (`SAID_READ` of each at most)."""
    wanted = sorted(set(company_ids))
    if not wanted:
        return []
    calls = await session.execute(
        select(
            HubSpotCall.hubspot_id,
            HubSpotCall.hubspot_company_id,
            HubSpotCall.called_at,
            HubSpotCall.owner,
            HubSpotCall.title,
            HubSpotCall.note,
        )
        .where(
            HubSpotCall.hubspot_company_id.in_(wanted),
            HubSpotCall.called_at > after,
            HubSpotCall.called_at <= before,
        )
        .order_by(HubSpotCall.called_at.desc(), HubSpotCall.hubspot_id)
        .limit(SAID_READ)
    )
    meetings = await session.execute(
        select(
            HubSpotMeeting.hubspot_id,
            HubSpotMeeting.hubspot_company_id,
            HubSpotMeeting.starts_at,
            HubSpotMeeting.title,
            HubSpotMeeting.notes,
        )
        .where(
            HubSpotMeeting.hubspot_company_id.in_(wanted),
            HubSpotMeeting.starts_at > after,
            HubSpotMeeting.starts_at <= before,
            or_(HubSpotMeeting.outcome.is_(None), HubSpotMeeting.outcome.not_in(NOT_HELD)),
        )
        .order_by(HubSpotMeeting.starts_at.desc(), HubSpotMeeting.hubspot_id)
        .limit(SAID_READ)
    )
    found = [
        Said("call", key, company, at, who, title, note)
        for key, company, at, who, title, note in calls.all()
        if company is not None and at is not None
    ]
    found += [
        Said("meeting", key, company, at, None, title, notes)
        for key, company, at, title, notes in meetings.all()
        if company is not None
    ]
    return sorted(found, key=lambda said: said.at, reverse=True)


@dataclass(frozen=True)
class DealNow:
    """A deal as the copy has it now."""

    deal_id: str
    stage: str | None
    stage_entered_at: datetime | None
    amount_aud: Decimal | None
    close_date: date | None


async def deals_now(session: AsyncSession, deal_ids: Iterable[str]) -> dict[str, DealNow]:
    wanted = sorted(set(deal_ids))
    if not wanted:
        return {}
    rows = await session.execute(
        select(
            HubSpotDeal.hubspot_deal_id,
            HubSpotDeal.stage,
            HubSpotDeal.stage_entered_at,
            HubSpotDeal.amount_aud,
            HubSpotDeal.close_date,
        ).where(HubSpotDeal.hubspot_deal_id.in_(wanted))
    )
    return {row[0]: DealNow(*row) for row in rows.all()}


@dataclass(frozen=True)
class DealThen:
    """A deal as the meeting's own copy had it that day."""

    amount_cents: int | None
    close_on: date | None


async def deals_then(
    session: AsyncSession, pairs: Iterable[tuple[uuid.UUID, str]]
) -> dict[tuple[uuid.UUID, str], DealThen]:
    """Each meeting's copy of each deal, by (meeting, deal)."""
    wanted = set(pairs)
    if not wanted:
        return {}
    rows = await session.execute(
        select(
            MeetingProject.meeting_id,
            MeetingProject.hubspot_deal_id,
            MeetingProject.amount_cents,
            MeetingProject.close_on,
        ).where(
            MeetingProject.meeting_id.in_({meeting for meeting, _ in wanted}),
            MeetingProject.hubspot_deal_id.in_({deal for _, deal in wanted}),
        )
    )
    return {
        (meeting, deal): DealThen(cents, close_on)
        for meeting, deal, cents, close_on in rows.all()
        if (meeting, deal) in wanted
    }


async def contact_names(session: AsyncSession, company_ids: Iterable[str]) -> dict[str, list[str]]:
    """The contacts' names at each company, to hide them from Claude. Never an address."""
    wanted = sorted(set(company_ids))
    if not wanted:
        return {}
    rows = await session.execute(
        select(HubSpotContact.hubspot_company_id, HubSpotContact.name)
        .where(HubSpotContact.hubspot_company_id.in_(wanted))
        .order_by(HubSpotContact.hubspot_company_id, HubSpotContact.name)
        .limit(NAMES_READ)
    )
    found: defaultdict[str, list[str]] = defaultdict(list)
    for company, name in rows.all():
        if company is not None and name and name.strip():
            found[company].append(name.strip())
    return dict(found)
