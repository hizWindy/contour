"""What may go to Core Signal: one rule for every caller (PLAN-V30 T2-3).

A company in our HubSpot copy never goes to Core Signal while `coresignal_hubspot_ok` is off (the
default; PLAN-V29's L5, "May a HubSpot company's website go to Core Signal?", is still open with
Levi). It is a HubSpot company when:
- it came from our copy (a My accounts pick, a company with an active deal, a watchlist lead), or
  has a HubSpot id; or
- its website's domain is a HubSpot company's in our copy.

The monthly tracking (core/coresignal/tracking.py) and the check script (`lead-finder
coresignal-check`, core/coresignal/probe.py) both ask here. The research's own read keeps its
older rule: never for a company that came from HubSpot (PLAN-V29 T2-3).
"""

from collections.abc import Iterable
from typing import Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings
from core.hubspot.models import HubSpotCompany

BATCH: Final = 500  # the most domains one query asks for


async def hubspot_domains(session: AsyncSession, domains: Iterable[str]) -> dict[str, str]:
    """Which of these bare domains is a HubSpot company's in our copy: domain -> its HubSpot id
    (the lowest id when two share one). Our copy keeps a bare domain (lower case, no www), as a
    snapshot is keyed. Free: one query a 500 domains."""
    found: dict[str, str] = {}
    ordered = sorted(set(domains))
    for start in range(0, len(ordered), BATCH):
        rows = await session.execute(
            select(HubSpotCompany.domain, HubSpotCompany.hubspot_id)
            .where(HubSpotCompany.domain.in_(ordered[start : start + BATCH]))
            .order_by(HubSpotCompany.hubspot_id)
        )
        for row in rows:
            if row.domain is not None:
                found.setdefault(row.domain, row.hubspot_id)
    return found


def is_hubspot_company(*, from_hubspot: bool, hubspot_id: str | None) -> bool:
    """A company that came from our HubSpot copy, or is known to be in it."""
    return from_hubspot or hubspot_id is not None


def may_send(settings: Settings, *, hubspot_company: bool) -> bool:
    """Whether a company may go to Core Signal: any that isn't in our HubSpot copy, and a HubSpot
    company only while `coresignal_hubspot_ok` is on."""
    return settings.coresignal_hubspot_ok or not hubspot_company
