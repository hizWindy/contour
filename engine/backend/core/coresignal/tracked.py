"""The companies Core Signal's monthly tracking reads again (PLAN-V30 choice 15, T2-3), and the
hook a project lists its own with.

A project gives its companies through `AppSpec.coresignal_tracked`: an async function of a session
that returns `TrackedCompany`s, so the core never imports the project. The Lead Finder gives its
open leads (A, B and Watch), Companies each owner's My accounts picks; the core adds the companies
with an active deal itself, from our HubSpot copy. Which companies is TBC with Levi (L4).

Company facts only: never a person, an email address or a phone number.
"""

from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Final, Literal

from sqlalchemy.ext.asyncio import AsyncSession

# Why a company is tracked. The tracking reads them in this order (A first, then B, Watch, picks
# and deals), and the oldest snapshot first within each, until its share of the month is used.
TrackedKind = Literal["lead_a", "lead_b", "lead_watch", "pick", "deal"]
TRACKED_ORDER: Final[tuple[TrackedKind, ...]] = ("lead_a", "lead_b", "lead_watch", "pick", "deal")


@dataclass(frozen=True)
class TrackedCompany:
    """One company a project wants read again each month.

    - `domain`: its website's bare domain, like northwind.com.au. None: it can't be read, and is
      left out.
    - `hubspot_id`: the HubSpot company it is, when it is one.
    - `from_hubspot`: it came from our HubSpot copy (a pick, a deal, or a watchlist lead), so it
      waits for the switch that lets HubSpot companies go to Core Signal.
    - `name` and `link`: for Today's line, like "Northwind Logistics" and "/leads/<id>".
    - `app`: the project whose tick opens it when it isn't a HubSpot company, like lead_finder.
    """

    kind: TrackedKind
    domain: str | None
    hubspot_id: str | None = None
    from_hubspot: bool = False
    name: str | None = None
    link: str | None = None
    app: str | None = None


# The hook: a project's tracked companies, read free from its own tables.
TrackedSource = Callable[[AsyncSession], Awaitable[Sequence[TrackedCompany]]]
