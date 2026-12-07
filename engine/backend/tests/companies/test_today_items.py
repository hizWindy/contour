"""Today with other projects' items (PLAN-V35 T1-4, choice 7), through its route, with made-up
projects in place of Finance, Ops and Calendar (theirs come with their lanes):

- a project's items show in `items`, Next up's first, then Waiting's, each the soonest due first,
  and the rest of Today is as it was;
- with no project adding anything, `items` is empty and nothing else changes;
- the items ask Claude nothing and HubSpot nothing: someone with no HubSpot user gets them with
  no HubSpot request at all;
- a project whose read raises, or breaks its database read, is left out with one log line, and
  Today still answers with the others' items and every part after them;
- each reader is told who asks, and an item that names a tick shows only with it;
- `GET /api/v1/today/items`, for people who can't open Today, gives the same items in the same
  order.

Made-up companies and people only (Sample Logistics Pty Ltd, Northwind, Jo Sample).
"""

import logging
from collections.abc import Iterator, Sequence
from datetime import timedelta
from typing import Any

import pytest
from fastapi import APIRouter
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.api.deps import claude_dependency, settings_dependency
from core.apps import AppSpec
from core.auth.models import User
from core.claude.client import claude_holder
from core.today_items import TodayAsk, TodayItem, TodayReader
from tests.companies.test_assistant_api import COMPANIES
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_today import DayMeetings, a_day, signed_in, some_tasks, today
from tests.core.auth_world import START, World
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration
# START is 8 pm on Wednesday 4 Nov 2026 in Melbourne (09:00 UTC). Mia Sample is HubSpot owner o1.
HOUR = timedelta(hours=1)
ITEMS = "/api/v1/today/items"  # the same items, for anyone signed in (`core/api/today.py`)


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    chosen: dict[str, Any] = {"meeting_forms_enabled": True}
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    fake = some_tasks()
    world.app.state.hubspot_provider = lambda: fake
    return fake


@pytest.fixture
def meetings(world: World) -> DayMeetings:
    made = DayMeetings()
    world.app.state.meeting_source = made.source()
    return made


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


def gives(*items: TodayItem) -> TodayReader:
    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        return list(items)

    return read


async def finance_items(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
    """A made-up Finance: it reads our own tables with Today's session, and follows the ticks."""
    people = await db.scalar(select(func.count()).select_from(User))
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


def calendar_reader() -> TodayReader:
    return gives(
        TodayItem(
            key="how_did_it_go:9201",
            kind="meeting_outcome",
            title="How did it go?",
            line="Walk-through, 2 pm",
            link="/calendar?meeting=9201",
            place="next_up",
            due_at=START - 5 * HOUR,
            weight=80,
        ),
        TodayItem(
            key="brief:9202",
            kind="meeting_brief",
            title="Starts in 1 hour",
            link="/calendar?meeting=9202",
            place="next_up",
            due_at=START + HOUR,
        ),
        TodayItem(
            key="variations",
            kind="variations_waiting",
            title="Variations waiting",
            link="/ops/jobs?show=variations",
            place="waiting",
            due_at=START + 20 * HOUR,
            count=2,
        ),
    )


def without_items(found: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in found.items() if key != "items"}


# --- The items -----------------------------------------------------------------------------------


async def test_a_projects_items_show_in_next_up_then_waiting_in_order(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    add_projects(world, project("finance", finance_items), project("calendar", calendar_reader()))
    features = [*COMPANIES, "finance.approve"]
    async with signed_in(world, "mia", owner="o1", features=features) as (client, mia):
        await a_day(world, mia)
        found = await today(client)
    assert found["items"] == [
        {
            "id": "calendar:how_did_it_go:9201",
            "app": "calendar",
            "kind": "meeting_outcome",
            "title": "How did it go?",
            "line": "Walk-through, 2 pm",
            "link": "/calendar?meeting=9201",
            "place": "next_up",
            "due_at": "2026-11-04T04:00:00Z",  # late: the soonest due comes first
            "weight": 80,
            "count": None,
            "button": None,
        },
        {
            "id": "calendar:brief:9202",
            "app": "calendar",
            "kind": "meeting_brief",
            "title": "Starts in 1 hour",
            "line": None,
            "link": "/calendar?meeting=9202",
            "place": "next_up",
            "due_at": "2026-11-04T10:00:00Z",
            "weight": 50,
            "count": None,
            "button": None,
        },
        {
            "id": "finance:claim_sent_back:7f3a",
            "app": "finance",
            "kind": "claim_sent_back",
            "title": "Fix your claim",
            "line": "Sent back: add the receipt",
            "link": "/finance/claims/7f3a",
            "place": "next_up",
            "due_at": None,  # no due time: after the ones that have one
            "weight": 60,
            "count": None,
            "button": "Fix it",
        },
        {
            "id": "calendar:variations",
            "app": "calendar",
            "kind": "variations_waiting",
            "title": "Variations waiting",
            "line": None,
            "link": "/ops/jobs?show=variations",
            "place": "waiting",
            "due_at": "2026-11-05T05:00:00Z",
            "weight": 50,
            "count": 2,
            "button": None,
        },
        {
            "id": "finance:claims_to_approve",
            "app": "finance",
            "kind": "claims_to_approve",
            "title": "Claims to approve",
            "line": "The oldest has waited 8 days",
            "link": "/finance/approve",
            "place": "waiting",
            "due_at": None,
            "weight": 70,
            "count": 1,  # read from our own tables, with Today's own session
            "button": "Approve",
        },
    ]
    # The rest of Today is there as before, the parts read after the items included.
    assert found["parts"] == ["tasks", "meetings", "pre_reads", "calls", "deals"]
    assert [task["id"] for task in found["tasks"]] == ["501", "502", "507", "503"]
    assert found["tasks"][1]["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
    assert found["tasks"][1]["context"]["last_contact"] == "2026-11-03"
    assert len(found["meetings"]) == 3 and len(found["deals"]) == 3
    assert found["calls"] == {"to_confirm": 2, "needs_look": 1}


async def test_with_no_project_adding_anything_today_is_as_it_was(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        await a_day(world, mia)
        before = await today(client)
        assert before["items"] == []  # the backend's own projects add nothing yet

        # A project with nothing to say changes nothing either.
        add_projects(world, project("finance", gives()))
        assert await today(client) == before

        # With items, everything but `items` is the same answer.
        add_projects(world, project("calendar", calendar_reader()))
        after = await today(client)
    assert len(after["items"]) == 3
    assert without_items(after) == without_items(before)


# --- No AI, and no HubSpot -----------------------------------------------------------------------


async def test_the_items_ask_claude_nothing_and_hubspot_nothing(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked: list[str] = []

    def no_claude(*_: Any) -> Any:
        asked.append("claude")
        raise AssertionError("Today never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    add_projects(world, project("finance", finance_items), project("calendar", calendar_reader()))

    # Someone with no HubSpot user: Today asks HubSpot nothing at all, and the items still show.
    async with signed_in(world, "josie", owner=None) as (client, jo):
        async with world.factory() as db:
            await db.execute(update(User).where(User.id == jo.id).values(no_hubspot_user=True))
            await db.commit()
        found = await today(client)
    assert len(found["items"]) == 4 and found["tasks_state"] == "none"
    assert hubspot.calls == []
    assert asked == []

    # Someone with one: only the requests Today made before, for their tasks.
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    assert len(found["items"]) == 4 and found["tasks_state"] == "ok"
    assert hubspot.calls == ["search_tasks", "linked_tasks_companies", "search_tasks"]
    assert asked == []


# --- A broken project ----------------------------------------------------------------------------


async def test_a_project_whose_read_fails_is_left_out_and_today_still_answers(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def raises(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        raise RuntimeError("Northwind's jobs couldn't be read for mia@example.test")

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
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        await a_day(world, mia)
        with caplog.at_level(logging.WARNING):
            found = await today(client)  # 200: Today still opens
    assert [item["id"] for item in found["items"]] == ["finance:claim_sent_back:7f3a"]
    # Every part read after the items is whole: the failed read didn't spoil Today's session.
    assert found["tasks_state"] == "ok" and len(found["tasks"]) == 4
    assert found["tasks"][0]["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
    assert found["tasks"][1]["context"]["last_contact"] == "2026-11-03"
    assert len(found["meetings"]) == 3 and len(found["deals"]) == 3

    failed = [r for r in caplog.records if r.getMessage() == "today_items_failed"]
    assert [(r.__dict__["app"], r.__dict__["error"]) for r in failed] == [
        ("ops", "RuntimeError"),
        ("calendar", "ProgrammingError"),
    ]  # one line a project: its name and the error's type
    assert not [r for r in caplog.records if r.getMessage() == "today_part_failed"]
    for record in failed:
        words = str(record.__dict__)
        assert "Northwind" not in words and "mia@" not in words and "no_such_table" not in words


# --- Who asks ------------------------------------------------------------------------------------


async def test_each_reader_is_told_who_asks_and_items_follow_the_ticks(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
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

    add_projects(world, project("finance", finance_items), project("ops", careless))
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        mine = await today(client)
    assert [item["id"] for item in mine["items"]] == ["finance:claim_sent_back:7f3a"]
    assert (seen[-1].user_id, seen[-1].viewer, seen[-1].now) == (mia.id, False, START)
    assert seen[-1].may("companies.meetings") and not seen[-1].may("finance.approve")

    ticks = [*COMPANIES, "finance.approve", "finance.card_coding"]
    async with signed_in(world, "pat", owner=None, features=ticks) as (client, _):
        theirs = await today(client)
    assert [item["id"] for item in theirs["items"]] == [
        "finance:claim_sent_back:7f3a",
        "finance:claims_to_approve",
        "ops:statement_due",
    ]

    # A Viewer may read Today: the reader sees they are one, and offers them nothing to approve.
    async with signed_in(world, "vera", owner=None, role="viewer", features=ticks) as (client, _):
        looked = await today(client)
    assert seen[-1].viewer is True
    assert [item["id"] for item in looked["items"]] == [
        "finance:claim_sent_back:7f3a",
        "ops:statement_due",
    ]


async def test_with_sign_in_off_the_readers_get_nobody(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    seen: list[TodayAsk] = []

    async def read(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        seen.append(who)
        return []

    add_projects(world, project("finance", read))
    world.settings(auth_required=False)
    async with world.browser() as client:
        found = await today(client)
    assert found["items"] == []
    assert (seen[0].user, seen[0].user_id, seen[0].viewer) == (None, None, False)
    assert seen[0].may("finance.approve")  # with sign-in off every tick is open, as on every route


# --- The same items for people who can't open Today ----------------------------------------------


async def test_the_core_route_gives_the_same_items_as_today(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    """`GET /api/v1/today/items` is for anyone signed in (Home's "Needs you today" for someone
    without the Call logs or the Meetings tick). For someone who can open both, it is Today's
    `items`, item for item, in the same order."""
    add_projects(world, project("finance", finance_items), project("calendar", calendar_reader()))
    features = [*COMPANIES, "finance.approve"]
    async with signed_in(world, "mia", owner="o1", features=features) as (client, mia):
        await a_day(world, mia)
        from_today = (await today(client))["items"]
        response = await client.get(ITEMS)
        assert response.status_code == 200, response.text
        assert response.json() == {"items": from_today}
        assert len(from_today) == 5 and from_today[0]["id"] == "calendar:how_did_it_go:9201"
        # HubSpot was asked for Today's tasks only: the items' own route asks it nothing.
        asked = list(hubspot.calls)
        assert (await client.get(ITEMS)).json() == {"items": from_today}
        assert hubspot.calls == asked

    # Someone with the Assistant's ticks and not Finance's gets fewer items, the same in both.
    async with signed_in(world, "pat", owner=None) as (client, _):
        from_today = (await today(client))["items"]
        assert (await client.get(ITEMS)).json() == {"items": from_today}
        assert [item["id"] for item in from_today] == [
            "calendar:how_did_it_go:9201",
            "calendar:brief:9202",
            "finance:claim_sent_back:7f3a",
            "calendar:variations",
        ]

    # A broken project is left out of both.
    async def raises(db: AsyncSession, who: TodayAsk) -> Sequence[TodayItem]:
        raise RuntimeError("no")

    add_projects(world, project("ops", raises))
    async with signed_in(world, "lee", owner=None) as (client, _):
        from_today = (await today(client))["items"]
        assert len(from_today) == 4
        assert (await client.get(ITEMS)).json() == {"items": from_today}
