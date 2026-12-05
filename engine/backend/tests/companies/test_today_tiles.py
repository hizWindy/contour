"""Today's tiles (PLAN-V33 T4-1) through Today's route, on the test database: a fake HubSpot for
the tasks and made-up meetings in place of core's reads. No Claude, and no real HubSpot.

- A meeting says who is coming (names only, never me) and where its pre-read is.
- Deals carry their amount. Every item carries its context: the last contact, the newest call's
  note on one line with email addresses and phone numbers blanked, and the deal's value and stage.
- One read gives every item's context: the number of queries doesn't grow with the tasks.
- A part that fails is left out, and the rest still shows.
- Nothing asks Claude.

Made-up companies and people only (Northwind, Jo Sample, Sample Logistics Pty Ltd).
"""

import logging
from collections.abc import Awaitable, Callable, Iterator
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.api.deps import claude_dependency, settings_dependency
from core.claude.client import claude_holder
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotOwner,
)
from core.hubspot.people import NO_NAME
from tests.companies.helpers import add, company
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_meetings_api import form, meeting, melbourne
from tests.companies.test_today import DayMeetings, a_task, signed_in, today
from tests.core.auth_world import World
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration
# START is 8 pm on Wednesday 4 Nov 2026 in Melbourne. Mia Sample is HubSpot owner o1.
LONG_NOTE = (
    "Send the floor plan.\n\nJo asked us to call her on 0412 345 678 or write to "
    "jo.sample@example.com about the Level 3 fit-out, budget around 250k and a move in March "
    "next year after the lease ends."
)
NOTE_LINE = (
    "Send the floor plan. Jo asked us to call her on [number left out] or write to [email left "
    "out] about the Level 3 fit-out, budget around 250…"
)
CONTEXT = {
    "last_contact": "2026-11-03",
    "last_call": {"called_at": "2026-11-01T23:00:00Z", "note": NOTE_LINE},
    "deal": {
        "id": "701",
        "name": "Sample Logistics - Level 3",
        "stage": "Proposal",
        "amount_aud": "250000.00",
    },
}
ON_IT = {"attendee_owner_ids": ["o1", "o2", "o3", "o2"], "contact_ids": ["c1", "c2", "c3", "c9"]}
MEETINGS = [
    meeting("9201", "201", "o1", melbourne(4, 21), title="Walk-through", **ON_IT),
    meeting("9202", "202", "o1", melbourne(5, 9), title="Lease review"),
    meeting("9203", "201", "o1", melbourne(5, 11), title="Design brief"),
    meeting("9204", "201", "o1", melbourne(5, 14), title="Budget"),
]


def deal(deal_id: str, company_id: str, stage: str, **more: Any) -> HubSpotDeal:
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id=company_id,
        name=more.pop("name", f"Deal {deal_id}"),
        stage=stage,
        **more,
    )


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Call notes and Meetings on. A test changes them with `settings.update(...)`."""
    chosen: dict[str, Any] = {"meeting_forms_enabled": True}
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    fake = FakeHubSpot()
    a_task(fake, "501", melbourne(4, 9), hs_task_subject="Call Jo Sample back")
    world.app.state.hubspot_provider = lambda: fake
    return fake


@pytest.fixture
def meetings(world: World) -> DayMeetings:
    made = DayMeetings(meetings=list(MEETINGS))
    world.app.state.meeting_source = made.source()
    return made


async def a_copy(world: World) -> None:
    """Sample Logistics: talked to on 3 Nov, three calls (the newest with a note is 2 Nov's),
    my active deal, Lee's newer one and a won one. Northwind: nothing. Lee is o2; o3 has no name.
    Contacts: Jo Sample, one with no name, and one saved with only an address."""
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd", owner_id="o1", last_contacted=date(2026, 11, 3)),
        company("202", "Northwind"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        HubSpotOwner(owner_id="o3", name=None),
        HubSpotContact(hubspot_id="c1", hubspot_company_id="201", name="Jo Sample"),
        HubSpotContact(hubspot_id="c2", hubspot_company_id="201", name=NO_NAME),
        HubSpotContact(hubspot_id="c3", hubspot_company_id="201", name="jo.sample@example.com"),
        *(
            HubSpotDealStage(
                pipeline_id="default",
                stage_id=stage,
                pipeline="Sales Pipeline",
                label=label,
                closed=closed,
            )
            for stage, label, closed in (
                ("proposal", "Proposal", False),
                ("closedwon", "Ordered - Contract Signed", True),
            )
        ),
        HubSpotCall(
            hubspot_id="k1", hubspot_company_id="201", called_at=melbourne(2, 10), note=LONG_NOTE
        ),
        HubSpotCall(
            hubspot_id="k2", hubspot_company_id="201", called_at=melbourne(3, 10), note="  "
        ),  # newer, but no note
        HubSpotCall(
            hubspot_id="k3",
            hubspot_company_id="201",
            called_at=melbourne(1, 10),
            note="An older note",
        ),
    )
    stage = {"pipeline_id": "default", "stage_id": "proposal"}
    await add(
        world,
        deal(
            "701",
            "201",
            "Proposal",
            name="Sample Logistics - Level 3",
            owner_id="o1",
            amount_aud=Decimal("250000"),
            close_date=date(2026, 11, 2),
            created_in_hubspot=date(2026, 9, 1),
            **stage,
        ),
        deal(
            "702",
            "201",
            "Proposal",
            name="Sample Logistics - Perth",
            owner_id="o2",
            amount_aud=Decimal("90000"),
            created_in_hubspot=date(2026, 10, 1),
            **stage,
        ),
        deal(
            "703",
            "201",
            "Ordered - Contract Signed",
            owner_id="o1",
            created_in_hubspot=date(2026, 10, 20),
            pipeline_id="default",
            stage_id="closedwon",
        ),
        form("9201", "sent"),
        form("9203", "drafting"),
        form("9204", "failed"),
    )


# --- Who is coming, the pre-read, the amounts and the context ----------------------------------


async def test_a_meeting_says_who_is_coming_and_where_its_pre_read_is(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    walk, lease, brief, budget = found["meetings"]
    assert walk["attendees"] == [
        {"name": "Lee Sample", "side": "contour"},
        {"name": "Jo Sample", "side": "client"},
    ]  # never me (o1), once each; no name, "Name not on record" or an address never shows
    assert (lease["attendees"], brief["attendees"]) == ([], [])
    assert [m["pre_read"] for m in found["meetings"]] == [
        "ready",  # sent
        "not_started",  # none
        "drafting",
        "not_started",  # its last try failed
    ]
    assert walk["context"] == brief["context"] == CONTEXT  # its deal's value is the deal's
    assert lease["context"] == {"last_contact": None, "last_call": None, "deal": None}
    assert budget["form"]["status"] == "failed"  # the form itself is still there


async def test_every_item_gets_its_context_and_deals_their_amount(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    """The context: the company's last contact, its newest call with a note (one line, the
    address and the number blanked, cut to 140 characters) and its active deal, mine first
    (Lee's newer deal and the won one aren't it). A deal's own context is the deal itself."""
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    [task] = found["tasks"]
    assert task["context"] == CONTEXT
    [nudge] = found["deals"]  # 701's close date passed; 702 is Lee's, 703 won
    assert (nudge["id"], nudge["amount_aud"]) == ("701", "250000.00")
    assert nudge["context"] == CONTEXT
    assert "0412" not in str(found) and "jo.sample@example.com" not in str(found)


# --- One read, whatever the number of tasks ----------------------------------------------------


async def counted(
    engine: AsyncEngine, read: Callable[[], Awaitable[dict[str, Any]]]
) -> tuple[int, dict[str, Any]]:
    """How many statements the database ran while `read` ran, and its answer."""
    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        found = await read()
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)
    return len(statements), found


async def test_the_number_of_queries_doesnt_grow_with_the_number_of_tasks(
    world: World,
    engine: AsyncEngine,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
) -> None:
    await a_copy(world)
    await add(world, *(company(f"3{n:02}", f"Sample Company {n} Pty Ltd") for n in range(12)))
    hubspot.tasks.clear()
    for n in range(2):
        a_task(hubspot, f"60{n:02}", melbourne(4, 9), companies=(f"3{n:02}",))
    async with signed_in(world, "mia", owner="o1") as (client, _):
        await today(client)
        world.clock.advance(minutes=5)  # the kept tasks are read again
        few, two = await counted(engine, lambda: today(client))
        for n in range(2, 12):
            a_task(hubspot, f"60{n:02}", melbourne(4, 9), companies=(f"3{n:02}",))
        world.clock.advance(minutes=5)
        many, twelve = await counted(engine, lambda: today(client))
    assert (len(two["tasks"]), len(twelve["tasks"])) == (2, 12)
    assert all(task["context"] is not None for task in twelve["tasks"])
    assert many == few


# --- A part that fails is left out ---------------------------------------------------------------


async def broken(session: AsyncSession, *_: Any) -> Any:
    """A read that fails in the database: the transaction can't go on until it is rolled back."""
    await session.execute(text("SELECT 1 / 0"))


async def test_a_part_that_fails_is_left_out_and_the_rest_still_shows(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The names and the context fail in the database. The meetings and the items still show,
    without them; the deal keeps its own context; the pre-reads after them still read who I am
    (the account isn't lost with the failed read); the log says which part, and nothing else."""
    monkeypatch.setattr("apps.companies.today.people_names", broken)
    monkeypatch.setattr("apps.companies.store.today_context", broken)
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today_tiles"):
            found = await today(client)
    assert [m["attendees"] for m in found["meetings"]] == [[], [], [], []]
    assert found["meetings"][0]["pre_read"] == "ready"
    assert [m["context"] for m in found["meetings"]] == [None] * 4
    assert found["tasks"][0]["context"] is None
    assert found["deals"][0]["context"] == {**CONTEXT, "last_call": None}
    assert found["calls"] == {"to_confirm": 0, "needs_look": 0}
    failed = [r for r in caplog.records if r.getMessage() == "today_part_failed"]
    assert [(r.__dict__["part"], r.__dict__["error"]) for r in failed] == [
        ("attendees", "DataError"),
        ("context", "DataError"),
    ]
    assert all("mia@" not in str(r.__dict__) for r in failed)


# --- No AI ---------------------------------------------------------------------------------------


async def test_nothing_asks_claude(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Every part reads our own data: Claude is never asked, and no part failed quietly."""
    asked: list[str] = []

    def no_claude(*_: Any) -> Any:
        asked.append("claude")
        raise AssertionError("Today never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today_tiles"):
            found = await today(client)
    assert found["meetings"] and found["tasks"] and found["deals"]
    assert asked == []
    assert not [r for r in caplog.records if r.getMessage() == "today_part_failed"]
