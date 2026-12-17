"""The team as the Strategy meeting reads it (PLAN-V38 choices 3 and 6): accounts in
`core.users`, read only. Names and ids for the screen; an address only for the minutes' list,
which the settings keep as addresses (`strategy_meeting_minutes_to`).

Only active accounts that aren't deleted count.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth.models import User
from core.hubspot.models import HubSpotOwner


@dataclass(frozen=True)
class Account:
    id: uuid.UUID
    name: str
    email: str  # lower case. Never on screen here, and never logged


def _active() -> tuple[ColumnElement[bool], ...]:
    return (User.active.is_(True), User.deleted_at.is_(None))


async def linked(session: AsyncSession) -> dict[str, frozenset[uuid.UUID]]:
    """The accounts linked to each HubSpot owner, by the owner's id."""
    rows = await session.execute(
        select(User.hubspot_owner_id, User.id).where(User.hubspot_owner_id.is_not(None), *_active())
    )
    found: defaultdict[str, set[uuid.UUID]] = defaultdict(set)
    for owner_id, user_id in rows.all():
        if owner_id:
            found[owner_id].add(user_id)
    return {owner_id: frozenset(ids) for owner_id, ids in found.items()}


async def owner_ids_by_name(session: AsyncSession) -> dict[str, str]:
    """Each active HubSpot owner's id by their name, in lower case, for a Client relations rep
    the copy shows by name. A name two owners share is left out: it can't say which."""
    rows = await session.execute(
        select(func.lower(func.btrim(HubSpotOwner.name)), HubSpotOwner.owner_id).where(
            HubSpotOwner.archived.is_(False), HubSpotOwner.name.is_not(None)
        )
    )
    seen: dict[str, str | None] = {}
    for name, owner_id in rows.all():
        if name:
            seen[name] = owner_id if name not in seen else None
    return {name: owner_id for name, owner_id in seen.items() if owner_id is not None}


async def by_ids(session: AsyncSession, ids: Iterable[uuid.UUID]) -> list[Account]:
    """These accounts, where active, by name."""
    wanted = list(dict.fromkeys(ids))
    if not wanted:
        return []
    rows = await session.execute(
        select(User.id, User.name, User.email)
        .where(User.id.in_(wanted), *_active())
        .order_by(func.lower(User.name), User.id)
    )
    return [Account(user_id, name, email.lower()) for user_id, name, email in rows.all()]


async def active(session: AsyncSession, *, most: int) -> list[Account]:
    """Every active account, by name (`most` at most)."""
    rows = await session.execute(
        select(User.id, User.name, User.email)
        .where(*_active())
        .order_by(func.lower(User.name), User.id)
        .limit(most)
    )
    return [Account(user_id, name, email.lower()) for user_id, name, email in rows.all()]


async def by_emails(session: AsyncSession, emails: Iterable[str]) -> list[Account]:
    """The active accounts with these addresses, by name. An address with no account is left
    out."""
    wanted = list(dict.fromkeys(email.strip().lower() for email in emails if email.strip()))
    if not wanted:
        return []
    rows = await session.execute(
        select(User.id, User.name, User.email)
        .where(func.lower(User.email).in_(wanted), *_active())
        .order_by(func.lower(User.name), User.id)
    )
    return [Account(user_id, name, email.lower()) for user_id, name, email in rows.all()]


async def owner_names(session: AsyncSession) -> dict[str, str]:
    """Each HubSpot owner's name by their id, archived ones too: a rep who left still has a name
    on an old deal (PLAN-V38 Part 2)."""
    rows = await session.execute(
        select(HubSpotOwner.owner_id, func.btrim(HubSpotOwner.name)).where(
            HubSpotOwner.name.is_not(None)
        )
    )
    return {owner_id: name for owner_id, name in rows.all() if name}
