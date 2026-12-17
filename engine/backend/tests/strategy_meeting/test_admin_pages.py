"""The Strategy meeting on Admin's pages (PLAN-V38 T7-2, choice 42), through the real routes, on
Part 4's made-up week (`meeting_world.py`), with the fake AI, the fake HubSpot and the log email
sender:

- a person's Activity page ("Sent") shows the meetings they started, the minutes they sent (Start
  meeting, End and Send, as the chair does them) and the status updates they saved;
- the Data tab lists every Strategy meeting table, read only, each with its screen, and each opens
  and sorts by every column it can sort by, on real rows.

Made-up names only (Northwind, Jo Sample).
"""

from collections.abc import Iterator
from datetime import date
from typing import Any

import pytest

from apps.strategy_meeting.tables import Update
from tests.core.auth_world import World
from tests.core.hubspot_fake import FakeHubSpot
from tests.dashboards.ai_fakes import FakeClaude
from tests.strategy_meeting.helpers import add, as_person
from tests.strategy_meeting.meeting_world import a_hubspot, a_week, fake_ai, ok
from tests.strategy_meeting.test_send_api import ended, keys

pytestmark = pytest.mark.integration

TABLES = "/api/v1/data/tables"
SCREENS = {
    "strategy_meeting.projects": ("/strategy-meeting", "Key projects"),
    "strategy_meeting.project_changes": ("/strategy-meeting", "Key projects"),
    "strategy_meeting.updates": ("/strategy-meeting/updates", "Status updates"),
    "strategy_meeting.update_fields": (None, None),
    "strategy_meeting.reminders": (None, None),
    "strategy_meeting.meetings": ("/strategy-meeting/minutes", "Minutes"),
    "strategy_meeting.meeting_projects": (None, None),
    "strategy_meeting.notes": (None, None),
    "strategy_meeting.actions": ("/strategy-meeting/actions", "Actions"),
    "strategy_meeting.agreed_changes": (None, None),
    "strategy_meeting.sends": (None, None),
    "strategy_meeting.findings": (None, None),
    "strategy_meeting.written_ahead": (None, None),
}


@pytest.fixture
def ai(world: World) -> Iterator[FakeClaude]:
    yield from fake_ai(world)


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    return a_hubspot(world)


async def sent_by(world: World, user_id: str) -> list[tuple[str, str | None, str | None]]:
    async with as_person(world, "alkhair") as admin:
        answer = await admin.get(f"/api/v1/people/{user_id}/activity/sent")
    assert answer.status_code == 200, answer.text
    return [(item["what"], item["detail"], item["state"]) for item in answer.json()["items"]]


async def test_a_meeting_started_and_its_minutes_sent_show_on_the_chairs_activity(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)  # started at 9:30 am, then ended
    world.clock.advance(minutes=50)
    await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    # Jo saved a status update for the next meeting: it shows on Jo's page, not the chair's.
    world.clock.advance(hours=3)
    await add(
        world,
        Update(
            project_id=week.projects["contoso"].id,
            meeting_on=date(2026, 12, 22),
            owner_id=week.people["jo"].id,
            state="draft",  # changed since it was saved: its last save still shows
            choice="own",
            own_text="Workshop booked",
            saved_text="Workshop booked",
            saved_by=week.people["jo"].id,
            saved_at=world.clock.now,
        ),
        Update(  # a draft never saved isn't on it
            project_id=week.projects["fabrikam"].id,
            meeting_on=date(2026, 12, 22),
            owner_id=week.people["jo"].id,
        ),
    )
    assert await sent_by(world, week.id("chair")) == [
        ("Strategy meeting", "15 Dec 2026", "Minutes sent"),
        ("Strategy meeting", "15 Dec 2026", "Meeting started"),
        # The meeting before, on 8 Dec, chaired and sent by the same person.
        ("Strategy meeting", "8 Dec 2026", "Minutes sent"),
        ("Strategy meeting", "8 Dec 2026", "Meeting started"),
    ]
    assert await sent_by(world, week.id("jo")) == [
        ("Contoso level 3", "For the meeting on 22 Dec 2026", "Status update saved")
    ]
    assert await sent_by(world, week.id("second")) == []  # never chaired one


async def test_an_open_meeting_shows_as_started_and_its_minutes_only_once_sent(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    meeting: dict[str, Any] = await ok(world, "chair", "POST", "/api/v1/strategy-meeting/meetings")
    assert meeting["id"]
    found = await sent_by(world, week.id("chair"))
    assert found[0] == ("Strategy meeting", "15 Dec 2026", "Meeting started")
    assert found.count(("Strategy meeting", "15 Dec 2026", "Minutes sent")) == 0


async def test_every_strategy_meeting_table_shows_on_the_data_tab_read_only(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    world.clock.advance(minutes=50)
    await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    async with as_person(world, "chair") as browser:  # the Data tab is the Platform admin's
        assert (await browser.get(TABLES)).status_code == 403
    async with as_person(world, "alkhair") as admin:
        listed = (await admin.get(TABLES)).json()
        ours = [table for table in listed if table["group"] == "Strategy meeting"]
        assert [table["table"] for table in ours] == list(SCREENS)
        for table in ours:
            name = table["table"]
            assert (table["screen"], table["screen_label"]) == SCREENS[name], name
            assert table["editable"] is False, name
            opened = await admin.get(f"{TABLES}/{name}")
            assert opened.status_code == 200, f"{name}: {opened.text}"
            for column in table["columns"]:
                if column["sortable"]:
                    params = {"sort": column["key"], "order": "asc"}
                    again = await admin.get(f"{TABLES}/{name}", params=params)
                    assert again.status_code == 200, f"{name}.{column['key']}: {again.text}"
        meetings = (await admin.get(f"{TABLES}/strategy_meeting.meetings")).json()
        assert meetings["total"] == 2  # 8 Dec's and 15 Dec's
        sends = (await admin.get(f"{TABLES}/strategy_meeting.sends")).json()
        assert sends["total"] > 0, "the minutes' sends are kept"
        copies = await admin.get(
            f"{TABLES}/strategy_meeting.meeting_projects", params={"q": "north"}
        )
        assert "Northwind fit-out" in copies.text
