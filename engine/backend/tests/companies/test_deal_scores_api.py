"""The scores through the Deals tab's routes (PLAN-V40 T1-4, choices 4 and 19), on the test
database. No Claude and no HubSpot.

Done when (PLAN-V40 T1-4): the contract tests pass; a Viewer sees the same scores; and with
sign-in off, the list works as today.

- A deal's page has `scores` (each with its value, band and lost points) and `stale` (each of the
  four fields with its last change and its limit). Each list row has both scores.
- The list takes `sort=admin` and `sort=engagement`, lowest first, and Next deal follows it.
- The website's types leave the new fields optional, so its test data still type-checks.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Sample Freight Pty Ltd, Mia Sample,
Lee Sample, Jo Sample, Dana Reid, Tom Hale).
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest

from apps.companies.deals import service
from apps.companies.deals.checks import DealFacts, check_deal
from apps.companies.deals.schemas import DealSort
from apps.companies.deals.scores import DealScores, Score
from apps.companies.deals.store import DealRecord
from core.api.app import create_app
from core.api.deps import settings_dependency
from core.config import Settings
from core.hubspot.models import HubSpotContact, HubSpotDeal, HubSpotDealStage, HubSpotOwner
from tests.companies.helpers import API, add, company
from tests.companies.test_deal_engagement import a_call, a_meeting
from tests.companies.test_deals_tab import TICK, a_copy, deal, got, ids
from tests.companies.test_today import signed_in
from tests.core.auth_world import World

DEALS = f"{API}/deals"
# The world's clock: 8 pm on Wednesday 4 Nov 2026 in Melbourne.
TODAY = date(2026, 11, 4)


def utc(month: int, day: int, hour: int = 1) -> datetime:
    return datetime(2026, month, day, hour, tzinfo=UTC)


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Sign-in on and deal reviews off, as they start. A test changes them."""
    chosen: dict[str, Any] = {"auth_required": True, "deal_review_enabled": False}

    def made() -> Settings:
        return Settings(_env_file=None, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


def changed(**ages: datetime) -> dict[str, str]:
    """A deal's `field_changed_at`, as the sync saves it."""
    return {name: moment.isoformat() for name, moment in ages.items()}


async def three_deals(world: World) -> None:
    """Three Qualified Deals (6 must-haves, so a checklist of 10 at most):

    - 701, Northwind: everything done, and a client who talks to us.
    - 702, Sample Logistics: the plan's own example, "Admin 70 · Fair, Engagement 30 · Weak".
    - 703, Sample Freight (Lee's): almost nothing filled, and no call or meeting at all.
    """
    await add(
        world,
        company("101", "Northwind"),
        company("102", "Sample Logistics Pty Ltd"),
        company("103", "Sample Freight Pty Ltd"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="presentationscheduled",
            pipeline="Sales Pipeline",
            label="Qualified Deal",
            closed=False,
        ),
        HubSpotContact(
            hubspot_id="201", hubspot_company_id="101", name="Jo Sample", job_title="CFO"
        ),
        HubSpotContact(hubspot_id="202", hubspot_company_id="101", name="Dana Reid"),
        HubSpotContact(hubspot_id="203", hubspot_company_id="102", name="Tom Hale"),
    )
    full: dict[str, Any] = {
        "next_step": "Send the floor plan",
        "amount_aud": Decimal("1200000"),
        "close_date": date(2027, 3, 31),
        "custom_fields": {"decision_maker_tagged": "Yes", "deal_overview": "Two floors."},
        "last_contacted": date(2026, 11, 2),
        "stage_entered_at": utc(10, 25),
        "contacts_count": 3,
    }
    await add(
        world,
        deal(
            "701",
            "101",
            "o1",
            name="Northwind - Fitout",
            created_in_hubspot=date(2026, 6, 1),
            next_activity_at=utc(11, 10),
            field_changed_at=changed(
                next_step=utc(10, 30),
                deal_overview=utc(10, 1),
                amount=utc(6, 1),
                close_date=utc(6, 1),
            ),
            **full,
        ),
        deal(
            "702",
            "102",
            "o1",
            name="Sample Logistics - Level 3",
            created_in_hubspot=date(2026, 11, 2),
            # No amount, nothing booked, and the next step last changed 70 days ago.
            field_changed_at=changed(next_step=utc(8, 26), deal_overview=utc(10, 20)),
            **full | {"amount_aud": None},
        ),
        deal(
            "703",
            "103",
            "o2",
            name="Sample Freight - New office",
            created_in_hubspot=date(2026, 10, 20),
        ),
        # Northwind: Jo (the CFO) picked up yesterday, and Jo and Dana met us on 20 Oct.
        a_call("c1", "101", utc(11, 3), hubspot_contact_id="201", outcome="Connected"),
        a_meeting("m1", "101", utc(10, 20), contact_ids=["201", "202"], outcome="COMPLETED"),
        # Sample Logistics: only Tom picked up, 22 days ago. A later call got no answer.
        a_call("c2", "102", utc(10, 13), hubspot_contact_id="203", outcome="Connected"),
        a_call("c3", "102", utc(11, 2), hubspot_contact_id="203", outcome="No answer"),
    )


def marks(page: dict[str, Any]) -> dict[str, tuple[Any, Any, Any, Any]]:
    return {
        row["deal_id"]: (
            row["scores"]["admin"]["value"],
            row["scores"]["admin"]["band"],
            row["scores"]["engagement"]["value"],
            row["scores"]["engagement"]["band"],
        )
        for row in page["items"]
    }


# --- A deal's scores and field ages, and each row's two scores ---------------------------------


@pytest.mark.integration
async def test_each_row_has_both_scores_and_a_deal_has_their_lost_points_and_its_field_ages(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")
        page = await got(client, f"{DEALS}/702", owner="everyone")
        best = await got(client, f"{DEALS}/701", owner="everyone")

    assert marks(everyone) == {
        "701": (100, "strong", 90, "strong"),
        "702": (70, "fair", 30, "weak"),  # the plan's example
        "703": (14, "weak", 0, "weak"),  # the owner only, of 7 items
    }
    assert page["deal"]["scores"] == {
        "admin": {"value": 70, "band": "fair"},
        "engagement": {"value": 30, "band": "weak"},
    }

    admin, engagement = page["scores"]["admin"], page["scores"]["engagement"]
    assert (admin["value"], admin["band"], admin["got"], admin["of"], admin["note"]) == (
        70,
        "fair",
        7,
        10,
        None,
    )
    assert admin["lost"] == [
        {
            "kind": "missing",
            "field": "amount",
            "label": "Amount",
            "detail": "empty",
            "words": "Missing: amount",
            "got": 0,
            "of": 1,
        },
        {
            "kind": "nothing_booked",
            "field": "next_activity",
            "label": "Next activity",
            "detail": "none ahead",
            "words": "Nothing booked ahead",
            "got": 0,
            "of": 1,
        },
        {
            "kind": "not_updated",
            "field": "next_step",
            "label": "Next step",
            "detail": "last changed 2 months ago",
            "words": "The next step hasn't changed for 2 months",
            "got": 0,
            "of": 1,
        },
    ]
    assert (engagement["value"], engagement["band"], engagement["got"], engagement["of"]) == (
        30,
        "weak",
        30,
        100,
    )
    assert [(p["label"], p["detail"], p["got"], p["of"]) for p in engagement["lost"]] == [
        ("Last real contact", "22 days ago", 20, 40),
        ("Meetings, 90 days", "none", 0, 25),
        ("People reached", "1", 10, 20),
        ("A senior person", "none", 0, 15),
    ]
    assert [p["words"] for p in engagement["lost"]] == [
        "The last real contact was 22 days ago",
        "No meeting in 90 days",
        "Only one person reached in 90 days",
        "No senior person reached in 90 days",
    ]
    assert [p["kind"] for p in engagement["lost"]] == [
        "last_contact",
        "meetings",
        "people",
        "senior",
    ]
    assert all(p["field"] is None for p in engagement["lost"])

    # Each of the four fields, always in this order, with its last change and its limit.
    assert page["stale"] == [
        {
            "id": "next_step",
            "label": "Next step",
            "changed_on": "2026-08-26",
            "days": 70,
            "limit_days": 30,
            "stale": True,
        },
        {
            "id": "deal_overview",
            "label": "Deal overview",
            "changed_on": "2026-10-20",
            "days": 15,
            "limit_days": 90,
            "stale": False,
        },
        {
            "id": "amount",
            "label": "Amount",
            "changed_on": None,
            "days": None,
            "limit_days": None,
            "stale": False,
        },
        {
            "id": "close_date",
            "label": "Close date",
            "changed_on": None,
            "days": None,
            "limit_days": None,
            "stale": False,
        },
    ]
    # The checks say whether they count, and the engagement ones come last and don't.
    counts = {check["id"]: check["counts"] for check in page["checks"]}
    assert [name for name, value in counts.items() if not value] == [
        "no_meeting",
        "one_person",
        "close_after_lease",
    ]
    states = {check["id"]: check["state"] for check in page["checks"]}
    assert (states["no_meeting"], states["one_person"]) == ("flag", "flag")
    assert page["deal"]["rating"] == "green" and page["deal"]["flags"] == 2  # neither counts
    assert page["deal"]["top_flag"]["counts"] is False

    # A deal with everything done has nothing lost, and an old amount costs nothing.
    assert best["scores"]["admin"] == {
        "value": 100,
        "band": "strong",
        "got": 10,
        "of": 10,
        "lost": [],
        "note": None,
    }
    assert (best["scores"]["engagement"]["value"], best["scores"]["engagement"]["band"]) == (
        90,
        "strong",
    )
    assert [(p["kind"], p["got"], p["of"]) for p in best["scores"]["engagement"]["lost"]] == [
        ("meetings", 15, 25)  # one meeting in 90 days, not two
    ]
    amount = next(age for age in best["stale"] if age["id"] == "amount")
    assert (amount["changed_on"], amount["days"], amount["limit_days"], amount["stale"]) == (
        "2026-06-01",
        156,
        None,
        False,
    )
    said = repr(page["scores"]) + repr(page["stale"])
    for words in ("Sample Logistics", "Tom Hale", "floor plan", "Two floors"):
        assert words not in said  # no name, and none of the deal's own text


@pytest.mark.integration
async def test_with_no_calls_or_meetings_copied_engagement_has_no_value_and_says_why(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)  # the Deals tab tests' copy: no calls, no meetings, no field ages
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")
        by_engagement = await got(client, DEALS, owner="everyone", sort="engagement")
        page = await got(client, f"{DEALS}/502")

    assert all(
        row["scores"]["engagement"] == {"value": None, "band": None} for row in everyone["items"]
    )
    assert all(isinstance(row["scores"]["admin"]["value"], int) for row in everyone["items"])
    assert page["scores"]["engagement"] == {
        "value": None,
        "band": None,
        "got": 0,
        "of": 100,
        "lost": [],
        "note": "Not known yet. Our HubSpot copy has no calls or meetings.",
    }
    assert [age["changed_on"] for age in page["stale"]] == [None] * 4  # no age yet: never guessed
    assert not any(age["stale"] for age in page["stale"])
    # With nothing to tell the deals apart, the order is newest first.
    assert ids(by_engagement) == ids(everyone) == ["502", "503", "501", "506"]


# --- The two new orders --------------------------------------------------------------------------


@pytest.mark.integration
async def test_the_list_sorts_by_the_lowest_admin_and_the_lowest_engagement_score_first(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    await add(
        world,
        # A second deal at Sample Logistics, older than 702, with the same engagement (30).
        deal(
            "704",
            "102",
            "o1",
            name="Sample Logistics - Level 4",
            created_in_hubspot=date(2026, 9, 1),
            next_step="Call Tom Hale",
            amount_aud=Decimal("90000"),
        ),
    )
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        by_admin = await got(client, DEALS, owner="everyone", sort="admin")
        by_engagement = await got(client, DEALS, owner="everyone", sort="engagement")
        mine = await got(client, DEALS, sort="admin")
        paged = await got(client, DEALS, owner="everyone", sort="admin", limit=2, offset=1)
        fair = await got(client, DEALS, owner="everyone", sort="admin", q="logistics")
        middle = await got(client, f"{DEALS}/702", owner="everyone", sort="admin")
        first = await got(client, f"{DEALS}/703", owner="everyone", sort="engagement")
        wrong = await client.get(DEALS, params={"owner": "everyone", "sort": "lowest"})

    scores = marks(by_admin)
    # Admin: 703 (1 of 7), 704 (3 of 7), 702 (7 of 10), 701 (10 of 10).
    assert [scores[deal_id][0] for deal_id in ids(by_admin)] == [14, 43, 70, 100]
    assert ids(by_admin) == ["703", "704", "702", "701"]
    # Engagement: 703 (0), then 702 and 704 (30 each, the newer first), then 701 (90).
    assert [scores[deal_id][2] for deal_id in ids(by_engagement)] == [0, 30, 30, 90]
    assert ids(by_engagement) == ["703", "702", "704", "701"]
    assert ids(mine) == ["704", "702", "701"]  # my own, lowest first
    assert (ids(paged), paged["total"]) == (["704", "702"], 4)  # worked out whole, then paged
    assert ids(fair) == ["704", "702"]
    assert by_admin["counts"] == by_engagement["counts"]  # the order never changes the counts
    # Next deal (J and K) follows the same order.
    assert (middle["position"], middle["total"]) == (3, 4)
    assert (middle["previous"]["deal_id"], middle["next"]["deal_id"]) == ("704", "701")
    assert (first["position"], first["previous"], first["next"]["deal_id"]) == (1, None, "702")
    # An order the list doesn't have is refused in plain words, as before.
    assert (wrong.status_code, wrong.json()["title"]) == (422, "Some fields need a fix")
    assert wrong.headers["content-type"].startswith("application/problem+json")


def test_the_lowest_score_is_first_and_a_score_that_isnt_known_is_last() -> None:
    """The order itself, on rows made by hand: unknown last, then newest first, then the name."""

    def rated(
        deal_id: str, admin: int, engagement: int | None, created: date | None
    ) -> service.Rated:
        row = HubSpotDeal(
            hubspot_deal_id=deal_id,
            hubspot_company_id="101",
            name=f"Northwind {deal_id}",
            created_in_hubspot=created,
        )
        record = DealRecord(deal=row, company=None, contacts=None, active=True)
        facts = DealFacts()
        checks = check_deal(facts, today=TODAY, quiet_days=14)
        scores = DealScores(
            admin=Score(value=admin, band="weak", got=0, of=1),
            engagement=Score(
                value=engagement, band=None if engagement is None else "weak", got=0, of=100
            ),
            stale=(),
        )
        return service.Rated(
            record, facts, checks, scores, service._row(record, facts, checks, scores, TODAY)
        )

    rows = [
        rated("1", 50, None, date(2026, 11, 1)),
        rated("2", 20, 40, date(2026, 10, 1)),
        rated("3", 20, 0, date(2026, 11, 3)),
        rated("4", 90, 40, None),
        rated("5", 90, 40, date(2026, 9, 1)),
    ]

    def order(sort: DealSort) -> list[str]:
        return [item.row.deal_id for item in service.order_of(rows, sort)]

    assert order("admin") == ["3", "2", "1", "5", "4"]  # 20 (newer first), 50, 90 (no date last)
    assert order("engagement") == ["3", "2", "5", "4", "1"]  # 0, 40, 40, 40, then not known
    assert order("newest") == ["3", "1", "2", "5", "4"]  # as before


# --- A Viewer sees the same scores ---------------------------------------------------------------


@pytest.mark.integration
async def test_a_viewer_sees_the_same_scores(world: World, settings: dict[str, Any]) -> None:
    await three_deals(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        staff_list = await got(client, DEALS, owner="everyone", sort="admin")
        staff_page = await got(client, f"{DEALS}/702", owner="everyone")
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        viewer_list = await got(client, DEALS, owner="everyone", sort="admin")
        viewer_page = await got(client, f"{DEALS}/702", owner="everyone")

    assert marks(viewer_list) == marks(staff_list) and ids(viewer_list) == ids(staff_list)
    assert viewer_page["scores"] == staff_page["scores"]
    assert viewer_page["stale"] == staff_page["stale"]
    assert viewer_page["scores"]["admin"]["value"] == 70
    assert len(viewer_page["scores"]["engagement"]["lost"]) == 4  # the lost points too
    assert viewer_page["review_can_start"] is False  # still only reading


# --- With sign-in off, the list works as today ---------------------------------------------------


@pytest.mark.integration
async def test_with_sign_in_off_the_list_works_as_today(
    world: World, settings: dict[str, Any]
) -> None:
    await three_deals(world)
    world.settings(auth_required=False)  # sign-in off, as on the laptop
    settings.update(auth_required=False)
    async with world.browser() as client:
        mine = await got(client, DEALS)  # Me is everyone: nobody is signed in
        newest = await got(client, DEALS, owner="everyone", sort="newest")
        by_rating = await got(client, DEALS, sort="rating")
        by_admin = await got(client, DEALS, sort="admin")
        owners = await got(client, f"{DEALS}/owners")
        page = await got(client, f"{DEALS}/702")

    # As today: newest first by default, every deal for Me, the same counts and groups.
    assert ids(mine) == ids(newest) == ["702", "703", "701"]
    assert (mine["total"], mine["sentence"], mine["owner"]) == (3, None, "me")
    assert mine["counts"] == {"red": 1, "amber": 0, "green": 2}
    assert ids(by_rating) == ["703", "702", "701"]  # red first, then green, newest first
    assert mine["groups"]["all"]["count"] == 3 and mine["groups"]["red"]["count"] == 1
    assert owners["everyone"] == 3 and owners["me"] is None
    # And the new parts are there too.
    assert ids(by_admin) == ["703", "702", "701"]
    assert marks(mine)["702"] == (70, "fair", 30, "weak")
    assert (page["position"], page["total"]) == (1, 3)
    assert page["scores"]["admin"]["value"] == 70 and len(page["stale"]) == 4


# --- The contract: always sent, and optional in the website's types ------------------------------


def test_the_new_fields_are_in_the_contract_and_optional_in_the_websites_types() -> None:
    spec = create_app().openapi()
    schemas = spec["components"]["schemas"]

    # Every row has `scores`, and a deal has `scores` and `stale`: in the contract, and left out
    # of `required`, so the website's test data written before them still type-checks.
    for model, added in (
        ("DealRow", {"scores"}),
        ("DealOut", {"scores", "stale"}),
        ("DealCheck", {"counts"}),
        ("DealFlag", {"counts"}),
    ):
        assert added <= set(schemas[model]["properties"]), model
        assert not added & set(schemas[model]["required"]), model
    # The new models' own fields are all required: the API always sends each one.
    for model in (
        "ScoreMark",
        "DealRowScores",
        "DealScore",
        "DealScores",
        "LostPoint",
        "StaleField",
    ):
        assert set(schemas[model]["required"]) == set(schemas[model]["properties"]), model
    assert set(schemas["DealScore"]["properties"]) == {"value", "band", "got", "of", "lost", "note"}
    assert set(schemas["StaleField"]["properties"]) == {
        "id",
        "label",
        "changed_on",
        "days",
        "limit_days",
        "stale",
    }
    assert schemas["StaleField"]["properties"]["id"]["enum"] == [
        "next_step",
        "deal_overview",
        "amount",
        "close_date",
    ]

    # Both routes take the two new orders, and the list's words say what they do.
    for path in ("/api/v1/companies/deals", "/api/v1/companies/deals/{deal_id}"):
        route = spec["paths"][path]["get"]
        sort = next(item for item in route["parameters"] if item["name"] == "sort")
        assert sort["schema"]["enum"] == ["newest", "rating", "admin", "engagement"]
        assert sort["schema"]["default"] == "newest"
        assert "lowest Admin score first" in sort["description"]
    listed = spec["paths"]["/api/v1/companies/deals"]["get"]["description"]
    assert "`admin` is the lowest Admin score first" in listed and "`scores`" in listed
    one = spec["paths"]["/api/v1/companies/deals/{deal_id}"]["get"]["description"]
    assert "`stale`" in one and "the same for a Viewer" in one
