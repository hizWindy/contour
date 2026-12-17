"""Companies' answer to `AppSpec.research_reports` (core/research_reports.py, PLAN-V38 T6-1): a
company's current Research report, for the Strategy meeting's win plan, which may not import this
project.

Each company asked for is found by the same rules as its Research page and its call prep
(`keys.Company`, `store.current`): its newest finished report. It reads this project's own table
only, and never starts a research. A report that no longer reads as core's `CompanyReport` is
left out and logged by its id.
"""

import logging
from collections.abc import Sequence
from typing import Final

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.research import store
from apps.companies.research.keys import Company
from core.company_leads import CompanyReport
from core.research_reports import ReportAsk, ReportFound, ResearchReports

log = logging.getLogger(__name__)

RESEARCH_TICK: Final = "companies.research"  # opens Research and starts one (PLAN-V29)


async def current_reports(
    session: AsyncSession, asks: Sequence[ReportAsk]
) -> dict[ReportAsk, ReportFound]:
    """The current report of each company asked for that has one."""
    found: dict[ReportAsk, ReportFound] = {}
    for ask in asks:
        company = Company.of(ask.name, city=ask.city, website=ask.domain, hubspot_id=ask.hubspot_id)
        row = await store.current(session, company)
        if row is None or row.report is None or row.finished_at is None:
            continue
        try:
            report = CompanyReport.model_validate(row.report)
        except ValidationError:
            log.warning("research_report_unreadable", extra={"report_id": str(row.id)})
            continue
        found[ask] = ReportFound(report_id=row.id, finished_at=row.finished_at, report=report)
    return found


RESEARCH_REPORTS: Final = ResearchReports(
    app="companies", feature=RESEARCH_TICK, current=current_reports
)
