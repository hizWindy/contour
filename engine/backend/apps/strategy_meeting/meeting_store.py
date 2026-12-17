"""The meetings' table (`strategy_meeting.meetings`). Part 1 reads it for the meeting's week;
Part 4 adds Start, End and the minutes.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Meeting


async def open_meeting(session: AsyncSession) -> Meeting | None:
    """The meeting that is open now (started and not ended). There is one at most."""
    found: Meeting | None = await session.scalar(
        select(Meeting).where(Meeting.state == "open").limit(1)
    )
    return found


async def last_ended(session: AsyncSession) -> Meeting | None:
    """The meeting that ended last."""
    found: Meeting | None = await session.scalar(
        select(Meeting)
        .where(Meeting.state == "ended")
        .order_by(Meeting.ended_at.desc(), Meeting.id)
        .limit(1)
    )
    return found
