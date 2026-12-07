"""The database code for `ops.variations` (PLAN-V35 T4-2). Reads and small writes only: the rules
are in `jobs.py`."""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import Subquery, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops.tables import Job, Variation


def totals() -> Subquery:
    """Each job's variations added up: the approved cents (they raise the budget), and how many
    are waiting, their cents and the day the oldest was sent. One row a job that has any."""
    approved = Variation.status == "approved"
    waiting = Variation.status == "waiting"
    return (
        select(
            Variation.job_id.label("job_id"),
            func.coalesce(func.sum(Variation.amount_cents).filter(approved), 0).label("approved"),
            func.count().filter(waiting).label("waiting"),
            func.coalesce(func.sum(Variation.amount_cents).filter(waiting), 0).label(
                "waiting_cents"
            ),
            func.min(Variation.sent_on).filter(waiting).label("oldest_waiting"),
        )
        .group_by(Variation.job_id)
        .subquery("variation_totals")
    )


async def for_job(session: AsyncSession, job_id: uuid.UUID) -> list[Variation]:
    """A job's variations, the newest sent first."""
    rows = await session.scalars(
        select(Variation)
        .where(Variation.job_id == job_id)
        .order_by(Variation.sent_on.desc(), Variation.created_at.desc(), Variation.id)
    )
    return list(rows)


async def lock(
    session: AsyncSession, job_id: uuid.UUID, variation_id: uuid.UUID
) -> Variation | None:
    """One variation of this job, held until the transaction ends, so two changes take turns."""
    found: Variation | None = await session.scalar(
        select(Variation)
        .where(Variation.id == variation_id, Variation.job_id == job_id)
        .with_for_update()
    )
    return found


@dataclass(frozen=True)
class Waiting:
    """A variation still waiting for the client, with its job."""

    id: uuid.UUID
    job_id: uuid.UUID
    client_name: str
    manager_id: uuid.UUID | None
    description: str
    amount_cents: int
    sent_on: date


def _waiting(row: Any) -> Waiting:
    return Waiting(
        id=row.id,
        job_id=row.job_id,
        client_name=row.client_name,
        manager_id=row.manager_id,
        description=row.description,
        amount_cents=int(row.amount_cents),
        sent_on=row.sent_on,
    )


async def oldest_waiting(
    session: AsyncSession,
    *,
    limit: int,
    manager_id: uuid.UUID | None = None,
    sent_by: date | None = None,
) -> tuple[list[Waiting], int]:
    """The waiting variations of live jobs, the oldest sent first, with how many there are in
    all. `manager_id`: one project manager's jobs only. `sent_by`: sent on or before this day."""
    wanted = [Variation.status == "waiting", Job.deleted_at.is_(None)]
    if manager_id is not None:
        wanted.append(Job.manager_id == manager_id)
    if sent_by is not None:
        wanted.append(Variation.sent_on <= sent_by)
    joined = select(Variation.id).join(Job, Job.id == Variation.job_id).where(*wanted)
    total = await session.scalar(select(func.count()).select_from(joined.subquery()))
    rows = await session.execute(
        select(
            Variation.id,
            Variation.job_id,
            Job.client_name,
            Job.manager_id,
            Variation.description,
            Variation.amount_cents,
            Variation.sent_on,
        )
        .join(Job, Job.id == Variation.job_id)
        .where(*wanted)
        .order_by(Variation.sent_on, Variation.created_at, Variation.id)
        .limit(limit)
    )
    return [_waiting(row) for row in rows.all()], int(total or 0)


async def of_jobs(session: AsyncSession, job_ids: Sequence[uuid.UUID]) -> list[Variation]:
    """Every variation of these jobs, for Reporting's facts."""
    if not job_ids:
        return []
    rows = await session.scalars(
        select(Variation)
        .where(Variation.job_id.in_(list(job_ids)))
        .order_by(Variation.sent_on, Variation.id)
    )
    return list(rows)
