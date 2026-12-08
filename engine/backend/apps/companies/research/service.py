"""Research a company and keep its report (PLAN-V29 T3-1, choices 2, 16 and 17).

- **The engine** is the project that researches companies (the Lead Finder), reached only
  through its hook (`CompanyLeads.research` in `core/company_leads.py`): Companies never imports
  it. Research takes the hook from every loaded project (`research_engine`), not only from those
  whose tick the person has, as the Companies page does (`deps.visible_leads`): the engine runs for
  people without the Lead Finder tick, and the Research tick (`companies.research`) gates it.
- **Starting one** (`start_report`): the same run of one company the Assistant starts, with the
  hook's mode and params, through the run manager. So it asks Claude in the People lane behind
  people's own requests with at most 2 places, sends each finding as it arrives, and the run's
  caps and the daily limit apply as to any run. Then its row, as running. Only with the Research
  tick, and never a Viewer. A route that starts one from a HubSpot company chooses the name sent
  to Claude (`name_for_claude`, PLAN-V27's rule), and the run is marked as from HubSpot
  (`from_hubspot`, PLAN-V29 T3-5), so Signal Hire is told the name only while HubSpot names may
  go there. Another run going never stops a start (PLAN-V36 choice 1): only the run engine's
  safety net does, in its own plain words (409 `too_many_runs`).
- **Its end** (`run_finished`): the run engine calls it when ANY run ends for good
  (`AppSpec.run_finished`), in the backend that ran the run, so the report is filled with nobody
  watching. `settle` finds the run's report, reads the lead from the run's `company_done` event,
  asks the hook for the report and saves it with the run's cost. A run that made no lead leaves a
  failed report, with why in plain words. A start that finds its run already over settles it too.
- **The style** (standard or deep) is `assistant_research_style` when it starts (choice 22).
- **From a request** (T3-2, `company_from` and `start`): a HubSpot company picked from our copy is
  researched with its city and domain unless typed, and its report is keyed and named by our
  copy. The name sent to Claude is the one in the box, as the Assistant sends the rep's own words
  (PLAN-V29 T3-5): HubSpot's spelling goes only while HubSpot names may go to Claude. The person
  asked for this research, so it runs whatever that switch says (choice 17); the switch still
  governs the monthly scan and the deal reviews. A typed website goes in the key, though the run
  isn't given it. While a research of the same company is going, a start gives that one back,
  so two people never pay twice for it.
- **One start of a company at a time** (`going_or_start`, PLAN-V36 T4-4): the box and the
  Assistant's "Research Northwind" both give back the research of the company going now (by
  `store.same_company`), and start one only when none is. Since PLAN-V36 choice 1 lets runs go at
  once, locks in memory (`_STARTS`), one for each part `same_company` matches on (the name, the
  domain and the HubSpot id), hold the check, the start and the saved row together, so two clicks
  at the same moment start one run, even with two names for one website. One backend runs every run
  (PLAN-V36 choice 2), so a lock in memory is enough.
- **The key at the end** gets stronger from a website or a HubSpot match the research found only
  when that company's name is the one asked about (`keys.same_name`), so a wrong website never
  moves a report to another company.
- **A read fills what the end missed** (`settle_ended`): a report still running whose run is
  over, interrupted (nothing resumes by itself) or gone is filled or failed when it is read.
"""

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any, Final, Protocol

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research import store
from apps.companies.research.keys import Company, domain_of, hubspot_id_of, name_key, same_name
from apps.companies.research.models import ResearchReport
from apps.companies.research.schemas import ResearchStartIn
from apps.companies.research.words import (
    FAILED_NOTHING,
    FAILED_PROBLEM,
    FAILED_RESTARTED,
    FAILED_RUN_GONE,
    FAILED_STOPPED,
    bad_name,
    company_not_found,
    failed_because,
    needs_a_name,
    research_unavailable,
)
from core.api.access import can_feature, feature_not_allowed, viewer_read_only
from core.api.errors import Problem
from core.apps import AppSpec
from core.auth import users
from core.auth.features import Feature, is_viewer
from core.auth.sessions import AuthContext
from core.company_leads import CompanyReport, CompanyResearch
from core.config import Settings
from core.hubspot.models import HubSpotCompany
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


class _Starts:
    """Locks held while a start of a company is checked, made and saved (see the module text):
    one for each part `same_company` may match two reports on. A lock goes once nobody holds or
    waits for it, so they never pile up."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}
        self._users: dict[str, int] = {}

    @asynccontextmanager
    async def of(self, company: Company) -> AsyncIterator[None]:
        # Two starts `same_company` matches share the name, the domain or the HubSpot id, so they
        # share a lock. The locks are taken in one order, so two starts never wait on each other
        # in a ring.
        keys = {f"name:{name_key(company.name)}"}
        if company.domain is not None:
            keys.add(f"domain:{company.domain}")
        if company.hubspot_id is not None:
            keys.add(f"hubspot:{company.hubspot_id}")
        async with AsyncExitStack() as held:
            for key in sorted(keys):
                await held.enter_async_context(self._one(key))
            yield

    @asynccontextmanager
    async def _one(self, key: str) -> AsyncIterator[None]:
        lock = self._locks.setdefault(key, asyncio.Lock())
        self._users[key] = self._users.get(key, 0) + 1
        try:
            async with lock:
                yield
        finally:
            self._users[key] -= 1
            if self._users[key] == 0:
                del self._users[key]
                del self._locks[key]


_STARTS: Final = _Starts()


async def going_or_start(
    session: AsyncSession,
    company: Company,
    start: Callable[[], Awaitable[ResearchReport]],
) -> tuple[ResearchReport, bool]:
    """The research of the company going now, or the one `start` begins and saves: (its report,
    whether this call started it). One at a time per company (see the module text)."""
    async with _STARTS.of(company):
        going = await store.running_for(session, company)
        if going is not None:
            row = going[0]
            log.info("research_given_back", extra={"report_id": str(row.id)})
            return row, False
        return await start(), True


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


def name_for_claude(typed: str, hubspot_name: str | None, settings: Settings) -> str:
    """The name a research sends to Claude, by the Assistant's rule (`assistant_research.
    run_name`): HubSpot's spelling of a company picked from our copy only while HubSpot names may
    go to Claude; else the words in the box, so HubSpot's spelling never leaves (PLAN-V29 T3-5)."""
    if hubspot_name is not None and settings.hubspot_names_to_claude_ok:
        return hubspot_name
    return " ".join(typed.split())


async def start_report(
    session: AsyncSession,
    company: Company,
    *,
    runs: RunStarter,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    idempotency_key: str | None = None,
    run_name: str | None = None,
) -> ResearchReport:
    """Starts a research of one company and saves its report as running (see the module text).
    `run_name`: the name the run researches, when it isn't the report's (`name_for_claude`). A
    company with a HubSpot id is marked as from HubSpot in the run's params.

    The run manager's own problems pass through as they are: 422 for a name it can't research,
    409 `idempotency_key_reused`, 409 `too_many_runs` past the run engine's safety net, and 503
    while the backend stops. The same Idempotency-Key gives the same run, so the same report."""
    await check_may_start(session, auth)
    if engine is None:
        raise research_unavailable()
    project, hook = engine
    params = hook.params(
        run_name or company.name, company.city, from_hubspot=company.hubspot_id is not None
    )
    if session.in_transaction():
        await session.rollback()  # no connection waits on the run's start
    try:
        run = await runs.start(project, hook.mode, params, idempotency_key)
    except Problem as problem:
        if problem.status == 422 and "errors" in problem.extra:  # the run's own field check
            raise bad_name() from None
        raise
    return await record(
        session,
        company,
        run,
        hook=hook,
        style=settings.assistant_research_style,
        made_by=auth.user.id if auth is not None else None,
    )


async def record(
    session: AsyncSession,
    company: Company,
    run: RunOut,
    *,
    hook: CompanyResearch,
    style: str,
    made_by: uuid.UUID | None,
) -> ResearchReport:
    """Saves the report of a research whose run has just started, as running, so it is in the
    Research tab: a start from this tab, or from the Assistant (PLAN-V29 choice 20). Commits."""
    row = await store.add_running(session, company, style=style, run_id=run.id, made_by=made_by)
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
    """Why a run made no report, for a person: stopped, skipped (in the run's words), cut off by
    a restart, or a problem."""
    if run.status == "cancelled":
        return FAILED_STOPPED
    if skipped_because:
        return failed_because(skipped_because)
    if run.status == "interrupted":
        return FAILED_RESTARTED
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
        # A website or a sure HubSpot match the research found makes the key stronger, when it
        # is the company asked about (`found_key`).
        domain, hubspot_id = await found_key(session, row, report)
        company = Company(
            name=row.company_name,
            city=row.city,
            domain=row.domain or domain,
            hubspot_id=row.hubspot_id or hubspot_id,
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


async def found_key(
    session: AsyncSession, row: ResearchReport, report: CompanyReport
) -> tuple[str | None, str | None]:
    """The website's domain and the HubSpot id the research found, each kept only when its
    company is the one asked about, by name (`keys.same_name`, PLAN-V29 T3-5). A domain belongs to
    the HubSpot companies in our copy that have it, else to the company the card names; a HubSpot
    id to that company in our copy. So a research of Northwind that lands on Southwind's website
    keeps Northwind's own key."""
    domain = None if row.domain else domain_of(report.domain)
    if domain is not None:
        owners = await store.domain_names(session, domain) or [report.company]
        if not any(same_name(row.company_name, owner) for owner in owners):
            domain = None
    hubspot_id = None if row.hubspot_id else hubspot_id_of(report.hubspot_id)
    if hubspot_id is not None:
        found = await store.hubspot_company(session, hubspot_id)
        if found is None or not same_name(row.company_name, found.name):
            hubspot_id = None
    return domain, hubspot_id


async def run_finished(
    app: FastAPI, run: RunOut, session: AsyncSession, settings: Settings
) -> None:
    """`AppSpec.run_finished`: the run engine calls it once any run has ended for good. A run
    with no report waiting costs one read of an index."""
    engine = research_engine(getattr(app.state, "apps", []))
    await settle(session, run, engine[1] if engine is not None else None)


# --- From a request (T3-2) ---------------------------------------------------------------------


def in_our_copy(
    found: HubSpotCompany, name: str, *, city: str | None = None, website: str | None = None
) -> Company:
    """A HubSpot company in our copy as a research knows it: its id, and the city and website in
    our copy unless others were typed. A HubSpot company keeps its own city, so another city's
    report never reaches it (PLAN-V29 T3-5)."""
    return Company.of(
        name, city=city or found.city, website=website or found.domain, hubspot_id=found.hubspot_id
    )


async def company_from(
    session: AsyncSession,
    *,
    name: str,
    city: str | None = None,
    website: str | None = None,
    hubspot_id: str | None = None,
) -> Company:
    """The company a request means (see the module text). 404 `company_not_found` for a HubSpot
    id our copy doesn't have; 422 `research_name` with neither a name nor a HubSpot id."""
    if hubspot_id is not None:
        found = await store.hubspot_company(session, hubspot_id)
        if found is None:
            raise company_not_found()
        return in_our_copy(found, found.name, city=city, website=website)
    if not " ".join(name.split()):
        raise needs_a_name()
    return Company.of(name, city=city, website=website)


async def lookup_of(session: AsyncSession, company: Company, *, matched: str | None) -> Company:
    """The company a read looks for: as asked, or, for a typed name our copy surely matches
    (`matched`, its HubSpot id), that HubSpot company as its own page looks it up (`in_our_copy`,
    PLAN-V29 M1): our copy's name, city and website, unless a city or website was typed. So a name
    with no city opens the report saved in its city before it had a HubSpot id, and never another
    city's. Only reads our copy, and the name it uses goes nowhere else."""
    if company.hubspot_id is not None or matched is None:
        return company
    found = await store.hubspot_company(session, matched)
    if found is None:  # gone from our copy since the match: its id is all we know of it
        return replace(company, hubspot_id=matched)
    return in_our_copy(found, found.name, city=company.city, website=company.domain)


async def start(
    session: AsyncSession,
    body: ResearchStartIn,
    *,
    runs: RunStarter,
    engine: Engine | None,
    auth: AuthContext | None,
    settings: Settings,
    idempotency_key: str | None = None,
) -> tuple[ResearchReport, bool]:
    """A research from the Research tab: (its report, whether this request started it). While
    one of the same company is going, that one comes back with False, unless this request is a
    repeat of the one that started it (the same Idempotency-Key)."""
    await check_may_start(session, auth)
    company = await company_from(
        session,
        name=body.company,
        city=body.city,
        website=body.website,
        hubspot_id=body.hubspot_id,
    )
    sent = name_for_claude(
        body.company, company.name if company.hubspot_id is not None else None, settings
    )
    if not sent:
        raise needs_a_name()
    row, started = await going_or_start(
        session,
        company,
        lambda: start_report(
            session,
            company,
            runs=runs,
            engine=engine,
            auth=auth,
            settings=settings,
            idempotency_key=idempotency_key,
            run_name=sent,
        ),
    )
    if started:
        return row, True
    # A repeat of the request that started it (the same Idempotency-Key) says it started it.
    repeat = (
        idempotency_key is not None
        and row.run_id is not None
        and await store.run_key(session, row.run_id) == idempotency_key
    )
    return row, repeat


async def settle_gone(session: AsyncSession, report_id: uuid.UUID) -> ResearchReport | None:
    """Fails a running report whose run is no longer kept. None when it isn't running. Commits."""
    row = await store.running_by_id(session, report_id)
    if row is None:
        if session.in_transaction():
            await session.rollback()
        return None
    store.fail(row, FAILED_RUN_GONE, cost=row.cost_usd, finished_at=datetime.now(UTC))
    await session.commit()
    log.info("research_report_filled", extra={"report_id": str(row.id), "status": row.status})
    return row


async def settle_ended(
    session: AsyncSession,
    hook: CompanyResearch | None,
    *,
    company: Company | None = None,
    report_id: uuid.UUID | None = None,
    limit: int = 20,
) -> int:
    """Fills or fails the reports still running whose run is over, interrupted or gone (only
    the company's, or only this one, when given), at most `limit`, oldest first. How many it
    settled. Commits."""
    settled = 0
    waiting = await store.ended_running(session, company=company, report_id=report_id, limit=limit)
    for waiting_id, run_id in waiting:
        run = await store.run_now(session, run_id) if run_id is not None else None
        done = (
            await settle(session, run, hook)
            if run is not None
            else await settle_gone(session, waiting_id)
        )
        settled += done is not None
    if session.in_transaction():
        await session.rollback()  # a read only, when nothing was waiting
    return settled
