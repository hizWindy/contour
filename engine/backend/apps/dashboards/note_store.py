"""`dashboards.notes`: the AI notes written ahead for a report (PLAN-V35 T5-1). Table code only:
what a note means is in `notes.py` (what changed) and `leads_worked.py`."""

import uuid
from collections.abc import Collection, Sequence
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards.tables import DashboardNote


async def by_id(session: AsyncSession, note_id: uuid.UUID) -> DashboardNote | None:
    return await session.get(DashboardNote, note_id)


async def add(
    session: AsyncSession,
    *,
    module: str,
    kind: str,
    period_start: date,
    code_lines: Sequence[str],
    facts: dict[str, Any],
    extra: dict[str, Any],
) -> uuid.UUID | None:
    """A new note for this report, kind and period, with code's own lines in it, still to be
    looked at by Claude. None when the period has one already: one statement, so a second job, or
    two at once, write one row and pay once. The caller commits."""
    made: uuid.UUID | None = await session.scalar(
        insert(DashboardNote)
        .values(
            id=uuid.uuid4(),
            module=module,
            kind=kind,
            period_start=period_start,
            status="drafting",
            code_lines=list(code_lines),
            facts=facts,
            extra=extra,
        )
        .on_conflict_do_nothing(
            index_elements=[DashboardNote.module, DashboardNote.kind, DashboardNote.period_start]
        )
        .returning(DashboardNote.id)
    )
    return made


async def retake(
    session: AsyncSession,
    note_id: uuid.UUID,
    *,
    code_lines: Sequence[str],
    facts: dict[str, Any],
    extra: dict[str, Any],
) -> bool:
    """Takes a finished note that has no AI text for a new go: code's lines as they count now,
    waiting for Claude again. True when this call took it: one statement, so two starts at once
    take it once. A note with AI text is never taken, so AI text is never paid for twice or
    replaced. What it cost before stays counted. The caller commits."""
    taken = await session.scalar(
        update(DashboardNote)
        .where(
            DashboardNote.id == note_id,
            DashboardNote.status != "drafting",
            DashboardNote.ai_written.is_(False),
        )
        .values(
            status="drafting",
            code_lines=list(code_lines),
            facts=facts,
            extra=extra,
            lines=None,
            error=None,
            finished_at=None,
            created_at=func.now(),  # when this go started: the stuck rule reads it
        )
        .returning(DashboardNote.id)
    )
    return taken is not None


async def of_period(
    session: AsyncSession, *, modules: Collection[str], kind: str, period_start: date
) -> list[DashboardNote]:
    """These reports' notes of one kind for one period. One query on the unique index."""
    if not modules:
        return []
    rows = await session.scalars(
        select(DashboardNote).where(
            DashboardNote.module.in_(sorted(modules)),
            DashboardNote.kind == kind,
            DashboardNote.period_start == period_start,
        )
    )
    return list(rows.all())


async def newest(
    session: AsyncSession, *, module: str, kind: str, until: date, limit: int
) -> list[DashboardNote]:
    """A report's notes of one kind, the newest period first, up to and including `until`."""
    rows = await session.scalars(
        select(DashboardNote)
        .where(
            DashboardNote.module == module,
            DashboardNote.kind == kind,
            DashboardNote.period_start <= until,
        )
        .order_by(DashboardNote.period_start.desc())
        .limit(limit)
    )
    return list(rows.all())


async def fail_stuck(
    session: AsyncSession,
    *,
    before: datetime,
    why: str,
    now: datetime,
    skip: Collection[uuid.UUID] = (),
) -> int:
    """Notes a restart left half written (made before `before`, still waiting for Claude) end
    with code's own lines and one plain line. `skip`: the notes this backend is writing right
    now, which are slow, not stuck. How many. The caller commits."""
    stuck = update(DashboardNote).where(
        DashboardNote.status == "drafting", DashboardNote.created_at < before
    )
    if skip:
        stuck = stuck.where(DashboardNote.id.not_in(sorted(skip, key=str)))
    failed = await session.scalars(
        stuck.values(status="failed", error=why, finished_at=now).returning(DashboardNote.id)
    )
    return len(failed.all())
