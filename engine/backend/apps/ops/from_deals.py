"""Jobs from won deals (PLAN-V35 T4-2, choice 26).

- **Which deals:** a deal in the **Sales Pipeline** whose stage says it is won ("Ordered -
  Contract Signed"), read by core's rule (`core/hubspot/deal_stages.py`), the one Reporting's
  Sales pipeline uses. A Whales Pipeline deal makes no job: a signed whale is moved to the Sales
  Pipeline as a new deal, and that one makes the job.
- **Once:** a deal that has a job makes no other, deleted or not (`uq_jobs_hubspot_deal_id`). Two
  starts at once can't make two either: the insert leaves a deal alone when its job is there.
- **The daily job** (`ops.jobs_from_deals`, 6:20 am Melbourne time, after the 6:00 HubSpot sync,
  **off** until someone switches it on): a job for each such deal won in the last
  `ops_won_deal_days` (90, an Admin setting) that has none. So the first morning doesn't fill
  Ops with years of old deals, and a deal won while the job was off for a week is still picked
  up. The day a deal was won is its close date, else the Melbourne day it entered its stage, as
  Reporting counts it. A won deal with neither is left for a person (the log says how many).
- **By hand** (`job_for_deal`, Sales' "Hand over to Ops"): the deal's job if it has one, else a
  new one, for a won Sales Pipeline deal of any age.
- **The new job:** the deal's company as the client (its name from our copy, else the deal's
  name), the deal's amount as the budget (none when HubSpot has no amount), stage Design and
  approvals, no project manager and no dates yet.

It reads our HubSpot copy only. Nothing is written to HubSpot, and nothing asks Claude.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Final

from fastapi import FastAPI
from sqlalchemy import func, literal_column, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.ops import change_store, job_store
from apps.ops.jobs import Actor
from apps.ops.rules import FIRST_STAGE, today_of
from apps.ops.tables import CENTS_MAX, NAME_MAX, Job
from core.api.errors import Problem
from core.db.engine import get_sessionmaker
from core.hubspot.deal_stages import (
    SALES_PIPELINE,
    is_main_pipeline,
    is_won_stage,
    won_stage_sql,
    words_sql,
)
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.prefs.service import effective_settings
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSpec,
    at_work,
    running_while_at_work,
)

log = logging.getLogger(__name__)

JOB_KEY: Final = "ops.jobs_from_deals"

DEAL_NOT_FOUND_TITLE: Final = "We can't find that deal"
DEAL_NOT_FOUND_DETAIL: Final = (
    "It may not be in our HubSpot copy yet. Press Sync on the Companies page, then try again."
)
NOT_WON_TITLE: Final = "This deal can't be handed over yet"
NOT_WON_DETAIL: Final = (
    "Only a won deal in the Sales Pipeline makes a job. Add the job by hand in Ops if it "
    "should have one."
)
DELETED_TITLE: Final = "This deal's job was deleted"
DELETED_DETAIL: Final = "An Admin can bring it back from Show deleted on the Jobs page."


@dataclass(frozen=True)
class WonDeal:
    """A won Sales Pipeline deal, as our copy has it."""

    id: str
    name: str
    company_id: str
    company_name: str | None
    amount: Decimal | None


@dataclass(frozen=True)
class Made:
    """What one pass did."""

    made: int  # new jobs
    undated: int  # won deals with no day they were won: left for a person


def won_on_sql() -> Any:
    """The day a deal was won: its close date, else the Melbourne day it entered its stage, as
    Reporting's Sales pipeline counts it (`SalesDeal.closed_on`)."""
    entered = func.date(
        func.timezone(literal_column("'Australia/Melbourne'"), HubSpotDeal.stage_entered_at)
    )
    return func.coalesce(HubSpotDeal.close_date, entered)


def _won() -> list[Any]:
    """A won deal of the Sales Pipeline, in SQL."""
    return [words_sql(HubSpotDeal.pipeline) == SALES_PIPELINE, won_stage_sql(HubSpotDeal.stage)]


def _no_job() -> Any:
    return ~select(Job.id).where(Job.hubspot_deal_id == HubSpotDeal.hubspot_deal_id).exists()


async def won_deals(session: AsyncSession, since: date) -> list[WonDeal]:
    """The won Sales Pipeline deals with no job yet, won on or after `since`, the oldest first."""
    won_on = won_on_sql()
    rows = await session.execute(
        select(
            HubSpotDeal.hubspot_deal_id,
            HubSpotDeal.name,
            HubSpotDeal.hubspot_company_id,
            HubSpotCompany.name.label("company_name"),
            HubSpotDeal.amount_aud,
        )
        .outerjoin(HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id)
        .where(*_won(), won_on >= since, _no_job())
        .order_by(won_on, HubSpotDeal.hubspot_deal_id)
    )
    return [
        WonDeal(id=deal_id, name=name, company_id=company_id, company_name=company, amount=amount)
        for deal_id, name, company_id, company, amount in rows.all()
    ]


async def undated_deals(session: AsyncSession) -> int:
    """How many won Sales Pipeline deals with no job have no day they were won."""
    found = await session.scalar(
        select(func.count())
        .select_from(HubSpotDeal)
        .where(*_won(), won_on_sql().is_(None), _no_job())
    )
    return int(found or 0)


def budget_of(amount: Decimal | None) -> int | None:
    """A deal's amount as a budget in whole cents. None when HubSpot has no amount, or one a
    budget can't be: zero (a deal with no amount typed yet is no budget, `rules.has_budget`),
    below zero, or past the most a job keeps."""
    if amount is None:
        return None
    cents = int((amount * 100).to_integral_value(rounding=ROUND_HALF_UP))
    return cents if 0 < cents <= CENTS_MAX else None


def client_of(deal: WonDeal) -> str:
    """The client's name for the job: the company's in our copy, else the deal's."""
    name = (deal.company_name or "").strip() or deal.name.strip() or "A client"
    return name[:NAME_MAX].strip()


async def _insert(
    session: AsyncSession, deal: WonDeal, *, by: uuid.UUID | None, now: datetime
) -> uuid.UUID | None:
    """Makes the deal's job, or leaves it alone when the deal has one. The new job's id, or None.
    It is saved with the caller's transaction."""
    job_id = uuid.uuid4()
    made = await session.scalar(
        insert(Job)
        .values(
            id=job_id,
            client_name=client_of(deal),
            hubspot_company_id=deal.company_id,
            hubspot_deal_id=deal.id,
            deal_name=deal.name.strip()[:NAME_MAX] or None,
            stage=FIRST_STAGE,
            budget_cents=budget_of(deal.amount),
            source="deal",
            created_by=by,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(
            index_elements=[Job.hubspot_deal_id], index_where=Job.hubspot_deal_id.is_not(None)
        )
        .returning(Job.id)
    )
    if made is None:
        return None
    change_store.add(session, job_id, "created", before=None, after=FIRST_STAGE, by=by, at=now)
    return job_id


async def make_jobs(session: AsyncSession, *, look_back_days: int, now: datetime) -> Made:
    """One pass: a job for each won Sales Pipeline deal of the last `look_back_days` that has
    none (see the module text)."""
    since = today_of(now) - timedelta(days=look_back_days)
    made = 0
    for deal in await won_deals(session, since):
        if await _insert(session, deal, by=None, now=now) is not None:
            made += 1
    undated = await undated_deals(session)
    await session.commit()
    return Made(made=made, undated=undated)


async def job_for_deal(
    session: AsyncSession, deal_id: str, actor: Actor, now: datetime
) -> tuple[uuid.UUID, bool]:
    """The deal's job, found or made (Sales' "Hand over to Ops"): (the job's id, whether it was
    made just now). 404 for a deal our copy doesn't have, 409 for one that isn't a won Sales
    Pipeline deal, and 409 for one whose job was deleted."""
    existing = await job_store.of_deal(session, deal_id)
    if existing is None:
        row = (
            await session.execute(
                select(
                    HubSpotDeal.name,
                    HubSpotDeal.hubspot_company_id,
                    HubSpotCompany.name.label("company_name"),
                    HubSpotDeal.amount_aud,
                    HubSpotDeal.pipeline,
                    HubSpotDeal.stage,
                )
                .outerjoin(
                    HubSpotCompany, HubSpotCompany.hubspot_id == HubSpotDeal.hubspot_company_id
                )
                .where(HubSpotDeal.hubspot_deal_id == deal_id)
            )
        ).first()
        if row is None:
            raise Problem(404, DEAL_NOT_FOUND_TITLE, DEAL_NOT_FOUND_DETAIL, code="deal_not_found")
        if not (is_main_pipeline(row.pipeline) and is_won_stage(row.stage)):
            raise Problem(409, NOT_WON_TITLE, NOT_WON_DETAIL, code="deal_not_won")
        deal = WonDeal(
            id=deal_id,
            name=row.name,
            company_id=row.hubspot_company_id,
            company_name=row.company_name,
            amount=row.amount_aud,
        )
        made = await _insert(session, deal, by=actor.user_id, now=now)
        await session.commit()
        if made is not None:
            return made, True
        existing = await job_store.of_deal(session, deal_id)  # another start made it just now
        if existing is None:  # it can't be: the insert said the deal has a job
            raise Problem(404, DEAL_NOT_FOUND_TITLE, DEAL_NOT_FOUND_DETAIL, code="deal_not_found")
    if existing.deleted_at is not None:
        raise Problem(409, DELETED_TITLE, DELETED_DETAIL, code="job_deleted")
    return existing.id, False


# --- The schedule --------------------------------------------------------------------------------


def _sessions(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


async def start(context: JobContext) -> JobResult:
    """One pass, done before it answers: a few small queries on our own tables."""
    with at_work(context.app, JOB_KEY):  # its `running` hook (PLAN-V36 T5-1)
        async with _sessions(context.app)() as session:
            settings = await effective_settings(session)
            done = await make_jobs(
                session, look_back_days=settings.ops_won_deal_days, now=context.now
            )
    log.info("ops_jobs_from_deals", extra={"made": done.made, "undated": done.undated})
    return JobResult(ref=f"jobs-from-deals:{today_of(context.now).isoformat()}")


async def estimate(context: JobContext) -> JobEstimate:
    zero = Decimal(0)
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=zero,
        worst_usd=zero,
        cap_usd=zero,
        daily_left_usd=zero,
        basis="Free: it reads our HubSpot copy, with no Claude and no HubSpot request.",
    )


def describe(settings: dict[str, Any]) -> str:
    return (
        "Makes a job in Ops for each deal newly won in the Sales Pipeline, once. Nothing is "
        "written to HubSpot."
    )


def check_settings(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(
            "Jobs from won deals has no choices here. How far back it looks is on Admin, Settings."
        )
    return {}


JOBS: Final = (
    JobSpec(
        key=JOB_KEY,
        project="ops",
        title="Ops: jobs from won deals",
        start=start,
        running=running_while_at_work(JOB_KEY),
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 20)), enabled=False
        ),
        estimate=estimate,
        describe=describe,
        check_settings=check_settings,
        ticks=("ops.jobs",),  # PLAN-V36 choice 18
        pages=(JobPage("/ops/jobs", ("ops.jobs",)),),
    ),
)
