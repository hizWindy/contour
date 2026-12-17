"""A company's saved Research report, for another project (PLAN-V38 T6-1): the Strategy meeting's
win plan is written from it, and its panel says "No Research report yet" when there is none.

The reports live in a project's own tables (Companies keeps one saved report per company), and a
project never imports another. So the project that keeps them hands over one reader in
`AppSpec.research_reports`, with the tick that opens Research and starts one, and the others ask
through this module.

- **The reader reads its own tables only:** no Claude, no HubSpot request, no website. It never
  writes, and it never starts a research.
- **A company is asked for** by its HubSpot id, name, city and website's domain (`ReportAsk`), and
  the reader finds its current report (its newest finished one) by its own rules.
- **A reader that fails** is logged (the project's name and the error's type only, never a
  company's name), and the answer is None: the page still opens, and says it couldn't be read.
"""

import logging
import uuid
from collections.abc import Awaitable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from core.company_leads import CompanyReport

if TYPE_CHECKING:
    from core.apps import AppSpec

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class ReportAsk:
    """A company to find the report of, as Contour HQ's copy of HubSpot has it."""

    name: str
    hubspot_id: str | None = None
    city: str | None = None
    domain: str | None = None  # its website's domain, like northwind.com.au


@dataclass(frozen=True)
class ReportFound:
    """A company's current report: its id, when it was finished (UTC), and the report itself."""

    report_id: uuid.UUID
    finished_at: datetime
    report: CompanyReport


class ReportsReader(Protocol):
    """(session, asks): the current report of each company asked for that has one."""

    def __call__(
        self, session: AsyncSession, asks: Sequence[ReportAsk], /
    ) -> Awaitable[Mapping[ReportAsk, ReportFound]]: ...


@dataclass(frozen=True)
class ResearchReports:
    """The hook (see the module text). `feature` is the tick that opens Research and starts one."""

    app: str
    feature: str
    current: ReportsReader


def hook_of(specs: Sequence["AppSpec"]) -> ResearchReports | None:
    """The loaded project that keeps Research reports, or None. Read with a default, so a project
    written before this hook, or a stand-in that isn't a whole `AppSpec`, says nothing."""
    for spec in specs:
        found = getattr(spec, "research_reports", None)
        if isinstance(found, ResearchReports):
            return found
    return None


async def current(
    session: AsyncSession, specs: Sequence["AppSpec"], asks: Sequence[ReportAsk]
) -> dict[ReportAsk, ReportFound] | None:
    """The current report of each company asked for that has one. None: no loaded project keeps
    reports, or its reader failed (logged). Never raises."""
    hook = hook_of(specs)
    if hook is None:
        return None
    wanted = list(dict.fromkeys(asks))
    if not wanted:
        return {}
    try:
        async with session.begin_nested():
            found = await hook.current(session, wanted)
    except Exception as error:
        log.warning(
            "research_reports_failed", extra={"app": hook.app, "error": type(error).__name__}
        )
        return None
    return {ask: report for ask, report in found.items() if ask in wanted}
