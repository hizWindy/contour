"""Today's Deals part (PLAN-V29 T5-6, choice 37), on the test database. No Claude and no HubSpot:
the deals are the Deals tab tests' made-up copy (Northwind, Sample Logistics Pty Ltd, Sample
Freight Pty Ltd; Mia Sample is HubSpot owner o1).

- The nudges stay as they were, with the Companies page's stage rule (choice 30).
- `deal_steps` adds my active deals with a check to act on (HubSpot's closed flag decides
  active), red first, each with its top check and one action, at most 10. Only with the Deals
  tick, never for a Viewer.
- "Not now" hides a deal's line for 7 days, for me only; "show it again" brings it back at once.
"""

from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import httpx
import pytest

from apps.companies.deals.not_now import NOT_NOW_DAYS
from core.api.deps import settings_dependency
from core.config import Settings
from tests.companies.test_assistant_api import COMPANIES
from tests.companies.test_deals_tab import a_copy
from tests.companies.test_today import signed_in, today
from tests.core.auth_world import START, World, sign_in

pytestmark = pytest.mark.integration
WITH_DEALS = (*COMPANIES, "companies.deals")
NOT_NOW = "/api/v1/companies/assistant/today/deals/{}/not-now"


@pytest.fixture(autouse=True)
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Deal reviews off, as they start: Today never needs them."""
    chosen: dict[str, Any] = {"deal_review_enabled": False}

    def made() -> Settings:
        return Settings(_env_file=None, auth_required=True, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


async def again_signed_in(client: httpx.AsyncClient, login: str) -> None:
    assert (await sign_in(client, login=login)).status_code == 200


def steps(page: dict[str, Any]) -> list[str]:
    return [step["id"] for step in page["deal_steps"]]


async def test_todays_deals_part_keeps_its_nudges_and_adds_the_top_check_and_one_action(
    world: World,
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=WITH_DEALS) as (client, _):
        mine = await today(client)

    # The nudges keep the Companies page's rule: 504 and 505 still read as open stages there
    nudges = [deal["id"] for deal in mine["deals"]]
    assert "501" in nudges and {"504", "505"} <= set(nudges)
    # The new lines use HubSpot's closed flag (the Deals tab's rule): 504 is closed, 505 unknown
    assert steps(mine) == ["501", "502"]  # red first; Mia's green and other owners' deals aren't
    red, amber = mine["deal_steps"]
    assert red == {
        "id": "501",
        "name": "Northwind - Fitout",
        "company": {"key": "101", "name": "Northwind"},
        "stage": "Qualified Deal",
        "rating": "red",
        "flags": 6,
        "check": "close_date_passed",
        "words": "The close date passed 20 days ago",
        "action": "Agree a new close date with the client, then change it in HubSpot",
        "task_kind": "todo",
        "hubspot_url": "https://app.hubspot.com/deals/501",
        # PLAN-V33 T4-1: its amount, and its context for Next up (the deal itself)
        "amount_aud": "450000.00",
        "context": {
            "last_contact": "2026-09-20",
            "last_call": None,
            "deal": {
                "id": "501",
                "name": "Northwind - Fitout",
                "stage": "Qualified Deal",
                "amount_aud": "450000.00",
            },
        },
    }
    assert (amber["rating"], amber["check"], amber["words"]) == (
        "amber",
        "incumbent_or_competitor",
        "A strong incumbent is named",
    )
    assert amber["action"] == "Plan how we win against them, and write it in the deal overview"


async def test_a_viewer_and_someone_without_the_deals_tick_see_no_new_lines(
    world: World,
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=COMPANIES) as (client, _):
        no_tick = await today(client)
    async with signed_in(world, "vic", owner="o1", role="viewer", features=WITH_DEALS) as (
        client,
        _,
    ):
        viewer = await today(client)

    assert no_tick["deal_steps"] == [] and no_tick["deals"]  # the nudges still show
    assert viewer["deal_steps"] == []


async def test_not_now_hides_a_deals_line_for_7_days_for_me_only(world: World) -> None:
    await a_copy(world)
    async with (
        signed_in(world, "jodie", owner="o1", features=WITH_DEALS) as (other, _),
        signed_in(world, "mia", owner="o1", features=WITH_DEALS) as (client, _),
    ):
        hidden = await client.post(NOT_NOW.format("501"))
        assert hidden.status_code == 200, hidden.text
        until = START + timedelta(days=NOT_NOW_DAYS)
        assert hidden.json() == {
            "deal_id": "501",
            "hidden_until": until.isoformat().replace("+00:00", "Z"),
        }
        assert steps(await today(client)) == ["502"]
        assert steps(await today(other)) == ["501", "502"]  # Jo's own Today is as it was

        world.clock.now = until - timedelta(minutes=1)
        await again_signed_in(client, "mia")  # a week on, the session has ended
        assert steps(await today(client)) == ["502"]  # still hidden on day 7
        world.clock.now = until + timedelta(minutes=1)
        await again_signed_in(client, "mia")
        assert steps(await today(client)) == ["501", "502"]  # back after 7 days

        again = await client.post(NOT_NOW.format("501"))  # the 7 days start again
        assert again.json()["hidden_until"] == (
            (world.clock.now + timedelta(days=NOT_NOW_DAYS)).isoformat().replace("+00:00", "Z")
        )
        shown = await client.delete(NOT_NOW.format("501"))  # the toast's Undo
        assert shown.status_code == 204, shown.text
        assert steps(await today(client)) == ["501", "502"]
        assert (await client.delete(NOT_NOW.format("501"))).status_code == 204  # nothing left


async def test_not_now_needs_the_deals_tick_never_a_viewer_and_a_deal_we_have(
    world: World,
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=COMPANIES) as (client, _):
        no_tick = await client.post(NOT_NOW.format("501"))
    async with signed_in(world, "vic", owner="o1", role="viewer", features=WITH_DEALS) as (
        client,
        _,
    ):
        viewer = await client.post(NOT_NOW.format("501"))
    async with signed_in(world, "jodie", owner="o1", features=WITH_DEALS) as (client, _):
        unknown = await client.post(NOT_NOW.format("999"))
        bad = await client.post(NOT_NOW.format("abc"))

    assert (no_tick.status_code, no_tick.json()["code"]) == (403, "feature_not_allowed")
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")
    assert (unknown.status_code, unknown.json()["code"]) == (404, "deal_not_found")
    assert bad.status_code == 422
