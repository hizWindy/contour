"""Start meeting, the steps and End (PLAN-V38 T4-1, choices 7, 23 and 24) through the real routes,
on the test database, with the fake AI and the fake HubSpot.

- Only the Run tick starts, moves and ends a meeting. The Join tick reads it, a Viewer changes
  nothing, and anyone else is refused.
- One open meeting at a time: a second Start is refused with the open one's id, and a second
  chair's browser sees the same meeting, on the same step.
- The order: Last meeting's actions first ("Agreed on Tue 8 Dec · 1 of 3 done"), then Talk about
  these first, then each section.
- Next marks a project discussed; Nothing to discuss moves on without the mark.
- End keeps the list as it stood when the meeting started, and sends nothing.
- Each project shows where it is, its news and what changed since the meeting before, by Key
  projects' own code, and the meeting's read says which voice Talk uses.
- Who came starts with the team only: an owner's account without a tick, or a Viewer, isn't in
  it, and gets no email.
- A change changed back to the value it had is dropped, never kept as "29 Jan to 29 Jan".

Made-up people and deals only (Northwind, Jo Sample).
"""

from collections.abc import Iterator
from datetime import date

import pytest

from apps.strategy_meeting.tables import AgreedChange, MeetingProject, Project, WrittenAhead
from core.email.sender import log_sender
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotWrite
from core.prefs.models import Setting
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot
from tests.dashboards.ai_fakes import FakeClaude, set_settings
from tests.strategy_meeting.helpers import API, JOIN, as_person, person
from tests.strategy_meeting.meeting_world import (
    MEETINGS,
    a_hubspot,
    a_week,
    call,
    fake_ai,
    ok,
    started,
)

pytestmark = pytest.mark.integration


@pytest.fixture
def ai(world: World) -> Iterator[FakeClaude]:
    yield from fake_ai(world)


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    return a_hubspot(world)


async def test_only_the_run_tick_starts_moves_and_ends_a_meeting(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    await a_week(world)
    for login, code in (
        ("jo.sample", "feature_not_allowed"),
        ("vera", "viewer_read_only"),
        ("outsider", "feature_not_allowed"),
    ):
        refused = await call(world, login, "POST", MEETINGS)
        assert (refused.status_code, refused.json()["code"]) == (403, code), login
    meeting = await started(world)
    one = f"{MEETINGS}/{meeting['id']}"

    watched = await ok(world, "jo.sample", "GET", f"{MEETINGS}/current")  # Join reads it
    assert (watched["meeting"]["id"], watched["can_run"]) == (meeting["id"], False)
    assert (await call(world, "outsider", "GET", f"{MEETINGS}/current")).status_code == 403
    for login in ("jo.sample", "vera"):
        for method, path in (("PUT", f"{one}/step"), ("POST", f"{one}/end")):
            body = {"json": {"at_step": 1}} if method == "PUT" else {}
            assert (await call(world, login, method, path, **body)).status_code == 403

    ended = await ok(world, "chair", "POST", f"{one}/end")
    assert ended["state"] == "ended" and ended["can_send"] is True


async def test_one_meeting_at_a_time_and_a_second_chair_sees_the_same_one(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    meeting = await started(world)
    again = await call(world, "second.chair", "POST", MEETINGS)
    assert again.status_code == 409
    assert (again.json()["code"], again.json()["meeting_id"]) == ("meeting_open", meeting["id"])

    async with as_person(world, "chair") as chair:
        moved = await chair.put(
            f"{MEETINGS}/{meeting['id']}/step",
            json={"at_step": 2, "project_id": week.project("fabrikam"), "mark": "discussed"},
        )
        assert moved.status_code == 200, moved.text
    seen = await ok(world, "second.chair", "GET", f"{MEETINGS}/current")
    assert seen["meeting"]["id"] == meeting["id"]
    assert (seen["meeting"]["at_step"], seen["meeting"]["step_words"]) == (2, "3 of 4")
    assert seen["meeting"]["so_far"]["words"] == "1 of 3 discussed · 0 actions"
    assert len(await all_rows(world, MeetingProject)) == 3


async def test_the_order_opens_on_last_meetings_actions_then_what_is_talked_about_first(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    cards = (await ok(world, "chair", "GET", f"{API}/projects"))["cards"]
    meeting = await started(world)
    assert (meeting["at_step"], meeting["steps"], meeting["step_words"]) == (0, 4, "1 of 4")
    assert meeting["started_words"] == "Started 9:30 am"
    last = meeting["last"]
    assert (last["meeting_on"], last["words"], last["done"], last["total"]) == (
        "2026-12-08",
        "Agreed on Tue 8 Dec · 1 of 3 done",
        1,
        3,
    )
    assert [
        (item["step"], item["deal_name"], item["group"], item["flags"]) for item in meeting["items"]
    ] == [
        (1, "Fabrikam store", "first", ["Contract by passed 12 days ago.", "No next action."]),
        (2, "Northwind fit-out", "first", ["Its next action is 5 days late."]),
        (3, "Contoso level 3", "first", ["No next action."]),
    ]
    # It starts with Key projects' own cards, in their order, each with its reasons.
    assert [(item["project_id"], item["flags"]) for item in meeting["items"]] == [
        (card["project_id"], [reason["words"] for reason in card["reasons"]]) for card in cards
    ]
    assert [(g["title"], g["first_step"], g["count"]) for g in meeting["groups"]] == [
        ("Last meeting's actions", 0, 3),
        ("Talk about these first", 1, 3),
    ]
    northwind = meeting["items"][1]
    assert [action["what"] for action in northwind["open_actions"]] == [
        "Book the site visit",
        "Send Northwind the test fit",
    ]
    assert {person["name"] for person in meeting["came"]} == {
        "Cam Chair",
        "Jo Sample",
        "Sam Sample",
    }
    assert meeting["so_far"]["hubspot_words"] == (
        "Nothing goes to HubSpot until you check the minutes and send."
    )
    assert week.last.meeting_on == date(2026, 12, 8)


async def test_next_marks_a_project_and_nothing_to_discuss_moves_on_without_it(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    meeting = await started(world)
    step = f"{MEETINGS}/{meeting['id']}/step"
    async with as_person(world, "chair") as chair:
        first = await chair.put(
            step, json={"at_step": 2, "project_id": week.project("fabrikam"), "mark": "discussed"}
        )
        second = await chair.put(
            step,
            json={
                "at_step": 3,
                "project_id": week.project("northwind"),
                "mark": "nothing_to_discuss",
            },
        )
        past = await chair.put(step, json={"at_step": 4})
        stranger = await chair.put(
            step,
            json={"at_step": 1, "project_id": str(week.last.id), "mark": "discussed"},
        )
    assert first.status_code == second.status_code == 200
    items = {item["deal_name"]: item for item in second.json()["items"]}
    assert (items["Fabrikam store"]["discussed"], items["Northwind fit-out"]["discussed"]) == (
        True,
        False,
    )
    assert items["Northwind fit-out"]["nothing_to_discuss"] is True
    assert second.json()["so_far"]["words"] == "1 of 3 discussed · 0 actions"
    assert (past.status_code, past.json()["code"]) == (422, "meeting_step_invalid")
    assert (stranger.status_code, stranger.json()["code"]) == (422, "meeting_project_invalid")


async def test_end_keeps_the_list_as_it_stood_and_sends_nothing(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    meeting = await started(world)
    async with world.factory() as db:  # the list and HubSpot's copy change after the start
        found = await db.get(Project, week.projects["contoso"].id)
        assert found is not None
        found.deal_name = "Contoso renamed"
        copy = await db.get(HubSpotDeal, "10")
        assert copy is not None
        copy.amount_aud = copy.amount_aud * 2 if copy.amount_aud else None
        await db.commit()
    minutes = await ok(world, "chair", "POST", f"{MEETINGS}/{meeting['id']}/end")
    assert minutes["projects"] == 3
    assert "Contoso level 3" in minutes["not_discussed"]
    again = await ok(world, "chair", "POST", f"{MEETINGS}/{meeting['id']}/end")  # ends once
    assert again["ended_at"] == minutes["ended_at"]
    shown = await ok(world, "jo.sample", "GET", f"{MEETINGS}/{meeting['id']}")
    contoso = next(item for item in shown["items"] if item["project_id"] == week.project("contoso"))
    assert (contoso["deal_name"], contoso["amount_cents"]) == ("Contoso level 3", 600_000_00)
    assert (await ok(world, "chair", "GET", f"{MEETINGS}/current"))["meeting"] is None
    moved = await call(
        world, "chair", "PUT", f"{MEETINGS}/{meeting['id']}/step", json={"at_step": 1}
    )
    assert (moved.status_code, moved.json()["code"]) == (409, "meeting_not_open")

    assert not [c for c in hubspot.calls if c.startswith(("create_", "update_"))]
    assert await all_rows(world, HubSpotWrite) == []
    assert log_sender().sent == []
    assert ai.asked == []  # AI is off: code's own summary
    assert minutes["summary"]["by"] == "code"
    assert minutes["summary"]["note"] == (
        "AI is off, so these are code's own points. Edit them as you like."
    )
    assert minutes["summary"]["lines"][0] == "0 of 3 projects discussed."


async def test_the_meetings_list_counts_each_meeting(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    await a_week(world)
    meeting = await started(world)
    await ok(world, "chair", "POST", f"{MEETINGS}/{meeting['id']}/end")
    listed = await ok(world, "jo.sample", "GET", MEETINGS)
    assert [item["meeting_on"] for item in listed["meetings"]] == ["2026-12-15", "2026-12-08"]
    last = listed["meetings"][1]
    assert (last["actions"], last["actions_done"], last["actions_on_time"]) == (3, 1, 1)
    assert listed["words"] == "1 since Tue 8 Dec · 1 of 3 actions on time"
    assert listed["can_run"] is False


async def test_each_project_shows_where_it_is_its_news_and_what_changed_since_the_last_meeting(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    northwind, contoso = week.projects["northwind"], week.projects["contoso"]
    async with world.factory() as db:
        found = await db.get(HubSpotCompany, "101")
        assert found is not None
        found.city = "Melbourne"
        db.add_all(
            [
                MeetingProject(  # the last meeting's copy: a lower value, this quarter's section
                    meeting_id=week.last.id,
                    project_id=northwind.id,
                    hubspot_deal_id="9",
                    deal_name="Northwind fit-out",
                    section="bd_now",
                    position=0,
                    amount_cents=2_000_000_00,
                    close_on=date(2027, 1, 29),
                ),
                MeetingProject(  # as it stands today: nothing changed
                    meeting_id=week.last.id,
                    project_id=contoso.id,
                    hubspot_deal_id="10",
                    deal_name="Contoso level 3",
                    section="bd_next",
                    position=1,
                    amount_cents=600_000_00,
                    close_on=date(2027, 3, 31),
                ),
                WrittenAhead(
                    kind="news",
                    subject=str(northwind.id),
                    project_id=northwind.id,
                    status="ready",
                    lines=["Northwind is hiring 40 people."],
                    ai_written=True,
                ),
                Setting(key="voice_tool", value="typing"),  # saved on the Settings page
            ]
        )
        await db.commit()
    await set_settings(world, ai_strategy_news_enabled=True)  # news shows only while it's on
    meeting = await started(world)
    items = {item["deal_name"]: item for item in meeting["items"]}
    moved = items["Northwind fit-out"]
    assert (moved["location"], moved["in_the_news"], moved["new"]) == ("Melbourne", True, False)
    assert moved["value_change_cents"] == 400_000_00
    assert [
        (c["kind"], c["from_cents"], c["to_cents"], c["from_section"], c["to_section"])
        for c in moved["changes"]
    ] == [
        ("value", 2_000_000_00, 2_400_000_00, None, None),
        ("section", None, None, "bd_now", "bd_next"),
    ]
    same = items["Contoso level 3"]
    assert (same["location"], same["in_the_news"], same["new"], same["changes"]) == (
        None,
        False,
        False,
        [],
    )
    added = items["Fabrikam store"]  # not on the last meeting's list
    assert (added["new"], [c["kind"] for c in added["changes"]]) == (True, ["new"])
    assert added["value_change_cents"] is None

    assert meeting["voice_tool"] == "typing"

    await set_settings(world, ai_strategy_news_enabled=False)  # off: no news mark, as Key projects
    shown = await ok(world, "chair", "GET", f"{MEETINGS}/{meeting['id']}")
    assert not [item["deal_name"] for item in shown["items"] if item["in_the_news"]]
    watched = await ok(world, "jo.sample", "GET", f"{MEETINGS}/current")
    assert watched["meeting"]["voice_tool"] == "typing"  # the Join tick alone: Talk knows it


async def test_with_no_meeting_before_nothing_shows_as_changed(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    async with world.factory() as db:  # the last meeting never was
        last = await db.get(type(week.last), week.last.id)
        assert last is not None
        await db.delete(last)
        db.add(Setting(key="voice_tool", value="browser_service"))
        await db.commit()
    meeting = await started(world)
    assert [(item["new"], item["changes"]) for item in meeting["items"]] == [(False, [])] * 3
    assert meeting["voice_tool"] == "browser_model"  # the service waits for its OK (PLAN-V18)


async def test_who_came_starts_with_the_team_only(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    await a_week(world)
    await person(world, "lee.sample", [], owner="301", name="Lee Sample")  # Jo's deals, no tick
    await person(world, "val.viewer", [JOIN], role="viewer", owner="302", name="Val Viewer")
    meeting = await started(world)
    team = {"Cam Chair", "Jo Sample", "Sam Sample"}
    assert {person["name"] for person in meeting["came"]} == team
    minutes = await ok(world, "chair", "POST", f"{MEETINGS}/{meeting['id']}/end")
    assert {part["person"]["name"] for part in minutes["outgoing"]["emails"]} == team


async def test_a_change_changed_back_is_dropped(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    meeting = await started(world)
    changes = f"{MEETINGS}/{meeting['id']}/changes"
    close = {"kind": "deal", "project_id": week.project("northwind"), "field": "close_date"}
    moved = await ok(world, "chair", "POST", changes, json={**close, "to_value": "2027-02-26"})
    assert [(c["from_value"], c["to_value"]) for c in moved["changes"]] == [
        ("Fri 29 Jan 2027", "Fri 26 Feb 2027")
    ]
    back = await ok(world, "chair", "POST", changes, json={**close, "to_value": "2027-01-29"})
    assert (back["changes"], back["so_far"]["changes"]) == ([], 0)
    assert await all_rows(world, AgreedChange) == []
    again = await call(world, "chair", "POST", changes, json={**close, "to_value": "2027-01-29"})
    assert (again.status_code, again.json()["code"]) == (422, "meeting_no_change")
