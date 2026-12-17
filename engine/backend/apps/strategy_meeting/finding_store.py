"""What AI found in a meeting's transcript (`strategy_meeting.findings`, PLAN-V38 choice 28): what
the live notes missed and its recommendations, each with a short quote, who said it and when.
Never the transcript itself.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import Finding


async def of_meeting(session: AsyncSession, meeting_id: uuid.UUID) -> list[Finding]:
    """The meeting's findings: what the notes missed first, then the recommendations."""
    rows = await session.scalars(
        select(Finding)
        .where(Finding.meeting_id == meeting_id)
        .order_by(Finding.kind, Finding.created_at, Finding.id)
    )
    return list(rows)


async def get(
    session: AsyncSession, meeting_id: uuid.UUID, finding_id: uuid.UUID, *, lock: bool = False
) -> Finding | None:
    query = select(Finding).where(Finding.id == finding_id, Finding.meeting_id == meeting_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    found: Finding | None = await session.scalar(query)
    return found


async def replace_from_transcript(
    session: AsyncSession, meeting_id: uuid.UUID, rows: Sequence[Finding]
) -> None:
    """A new transcript's findings, in place of an earlier one's that weren't added to the
    minutes. The caller commits."""
    await session.execute(
        delete(Finding).where(
            Finding.meeting_id == meeting_id,
            Finding.source == "transcript",
            Finding.state != "added",
        )
    )
    session.add_all(rows)
