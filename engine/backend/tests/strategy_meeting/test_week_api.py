"""The meeting's week through the real routes (PLAN-V38 T1-5, choices 15, 21 and 41): the Now tile
and Home's card (`GET /strategy-meeting/now`), and Today's items, from made-up projects, updates,
meetings and actions on the test database.

- the day before: "Your updates for tomorrow" for each owner, the team's counts, the reminder on
  Today for an owner with a project not ready (not when the reminder is off), and "Minutes ready
  to send" for the Run tick;
- the day: "Strategy meeting today, 9:00 am", with Start meeting for the Run tick, and "now"
  once a meeting is open;
- late actions, and nothing at all for a Viewer;
- no AI and no HubSpot request when the tile or Today opens.

The week of 14 Dec 2026: the last meeting was Tuesday 8 Dec, the next is Tuesday 15 Dec, 9:00 am.
Made-up people and deals only (Northwind, Jo Sample).
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest

from apps.strategy_meeting.tables import Action, Meeting, Project, Update
from core import today_items
from core.api.deps import claude_dependency
from core.auth.features import effective_features, is_admin
from core.auth.models import User
from core.claude.client import claude_holder
from core.today_items import TodayAsk, TodayItemOut
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, JOIN, RUN, add, as_person, company, deal, person

pytestmark = pytest.mark.integration

MONDAY_NOON = datetime(2026, 12, 14, 1, 0, tzinfo=UTC)  # 12 pm on Monday 14 Dec in Melbourne
TUESDAY_EIGHT = datetime(2026, 12, 14, 21, 0, tzinfo=UTC)  # 8 am on Tuesday 15 Dec
LAST_STARTED = datetime(2026, 12, 7, 22, 0, tzinfo=UTC)  # 9 am on Tuesday 8 Dec
LAST_ENDED = datetime(2026, 12, 7, 23, 30, tzinfo=UTC)


async def a_week(world: World) -> dict[str, User]:
    """Jo owns a project never updated, Sam one updated since the last meeting, and Kim one with
    nothing new since its last update. A fourth project was taken off. The chair runs the
    meeting, and the last meeting's minutes aren't sent."""
    world.clock.now = MONDAY_NOON
    await make_platform_admin(world)
    people = {
        "jo": await person(world, "jo.sample", [JOIN], owner="301"),
        "sam": await person(world, "sam.sample", [JOIN], owner="302"),
        "kim": await person(world, "kim.sample", [JOIN], owner="304"),
        "chair": await person(world, "chair", [RUN]),
        "vera": await person(world, "vera", [JOIN], role="viewer", owner="303"),
    }
    await add(world, company("101", "Northwind"))
    await add(
        world,
        deal("9", "101", "Northwind fit-out", owner_id="301", last_activity=at(10)),
        deal("10", "101", "Northwind level 3", owner_id="302", last_activity=at(11)),
        deal("11", "101", "Northwind store", owner_id="304", last_activity=at(1)),
        deal("12", "101", "Northwind old", owner_id="301"),
    )
    jo_s = Project(hubspot_deal_id="9", deal_name="Northwind fit-out", group_key="bd")
    sam_s = Project(hubspot_deal_id="10", deal_name="Northwind level 3", group_key="bd")
    kim_s = Project(hubspot_deal_id="11", deal_name="Northwind store", group_key="cr")
    gone = Project(
        hubspot_deal_id="12", deal_name="Northwind old", group_key="bd", removed_at=at(2)
    )
    last = Meeting(
        meeting_on=date(2026, 12, 8),
        state="ended",
        started_at=LAST_STARTED,
        ended_at=LAST_ENDED,
        chair_id=people["chair"].id,
    )
    await add(world, jo_s, sam_s, kim_s, gone, last)
    tuesday = date(2026, 12, 15)
    await add(
        world,
        Update(project_id=jo_s.id, meeting_on=tuesday, owner_id=people["jo"].id),  # a draft
        Update(
            project_id=sam_s.id,
            meeting_on=tuesday,
            owner_id=people["sam"].id,
            state="saved",
            saved_text="Pricing sent.",
            saved_at=at(12),
        ),
        Update(
            project_id=kim_s.id,
            meeting_on=date(2026, 12, 8),
            owner_id=people["kim"].id,
            state="saved",
            saved_text="Handover booked.",
            saved_at=at(5),
        ),
        Action(
            meeting_id=last.id,
            what="Send Northwind the test fit",
            owner_id=people["jo"].id,
            due_on=date(2026, 12, 16),
        ),
        Action(
            meeting_id=last.id,
            what="Book the site visit",
            owner_id=people["jo"].id,
            due_on=date(2026, 12, 10),
        ),
        Action(
            meeting_id=last.id,
            what="Call the landlord",
            owner_id=people["jo"].id,
            due_on=date(2026, 12, 9),
            status="done",
            done_at=at(9),
        ),
    )
    return people


def at(day: int) -> datetime:
    return datetime(2026, 12, day, 2, 0, tzinfo=UTC)


async def now_of(world: World, login: str) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(f"{API}/now")
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def todays(world: World, user: User) -> list[TodayItemOut]:
    """Today's items from this project, as Today's route gathers them."""

    def may(tick: str) -> bool:
        return is_admin(user.role) or tick in effective_features(user.role, user.features)

    async with world.factory() as db:
        ask = TodayAsk(user=user, now=world.clock.now, may=may)
        found = await today_items.gather(db, world.app.state.apps, ask)
    return [item for item in found if item.app == "strategy_meeting"]


def shown(items: list[TodayItemOut]) -> list[tuple[str, str | None, str | None]]:
    return [(item.title, item.line, item.button) for item in items]


@pytest.fixture
def no_outside(world: World, monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """No AI and no HubSpot: Claude fails the test if asked, and the fake HubSpot counts calls."""

    def no_claude(*_: Any) -> Any:
        raise AssertionError("the meeting's week never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    fake = FakeHubSpot()
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def test_the_day_before_shows_each_person_their_updates_and_the_team(
    world: World, no_outside: FakeHubSpot
) -> None:
    people = await a_week(world)
    jo = await now_of(world, "jo.sample")
    assert jo | {"ready_words": None} == {
        "phase": "day_before",
        "meeting_on": "2026-12-15",
        "meeting_at": "2026-12-14T22:00:00Z",  # 9 am in Melbourne
        "meeting_open": False,
        "projects": 3,  # never the one taken off
        "ready": 2,  # Sam's (updated since) and Kim's (nothing new since)
        "quarter_cents": 0,  # no deal here has a value (test_report_api.py adds one up)
        "people": 3,
        "people_ready": 2,
        "mine": 1,
        "mine_ready": 0,
        "to_check": 1,  # Jo's draft
        "minutes_to_send": False,  # not without the Run tick
        "my_actions_this_week": 1,  # due Wednesday; the late one was last week
        "can_run": False,
        "ready_words": None,
    }
    chair = await now_of(world, "chair")
    assert (chair["phase"], chair["minutes_to_send"], chair["can_run"], chair["mine"]) == (
        "day_before",
        True,
        True,
        0,
    )

    jos = await todays(world, people["jo"])
    assert shown(jos) == [  # Today's order: the soonest due first
        ("1 late action", "Was due Thu 10 Dec.", None),
        (
            "Update your key projects for tomorrow's strategy meeting",
            "1 of your projects isn't ready yet.",
            "Update now",
        ),
    ]
    assert jos[1].count is None  # a verb title takes no number in front; the line says how many
    assert jos[1].link == "/strategy-meeting/updates"  # "Update now" opens Status updates
    assert await todays(world, people["sam"]) == []  # all ready
    assert await todays(world, people["kim"]) == []
    assert shown(await todays(world, people["chair"])) == [
        ("Minutes ready to send", "From the meeting on Tue 8 Dec.", "Send")
    ]
    assert await todays(world, people["vera"]) == []  # a Viewer acts on none of them
    assert no_outside.calls == []


async def test_no_reminder_when_it_is_switched_off(world: World) -> None:
    people = await a_week(world)
    async with world.browser() as browser:
        assert (await browser.post("/api/v1/auth/login", json={
            "login": "alkhair", "password": "tulip harbour bicycle moonlight"
        })).status_code == 200  # fmt: skip
        answer = await browser.patch(
            "/api/v1/settings", json={"values": {"strategy_meeting_remind": False}}
        )
        assert answer.status_code == 200, answer.text
    assert shown(await todays(world, people["jo"])) == [
        ("1 late action", "Was due Thu 10 Dec.", None)
    ]


async def test_the_day_of_the_meeting_and_an_open_meeting(
    world: World, no_outside: FakeHubSpot
) -> None:
    people = await a_week(world)
    world.clock.now = TUESDAY_EIGHT
    assert (await now_of(world, "jo.sample"))["phase"] == "day"
    assert shown(await todays(world, people["sam"])) == [
        ("Strategy meeting today, 9:00 am", "2 of 3 projects ready.", None)
    ]
    assert shown(await todays(world, people["chair"])) == [
        ("Strategy meeting today, 9:00 am", "2 of 3 projects ready.", "Start meeting"),
        ("Minutes ready to send", "From the meeting on Tue 8 Dec.", "Send"),
    ]
    await add(world, Meeting(meeting_on=date(2026, 12, 15), chair_id=people["chair"].id))
    chair = await now_of(world, "chair")
    assert (chair["phase"], chair["meeting_open"], chair["meeting_on"]) == (
        "day",
        True,
        "2026-12-15",
    )
    assert shown(await todays(world, people["chair"]))[0] == (
        "Strategy meeting now",
        "2 of 3 projects ready.",
        None,
    )
    assert no_outside.calls == []
    assert len(await all_rows(world, Meeting)) == 2  # it only read


async def test_no_meeting_item_on_today_before_the_team_picks_its_key_projects(
    world: World, no_outside: FakeHubSpot
) -> None:
    """A new tab with no key projects yet: the tile knows it is the day, and Today stays quiet,
    for the Run tick and for an Admin, who has every tick."""
    world.clock.now = TUESDAY_EIGHT
    admin = await make_platform_admin(world)
    chair = await person(world, "chair", [RUN])
    tile = await now_of(world, "chair")
    assert (tile["phase"], tile["projects"], tile["can_run"]) == ("day", 0, True)
    assert await todays(world, chair) == []
    assert await todays(world, admin) == []
    assert no_outside.calls == []
