"""The BD pipeline's facts (PLAN-V30 T4-1): our HubSpot copy (`store.py`), and what each project
gives through core's hook (`core/dashboard_facts.py`): the calls logged in Contour, the
pre-reads, and the leads the Lead Finder sent to HubSpot.

- **How far back:** `LOOK_BACK` (12 weeks) covers the 8-week trend of a 30-day count. Calls go
  further (`CALLS_LOOK_BACK`, 180 days): days to first meeting looks for a lead's first call up
  to 90 days before a first meeting of the last 90 days (PLAN-V31 choice 30). An older call
  changes no other count, and its company is read only when a newer call, a meeting, a lead or a
  pre-read names it, as before.
- **Each call once** (`merge_calls`): our copy's calls, then each call logged in Contour whose
  call isn't in our copy. Contour puts a call it sends into our copy at once (`activities.py`),
  so that one is counted from the copy. A meeting's notes logged as a call (Log meeting) are
  neither a call made nor, in our copy, a HubSpot call.
- **Calls thin**: our copy has no call of its own (one Contour didn't send) in the last 30 days.
  HubSpot's calls may not be copied (the key's contacts scope, PLAN-V29), so "Calls made" then
  says it counts Contour's only (the plan's "Risks").
- **A call log's owner** is its maker's HubSpot user (PLAN-V17 T1-4); one by an account with no
  link counts only where everyone counts.
- **New leads:** a company HubSpot got in the last 30 days with an owner, and each company the
  Lead Finder sent there in the last 30 days (TBC, T4-4).
- **The BD team:** the owners in the HubSpot team named in Admin settings (TBC), when HubSpot has
  it.

The Sales pipeline's facts (T4-2, `sales_facts`) are our copy's alone: the deals of the Sales and
Whales Pipelines (`store.sales_deals`), every open one and those won or lost in the last 200 days
(`SALES_LOOK_BACK`: the win rate's 8-week trend, and the same point last quarter), with their
companies and owners for the rows.

**The Overview's big move** (`big_move`, choice 15): the newest "Jump on this now" from the last
31 days at a company this person may see, as Today reads them (`core/coresignal/changes.py`,
`moves_for_person`). Whole team: every HubSpot company's. Just me: those of my HubSpot companies
(I own the company, or an active deal on it). In both, a company not in HubSpot yet (a lead) only
with its project's tick (`projects`). Free: one query on our own table, never Core Signal.
"""

import uuid
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timedelta
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import store
from apps.dashboards.facts import (
    ACTIVE_DAYS,
    BOOKED_AHEAD,
    BdFacts,
    BigMove,
    Call,
    NewLead,
    PreReadFact,
    SalesFacts,
)
from apps.dashboards.metrics import FIRST_CALL_DAYS, MEETING_DAYS, WINDOW_DAYS
from apps.dashboards.schemas import Scope
from apps.dashboards.words import day_start, melbourne_day
from core.apps import AppSpec
from core.config import Settings
from core.coresignal.changes import moves_for_person
from core.coresignal.moves import MOVE_DAYS
from core.dashboard_facts import DashboardFacts, FactsReader, LoggedCall, PreRead, SentLead

LOOK_BACK: Final = timedelta(weeks=12)
CALLS_LOOK_BACK: Final = max(LOOK_BACK, timedelta(days=MEETING_DAYS + FIRST_CALL_DAYS))
SALES_LOOK_BACK: Final = timedelta(days=200)
# The Overview shows one big move, the newest; a few are read, so a saved row whose moves no
# longer read (`changes._read_moves` leaves it out) never hides an older one.
MOVES_READ: Final = 5


async def _read_all[T](
    specs: Sequence[AppSpec],
    pick: Callable[[DashboardFacts], FactsReader[T] | None],
    session: AsyncSession,
    since: datetime,
    until: datetime,
) -> list[T]:
    """One reader from every project that has it, all together."""
    found: list[T] = []
    for spec in specs:
        hook = spec.dashboard_facts
        reader = pick(hook) if hook is not None else None
        if reader is not None:
            found.extend(await reader(session, since, until))
    return found


def merge_calls(
    copied: Sequence[store.CopiedCall],
    logged: Sequence[LoggedCall],
    links: Mapping[uuid.UUID, str],
    now: datetime,
) -> tuple[list[Call], bool]:
    """(every call once, whether our copy's own calls are thin). See the module text."""
    meeting_notes = {c.hubspot_call_id for c in logged if c.meeting_notes and c.hubspot_call_id}
    sent_by_contour = {c.hubspot_call_id for c in logged if c.hubspot_call_id}
    in_copy = {call.id for call in copied}
    calls = [
        Call(
            key=f"hubspot:{call.id}",
            company_id=call.company_id,
            owner_id=call.owner_id,
            at=call.at,
            contact_id=call.contact_id,
            source="hubspot",
        )
        for call in copied
        if call.id not in meeting_notes
    ]
    for note in logged:
        if note.meeting_notes or (note.hubspot_call_id and note.hubspot_call_id in in_copy):
            continue
        calls.append(
            Call(
                key=f"contour:{note.id}",
                company_id=note.hubspot_company_id,
                owner_id=links.get(note.made_by) if note.made_by is not None else None,
                at=note.called_at,
                contact_id=note.contact_id,
                source="contour",
            )
        )
    recent = now - timedelta(days=ACTIVE_DAYS)
    own = [call for call in copied if call.id not in sent_by_contour and recent < call.at <= now]
    return calls, not own


def new_leads(created: Sequence[store.CreatedCompany], sent: Sequence[SentLead]) -> list[NewLead]:
    """The companies that became leads: HubSpot's own (from the start of the day it got them) and
    the Lead Finder's (when it sent them)."""
    leads = [
        NewLead(company_id=company.id, since=day_start(company.created), via="hubspot")
        for company in created
    ]
    leads += [
        NewLead(company_id=lead.hubspot_company_id, since=lead.sent_at, via="lead_finder")
        for lead in sent
    ]
    return leads


def _pre_read(form: PreRead) -> PreReadFact:
    return PreReadFact(
        form_id=form.id,
        meeting_id=form.meeting_id,
        company_id=form.hubspot_company_id,
        sent_at=form.sent_at,
    )


async def bd_facts(
    session: AsyncSession, specs: Sequence[AppSpec], settings: Settings, now: datetime
) -> BdFacts:
    """Everything the BD pipeline counts from, as of `now` (see the module text)."""
    since = now - LOOK_BACK
    calls_since = now - CALLS_LOOK_BACK
    copied = await store.hubspot_calls(session, calls_since, now)
    logged = await _read_all(specs, lambda hook: hook.calls, session, calls_since, now)
    forms = await _read_all(specs, lambda hook: hook.pre_reads, session, since, now + BOOKED_AHEAD)
    window = now - timedelta(days=WINDOW_DAYS + 1)
    sent = await _read_all(specs, lambda hook: hook.sent_leads, session, window, now)
    meetings = await store.meetings(session)
    created = await store.created_companies(session, melbourne_day(window), melbourne_day(now))
    links = await store.owner_links(session, [c.made_by for c in logged if c.made_by is not None])
    calls, thin = merge_calls(copied, logged, links, now)
    leads = new_leads(created, sent)
    pre_reads = [_pre_read(form) for form in forms]
    ids = {call.company_id for call in calls if call.company_id and call.at > since}
    ids |= {meeting.company_id for meeting in meetings if meeting.company_id}
    ids |= {lead.company_id for lead in leads}
    ids |= {form.company_id for form in pre_reads if form.company_id}
    team_name = settings.bd_team_name
    team = await store.team_owners(session, team_name) if team_name else frozenset()
    return BdFacts(
        now=now,
        calls=tuple(calls),
        meetings=tuple(meetings),
        companies=await store.companies(session, ids),
        new_leads=tuple(leads),
        pre_reads=tuple(pre_reads),
        deals=tuple(await store.deals(session, ids)),
        owner_names=await store.owner_names(session),
        team_name=team_name,
        team_owners=team or None,
        calls_thin=thin,
    )


async def sales_facts(session: AsyncSession, now: datetime) -> SalesFacts:
    """Everything the Sales pipeline counts from, as of `now` (see the module text)."""
    deals = await store.sales_deals(session, melbourne_day(now - SALES_LOOK_BACK))
    return SalesFacts(
        now=now,
        deals=tuple(deals),
        companies=await store.companies(session, {deal.company_id for deal in deals}),
        owner_names=await store.owner_names(session),
        stages_known=await store.stages_known(session),
    )


async def big_move(
    session: AsyncSession,
    *,
    scope: Scope,
    owner_id: str | None,
    projects: Sequence[str],
    now: datetime,
) -> BigMove | None:
    """The newest big move this person may see, with its company from our copy (see the module
    text). None: none in the last 31 days."""
    found = await moves_for_person(
        session,
        owner_id=owner_id if scope == "me" else None,
        apps=projects,
        since=now - timedelta(days=MOVE_DAYS),
        everyone=scope == "team",
        limit=MOVES_READ,
    )
    if not found:
        return None
    item = found[0]  # the newest, with its moves the most telling first
    company = (
        (await store.companies(session, [item.hubspot_id])).get(item.hubspot_id)
        if item.hubspot_id
        else None
    )
    its_owner = company.owner_id if company is not None else None
    owners = await store.owner_names(session) if its_owner else {}
    return BigMove(
        id=item.id,
        found_at=item.found_at,
        words=item.moves[0].words,
        name=(company.name if company else None) or item.name or item.domain or "A company",
        hubspot_id=item.hubspot_id,
        hubspot_url=company.hubspot_url if company is not None else None,
        owner_id=its_owner,
        owner=owners.get(its_owner) if its_owner else None,
        link=None if item.hubspot_id else item.link,
    )
