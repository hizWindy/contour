"""The Growth part of the company page and call prep (PLAN-V30 choice 10, T1-1).

It shows the company's newest saved Core Signal numbers: the headcount now and 12 months ago with
the change, the headcount in Australia, the 36-month line, the job ads and their trend, and the
source and the day it was read. It is free: it reads our snapshots (`core.company_growth`,
`core/coresignal/growth.py`) and never asks Core Signal.

- **Which snapshot:** the newest by the company's website domain or by its HubSpot id, whichever
  is newer. A HubSpot company's domain comes from our HubSpot copy; a lead-only company's from its
  lead (the Lead Finder's hook).
- **Three states,** so the website can tell them apart: `numbers`; `none` (nothing saved, and
  nothing failed: Core Signal wasn't asked, or doesn't know the company); and `failed`, with why:
  a snapshot whose record is another company's (as a research would refuse it), or, with no
  snapshot, the project's newest card that tried Core Signal and got no numbers
  (`CompanyLeadInfo.growth_problem` with `growth_state` failed, only for people with that
  project's tick, like the rest of its section).
- **A HubSpot company that waits for Levi's OK** is `none`, with the card's calm words in
  `problem`: the project's newest card held it back from Core Signal (the privacy rule,
  core/coresignal/privacy.py), so nothing was read and nothing failed.
"""

from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research.keys import domain_of
from core.company_leads import CompanyLeadInfo
from core.coresignal.growth import (
    GrowthPart,
    another_company,
    failed_part,
    newest_for,
    no_growth,
    numbers_part,
    same_company,
)


async def growth_part(
    session: AsyncSession,
    *,
    name: str,
    website: str | None,
    hubspot_id: str | None,
    lead: CompanyLeadInfo | None,
) -> GrowthPart:
    """The company's Growth part (see the module text)."""
    domain = domain_of(website)
    snapshot = await newest_for(session, domain=domain, hubspot_id=hubspot_id)
    if snapshot is not None:
        found = snapshot.record.name
        if found is not None and not same_company(name, found):
            return failed_part(another_company(snapshot.domain, found))
        return numbers_part(snapshot)
    if lead is not None and lead.growth_problem:
        if lead.growth_state == "failed":
            return failed_part(lead.growth_problem)
        return no_growth(lead.growth_problem)  # a HubSpot company that waits for Levi's OK
    return no_growth()
