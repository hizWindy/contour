"""The Companies page's web searches say where the company is (PLAN-V34 T2-1, choice 14): My
accounts' news check sends the company's city when it is one of the eight capital cities, else
Australia only, and never a page tool. Free: a fake Claude records the tools. Call prep's request
is checked in test_prep.py."""

from datetime import date

import pytest

from apps.companies.accounts.news import Target, ask_news
from core.ai_tasks import AITaskSettings
from core.claude.client import fetch_tool, search_tool
from tests.companies.accounts_world import NewsClaude

TASK = AITaskSettings("claude-sonnet-5-5", "low", None, None)
AUSTRALIA = {"type": "approximate", "country": "AU"}
PERTH = {
    "type": "approximate",
    "city": "Perth",
    "region": "Western Australia",
    "country": "AU",
    "timezone": "Australia/Perth",
}


@pytest.mark.parametrize(
    ("city", "where"),
    [
        ("Perth", PERTH),
        ("PERTH", PERTH),  # as HubSpot may have it
        ("West Perth", AUSTRALIA),  # a suburb: Australia only
        (None, AUSTRALIA),
    ],
)
async def test_the_news_check_says_the_companys_city(
    city: str | None, where: dict[str, str]
) -> None:
    claude = NewsClaude()
    target = Target(hubspot_id="101", name="Northwind Pty Ltd", city=city, domain=None)
    await ask_news(claude, target, today=date(2026, 12, 6), task=TASK)
    (web,) = claude.webs
    assert web is not None
    assert search_tool(web)["user_location"] == where
    assert fetch_tool(web) is None  # it reads no page
