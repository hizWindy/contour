"""The Lead Finder's records for the Dashboards (PLAN-V30 T3-1): `core/dashboard_facts.py`.

- **Sent leads** (`sent_leads`): each lead sent to HubSpot (`status` sent, with its HubSpot
  company), with when its send finished: the first of its writes in `core.hubspot_writes` that
  landed (done, or partial: the company was made). A lead that went to a company HubSpot already
  had counts too (TBC, T4-4). Test-set leads never count, and neither do deleted leads
  (PLAN-V34 T1-3): the lead stays in HubSpot, but Reporting leaves it out like every list.
- **Found leads** (`found_leads`, PLAN-V35 T5-6): the same leads, each with what found it
  (`found_by.py`): its source, its sign and its industry, as ids and in words, for Leads that
  worked. A lead nothing found (the watchlist, a typed name, or one from before leads kept what
  found them) says so as its source, and has no sign.

Ids, times and those words only: no company's name, no card.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, Final

from pydantic import ValidationError
from sqlalchemy import Text, and_, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.found_by import SOURCE_WORDS, WEB, FoundBy, sign_words
from apps.lead_finder.hubspot_send import APP
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.tables import Lead
from core.dashboard_facts import DashboardFacts, FoundLead, SentLead
from core.hubspot.models import HubSpotWrite

LANDED: Final = ("done", "partial")
WEB_WORDS: Final = "Web search"
NOT_KNOWN: Final = "unknown"  # nothing found it, or it is from before leads kept what found them
NOT_KNOWN_WORDS: Final = "The watchlist, a typed name or an older lead"

type SentRow = tuple[uuid.UUID, str, datetime, dict[str, Any] | None]


async def _sent(session: AsyncSession, since: datetime, until: datetime) -> list[SentRow]:
    """The leads whose send to HubSpot finished after `since`, up to and including `until`,
    oldest first (the hook's window, `core/dashboard_facts.py`), each with what found it."""
    sent_at = func.min(func.coalesce(HubSpotWrite.finished_at, HubSpotWrite.applied_at))
    rows = await session.execute(
        select(Lead.id, Lead.hubspot_id, sent_at.label("sent_at"), Lead.found_by)
        .join(
            HubSpotWrite,
            and_(
                HubSpotWrite.app == APP,
                HubSpotWrite.subject == func.concat("lead:", cast(Lead.id, Text)),
                HubSpotWrite.status.in_(LANDED),
            ),
        )
        .where(
            Lead.status == "sent",
            Lead.hubspot_id.is_not(None),
            Lead.is_test.is_(False),
            Lead.deleted_at.is_(None),
        )
        .group_by(Lead.id, Lead.hubspot_id)
        .having(sent_at > since, sent_at <= until)
        .order_by(sent_at, Lead.id)
    )
    return [
        (lead_id, hubspot_id, moment, found_by)
        for lead_id, hubspot_id, moment, found_by in rows.all()
        if hubspot_id and moment is not None
    ]


async def sent_leads(session: AsyncSession, since: datetime, until: datetime) -> Sequence[SentLead]:
    """The leads sent to HubSpot in the window, oldest first: ids and times only."""
    return [
        SentLead(id=str(lead_id), hubspot_company_id=hubspot_id, sent_at=moment)
        for lead_id, hubspot_id, moment, _ in await _sent(session, since, until)
    ]


def found_lead(
    lead_id: str,
    hubspot_id: str,
    sent_at: datetime,
    found_by: Mapping[str, Any] | None,
    rules: LeadFinderRules,
) -> FoundLead:
    """One sent lead with what found it, in ids and in words. What can't be read is not known."""
    try:
        found = FoundBy.model_validate(found_by) if found_by is not None else None
    except ValidationError:
        found = None
    if found is None or not found.source:
        return FoundLead(
            id=lead_id,
            hubspot_company_id=hubspot_id,
            sent_at=sent_at,
            source=NOT_KNOWN,
            source_label=NOT_KNOWN_WORDS,
        )
    web = found.source == WEB
    industry = rules.queries.industries.get(found.industry) if found.industry else None
    return FoundLead(
        id=lead_id,
        hubspot_company_id=hubspot_id,
        sent_at=sent_at,
        source=found.source,
        source_label=WEB_WORDS if web else SOURCE_WORDS.get(found.source, sign_words(found.source)),
        sign=found.sign or None,
        sign_label=sign_words(found.sign) if found.sign else None,
        industry=found.industry or None,
        industry_label=(
            (industry.label if industry is not None else sign_words(found.industry))
            if found.industry
            else None
        ),
    )


async def found_leads(
    session: AsyncSession, since: datetime, until: datetime
) -> Sequence[FoundLead]:
    """The leads sent to HubSpot in the window, oldest first, each with what found it."""
    rows = await _sent(session, since, until)
    if not rows:
        return []
    rules = load_rules()
    return [
        found_lead(str(lead_id), hubspot_id, moment, found_by, rules)
        for lead_id, hubspot_id, moment, found_by in rows
    ]


DASHBOARD_FACTS: Final = DashboardFacts(
    app="lead_finder", sent_leads=sent_leads, found_leads=found_leads
)
