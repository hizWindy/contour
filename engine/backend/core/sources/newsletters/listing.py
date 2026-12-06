"""Admin's newsletters list (PLAN-V34 T3-4, choice 21): each outlet in `outlets.yaml`, its kind, on
or off, when it was last read, and the items read and companies found in the last 30 days.

Read only: switching an outlet on stays a commit at the laptop. Free: our own tables only
(`store.py`). A wrong outlets file empties the list and says so in one plain sentence, as the
Schedules page does.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from core.sources.newsletters.outlets import Outlet, newsletter_outlets
from core.sources.newsletters.store import companies_since, items_since, last_reads

log = logging.getLogger(__name__)

DAYS: Final = 30
FILE_PROBLEM: Final = "The newsletters' outlets file can't be read. A developer needs to fix it."


@dataclass(frozen=True)
class OutletStatus:
    outlet: Outlet
    last_read_at: datetime | None  # the last read without a problem. None: never read
    items: int  # items first read in the last DAYS days
    companies: int  # companies its items named in the last DAYS days, each once


@dataclass(frozen=True)
class NewsletterStatus:
    outlets: list[OutletStatus]
    problem: str | None = None  # the outlets file can't be read


def _outlets() -> tuple[Sequence[Outlet], str | None]:
    try:
        return newsletter_outlets().outlets, None
    except Exception:  # a wrong file must not break Admin's page: the detail goes to the log
        log.warning("newsletter_outlets_unreadable", exc_info=True)
        return (), FILE_PROBLEM


async def newsletter_status(session: AsyncSession, now: datetime) -> NewsletterStatus:
    """Every outlet, in the file's order, with its last read and its counts since `now` - DAYS."""
    outlets, problem = _outlets()
    if not outlets:
        return NewsletterStatus(outlets=[], problem=problem)
    since = now - timedelta(days=DAYS)
    reads = await last_reads(session)
    items = await items_since(session, since)
    companies = await companies_since(session, since)
    return NewsletterStatus(
        outlets=[
            OutletStatus(
                outlet=outlet,
                last_read_at=reads.get(outlet.id),
                items=items.get(outlet.id, 0),
                companies=companies.get(outlet.id, 0),
            )
            for outlet in outlets
        ]
    )
