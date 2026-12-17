"""The actions' table (`strategy_meeting.actions`). Part 1 reads a person's own for the Now tile
and Today; Part 5 adds the lists, the tick and Undo.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Action


@dataclass(frozen=True)
class Late:
    """A person's late actions: how many, and the oldest one's due day."""

    count: int
    oldest_due: date | None


async def due_between(session: AsyncSession, owner_id: uuid.UUID, first: date, last: date) -> int:
    """How many of the person's open actions are due from `first` to `last`, both included."""
    found = await session.scalar(
        select(func.count())
        .select_from(Action)
        .where(
            Action.owner_id == owner_id,
            Action.status == "open",
            Action.due_on >= first,
            Action.due_on <= last,
        )
    )
    return int(found or 0)


async def late(session: AsyncSession, owner_id: uuid.UUID, today: date) -> Late:
    """The person's open actions due before `today`."""
    row = (
        await session.execute(
            select(func.count(), func.min(Action.due_on)).where(
                Action.owner_id == owner_id, Action.status == "open", Action.due_on < today
            )
        )
    ).one()
    return Late(count=int(row[0] or 0), oldest_due=row[1])


# --- Part 2: the key projects grid (lane K) ------------------------------------------------------


async def first_open(
    session: AsyncSession, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Action]:
    """Each project's open action that is due first. A project with none is left out."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Action)
        .where(Action.project_id.in_(wanted), Action.status == "open")
        .order_by(Action.project_id, Action.due_on, Action.created_at, Action.id)
        .ext(distinct_on(Action.project_id))
    )
    return {row.project_id: row for row in rows if row.project_id is not None}
