"""Meeting settings (PLAN-V38 T1-3, choice 6), through the real routes and the test database.

- a person with the Run tick saves the meeting's own settings, and nothing else;
- saving again, still every two weeks on the same day, never moves the fortnight (T1-6);
- a Viewer with the tick, and a person with the other tick only, change nothing;
- someone with neither tick is refused by the tab's own name;
- only the Platform admin changes the field map, and the pop-up says where the status update is
  saved;
- the minutes go only to accounts with a Contour address, picked by name, from a list for the
  Run tick of every active account with one: its name and that address, nothing else.

Made-up people and addresses only.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest

from core.auth.models import User
from core.prefs.service import effective_settings
from tests.core.auth_world import World, make_platform_admin
from tests.strategy_meeting.helpers import API, JOIN, RUN, as_person, person

pytestmark = pytest.mark.integration

MONDAY_NOON = datetime(2026, 12, 14, 1, 0, tzinfo=UTC)  # 12 pm on Monday 14 Dec in Melbourne
WEDNESDAY_NOON = datetime(2026, 12, 16, 1, 0, tzinfo=UTC)  # 12 pm on Wednesday 16 Dec
SETTINGS = f"{API}/settings"


def body(**changes: Any) -> dict[str, Any]:
    return {
        "day": "thursday",
        "time": "14:30",
        "every": "weekly",
        "remind": False,
        "minutes_to": [],
        **changes,
    }


async def saved(world: World) -> dict[str, Any]:
    async with world.factory() as db:
        settings = await effective_settings(db)
    return {
        "day": settings.strategy_meeting_day,
        "time": settings.strategy_meeting_time,
        "every": settings.strategy_meeting_every,
        "count_from": settings.strategy_meeting_count_from,
        "remind": settings.strategy_meeting_remind,
        "minutes_to": settings.strategy_meeting_minutes_to,
        "status": settings.strategy_meeting_field_status,
    }


async def test_the_run_tick_saves_the_meetings_own_settings(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "chair", [RUN])
    jo = await person(world, "jo.sample", [JOIN])
    async with as_person(world, "chair") as browser:
        before = await browser.get(SETTINGS)
        assert before.status_code == 200, before.text
        assert before.json() | {"next_meeting_at": None} == {
            "day": "tuesday",
            "time": "09:00",
            "every": "weekly",
            "time_zone": "Australia/Melbourne",
            "next_meeting_on": "2026-12-15",
            "next_meeting_at": None,
            "remind": True,
            "minutes_to": [],
            "saved_to": "The status update is kept in Contour HQ.",
            "can_change": True,
        }
        answer = await browser.put(
            SETTINGS, json=body(every="every_two_weeks", minutes_to=[str(jo.id)])
        )
    assert answer.status_code == 200, answer.text
    shown = answer.json()
    assert shown["minutes_to"] == [{"id": str(jo.id), "name": "Jo Sample"}]
    assert (shown["next_meeting_on"], shown["next_meeting_at"]) == (
        "2026-12-17",
        "2026-12-17T03:30:00Z",  # 2:30 pm in Melbourne
    )
    assert await saved(world) == {
        "day": "thursday",
        "time": "14:30",
        "every": "every_two_weeks",
        "count_from": "2026-12-17",  # the weeks count from the next meeting
        "remind": False,
        "minutes_to": ["jo.sample@contourinteriors.com.au"],
        "status": None,
    }
    async with as_person(world, "chair") as browser:  # weekly again clears the count
        assert (await browser.put(SETTINGS, json=body())).status_code == 200
    assert (await saved(world))["count_from"] is None


async def test_saving_again_every_two_weeks_on_the_same_day_keeps_the_fortnight(
    world: World,
) -> None:
    """The weeks count from Tuesday 15 Dec. On Wednesday 16 Dec the chair changes only the
    reminder: the next meeting stays Tuesday 29 Dec, never 22 Dec. A new day counts again."""
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "chair", [RUN])
    two_weekly = body(day="tuesday", time="09:00", every="every_two_weeks", remind=True)
    async with as_person(world, "chair") as browser:
        first = await browser.put(SETTINGS, json=two_weekly | {"first_meeting_on": "2026-12-15"})
    assert first.status_code == 200, first.text
    assert first.json()["next_meeting_on"] == "2026-12-15"

    world.clock.now = WEDNESDAY_NOON
    async with as_person(world, "chair") as browser:
        again = await browser.put(SETTINGS, json=two_weekly | {"remind": False})
    assert again.status_code == 200, again.text
    assert again.json()["next_meeting_on"] == "2026-12-29"
    assert (await saved(world))["count_from"] == "2026-12-15"

    async with as_person(world, "chair") as browser:
        moved = await browser.put(SETTINGS, json=two_weekly | {"day": "thursday"})
    assert moved.status_code == 200, moved.text
    assert moved.json()["next_meeting_on"] == "2026-12-17"  # the next Thursday counts
    assert (await saved(world))["count_from"] == "2026-12-17"


async def test_the_route_changes_nothing_but_the_meetings_own(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "chair", [RUN])
    before = await saved(world)
    async with as_person(world, "chair") as browser:
        sneaky = await browser.put(
            SETTINGS, json=body(strategy_meeting_field_status="sales_meeting_notes")
        )
        field_map = await browser.patch(
            "/api/v1/settings", json={"values": {"strategy_meeting_field_status": "notes"}}
        )
    assert sneaky.status_code == 422
    assert field_map.status_code == 403  # the field map is the Platform admin's
    assert await saved(world) == before


async def test_only_the_platform_admin_changes_the_field_map(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "chair", [RUN])
    async with world.browser() as browser:
        assert (await browser.post("/api/v1/auth/login", json={
            "login": "alkhair", "password": "tulip harbour bicycle moonlight"
        })).status_code == 200  # fmt: skip
        answer = await browser.patch(
            "/api/v1/settings",
            json={"values": {"strategy_meeting_field_status": "sales_meeting_notes"}},
        )
        assert answer.status_code == 200, answer.text
    async with as_person(world, "chair") as browser:
        shown = (await browser.get(SETTINGS)).json()
    assert shown["saved_to"] == "The status update is saved to HubSpot's Sales Meeting Notes."


async def test_a_viewer_or_the_other_tick_changes_nothing(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "vera", [RUN], role="viewer")
    await person(world, "jo.sample", [JOIN])
    before = await saved(world)
    async with as_person(world, "vera") as browser:
        assert (await browser.get(SETTINGS)).json()["can_change"] is False
        refused = await browser.put(SETTINGS, json=body())
    assert refused.status_code == 403
    assert refused.json()["code"] == "viewer_read_only"
    async with as_person(world, "jo.sample") as browser:
        assert (await browser.get(SETTINGS)).json()["can_change"] is False
        refused = await browser.put(SETTINGS, json=body())
    assert refused.status_code == 403
    assert refused.json()["code"] == "feature_not_allowed"
    assert await saved(world) == before


async def test_someone_with_neither_tick_is_refused_by_the_tabs_name(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "sam", ["dashboards.strategy"])  # the report's tick opens no page here
    async with as_person(world, "sam") as browser:
        for answer in (await browser.get(SETTINGS), await browser.get(f"{API}/now")):
            assert answer.status_code == 403
            assert answer.json()["detail"] == (
                "You don't have access to Strategy meeting. Ask Al Khair to turn it on."
            )


async def test_the_minutes_go_only_to_contour_addresses_picked_by_name(world: World) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    await person(world, "chair", [RUN])
    pat = await person(world, "pat", [JOIN], domain="example.test")
    before = await saved(world)
    async with as_person(world, "chair") as browser:
        outside = await browser.put(SETTINGS, json=body(minutes_to=[str(pat.id)]))
        unknown = await browser.put(SETTINGS, json=body(minutes_to=[str(uuid.uuid4())]))
        wrong_day = await browser.put(
            SETTINGS, json=body(every="every_two_weeks", first_meeting_on="2026-12-15")
        )
        past = await browser.put(
            SETTINGS, json=body(every="every_two_weeks", first_meeting_on="2026-12-10")
        )
    assert (outside.status_code, outside.json()["code"]) == (422, "meeting_settings_invalid")
    assert outside.json()["detail"] == (
        "Pat Sample has no Contour address, so they can't get the minutes."
    )
    assert "example.test" not in outside.text  # never an address on screen
    assert unknown.json()["detail"] == "Someone picked isn't on the team any more. Pick again."
    assert wrong_day.json()["detail"] == "Pick a Thursday for the first meeting."
    assert past.json()["detail"] == "Pick today or a later day for the first meeting."
    assert await saved(world) == before


async def test_the_run_tick_picks_from_active_accounts_with_a_contour_address(
    world: World,
) -> None:
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)  # at example.test: not a Contour address
    chair = await person(world, "chair", [RUN])
    jo = await person(world, "jo.sample", [JOIN], owner="301")
    await person(world, "pat", [JOIN], domain="example.test")
    vera = await person(world, "vera", [RUN], role="viewer")
    left = await person(world, "kim.sample", [JOIN])
    async with world.factory() as db:  # Kim left: her account is turned off
        found = await db.get(User, left.id)
        assert found is not None
        found.active = False
        await db.commit()
    people = f"{SETTINGS}/people"
    async with as_person(world, "chair") as browser:
        listed = await browser.get(people)
    assert listed.status_code == 200, listed.text
    assert listed.json() == {
        "people": [
            {"id": str(chair.id), "name": "Chair Sample", "email": "chair@contourinteriors.com.au"},
            {
                "id": str(jo.id),
                "name": "Jo Sample",
                "email": "jo.sample@contourinteriors.com.au",
            },
            {"id": str(vera.id), "name": "Vera Sample", "email": "vera@contourinteriors.com.au"},
        ]
    }
    async with as_person(world, "vera") as browser:  # a Viewer with the tick reads it
        assert (await browser.get(people)).json() == listed.json()
    async with as_person(world, "jo.sample") as browser:  # the Join tick alone doesn't
        refused = await browser.get(people)
    assert (refused.status_code, refused.json()["code"]) == (403, "feature_not_allowed")
