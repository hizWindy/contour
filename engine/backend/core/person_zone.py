"""A person's own time zone (PLAN-V35 choice 44), through a hook: the core never imports a
project.

Calendar knows each person's time zone from their Outlook calendar. Other projects need it too:
a call note that says "they agreed to meet Tuesday at 10" means 10:00 where the rep is. A project
that knows hands over one reader in `AppSpec.person_zone`: an async function of a session and the
person's id that gives an IANA name like "Australia/Perth", or None when it doesn't know.
`zone_for` asks each loaded project in order and takes the first answer. With none, or with a
reader that fails, it is Contour's own zone (Melbourne's).
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.mapping import DEFAULT_TIME_ZONE

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)

type PersonZone = Callable[[AsyncSession, uuid.UUID], Awaitable[str | None]]


async def zone_for(
    session: AsyncSession, specs: Sequence["AppSpec"], user_id: uuid.UUID | None
) -> ZoneInfo:
    """The person's time zone, or Contour's own when nobody is signed in or no project knows.
    Never raises."""
    if user_id is not None:
        for spec in specs:
            reader = spec.person_zone
            if reader is None:
                continue
            try:
                async with session.begin_nested():
                    name = await reader(session, user_id)
                if name:
                    return ZoneInfo(name)
            except Exception as error:
                log.warning(
                    "person_zone_failed", extra={"app": spec.name, "error": type(error).__name__}
                )
    return ZoneInfo(DEFAULT_TIME_ZONE)
