"""The AI text written ahead (`strategy_meeting.written_ahead`, choices 14 and 43): one row a kind
and subject. Part 2 writes the question to ask (`flags.py`) and reads whether a project has news
(Part 6 writes it). A page only reads these rows: it never asks Claude.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting.tables import WrittenAhead


async def by_projects(
    session: AsyncSession, kind: str, project_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, WrittenAhead]:
    """One kind's rows for these projects, by project."""
    wanted = list(project_ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(WrittenAhead).where(WrittenAhead.kind == kind, WrittenAhead.project_id.in_(wanted))
    )
    return {row.project_id: row for row in rows if row.project_id is not None}


async def ready_projects(
    session: AsyncSession, kind: str, project_ids: Iterable[uuid.UUID]
) -> frozenset[uuid.UUID]:
    """The projects with a ready text of this kind that has lines, like news to show."""
    wanted = list(project_ids)
    if not wanted:
        return frozenset()
    rows = await session.execute(
        select(WrittenAhead.project_id, WrittenAhead.lines).where(
            WrittenAhead.kind == kind,
            WrittenAhead.project_id.in_(wanted),
            WrittenAhead.status == "ready",
        )
    )
    return frozenset(
        project_id
        for project_id, lines in rows.all()
        if project_id is not None and isinstance(lines, list) and lines
    )


def add(session: AsyncSession, row: WrittenAhead) -> None:
    session.add(row)
