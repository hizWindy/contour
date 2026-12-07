"""What the Calendar project tells Admin's Health row "Outlook calendar" (PLAN-V35 T6-2).

The core never imports a project, so Calendar hands these facts over through
`AppSpec.outlook_health`: an async function of a session, reading its own tables only. Never a
token, and never a person's address.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession


@dataclass(frozen=True)
class OutlookFacts:
    connected: int  # people whose calendar is connected now
    reconnect: int  # people who must connect again
    last_error: str | None  # plain words, as the person was told
    last_error_at: datetime | None


type OutlookReader = Callable[[AsyncSession], Awaitable[OutlookFacts]]
