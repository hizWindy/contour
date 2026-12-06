"""`engine searches report` (PLAN-V34 T2-4, choice 19): what each search found and what it cost,
in the last 30 days or the days asked for (`--days N`).

Each project that searches writes its own part (`AppSpec.search_report`) from its own tables and
the search log, so the core never imports a project. It reads our own tables only, so it's free:
no request leaves. Its text has counts, never a company's name.
"""

from collections.abc import Awaitable, Callable, Sequence
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Final
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

if TYPE_CHECKING:
    from core.apps import AppSpec

DAYS_DEFAULT: Final = 30
DAYS_MAX: Final = 365
ZONE: Final = ZoneInfo("Australia/Melbourne")  # the days people read, like the run page's

# A project's part: (session, since, until) -> its text. `since` and `until` are UTC moments.
type SearchReport = Callable[[AsyncSession, datetime, datetime], Awaitable[str]]


def day_words(moment: datetime) -> str:
    """A moment's Melbourne day, like "6 Nov 2026"."""
    day = moment.astimezone(ZONE).date()
    return f"{day.day} {day:%b %Y}"


async def search_report(
    sessions: async_sessionmaker[AsyncSession],
    specs: "Sequence[AppSpec]",
    days: int,
    now: datetime,
) -> str:
    """The whole report: a first line, then each searching project's part, in the settings'
    order. Each part reads in a session of its own, closed before the next."""
    since = now - timedelta(days=days)
    unit = "day" if days == 1 else "days"
    parts = [
        f"The search report: the last {days} {unit}, since {day_words(since)} (Melbourne time). "
        "It reads our own tables only, so it's free."
    ]
    reports = [spec.search_report for spec in specs if spec.search_report is not None]
    if not reports:
        parts.append("No project searches the web, so there is nothing to report.")
    for report in reports:
        async with sessions() as session:
            parts.append(await report(session, since, now))
    return "\n\n".join(parts)
