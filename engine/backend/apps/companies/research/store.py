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
- For the routes (T3-2): `page` (a page of reports with who started each, newest first),
  `named` (one report with who started it), `running_for` (a research of the company going now),
  `ended_running` (reports still running whose run is over or gone, for a read to fill),
  `run_key` (the Idempotency-Key a run was started with), `hubspot_company` (a HubSpot company in
  our copy) and `team_accounts` (the accounts of a HubSpot team's owners).
"""

import uuid
from collections.abc import Collection, Iterable, Sequence
from datetime import datetime
from decimal import Decimal
from typing import Final

from pydantic import ValidationError
from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research.keys import Company, city_key, name_key
from apps.companies.research.models import ResearchReport
from core.auth.models import User
from core.company_leads import CompanyReport
from core.hubspot.models import HubSpotCompany
from core.runs.models import Run
from core.runs.models import RunEvent as RunEventRow
from core.runs.schemas import CompanyDoneData, RunOut

# The events that end a company's part of a run: it made a lead, it failed, or it was skipped.
COMPANY_ENDS: Final = ("company_done", "company_failed", "company_skipped")
ACTIVE_RUNS: Final = ("queued", "running")
# A run whose report a read may fill: over for good, or interrupted (nothing resumes by itself).
ENDED_RUNS: Final = ("done", "failed", "cancelled", "interrupted")

type Named = tuple[ResearchReport, str | None]  # a report, and who started it, by name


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
    when both have one, else the domain when both have one, else the name and city, or the name
    alone for a name asked with no city (PLAN-V29 T3-5). A HubSpot company keeps the city in our
    copy, so another company of the same name elsewhere never reaches its call prep."""
    report = ResearchReport
    by_name: ColumnElement[bool] = report.name_key == name_key(company.name)
    if company.city is not None or company.hubspot_id is not None:
        by_name = and_(by_name, report.city_key == city_key(company.city))
    below_hubspot: ColumnElement[bool] = by_name
    if company.domain is not None:
        below_hubspot = or_(report.domain == company.domain, and_(report.domain.is_(None), by_name))
    if company.hubspot_id is None:
        return below_hubspot
    return or_(
        report.hubspot_id == company.hubspot_id,
        and_(report.hubspot_id.is_(None), below_hubspot),
    )


async def domain_names(session: AsyncSession, domain: str) -> list[str]:
    """The names of the HubSpot companies in our copy with this website's domain."""
    rows = await session.scalars(
        select(HubSpotCompany.name).where(HubSpotCompany.domain == domain).limit(10)
    )
    return list(rows)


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


async def fresh_for_hubspot(
    session: AsyncSession, hubspot_ids: Collection[str], since: datetime
) -> dict[str, ResearchReport]:
    """The newest finished report of each of these HubSpot companies, finished since `since`
    (My accounts' free pass, PLAN-V29 choice 24). One query for them all."""
    if not hubspot_ids:
        return {}
    rows = await session.scalars(
        select(ResearchReport)
        .where(
            ResearchReport.status == "done",
            ResearchReport.hubspot_id.in_(sorted(hubspot_ids)),
            ResearchReport.finished_at >= since,
        )
        .order_by(ResearchReport.hubspot_id, ResearchReport.finished_at.desc())
    )
    newest: dict[str, ResearchReport] = {}
    for row in rows:
        if row.hubspot_id is not None:
            newest.setdefault(row.hubspot_id, row)
    return newest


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


# --- For the routes (T3-2) ---------------------------------------------------------------------


def _with_names() -> Select[ResearchReport, str]:
    return select(ResearchReport, User.name).outerjoin(User, User.id == ResearchReport.made_by)


def _like(text: str) -> str:
    """`text` as an ILIKE pattern that finds it anywhere, with % and _ taken literally."""
    escaped = text.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def page(
    session: AsyncSession,
    *,
    makers: Sequence[uuid.UUID] | None,
    q: str,
    limit: int,
    offset: int,
    lead_id: uuid.UUID | None = None,
) -> tuple[int, list[Named]]:
    """A page of reports, newest first: everyone's (`makers` None) or those these accounts
    started; with `q`, those whose company or domain holds it; with `lead_id`, the one made from
    that lead card."""
    where: list[ColumnElement[bool]] = []
    if makers is not None:
        where.append(ResearchReport.made_by.in_(list(makers)))
    if lead_id is not None:
        where.append(ResearchReport.lead_id == lead_id)
    if q.strip():
        pattern = _like(q)
        where.append(
            or_(ResearchReport.company_name.ilike(pattern), ResearchReport.domain.ilike(pattern))
        )
    total = await session.scalar(select(func.count()).select_from(ResearchReport).where(*where))
    rows = await session.execute(
        _with_names()
        .where(*where)
        .order_by(ResearchReport.created_at.desc(), ResearchReport.id)
        .limit(limit)
        .offset(offset)
    )
    return int(total or 0), [(row, name) for row, name in rows]


async def named(session: AsyncSession, report_id: uuid.UUID) -> Named | None:
    """One report and who started it, read fresh."""
    found = (
        await session.execute(
            _with_names()
            .where(ResearchReport.id == report_id)
            .execution_options(populate_existing=True)
        )
    ).first()
    return (found[0], found[1]) if found is not None else None


async def current_named(session: AsyncSession, company: Company) -> Named | None:
    """The company's current report (`current`), with who started it."""
    found = (
        await session.execute(
            _with_names()
            .where(ResearchReport.status == "done", same_company(company))
            .order_by(
                ResearchReport.finished_at.desc(),
                ResearchReport.created_at.desc(),
                ResearchReport.id,
            )
            .limit(1)
        )
    ).first()
    return (found[0], found[1]) if found is not None else None


async def running_for(session: AsyncSession, company: Company) -> Named | None:
    """The newest research of the company whose run is going now (queued or running)."""
    found = (
        await session.execute(
            _with_names()
            .join(Run, Run.id == ResearchReport.run_id)
            .where(
                ResearchReport.status == "running",
                Run.status.in_(ACTIVE_RUNS),
                same_company(company),
            )
            .order_by(ResearchReport.created_at.desc(), ResearchReport.id)
            .limit(1)
        )
    ).first()
    return (found[0], found[1]) if found is not None else None


async def ended_running(
    session: AsyncSession,
    *,
    company: Company | None = None,
    report_id: uuid.UUID | None = None,
    limit: int = 20,
) -> list[tuple[uuid.UUID, uuid.UUID | None]]:
    """Reports still running whose run is over, interrupted or gone, oldest first: (the
    report, its run). Only the company's, or only this one, when given."""
    where: list[ColumnElement[bool]] = [
        ResearchReport.status == "running",
        or_(ResearchReport.run_id.is_(None), Run.status.in_(ENDED_RUNS)),
    ]
    if company is not None:
        where.append(same_company(company))
    if report_id is not None:
        where.append(ResearchReport.id == report_id)
    rows = await session.execute(
        select(ResearchReport.id, ResearchReport.run_id)
        .outerjoin(Run, Run.id == ResearchReport.run_id)
        .where(*where)
        .order_by(ResearchReport.created_at, ResearchReport.id)
        .limit(limit)
    )
    return [(report_id, run_id) for report_id, run_id in rows]


async def running_by_id(session: AsyncSession, report_id: uuid.UUID) -> ResearchReport | None:
    """A running report, locked until the caller commits. None once filled or failed."""
    return await session.scalar(
        select(ResearchReport)
        .where(ResearchReport.id == report_id, ResearchReport.status == "running")
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def run_key(session: AsyncSession, run_id: uuid.UUID) -> str | None:
    """The Idempotency-Key the run was started with, if any."""
    found: str | None = await session.scalar(select(Run.idempotency_key).where(Run.id == run_id))
    return found


async def hubspot_company(session: AsyncSession, hubspot_id: str) -> HubSpotCompany | None:
    """A HubSpot company in our copy, by its id."""
    return await session.get(HubSpotCompany, hubspot_id)


async def team_accounts(session: AsyncSession, owner_ids: Iterable[str]) -> list[uuid.UUID]:
    """The accounts linked to these HubSpot owners."""
    owners = list(owner_ids)
    if not owners:
        return []
    found = await session.scalars(select(User.id).where(User.hubspot_owner_id.in_(owners)))
    return list(found)
