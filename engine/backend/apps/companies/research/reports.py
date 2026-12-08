"""Reading reports (PLAN-V29 T3-2, choices 18 and 19): a company's current report, the list, and
one report. Free: our copy only, and the run estimate's cost for the one question.

- **The current report** of a company is its newest finished one (`store.current_named`), `fresh`
  while it is younger than `research_reuse_days` (30, TBC): it then opens at once, with Research
  again. An older one stays in the company's history. A research of the company going now comes
  too, so the website follows it instead of starting another.
- **The list** is every report, newest first: everyone's (All), mine (the ones I started), or my
  team's (started by the accounts of my HubSpot teams' owners, as Meetings' My team reads them).
  Searchable by company or domain. One row a company (PLAN-V36 T4-2): its newest research, with
  its earlier tries inside (a retry after one that didn't finish, a Research again), so a company
  tried four times is one row, not four.
- **Each read fills what a run's end missed** first (`service.settle_ended`), so a report left
  running because the backend stopped at the wrong moment is never shown as going for ever.
- **What we know** (`known`, T3-4) is what the Assistant's research card says, built the same way
  with the same access rule: HubSpot's view from our copy, with the quiet rule, for everyone with
  the Research tick; the lead card from the last 30 days and Property Daily's lease end and size
  only for people with a Lead Finder tick (`deps.visible_leads`). A typed name is matched against
  our copy, so a company already in HubSpot says so (or "may be in HubSpot"). A sure match's
  current report is looked up as that HubSpot company, its city in our copy included (M1).
- **The lead card's link** (T3-4): the list takes `lead_id`, for the report made from a card.
- **One finished report** comes with its page's side panel (PLAN-V32 choice 27, `panel.py`):
  who to call with their HubSpot marks, the company in HubSpot (both marks and company only for
  the Companies tick) and its Growth part, worked out at read time, free.

The rows say who started each report, by name. Everyone with the Research tick reads every
report (choice 18); Viewers too.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant_find import EstimateFn
from apps.companies.assistant_research import (
    COST_USD,
    RECENT_DAYS,
    card_line,
    cost_of_one,
    dollars,
    hubspot_line,
    property_facts,
    research_hook,
)
from apps.companies.assistant_schemas import ResearchFact
from apps.companies.meeting_store import (
    NO_TEAM,
    NO_TEAMS_IN_HUBSPOT,
    NOT_LINKED_TEAM,
    team_state_of,
)
from apps.companies.notes import MELBOURNE
from apps.companies.research import panel, service, store
from apps.companies.research.keys import Company
from apps.companies.research.models import ResearchReport
from apps.companies.research.schemas import (
    CurrentReport,
    ReportListRow,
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
from core.company_leads import CompanyLeads, CompanyReport, CompanyResearch
from core.config import Settings
from core.hubspot.matching import match_company
from core.hubspot.owners import teams_of
from core.hubspot.quiet import quiet_status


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


async def what_we_know(
    session: AsyncSession,
    company: Company,
    *,
    leads: Sequence[CompanyLeads],
    settings: Settings,
    now: datetime,
) -> tuple[list[ResearchFact], str | None]:
    """What we already know of the company, free (see the module text), and the HubSpot company
    it surely is, when our copy says so (a typed name or website can match one)."""
    today = now.astimezone(MELBOURNE).date()
    match = await match_company(
        session,
        company.name,
        website=company.domain,
        hubspot_id=company.hubspot_id,
        fuzzy_min=settings.match_fuzzy_min,
    )
    checked = await quiet_status(session, match, settings.hubspot_quiet_months, today)
    shown = match.name if match.hubspot_id is not None and match.name else company.name
    known = [
        ResearchFact(
            kind="hubspot",
            text=hubspot_line(shown, checked.status, checked.last_activity, today),
            day=checked.last_activity,
            source="HubSpot",
            url=None,
        )
    ]
    # The Lead Finder's own facts: only for people with one of its ticks
    hook = research_hook(leads)
    if hook is None:
        return known, match.hubspot_id
    since = now - timedelta(days=RECENT_DAYS)
    card = await hook[1].recent(session, match.hubspot_id, company.name, None, since)
    if card is not None:
        known.append(
            ResearchFact(
                kind="lead",
                text=card_line(card, today),
                day=card.found_at.astimezone(MELBOURNE).date(),
                source="Lead Finder",
                url=None,
            )
        )
    names = [company.name] + ([match.name] if match.name else [])
    known += (await property_facts(session, names, company.city, today))[2]
    return known, match.hubspot_id


async def current(
    session: AsyncSession,
    company: Company,
    *,
    engine: Engine | None,
    auth: AuthContext | None,
    leads: Sequence[CompanyLeads],
    settings: Settings,
    now: datetime,
    estimate: EstimateFn | None,
) -> CurrentReport:
    """What we already have on the company, and the one question a new research asks. A typed
    name our copy surely matches is looked up as that HubSpot company (`service.lookup_of`): by
    its id, and by the name, city and website in our copy unless a city or website was typed, so
    a report saved in its city before it had a HubSpot id is found too (PLAN-V29 M1)."""
    known, matched = await what_we_know(session, company, leads=leads, settings=settings, now=now)
    lookup = await service.lookup_of(session, company, matched=matched)
    await settle_ended(session, hook_of(engine), company=lookup)
    days = settings.research_reuse_days
    done = await store.current_named(session, lookup)
    going = await store.running_for(session, lookup)
    shown_done = row_out(done, auth=auth, now=now, days=days) if done is not None else None
    shown_going = row_out(going, auth=auth, now=now, days=days) if going is not None else None
    if session.in_transaction():
        await session.rollback()  # it only read: no connection waits on the estimate
    cost: Decimal = COST_USD
    if engine is not None:
        cost = await cost_of_one(estimate, engine[0], engine[1], company.name)
    return CurrentReport(
        known=known,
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
    lead_id: uuid.UUID | None = None,
) -> ReportPage:
    """Every report, mine or my team's, newest first (see the module text)."""
    await settle_ended(session, hook_of(engine))
    makers: list[uuid.UUID] | None = None  # everyone's
    reason: str | None = None
    if who != "all":
        makers, reason = await who_started(session, auth, who)
    if makers == []:
        return ReportPage(total=0, items=[], who=who, empty_reason=reason)
    total, rows = await store.page(
        session, makers=makers, q=q, limit=limit, offset=offset, lead_id=lead_id
    )
    days = settings.research_reuse_days
    items = [
        ReportListRow(
            **row_out(found.newest, auth=auth, now=now, days=days).model_dump(),
            tries=found.tries,
            earlier=[row_out(one, auth=auth, now=now, days=days) for one in found.earlier],
        )
        for found in rows
    ]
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
    leads: Sequence[CompanyLeads],
    settings: Settings,
    now: datetime,
) -> ReportOut:
    """One report, with its body and its page's side panel once done (`panel.side_panel`). 404
    `report_not_found`."""
    found = await store.named(session, report_id)
    if found is None:
        raise report_not_found()
    # A running report whose run ended unseen is filled now. It is read again either way: the
    # settle ends its transaction, which leaves the row read above out of date.
    if found[0].status == "running":
        await settle_ended(session, hook_of(engine), report_id=report_id)
        found = await store.named(session, report_id)
        if found is None:
            raise report_not_found()
    out = report_out(found, auth=auth, now=now, days=settings.research_reuse_days)
    if out.status != "done" or out.report is None:
        return out
    side = await panel.side_panel(session, found[0], out.report, auth=auth, leads=leads)
    return out.model_copy(
        update={"who_to_call": side.who_to_call, "hubspot": side.hubspot, "growth": side.growth}
    )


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
