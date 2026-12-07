"""The database code for `ops.jobs` (PLAN-V35 T4-2): the list with its filters, one job, and the
small reads the other parts need. The rules are in `rules.py` and `jobs.py`.

The filters say in SQL what `rules.py` says in Python (`late`, `over_budget`, `handover_day`), so
a filter and a row's own flags never disagree. A test keeps the two the same.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Final, Literal

from sqlalchemy import ColumnElement, Select, and_, case, func, not_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.ops import variation_store
from apps.ops.rules import CSV_SOURCE, DONE, STAGES
from apps.ops.tables import Job
from core.auth.models import User

Sort = Literal["handover", "newest", "client", "stage"]
SORTS: Final[tuple[Sort, ...]] = ("handover", "newest", "client", "stage")


@dataclass(frozen=True)
class JobFilters:
    """What the Jobs list is asked for. Every part left out lists everything."""

    stages: tuple[str, ...] = ()
    manager_id: uuid.UUID | None = None
    unassigned: bool = False  # jobs with no project manager
    late: bool | None = None
    over_budget: bool | None = None
    open: bool | None = None  # True: not Done. False: Done only
    variations_waiting: bool | None = None
    handover_from: date | None = None  # the handover day, from this day ...
    handover_to: date | None = None  # ... to this one, both counted
    company_id: str | None = None  # the HubSpot company's id
    deal_id: str | None = None  # the HubSpot deal it came from
    q: str | None = None  # a word in the client, the site or the deal's name
    include_deleted: bool = False  # an admin's Show deleted (the API checks who)
    sort: Sort = "handover"


@dataclass(frozen=True)
class JobRecord:
    """A job as the list reads it: the row, its project manager's name, and its variations
    added up."""

    job: Job
    manager_name: str | None
    approved_cents: int
    waiting: int
    waiting_cents: int
    oldest_waiting: date | None


def late_sql(today: date) -> ColumnElement[bool]:
    """`rules.is_late`, in SQL."""
    return and_(
        Job.stage != DONE,
        Job.agreed_handover.is_not(None),
        or_(
            func.coalesce(Job.expected_handover > Job.agreed_handover, False),
            Job.agreed_handover < today,
        ),
    )


def handover_day_sql() -> ColumnElement[date]:
    """`rules.handover_day`, in SQL."""
    return func.coalesce(Job.handed_over_on, Job.expected_handover, Job.agreed_handover)


def _like(word: str) -> str:
    """A search word as a LIKE pattern, with its own % and _ taken as plain characters."""
    escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _records(today: date, filters: JobFilters) -> tuple[Select[Any], Any]:
    """The list's rows before sorting and paging, and the variations' totals it joins."""
    totals = variation_store.totals()
    approved = func.coalesce(totals.c.approved, 0)
    waiting = func.coalesce(totals.c.waiting, 0)
    query = (
        select(
            Job,
            User.name.label("manager_name"),
            approved.label("approved"),
            waiting.label("waiting"),
            func.coalesce(totals.c.waiting_cents, 0).label("waiting_cents"),
            totals.c.oldest_waiting.label("oldest_waiting"),
        )
        .outerjoin(totals, totals.c.job_id == Job.id)
        .outerjoin(User, User.id == Job.manager_id)
    )
    if not filters.include_deleted:
        query = query.where(Job.deleted_at.is_(None))
    if filters.stages:
        query = query.where(Job.stage.in_(filters.stages))
    if filters.manager_id is not None:
        query = query.where(Job.manager_id == filters.manager_id)
    if filters.unassigned:
        query = query.where(Job.manager_id.is_(None))
    if filters.open is not None:
        query = query.where(Job.stage != DONE if filters.open else Job.stage == DONE)
    if filters.late is not None:
        late = late_sql(today)
        query = query.where(late if filters.late else not_(late))
    if filters.over_budget is not None:
        # `rules.is_over_budget`, in SQL: spent is more than the budget with approved variations.
        # No budget (empty, or A$0: `rules.has_budget`) is never over.
        over = and_(
            func.coalesce(Job.budget_cents, 0) > 0, Job.spent_cents > Job.budget_cents + approved
        )
        query = query.where(over if filters.over_budget else not_(over))
    if filters.variations_waiting is not None:
        query = query.where(waiting > 0 if filters.variations_waiting else waiting == 0)
    day = handover_day_sql()
    if filters.handover_from is not None:
        query = query.where(day >= filters.handover_from)
    if filters.handover_to is not None:
        query = query.where(day <= filters.handover_to)
    if filters.company_id is not None:
        query = query.where(Job.hubspot_company_id == filters.company_id)
    if filters.deal_id is not None:
        query = query.where(Job.hubspot_deal_id == filters.deal_id)
    word = (filters.q or "").strip()
    if word:
        pattern = _like(word)
        query = query.where(
            or_(
                Job.client_name.ilike(pattern, escape="\\"),
                Job.site_address.ilike(pattern, escape="\\"),
                func.coalesce(Job.deal_name, "").ilike(pattern, escape="\\"),
            )
        )
    return query, totals


def _ordered(query: Select[Any], sort: Sort) -> Select[Any]:
    """Open jobs before Done ones, then by what was asked. The id last, so the order holds."""
    done_last = (Job.stage == DONE).asc()
    if sort == "newest":
        return query.order_by(Job.created_at.desc(), Job.id)
    if sort == "client":
        return query.order_by(func.lower(Job.client_name), Job.created_at.desc(), Job.id)
    if sort == "stage":
        places = {stage: place for place, stage in enumerate(STAGES)}
        return query.order_by(
            case(places, value=Job.stage, else_=len(places)),
            handover_day_sql().asc().nulls_last(),
            func.lower(Job.client_name),
            Job.id,
        )
    return query.order_by(
        done_last, handover_day_sql().asc().nulls_last(), func.lower(Job.client_name), Job.id
    )


def _record(row: Any) -> JobRecord:
    return JobRecord(
        job=row[0],
        manager_name=row.manager_name,
        approved_cents=int(row.approved),
        waiting=int(row.waiting),
        waiting_cents=int(row.waiting_cents),
        oldest_waiting=row.oldest_waiting,
    )


async def find(
    session: AsyncSession, filters: JobFilters, today: date, *, limit: int, offset: int
) -> tuple[list[JobRecord], int]:
    """One page of the list, and how many jobs match in all."""
    query, _ = _records(today, filters)
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    rows = await session.execute(_ordered(query, filters.sort).limit(limit).offset(offset))
    return [_record(row) for row in rows.all()], int(total or 0)


async def missed_handovers(
    session: AsyncSession, manager_id: uuid.UUID, today: date, *, limit: int
) -> list[JobRecord]:
    """This project manager's open jobs whose handover day has passed, the most recently missed
    first. However long ago: a job leaves this list when it is Done, or gets a later day."""
    query, _ = _records(
        today,
        JobFilters(open=True, manager_id=manager_id, handover_to=today - timedelta(days=1)),
    )
    rows = await session.execute(
        query.order_by(handover_day_sql().desc(), func.lower(Job.client_name), Job.id).limit(limit)
    )
    return [_record(row) for row in rows.all()]


async def get(
    session: AsyncSession, job_id: uuid.UUID, today: date, *, include_deleted: bool = False
) -> JobRecord | None:
    """One job as the list reads it. A deleted one only when asked for."""
    query, _ = _records(today, JobFilters(include_deleted=include_deleted))
    row = (await session.execute(query.where(Job.id == job_id))).first()
    return _record(row) if row is not None else None


async def lock(session: AsyncSession, job_id: uuid.UUID) -> Job | None:
    """The job's row, held until the transaction ends, so two changes take turns."""
    found: Job | None = await session.scalar(select(Job).where(Job.id == job_id).with_for_update())
    return found


async def of_deal(session: AsyncSession, deal_id: str) -> Job | None:
    """The deal's job, deleted or not (one deal makes one job)."""
    found: Job | None = await session.scalar(select(Job).where(Job.hubspot_deal_id == deal_id))
    return found


async def deal_ids_with_a_job(session: AsyncSession, deal_ids: Sequence[str]) -> set[str]:
    """Which of these deals have a job already, deleted or not."""
    if not deal_ids:
        return set()
    rows = await session.scalars(
        select(Job.hubspot_deal_id).where(Job.hubspot_deal_id.in_(list(deal_ids)))
    )
    return {deal_id for deal_id in rows if deal_id}


def tidy_key(client_name: str, site_address: str) -> tuple[str, str]:
    """How a client and site compare: lower case, with no spaces around. The database's own index
    for the old tool's file compares the same way (`uq_jobs_csv_client_site`)."""
    return client_name.strip().lower(), site_address.strip().lower()


CSV_PAIR_INDEX: Final = "uq_jobs_csv_client_site"  # the index's name in `tables.py`


async def csv_twin(
    session: AsyncSession, job_id: uuid.UUID, client_name: str, site_address: str
) -> bool:
    """Whether another job from the old tool's file, deleted or not, has this client and site.
    The database compares them here, the way its index does (`uq_jobs_csv_client_site`)."""
    with session.no_autoflush:  # the job itself may hold the new words, not saved yet
        found = await session.scalar(
            select(Job.id)
            .where(
                Job.source == CSV_SOURCE,
                Job.id != job_id,
                func.lower(Job.client_name) == func.lower(client_name),
                func.lower(func.btrim(Job.site_address)) == func.lower(func.btrim(site_address)),
            )
            .limit(1)
        )
    return found is not None


def is_csv_pair_clash(error: IntegrityError) -> bool:
    """Whether the database refused a write because two jobs from the old tool's file would
    have the same client and site. Any other refusal is a bug, not a clash."""
    diag = getattr(error.orig, "diag", None)
    return str(getattr(diag, "constraint_name", "") or "") == CSV_PAIR_INDEX


async def client_sites(session: AsyncSession) -> set[tuple[str, str]]:
    """Every job's client and site, tidied (`tidy_key`), deleted jobs too: what the old tool's
    file must not load again."""
    rows = await session.execute(select(Job.client_name, Job.site_address))
    return {tidy_key(client, site) for client, site in rows.all()}
