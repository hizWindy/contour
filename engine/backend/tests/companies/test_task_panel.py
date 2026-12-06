"""One task's side panel and Move it to (PLAN-V33 T3-3), through their routes, with a fake HubSpot
and our own copy:

- a picked day is due at 9:00 am Melbourne time, in summer time and in winter time;
- Undo puts the old due time back exactly, to the millisecond, even one in the past;
- the move shows at once on Tasks and on Today, and over a read that lags;
- a teammate's task can't be moved, ticked done or opened again, and a done task can't be moved
  until it is opened again (Undo of a move still works then);
- with writing off, nothing is sent (nor read);
- the panel's note has no email address or phone number, and no log line holds it;
- the panel opens for my task, my team's and one I gave, and no other: it reads the task's owner
  first and its note only then, and a task HubSpot doesn't have is 404 only when it was open to
  me (else 403, so the answer never tells whether it exists).

Made-up companies and people only (Sample Logistics Pty Ltd, Jo Sample).
"""

import logging
from collections.abc import Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from apps.companies.assistant_schemas import AssistantTaskMoveIn
from apps.companies.tasks_page import due_of, moved_words
from core.api.deps import settings_dependency
from core.api.errors import Problem
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotOwner, HubSpotOwnerTeam, HubSpotWrite
from core.hubspot.tasks import exact_ms
from tests.companies.helpers import API, add, company, deal
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_meetings_api import melbourne
from tests.companies.test_tasks_page import FOR_JO, a_task, made, our_tasks, write_of
from tests.companies.test_today import DayMeetings, signed_in
from tests.core.auth_world import START, World
from tests.core.hubspot_fake import FakeHubSpot

TASKS = f"{API}/assistant/tasks"
TODAY = f"{API}/assistant/today"
db = pytest.mark.integration
# START is 8 pm on Wednesday 4 Nov 2026 in Melbourne (summer time, UTC+11). Mia Sample is HubSpot
# owner o1, in the team Sample Sales with Lee Sample (o2). Jo Sample (o3) is in another team.
NOTE = (
    "<p>Ring Jo Sample on <b>0412 345 678</b> or write to jo.sample@sample.example</p>"
    "<p>Bring the floor plan &amp; the lease dates.</p>"
)
DEC_9 = datetime(2026, 12, 8, 22, tzinfo=UTC)  # 9 am Wednesday 9 Dec in Melbourne
NOV_6 = datetime(2026, 11, 5, 22, 0, 0, 123_000, tzinfo=UTC)  # 9:00:00.123 am Friday 6 Nov


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Call notes, Meetings and HubSpot writing on. A test changes them."""
    chosen: dict[str, Any] = {"meeting_forms_enabled": True, "hubspot_write_enabled": True}
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def hubspot(world: World, settings: dict[str, Any]) -> FakeHubSpot:
    fake = our_tasks()
    world.app.state.hubspot_provider = lambda: fake
    world.app.state.meeting_source = DayMeetings(meetings=[]).source()
    return fake


async def a_copy(world: World) -> None:
    """Our copy: the company, with its last contact and two open deals; the owners; the teams."""
    await add(
        world,
        company(
            "201",
            "Sample Logistics Pty Ltd",
            last_contacted=date(2026, 10, 30),
            last_activity=melbourne(2, 15),  # 3 pm Monday 2 Nov: the newer
        ),
        deal("701", "201", "Qualified Deal", amount_aud=Decimal("250000"), hubspot_url="https://x"),
        deal("702", "201", "Proposal Sent"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        HubSpotOwner(owner_id="o3", name="Jo Sample"),
        HubSpotOwnerTeam(owner_id="o1", team_id="900", team_name="Sample Sales"),
        HubSpotOwnerTeam(owner_id="o2", team_id="900", team_name="Sample Sales"),
        HubSpotOwnerTeam(owner_id="o3", team_id="901", team_name="Sample Leasing"),
    )


async def tasks_of(client: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    response = await client.get(TASKS, params=params)
    assert response.status_code == 200, response.text
    found: dict[str, Any] = response.json()
    return found


def where(found: dict[str, Any], task_id: str) -> tuple[str, str | None] | None:
    """A task's group and due day on the page, or None when it isn't there."""
    for task in found["tasks"]:
        if task["id"] == task_id:
            return task["group"], task["due"]
    return None


async def on_today(client: httpx.AsyncClient, **params: Any) -> set[str]:
    response = await client.get(TODAY, params=params)
    assert response.status_code == 200, response.text
    return {task["id"] for task in response.json()["tasks"]}


async def moves(world: World) -> list[HubSpotWrite]:
    async with world.factory() as session:
        found = await session.scalars(
            select(HubSpotWrite)
            .where(HubSpotWrite.subject.like("task_due:%"))
            .order_by(HubSpotWrite.created_at)
        )
        return list(found)


# --- When a moved task is due (fast) -------------------------------------------------------------


def test_a_picked_day_is_due_at_9_am_melbourne_in_summer_time_and_in_winter_time() -> None:
    def due(day: date) -> datetime:
        return due_of(AssistantTaskMoveIn(day=day), START)

    assert due(date(2026, 12, 9)) == DEC_9  # summer time: UTC+11
    assert due(date(2027, 6, 9)) == datetime(2027, 6, 8, 23, tzinfo=UTC)  # winter time: UTC+10
    # Summer time ends at 3 am on Sunday 4 Apr 2027.
    assert due(date(2027, 4, 3)) == datetime(2027, 4, 2, 22, tzinfo=UTC)
    assert due(date(2027, 4, 4)) == datetime(2027, 4, 3, 23, tzinfo=UTC)
    assert due(date(2026, 11, 4)) == datetime(2026, 11, 3, 22, tzinfo=UTC)  # today is fine
    assert moved_words(DEC_9, START) == "Moved to Wednesday 9 Dec."
    assert moved_words(datetime(2027, 6, 8, 23, tzinfo=UTC), START) == (
        "Moved to Wednesday 9 Jun 2027."
    )
    assert moved_words(DEC_9, START, changed=False) == "It's due Wednesday 9 Dec already."


def test_undo_takes_the_exact_time_back_even_a_past_one() -> None:
    past = datetime(2026, 11, 1, 22, 0, 0, 123_000, tzinfo=UTC)
    assert due_of(AssistantTaskMoveIn(due_at=past), START) == past
    assert due_of(AssistantTaskMoveIn(due_at=past.replace(tzinfo=None)), START) == past  # UTC


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({}, "move_needs_a_day"),
        ({"day": date(2026, 11, 5), "due_at": NOV_6}, "move_needs_a_day"),
        ({"day": date(2026, 11, 3)}, "task_in_past"),
        ({"day": date(2101, 1, 1)}, "day_out_of_range"),
        ({"due_at": datetime(1999, 12, 30, tzinfo=UTC)}, "day_out_of_range"),
    ],
)
def test_a_move_needs_one_day_today_or_later(body: dict[str, Any], code: str) -> None:
    with pytest.raises(Problem) as refused:
        due_of(AssistantTaskMoveIn(**body), START)
    assert (refused.value.status, refused.value.code) == (422, code)


# --- Move it to -----------------------------------------------------------------------------------


@db
async def test_move_writes_9_am_on_the_day_picked_and_undo_puts_the_exact_time_back(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    a_task(hubspot, "520", None, hs_timestamp="2026-11-05T22:00:00.123Z")  # as HubSpot gives it
    async with signed_in(world, "mia", owner="o1") as (client, _):
        assert where(await tasks_of(client), "520") == ("this_week", "2026-11-06")
        assert "520" in await on_today(client)
        calls = len(hubspot.calls)
        moved = await client.post(f"{TASKS}/520/move", json={"day": "2026-12-09"})
        assert moved.status_code == 200, moved.text
        answer = moved.json()
        assert hubspot.calls[calls:] == ["get_tasks", "update_tasks"]
        assert hubspot.tasks["520"].properties["hs_timestamp"] == exact_ms(DEC_9)
        task = answer["task"]
        assert (task["id"], task["due_at"], task["due"], task["group"]) == (
            "520",
            "2026-12-08T22:00:00Z",
            "2026-12-09",
            "later",
        )
        assert task["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
        assert task["can_change"] is True
        assert answer["old_due_at"] == "2026-11-05T22:00:00.123000Z"
        assert (answer["sentence"], answer["changed"]) == ("Moved to Wednesday 9 Dec.", True)

        # Tasks and Today show it at once, with no read.
        calls = len(hubspot.calls)
        assert where(await tasks_of(client), "520") == ("later", "2026-12-09")
        assert "520" not in await on_today(client)  # Today shows the next 7 days only
        assert len(hubspot.calls) == calls

        # HubSpot's search lags behind the move: Sync a minute on still shows it moved.
        hubspot.tasks["520"].properties["hs_timestamp"] = "2026-11-05T22:00:00.123Z"
        world.clock.advance(minutes=1)
        assert where(await tasks_of(client, fresh="true"), "520") == ("later", "2026-12-09")
        assert "520" not in await on_today(client, fresh="true")
        assert len(hubspot.calls) > calls  # both were read again
        hubspot.tasks["520"].properties["hs_timestamp"] = exact_ms(DEC_9)

        # Undo sends the old time back, to the millisecond.
        undone = await client.post(f"{TASKS}/520/move", json={"due_at": answer["old_due_at"]})
        assert undone.status_code == 200, undone.text
        assert hubspot.tasks["520"].properties["hs_timestamp"] == exact_ms(NOV_6)
        assert exact_ms(NOV_6).endswith("123")
        back = undone.json()
        assert (back["old_due_at"], back["sentence"]) == (
            "2026-12-08T22:00:00Z",
            "Moved to Friday 6 Nov.",
        )
        assert where(await tasks_of(client), "520") == ("this_week", "2026-11-06")
        assert "520" in await on_today(client)
    written = await moves(world)
    assert [(row.status, row.subject.split(":")[1]) for row in written] == [
        ("done", "520"),
        ("done", "520"),
    ]
    assert [str(row.id) for row in written] == [answer["write_id"], back["write_id"]]


@db
async def test_an_overdue_task_moved_and_undone_is_overdue_again_and_no_change_sends_nothing(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        moved = await client.post(f"{TASKS}/501/move", json={"day": "2026-11-05"})
        assert moved.status_code == 200, moved.text
        for words in ("@", "0412", "jo.sample"):
            assert words not in moved.text  # the subject is blanked
        assert moved.json()["sentence"] == "Moved to Thursday 5 Nov."
        undone = await client.post(f"{TASKS}/501/move", json={"due_at": moved.json()["old_due_at"]})
        assert undone.status_code == 200, undone.text
        assert hubspot.tasks["501"].properties["hs_timestamp"] == exact_ms(melbourne(2, 9))
        assert where(await tasks_of(client), "501") == ("overdue", "2026-11-02")

        calls = len(hubspot.calls)
        same = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-04"})  # due today
        assert same.status_code == 200, same.text
        assert hubspot.calls[calls:] == ["get_tasks"]  # read, and nothing sent
        assert (same.json()["changed"], same.json()["sentence"]) == (
            False,
            "It's due Wednesday 4 Nov already.",
        )
    assert len(await moves(world)) == 3


@db
async def test_a_teammates_task_cant_be_moved_ticked_done_or_opened_again(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    before = dict(hubspot.tasks["508"].properties)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        assert where(await tasks_of(client, view="team"), "508") is not None
        refused = [
            await client.post(f"{TASKS}/508/move", json={"day": "2026-11-10"}),
            await client.post(f"{TASKS}/508/done"),
            await client.post(f"{TASKS}/508/reopen"),
        ]
    assert [(answer.status_code, answer.json()["code"]) for answer in refused] == [
        (403, "not_your_task")
    ] * 3
    assert refused[0].json()["detail"] == (
        "Only the person the task is for can move it. Ask them, or change it in HubSpot."
    )
    assert "update_tasks" not in hubspot.calls
    assert hubspot.tasks["508"].properties == before
    async with world.factory() as session:
        assert list(await session.scalars(select(HubSpotWrite))) == []


@db
async def test_a_done_task_cant_be_moved_until_it_is_open_again_and_undo_still_works(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        moved = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10"})
        assert moved.status_code == 200, moved.text
        old_due_at = moved.json()["old_due_at"]
        done = await client.post(f"{TASKS}/502/done")
        assert done.status_code == 204, done.text
        calls = len(hubspot.calls)
        undo = await client.post(f"{TASKS}/502/move", json={"due_at": old_due_at})
        done_today = await client.post(f"{TASKS}/506/move", json={"day": "2026-11-10"})
        assert hubspot.calls[calls:] == ["get_tasks", "get_tasks"]  # read, and nothing sent
        for answer in (undo, done_today):
            assert (answer.status_code, answer.json()["code"]) == (409, "task_done")
            assert (answer.json()["title"], answer.json()["detail"]) == (
                "This task is done",
                "Open it again first, then move it.",
            )
        reopened = await client.post(f"{TASKS}/502/reopen")
        assert reopened.status_code == 204, reopened.text
        undone = await client.post(f"{TASKS}/502/move", json={"due_at": old_due_at})
        assert undone.status_code == 200, undone.text
    assert hubspot.tasks["502"].properties["hs_timestamp"] == exact_ms(melbourne(4, 9))
    assert len(await moves(world)) == 2  # the move and its Undo: a refused move isn't logged


@db
async def test_writing_off_sends_and_reads_nothing(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    settings["hubspot_write_enabled"] = False
    async with signed_in(world, "mia", owner="o1") as (client, _):
        off = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10"})
        settings["hubspot_write_enabled"] = True
        hubspot.writes_allowed = False  # the key's own switch
        still_off = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10"})
    for answer in (off, still_off):
        assert answer.status_code == 409, answer.text
        assert answer.json()["code"] == "hubspot_writing_off"
        assert answer.json()["detail"] == (
            "Sending to HubSpot is off for now, so the task wasn't moved. An admin can switch it "
            "on."
        )
    assert hubspot.calls == []
    assert await moves(world) == []


@db
async def test_move_is_refused_without_a_day_without_a_link_and_for_a_viewer(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        none = await client.post(f"{TASKS}/502/move", json={})
        extra = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10", "time": "9"})
        past = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-03"})
    assert (none.status_code, none.json()["code"]) == (422, "move_needs_a_day")
    assert none.json()["detail"] == "Pick the day to move the task to, then try again."
    assert extra.status_code == 422
    assert (past.status_code, past.json()["code"]) == (422, "task_in_past")
    async with signed_in(world, "nia", owner=None) as (client, _):
        unlinked = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10"})
    assert (unlinked.status_code, unlinked.json()["code"]) == (409, "no_hubspot_link")
    async with signed_in(world, "val", owner="o1", role="viewer") as (client, _):
        viewer = await client.post(f"{TASKS}/502/move", json={"day": "2026-11-10"})
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")
    assert hubspot.calls == []


# --- The side panel -------------------------------------------------------------------------------


@db
async def test_the_panel_shows_the_task_its_note_its_last_contact_its_deal_and_its_maker(
    world: World, hubspot: FakeHubSpot, caplog: pytest.LogCaptureFixture
) -> None:
    await a_copy(world)
    hubspot.tasks["501"].properties["hs_task_body"] = NOTE
    hubspot.tasks["501"].deals = ("701",)
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        await add(
            world,
            write_of(f"assistant_task:{mia.id.hex}:card-7", [made(1, "501")], tasks=[{}]),
        )
        with caplog.at_level(logging.DEBUG):
            response = await client.get(f"{TASKS}/501")
    assert response.status_code == 200, response.text
    assert hubspot.calls == [
        "get_tasks",  # who owns it
        "get_tasks",  # its note, as it is open to me
        "linked_tasks_companies",
        "linked_tasks_deals",
    ]
    panel = response.json()
    task = panel["task"]
    assert (task["id"], task["group"], task["kind"], task["can_change"]) == (
        "501",
        "overdue",
        "email",
        True,
    )
    assert task["subject"] == "Email [email left out] or ring [number left out]"
    assert task["owner"] == {"id": "o1", "name": "Mia Sample"}
    assert task["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
    assert panel["note"] == (
        "Ring Jo Sample on [number left out] or write to [email left out]\n"
        "Bring the floor plan & the lease dates."
    )
    assert panel["last_contact"] == "2026-11-02"
    assert panel["deal"] == {  # the linked deal, though the company has two open
        "id": "701",
        "name": "Deal 701",
        "stage": "Qualified Deal",
        "amount_aud": "250000.00",
        "hubspot_url": "https://x",
    }
    assert panel["made_by"] == "Mia Sample" and panel["made_at"] is not None
    for words in ("@", "0412", "jo.sample"):
        assert words not in response.text
    logged = " ".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert caplog.records
    for words in ("Ring Jo", "floor plan", "0412", "jo.sample", "[number left out]"):
        assert words not in logged


@db
async def test_the_panel_falls_back_to_the_companys_only_open_deal(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    await add(
        world, company("202", "Northwind Pty Ltd"), deal("703", "202", "Ordered - Contract Signed")
    )
    await add(world, deal("704", "202", "Qualified Deal", amount_aud=Decimal("90000")))
    a_task(hubspot, "521", melbourne(6, 9), companies=("202",))
    async with signed_in(world, "mia", owner="o1") as (client, _):
        response = await client.get(f"{TASKS}/521")
        bare = await client.get(f"{TASKS}/505")  # no company, no note, no deal
    assert response.status_code == 200, response.text
    panel = response.json()
    assert panel["deal"]["id"] == "704"  # the one open deal; the won one doesn't count
    assert (panel["note"], panel["last_contact"], panel["made_by"], panel["made_at"]) == (
        None,
        None,
        None,
        None,
    )
    assert bare.status_code == 200, bare.text
    assert (bare.json()["deal"], bare.json()["last_contact"], bare.json()["task"]["company"]) == (
        None,
        None,
        None,
    )


@db
async def test_the_panel_opens_for_my_task_my_teams_and_one_i_gave_and_no_other(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        teammate = await client.get(f"{TASKS}/508")
        calls = len(hubspot.calls)
        outside = await client.get(f"{TASKS}/509")
        assert hubspot.calls[calls:] == ["get_tasks"]  # its owner only: never its note
        await add(
            world,
            write_of(f"assistant_task:{mia.id.hex}:card-8", [made(1, "509")], tasks=[FOR_JO]),
        )
        given = await client.get(f"{TASKS}/509")
        missing = await client.get(f"{TASKS}/999")
        letters = await client.get(f"{TASKS}/50a")
    assert teammate.status_code == 200, teammate.text
    assert (teammate.json()["task"]["owner"]["name"], teammate.json()["task"]["can_change"]) == (
        "Lee Sample",
        False,
    )
    assert (outside.status_code, outside.json()["code"]) == (403, "task_not_open")
    assert outside.json()["detail"] == (
        "It is for someone outside your HubSpot teams. Ask them about it, or look in HubSpot."
    )
    assert given.status_code == 200, given.text
    assert (given.json()["made_by"], given.json()["task"]["can_change"]) == ("Mia Sample", False)
    assert (missing.status_code, missing.json()["code"]) == (403, "task_not_open")  # as 509
    assert missing.json()["detail"] == outside.json()["detail"]
    assert letters.status_code == 422
    async with signed_in(world, "pat", owner="o1", features=("companies.companies",)) as (
        client,
        _,
    ):
        refused = await client.get(f"{TASKS}/502")
    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
    async with signed_in(world, "val", owner="o1", role="viewer") as (client, _):
        viewer = await client.get(f"{TASKS}/502")
    assert viewer.status_code == 200 and viewer.json()["task"]["can_change"] is False
    async with world.browser() as stranger:
        assert (await stranger.get(f"{TASKS}/502")).status_code == 401


@db
async def test_a_task_hubspot_doesnt_have_is_404_only_when_it_was_open_to_me(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        await tasks_of(client)  # Mine lists 502
        await add(
            world,
            write_of(f"assistant_task:{mia.id.hex}:card-9", [made(1, "509")], tasks=[FOR_JO]),
        )
        del hubspot.tasks["502"], hubspot.tasks["509"]  # then deleted in HubSpot
        mine = await client.get(f"{TASKS}/502")
        given = await client.get(f"{TASKS}/509")
        unknown = await client.get(f"{TASKS}/998")
    async with signed_in(world, "jos", owner="o3") as (client, _):
        not_theirs = await client.get(f"{TASKS}/502")  # Mia's: Jo can't tell it existed
    for answer in (mine, given):
        assert (answer.status_code, answer.json()["code"]) == (404, "task_not_found")
        assert answer.json()["detail"] == (
            "It may have been deleted in HubSpot. Press Sync to see your tasks again."
        )
    for answer in (unknown, not_theirs):
        assert (answer.status_code, answer.json()["code"]) == (403, "task_not_open")


@db
async def test_the_panel_says_when_hubspot_isnt_there(
    world: World, settings: dict[str, Any]
) -> None:
    async with signed_in(world, "mia", owner="o1") as (client, _):
        off = await client.get(f"{TASKS}/502")
        down = FakeHubSpot()
        down.fail["get_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")]
        world.app.state.hubspot_provider = lambda: down
        world.app.state.meeting_source = DayMeetings(meetings=[]).source()
        late = await client.get(f"{TASKS}/502")
    assert (off.status_code, off.json()["code"]) == (503, "hubspot_not_connected")
    assert (late.status_code, late.json()["code"]) == (503, "hubspot_unavailable")
    assert late.json()["detail"] == (
        "HubSpot didn't answer, so the task couldn't be opened. Try again in a minute."
    )
