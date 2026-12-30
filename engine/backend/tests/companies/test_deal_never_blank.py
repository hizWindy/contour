"""The verdict block is never blank (PLAN-V40 T2-2, choice 13), through the Deals tab's routes on
the test database. No Claude and no HubSpot.

Done when (PLAN-V40 T2-2): tests show the checks' version before a review, an old review's Where
it stands, and a thin deal's "Not enough to judge".

- Every deal's page has `checks_verdict`: the word from the rating and the top flags as reasons,
  free, with reviews on or off, for a Viewer and with sign-in off.
- A review saved before this plan has no `verdict`: the page still gets its `where_it_stands`.
- A deal with no connected call, held meeting or fresh research report in 90 days is thin: the
  checks' version says "Not enough to judge...". A fresh report counts only for a person with
  the Research tick, as in the review.
- `mine` says the person looking owns the deal (choice 12): Ask {owner} is for someone else.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Sample Freight Pty Ltd, Mia Sample,
Lee Sample, Jo Sample, Dana Reid, Tom Hale).
"""

from datetime import UTC, datetime
from typing import Any

import pytest

from apps.companies.deals.models import DealReview
from apps.companies.deals.verdict import MAX_REASONS, thin_words
from core.api.app import create_app
from tests.companies.helpers import API, add
from tests.companies.test_deal_scores_api import settings, three_deals
from tests.companies.test_deals_tab import TICK, WITH_RESEARCH, a_report, a_sign, day, got
from tests.companies.test_today import signed_in
from tests.core.auth_world import World

__all__ = ["settings"]  # the fixture: sign-in on and deal reviews off, as they start

pytestmark = pytest.mark.integration

DEALS = f"{API}/deals"
WORD = {"green": "on_track", "amber": "needs_a_look", "red": "off_track"}
THIN = "Not enough to judge: no connected calls or meetings in 90 days."


def top_flags(page: dict[str, Any]) -> list[dict[str, Any]]:
    """The page's first three flags, as the checks' version gives them."""
    flags = [check for check in page["checks"] if check["state"] == "flag" and check["words"]]
    return [{"id": check["id"], "text": check["words"]} for check in flags[:MAX_REASONS]]


# --- Before a review: the checks' version ------------------------------------------------------


async def test_before_a_review_the_page_has_the_checks_version(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        off = await got(client, f"{DEALS}/702", owner="everyone")  # reviews off
        settings["deal_review_enabled"] = True
        on = await got(client, f"{DEALS}/702", owner="everyone")  # on, and none made yet
        clear = await got(client, f"{DEALS}/701", owner="everyone")

    for page in (off, on):
        assert page["review"] is None  # nothing from AI, and the block still has its words
        verdict = page["checks_verdict"]
        assert verdict["word"] == WORD[page["deal"]["rating"]] == "on_track"
        assert (verdict["thin"], verdict["text"]) == (False, None)  # Tom picked up 22 days ago
        assert verdict["reasons"] == top_flags(page)
        # 702's flags are engagement ones: they are reasons, and never change the word.
        assert [reason["id"] for reason in verdict["reasons"]] == ["no_meeting", "one_person"]
        assert verdict["reasons"][0]["text"] == "No meeting in 90 days"
    assert (off["review_can_start"], on["review_can_start"]) == (False, True)

    # A deal with no flag at all: the word, and no reason.
    assert clear["checks_verdict"] == {
        "word": "on_track",
        "thin": False,
        "text": None,
        "reasons": [],
    }


async def test_the_checks_version_has_three_reasons_at_most_most_important_first(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/703", owner="everyone")

    flags = [check for check in page["checks"] if check["state"] == "flag"]
    verdict = page["checks_verdict"]
    assert len(flags) > MAX_REASONS and len(verdict["reasons"]) == MAX_REASONS
    assert verdict["reasons"] == top_flags(page)
    assert (page["deal"]["rating"], verdict["word"]) == ("red", "off_track")


async def test_a_viewer_and_sign_in_off_get_the_checks_version_too(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        staff = await got(client, f"{DEALS}/703", owner="everyone")
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        viewer = await got(client, f"{DEALS}/703", owner="everyone")
    world.settings(auth_required=False)  # sign-in off, as on the laptop
    settings.update(auth_required=False)
    async with world.browser() as client:
        nobody = await got(client, f"{DEALS}/703")

    assert viewer["checks_verdict"] == staff["checks_verdict"]
    assert staff["checks_verdict"]["word"] == "off_track"
    # With sign-in off the research report is looked for too, so the thin words name it, and
    # only them (T2-5: they say what was read).
    assert {**nobody["checks_verdict"], "text": None} == {**staff["checks_verdict"], "text": None}
    assert nobody["checks_verdict"]["text"] == (
        "Not enough to judge: no connected calls or meetings in 90 days, and no research report "
        "from the last 30 days."
    )


# --- An old review: its Where it stands --------------------------------------------------------


def an_old_review(deal_id: str, made: datetime) -> DealReview:
    """A PLAN-V32 row, as the live table holds them: Where it stands, and no verdict."""
    return DealReview(
        hubspot_deal_id=deal_id,
        status="ready",
        review={
            "this_week": {
                "text": "Call Tom Hale this week.",
                "sources": ["C1"],
                "kind": "call",
                "from_checks": False,
            },
            "where_it_stands": [
                {"text": "They need two floors by March.", "sources": ["C1"]},
                {"text": "No call names a budget yet.", "sources": ["F2"]},
            ],
            "next_steps": [],
            "ask_next": [{"text": "Who signs the contract?", "sources": ["C1"]}],
            "missing": [],
            "fills": [],
            "email": None,
            "dropped": 0,
        },
        sources=[
            {
                "id": "C1",
                "kind": "call",
                "label": "HubSpot call, 13 Oct 2026",
                "date": "2026-10-13",
                "url": None,
                "who": "Mia Sample with Tom Hale",
            },
            {"id": "F2", "kind": "deal", "label": "HubSpot: deal", "date": None, "url": None},
        ],
        facts={"deal": 9, "calls": 2, "report": 0, "rating": "green", "flags": 0},
        report_used=False,
        stage=3,
        created_at=made,
        finished_at=made,
    )


async def test_an_old_review_still_shows_its_where_it_stands(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    await add(world, an_old_review("702", datetime(2026, 11, 2, 1, tzinfo=UTC)))  # 2 days old
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/702", owner="everyone")

    review = page["review"]
    assert review["status"] == "ready"
    body = review["review"]
    assert [line["text"] for line in body["where_it_stands"]] == [
        "They need two floors by March.",
        "No call names a budget yet.",
    ]
    assert body["this_week"]["text"] == "Call Tom Hale this week."
    # None of the new parts: the page shows the word from the checks over Where it stands.
    assert body["verdict"] is None and body["based_on"] is None
    assert (body["reasons"], body["doesnt_match"], body["ask_owner"]) == ([], [], [])
    assert page["checks_verdict"]["word"] == "on_track"
    assert page["checks_verdict"]["reasons"] == top_flags(page)


# --- A thin deal: "Not enough to judge" --------------------------------------------------------


async def test_a_thin_deal_says_not_enough_to_judge(world: World, settings: dict[str, Any]) -> None:
    """703, Sample Freight: no connected call and no held meeting, ever. Our copy holds other
    companies' calls and meetings, so that is known."""
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        thin = await got(client, f"{DEALS}/703", owner="everyone")
        talked = await got(client, f"{DEALS}/702", owner="everyone")

    assert thin_words(90) == THIN
    verdict = thin["checks_verdict"]
    assert (verdict["thin"], verdict["text"]) == (True, THIN)
    # The word and the reasons are still the checks': thin changes the sentence only.
    assert verdict["word"] == "off_track" and verdict["reasons"] == top_flags(thin)
    assert (talked["checks_verdict"]["thin"], talked["checks_verdict"]["text"]) == (False, None)


async def test_a_fresh_research_report_is_enough_to_judge_only_with_the_research_tick(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    await add(
        world,
        a_report(
            "103",
            "Sample Freight Pty Ltd",
            a_sign("hiring", "2026-11-01", "Hiring 40 roles in Sydney"),
            finished=day(11, 2),
        ),
    )
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        no_tick = await got(client, f"{DEALS}/703", owner="everyone")
    async with signed_in(world, "lee", owner="o2", features=WITH_RESEARCH) as (client, _):
        with_tick = await got(client, f"{DEALS}/703", owner="everyone")

    assert (no_tick["checks_verdict"]["thin"], no_tick["checks_verdict"]["text"]) == (True, THIN)
    assert (with_tick["checks_verdict"]["thin"], with_tick["checks_verdict"]["text"]) == (
        False,
        None,
    )


# --- Ask {owner} is for someone else -----------------------------------------------------------


async def test_mine_says_the_person_looking_owns_the_deal(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        own = await got(client, f"{DEALS}/702", owner="everyone")
        lees = await got(client, f"{DEALS}/703", owner="everyone")
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        unlinked = await got(client, f"{DEALS}/702", owner="everyone")
    world.settings(auth_required=False)
    settings.update(auth_required=False)
    async with world.browser() as client:
        nobody = await got(client, f"{DEALS}/702")

    assert [page["mine"] for page in (own, lees, unlinked, nobody)] == [True, False, False, False]


# --- The contract ------------------------------------------------------------------------------


def test_the_new_fields_are_in_the_contract_and_optional_in_the_websites_types() -> None:
    schemas = create_app().openapi()["components"]["schemas"]
    deal = schemas["DealOut"]
    for name in ("checks_verdict", "mine"):
        assert name in deal["properties"] and name not in deal["required"]
    verdict = schemas["ChecksVerdict"]
    assert set(verdict["required"]) == {"word", "thin", "text", "reasons"}
    assert verdict["properties"]["word"]["enum"] == ["on_track", "needs_a_look", "off_track"]
