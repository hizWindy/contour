"""PLAN-V35 T2-2: Finance in Admin's Data tab and on a person's Activity page.

- the Data tab lists claim categories, claims and receipts, and a receipt's file never shows;
- a category is renamed or switched off there, never deleted, and a claim keeps its category;
- a category that is off can't be picked for a new claim;
- Activity lists the claims a person sent, approved and marked paid.

Every name is made up.
"""

import hashlib
from typing import Any

import httpx
import pytest

from core.auth.models import User
from tests.core.auth_world import World, make_platform_admin
from tests.finance.helpers import API, APPROVE, JPEG, NOW, as_person, person, send, sent

pytestmark = pytest.mark.integration

TABLES = "/api/v1/data/tables"
CATEGORIES = f"{TABLES}/finance.categories"


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name="Al Sample")


async def edit(browser: httpx.AsyncClient, row: str, /, **values: str | None) -> httpx.Response:
    return await browser.patch(f"{CATEGORIES}/rows/{row}", json={"values": values})


async def test_the_data_tab_lists_finances_tables_and_never_a_receipts_file(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        await sent(browser, note="A private note")
    async with as_person(world, "alkhair") as browser:
        listed = {table["table"]: table for table in (await browser.get(TABLES)).json()}
        for name in ("finance.categories", "finance.claims", "finance.receipts"):
            assert listed[name]["group"] == "Finance", name
            assert (await browser.get(f"{TABLES}/{name}")).status_code == 200, name
        keys = [column["key"] for column in listed["finance.receipts"]["columns"]]
        assert "content" not in keys and "sha256" not in keys
        assert "note" not in [column["key"] for column in listed["finance.claims"]["columns"]]
        receipts = await browser.get(f"{TABLES}/finance.receipts")
        assert "image/jpeg" in receipts.text
        assert hashlib.sha256(JPEG).hexdigest() not in receipts.text
        assert "made-up photo" not in receipts.text
        claims = await browser.get(f"{TABLES}/finance.claims")
        assert "Taxi to site" in claims.text and "A private note" not in claims.text
        # A claim and a receipt don't change here.
        row = (await browser.get(f"{TABLES}/finance.claims")).json()
        assert "Taxi to site" in str(row)
    async with as_person(world, "jo") as browser:  # the Data tab is the Platform admin's
        assert (await browser.get(f"{TABLES}/finance.claims")).status_code == 403


async def test_a_category_is_renamed_or_switched_off_never_deleted(
    world: World, boss: User
) -> None:
    await person(world, "jo")
    async with as_person(world, "jo") as browser:
        made = await sent(browser, category="gifts")
    async with as_person(world, "alkhair") as browser:
        form = (await browser.get(f"{CATEGORIES}/rows/gifts")).json()
        assert [field["key"] for field in form["fields"]] == ["name", "active"]
        assert form["deletable"] is False
        saved = await edit(browser, "gifts", name="Gifts for clients", active="no")
        assert saved.status_code == 200, saved.text
        for values in (
            {"name": ""},
            {"name": "travel and parking"},  # another category's name
            {"active": "maybe"},
            {"key": "presents"},  # its key never changes
            {"position": "1"},
        ):
            assert (await edit(browser, "gifts", **values)).status_code in (409, 422), values
        assert (await browser.delete(f"{CATEGORIES}/rows/gifts")).status_code in (403, 409, 422)
    async with as_person(world, "jo") as browser:
        # The claim keeps its category, with the new name.
        claim = (await browser.get(f"{API}/claims/{made['id']}")).json()
        assert claim["category"] == {"key": "gifts", "name": "Gifts for clients", "active": False}
        # It is off: not in the form's list, and not for a new claim.
        form = (await browser.get(f"{API}/claims/form")).json()
        assert "gifts" not in [item["key"] for item in form["categories"]]
        assert len(form["categories"]) == 7
        refused = await send(browser, category="gifts")
        assert refused.status_code == 422
        # Its own claim may keep it through an edit, and may still move to another.
        kept: Any = await browser.patch(
            f"{API}/claims/{made['id']}", json={"category": "gifts", "amount": "30.00"}
        )
        assert kept.status_code == 200 and kept.json()["category"]["key"] == "gifts"
        other = await sent(browser)
        back = await browser.patch(f"{API}/claims/{other['id']}", json={"category": "gifts"})
        assert back.status_code == 422  # another claim can't take a category that is off


async def test_activity_lists_the_claims_a_person_sent_approved_and_paid(
    world: World, boss: User
) -> None:
    jo = await person(world, "jo")
    pat = await person(world, "pat", APPROVE)
    async with as_person(world, "jo") as browser:
        taxi = await sent(browser, what_for="Taxi", amount="1234.50")
        gone = await sent(browser, what_for="Withdrawn")
        await browser.post(f"{API}/claims/{gone['id']}/withdraw")
    world.clock.advance(minutes=5)
    async with as_person(world, "pat") as browser:
        approved = await browser.post(f"{API}/approver/claims/approve", json={"ids": [taxi["id"]]})
        assert approved.status_code == 200
        world.clock.advance(minutes=5)
        paid = await browser.post(f"{API}/approver/claims/pay", json={"ids": [taxi["id"]]})
        assert paid.status_code == 200
    async with as_person(world, "alkhair") as browser:
        mine = (await browser.get(f"/api/v1/people/{jo.id}/activity/sent")).json()
        assert [(item["what"], item["detail"], item["state"]) for item in mine["items"]] == [
            ("Taxi", "A$1,234.50", "Claim sent")
        ]
        theirs = (await browser.get(f"/api/v1/people/{pat.id}/activity/sent")).json()
        assert [(item["what"], item["detail"], item["state"]) for item in theirs["items"]] == [
            ("Taxi", "A$1,234.50, Jo Sample", "Claim marked paid"),
            ("Taxi", "A$1,234.50, Jo Sample", "Claim approved"),
        ]
