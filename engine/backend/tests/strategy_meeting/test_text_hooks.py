"""The two hooks Part 6 reads another project through (PLAN-V38 T6-1 and T6-4): Companies' Research
reports, for the win plan, and the Lead Finder's news search, for news that matters. Each is free
(no Claude, no HubSpot, no website), and one that fails answers None and never raises. Made-up
names only (Northwind).
"""

from collections.abc import Sequence
from dataclasses import replace
from datetime import date
from typing import NoReturn

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.app import APP as COMPANIES
from apps.companies.research.models import ResearchReport
from apps.lead_finder.app import APP as LEAD_FINDER
from core import news_search, research_reports
from core.news_search import NewsSearch
from core.research_reports import ReportAsk, ReportFound, ResearchReports
from tests.core.auth_world import World
from tests.strategy_meeting.texts_world import REPORTED_AT, reported

TODAY = date(2026, 12, 17)


def test_the_lead_finders_news_search_starts_from_its_own_rules() -> None:
    hook = news_search.hook_of([COMPANIES, LEAD_FINDER])
    assert hook is not None and hook.app == "lead_finder"
    plan = news_search.plan_for(hook, "Northwind", "Melbourne", TODAY)
    assert plan is not None and plan.searches[0] == "Northwind Melbourne office lease"
    assert all(search.startswith("Northwind ") for search in plan.searches)
    assert len(set(plan.searches)) == len(plan.searches) <= 10
    assert {"zoominfo.com", "propertydaily.com.au", "arealytics.com.au"} <= set(plan.blocked)
    nowhere = news_search.plan_for(hook, "Northwind", None, TODAY)
    assert nowhere is not None and "Northwind Australia office lease" in nowhere.searches
    assert news_search.site_of(hook, "https://www.afr.com/companies/northwind") == "afr.com"
    for never in ("https://www.zoominfo.com/c/northwind/1", "not a page", "http://localhost/x"):
        assert news_search.site_of(hook, never) is None, never


def test_a_news_search_that_fails_answers_none_and_never_raises() -> None:
    def broken(*_: object) -> NoReturn:
        raise RuntimeError("the rules can't be read")

    hook = NewsSearch(app="lead_finder", plan=broken, site_of=broken)
    assert news_search.plan_for(hook, "Northwind", "Melbourne", TODAY) is None
    assert news_search.site_of(hook, "https://www.afr.com/companies/northwind") is None
    assert news_search.hook_of([COMPANIES]) is None  # no loaded project searches news


@pytest.mark.integration
async def test_companies_give_each_companys_current_research_report(world: World) -> None:
    report_id = await reported(world)
    northwind = ReportAsk(name="Northwind", hubspot_id="101", city="Melbourne")
    labs = ReportAsk(name="Northwind Labs", hubspot_id="102", city="Sydney")
    hook = research_reports.hook_of([LEAD_FINDER, COMPANIES])
    assert hook is not None and (hook.app, hook.feature) == ("companies", "companies.research")
    async with world.factory() as db:
        found = await research_reports.current(db, [COMPANIES], [northwind, labs, northwind])
        nobody = await research_reports.current(db, [LEAD_FINDER], [northwind])
        empty = await research_reports.current(db, [COMPANIES], [])
    assert found is not None and list(found) == [northwind]  # Northwind Labs has none
    assert (found[northwind].report_id, found[northwind].finished_at) == (report_id, REPORTED_AT)
    assert found[northwind].report.summary.startswith("Northwind is hiring 40 staff")
    assert nobody is None and empty == {}


@pytest.mark.integration
async def test_a_reader_that_fails_answers_none_and_the_page_still_reads(world: World) -> None:
    async def broken(
        session: AsyncSession, asks: Sequence[ReportAsk], /
    ) -> dict[ReportAsk, ReportFound]:
        await session.execute(select(func.count()).select_from(ResearchReport))
        raise RuntimeError("a column is missing")

    hook = ResearchReports(app="companies", feature="companies.research", current=broken)
    spec = replace(COMPANIES, research_reports=hook)
    async with world.factory() as db:
        assert await research_reports.current(db, [spec], [ReportAsk(name="Northwind")]) is None
        # Its savepoint was rolled back, so the session still answers.
        assert await db.scalar(select(func.count()).select_from(ResearchReport)) == 0
