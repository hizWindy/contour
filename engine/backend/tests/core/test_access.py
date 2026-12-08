"""Who may use which project (PLAN-V9 E1): the Lead Finder tick, walked over every Lead Finder
route, the core routes that hold Lead Finder data, and the People tab."""

import re
import uuid
from decimal import Decimal
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select

from core.api.routes import api_routes
from core.auth import admin
from core.auth.models import AuditEntry, User
from core.searches.models import SearchLog
from tests.core.auth_world import (
    FAST,
    GOOD,
    World,
    build_world,
    make_account,
    make_platform_admin,
    me,
    sign_in,
)
from tests.lead_finder.factories import make_run

pytestmark = pytest.mark.integration
LF = "/api/v1/lead-finder"
PEOPLE = "/api/v1/people"


@pytest.fixture
def world(session_factory: Any) -> World:
    return build_world(session_factory)


async def person(
    world: World,
    login: str,
    *,
    role: str = "staff",
    apps: list[str] | None = None,
    features: list[str] | None = None,
) -> User:
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=login.title(),
            role=role,
            apps=apps,
            features=features,
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


def lead_finder_routes(app: FastAPI) -> list[tuple[str, str]]:
    found = [
        (method, route.path)
        for route in api_routes(app)
        if route.path.startswith(LF)
        for method in sorted(route.methods)
    ]
    assert len(found) > 20  # every Lead Finder route, so a new one is walked too
    return found


def filled(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


# Restore from the recycle bin is for an Admin with the tick (PLAN-V34 choice 10)
ADMINS_ONLY = {f"{LF}/leads/delete/restore", f"{LF}/runs/delete/restore"}

CORE_LEAD_FINDER_DATA = [
    ("GET", "/api/v1/runs", None),
    ("GET", "/api/v1/runs?app=lead_finder", None),
    ("GET", "/api/v1/runs/summary", None),
    ("POST", "/api/v1/runs", {"app": "lead_finder", "mode": "discovery", "params": {}}),
    ("POST", "/api/v1/runs/estimate", {"app": "lead_finder", "mode": "discovery", "params": {}}),
    ("GET", "/api/v1/searches", None),
    ("GET", "/api/v1/searches?app=lead_finder", None),
    ("GET", f"/api/v1/searches/totals?run_id={uuid.uuid4()}", None),  # PLAN-V36 T3-3
    ("GET", "/api/v1/memory/search?q=dairy%20company", None),
    ("POST", "/api/v1/memory", {"app": "lead_finder", "kind": "note", "content": "A note."}),
]


async def test_every_lead_finder_route_refuses_a_person_without_the_tick(world: World) -> None:
    await person(world, "sam", apps=[])
    # A stand-in run engine: the check comes before the engine is ever asked for anything.
    world.app.state.run_manager = object()
    async with world.browser() as client:
        assert (await sign_in(client, login="sam")).status_code == 200
        for method, path in lead_finder_routes(world.app):
            answer = await client.request(method, filled(path), json={})
            assert answer.status_code == 403, (method, path, answer.status_code, answer.text)
            assert answer.json()["code"] == "feature_not_allowed"
        for method, path, body in CORE_LEAD_FINDER_DATA:
            answer = await client.request(method, path, json=body)
            assert answer.status_code == 403, (method, path, answer.status_code, answer.text)
        assert (await me(client)).json()["user"]["apps"] == []


async def test_with_the_tick_every_lead_finder_route_is_open(world: World) -> None:
    await person(world, "marcus", apps=["lead_finder"])
    async with world.browser() as client:
        assert (await sign_in(client, login="marcus")).status_code == 200
        for method, path in lead_finder_routes(world.app):
            if path.startswith(f"{LF}/tests") or (method == "PUT" and path == f"{LF}/round"):
                continue  # Admin settings: Platform admin only
            answer = await client.request(method, filled(path), json={})
            if path in ADMINS_ONLY:  # an Admin's Restore from the recycle bin (PLAN-V34)
                assert answer.json()["code"] == "admin_only", (method, path, answer.text)
                continue
            # Get email, Get phone and Save to HubSpot answer 403 while their switch is off
            # (PLAN-V34 T5-3 and T5-4): that is the switch, not the access check.
            switch_off = answer.status_code == 403 and answer.json()["code"] == "contacts_off"
            assert answer.status_code != 403 or switch_off, (method, path, answer.text)
        for path in ("rules", "leads", "leads/facets", "leads/reject-reasons"):
            assert (await client.get(f"{LF}/{path}")).status_code == 200, path
        assert (await client.get("/api/v1/runs?app=lead_finder")).status_code != 403
        assert (await me(client)).json()["user"]["apps"] == ["lead_finder"]


async def test_an_admin_needs_no_tick(world: World) -> None:
    await make_account(world)  # an Admin with no projects listed
    async with world.browser() as client:
        assert (await sign_in(client)).status_code == 200
        assert (await client.get(f"{LF}/rules")).status_code == 200
        assert (await client.get("/api/v1/runs")).status_code != 403


# --- The People tab ------------------------------------------------------------------------------


async def test_an_admin_adds_a_person_with_the_tick_and_they_can_sign_in(world: World) -> None:
    await make_platform_admin(world)
    async with world.browser() as admin_browser:
        await sign_in(admin_browser)
        added = await admin_browser.post(
            PEOPLE,
            json={
                "name": "Marcus Lee",
                "email": "Marcus@Example.test",
                "position": "Sales Rep",
                "role": "staff",
                "features": ["lead_finder.rules", "lead_finder.results"],
                "no_hubspot_user": True,  # PLAN-V23 T3-1: a new person needs a HubSpot choice
            },
        )
        assert added.status_code == 201, added.text
        assert added.headers.get("cache-control") == "no-store"
        body = added.json()
        assert (body["email"], body["role"], body["position"], body["apps"]) == (
            "marcus@example.test",
            "staff",
            "Sales Rep",
            ["lead_finder"],
        )
        assert set(body["features"]) == {"lead_finder.rules", "lead_finder.results"}
        assert "starting_password" in body and len(body["starting_password"]) >= 14
        marcus_password = body["starting_password"]
        listed = (await admin_browser.get(PEOPLE)).json()
        assert [p["email"] for p in listed] == ["al.khair@example.test", "marcus@example.test"]
        assert "starting_password" not in listed[1]

        again = await admin_browser.post(
            PEOPLE,
            json={"name": "Again", "email": "marcus@example.test", "no_hubspot_user": True},
        )
        assert again.status_code == 422 and again.json()["errors"][0]["field"] == "body.email"
        unknown = await admin_browser.post(
            PEOPLE,
            json={"name": "X", "email": "x@example.test", "features": ["nothing"]},
        )
        assert (
            unknown.status_code == 422 and unknown.json()["errors"][0]["field"] == "body.features.0"
        )

    async with world.browser() as marcus:
        assert (
            await sign_in(marcus, login="marcus@example.test", password=marcus_password)
        ).status_code == 200
        assert (await marcus.get(f"{LF}/rules")).status_code == 200
        assert (await marcus.get(PEOPLE)).status_code == 403  # Platform admin only


async def test_taking_the_tick_away_closes_the_lead_finder(world: World) -> None:
    await make_platform_admin(world)
    marcus = await person(world, "marcus", apps=["lead_finder"])
    async with world.browser() as admin_browser, world.browser() as marcus_browser:
        await sign_in(admin_browser)
        await sign_in(marcus_browser, login="marcus")
        assert (await marcus_browser.get(f"{LF}/rules")).status_code == 200

        changed = await admin_browser.patch(f"{PEOPLE}/{marcus.id}", json={"features": []})
        assert changed.status_code == 200 and changed.json()["apps"] == []
        assert (await marcus_browser.get(f"{LF}/rules")).status_code == 403

    async with world.factory() as db:
        entries = list(
            await db.scalars(select(AuditEntry).where(AuditEntry.event == "account_changed"))
        )
    assert len(entries) == 1 and entries[0].details["apps"] == []


async def test_an_admin_cant_lock_themselves_out(world: World) -> None:
    me_admin = await make_platform_admin(world)
    async with world.browser() as client:
        await sign_in(client)
        demote = await client.patch(f"{PEOPLE}/{me_admin.id}", json={"role": "staff"})
        assert demote.status_code == 422
        off = await client.patch(f"{PEOPLE}/{me_admin.id}", json={"active": False})
        assert off.status_code == 422
        missing = await client.patch(f"{PEOPLE}/{uuid.uuid4()}", json={"features": []})
        assert missing.status_code == 404


# --- Two projects (PLAN-V10): a list that names no project ---------------------------------------


async def test_a_list_naming_no_project_shows_the_ones_this_person_may_use(
    world: World, run_manager: Any
) -> None:
    """Since the Companies page came, a Lead Finder account must still see its own runs and
    searches, and not the Companies page's. Someone with no tick still gets a 403."""
    world.app.state.run_manager = run_manager
    run_id = uuid.uuid4()  # both requests under one run id, so its totals show the filter too
    async with world.factory() as db:
        db.add_all(
            [
                make_run(app="lead_finder", cost_usd=Decimal("1.50")),
                SearchLog(
                    app="lead_finder",
                    step="extract",
                    model="m",
                    cost_usd=1,
                    answer_ok=True,
                    run_id=run_id,
                ),
                SearchLog(
                    app="companies",
                    step="prep",
                    model="m",
                    cost_usd=1,
                    answer_ok=True,
                    run_id=run_id,
                ),
            ]
        )
        await db.commit()
    totals = f"/api/v1/searches/totals?run_id={run_id}"
    await person(world, "sam", apps=["lead_finder"])
    await person(world, "mia", apps=["companies"])
    await person(world, "nobody", apps=[])
    async with world.browser() as client:
        assert (await sign_in(client, login="sam")).status_code == 200
        searches = (await client.get("/api/v1/searches")).json()
        assert [item["app"] for item in searches["items"]] == ["lead_finder"]
        steps = (await client.get(totals)).json()["steps"]
        assert [step["step"] for step in steps] == ["extract"]
        assert (await client.get("/api/v1/runs")).json()["total"] == 1
        summary = (await client.get("/api/v1/runs/summary?since=2000-01-01")).json()
        assert Decimal(summary["total_cost_usd"]) == Decimal("1.5")
    async with world.browser() as client:
        assert (await sign_in(client, login="mia")).status_code == 200
        searches = (await client.get("/api/v1/searches")).json()
        assert [item["app"] for item in searches["items"]] == ["companies"]
        assert [step["step"] for step in (await client.get(totals)).json()["steps"]] == ["prep"]
        assert (await client.get("/api/v1/runs")).json()["total"] == 0
    async with world.browser() as client:
        assert (await sign_in(client, login="nobody")).status_code == 200
        for path in ("/api/v1/searches", totals, "/api/v1/runs", "/api/v1/runs/summary"):
            assert (await client.get(path)).status_code == 403, path
