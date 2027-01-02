"""Whose calls and meetings `engine ai-check --own` takes as samples (PLAN-V41 T3-9), from our copy
of HubSpot. Table code only: `ai_check_helpers.py` makes the requests. It asks HubSpot and Claude
nothing, and saves nothing.

**By HubSpot's owners, not by accounts.** The laptop's copy holds everyone's calls and meetings,
and the laptop may have one account. So an owner with no account here is read as one that is made
up for it and never saved (`people_of`). An owner who has an account is read as that account: what
they logged in Contour HQ then comes too, as their helper reads it.
"""

import uuid
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.deals.scores import load_scores
from apps.companies.promises_store import Note
from apps.companies.today_store import people_names
from core.auth.models import User
from core.hubspot.models import HubSpotCall, HubSpotCompany, HubSpotMeeting
from core.hubspot.owners import shown_name


async def people_of(session: AsyncSession, owner_ids: Collection[str]) -> dict[str, User]:
    """Each of these HubSpot owners as a person: their account, the newest when there are two, else
    a made-up one with the name our copy has. A made-up one is never saved."""
    owners = sorted(set(owner_ids))
    if not owners:
        return {}
    accounts = await session.scalars(
        select(User).where(User.hubspot_owner_id.in_(owners)).order_by(User.created_at, User.id)
    )
    known = {user.hubspot_owner_id: user for user in accounts}
    names = (await people_names(session, owners, ())).owners
    return {
        owner: known.get(owner)
        or User(id=uuid.uuid4(), name=shown_name(owner, names.get(owner)), hubspot_owner_id=owner)
        for owner in owners
    }


async def noted(
    session: AsyncSession, since: datetime, now: datetime
) -> list[tuple[str, datetime]]:
    """(a HubSpot owner, when) for each of their calls and meetings since then that has a note. A
    meeting counts for each of Contour's people on it."""
    call, met = HubSpotCall, HubSpotMeeting
    calls = await session.execute(
        select(call.owner_id, call.called_at).where(
            call.called_at >= since, call.called_at <= now, func.btrim(call.note) != ""
        )
    )
    meetings = await session.execute(
        select(met.owner_id, met.attendee_owner_ids, met.starts_at).where(
            met.starts_at >= since, met.starts_at <= now, func.btrim(met.notes) != ""
        )
    )
    found = [(owner, at) for owner, at in calls.all() if owner and at is not None]
    for owner, others, at in meetings.all():
        found += [(person, at) for person in {owner, *others} if person]
    return found


async def held_lately(
    session: AsyncSession, now: datetime, *, most: int
) -> list[tuple[Note, list[str]]]:
    """The newest meetings that were held and have notes: each one's notes, and the HubSpot
    contacts on it."""
    met = HubSpotMeeting
    not_held = load_scores().engagement.not_held_outcomes
    rows = await session.execute(
        select(
            met.hubspot_id,
            met.hubspot_company_id,
            HubSpotCompany.name,
            met.notes,
            met.starts_at,
            met.contact_ids,
        )
        .join(HubSpotCompany, HubSpotCompany.hubspot_id == met.hubspot_company_id)
        .where(
            func.coalesce(met.ends_at, met.starts_at) <= now,
            func.btrim(met.notes) != "",
            func.lower(func.btrim(func.coalesce(met.outcome, ""))).not_in(not_held),
        )
        .order_by(met.starts_at.desc(), met.hubspot_id)
        .limit(most)
    )
    return [
        (
            Note(
                source="meeting",
                source_id=meeting_id,
                kind="after_meeting",
                company_key=company,
                company_name=name,
                text=notes,
                said_at=at,
                meeting_id=meeting_id,
            ),
            list(contacts),
        )
        for meeting_id, company, name, notes, at, contacts in rows.all()
        if company is not None and notes is not None
    ]


async def callers(
    session: AsyncSession, since: datetime, now: datetime, *, at_least: int
) -> list[str]:
    """The HubSpot owners with this many calls since then that got through and have a note, the most
    calls first."""
    call, calls = HubSpotCall, func.count()
    owners = await session.scalars(
        select(call.owner_id)
        .where(
            call.owner_id.is_not(None),
            call.called_at >= since,
            call.called_at <= now,
            func.btrim(call.note) != "",
            func.lower(func.btrim(call.outcome)).in_(load_scores().engagement.connected_outcomes),
        )
        .group_by(call.owner_id)
        .having(calls >= at_least)
        .order_by(calls.desc(), call.owner_id)
    )
    return [owner for owner in owners if owner]
