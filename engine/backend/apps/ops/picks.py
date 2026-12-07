"""Ops' jobs to pick from, for another project's form (PLAN-V35 T4-2): Finance's "which job is
this cost for".

`job_picks(session, word, limit)` gives (the job's id, its label) pairs: jobs whose client, site
or deal name holds the word, live (not Done) jobs first, then A to Z by client. Deleted jobs are
left out. An empty word lists the first jobs in that order. The label is the client, then the
site: "Northwind, Level 3, 1 Sample Street".

Ops doesn't know who asks: the caller checks its own tick. `JOB_PICKS` hands both to the hook
Finance reads (`AppSpec.job_picks`, `core/job_picks.py`), as apps never import each other: the
search above, and `find_pick`, one job by its id, which Finance uses to check a claim's job and
to save the label Ops gives, never one the browser sent.
"""

import uuid
from typing import Final

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops.rules import DONE
from apps.ops.tables import Job
from core.job_picks import JobPick, JobPicks

LIMIT_MAX: Final = 50


def label_of(client_name: str, site_address: str) -> str:
    site = site_address.strip()
    return f"{client_name}, {site}" if site else client_name


async def job_picks(session: AsyncSession, word: str, limit: int) -> list[tuple[str, str]]:
    """See the module text. At most 50, however many are asked for."""
    query = select(Job.id, Job.client_name, Job.site_address).where(Job.deleted_at.is_(None))
    word = word.strip()
    if word:
        escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        query = query.where(
            or_(
                Job.client_name.ilike(pattern, escape="\\"),
                Job.site_address.ilike(pattern, escape="\\"),
                func.coalesce(Job.deal_name, "").ilike(pattern, escape="\\"),
            )
        )
    rows = await session.execute(
        query.order_by(
            (Job.stage == DONE).asc(), func.lower(Job.client_name), Job.created_at.desc(), Job.id
        ).limit(max(1, min(limit, LIMIT_MAX)))
    )
    return [(str(job_id), label_of(client, site)) for job_id, client, site in rows.all()]


async def search_picks(session: AsyncSession, word: str, limit: int) -> list[JobPick]:
    """The hook's search: `job_picks` as picks."""
    return [
        JobPick(id=job_id, label=label) for job_id, label in await job_picks(session, word, limit)
    ]


async def find_pick(session: AsyncSession, pick_id: str) -> JobPick | None:
    """The hook's look-up: one job that isn't deleted, by its id, or None (an id that isn't one
    of ours included). A Done job can still be picked: a cost can come in after the handover."""
    try:
        job_id = uuid.UUID(pick_id)
    except ValueError:
        return None
    row = (
        await session.execute(
            select(Job.id, Job.client_name, Job.site_address).where(
                Job.id == job_id, Job.deleted_at.is_(None)
            )
        )
    ).first()
    if row is None:
        return None
    return JobPick(id=str(row[0]), label=label_of(row[1], row[2]))


JOB_PICKS: Final = JobPicks(app="ops", kind="ops_job", search=search_picks, find=find_pick)
