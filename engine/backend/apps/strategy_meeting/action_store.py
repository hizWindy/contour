"""The actions' table (`strategy_meeting.actions`). Part 1 reads a person's own for the Now tile
and Today; Part 5 adds the lists, the tick and Undo.
"""

import uuid
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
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
