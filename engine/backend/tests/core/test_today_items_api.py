"""My Today items, for anyone signed in (PLAN-V35 T1-4, choice 7): `GET /api/v1/today/items`, with
made-up projects in place of Finance and Ops (theirs come with their lanes).

Today needs the Call logs or the Meetings tick, so a Finance approver or an Ops project manager
with neither would never see what their project adds. This route is how Home's "Needs you today"
gets it for them:

- a Staff user with no ticks at all gets a project's items, in Today's order, though Today itself
  refuses them: `test_a_staff_user_with_no_ticks_gets_a_projects_items`;
- each person gets only their own: the reader is told who asks, an item that names a tick shows
  only with it, and a Viewer may read: `test_the_items_follow_the_person_and_their_ticks`;
- a project whose read raises, or breaks its database read, is left out with one log line, and
  the route still answers with the others': `test_a_broken_project_is_left_out_...`;
- signed out is 401, before any project is asked: `test_signed_out_is_refused_...`;
- with sign-in off, what Today does: nobody is "me" and every tick is open;
- no Claude and no HubSpot request, and nothing written.

That the list is the same as Today's `items` for someone who can open both is in
`tests/companies/test_today_items.py`.

Made-up companies and people only (Northwind, Jo Sample, Pat Sample).
"""

import logging
from collections.abc import Sequence
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import APIRouter
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.deps import claude_dependency
from core.apps import AppSpec
from core.auth import admin
from core.auth.models import AuditEntry, User
from core.claude.client import claude_holder
from core.today_items import NEXT_UP_MOST, WAITING_MOST, TodayAsk, TodayItem, TodayReader
from tests.core.auth_world import FAST, GOOD, START, World, sign_in

pytestmark = pytest.mark.integration
ITEMS = "/api/v1/today/items"
TODAY = "/api/v1/companies/assistant/today"
HOUR = timedelta(hours=1)
PROBLEM = "application/problem+json"


def project(name: str, reader: TodayReader) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        today_items=reader,
    )


def add_projects(world: World, *made: AppSpec) -> None:
    """Loads made-up projects beside the backend's own, as `apps` in settings would."""
    world.app.state.apps = [*world.app.state.apps, *made]


async def a_person(
    world: World, login: str, ticks: Sequence[str] = (), *, role: str = "staff"
) -> User:
    """An account with these ticks only: none, unless the test says so."""
    async with world.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@example.test",
            username=login,
            name=f"{login.title()} Sample",
            role=role,
            features=list(ticks),
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )


async def items_of(world: World, login: str) -> list[dict[str, Any]]:
    """The person's items, as their browser gets them."""
    async with world.browser() as client:
        assert (await sign_in(client, login=login)).status_code == 200
        response = await client.get(ITEMS)
    assert response.status_code == 200, response.text
    found: dict[str, Any] = response.json()
    assert list(found) == ["items"]  # the whole answer: one list
    items: list[dict[str, Any]] = found["items"]
    return items


def ids(items: Sequence[dict[str, Any]]) -> list[str]:
    return [item["id"] for item in items]


async def finance_items(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
    """A made-up Finance: everyone's own claim sent back, and the claims to approve for an
    approver, counted from our own tables with the route's session."""
    items = [
        TodayItem(
            key="claim_sent_back:7f3a",
            kind="claim_sent_back",
            title="Fix your claim",
            line="Sent back: add the receipt",
            link="/finance/claims/7f3a",
            place="next_up",
            weight=60,
            button="Fix it",
        )
    ]
    if who.may("finance.approve") and not who.viewer:
        people = await db.scalar(select(func.count()).select_from(User))
        items.append(
            TodayItem(
                key="claims_to_approve",
                kind="claims_to_approve",
                title="Claims to approve",
                line="The oldest has waited 8 days",
                link="/finance/approve",
                place="waiting",
                weight=70,
                count=people,
                button="Approve",
                needs=("finance.approve",),
            )
        )
    return items


async def ops_items(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
    """A made-up Ops: a handover for whoever has the jobs tick."""
    if not who.may("ops.jobs"):
        return []
    return [
        TodayItem(
            key="handover:4c1d",
            kind="handover",
            title="Handover Thu: Northwind",
            link="/ops/jobs/4c1d",
            place="next_up",
            due_at=START + 20 * HOUR,
        )
    ]


# --- Someone with no ticks -----------------------------------------------------------------------


async def test_a_staff_user_with_no_ticks_gets_a_projects_items(world: World) -> None:
    add_projects(world, project("finance", finance_items), project("ops", ops_items))
    jo = await a_person(world, "josie")
    assert jo.role == "staff" and jo.features == []

    async with world.browser() as client:
        assert (await sign_in(client, login="josie")).status_code == 200
        # Today itself is behind the Call logs or the Meetings tick: this is the gap.
        refused = await client.get(TODAY)
        assert refused.status_code == 403
        response = await client.get(ITEMS)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {
                "id": "finance:claim_sent_back:7f3a",
                "app": "finance",
                "kind": "claim_sent_back",
                "title": "Fix your claim",
                "line": "Sent back: add the receipt",
                "link": "/finance/claims/7f3a",
                "place": "next_up",
                "due_at": None,
                "weight": 60,
                "count": None,
                "button": "Fix it",
            }
        ]
    }  # nothing to approve and no handover: they have neither tick


async def test_the_items_follow_the_person_and_their_ticks(world: World) -> None:
    seen: list[TodayAsk] = []

    async def careless(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        """It forgets to check the tick itself: the tick the item names still keeps it back."""
        seen.append(who)
        return [
            TodayItem(
                key="statement_due",
                kind="card_statement_due",
                title="Code the card statement",
                link="/finance/card",
                place="waiting",
                needs=("finance.card_coding",),
            )
        ]

    add_projects(
        world,
        project("finance", finance_items),
        project("ops", ops_items),
        project("cards", careless),
    )
    jo = await a_person(world, "josie")
    await a_person(world, "pat", ["finance.approve", "ops.jobs"])
    await a_person(world, "vera", ["finance.approve", "finance.card_coding"], role="viewer")

    # No ticks: only what is everyone's.
    assert ids(await items_of(world, "josie")) == ["finance:claim_sent_back:7f3a"]
    assert (seen[-1].user_id, seen[-1].viewer, seen[-1].now) == (jo.id, False, START)
    assert not seen[-1].may("finance.approve") and not seen[-1].may("companies.meetings")

    # A Finance approver who also runs jobs, with no Assistant tick: Next up's first (the soonest
    # due, then the one with no due time), then Waiting's.
    theirs = await items_of(world, "pat")
    assert ids(theirs) == [
        "ops:handover:4c1d",
        "finance:claim_sent_back:7f3a",
        "finance:claims_to_approve",
    ]
    assert [item["place"] for item in theirs] == ["next_up", "next_up", "waiting"]
    assert theirs[0]["due_at"] == "2026-11-05T05:00:00Z"
    assert theirs[2]["count"] == 3  # read from our own tables, with the route's session
    assert seen[-1].may("finance.approve") and not seen[-1].may("finance.card_coding")

    # A Viewer may read: the reader sees they are one, and gives them nothing to approve.
    looked = await items_of(world, "vera")
    assert seen[-1].viewer is True
    assert ids(looked) == ["finance:claim_sent_back:7f3a", "cards:statement_due"]


async def test_with_no_project_adding_anything_the_list_is_empty(world: World) -> None:
    await a_person(world, "josie")
    assert await items_of(world, "josie") == []  # the backend's own projects add nothing yet

    async def nothing(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        return []

    add_projects(world, project("finance", nothing))
    assert await items_of(world, "josie") == []


async def test_at_most_five_for_next_up_and_five_for_waiting(world: World) -> None:
    def many(place: Any) -> TodayReader:
        async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
            return [
                TodayItem(key=f"item{n}", kind="thing", title=f"Thing {n}", link="/x", place=place)
                for n in range(5)
            ]

        return read

    add_projects(
        world,
        project("finance", many("next_up")),
        project("ops", many("next_up")),
        project("calendar", many("waiting")),
        project("helpers", many("waiting")),
    )
    await a_person(world, "josie")
    found = await items_of(world, "josie")
    places = [item["place"] for item in found]
    assert places == ["next_up"] * NEXT_UP_MOST + ["waiting"] * WAITING_MOST


# --- A broken project ----------------------------------------------------------------------------


async def test_a_broken_project_is_left_out_and_the_route_still_answers(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    async def raises(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        raise RuntimeError("Northwind's jobs couldn't be read for pat@example.test")

    async def bad_read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        await db.execute(text("SELECT * FROM ops.no_such_table"))  # the database refuses it
        return []

    add_projects(
        world,
        project("ops", raises),
        project("calendar", bad_read),
        # Read after the two that fail, from the database, with the same session: it only works
        # if the failed read before it was undone on its own.
        project("finance", finance_items),
    )
    await a_person(world, "pat", ["finance.approve"])
    with caplog.at_level(logging.WARNING):
        found = await items_of(world, "pat")  # 200: the route still answers
    assert ids(found) == ["finance:claim_sent_back:7f3a", "finance:claims_to_approve"]
    assert found[1]["count"] == 1

    failed = [r for r in caplog.records if r.getMessage() == "today_items_failed"]
    assert [(r.__dict__["app"], r.__dict__["error"]) for r in failed] == [
        ("ops", "RuntimeError"),
        ("calendar", "ProgrammingError"),
    ]  # one line a project: its name and the error's type
    for record in failed:
        words = str(record.__dict__)
        assert "Northwind" not in words and "pat@" not in words and "no_such_table" not in words


async def test_every_project_broken_still_answers_with_an_empty_list(world: World) -> None:
    async def raises(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        raise RuntimeError("no")

    add_projects(world, project("finance", raises), project("ops", raises))
    await a_person(world, "josie")
    assert await items_of(world, "josie") == []


# --- Signed out, and sign-in off -----------------------------------------------------------------


async def test_signed_out_is_refused_before_any_project_is_asked(world: World) -> None:
    asked: list[TodayAsk] = []

    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        asked.append(who)
        return []

    add_projects(world, project("finance", read))
    await a_person(world, "josie")

    async with world.browser() as client:
        nobody = await client.get(ITEMS)
        assert nobody.status_code == 401
        assert nobody.headers["content-type"].startswith(PROBLEM)
        assert "items" not in nobody.json()

        client.cookies.set("contour_session", "not-a-session")
        made_up = await client.get(ITEMS)
        assert made_up.status_code == 401

    async with world.browser() as client:
        assert (await sign_in(client, login="josie")).status_code == 200
        assert (await client.get(ITEMS)).status_code == 200
        assert (await client.post("/api/v1/auth/logout")).status_code in (200, 204)
        after = await client.get(ITEMS)
    assert after.status_code == 401
    assert len(asked) == 1  # only the signed-in read reached a project


async def test_with_sign_in_off_it_does_what_today_does(world: World) -> None:
    seen: list[TodayAsk] = []

    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        seen.append(who)
        return await finance_items(db, who)

    add_projects(world, project("finance", read))
    await a_person(world, "josie")  # an account exists, and nobody is signed in
    world.settings(auth_required=False)
    async with world.browser() as client:
        response = await client.get(ITEMS)
    assert response.status_code == 200, response.text
    assert ids(response.json()["items"]) == [
        "finance:claim_sent_back:7f3a",
        "finance:claims_to_approve",
    ]
    assert (seen[0].user, seen[0].user_id, seen[0].viewer) == (None, None, False)
    assert seen[0].may("finance.approve")  # with sign-in off every tick is open, as on every route


# --- Free, and it only reads ---------------------------------------------------------------------


async def test_it_asks_claude_nothing_and_hubspot_nothing_and_writes_nothing(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[str] = []

    def no_claude(*_: Any) -> Any:
        asked.append("claude")
        raise AssertionError("the Today items never ask Claude")

    def no_hubspot(*_: Any) -> Any:
        asked.append("hubspot")
        raise AssertionError("the Today items never ask HubSpot")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    world.app.state.hubspot_provider = no_hubspot
    add_projects(world, project("finance", finance_items), project("ops", ops_items))
    await a_person(world, "pat", ["finance.approve", "ops.jobs"])

    async with world.browser() as client:
        assert (await sign_in(client, login="pat")).status_code == 200
        before = await rows(world)
        first = await client.get(ITEMS)
        second = await client.get(ITEMS)
    assert first.status_code == 200 and first.json() == second.json()
    assert len(first.json()["items"]) == 3
    assert asked == []
    assert await rows(world) == before  # a read leaves no row behind


async def rows(world: World) -> tuple[int | None, int | None]:
    async with world.factory() as db:
        people = await db.scalar(select(func.count()).select_from(User))
        events = await db.scalar(select(func.count()).select_from(AuditEntry))
    return people, events


# --- The contract --------------------------------------------------------------------------------


async def test_the_route_is_in_the_contract_with_its_words_and_an_example(world: World) -> None:
    await a_person(world, "josie")
    schema = world.app.openapi()
    operation = schema["paths"][ITEMS]["get"]
    assert operation["summary"] and operation["description"]
    assert operation["security"] == [{"sessionCookie": []}]  # it needs a session
    answer = operation["responses"]["200"]["content"]["application/json"]
    assert answer["schema"] == {"$ref": "#/components/schemas/TodayItemsOut"}
    # The example is a real answer: every item in it passes the model's own rules.
    shown = schema["components"]["schemas"]["TodayItemsOut"]
    assert shown["required"] == ["items"]
    assert shown["properties"]["items"]["items"] == {"$ref": "#/components/schemas/TodayItemOut"}
    from core.api.today import EXAMPLE, TodayItemsOut

    assert TodayItemsOut.model_validate(EXAMPLE).model_dump(mode="json") == EXAMPLE
    # The contract's file drops a null from an example: with none, it shows every field.
    assert answer["example"] == EXAMPLE
    assert [item["place"] for item in EXAMPLE["items"]] == ["next_up", "waiting"]


async def test_another_method_on_the_address_is_refused(world: World) -> None:
    await a_person(world, "josie")
    async with world.browser() as client:
        assert (await sign_in(client, login="josie")).status_code == 200
        response: httpx.Response = await client.post(ITEMS, json={})
    assert response.status_code in (403, 405)  # the origin guard or the router: never a 200
