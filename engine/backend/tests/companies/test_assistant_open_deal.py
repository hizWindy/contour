""" "What's next on the Northwind deal?" (PLAN-V29 T5-6, choice 38): the Assistant's `open_deal`,
through the command route, with a fake Claude that records every request. Nothing is paid and
nothing reaches HubSpot. The deals are the Deals tab tests' made-up copy (Northwind, Sample
Logistics Pty Ltd, Sample Freight Pty Ltd).

- Plainly that, typed or said: no Claude request, and the deal opens.
- Claude's own `open_deal` finds the deal by its company; a deal's own name finds it too.
- Several active deals: the card asks which, as the Deals tab orders them (red first).
- None: the card says so, in plain words. A closed deal or an export row never counts.
- "What's next on the deal?" uses the company on screen.
- It needs the Deals tick.
"""

from collections.abc import Iterator
from typing import Any

import pytest

from apps.companies.assistant import Assistant
from apps.companies.assistant_deals import NO_NAME
from core.api.deps import settings_dependency
from tests.companies.helpers import add, company
from tests.companies.test_assistant_api import (
    COMING,
    COMPANIES,
    NOT_REAL_KEY,
    CommandClaude,
    ask,
    rep,
    said,
)
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_deals_tab import a_copy
from tests.companies.test_meetings_api import FakeMeetings
from tests.core.auth_world import World

pytestmark = pytest.mark.integration
WITH_DEALS = (*COMPANIES, "companies.deals")


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    chosen: dict[str, Any] = {
        "call_notes_ai_enabled": True,
        "anthropic_api_key": NOT_REAL_KEY,
        "meeting_forms_enabled": True,
    }
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def claude(world: World) -> CommandClaude:
    made = CommandClaude()
    world.app.state.assistant = Assistant(claude=lambda: made)
    return made


@pytest.fixture
def meetings(world: World) -> FakeMeetings:
    made = FakeMeetings(owners={"mia": "o1"}, coming=list(COMING))
    world.app.state.meeting_source = made.source()
    return made


@pytest.fixture(autouse=True)
def the_fixtures(settings: dict[str, Any], claude: CommandClaude, meetings: FakeMeetings) -> None:
    """Every test here needs the three."""


def found_id(answer: dict[str, Any]) -> str | None:
    deal = answer["deal"]["found"]
    return deal["id"] if deal is not None else None


async def test_whats_next_on_the_northwind_deal_opens_it_typed_or_said(
    world: World, claude: CommandClaude
) -> None:
    await a_copy(world)
    async with rep(world, features=WITH_DEALS) as client:
        heard = await ask(client, "What's next on the Northwind deal?")  # said
        typed = await ask(client, "what's next on the northwind deal", source="typed")
        opened = await ask(client, "Open the Northwind deal please", source="typed")

    assert claude.asked == []  # plainly that: free, no request
    for answer in (heard, typed, opened):
        assert (answer["action"], found_id(answer)) == ("open_deal", "501")
        assert answer["deal"]["level"] == "sure"
    assert heard["read_back"] == "Open Northwind - Fitout."
    assert heard["deal"]["found"] == {
        "id": "501",
        "name": "Northwind - Fitout",
        "company": {"key": "101", "name": "Northwind"},
        "stage": "Qualified Deal",
        "rating": "red",
        "top_flag": "The close date passed 20 days ago",
        "owner": "Mia Sample",
    }
    assert heard["company"]["found"]["key"] == "101"
    assert heard["unsure"] is None


async def test_claudes_open_deal_and_a_deals_own_name_find_it(
    world: World, claude: CommandClaude
) -> None:
    await a_copy(world)
    claude.replies = [said("open_deal", company="Sample Logistics")]
    async with rep(world, features=WITH_DEALS) as client:
        by_claude = await ask(client, "Where are we at with Sample Logistics?")
        by_name = await ask(client, "How's the fitout deal going?", source="typed")

    assert len(claude.asked) == 1  # the first needed Claude; the second is plainly a deal
    assert "open_deal" in claude.asked[0]["system"]
    # Sample Logistics' export row (505) isn't an active deal: only 502 is
    assert (by_claude["action"], found_id(by_claude)) == ("open_deal", "502")
    assert (by_name["action"], found_id(by_name)) == ("open_deal", "501")  # "Northwind - Fitout"


async def test_several_active_deals_ask_which_red_first(world: World) -> None:
    await a_copy(world)
    async with rep(world, features=WITH_DEALS) as client:
        answer = await ask(client, "What's next on the Sample Freight deal?")

    deal = answer["deal"]
    assert (deal["found"], deal["level"]) == (None, "unsure")
    assert [choice["id"] for choice in deal["choices"]] == ["506", "503"]  # amber, then green
    assert answer["read_back"] == "Which Sample Freight Pty Ltd deal?"
    assert answer["unsure"] == "Sample Freight Pty Ltd has 2 active deals. Pick one."


async def test_no_active_deal_says_so(world: World) -> None:
    await a_copy(world)
    await add(world, company("104", "Sample Empty Pty Ltd"))
    async with rep(world, features=WITH_DEALS) as client:
        empty = await ask(client, "What's next on the Sample Empty deal?")
        unknown = await ask(client, "What's next on the Zebra Quokka deal?")

    assert (empty["action"], empty["deal"]["found"], empty["deal"]["choices"]) == (
        "open_deal",
        None,
        [],
    )
    assert empty["unsure"] == "Sample Empty Pty Ltd has no active deal on the Deals tab."
    assert (unknown["deal"]["found"], unknown["deal"]["choices"]) == (None, [])
    assert unknown["read_back"] == "Open a deal."
    assert unknown["unsure"]  # in plain words: nothing by that name


async def test_whats_next_on_the_deal_uses_the_company_on_screen(world: World) -> None:
    await a_copy(world)
    async with rep(world, features=WITH_DEALS) as client:
        on_screen = await ask(client, "What's next on the deal?", on_page={"company_key": "102"})
        nothing = await ask(client, "What's next on the deal?")

    assert found_id(on_screen) == "502"
    assert (nothing["action"], nothing["deal"]["found"], nothing["unsure"]) == (
        "open_deal",
        None,
        NO_NAME,
    )


async def test_open_deal_needs_the_deals_tick(world: World) -> None:
    await a_copy(world)
    async with rep(world) as client:  # every Companies tick, but not Deals
        answer = await ask(client, "What's next on the Northwind deal?")

    assert answer["action"] == "unknown"
    assert "You don't have access to Deals" in answer["unsure"]
    assert "open a deal" not in answer["read_back"]
    assert answer.get("deal") is None
