"""The status updates' table (`strategy_meeting.updates`). Part 1 reads it for the Now tile and
Today; Part 3 adds the drafts and saving.
"""

import uuid
from collections.abc import Iterable
from datetime import date, datetime
from typing import Final

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Update

# An update a rep still has to check: a draft, or one HubSpot didn't take (Try again).
TO_CHECK: Final = ("draft", "not_saved")


async def last_saved(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, datetime]:
    """When each project's update was last saved. A project never saved is left out."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.execute(
        select(Update.project_id, func.max(Update.saved_at))
        .where(Update.project_id.in_(wanted), Update.saved_at.is_not(None))
        .group_by(Update.project_id)
    )
    return {project_id: saved_at for project_id, saved_at in rows.all() if saved_at}


async def to_check(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], meeting_on: date
) -> int:
    """How many of these projects' updates for the meeting on `meeting_on` wait for a check."""
    wanted = list(project_ids)
    if not wanted:
        return 0
    found = await session.scalar(
        select(func.count())
        .select_from(Update)
        .where(
            Update.project_id.in_(wanted),
            Update.meeting_on == meeting_on,
            Update.state.in_(TO_CHECK),
        )
    )
    return int(found or 0)


# --- Part 2: the key projects grid (lane K) ------------------------------------------------------


async def latest_saved(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Update]:
    """Each project's update that was saved last. A project never saved is left out."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Update)
        .where(Update.project_id.in_(wanted), Update.saved_at.is_not(None))
        .order_by(Update.project_id, Update.saved_at.desc(), Update.id)
        .ext(distinct_on(Update.project_id))
    )
    return {row.project_id: row for row in rows}


async def waiting_owners(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], meeting_on: date
) -> dict[uuid.UUID, frozenset[uuid.UUID]]:
    """Whose updates for the meeting on `meeting_on` wait for their check, by project."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.execute(
        select(Update.project_id, Update.owner_id).where(
            Update.project_id.in_(wanted),
            Update.meeting_on == meeting_on,
            Update.state.in_(TO_CHECK),
            Update.owner_id.is_not(None),
        )
    )
    found: dict[uuid.UUID, set[uuid.UUID]] = {}
    for project_id, owner_id in rows.all():
        if owner_id is not None:
            found.setdefault(project_id, set()).add(owner_id)
    return {project_id: frozenset(owners) for project_id, owners in found.items()}
