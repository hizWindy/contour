"""Code's candidates for a rep's first calls of the day (PLAN-V35 T5-3, choice 34): up to 10
companies, best first, from what Today and Worth a call already use. No AI here.

- **A late task** (`core/hubspot/tasks.open_tasks`, as Today reads them): the rep's open HubSpot
  tasks due before today, the newest late one of each company. Read from HubSpot with a
  10-second limit, before the database is opened. If HubSpot can't be read, the list is made
  without them, and the read says so (`LateTasks.unread`): the saved row keeps it, Today's tile
  says it in one line, and "Run now" reads them again (`first_calls_job.py`).
- **A deal that needs a nudge** (`store.deals_to_nudge`, Today's own reader and words): the rep's
  open deals whose close date has passed, or that nobody has talked to for the quiet days.
- **A My accounts pick** (`accounts/store.picks_page`, Worth a call's list): the rep's picks of
  the newest month, with their reasons. A pick somebody talked to in the last 7 days is left
  out. The property tools' lease ends show only to people with a Lead Finder tick, as on the
  list itself.
- **A new lead sent to HubSpot** (each project's `dashboard_facts.sent_leads`): sent in the last
  14 days, the rep owns the company in HubSpot, and nobody has talked to it since.

One company is one candidate: its reasons from every source add up, and so do their points. The
points are only for the order: a late task 40 (30 once it is more than 14 days late), a deal
past its close date 35, a quiet deal 25, a "Jump on this now" pick 30, another pick 20 less its
place on the list, a new lead 22. The best 10 stay.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import first_calls_store, store
from apps.companies.accounts import store as accounts_store
from apps.companies.accounts.picks import reasons_out
from apps.companies.first_calls import CANDIDATES_MOST, Candidate, Reason
from apps.companies.first_calls_store import CompanyNow
from apps.companies.today import day_words, why_of
from apps.companies.today_tiles import on_its_own
from core.ai_notes import MELBOURNE, strip_contacts
from core.apps import AppSpec
from core.auth.features import effective_features, feature_app, is_admin
from core.auth.models import User
from core.config import Settings
from core.dashboard_facts import FactsReader, SentLead
from core.hubspot.client import HubSpotError
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.tasks import OpenTask, open_tasks

log = logging.getLogger(__name__)

READ_SECONDS: Final = 10.0  # the most one HubSpot read may take
TASKS_READ: Final = 50
EACH_MOST: Final = 10  # the most one source adds
LEAD_DAYS: Final = 14  # a lead sent to HubSpot this long ago, or less, is new
PICK_REST_DAYS: Final = 7  # a pick somebody talked to this recently is left out
STALE_TASK_DAYS: Final = 14
SUBJECT_CHARS: Final = 120
NEWS_KINDS: Final = ("growth", "leader", "merger", "office")
ON_THE_LIST: Final = "On your Worth a call list this month."


@dataclass(frozen=True)
class LateTasks:
    """One read of a rep's late tasks. `unread`: HubSpot was asked and was too slow or answered
    with a fault, so the tasks are missing from the list, not absent."""

    tasks: tuple[OpenTask, ...] = ()
    unread: bool = False


async def late_tasks(app: FastAPI, owner_id: str, now: datetime) -> LateTasks:
    """The owner's open HubSpot tasks due before today (Melbourne's day), the newest late first.
    None when HubSpot isn't connected. `unread` when it was asked and couldn't be read in 10
    seconds: the list is made without them, and says so. Call it with no database connection
    held."""
    if not hubspot_set_up(app):
        return LateTasks()
    today = now.astimezone(MELBOURNE).date()
    midnight = datetime.combine(today, time(0), tzinfo=MELBOURNE)
    try:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return LateTasks()
            read = await open_tasks(hubspot, owner_id, due_before=midnight, limit=TASKS_READ)
    except (HubSpotError, TimeoutError) as error:
        log.warning("first_calls_tasks_unread", extra={"error": type(error).__name__})
        return LateTasks(unread=True)
    return LateTasks(tuple(read.tasks))


def sees_property_facts(user: User, specs: Sequence[AppSpec]) -> bool:
    """Whether this person may see another project's company facts, like the property tools'
    lease ends: they have a tick in a project that shares them (an Admin has every tick)."""
    if is_admin(user.role):
        return True
    mine = {feature_app(feature) for feature in effective_features(user.role, user.features)}
    return any(spec.company_leads is not None and spec.name in mine for spec in specs)


@dataclass
class _Building:
    """One company's reasons and points while the list is put together."""

    name: str
    score: int = 0
    reasons: list[Reason] = field(default_factory=list)


@dataclass(frozen=True)
class Found:
    candidates: list[Candidate]  # the best first, 10 at most
    counts: dict[str, int]  # how many reasons each source gave: counts only, for the row


def _subject(task: OpenTask) -> str:
    """A task's subject as it may be kept: one line, cut, with no email or phone number."""
    text = " ".join(strip_contacts(task.subject or "").split())
    return text if len(text) <= SUBJECT_CHARS else f"{text[: SUBJECT_CHARS - 3].rstrip()}..."


def task_reason(task: OpenTask, today: date) -> tuple[Reason, int]:
    due = task.due_at.astimezone(MELBOURNE).date()
    said = f"A task is late: it was due {day_words(due, today)}."
    subject = _subject(task)
    text = f'{said[:-1]} ("{subject}").' if subject else said
    points = 40 if (today - due).days <= STALE_TASK_DAYS else 30
    return Reason(kind="late_task", text=text, plain=said, day=due), points


def deal_reason(deal: store.DealToNudge, today: date, quiet_days: int) -> tuple[Reason, int]:
    why, reasons = why_of(deal, today, quiet_days)
    words = why or "It needs a nudge"
    passed = "close_date_passed" in reasons
    return (
        Reason(
            kind="deal",
            text=f'The deal "{deal.name}": {words}.',
            plain=f"An open deal: {words}.",
            day=deal.close_date if passed else None,
        ),
        35 if passed else 25,
    )


def pick_reasons(shown: accounts_store.Shown, today: date, *, property_ok: bool) -> list[Reason]:
    """A pick's own reasons, as Worth a call words them. News says when it was seen."""
    found: list[Reason] = []
    for reason in reasons_out(shown.pick.reasons, property_ok=property_ok):
        text = reason.text
        if reason.kind in NEWS_KINDS and reason.day is not None:
            text = f"{text} Seen {day_words(reason.day, today)}."
        found.append(Reason(kind="account_pick", text=text, plain=text, day=reason.day))
    return found or [Reason(kind="account_pick", text=ON_THE_LIST, plain=ON_THE_LIST)]


def lead_reason(lead: SentLead, today: date) -> Reason:
    sent = lead.sent_at.astimezone(MELBOURNE).date()
    text = f"A new lead: it was sent to HubSpot on {day_words(sent, today)}."
    return Reason(kind="new_lead", text=text, plain=text, day=sent)


async def _sent_leads(
    session: AsyncSession, specs: Sequence[AppSpec], now: datetime
) -> list[SentLead]:
    """What every project sent to HubSpot in the last 14 days, the newest first. A project that
    can't be read is left out."""
    since = now - timedelta(days=LEAD_DAYS)
    found: list[SentLead] = []
    nothing: Sequence[SentLead] = ()

    def _reader(read: FactsReader[SentLead]) -> Callable[[], Awaitable[Sequence[SentLead]]]:
        return lambda: read(session, since, now)

    for spec in specs:
        hook = spec.dashboard_facts
        if hook is None or hook.sent_leads is None:
            continue
        found += await on_its_own(
            session, f"first_calls_leads:{spec.name}", _reader(hook.sent_leads), nothing
        )
    return sorted(found, key=lambda lead: lead.sent_at, reverse=True)


async def gather(
    session: AsyncSession,
    user: User,
    *,
    tasks: Sequence[OpenTask],
    specs: Sequence[AppSpec],
    settings: Settings,
    now: datetime,
) -> Found:
    """This rep's candidates for today, best first (see the module text). It reads our own
    tables only: the late tasks were read from HubSpot before."""
    owner = user.hubspot_owner_id
    if not owner:
        return Found([], {})
    today = now.astimezone(MELBOURNE).date()
    quiet_days = settings.today_quiet_days
    deals, _ = await store.deals_to_nudge(
        session, owner, on=today, quiet_days=quiet_days, limit=EACH_MOST
    )
    scan = await accounts_store.newest_covering(session, owner)
    shown: list[accounts_store.Shown] = []
    if scan is not None:
        _, shown = await accounts_store.picks_page(
            session, owner_id=owner, month=scan.month, limit=EACH_MOST * 2, offset=0
        )
    sent = await _sent_leads(session, specs, now)
    late = [task for task in tasks if task.company_id]
    now_of: dict[str, CompanyNow] = await first_calls_store.companies_now(
        session,
        [
            *(task.company_id for task in late),
            *(row.pick.hubspot_id for row in shown),
            *(lead.hubspot_company_id for lead in sent),
        ],
    )

    building: dict[str, _Building] = {}
    counts: dict[str, int] = {}

    def add(key: str, name: str, reason: Reason, points: int) -> None:
        entry = building.setdefault(key, _Building(name=name))
        entry.reasons.append(reason)
        entry.score += points
        counts[reason.kind] = counts.get(reason.kind, 0) + 1

    seen: set[str] = set()
    for task in late:  # the newest late first: one for each company
        key = task.company_id or ""
        company = now_of.get(key)
        if company is None or key in seen or len(seen) >= EACH_MOST:
            continue
        seen.add(key)
        add(key, company.name, *task_reason(task, today))
    for deal in deals:
        add(deal.company_key, deal.company_name, *deal_reason(deal, today, quiet_days))
    property_ok = sees_property_facts(user, specs)
    rested = today - timedelta(days=PICK_REST_DAYS)
    listed = 0
    for row in shown:
        if listed >= EACH_MOST:
            break
        if row.name is None:
            continue  # the company left our copy
        if row.last_activity is not None and row.last_activity > rested:
            continue  # somebody talked to them this week
        listed += 1
        reasons = pick_reasons(row, today, property_ok=property_ok)
        points = 30 if row.pick.jump else 20 - min(row.pick.rank - 1, 9)
        add(row.pick.hubspot_id, row.name, reasons[0], points)
        for more in reasons[1:2]:
            add(row.pick.hubspot_id, row.name, more, 0)
    leads = 0
    for lead in sent:
        company = now_of.get(lead.hubspot_company_id)
        if company is None or company.owner_id != owner or leads >= EACH_MOST:
            continue
        sent_on = lead.sent_at.astimezone(MELBOURNE).date()
        if company.last_contact is not None and company.last_contact >= sent_on:
            continue  # somebody has talked to them since
        if any(
            reason.kind == "new_lead"
            for reason in building.get(lead.hubspot_company_id, _Building("")).reasons
        ):
            continue
        leads += 1
        add(lead.hubspot_company_id, company.name, lead_reason(lead, today), 22)

    ordered = sorted(building.items(), key=lambda item: (-item[1].score, item[1].name, item[0]))
    candidates = [
        Candidate(key=key, name=entry.name, score=entry.score, reasons=tuple(entry.reasons))
        for key, entry in ordered[:CANDIDATES_MOST]
    ]
    return Found(candidates, counts)
