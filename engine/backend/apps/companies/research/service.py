"""Research a company and keep its report (PLAN-V29 T3-1, choices 2, 16 and 17).

- **The engine** is the project that researches companies (the Lead Finder), reached only
  through its hook (`CompanyLeads.research` in `core/company_leads.py`): Companies never imports
  it. Research takes the hook from every loaded project (`research_engine`), not only from those
  whose tick the person has, as the Companies page does (`deps.visible_leads`): the engine runs for
  people without the Lead Finder tick, and the Research tick (`companies.research`) gates it.
- **Starting one** (`start_report`): the same run of one company the Assistant starts, with the
  hook's mode and params, through the run manager. So it asks Claude in the People lane behind
  people's own requests with at most 2 places, sends each finding as it arrives, and the run's
  caps, the run limit and the daily limit apply as to any run. Then its row, as running. Only
  with the Research tick, and never a Viewer. The name given is the one sent to Claude: a route
  that starts one from a HubSpot company chooses it (PLAN-V27's rule, choice 17).
- **Its end** (`run_finished`): the run engine calls it when ANY run ends for good
  (`AppSpec.run_finished`), in the backend that ran the run, so the report is filled with nobody
  watching. `settle` finds the run's report, reads the lead from the run's `company_done` event,
  asks the hook for the report and saves it with the run's cost. A run that made no lead leaves a
  failed report, with why in plain words. A start that finds its run already over settles it too.
- **The style** (standard or deep) is `assistant_research_style` when it starts (choice 22).
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Final, Protocol

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research import store
from apps.companies.research.keys import Company, domain_of, hubspot_id_of
from apps.companies.research.models import ResearchReport
from apps.companies.research.words import (
    FAILED_NOTHING,
    FAILED_PROBLEM,
    FAILED_STOPPED,
    failed_because,
    research_unavailable,
)
from core.api.access import can_feature, feature_not_allowed, viewer_read_only
from core.apps import AppSpec
from core.auth import users
from core.auth.features import Feature, is_viewer
from core.auth.sessions import AuthContext
from core.company_leads import CompanyResearch
from core.config import Settings
from core.runs.schemas import RunOut

log = logging.getLogger(__name__)

RESEARCH: Final[Feature] = "companies.research"
OVER: Final = ("done", "failed", "cancelled")  # a run that ended for good: never `interrupted`

type Engine = tuple[str, CompanyResearch]  # (the project that runs it, its hook)


class RunStarter(Protocol):
    """What starts a run: the run manager (a test passes a fake)."""

    async def start(
        self,
        app: str,
        mode: str,
        params: dict[str, Any],
        idempotency_key: str | None = None,
    ) -> RunOut: ...


def research_engine(specs: Sequence[AppSpec]) -> Engine | None:
    """The project that researches companies, whoever asks (see the module text)."""
    for spec in specs:
        leads = spec.company_leads
        if leads is not None and leads.research is not None:
            return leads.app, leads.research
    return None


def may_start(auth: AuthContext | None) -> bool:
    """The Research tick (an Admin has every tick), and not a Viewer. With sign-in off, anyone
    may."""
    if auth is None:
        return True
    return not is_viewer(auth.user.role) and can_feature(auth, RESEARCH)


async def check_may_start(session: AsyncSession, auth: AuthContext | None) -> None:
    """403 `viewer_read_only` for a Viewer, 403 `feature_not_allowed` without the Research tick,
    each naming the Platform admin."""
    if may_start(auth):
        return
    name = await users.platform_admin_name(session)
    if auth is not None and is_viewer(auth.user.role):
        raise viewer_read_only(name)
    raise feature_not_allowed(RESEARCH, name)


async def start_report(
    session: AsyncSession,
    company: Company,
    *,
    runs: RunStarter,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    idempotency_key: str | None = None,
) -> ResearchReport:
    """Starts a research of one company and saves its report as running (see the module text).

    The run manager's own problems pass through as they are: 409 `run_already_active` while the
    run limit is full, 422 for a name it can't research, 409 `idempotency_key_reused`, and 503
    while the backend stops. The same Idempotency-Key gives the same run, so the same report."""
    await check_may_start(session, auth)
    if engine is None:
        raise research_unavailable()
    project, hook = engine
    if session.in_transaction():
        await session.rollback()  # no connection waits on the run's start
    run = await runs.start(
        project, hook.mode, hook.params(company.name, company.city), idempotency_key
    )
    row = await store.add_running(
        session,
        company,
        style=settings.assistant_research_style,
        run_id=run.id,
        made_by=auth.user.id if auth is not None else None,
    )
    await session.commit()
    ids = {"report_id": str(row.id), "run_id": str(run.id)}  # read now: a rollback expires `row`
    log.info("research_started", extra=ids)
    # A run that was over before its row was saved (a quick one, or a repeated start whose run
    # had ended) found nothing to fill when it ended: it is filled now. The start has already
    # worked, so a failure here is logged and the report stays running, for a later read to fill.
    try:
        now = await store.run_now(session, run.id)
        if now is not None and now.status in OVER:
            await settle(session, now, hook)
    except Exception as error:
        await session.rollback()
        log.warning("research_fill_failed", extra={**ids, "kind": type(error).__name__})
    await session.refresh(row)
    return row


def failure_words(run: RunOut, skipped_because: str | None) -> str:
    """Why a run made no report, for a person: stopped, skipped (in the run's words), or a
    problem."""
    if run.status == "cancelled":
        return FAILED_STOPPED
    if skipped_because:
        return failed_because(skipped_because)
    if run.status == "failed":
        return FAILED_PROBLEM
    return FAILED_NOTHING


async def settle(
    session: AsyncSession, run: RunOut, hook: CompanyResearch | None
) -> ResearchReport | None:
    """Fills the report `run` made, now that the run is over. None when the run has no report
    waiting: another project's run, or a report already filled. Commits."""
    row = await store.running_of_run(session, run.id)
    if row is None:
        if session.in_transaction():
            await session.rollback()
        return None
    lead_id, skipped_because = await store.company_outcome(session, run.id)
    report = None
    if hook is not None and lead_id is not None:
        report = await hook.report(session, lead_id)
    finished_at = run.finished_at or datetime.now(UTC)
    if report is not None:
        # A website or a sure HubSpot match the research found makes the key stronger.
        company = Company(
            name=row.company_name,
            city=row.city,
            domain=row.domain or domain_of(report.domain),
            hubspot_id=row.hubspot_id or hubspot_id_of(report.hubspot_id),
        )
        store.fill(row, report, company=company, cost=run.cost_usd, finished_at=finished_at)
    else:
        words = failure_words(run, skipped_because)
        store.fail(row, words, cost=run.cost_usd, finished_at=finished_at)
    await session.commit()
    log.info(
        "research_report_filled",
        extra={"report_id": str(row.id), "run_id": str(run.id), "status": row.status},
    )
    return row


async def run_finished(
    app: FastAPI, run: RunOut, session: AsyncSession, settings: Settings
) -> None:
    """`AppSpec.run_finished`: the run engine calls it once any run has ended for good. A run
    with no report waiting costs one read of an index."""
    engine = research_engine(getattr(app.state, "apps", []))
    await settle(session, run, engine[1] if engine is not None else None)
