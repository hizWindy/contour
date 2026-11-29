"""Reading reports (PLAN-V29 T3-2, choices 18 and 19): a company's current report, the list, and
one report. Free: our copy only, and the run estimate's cost for the one question.

- **The current report** of a company is its newest finished one (`store.current_named`), `fresh`
  while it is younger than `research_reuse_days` (30, TBC): it then opens at once, with Research
  again. An older one stays in the company's history. A research of the company going now comes
  too, so the website follows it instead of starting another.
- **The list** is every report, newest first: everyone's (All), mine (the ones I started), or my
  team's (started by the accounts of my HubSpot teams' owners, as Meetings' My team reads them).
  Searchable by company or domain.
- **Each read fills what a run's end missed** first (`service.settle_ended`), so a report left
  running because the backend stopped at the wrong moment is never shown as going for ever.

The rows say who started each report, by name. Everyone with the Research tick reads every
report (choice 18); Viewers too.
"""

import uuid
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_find import EstimateFn
from apps.companies.assistant_research import COST_USD, cost_of_one, dollars
from apps.companies.meeting_store import (
    NO_TEAM,
    NO_TEAMS_IN_HUBSPOT,
    NOT_LINKED_TEAM,
    team_state_of,
)
from apps.companies.research import service, store
from apps.companies.research.keys import Company
from apps.companies.research.models import ResearchReport
from apps.companies.research.schemas import (
    CurrentReport,
    ReportOut,
    ReportPage,
    ReportRow,
    ReportWho,
    ResearchStarted,
    ResearchStartIn,
)
from apps.companies.research.service import Engine, RunStarter, settle_ended
from apps.companies.research.words import NO_ACCOUNT, report_not_found
from core.auth.sessions import AuthContext
from core.company_leads import CompanyReport, CompanyResearch
from core.config import Settings
from core.hubspot.owners import teams_of


def is_fresh(row: ResearchReport, now: datetime, reuse_days: int) -> bool:
    """Done, and younger than `reuse_days`."""
    return (
        row.status == "done"
        and row.finished_at is not None
        and row.finished_at >= now - timedelta(days=reuse_days)
    )


def row_out(found: store.Named, *, auth: AuthContext | None, now: datetime, days: int) -> ReportRow:
    row, started_by = found
    return ReportRow.model_validate(
        {
            "id": row.id,
            "company": row.company_name,
            "city": row.city,
            "domain": row.domain,
            "hubspot_id": row.hubspot_id,
            "status": row.status,
            "style": row.style,
            "result": row.result,
            "tier": row.tier,
            "score": row.score,
            "cost_usd": row.cost_usd,
            "error": row.error,
            "started_by": started_by,
            "mine": auth is not None and row.made_by == auth.user.id,
            "fresh": is_fresh(row, now, days),
            "run_id": row.run_id,
            "created_at": row.created_at,
            "finished_at": row.finished_at,
        }
    )


def report_out(
    found: store.Named, *, auth: AuthContext | None, now: datetime, days: int
) -> ReportOut:
    row = found[0]
    body = CompanyReport.model_validate(row.report) if row.report is not None else None
    return ReportOut(**row_out(found, auth=auth, now=now, days=days).model_dump(), report=body)


def hook_of(engine: Engine | None) -> CompanyResearch | None:
    return engine[1] if engine is not None else None


async def current(
    session: AsyncSession,
    company: Company,
    *,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    now: datetime,
    estimate: EstimateFn | None,
) -> CurrentReport:
    """What we already have on the company, and the one question a new research asks."""
    await settle_ended(session, hook_of(engine), company=company)
    days = settings.research_reuse_days
    done = await store.current_named(session, company)
    going = await store.running_for(session, company)
    shown_done = row_out(done, auth=auth, now=now, days=days) if done is not None else None
    shown_going = row_out(going, auth=auth, now=now, days=days) if going is not None else None
    if session.in_transaction():
        await session.rollback()  # it only read: no connection waits on the estimate
    cost: Decimal = COST_USD
    if engine is not None:
        cost = await cost_of_one(estimate, engine[0], engine[1], company.name)
    return CurrentReport(
        report=shown_done,
        fresh=shown_done is not None and shown_done.fresh,
        running=shown_going,
        reuse_days=days,
        cost_usd=cost,
        question=f"Research {company.name}? About {dollars(cost)}.",
    )


async def report_page(
    session: AsyncSession,
    *,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    now: datetime,
    who: ReportWho,
    q: str,
    limit: int,
    offset: int,
) -> ReportPage:
    """Every report, mine or my team's, newest first (see the module text)."""
    await settle_ended(session, hook_of(engine))
    makers: list[uuid.UUID] | None = None  # everyone's
    reason: str | None = None
    if who != "all":
        makers, reason = await who_started(session, auth, who)
    if makers == []:
        return ReportPage(total=0, items=[], who=who, empty_reason=reason)
    total, rows = await store.page(session, makers=makers, q=q, limit=limit, offset=offset)
    days = settings.research_reuse_days
    items = [row_out(found, auth=auth, now=now, days=days) for found in rows]
    return ReportPage(total=total, items=items, who=who, empty_reason=reason)


async def who_started(
    session: AsyncSession, auth: AuthContext | None, who: ReportWho
) -> tuple[list[uuid.UUID], str | None]:
    """The accounts whose reports Mine or My team shows, and why it shows none, if it can't."""
    if auth is None:
        return [], NO_ACCOUNT
    if who == "mine":
        return [auth.user.id], None
    owner = auth.user.hubspot_owner_id
    teams = await teams_of(session, owner)
    state = team_state_of(owner, teams)
    if state != "ready":
        return [], {
            "none_in_hubspot": NO_TEAMS_IN_HUBSPOT,
            "not_linked": NOT_LINKED_TEAM,
            "no_team": NO_TEAM,
        }[state]
    return [auth.user.id, *await store.team_accounts(session, teams.members)], None


async def one(
    session: AsyncSession,
    report_id: uuid.UUID,
    *,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    now: datetime,
) -> ReportOut:
    """One report, with its body once done. 404 `report_not_found`."""
    found = await store.named(session, report_id)
    if found is None:
        raise report_not_found()
    # A running report whose run ended unseen is filled now.
    running = found[0].status == "running"
    if running and await settle_ended(session, hook_of(engine), report_id=report_id):
        found = await store.named(session, report_id)
        if found is None:
            raise report_not_found()
    return report_out(found, auth=auth, now=now, days=settings.research_reuse_days)


async def start(
    session: AsyncSession,
    body: ResearchStartIn,
    *,
    runs: RunStarter,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    now: datetime,
    idempotency_key: str | None,
) -> ResearchStarted:
    """Starts a research (`service.start`), and answers its row."""
    row, started = await service.start(
        session,
        body,
        runs=runs,
        engine=engine,
        auth=auth,
        settings=settings,
        idempotency_key=idempotency_key,
    )
    found = await store.named(session, row.id)
    if found is None:  # a row this request saved or read a moment ago
        raise report_not_found()
    shown = row_out(found, auth=auth, now=now, days=settings.research_reuse_days)
    return ResearchStarted(report=shown, started=started)


async def run_of(session: AsyncSession, report_id: uuid.UUID) -> uuid.UUID | None:
    """The run a report's findings come from: None once its run is no longer kept. 404
    `report_not_found`."""
    row = await store.get(session, report_id)
    if row is None:
        raise report_not_found()
    return row.run_id
