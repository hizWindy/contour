"""The database code for `ops.job_changes`, a job's history (PLAN-V35 T4-2, choice 30)."""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops.tables import JobChange
from core.auth.models import User

HISTORY_MAX = 200  # the most history rows one job's page reads


@dataclass(frozen=True)
class Change:
    """One line of a job's history, with who made it."""

    id: uuid.UUID
    at: datetime
    by_id: uuid.UUID | None
    by_name: str | None
    field: str
    from_value: str | None
    to_value: str | None


def add(
    session: AsyncSession,
    job_id: uuid.UUID,
    field: str,
    *,
    before: str | None,
    after: str | None,
    by: uuid.UUID | None,
    at: datetime,
) -> None:
    """Keeps one change. It is saved with the job, in the caller's transaction."""
    session.add(
        JobChange(
            job_id=job_id,
            field=field,
            from_value=before,
            to_value=after,
            changed_by=by,
            changed_at=at,
        )
    )


async def for_job(
    session: AsyncSession, job_id: uuid.UUID, *, limit: int = HISTORY_MAX
) -> list[Change]:
    """A job's history, the newest first."""
    rows = await session.execute(
        select(JobChange, User.name)
        .outerjoin(User, User.id == JobChange.changed_by)
        .where(JobChange.job_id == job_id)
        .order_by(JobChange.changed_at.desc(), JobChange.id)
        .limit(limit)
    )
    return [
        Change(
            id=change.id,
            at=change.changed_at,
            by_id=change.changed_by,
            by_name=name,
            field=change.field,
            from_value=change.from_value,
            to_value=change.to_value,
        )
        for change, name in rows.all()
    ]


async def stage_moves(session: AsyncSession, job_ids: Sequence[uuid.UUID]) -> list[JobChange]:
    """These jobs' stage history, the oldest first: when each was added (and at which stage) and
    each move since. For Reporting's facts."""
    if not job_ids:
        return []
    rows = await session.scalars(
        select(JobChange)
        .where(JobChange.job_id.in_(list(job_ids)), JobChange.field.in_(("created", "stage")))
        .order_by(JobChange.changed_at, JobChange.id)
    )
    return list(rows)
