"""The AI text written ahead (`strategy_meeting.written_ahead`, choices 14 and 43): one row a kind
and subject. Part 2 writes the question to ask (`flags.py`) and reads whether a project has news.
Part 6 writes the win plan (`win_plan.py`), the handover note (`handover.py`) and the news
(`news.py`), one row a project each, and adds one row a period: the monthly check
(`list_check.py`, a month) and the realistic total's "Why?" (`total.py`, a quarter). A page only
reads these rows: it never asks Claude.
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


async def of_project(
    session: AsyncSession, kind: str, project_id: uuid.UUID, *, lock: bool = False
) -> WrittenAhead | None:
    """A project's row of one kind (its subject is the project's id). `lock`: held until the
    commit, for a change."""
    query = select(WrittenAhead).where(
        WrittenAhead.kind == kind, WrittenAhead.subject == str(project_id)
    )
    found: WrittenAhead | None = await session.scalar(query.with_for_update() if lock else query)
    return found


async def drafting(session: AsyncSession, kind: str, *, most: int) -> list[WrittenAhead]:
    """Rows of one kind still being written, the oldest first, held until the commit. A row
    another writer holds now is passed over, so two writers never take the same one."""
    rows = await session.scalars(
        select(WrittenAhead)
        .where(WrittenAhead.kind == kind, WrittenAhead.status == "drafting")
        .order_by(WrittenAhead.updated_at, WrittenAhead.id)
        .limit(most)
        .with_for_update(skip_locked=True)
    )
    return list(rows)


# --- Part 6: one row a period, like the monthly check and the realistic total ------------------


async def by_subject(
    session: AsyncSession, kind: str, subject: str, *, lock: bool = False
) -> WrittenAhead | None:
    """The row of this kind about this subject, like a month or a quarter. `lock`: held until the
    commit, for a change."""
    query = select(WrittenAhead).where(WrittenAhead.kind == kind, WrittenAhead.subject == subject)
    found: WrittenAhead | None = await session.scalar(query.with_for_update() if lock else query)
    return found


async def newest_ready(session: AsyncSession, kind: str) -> WrittenAhead | None:
    """The newest ready row of this kind, by when it was written."""
    found: WrittenAhead | None = await session.scalar(
        select(WrittenAhead)
        .where(WrittenAhead.kind == kind, WrittenAhead.status == "ready")
        .order_by(WrittenAhead.made_at.desc().nulls_last(), WrittenAhead.id)
        .limit(1)
    )
    return found
