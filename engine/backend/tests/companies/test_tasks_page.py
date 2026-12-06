"""The Tasks page (PLAN-V33 T3-2), through its route, with a fake HubSpot and our own copy:

- Mine: my open tasks of any date in five groups by Melbourne days (this week ends on Sunday,
  Melbourne time), with no due date too, then Done lately; nobody else's task shows;
- My team: the open tasks of the owners in my HubSpot teams, me included; only mine can change;
  in no team, it is empty with words;
- Assigned by me: only the tasks Contour made in my name for someone else, as HubSpot has them
  now; a pre-read a teammate sends again gives the tasks of that send as theirs;
- the cap keeps the overdue and today's, and counts the rest; the 5-minute copy and Sync; a
  Done, a reopen and a new task show at once, here and on Today;
- the access guard; no HubSpot user, no link and no HubSpot get Today's states;
- no email address or phone number reaches the answer.

Made-up companies and people only (Sample Logistics Pty Ltd, Jo Sample).
"""

import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from apps.companies.tables import MeetingForm
from apps.companies.tasks_page import group_of
from core.api.deps import settings_dependency
from core.auth.models import User
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotOwner, HubSpotOwnerTeam, HubSpotWrite
from core.hubspot.tasks import TaskItem, exact_ms
from tests.companies.helpers import API, add, company
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_call_notes_history import a_note
from tests.companies.test_meeting_send import a_draft
from tests.companies.test_meetings_api import form, melbourne
from tests.companies.test_today import DayMeetings, signed_in
from tests.core.auth_world import START, World, make_platform_admin
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration
TASKS = f"{API}/assistant/tasks"
FORMS = f"{API}/meetings/forms"
TODAY = f"{API}/assistant/today"
# START is 8 pm on Wednesday 4 Nov 2026 in Melbourne. Mia Sample is HubSpot owner o1, in the
# team Sample Sales with Lee Sample (o2). Jo Sample (o3) is in another team.
SECRET_SUBJECT = "Email jo.sample@sample.example or ring 0412 345 678"


def a_task(fake: FakeHubSpot, task_id: str, due: datetime | None, **more: Any) -> None:
    companies = more.pop("companies", ("201",))
    values: dict[str, str | None] = {
        "hs_task_subject": f"Task {task_id}",
        "hs_task_status": "NOT_STARTED",
        "hs_task_type": "TODO",
        "hs_timestamp": exact_ms(due) if due is not None else None,
        "hubspot_owner_id": "o1",
        **more,
    }
    fake.add_task(task_id, companies=companies, **values)


def done_at(moment: datetime) -> dict[str, str]:
    return {"hs_task_status": "COMPLETED", "hs_task_completion_date": exact_ms(moment)}


def our_tasks() -> FakeHubSpot:
    fake = FakeHubSpot()
    fake.grant_writes()
    fake.add_company("201", name="Sample Logistics Pty Ltd", domain="samplelogistics.example")
    a_task(fake, "501", melbourne(2, 9), hs_task_subject=SECRET_SUBJECT, hs_task_type="EMAIL")
    a_task(fake, "502", melbourne(4, 9), hs_task_type="CALL")  # this morning: today
    a_task(fake, "503", melbourne(8, 23, 30))  # Sunday night: this week
    a_task(fake, "504", melbourne(9, 0, 30))  # Monday 0:30 am: later (still Sunday in UTC)
    a_task(fake, "505", None, companies=())  # no due date
    a_task(fake, "506", melbourne(3, 9), **done_at(melbourne(4, 10)))  # done today
    a_task(fake, "507", melbourne(3, 9), **done_at(melbourne(10, 10, month=10)))  # 25 days ago
    a_task(fake, "508", melbourne(5, 9), hubspot_owner_id="o2", hs_task_subject="Lee's task")
    a_task(fake, "509", melbourne(5, 9), hubspot_owner_id="o3", hs_task_subject="Jo's task")
    return fake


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
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd"),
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


def groups(tasks: list[dict[str, Any]]) -> list[tuple[str, str]]:
    return [(task["id"], task["group"]) for task in tasks]


# --- Mine -----------------------------------------------------------------------------------------


async def test_mine_lists_my_open_tasks_of_any_date_in_five_groups_then_done_lately(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await tasks_of(client)
    assert (found["view"], found["state"], found["sentence"], found["team_state"]) == (
        "mine",
        "ok",
        None,
        None,
    )
    assert groups(found["tasks"]) == [
        ("501", "overdue"),
        ("502", "today"),
        ("503", "this_week"),  # Sunday night, Melbourne time: the week's last day
        ("504", "later"),  # Monday in Melbourne, though still Sunday in UTC
        ("505", "no_date"),
    ]
    assert [task["due"] for task in found["tasks"]] == [
        "2026-11-02",
        "2026-11-04",
        "2026-11-08",
        "2026-11-09",
        None,
    ]
    assert groups(found["done"]) == [("506", "done")]  # 507 was done 25 days ago
    assert found["done"][0]["done_at"] == "2026-11-03T23:00:00Z"
    assert (found["more"], found["cap"], found["done_more"], found["done_days"]) == (0, 500, 0, 14)
    emailed = found["tasks"][0]
    assert emailed["subject"] == "Email [email left out] or ring [number left out]"
    assert (emailed["kind"], emailed["status"], emailed["can_change"]) == (
        "email",
        "NOT_STARTED",
        True,
    )
    assert emailed["owner"] == {"id": "o1", "name": "Mia Sample"}
    assert emailed["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
    assert emailed["hubspot_url"]
    assert found["tasks"][1]["kind"] == "call"
    no_date = found["tasks"][4]
    assert (no_date["due"], no_date["due_at"], no_date["company"]) == (None, None, None)
    assert found["checked_at"] == "2026-11-04T09:00:00Z"


async def test_no_email_address_or_phone_number_reaches_the_answer(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        for view in ("mine", "team", "assigned"):
            response = await client.get(TASKS, params={"view": view})
            assert response.status_code == 200
            assert "jo.sample@" not in response.text
            assert "0412" not in response.text
            assert "@" not in response.text


def test_this_week_ends_on_sunday_melbourne_time() -> None:
    def task(due: datetime | None) -> TaskItem:
        return TaskItem("1", "Call back", "call", "NOT_STARTED", None, due, "o1")

    wednesday, sunday = date(2026, 11, 4), date(2026, 11, 8)
    assert group_of(task(melbourne(3, 23, 59)), wednesday) == "overdue"
    assert group_of(task(melbourne(4, 0, 1)), wednesday) == "today"
    assert group_of(task(melbourne(5, 9)), wednesday) == "this_week"
    assert group_of(task(melbourne(8, 23, 59)), wednesday) == "this_week"
    assert group_of(task(melbourne(9, 0, 0)), wednesday) == "later"
    assert group_of(task(None), wednesday) == "no_date"
    assert group_of(task(melbourne(8, 12)), sunday) == "today"  # on a Sunday: no this week
    assert group_of(task(melbourne(9, 9)), sunday) == "later"
    # In winter time (UTC+10) too: Sunday 13 Jun 2027 ends at 2 pm UTC.
    june_9 = date(2027, 6, 9)  # a Wednesday
    assert group_of(task(datetime(2027, 6, 13, 13, 30, tzinfo=UTC)), june_9) == "this_week"
    assert group_of(task(datetime(2027, 6, 13, 14, 30, tzinfo=UTC)), june_9) == "later"


async def test_the_open_tasks_stop_at_500_and_keep_the_overdue_and_todays(world: World) -> None:
    fake = FakeHubSpot()
    for number in range(3):
        a_task(fake, str(800 + number), None)
    for number in range(30):
        a_task(fake, str(1000 + number), melbourne(3, 9) - timedelta(days=number))
    for number in range(10):
        a_task(fake, str(1100 + number), melbourne(4, 9, number))
    for number in range(560):  # from Monday on
        a_task(fake, str(2000 + number), melbourne(9, 9) + timedelta(hours=number))
    world.app.state.hubspot_provider = lambda: fake
    world.app.state.meeting_source = DayMeetings(meetings=[]).source()
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await tasks_of(client)
    assert len(found["tasks"]) == 500
    assert found["more"] == 103  # the page says "Showing the first 500 tasks."
    shown = [task["group"] for task in found["tasks"]]
    assert (shown.count("overdue"), shown.count("today"), shown.count("later")) == (30, 10, 460)
    assert "no_date" not in shown  # with no due date: left out first
    assert found["tasks"][0]["id"] == "1029"  # the oldest overdue is kept
    assert found["tasks"][-1]["id"] == "2459"  # only the furthest ahead are left out


# --- My team --------------------------------------------------------------------------------------


async def test_my_team_lists_my_teams_open_tasks_and_only_mine_can_change(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await tasks_of(client, view="team")
    assert (found["state"], found["team_state"], found["sentence"]) == ("ok", "ready", None)
    shown = {task["id"]: (task["owner"]["name"], task["can_change"]) for task in found["tasks"]}
    assert shown == {
        "501": ("Mia Sample", True),
        "502": ("Mia Sample", True),
        "503": ("Mia Sample", True),
        "504": ("Mia Sample", True),
        "505": ("Mia Sample", True),
        "508": ("Lee Sample", False),  # read-only: "Only Lee Sample can change this task."
    }
    assert found["done"] == []  # Done lately is Mine's
    assert groups(found["tasks"]) == [
        ("501", "overdue"),
        ("502", "today"),
        ("508", "this_week"),  # Thursday, before my Sunday task
        ("503", "this_week"),
        ("504", "later"),
        ("505", "no_date"),
    ]


async def test_my_team_is_empty_with_words_when_im_in_no_team(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "sam", owner="o4") as (client, _):
        found = await tasks_of(client, view="team")
    assert (found["state"], found["team_state"], found["tasks"]) == ("ok", "no_team", [])
    assert found["sentence"] == "You aren't in a HubSpot team yet, so My team is empty."
    assert hubspot.calls == []  # nothing to read


# --- Assigned by me -------------------------------------------------------------------------------


def write_of(subject: str, steps: list[dict[str, Any]], **request: Any) -> HubSpotWrite:
    return HubSpotWrite(
        app="companies",
        subject=subject,
        status="done",
        plan={"kind": "activity", "request": {"owner_id": "o1", **request}},
        result={"steps": steps},
    )


def made(number: int, task_id: str, status: str = "done") -> dict[str, Any]:
    return {"step": f"task:{number}", "status": status, "hubspot_id": task_id}


FOR_JO = {"owner_id": "o3"}
FLOOR_PLAN = {"company_key": "201", "subject": "Send Jo the floor plan", "due": "2026-11-06"}


async def test_assigned_by_me_lists_only_tasks_contour_made_in_my_name_for_someone_else(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    for task_id, owner in (("510", "o2"), ("511", "o2"), ("512", "o2"), ("514", "o1")):
        a_task(hubspot, task_id, melbourne(6, 9), hubspot_owner_id=owner)
    a_task(hubspot, "513", melbourne(6, 9), hubspot_owner_id="o2", **done_at(melbourne(4, 9)))
    a_task(hubspot, "515", melbourne(6, 9), hubspot_owner_id="o3")
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        my_note, their_note = a_note(mia.id, START, "Rang"), a_note(None, START, "Rang")
        sent = form("9301", "sent", sent_by=mia.id)
        my_note.id, their_note.id, sent.id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        other = uuid.uuid4()  # someone else's account
        await add(world, my_note, their_note, sent)
        await add(
            world,
            # My call log's follow-ups: one for Lee (shows), one for me (not given anyone), one
            # Lee has done since (not open), and one that didn't land (no id).
            write_of(
                f"call_note:{my_note.id}",
                [made(1, "510"), made(2, "502"), made(3, "513"), made(4, "", "failed")],
                tasks=[{"owner_id": "o2"}, {"owner_id": None}, {"owner_id": "o2"}, {}],
            ),
            # A pre-read I sent: Lee's task shows; the FYI task isn't a task given.
            write_of(
                f"meeting_form:{sent.id}:1",
                [made(1, "511"), {"step": "fyi", "status": "done", "hubspot_id": "512"}],
                tasks=[{"owner_id": "o2"}],
            ),
            # Given to Jo, but HubSpot has it as mine now: not given anyone.
            write_of(f"assistant_task:{mia.id.hex}:card-9", [made(1, "514")], tasks=[FOR_JO]),
            # Someone else's call log, and someone else's Assistant task: not mine.
            write_of(f"call_note:{their_note.id}", [made(1, "515")], tasks=[FOR_JO]),
            write_of(f"assistant_task:{other.hex}:card-1", [made(1, "509")], tasks=[FOR_JO]),
        )
        given = await client.post(
            TASKS,
            json={**FLOOR_PLAN, "owner_id": "o3"},
            headers={"Idempotency-Key": "card-1"},
        )
        assert given.status_code == 201, given.text
        jo_task = next(step["hubspot_id"] for step in given.json()["steps"])
        found = await tasks_of(client, view="assigned")
    assert (found["view"], found["state"], found["team_state"]) == ("assigned", "ok", None)
    shown = {task["id"]: (task["owner"]["name"], task["can_change"]) for task in found["tasks"]}
    assert shown == {
        jo_task: ("Jo Sample", False),
        "510": ("Lee Sample", False),
        "511": ("Lee Sample", False),
    }
    assert found["done"] == [] and found["more"] == 0


async def test_a_pre_read_sent_again_by_a_teammate_gives_the_tasks_of_that_send_as_theirs(
    world: World, hubspot: FakeHubSpot
) -> None:
    """Mia sends a pre-read to Lee; Lee sends it again to Jo (in another team). Jo's task is
    Lee's to see as given, not Mia's, though Mia sent the pre-read first."""
    await a_copy(world)
    pre_read = a_draft()
    await add(world, pre_read)
    before = set(hubspot.tasks)

    def made_for(owner: str) -> str:
        [task_id] = [
            task_id
            for task_id, task in hubspot.tasks.items()
            if task_id not in before and task.properties.get("hubspot_owner_id") == owner
        ]
        return task_id

    async def send(client: httpx.AsyncClient, owner: str) -> None:
        body = {"owner_ids": [owner], "emails": [], "email_them": False}
        sent = await client.post(f"{FORMS}/{pre_read.id}/send", json=body)
        assert sent.status_code == 200, sent.text

    async with (
        signed_in(world, "mia", owner="o1") as (mias, mia),
        signed_in(world, "lee", owner="o2") as (lees, lee),
    ):
        await send(mias, "o2")
        await send(lees, "o3")
        lee_task, jo_task = made_for("o2"), made_for("o3")
        mine = await tasks_of(mias, view="assigned")
        theirs = await tasks_of(lees, view="assigned")
        lee_opens = await lees.get(f"{TASKS}/{jo_task}")
        mia_opens = await mias.get(f"{TASKS}/{jo_task}")
        mia_opens_lees = await mias.get(f"{TASKS}/{lee_task}")
    assert [task["id"] for task in mine["tasks"]] == [lee_task]  # not Jo's: Lee gave that one
    assert [(task["id"], task["owner"]["name"]) for task in theirs["tasks"]] == [
        (jo_task, "Jo Sample")
    ]
    assert lee_opens.status_code == 200, lee_opens.text
    assert lee_opens.json()["made_by"] == "Lee Sample"
    assert (mia_opens.status_code, mia_opens.json()["code"]) == (403, "task_not_open")
    assert mia_opens_lees.status_code == 200, mia_opens_lees.text
    assert mia_opens_lees.json()["made_by"] == "Mia Sample"
    # The pre-read keeps who first sent it to each person, for Today too.
    async with world.factory() as session:
        stored = await session.get(MeetingForm, pre_read.id)
    assert stored is not None
    assert {line["owner_id"]: line["by"] for line in stored.sent_to} == {
        "o2": str(mia.id),
        "o3": str(lee.id),
    }


async def test_assigned_by_me_reads_every_task_i_gave_so_done_ones_take_no_room(
    world: World,
) -> None:
    """600 tasks given to Lee in one go: the first 60 are done since, the other 540 are open.
    All 600 are read, so the page lists 500 open ones and says 40 more."""
    fake = FakeHubSpot()
    for number in range(1, 601):
        done = done_at(melbourne(4, 9)) if number <= 60 else {}
        a_task(fake, str(3000 + number), melbourne(6, 9), hubspot_owner_id="o2", **done)
    world.app.state.hubspot_provider = lambda: fake
    world.app.state.meeting_source = DayMeetings(meetings=[]).source()
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, mia):
        await add(
            world,
            write_of(
                f"assistant_task:{mia.id.hex}:card-600",
                [made(number, str(3000 + number)) for number in range(1, 601)],
                tasks=[{"owner_id": "o2"}] * 600,
            ),
        )
        found = await tasks_of(client, view="assigned")
    shown = {task["id"] for task in found["tasks"]}
    assert (len(shown), found["more"]) == (500, 40)
    assert "3061" in shown and "3560" in shown  # the open ones, newest given first
    assert {"3001", "3060", "3561"}.isdisjoint(shown)  # done ones, and the open ones past 500
    assert fake.calls.count("search_tasks") == 6  # 600 ids, 100 a search


# --- Kept for 5 minutes, and changes made here show at once ---------------------------------------


async def test_each_view_is_kept_5_minutes_and_sync_reads_at_most_once_a_minute(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        await tasks_of(client)
        mine = len(hubspot.calls)  # what reading Mine asks HubSpot
        assert hubspot.calls.count("search_tasks") == 4  # by Sunday, later, no date, done lately
        await tasks_of(client)
        await tasks_of(client, fresh="true")  # Sync inside a minute: the copy
        assert len(hubspot.calls) == mine
        await tasks_of(client, view="team")  # another view: its own read
        team = len(hubspot.calls) - mine
        assert team > 0
        world.clock.advance(minutes=1)
        await tasks_of(client, fresh="true")  # Sync a minute later: read again
        assert len(hubspot.calls) == 2 * mine + team
        world.clock.advance(minutes=4, seconds=59)
        await tasks_of(client)  # Mine was read 4:59 ago: the copy
        assert len(hubspot.calls) == 2 * mine + team
        await tasks_of(client, view="team")  # My team was read 5:59 ago: read again
        assert len(hubspot.calls) == 2 * mine + 2 * team


async def test_done_and_open_again_show_at_once_on_tasks_and_today(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        await tasks_of(client)
        await tasks_of(client, view="team")
        calls = len(hubspot.calls)
        assert (await client.post(f"{TASKS}/501/done")).status_code == 204
        mine, team = await tasks_of(client), await tasks_of(client, view="team")
        assert "501" not in {task["id"] for task in mine["tasks"] + team["tasks"]}
        assert [task["id"] for task in mine["done"]] == ["501", "506"]  # newest done first
        assert mine["done"][0]["done_at"] == "2026-11-04T09:00:00Z"
        assert mine["done"][0]["company"] == {"key": "201", "name": "Sample Logistics Pty Ltd"}
        assert len(hubspot.calls) == calls + 2  # the Done read the task, then sent it
        # HubSpot's search may still show it open for a while: a read then keeps the change.
        hubspot.tasks["501"].properties["hs_task_status"] = "NOT_STARTED"
        world.clock.advance(minutes=1)
        again = await tasks_of(client, fresh="true")
        assert "501" not in {task["id"] for task in again["tasks"]}
        hubspot.tasks["501"].properties["hs_task_status"] = "COMPLETED"
        assert (await client.post(f"{TASKS}/501/reopen")).status_code == 204
        mine = await tasks_of(client)
        assert groups(mine["tasks"])[0] == ("501", "overdue")
        assert [task["id"] for task in mine["done"]] == ["506"]
        today = await client.get(TODAY)
        assert "501" in {task["id"] for task in today.json()["tasks"]}


async def test_a_new_task_for_a_teammate_shows_at_once_in_assigned_and_my_team(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    hubspot.search_lag = 10  # HubSpot's search won't show the new task for a while
    async with signed_in(world, "mia", owner="o1") as (client, _):
        assert (await tasks_of(client, view="assigned"))["tasks"] == []
        await tasks_of(client, view="team")
        given = await client.post(
            TASKS, json={**FLOOR_PLAN, "owner_id": "o2"}, headers={"Idempotency-Key": "card-2"}
        )
        assert given.status_code == 201, given.text
        made_id = given.json()["steps"][0]["hubspot_id"]
        assigned = await tasks_of(client, view="assigned")
        team = await tasks_of(client, view="team")
    [shown] = assigned["tasks"]
    assert (shown["id"], shown["owner"]["name"], shown["group"], shown["can_change"]) == (
        made_id,
        "Lee Sample",
        "this_week",
        False,
    )
    assert made_id in {task["id"] for task in team["tasks"]}


# --- Who may see it -------------------------------------------------------------------------------


async def test_the_route_needs_the_call_logs_or_the_meetings_tick_and_a_viewer_may_read(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    async with signed_in(world, "pat", owner="o1", features=("companies.companies",)) as (
        client,
        _,
    ):
        refused = await client.get(TASKS)
    assert refused.status_code == 403
    assert refused.json()["code"] == "feature_not_allowed"
    async with signed_in(world, "val", owner="o1", role="viewer") as (client, _):
        found = await tasks_of(client)
        assert len(found["tasks"]) == 5
        assert not any(task["can_change"] for task in found["tasks"] + found["done"])
        moved = await client.post(f"{TASKS}/502/done")
        assert moved.status_code == 403
    async with world.browser() as stranger:
        assert (await stranger.get(TASKS)).status_code == 401
    bad = await tasks_of_status(world, view="everyone")
    assert bad == 422


async def tasks_of_status(world: World, **params: Any) -> int:
    async with signed_in(world, "kim", owner="o1") as (client, _):
        return (await client.get(TASKS, params=params)).status_code


async def test_no_hubspot_user_gets_todays_state_and_assigned_by_me_still_shows(
    world: World, hubspot: FakeHubSpot
) -> None:
    await a_copy(world)
    a_task(hubspot, "516", melbourne(6, 9), hubspot_owner_id="o2")
    async with signed_in(world, "dee", owner=None) as (client, dee):
        async with world.factory() as db:
            await db.execute(update(User).where(User.id == dee.id).values(no_hubspot_user=True))
            await db.commit()
        await add(
            world,
            write_of(
                f"assistant_task:{dee.id.hex}:card-3", [made(1, "516")], tasks=[{"owner_id": "o2"}]
            ),
        )
        mine = await tasks_of(client)
        team = await tasks_of(client, view="team")
        assert hubspot.calls == []  # Mine and My team ask HubSpot nothing
        assigned = await tasks_of(client, view="assigned")
    assert (mine["state"], mine["sentence"], mine["tasks"], mine["done"]) == ("none", None, [], [])
    assert (team["state"], team["sentence"], team["tasks"]) == ("none", None, [])
    assert assigned["state"] == "ok"
    assert [task["id"] for task in assigned["tasks"]] == ["516"]


async def test_no_link_no_hubspot_and_a_failed_read_get_their_words(
    world: World, settings: dict[str, Any]
) -> None:
    await make_platform_admin(world)
    async with signed_in(world, "nia", owner=None) as (client, _):
        off = await tasks_of(client)
        world.app.state.hubspot_provider = lambda: our_tasks()
        world.app.state.meeting_source = DayMeetings(meetings=[]).source()
        unlinked = await tasks_of(client)
    assert (off["state"], off["sentence"]) == (
        "off",
        "HubSpot isn't connected yet, so your tasks can't show.",
    )
    assert (unlinked["state"], unlinked["tasks"]) == ("no_owner", [])
    assert unlinked["sentence"] == (
        "Your account isn't linked to HubSpot yet, so your tasks can't show. Ask Al Khair to "
        "link it."
    )
    down = FakeHubSpot()
    down.fail["search_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")]
    world.app.state.hubspot_provider = lambda: down
    async with signed_in(world, "mia", owner="o1") as (client, _):
        failed = await tasks_of(client)
    assert (failed["state"], failed["tasks"]) == ("failed", [])
    assert failed["sentence"] == (
        "HubSpot didn't answer, so your tasks can't show yet. Try Sync in a minute."
    )
