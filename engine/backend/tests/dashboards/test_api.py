"""PLAN-V30 T3-1, T4-1, T4-2 and T4-3: the Dashboards' routes on the real app and the test
database.

- each tick shows only its module, no tick sees none (and gets the project's 403 in its own
  words), Overview first, then BD pipeline, then Sales pipeline;
- the star is kept for each person, a Viewer may star, sign-in off can't keep one;
- every route has its access guard, 404 for a module that isn't built, 409 for Just me without a
  HubSpot user;
- the BD pipeline counted from our HubSpot copy and the projects' own tables through core's hook:
  a call Contour sent counted once, a meeting's notes not a call, the Lead Finder's lead a new
  lead, the pre-read's draft on its row;
- the 5-minute memory, and a changed target shown at once;
- the Sales pipeline counted from our deals copy: the Sales and Whales Pipelines only, HubSpot's
  own closed flag for open, the company's last contact for quiet, Just me, and the buttons;
- the Overview: only the modules a person may see, Needs you today, and nothing to show with its
  tick alone; Core Signal's newest big move a person may see, by scope and ticks (choice 15);
- a won deal with no close date and no stage day, read and said in the notices.

Every name is made up.
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from apps.companies.tables import CallNote, MeetingForm
from apps.dashboards import gather, store
from core.auth import admin
from core.auth.models import User
from core.config import Settings
from core.coresignal.changes import ChangeCompany, save_change
from core.coresignal.moves import Move
from core.hubspot.models import (
    HubSpotCall,
    HubSpotCompany,
    HubSpotDeal,
    HubSpotDealStage,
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
                body["detail"] == f"You don't have access to Reporting. Ask {BOSS} to turn it on."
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


async def test_two_ticks_show_two_modules_overview_first_and_one_not_built_is_a_404(
    world: World, boss: User
) -> None:
    await person(world, "seller", ["dashboards.sales", "dashboards.overview"])
    async with as_person(world, "seller") as browser:
        body = (await browser.get(API)).json()
        assert [module["key"] for module in body["modules"]] == ["overview", "sales"]
        assert body["opens"] == "overview"
        for module in ("overview", "sales"):
            assert (await browser.get(f"{API}/{module}")).status_code == 200, module
        # Not a module's key, or built but hidden without its tick (Ops and Card coding,
        # PLAN-V35 T4-4 and T3-5).
        for module in ("finance", "ops", "card_coding"):
            gone = await browser.get(f"{API}/{module}")
            assert gone.status_code == 404, module
            assert gone.json()["code"] == "dashboard_not_found"
        claims = await browser.get(f"{API}/claims")  # built (PLAN-V35 T2-5), not this tick
        assert claims.status_code == 403
        assert claims.json()["code"] == "feature_not_allowed"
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
        # Six since PLAN-V35: Claims (T2-5), Card coding (T3-5) and Ops (T4-4) joined. Seven
        # since PLAN-V38 T7-1: the Strategy meeting.
        assert [module["key"] for module in body["modules"]] == [
            "overview",
            "bd",
            "sales",
            "claims",
            "card_coding",
            "ops",
            "strategy",
        ]
        assert body["opens"] == "overview"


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
        refused = await browser.put(f"{API}/star", json={"module": "sales"})  # not my tick
        assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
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
        assert [module["key"] for module in body["modules"]] == [
            "overview",
            "bd",
            "sales",
            "claims",
            "card_coding",
            "ops",
            "strategy",
        ]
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


async def test_the_bd_facts_read_calls_180_days_back_for_days_to_first_meeting(
    world: World,
) -> None:
    """PLAN-V31 choice 30: a first meeting 90 days ago needs its lead's first call up to 90 days
    before it. A company named by an old call only isn't read: nothing else needs it."""
    await add(
        world,
        HubSpotCompany(hubspot_id="305", name="Faraway Foods", source="api"),
        HubSpotCall(hubspot_id="k8", hubspot_company_id="305", owner_id="o1", called_at=days(-170)),
        HubSpotCall(hubspot_id="k9", hubspot_company_id="305", owner_id="o1", called_at=days(-190)),
    )
    async with world.factory() as db:
        found = await gather.bd_facts(db, [], Settings(_env_file=None), NOW)
    assert [call.key for call in found.calls] == ["hubspot:k8"]
    assert "305" not in found.companies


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


async def test_my_own_bar_is_marked_and_each_bar_lists_its_first_meetings(
    world: World, boss: User
) -> None:
    await a_bd_week(world)
    async with as_person(world, "josample") as browser:  # Jo's account is linked to Jo
        mine = (await browser.get(f"{API}/bd")).json()
    async with as_person(world, "alkhair") as browser:  # not linked: no bar is anyone's
        theirs = (await browser.get(f"{API}/bd")).json()
    jo, sam = mine["charts"][1]["bars"]
    assert [(bar["label"], bar["you"]) for bar in (jo, sam)] == [
        ("Jo Sample", True),
        ("Sam Sample", False),
    ]
    assert not any(bar["you"] for bar in theirs["charts"][1]["bars"])
    # Jo met Northwind yesterday, with no deal yet; Sam's first meeting is still to come.
    assert (jo["rows_total"], [row["key"] for row in jo["rows"]]) == (1, ["open_deal:301"])
    assert jo["rows"][0]["line"] == "Met yesterday. No deal yet."
    assert (sam["rows"], sam["rows_total"]) == ([], 0)
    assert "owner_id" not in mine["charts"][1]  # the mark is all the page gets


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


# --- The Sales pipeline from our deals copy (T4-2) -------------------------------------------

SALES_PIPELINE, WHALES, LEADS = "default", "68405822", "leads"
STAGES = (  # (pipeline id, label, stage id, label, closed, order)
    (SALES_PIPELINE, "Sales Pipeline", "qualified", "Qualified Deal", False, 3),
    (SALES_PIPELINE, "Sales Pipeline", "proposal50", "Proposal Submitted - 50%", False, 8),
    (SALES_PIPELINE, "Sales Pipeline", "closedwon", "Ordered - Contract Signed", True, 12),
    (SALES_PIPELINE, "Sales Pipeline", "closedlost", "Closed lost", True, 13),
    (SALES_PIPELINE, "Sales Pipeline", "onhold", "On Hold", False, 15),
    (WHALES, "Whales Pipeline", "whaleproposal", "Proposal Submitted 50%", False, 5),
    (WHALES, "Whales Pipeline", "whalewon", "Contract Signed - transfer to main pipeline", True, 8),
    (LEADS, "Leads", "lead", "Lead", False, 0),
)
LABELS = {(pipeline, stage): (pipe, label) for pipeline, pipe, stage, label, _, _ in STAGES}


def deal_row(deal_id: str, company: str, owner: str, pipeline: str, stage: str, **more: Any) -> Any:
    pipe, label = LABELS[(pipeline, stage)]
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id=company,
        name=f"Sample deal {deal_id}",
        pipeline=pipe,
        pipeline_id=pipeline,
        stage=label,
        stage_id=stage,
        owner_id=owner,
        source="api",
        **more,
    )


async def a_sales_quarter(world: World, *, owners: bool = True) -> None:
    """Kim (o3) and Lee (o4) sell. Won this quarter: $400k and a whale's $200k; one lost; four
    open in the Sales and Whales Pipelines; one in the Leads pipeline (not Sales'); one our
    copy has from an export, its stage unknown."""
    day = NOW.date()
    contacts: list[dict[str, Any]] = [  # each company's last contact, by its place
        {},
        {},
        {},
        # The deal's own last contact is a month old, but the company was in touch 4 days ago:
        # not quiet (Today's rule).
        {"last_activity": NOW - timedelta(days=4)},
        {"last_contacted": day - timedelta(days=7)},
        {},  # never contacted
        {},
        {},
        {"last_contacted": day - timedelta(days=2)},
    ]
    if owners:
        await add(world, HubSpotOwner(owner_id="o3", name="Kim Sample"))
    await add(
        world,
        HubSpotOwner(owner_id="o4", name="Lee Sample"),
        *(
            HubSpotDealStage(
                pipeline_id=pipeline, stage_id=stage, pipeline=pipe, label=label,
                display_order=order, closed=closed,
            )
            for pipeline, pipe, stage, label, closed, order in STAGES
        ),
        *(
            HubSpotCompany(hubspot_id=f"5{n}", name=f"Sample Client {n}", source="api", **more)
            for n, more in enumerate(contacts)
        ),
    )  # fmt: skip
    await add(
        world,
        deal_row("d1", "50", "o3", SALES_PIPELINE, "closedwon", amount_aud=400_000,
                 close_date=date(2026, 10, 20)),
        deal_row("d2", "51", "o4", WHALES, "whalewon", amount_aud=200_000,
                 close_date=date(2026, 11, 30)),
        deal_row("d3", "52", "o3", SALES_PIPELINE, "closedlost", amount_aud=100_000,
                 close_date=date(2026, 11, 5)),
        deal_row("d4", "53", "o3", SALES_PIPELINE, "proposal50", amount_aud=500_000,
                 close_date=date(2026, 12, 15), last_contacted=date(2026, 11, 1)),
        deal_row("d5", "54", "o4", SALES_PIPELINE, "qualified", amount_aud=300_000,
                 close_date=date(2026, 11, 20)),
        deal_row("d6", "55", "o4", SALES_PIPELINE, "onhold", amount_aud=400_000,
                 close_date=date(2026, 12, 31)),
        deal_row("d7", "56", "o3", LEADS, "lead", amount_aud=50_000),
        HubSpotDeal(  # an export's row: its stage our copy doesn't know
            hubspot_deal_id="d8", hubspot_company_id="57", name="Sample deal d8",
            pipeline="Sales Pipeline", stage="Qualified Deal", amount_aud=90_000,
            close_date=date(2026, 12, 10), owner_id="o3", source="export",
        ),
        deal_row("d9", "58", "o3", WHALES, "whaleproposal", amount_aud=1_000_000,
                 close_date=date(2027, 3, 1)),
    )  # fmt: skip


async def test_the_sales_pipeline_counts_from_our_deals_copy(world: World, boss: User) -> None:
    await a_sales_quarter(world)
    async with as_person(world, "alkhair") as browser:
        answer = await browser.get(f"{API}/sales")
    assert answer.status_code == 200, answer.text
    body = answer.json()
    won, cover, rate, quiet = (kpi(body, key) for key in KEYS)
    assert (won["value"], won["pace"], won["status"]) == ("600000.00", "1010869.57", "behind")
    # Due by 31 Dec: d4 $500k x 50% and d5 $300k x 20% (late, still due); d6 is on hold; d9 is
    # due in March. $310k against $900k left.
    assert (cover["value"], cover["value_text"], cover["status"]) == ("0.34", "0.3x", "behind")
    assert (rate["value"], rate["status"]) == ("66.7", None)  # 2 of 3: too few to judge
    assert (quiet["value"], quiet["status"]) == ("1", "needs_you")  # d6, never contacted
    assert body["answer"]["line"] == (
        "Not yet. A$600K won of A$1.5M this quarter. Forecast A$910K by 31 Dec. 1 deal has gone "
        "quiet."
    )
    pace, stages = body["charts"]
    assert (pace["kind"], pace["forecast"], pace["days_gone"]) == ("pace", "910000.00", 62)
    assert [row["deal_id"] for row in pace["rows"]] == ["d2", "d1"]
    assert stages["kind"] == "stages"
    assert [(bar["key"], bar["deals"], bar["value"]) for bar in stages["bars"]] == [
        ("early", 1, "300000.00"),  # d5; not d8 (stage unknown), not d7 (the Leads pipeline)
        ("proposal", 2, "1500000.00"),  # d4 and the whale d9
        ("negotiation", 0, "0"),
        ("on_hold", 1, "400000.00"),
    ]
    assert [row["key"] for row in body["do_next"]] == [
        "late_deal:d5",
        "quiet_deal:d6",
        "won_deal:d2",
    ]
    late = body["do_next"][0]
    assert late["deal"]["hubspot_deal_id"] == "d5"
    assert late["company"]["name"] == "Sample Client 4"
    assert [item["action"] for item in late["actions"]] == ["move_date", "draft_nudge"]
    assert body["notices"] == [
        "1 deal is at a stage our HubSpot copy doesn't know, so they don't count as open. A full "
        "HubSpot sync fills them in."
    ]


KEYS = ("won_quarter", "pipeline_cover", "win_rate", "quiet_deals")


async def test_just_me_on_sales_counts_my_own_deals_with_no_team_target(
    world: World, boss: User
) -> None:
    await a_sales_quarter(world)
    await person(world, "kimsample", ["dashboards.sales", "companies.deals"], owner="o3")
    async with as_person(world, "kimsample") as browser:
        mine = (await browser.get(f"{API}/sales", params={"scope": "me"})).json()
    won, cover, _, quiet = (kpi(mine, key) for key in KEYS)
    assert (won["value"], won["target_line"], won["status"]) == ("400000.00", None, None)
    assert cover["value_text"] == "No target"
    assert quiet["value"] == "0"  # d4: the company was in touch 4 days ago
    assert mine["answer"]["line"] == (
        "A$400K won this quarter. Forecast A$650K by 31 Dec."  # $400k + d4's $250k
    )


async def test_a_sales_rows_buttons_follow_the_persons_ticks(world: World, boss: User) -> None:
    await a_sales_quarter(world)
    await person(world, "dealer", ["dashboards.sales", "companies.deals"])
    async with as_person(world, "dealer") as browser:
        body = (await browser.get(f"{API}/sales")).json()
    every = {item["action"] for row in body["do_next"] for item in row["actions"]}
    assert every == {"move_date"}  # the Deals tick opens the deal; no Assistant tick to draft


# --- The Overview (T4-3) --------------------------------------------------------------------


async def test_the_overview_shows_each_module_i_may_see_and_needs_you_today(
    world: World, boss: User
) -> None:
    await a_bd_week(world)
    await a_sales_quarter(world, owners=False)
    async with as_person(world, "alkhair") as browser:
        listed = (await browser.get(API)).json()
        body = (await browser.get(f"{API}/overview")).json()
    assert [(module["key"], module["status"]) for module in listed["modules"]] == [
        ("overview", "behind"),
        ("bd", "behind"),
        ("sales", "behind"),
        ("claims", None),  # PLAN-V35 T2-5: no claim paid yet, so no status
        ("card_coding", None),  # no card statement loaded yet (PLAN-V35 T3-5)
        ("ops", None),  # no jobs yet: nothing to judge (PLAN-V35 T4-4)
        ("strategy", None),  # no meeting yet: nothing to judge (PLAN-V38 T7-1)
    ]
    # PLAN-V31 T3-2: each module's headline for Home; the Overview's is BD's, looked at first.
    assert [
        (module["headline_name"], module["headline_value"]) for module in listed["modules"]
    ] == [
        ("First meetings booked", "1"),
        ("First meetings booked", "1"),
        ("Won this quarter", body["kpis"][1]["value_text"]),
        ("Days to repay", "None yet"),
        ("Lines left to code", "No statement"),
        ("Jobs on time", "No open jobs"),
        ("This quarter, BD and CR", "A$0"),
    ]
    # Both are Behind with 3 KPIs amber: the menu's order breaks the tie. Those with no status
    # come last, in the menu's order.
    assert [(card["module"], card["key"]) for card in body["kpis"]] == [
        ("bd", "first_meetings"),
        ("sales", "won_quarter"),
        ("claims", "days_to_repay"),  # no status: it comes last
        ("card_coding", "lines_to_code"),
        ("ops", "jobs_on_time"),
        ("strategy", "quarter_total"),
    ]
    assert body["kpis"][2]["why"] == "No claim was paid in the last 30 days. No claim is waiting."
    assert body["kpis"][1]["why"] == (
        "Not yet. A$600K won of A$1.5M this quarter. Forecast A$910K by 31 Dec. 1 deal has gone "
        "quiet."
    )
    assert body["answer"]["line"] == (
        "Not yet. Look first at BD pipeline: 1 of 8 first meetings booked. Leads stall before "
        "the pre-read. Sales pipeline: Not yet."
    )
    assert [(row["module"], row["key"]) for row in body["do_next"]] == [
        ("bd", "bd:pre_read:302"),
        ("sales", "sales:late_deal:d5"),
    ]
    assert (body["charts"], body["amber"]) == ([], 2)


async def test_the_overview_shows_only_my_modules_and_nothing_with_its_tick_alone(
    world: World, boss: User
) -> None:
    await a_sales_quarter(world)
    await person(world, "seller", ["dashboards.overview", "dashboards.sales"])
    await person(world, "lookonly", ["dashboards.overview"])
    async with as_person(world, "seller") as browser:
        mine = (await browser.get(f"{API}/overview")).json()
    assert [card["module"] for card in mine["kpis"]] == ["sales"]
    assert [row["module"] for row in mine["do_next"]] == ["sales"]
    async with as_person(world, "lookonly") as browser:
        listed = (await browser.get(API)).json()
        alone = (await browser.get(f"{API}/overview")).json()
    assert [module["key"] for module in listed["modules"]] == ["overview"]
    assert (alone["kpis"], alone["do_next"]) == ([], [])
    assert alone["answer"]["line"].startswith("Nothing to show yet.")
    assert world.app.state.dashboard_cache.builds == 3  # Sales once, two Overviews


# --- A won deal in no quarter (our copy has no close date, and no stage day) ------------------

UNKNOWN_D8 = (
    "1 deal is at a stage our HubSpot copy doesn't know, so they don't count as open. A full "
    "HubSpot sync fills them in."
)
UNDATED = (
    "1 won deal has no close date in HubSpot, so it isn't counted in any quarter. Add its close "
    "date in HubSpot."
)


async def test_a_won_deal_with_no_day_is_read_and_said_in_the_notices(
    world: World, boss: User
) -> None:
    """d10 was won (Lee's) with no close date and no day it entered its stage: no quarter counts
    it, so the notices say so, and Just me says so to Lee only. A lost deal with no day (d11)
    isn't read: it counts nowhere, as before."""
    await a_sales_quarter(world)
    await add(
        world,
        HubSpotCompany(hubspot_id="59", name="Sample Client 9", source="api"),
        deal_row("d10", "59", "o4", SALES_PIPELINE, "closedwon", amount_aud=70_000),
        deal_row("d11", "59", "o4", SALES_PIPELINE, "closedlost", amount_aud=20_000),
    )
    async with world.factory() as db:
        found = {deal.id: deal for deal in await store.sales_deals(db, date(2026, 6, 1))}
    assert (found["d10"].bucket, found["d10"].closed_on) == ("won", None)
    assert "d11" not in found
    await person(world, "kimsample", ["dashboards.sales"], owner="o3")
    await person(world, "leesample", ["dashboards.sales"], owner="o4")
    async with as_person(world, "alkhair") as browser:
        team = (await browser.get(f"{API}/sales")).json()
    assert team["notices"] == [UNKNOWN_D8, UNDATED]
    assert kpi(team, "won_quarter")["value"] == "600000.00"  # d10 isn't in this quarter
    async with as_person(world, "kimsample") as browser:
        kims = (await browser.get(f"{API}/sales", params={"scope": "me"})).json()
    assert kims["notices"] == [UNKNOWN_D8]  # d8 is Kim's; d10 is Lee's
    async with as_person(world, "leesample") as browser:
        lees = (await browser.get(f"{API}/sales", params={"scope": "me"})).json()
    assert lees["notices"] == [UNDATED]


# --- The Overview's big move from Core Signal (choice 15) -----------------------------------

LEAD_LINK = "/leads/3f2b9c1d-0000-4000-8000-000000000000"


async def some_big_moves(world: World) -> int:
    """Three saved moves: a new COO at Sample Client 3 (Kim's open deal d4) 3 days ago, a jump at
    a lead the Lead Finder found (not in HubSpot) a day ago, and one at Lee's own company 40
    days ago (too old to show). Returns the COO's change id."""
    jump = Move(
        kind="headcount_jump",
        words="Jump on this now: staff up 18% since 2 Nov (229 to 270)",
        on=(NOW - timedelta(days=1)).date(),
        before=229,
        after=270,
        change_pct=17.9,
        scope="all",
    )
    await add(
        world, HubSpotCompany(hubspot_id="59", name="Sample Client 9", owner_id="o4", source="api")
    )
    async with world.factory() as db:
        coo = await save_change(
            db,
            source="tracking",
            at=NOW - timedelta(days=3),
            company=ChangeCompany(domain="client3.example", hubspot_id="53", name="Old name"),
            moves=[
                Move(
                    kind="new_leader",
                    words="Jump on this now: a new COO",
                    on=(NOW - timedelta(days=20)).date(),
                    role="COO",
                    title="Chief Operating Officer",
                )
            ],
        )
        await save_change(
            db,
            source="tracking",
            at=NOW - timedelta(days=1),
            company=ChangeCompany(
                domain="scaling.example",
                app="lead_finder",
                name="Sample Scaling Pty Ltd",
                link=LEAD_LINK,
            ),
            moves=[jump],
        )
        await save_change(
            db,
            source="tracking",
            at=NOW - timedelta(days=40),
            company=ChangeCompany(
                domain="client9.example", hubspot_id="59", name="Sample Client 9"
            ),
            moves=[jump],
        )
        await db.commit()
    assert coo is not None
    return coo.id


def big_move_of(body: dict[str, Any]) -> dict[str, Any] | None:
    found = [row for row in body["do_next"] if row["kind"] == "big_move"]
    assert len(found) <= 1  # one item at most: the newest
    return found[0] if found else None


async def test_the_overview_shows_the_newest_big_move_each_person_may_see(
    world: World, boss: User
) -> None:
    await a_sales_quarter(world)
    coo = await some_big_moves(world)
    sales_tick = ["dashboards.overview", "dashboards.sales"]
    await person(world, "seller", sales_tick)
    await person(world, "finder", [*sales_tick, "lead_finder.results"])
    await person(world, "kimsample", [*sales_tick, "companies.call_prep"], owner="o3")
    await person(world, "leesample", [*sales_tick, "lead_finder.results"], owner="o4")
    await person(world, "watcher", [*sales_tick, "companies.call_prep"], role="viewer")

    async def overview(login: str, scope: str = "team") -> dict[str, Any]:
        async with as_person(world, login) as browser:
            answer = await browser.get(f"{API}/overview", params={"scope": scope})
        assert answer.status_code == 200, answer.text
        body: dict[str, Any] = answer.json()
        return body

    # Whole team, no Lead Finder tick: every HubSpot company's, so the COO (the lead's is newer).
    seller = await overview("seller")
    move = big_move_of(seller)
    assert move is not None
    assert seller["do_next"][-1] == move  # after each module's most urgent row
    assert (move["key"], move["module"], move["owner"]) == (f"big_move:{coo}", None, None)
    assert move["company"] == {
        "hubspot_id": "53",
        "name": "Sample Client 3",  # our HubSpot copy's name, not the one saved with the move
        "hubspot_url": None,
        "link": None,
    }
    assert move["line"] == "Jump on this now: a new COO. Found by Core Signal on 29 Nov."
    assert move["actions"] == []  # no Call prep tick
    assert [row["module"] for row in seller["do_next"][:-1]] == ["sales"]
    # With the Lead Finder's tick: the lead's, the newest, which opens its own page.
    lead = big_move_of(await overview("finder"))
    assert lead is not None
    assert (lead["company"]["hubspot_id"], lead["company"]["name"], lead["company"]["link"]) == (
        "",
        "Sample Scaling Pty Ltd",
        LEAD_LINK,
    )
    assert lead["actions"] == []
    # Just me: Kim has an open deal at Sample Client 3, so its COO, with Call now.
    kims = big_move_of(await overview("kimsample", "me"))
    assert kims is not None
    assert (kims["key"], [item["action"] for item in kims["actions"]]) == (
        f"big_move:{coo}",
        ["call_now"],
    )
    # Lee: their own company's move is 40 days old, but the lead is a project's, as in Today.
    lees = big_move_of(await overview("leesample", "me"))
    assert lees is not None and lees["company"]["link"] == LEAD_LINK
    # A Viewer sees it, with no button: Call now starts a prep.
    watched = big_move_of(await overview("watcher"))
    assert watched is not None and watched["actions"] == []
    # Kept 5 minutes: Sales for the team, Kim and Lee (3), and an Overview for each scope, owner
    # and set of projects (4: the watcher's is the seller's, its buttons taken off after).
    assert world.app.state.dashboard_cache.builds == 7


async def test_with_no_big_move_in_31_days_the_overview_lists_none(
    world: World, boss: User
) -> None:
    await a_sales_quarter(world)
    async with world.factory() as db:
        await save_change(
            db,
            source="tracking",
            at=NOW - timedelta(days=32),
            company=ChangeCompany(
                domain="client3.example", hubspot_id="53", name="Sample Client 3"
            ),
            moves=[
                Move(kind="new_office", words="Jump on this now: a new office in Perth", on=None)
            ],
        )
        await db.commit()
    async with as_person(world, "alkhair") as browser:
        body = (await browser.get(f"{API}/overview")).json()
    assert big_move_of(body) is None
    assert body["notices"] == []
