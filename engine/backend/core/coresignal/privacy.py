"""What may go to Core Signal: one rule for every caller (PLAN-V30 T2-3).

A company in our HubSpot copy never goes to Core Signal while `coresignal_hubspot_ok` is off (the
default; PLAN-V29's L5, "May a HubSpot company's website go to Core Signal?", is still open with
Levi). It is a HubSpot company when:
- it came from our copy (a watchlist lead, a My accounts pick, a company with an active deal, a
  company picked from our copy for a run), or has a HubSpot id (the research's own match gives
  one when it is sure); or
- its website's domain is a HubSpot company's in our copy.

A maybe (an unsure match, `possible_match`) names no company, so it has no HubSpot id. It is
held back too while HubSpot companies may not go: the rule fails closed (PLAN-V30's review,
TBC with Al-khair). A saved lead a person settles as new is no longer a maybe, so the monthly
tracking may read it; a later research matches again.

Every caller that sends a company's website, or Core Signal's own id for it, asks here first:
- the Lead Finder's research (apps/lead_finder/coresignal_company.py, `kept_from_core_signal`):
  after its HubSpot match, before the paid read and the job ad search, with the match's maybe.
  Its saved numbers are still shown, free, and the card says why nothing was read;
- the Lead Finder's trigger (apps/lead_finder/coresignal_trigger.py): a company an older
  snapshot shows is a HubSpot company is never read, whatever the switch, since the trigger looks
  for new companies. Its free search is built from the rules only;
- the monthly tracking (core/coresignal/tracking.py), for its whole list at once (the Lead
  Finder marks a lead whose match is still a maybe as a HubSpot company);
- the check script (`lead-finder coresignal-check`, core/coresignal/probe.py `refuse_hubspot`):
  a website typed at the laptop that is a HubSpot company's is refused before anything is sent;
- Get email on the lead card (PLAN-V34 T5-3, apps/lead_finder/contacts.py, through
  `kept_from_core_signal`, with the lead's origin, HubSpot id, website and maybe): asked before
  the click is booked, so a HubSpot company's lead answers 409 `kept_from_core_signal` with
  nothing sent, booked or paid. Its offer asks too, when the card opens, since a company can reach
  HubSpot after its research, and says why under Who to call. So until L5 is answered, Get email
  works only for a lead that isn't a HubSpot company.

Reading what is saved (a snapshot, a saved copy) sends nothing, so it is never held back.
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


def is_hubspot_company(*, from_hubspot: bool, hubspot_id: str | None, maybe: bool = False) -> bool:
    """A company that came from our HubSpot copy, is known to be in it, or may be (`maybe`: an
    unsure match, which names no company). The rule treats a maybe as one: it fails closed."""
    return from_hubspot or hubspot_id is not None or maybe


def may_send(settings: Settings, *, hubspot_company: bool) -> bool:
    """Whether a company may go to Core Signal: any that isn't in our HubSpot copy, and a HubSpot
    company only while `coresignal_hubspot_ok` is on."""
    return settings.coresignal_hubspot_ok or not hubspot_company


async def held_back(
    session: AsyncSession,
    settings: Settings,
    *,
    from_hubspot: bool = False,
    hubspot_id: str | None = None,
    domain: str | None = None,
    maybe: bool = False,
) -> bool:
    """Whether the rule keeps one company from Core Signal: it is a HubSpot company (it came from
    our copy, has a HubSpot id, or its bare `domain` is a HubSpot company's in our copy) or may
    be one (`maybe`: an unsure match), while HubSpot companies may not go. Free: one query, and
    none while every company may go."""
    if may_send(settings, hubspot_company=True):
        return False  # HubSpot companies may go too: nothing to look up
    in_copy = await hubspot_domains(session, [domain]) if domain else {}
    hubspot_company = is_hubspot_company(
        from_hubspot=from_hubspot,
        hubspot_id=hubspot_id or in_copy.get(domain or ""),
        maybe=maybe,
    )
    return not may_send(settings, hubspot_company=hubspot_company)
