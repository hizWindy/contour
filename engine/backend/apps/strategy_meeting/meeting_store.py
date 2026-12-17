"""The meetings' table (`strategy_meeting.meetings`), and each meeting's copy of the list
(`strategy_meeting.meeting_projects`). Part 1 reads it for the meeting's week; Part 2 reads the
copies for what changed and the moved dates; Part 4 adds Start, End and the minutes.
"""

import uuid
from collections.abc import Iterable
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Meeting, MeetingProject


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


# --- Part 2: the key projects grid (lane K) ------------------------------------------------------


async def copy_of(session: AsyncSession, meeting_id: uuid.UUID) -> list[MeetingProject]:
    """A meeting's copy of the list, in the meeting's order."""
    rows = await session.scalars(
        select(MeetingProject)
        .where(MeetingProject.meeting_id == meeting_id)
        .order_by(MeetingProject.position, MeetingProject.id)
    )
    return list(rows)


async def copies_since(
    session: AsyncSession, project_ids: Iterable[uuid.UUID], since_on: date
) -> dict[uuid.UUID, list[MeetingProject]]:
    """Each project's copies in the meetings that ended, held on `since_on` or later, oldest
    first."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(MeetingProject)
        .join(Meeting, Meeting.id == MeetingProject.meeting_id)
        .where(
            MeetingProject.project_id.in_(wanted),
            Meeting.state == "ended",
            Meeting.meeting_on >= since_on,
        )
        .order_by(Meeting.meeting_on, Meeting.ended_at, MeetingProject.id)
    )
    found: dict[uuid.UUID, list[MeetingProject]] = {}
    for row in rows:
        if row.project_id is not None:
            found.setdefault(row.project_id, []).append(row)
    return found
