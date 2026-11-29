"""The database code for `companies.research_reports` (PLAN-V29 T3-1). The service calls it; it
calls nothing above it.

- `add_running`: the row of a research that just started. One row for each run, so a repeated
  start (the same Idempotency-Key gives the same run) finds the row the first one made.
- `running_of_run`: the row a run fills, locked, while it waits for the run's end. The run's end
  and a start that sees the run already over can both try: the lock and `status = 'running'` let
  the first one write and the other find nothing.
- `fill` and `fail`: the row once the run has ended.
- `current`: a company's newest finished report, by the key rule (`keys.py`); `get`: one report.
- `run_now` and `company_outcome` read core's run tables: the run as it stands, and its last word
  on its company (the lead it made, or why it made none). They only read.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Final

from pydantic import ValidationError
from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research.keys import Company, city_key, name_key
from apps.companies.research.models import ResearchReport
from core.company_leads import CompanyReport
from core.runs.models import Run
from core.runs.models import RunEvent as RunEventRow
from core.runs.schemas import CompanyDoneData, RunOut

# The events that end a company's part of a run: it made a lead, it failed, or it was skipped.
COMPANY_ENDS: Final = ("company_done", "company_failed", "company_skipped")


async def add_running(
    session: AsyncSession,
    company: Company,
    *,
    style: str,
    run_id: uuid.UUID,
    made_by: uuid.UUID | None,
) -> ResearchReport:
    """Saves a research that just started, or finds the row its run already has. Not committed."""
    values = {
        "company_key": company.key,
        "company_name": company.name,
        "city": company.city,
        "domain": company.domain,
        "hubspot_id": company.hubspot_id,
        "name_key": name_key(company.name),
        "city_key": city_key(company.city),
        "status": "running",
        "style": style,
        "run_id": run_id,
        "made_by": made_by,
    }
    statement = (
        insert(ResearchReport)
        .values(**values)
        .on_conflict_do_nothing(
            index_elements=["run_id"], index_where=ResearchReport.run_id.is_not(None)
        )
        .returning(ResearchReport)
    )
    made = (await session.scalars(statement)).first()
    if made is not None:
        return made
    found = await session.scalar(
        select(ResearchReport)
        .where(ResearchReport.run_id == run_id)
        .execution_options(populate_existing=True)
    )
    if found is None:  # the conflict was on this run, so its row is there
        raise RuntimeError("A research's report row went missing")
    return found


async def running_of_run(session: AsyncSession, run_id: uuid.UUID) -> ResearchReport | None:
    """The report this run fills, while it is still running, locked until the caller commits.
    None when the run has no report, or another caller has filled it."""
    return await session.scalar(
        select(ResearchReport)
        .where(ResearchReport.run_id == run_id, ResearchReport.status == "running")
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def fill(
    row: ResearchReport,
    report: CompanyReport,
    *,
    company: Company,
    cost: Decimal,
    finished_at: datetime,
) -> None:
    """The row as a finished report of `company` (what we know of it now). Not committed."""
    row.status = "done"
    row.report = report.model_dump(mode="json")
    row.lead_id = report.lead_id
    row.result = report.result
    row.tier = report.tier
    row.score = report.score
    row.company_key = company.key
    row.domain = company.domain
    row.hubspot_id = company.hubspot_id
    row.cost_usd = cost
    row.error = None
    row.finished_at = finished_at


def fail(row: ResearchReport, words: str, *, cost: Decimal, finished_at: datetime) -> None:
    """The row as a research that ended without a report, and why. Not committed."""
    row.status = "failed"
    row.report = None
    row.error = words
    row.cost_usd = cost
    row.finished_at = finished_at


def same_company(company: Company) -> ColumnElement[bool]:
    """Reports of the same company, by the strongest part both know (`keys.py`): the HubSpot id
    when both have one, else the domain when both have one, else the name and city."""
    report = ResearchReport
    by_name = and_(
        report.name_key == name_key(company.name), report.city_key == city_key(company.city)
    )
    below_hubspot: ColumnElement[bool] = by_name
    if company.domain is not None:
        below_hubspot = or_(report.domain == company.domain, and_(report.domain.is_(None), by_name))
    if company.hubspot_id is None:
        return below_hubspot
    return or_(
        report.hubspot_id == company.hubspot_id,
        and_(report.hubspot_id.is_(None), below_hubspot),
    )


async def current(session: AsyncSession, company: Company) -> ResearchReport | None:
    """The company's current report: its newest finished one. None when it has none."""
    return await session.scalar(
        select(ResearchReport)
        .where(ResearchReport.status == "done", same_company(company))
        .order_by(
            ResearchReport.finished_at.desc(),
            ResearchReport.created_at.desc(),
            ResearchReport.id,
        )
        .limit(1)
    )


async def get(session: AsyncSession, report_id: uuid.UUID) -> ResearchReport | None:
    return await session.get(ResearchReport, report_id)


# --- Core's run tables, read only --------------------------------------------------------------


async def run_now(session: AsyncSession, run_id: uuid.UUID) -> RunOut | None:
    """The run as it stands now, or None for a run that isn't there."""
    row = await session.scalar(
        select(Run).where(Run.id == run_id).execution_options(populate_existing=True)
    )
    return RunOut.model_validate(row) if row is not None else None


async def company_outcome(
    session: AsyncSession, run_id: uuid.UUID
) -> tuple[uuid.UUID | None, str | None]:
    """The run's last word on its company: (the lead it made, None); (None, why it was skipped,
    in the run's plain words, like "Claude's daily limit is reached"); or (None, None) when it
    failed or said nothing. A failure's own reason holds an error id, so it isn't repeated."""
    event = await session.scalar(
        select(RunEventRow)
        .where(RunEventRow.run_id == run_id, RunEventRow.type.in_(COMPANY_ENDS))
        .order_by(RunEventRow.seq.desc())
        .limit(1)
    )
    if event is None:
        return None, None
    if event.type == "company_done":
        try:
            return CompanyDoneData.model_validate(event.data).lead_id, None
        except ValidationError:
            return None, None
    if event.type != "company_skipped":
        return None, None
    reason = event.data.get("reason") if isinstance(event.data, dict) else None
    return None, reason if isinstance(reason, str) and reason.strip() else None
