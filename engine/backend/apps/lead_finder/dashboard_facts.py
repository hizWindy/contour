"""The Lead Finder's records for the Dashboards (PLAN-V30 T3-1): `core/dashboard_facts.py`.

- **Sent leads** (`sent_leads`): each lead sent to HubSpot (`status` sent, with its HubSpot
  company), with when its send finished: the first of its writes in `core.hubspot_writes` that
  landed (done, or partial: the company was made). A lead that went to a company HubSpot already
  had counts too (TBC, T4-4). Test-set leads never count, and neither do deleted leads
  (PLAN-V34 T1-3): the lead stays in HubSpot, but Reporting leaves it out like every list.

Ids and times only: no name, no card.
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Final

from sqlalchemy import Text, and_, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.hubspot_send import APP
from apps.lead_finder.tables import Lead
from core.dashboard_facts import DashboardFacts, SentLead
from core.hubspot.models import HubSpotWrite

LANDED: Final = ("done", "partial")


async def sent_leads(session: AsyncSession, since: datetime, until: datetime) -> Sequence[SentLead]:
    """The leads whose send to HubSpot finished after `since`, up to and including `until`,
    oldest first (the hook's window, `core/dashboard_facts.py`)."""
    sent_at = func.min(func.coalesce(HubSpotWrite.finished_at, HubSpotWrite.applied_at))
    rows = await session.execute(
        select(Lead.id, Lead.hubspot_id, sent_at.label("sent_at"))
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
        SentLead(id=str(lead_id), hubspot_company_id=hubspot_id, sent_at=moment)
        for lead_id, hubspot_id, moment in rows.all()
        if hubspot_id and moment is not None
    ]


DASHBOARD_FACTS: Final = DashboardFacts(app="lead_finder", sent_leads=sent_leads)
