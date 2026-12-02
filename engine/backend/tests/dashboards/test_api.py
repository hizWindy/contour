"""PLAN-V30 T3-1 and T4-1: the Dashboards' routes on the real app and the test database.

- each tick shows only its module, no tick sees none (and gets the project's 403 in its own
  words), Overview first is in test_service.py (only BD pipeline is built);
- the star is kept for each person, a Viewer may star, sign-in off can't keep one;
- every route has its access guard, 404 for a module that isn't built, 409 for Just me without a
  HubSpot user;
- the BD pipeline counted from our HubSpot copy and the projects' own tables through core's hook:
  a call Contour sent counted once, a meeting's notes not a call, the Lead Finder's lead a new
  lead, the pre-read's draft on its row;
- the 5-minute memory, and a changed target shown at once.

Every name is made up.
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from apps.companies.tables import CallNote, MeetingForm
from core.auth import admin
from core.auth.models import User
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotDeal,
    HubSpotMeeting,
    HubSpotOwner,
    HubSpotOwnerTeam,
    HubSpotWrite,
)
from core.prefs.models import Setting, UserPref
from tests.core.auth_world import FAST, GOOD, World, make_platform_admin, sign_in
from tests.dashboards.samples import NOW
from tests.lead_finder.factories import make_lead

pytestmark = pytest.mark.integration

API = "/api/v1/dashboards"
BOSS = "Al-khair Pama"  # the Platform admin a refusal names


async def person(
    world: World,
    login: str,
    features: list[str],
    *,
    role: str = "staff",
    owner: str | None = None,
) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=login.title(),
            role=role,
            features=features,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
            hubspot_owner_id=owner,
        )


@asynccontextmanager
async def as_person(world: World, login: str) -> AsyncIterator[httpx.AsyncClient]:
    async with world.browser() as browser:
        assert (await sign_in(browser, login=login)).status_code == 200
        yield browser


async def add(world: World, *rows: object) -> None:
    async with world.factory() as db:
        db.add_all(rows)
        await db.commit()


@pytest.fixture
async def boss(world: World) -> User:
    world.clock.now = NOW
    return await make_platform_admin(world, name=BOSS)


# --- Who sees what -----------------------------------------------------------------------------


async def test_without_any_dashboards_tick_every_route_is_refused_in_plain_words(
    world: World, boss: User
) -> None:
    await person(world, "pat", ["companies.companies", "companies.call_logs"])
    async with as_person(world, "pat") as browser:
        for answer in (
            await browser.get(API),
            await browser.get(f"{API}/bd"),
            await browser.put(f"{API}/star", json={"module": "bd"}),
        ):
            assert answer.status_code == 403, answer.text
            body = answer.json()
            assert body["code"] == "feature_not_allowed"
            assert (
                body["detail"] == f"You don't have access to Dashboards. Ask {BOSS} to turn it on."
            )


async def test_the_bd_tick_shows_bd_pipeline_only(world: World, boss: User) -> None:
    await person(world, "rep", ["dashboards.bd"])
    async with as_person(world, "rep") as browser:
        listed = await browser.get(API)
        assert listed.status_code == 200, listed.text
        body = listed.json()
        assert [module["key"] for module in body["modules"]] == ["bd"]
        (module,) = body["modules"]
        assert module["title"] == "BD pipeline"
        assert (
            module["question"] == "Are we booking enough first meetings, and where do leads stall?"
        )
        assert (body["opens"], body["star"], body["can_star"], body["scope"]) == (
            "bd",
            None,
            True,
            "team",
        )
        assert body["just_me"] is False
        assert body["just_me_note"].startswith("Your account isn't linked to a HubSpot user yet")
        one = await browser.get(f"{API}/bd")
        assert one.status_code == 200, one.text
        assert (one.json()["key"], one.json()["scope"]) == ("bd", "team")


async def test_a_module_not_built_yet_shows_nothing_and_is_a_404(world: World, boss: User) -> None:
    await person(world, "seller", ["dashboards.sales", "dashboards.overview"])
    async with as_person(world, "seller") as browser:
        body = (await browser.get(API)).json()
        assert (body["modules"], body["opens"]) == ([], None)
        for module in ("sales", "overview", "finance", "ops"):
            gone = await browser.get(f"{API}/{module}")
            assert gone.status_code == 404, module
            assert gone.json()["code"] == "dashboard_not_found"
        bd = await browser.get(f"{API}/bd")  # built, but not this person's tick
        assert bd.status_code == 403
        assert (
            bd.json()["detail"]
            == f"You don't have access to BD pipeline. Ask {BOSS} to turn it on."
        )
        assert (await browser.get(f"{API}/b%20d")).status_code == 422


async def test_an_admin_sees_every_built_module(world: World, boss: User) -> None:
    async with as_person(world, "alkhair") as browser:
        body = (await browser.get(API)).json()
        assert [module["key"] for module in body["modules"]] == ["bd"]


# --- The star --------------------------------------------------------------------------------


async def test_the_star_is_kept_for_each_person(world: World, boss: User) -> None:
    rep = await person(world, "rep", ["dashboards.bd"])
    await person(world, "other", ["dashboards.bd"])
    async with as_person(world, "rep") as browser:
        starred = await browser.put(f"{API}/star", json={"module": "bd"})
        assert starred.status_code == 200, starred.text
        assert starred.json() == {"star": "bd", "opens": "bd"}
        body = (await browser.get(API)).json()
        assert (body["star"], body["opens"], body["modules"][0]["starred"]) == ("bd", "bd", True)
    async with world.factory() as db:
        kept = (await db.scalars(select(UserPref))).all()
        assert [(row.user_id, row.key, row.value) for row in kept] == [
            (rep.id, "dashboards.star", "bd")
        ]
    async with as_person(world, "other") as browser:  # someone else's star isn't mine
        assert (await browser.get(API)).json()["star"] is None
    async with as_person(world, "rep") as browser:
        cleared = await browser.put(f"{API}/star", json={"module": None})
        assert cleared.json() == {"star": None, "opens": "bd"}
        assert (await browser.get(API)).json()["star"] is None
        assert (await browser.put(f"{API}/star", json={"module": "sales"})).status_code == 404
        assert (await browser.put(f"{API}/star", json={"module": "finance"})).status_code == 422


async def test_a_viewer_may_star_but_not_a_module_without_its_tick(
    world: World, boss: User
) -> None:
    await person(world, "vic", ["dashboards.bd"], role="viewer")
    async with as_person(world, "vic") as browser:
        assert (await browser.put(f"{API}/star", json={"module": "bd"})).status_code == 200
    await person(world, "seller", ["dashboards.sales"])
    async with as_person(world, "seller") as browser:
        refused = await browser.put(f"{API}/star", json={"module": "bd"})
        assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")


async def test_with_sign_in_off_every_module_shows_and_no_star_is_kept(world: World) -> None:
    world.clock.now = NOW
    world.settings(auth_required=False)
    async with world.browser() as browser:
        body = (await browser.get(API)).json()
        assert [module["key"] for module in body["modules"]] == ["bd"]
        assert (body["can_star"], body["just_me"]) == (False, False)
        assert body["just_me_note"] == (
            "Nobody is signed in, so there are no numbers of your own. Whole team shows everyone's."
        )
        refused = await browser.put(f"{API}/star", json={"module": "bd"})
        assert (refused.status_code, refused.json()["code"]) == (409, "no_account")
        me = await browser.get(f"{API}/bd", params={"scope": "me"})
        assert (me.status_code, me.json()["code"]) == (409, "no_hubspot_link")


async def test_just_me_needs_a_hubspot_user(world: World, boss: User) -> None:
    await person(world, "rep", ["dashboards.bd"])
    async with as_person(world, "rep") as browser:
        refused = await browser.get(f"{API}/bd", params={"scope": "me"})
        assert refused.status_code == 409
        assert refused.json()["code"] == "no_hubspot_link"
        assert f"Ask {BOSS} to link it in People" in refused.json()["detail"]
        assert (await browser.get(API, params={"scope": "me"})).status_code == 409
        assert (await browser.get(f"{API}/bd", params={"scope": "us"})).status_code == 422


# --- The BD pipeline from our copy and the projects' own tables -------------------------------


def days(count: float) -> Any:
    return NOW + timedelta(days=count)


async def a_bd_week(world: World) -> User:
    """Jo and Sam are the BD team ("Sample BD"); Kim sells. Jo's account is linked to Jo."""
    jo = await person(world, "josample", ["dashboards.bd"], owner="o1")
    write_id, notes_write_id = uuid.uuid4(), uuid.uuid4()
    lead = make_lead("Acme Freight", status="sent", hubspot_id="303", hubspot_status="in_hubspot")
    await add(
        world,
        HubSpotOwner(owner_id="o1", name="Jo Sample"),
        HubSpotOwner(owner_id="o2", name="Sam Sample"),
        HubSpotOwner(owner_id="o3", name="Kim Sample"),
        HubSpotOwnerTeam(owner_id="o1", team_id="t1", team_name="Sample BD"),
        HubSpotOwnerTeam(owner_id="o2", team_id="t1", team_name="Sample BD"),
        HubSpotOwnerTeam(owner_id="o3", team_id="t2", team_name="Sample Sales"),
        HubSpotCompany(
            hubspot_id="301",
            name="Northwind",
            owner_id="o1",
            created_in_hubspot=days(-10).date(),
            source="api",
        ),
        HubSpotCompany(
            hubspot_id="302",
            name="Sample Logistics Pty Ltd",
            owner_id="o2",
            created_in_hubspot=days(-20).date(),
            source="api",
        ),
        HubSpotCompany(hubspot_id="303", name="Acme Freight", source="api"),  # nobody owns it
        HubSpotCompany(
            hubspot_id="304",
            name="Old Customer Pty Ltd",
            owner_id="o3",
            created_in_hubspot=days(-900).date(),
            source="api",
        ),
        HubSpotDeal(
            hubspot_deal_id="904",
            hubspot_company_id="304",
            name="Old Customer - Fitout",
            created_in_hubspot=days(-400).date(),
        ),
        HubSpotCall(hubspot_id="k1", hubspot_company_id="302", owner_id="o2", called_at=days(-3)),
        HubSpotCall(hubspot_id="k2", hubspot_company_id="301", owner_id="o1", called_at=days(-1)),
        HubSpotCall(hubspot_id="k3", hubspot_company_id="304", owner_id="o3", called_at=days(-2)),
        HubSpotCall(hubspot_id="k4", hubspot_company_id="301", owner_id="o1", called_at=days(-1)),
        HubSpotMeeting(
            hubspot_id="m1",
            hubspot_company_id="301",
            owner_id="o1",
            title="Intro",
            starts_at=days(-1),
        ),
        HubSpotMeeting(
            hubspot_id="m2",
            hubspot_company_id="302",
            owner_id="o2",
            title="Intro",
            starts_at=days(3),
        ),
        HubSpotWrite(
            id=write_id,
            app="companies",
            subject="call_note:n1",
            status="done",
            plan={},
            result={"steps": [{"step": "call", "status": "done", "hubspot_id": "k2"}]},
        ),
        HubSpotWrite(
            id=notes_write_id,
            app="companies",
            subject="call_note:n3",
            status="done",
            plan={},
            result={"steps": [{"step": "call", "status": "done", "hubspot_id": "k4"}]},
        ),
        lead,
    )
    await add(
        world,
        HubSpotWrite(
            app="lead_finder",
            subject=f"lead:{lead.id}",
            status="done",
            plan={},
            result={},
            hubspot_company_id="303",
            finished_at=days(-4),
        ),
        CallNote(  # sent to HubSpot: it is k2 in our copy
            made_by=jo.id,
            company_key="301",
            company_name="Northwind",
            text="Spoke to the office manager.",
            source="typed",
            called_at=days(-1),
            status="logged",
            write_id=write_id,
        ),
        CallNote(  # in Contour only
            made_by=jo.id,
            company_key="303",
            company_name="Acme Freight",
            text="Left a message.",
            source="mic",
            called_at=days(-3),
            status="to_confirm",
        ),
        CallNote(  # a meeting's notes, sent as k4: not a call made
            made_by=jo.id,
            company_key="301",
            company_name="Northwind",
            text="Jo Sample: the lease ends in 2028.",
            source="transcript",
            meeting_id="m1",
            called_at=days(-1),
            status="logged",
            write_id=notes_write_id,
        ),
        MeetingForm(
            meeting_id="m2",
            company_key="302",
            company_name="Sample Logistics Pty Ltd",
            title="Intro",
            starts_at=days(3),
            status="draft",
        ),
        Setting(key="bd_team_name", value="Sample BD"),
    )
    return jo


def kpi(body: dict[str, Any], key: str) -> dict[str, Any]:
    return next(card for card in body["kpis"] if card["key"] == key)


async def test_the_bd_pipeline_counts_from_our_copy_and_each_projects_records(
    world: World, boss: User
) -> None:
    await a_bd_week(world)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get(f"{API}/bd")
    assert answer.status_code == 200, answer.text
    body = answer.json()
    # k1 (Sam), k2 (Jo's, sent from Contour, so its call log isn't counted again) and Jo's call
    # log on Acme Freight. Not Kim's k3, and not the meeting's notes or their k4.
    assert (kpi(body, "calls_made")["value"], kpi(body, "calls_made")["note"]) == ("3", None)
    first = kpi(body, "first_meetings")
    assert (first["value"], first["target"], first["status"]) == ("1", "8", "behind")
    assert first["note"] == "Plus 1 booked for the weeks ahead."
    assert body["answer"]["line"] == (
        "Not yet. 1 of 8 first meetings booked. Leads stall before the pre-read."
    )
    assert kpi(body, "waiting")["value"] == "1"  # Acme Freight, called 3 days ago
    funnel = body["charts"][0]
    assert [step["count"] for step in funnel["steps"]] == [3, 3, 2, 0, 0]
    assert funnel["biggest_drop"] == "meeting"
    assert funnel["draft_all"] == {"action": "draft_pre_read", "label": "Draft all 1", "count": 1}
    assert [row["key"] for row in body["do_next"]] == [
        "pre_read:302",
        "follow_up:303",
        "open_deal:301",
    ]
    pre_read = body["do_next"][0]
    assert (pre_read["meeting_id"], pre_read["company"]["name"]) == (
        "m2",
        "Sample Logistics Pty Ltd",
    )
    assert pre_read["form_id"] is not None  # its draft
    assert pre_read["line"] == "First meeting on Sat 5 Dec. No pre-read sent."
    reps = body["charts"][1]
    assert [(bar["label"], bar["value"]) for bar in reps["bars"]] == [
        ("Jo Sample", "1"),
        ("Sam Sample", "0"),
    ]
    assert body["notices"] == []


async def test_just_me_counts_my_own_and_buttons_follow_my_ticks(world: World, boss: User) -> None:
    await a_bd_week(world)
    async with as_person(world, "josample") as browser:
        listed = (await browser.get(API, params={"scope": "me"})).json()
        assert (listed["just_me"], listed["scope"], listed["modules"][0]["status"]) == (
            True,
            "me",
            "behind",
        )
        mine = (await browser.get(f"{API}/bd", params={"scope": "me"})).json()
    assert mine["scope"] == "me"
    assert kpi(mine, "calls_made")["value"] == "2"  # k2 and the call log on Acme Freight
    assert kpi(mine, "first_meetings")["target_line"] == "Target 4 a month"
    assert mine["charts"][1]["key"] == "first_meetings_by_week"
    # Jo has the BD tick only: no Contour flow to draft or call from, so only HubSpot's own page.
    every = {item["action"] for row in mine["do_next"] for item in row["actions"]}
    assert every == {"open_deal"}


async def test_a_dashboard_is_counted_once_in_5_minutes_and_a_new_target_shows_at_once(
    world: World, boss: User
) -> None:
    await a_bd_week(world)
    async with as_person(world, "alkhair") as browser:
        first = (await browser.get(f"{API}/bd")).json()
        world.clock.advance(minutes=4)
        again = (await browser.get(f"{API}/bd")).json()
        assert again["counted_at"] == first["counted_at"]
        await add(world, Setting(key="bd_target_first_meetings", value=2))
        changed = (await browser.get(f"{API}/bd")).json()
        assert kpi(changed, "first_meetings")["target_line"] == "Target 4: 2 a rep a month, 2 reps"
        world.clock.advance(minutes=6)
        later = (await browser.get(f"{API}/bd")).json()
        assert later["counted_at"] > changed["counted_at"]
    assert world.app.state.dashboard_cache.builds == 3


async def test_without_the_bd_team_everyone_counts_and_the_dashboard_says_so(
    world: World, boss: User
) -> None:
    await a_bd_week(world)
    async with world.factory() as db:
        row = await db.get(Setting, "bd_team_name")
        assert row is not None
        await db.delete(row)
        await db.commit()
    async with as_person(world, "alkhair") as browser:
        body = (await browser.get(f"{API}/bd")).json()
    assert body["notices"][0].startswith("The BD team isn't set yet")
    assert kpi(body, "calls_made")["value"] == "4"  # Kim's k3 counts now too
