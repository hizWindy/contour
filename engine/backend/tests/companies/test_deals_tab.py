"""The Deals tab's routes (PLAN-V29 T5-5, choice 36), through the app, with the fake Claude.

- the list: active deals only, red first, then amber, then green, with each row's facts; one
  owner's, everyone's, a rating or words, and paged;
- Next deal: a deal's page says where it sits in the same list (J and K);
- the owner picker: Me first, then each owner with active deals, then everyone; an account not
  linked to a HubSpot owner is told why Me is empty;
- one deal: its facts, its checks, the stage's missing fields and next steps, and its review;
- the review (choice 33): opening a deal starts it once, the page reads it until it is ready, a
  ready one is reused, "Review again" starts a new one, a Viewer never starts one, and the switch
  and the day cap stop it; the review runner is the app's (`deal_review_runner`);
- who may: the Deals tick, and whose deals is one check (`visibility.may_see_deal`, L10).

Made-up names only (Northwind, Sample Logistics Pty Ltd, Mia Sample).
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Any

import httpx
import pytest

from apps.companies.deals import service, visibility
from apps.companies.deals.models import DealReview
from apps.companies.deals.review import OFF_DETAIL, ReviewRunner, day_cap_words
from apps.companies.deals.visibility import DealAccess
from core.api.deps import settings_dependency
from core.auth.features import Feature
from core.config import Settings
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotOwner,
    HubSpotWrite,
)
from core.searches.models import SearchLog
from tests.companies.helpers import API, add, company
from tests.companies.test_today import signed_in
from tests.core.auth_world import World, all_rows
from tests.lead_finder.samples import FakeClaude

pytestmark = pytest.mark.integration
DEALS = f"{API}/deals"
TICK: tuple[Feature, ...] = ("companies.deals",)
# The world's clock: 8 pm on Wednesday 4 Nov 2026 in Melbourne.
TODAY = date(2026, 11, 4)


def day(month: int, number: int, year: int = 2026) -> date:
    return date(year, month, number)


def at(value: date) -> datetime:
    return datetime.combine(value, time(1, 0), tzinfo=UTC)


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Deal reviews off, as they start. A test changes them."""
    chosen: dict[str, Any] = {"deal_review_enabled": False}

    def made() -> Settings:
        return Settings(_env_file=None, auth_required=True, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


@pytest.fixture
def claude(world: World) -> FakeClaude:
    fake = FakeClaude()
    world.app.state.deal_review_runner = ReviewRunner(sessions=world.factory, claude=lambda: fake)
    return fake


def deal(deal_id: str, company_id: str, owner_id: str | None, **more: Any) -> HubSpotDeal:
    values: dict[str, Any] = {
        "hubspot_deal_id": deal_id,
        "hubspot_company_id": company_id,
        "pipeline": "Sales Pipeline",
        "pipeline_id": "default",
        "stage": "Qualified Deal",
        "stage_id": "presentationscheduled",
        "owner_id": owner_id,
        "owner": {"o1": "Mia Sample", "o2": "Lee Sample"}.get(owner_id or ""),
        "source": "api",
    }
    return HubSpotDeal(**(values | more))


async def a_copy(world: World) -> None:
    """Four active deals (one red, two amber, one green), a closed one and an export row."""
    await add(
        world,
        company("101", "Northwind"),
        company("102", "Sample Logistics Pty Ltd"),
        company("103", "Sample Freight Pty Ltd"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        *(
            HubSpotDealStage(
                pipeline_id="default",
                stage_id=stage_id,
                pipeline="Sales Pipeline",
                label=label,
                closed=closed,
            )
            for stage_id, label, closed in (
                ("34700939", "Unqualified Information Deal", False),
                ("presentationscheduled", "Qualified Deal", False),
                ("closedwon", "Ordered - Contract Signed", True),
            )
        ),
    )
    clear = {
        "next_step": "Send the floor plan",
        "contacts_count": 3,
        "custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "No"},
    }
    await add(
        world,
        deal(  # red: six flags
            "501",
            "101",
            "o1",
            name="Northwind - Fitout",
            amount_aud=Decimal("450000"),
            close_date=day(10, 15),
            last_contacted=day(9, 20),
            stage_entered_at=at(day(9, 1)),
            contacts_count=1,
            hubspot_url="https://app.hubspot.com/deals/501",
        ),
        deal(  # amber: a strong incumbent
            "502",
            "102",
            "o1",
            name="Sample Logistics - Level 3",
            amount_aud=Decimal("180000"),
            close_date=day(1, 31, 2027),
            last_contacted=day(11, 1),
            stage_entered_at=at(day(10, 25)),
            **clear
            | {"custom_fields": {"decision_maker_tagged": "Yes", "strong_incumbent": "Yes"}},
        ),
        deal(  # green
            "503",
            "103",
            "o2",
            name="Sample Freight - New office",
            stage="Unqualified Information Deal",
            stage_id="34700939",
            close_date=day(2, 28, 2027),
            last_contacted=day(11, 2),
            stage_entered_at=at(day(10, 30)),
            **clear,
        ),
        deal(  # amber: no decision maker, a more important flag than the incumbent
            "506",
            "103",
            "o2",
            name="Sample Freight - Level 2",
            amount_aud=Decimal("90000"),
            close_date=day(3, 31, 2027),
            last_contacted=day(11, 3),
            stage_entered_at=at(day(10, 28)),
            **clear | {"custom_fields": {"strong_incumbent": "No"}},
        ),
        deal("504", "101", "o1", name="Northwind - Old", stage_id="closedwon"),  # closed
        deal("505", "102", "o1", name="Sample Logistics - Export", stage_id=None),  # export row
    )


def ids(page: dict[str, Any]) -> list[str]:
    return [row["deal_id"] for row in page["items"]]


async def got(client: httpx.AsyncClient, path: str, **params: Any) -> dict[str, Any]:
    answer = await client.get(path, params=params)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


# --- The list and Next deal ----------------------------------------------------------------------


async def test_the_list_is_red_then_amber_then_green_and_next_deal_follows_it(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")
        mine = await got(client, DEALS)  # Me is the default
        lees = await got(client, DEALS, owner="o2")
        ambers = await got(client, DEALS, owner="everyone", rating="amber")
        words = await got(client, DEALS, owner="everyone", q="logistics")
        second = await got(client, DEALS, owner="everyone", limit=1, offset=1)
        middle = await got(client, f"{DEALS}/502", owner="everyone")
        first = await got(client, f"{DEALS}/501", owner="everyone")
        elsewhere = await got(client, f"{DEALS}/503")  # not in Mia's own list
    assert ids(everyone) == ["501", "506", "502", "503"]  # the closed and export deals are out
    assert everyone["counts"] == {"red": 1, "amber": 2, "green": 1}
    assert (everyone["total"], everyone["owner_name"], everyone["sentence"]) == (4, None, None)
    assert everyone["checked_on"] == "2026-11-04"
    red = everyone["items"][0]
    assert red == {
        "deal_id": "501",
        "name": "Northwind - Fitout",
        "company_key": "101",
        "company_name": "Northwind",
        "pipeline": "Sales Pipeline",
        "stage": "Qualified Deal",
        "days_in_stage": 64,
        "amount_aud": "450000.00",
        "close_date": "2026-10-15",
        "last_contact": "2026-09-20",
        "rating": "red",
        "flags": 6,
        "top_flag": {
            "id": "close_date_passed",
            "words": "The close date passed 20 days ago",
            "action": "Agree a new close date with the client, then change it in HubSpot",
        },
        "owner_id": "o1",
        "owner": "Mia Sample",
        "hubspot_url": "https://app.hubspot.com/deals/501",
    }
    assert (ids(mine), mine["owner_name"]) == (["501", "502"], "Mia Sample")
    assert (ids(lees), lees["owner_name"]) == (["506", "503"], "Lee Sample")
    assert ids(ambers) == ["506", "502"] and ambers["counts"] == everyone["counts"]
    assert ids(words) == ["502"] and words["total"] == 1
    assert (ids(second), second["total"], second["limit"]) == (["506"], 4, 1)
    assert (middle["position"], middle["total"]) == (3, 4)
    assert middle["previous"] == {"deal_id": "506", "name": "Sample Freight - Level 2"}
    assert middle["next"] == {"deal_id": "503", "name": "Sample Freight - New office"}
    assert (first["previous"], first["next"]["deal_id"]) == (None, "506")
    assert (elsewhere["position"], elsewhere["previous"], elsewhere["next"]) == (None, None, None)
    assert elsewhere["deal"]["rating"] == "green" and elsewhere["total"] == 2


async def test_the_owner_picker_puts_me_first_and_says_why_me_is_empty(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        mias = await got(client, f"{DEALS}/owners")
    async with signed_in(world, "sam", owner=None, features=TICK) as (client, sam):
        sams = await got(client, f"{DEALS}/owners")
        empty = await got(client, DEALS)
    assert mias["me"] == {"owner_id": "o1", "name": "Mia Sample", "deals": 2, "is_me": True}
    assert [(item["name"], item["deals"], item["is_me"]) for item in mias["owners"]] == [
        ("Mia Sample", 2, True),
        ("Lee Sample", 2, False),
    ]
    assert (mias["everyone"], mias["me_sentence"]) == (4, None)
    assert sams["me"] is None and sams["everyone"] == 4
    assert [item["name"] for item in sams["owners"]] == ["Lee Sample", "Mia Sample"]
    assert sams["me_sentence"] == service.NOT_LINKED == empty["sentence"]
    assert empty["items"] == [] and empty["total"] == 0
    assert sam.hubspot_owner_id is None


# --- One deal ----------------------------------------------------------------------------------


async def test_one_deal_has_its_facts_checks_playbook_and_review_state(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
    assert page["deal"]["rating"] == "amber"
    assert (page["next_step"], page["contacts_count"], page["stage_entered"]) == (
        "Send the floor plan",
        3,
        "2026-10-25",
    )
    assert page["fields"] == [
        {"id": "decision_maker_tagged", "label": "decision maker tagged", "value": "Yes"},
        {"id": "strong_incumbent", "label": "strong incumbent", "value": "Yes"},
    ]
    assert page["contacts"] is None  # our copy has no HubSpot contacts yet
    states = {check["id"]: check["state"] for check in page["checks"]}
    assert len(page["checks"]) == 8 and states["incumbent_or_competitor"] == "flag"
    assert states["senior_not_contacted"] == "needs_contacts"
    assert page["missing"] == [{"id": "deal_overview", "label": "deal overview"}]
    assert page["missing_words"] == "Missing: deal overview"
    assert len(page["next_steps"]) == 3 and page["stage_listed"] is True
    assert (page["review"], page["review_can_start"], page["review_note"]) == (
        None,
        False,
        OFF_DETAIL,
    )
    assert page["fills"] is None


async def test_the_contacts_show_once_they_are_copied_without_an_email_or_phone(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    await add(
        world,
        HubSpotContact(
            hubspot_id="201",
            hubspot_company_id="102",
            name="Jo Sample",
            job_title="CFO",
            email="jo@samplelogistics.example",
            phone="0412 345 678",
            last_activity=at(day(7, 1)),
        ),
    )
    await add(world, HubSpotDealContact(hubspot_deal_id="502", hubspot_contact_id="201"))
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        answer = await client.get(f"{DEALS}/502")
    page = answer.json()
    assert page["contacts"] == [
        {"name": "Jo Sample", "job_title": "CFO", "last_contact": "2026-07-01"}
    ]
    assert "samplelogistics.example" not in answer.text and "0412" not in answer.text
    senior = next(check for check in page["checks"] if check["id"] == "senior_not_contacted")
    assert (senior["state"], senior["words"]) == ("flag", "Not contacted for 4 months: the CFO")


async def test_a_closed_or_unknown_deal_is_not_on_the_tab(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        closed = await client.get(f"{DEALS}/504")
        export = await client.get(f"{DEALS}/505")
        unknown = await client.get(f"{DEALS}/999")
        start = await client.post(f"{DEALS}/504/review", json={})
    for answer, code in (
        (closed, "deal_not_active"),
        (export, "deal_not_active"),
        (unknown, "deal_not_found"),
        (start, "deal_not_active"),
    ):
        assert (answer.status_code, answer.json()["code"]) == (404, code), answer.text


# --- The review --------------------------------------------------------------------------------


async def wait_ready(client: httpx.AsyncClient, deal_id: str, review_id: str) -> dict[str, Any]:
    """As the page does: read the review again until it is ready or failed."""
    for _ in range(100):
        found = await got(client, f"{DEALS}/{deal_id}/reviews/{review_id}")
        if found["status"] != "reviewing":
            return found
        await asyncio.sleep(0.05)
    raise AssertionError("the review never finished")


async def test_opening_a_deal_starts_its_review_and_the_page_reads_it_until_ready(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    await add(
        world,
        HubSpotCall(
            hubspot_id="301",
            hubspot_company_id="102",
            called_at=at(day(11, 1)),
            outcome="Connected",
            note="Another fitout firm is pitching. We spoke to their COO as well.",
        ),
    )
    settings["deal_review_enabled"] = True
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, mia):
        before = await got(client, f"{DEALS}/502")
        started = await client.post(f"{DEALS}/502/review", json={})
        assert started.status_code == 202, started.text
        review_id = started.json()["id"]
        assert started.json()["status"] == "reviewing" and started.json()["review"] is None
        ready = await wait_ready(client, "502", review_id)
        again = await client.post(f"{DEALS}/502/review", json={})  # opened again: free
        page = await got(client, f"{DEALS}/502")
        anew = await client.post(f"{DEALS}/502/review", json={"again": True})
        newer = await wait_ready(client, "502", anew.json()["id"])
    assert (before["review"], before["review_can_start"], before["review_note"]) == (
        None,
        True,
        None,
    )
    assert ready["status"] == "ready" and ready["review"]["this_week"] is not None
    assert (again.status_code, again.json()["id"], again.json()["reused"]) == (200, review_id, True)
    assert page["review"]["id"] == review_id and page["review"]["status"] == "ready"
    assert page["fills"] is None  # its fills weren't previewed yet
    assert anew.status_code == 202 and anew.json()["id"] != review_id
    assert newer["status"] == "ready"
    assert len([call for call in claude.requests if call.step == "deal_review"]) == 2
    rows = await all_rows(world, DealReview)
    assert {row.made_by for row in rows} == {mia.id}
    assert isinstance(world.app.state.deal_review_runner, ReviewRunner)


async def test_a_viewer_reads_a_ready_review_but_never_starts_a_paid_one(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    settings["deal_review_enabled"] = True
    async with signed_in(world, "vic", owner=None, role="viewer", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
        start = await client.post(f"{DEALS}/502/review", json={})
        await add(
            world,
            DealReview(
                hubspot_deal_id="502",
                status="ready",
                review={"this_week": {"text": "Call the COO.", "sources": ["C1"]}},
                finished_at=datetime.now(UTC),
            ),
        )
        later = await got(client, f"{DEALS}/502")
    assert (page["review"], page["review_can_start"]) == (None, False)
    assert page["review_note"] == service.VIEWER_NOTE
    assert (start.status_code, start.json()["code"]) == (403, "viewer_read_only")
    assert later["review"]["status"] == "ready"  # a ready one shows
    assert not claude.requests


async def test_the_switch_and_the_day_cap_stop_a_review_from_starting(
    world: World, settings: dict[str, Any], claude: FakeClaude
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        off = await client.post(f"{DEALS}/502/review", json={})
        settings["deal_review_enabled"] = True
        await add(
            world,
            SearchLog(
                app="companies",
                step="deal_review",
                model="claude-sonnet-5-5",
                cost_usd=Decimal("5.00"),
                answer_ok=True,
                created_at=datetime.now(UTC),
            ),
        )
        capped = await client.post(f"{DEALS}/502/review", json={})
        page = await got(client, f"{DEALS}/502")
    assert (off.status_code, off.json()["code"], off.json()["detail"]) == (
        409,
        "deal_review_off",
        OFF_DETAIL,
    )
    assert (capped.status_code, capped.json()["code"]) == (409, "deal_review_day_cap")
    assert page["review_can_start"] is False
    assert page["review_note"] == day_cap_words(Decimal("5"))
    assert not claude.requests and await all_rows(world, DealReview) == []


async def test_a_review_made_with_research_is_only_for_the_research_tick(
    world: World, settings: dict[str, Any]
) -> None:
    await a_copy(world)
    secret = DealReview(
        hubspot_deal_id="502",
        status="ready",
        review={"this_week": {"text": "Use the new office news.", "sources": ["R1"]}},
        report_used=True,
        finished_at=datetime.now(UTC),
    )
    await add(world, secret)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        page = await got(client, f"{DEALS}/502")
        hidden = await client.get(f"{DEALS}/502/reviews/{secret.id}")
        other = await client.get(f"{DEALS}/501/reviews/{secret.id}")
    async with signed_in(
        world, "rae", owner="o2", features=("companies.deals", "companies.research")
    ) as (client, _):
        shown = await got(client, f"{DEALS}/502")
    assert page["review"] is None
    assert (hidden.status_code, hidden.json()["code"]) == (404, "review_not_found")
    assert (other.status_code, other.json()["code"]) == (404, "review_not_found")
    assert shown["review"]["id"] == str(secret.id)


# --- Who may -------------------------------------------------------------------------------------


async def test_the_tab_is_behind_the_deals_tick(world: World, settings: dict[str, Any]) -> None:
    await a_copy(world)
    paths = [DEALS, f"{DEALS}/owners", f"{DEALS}/502", f"{DEALS}/502/reviews/{uuid.uuid4()}"]
    async with world.browser() as nobody:
        for path in paths:
            assert (await nobody.get(path)).status_code == 401, path
    async with signed_in(
        world, "noah", owner="o2", features=("companies.companies", "companies.call_logs")
    ) as (client, _):
        for answer in [
            *[await client.get(path) for path in paths],
            await client.post(f"{DEALS}/502/review", json={}),
        ]:
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")


async def test_whose_deals_a_person_sees_is_one_check(
    world: World, settings: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """L10 changes one function: here, only my own deals. The list, the picker, a deal's page,
    its review and its fills all follow it."""
    await a_copy(world)
    monkeypatch.setattr(visibility, "may_see_deal", lambda access, owner_id: owner_id == access.me)
    async with signed_in(world, "mia", owner="o1", features=TICK) as (client, _):
        everyone = await got(client, DEALS, owner="everyone")
        lees = await got(client, DEALS, owner="o2")
        owners = await got(client, f"{DEALS}/owners")
        page = await client.get(f"{DEALS}/503")
        start = await client.post(f"{DEALS}/503/review", json={})
        fills = await client.get(f"{DEALS}/503/fills", params={"review_id": str(uuid.uuid4())})
    assert ids(everyone) == ["501", "502"] and ids(lees) == []
    assert [item["owner_id"] for item in owners["owners"]] == ["o1"] and owners["everyone"] == 2
    for answer in (page, start, fills):
        assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_found")
    assert await all_rows(world, HubSpotWrite) == []


async def test_sign_in_off_shows_everyones_deals_for_me() -> None:
    """With sign-in off nobody is signed in, so Me is everyone (the service, with no account)."""
    access = DealAccess.of(None)
    assert (access.me, access.reports, access.reads_only) == (None, True, False)
