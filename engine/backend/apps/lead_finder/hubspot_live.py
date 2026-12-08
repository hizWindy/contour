"""The live HubSpot check before research (PLAN-V36 T2-2, choice 6).

Our HubSpot copy is from the last sync, so a company added to HubSpot since then looks new. Just
before a Find new leads run researches a company it found on the web, one HubSpot search looks
for its website's domain. A hit is left out, not researched, and the run says once, at its end:
"Checked HubSpot live: 2 more left out." (`LIVE_REASON`, worded by the website).

- **Read only.** One search request a company (`domain` EQ the domain, one result, its name).
  It never writes to HubSpot, and the key is never logged (the client keeps it).
- **Cheap.** No lookup for a company with no website, a test company or another kind of run, and
  none without a HubSpot key (and no feed line either: such a setup has no sync to be stale).
  Each lookup has `LIVE_SECONDS` in all, retries included.
- **HubSpot down.** The first lookup that fails or takes too long ends the checks for the run:
  the run carries on with the copy, and its feed says so once, with the copy's age: "HubSpot
  couldn't be reached, so this run used the copy from 18 hours ago."
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Final

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import Settings
from core.hubspot import client as hubspot_client
from core.hubspot.client import Filter, HubSpot
from core.hubspot.importer import normalize_domain
from core.hubspot.sync import last_good
from core.runs.schemas import RunProblemData

log = logging.getLogger(__name__)

LIVE_REASON: Final = "found in HubSpot live"  # the outcome's reason and the feed line's
LIVE_SECONDS: Final = 5.0  # the most one lookup may take, retries included


@dataclass(frozen=True)
class LiveHit:
    """The HubSpot company found live: its id, and its name there (None when it has none)."""

    hubspot_id: str
    name: str | None


def copy_age(then: datetime, now: datetime) -> str:
    """How old the copy is, in plain words: "40 minutes ago", "18 hours ago", "3 days ago"."""
    seconds = max(0.0, (now - then).total_seconds())
    if seconds < 3600:
        minutes = max(1, int(seconds // 60))
        return f"{minutes} minute{'s' if minutes != 1 else ''} ago"
    if seconds < 48 * 3600:
        hours = int(seconds // 3600)
        return f"{hours} hour{'s' if hours != 1 else ''} ago"
    days = int(seconds // 86400)
    return f"{days} days ago"


def unreachable_line(finished: datetime | None, now: datetime) -> str:
    """The feed's one line when HubSpot can't be reached (PLAN-V36's words)."""
    if finished is None:  # no sync has finished yet (TBC: words)
        return "HubSpot couldn't be reached, and there is no copy of it yet."
    return f"HubSpot couldn't be reached, so this run used the copy from {copy_age(finished, now)}."


@dataclass
class LiveCheck:
    """One run's live checks. `aclose` closes the HubSpot client, if one was opened."""

    settings: Settings
    sessions: Callable[[], AbstractAsyncContextManager[AsyncSession]]
    emit: Callable[[BaseModel], Awaitable[None]]
    clock: Callable[[], datetime] = field(default=lambda: datetime.now(UTC))
    _client: HubSpot | None = None
    _opened: bool = False
    _down: bool = False
    _lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def _hubspot(self) -> HubSpot | None:
        if not self._opened:
            self._opened = True
            # The module's own name, so a test can put its fake HubSpot in its place
            self._client = hubspot_client.get_hubspot(self.settings)
        return self._client

    async def in_hubspot(self, website: str | None) -> LiveHit | None:
        """The company HubSpot has with this website's domain now. None when it has none, when
        there is nothing to look up, and when HubSpot can't be reached."""
        domain = normalize_domain(website)
        if domain is None or self._down:
            return None
        hubspot = self._hubspot()
        if hubspot is None:
            return None
        try:
            page = await asyncio.wait_for(
                hubspot.search_objects(
                    "companies",
                    filters=[Filter("domain", "EQ", domain)],
                    properties=["domain", "name"],
                    limit=1,
                ),
                LIVE_SECONDS,
            )
        except Exception as error:
            await self._went_down(error)
            return None
        if not page.results:
            return None
        found = page.results[0]
        return LiveHit(hubspot_id=found.id, name=found.text("name"))

    async def _went_down(self, error: Exception) -> None:
        async with self._lock:
            if self._down:
                return
            self._down = True
        log.warning("hubspot_live_check_failed", extra={"kind": type(error).__name__})
        async with self.sessions() as session:
            good = await last_good(session)
        finished = (good.finished_at or good.started_at) if good is not None else None
        await self.emit(RunProblemData(message=unreachable_line(finished, self.clock())))

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None
