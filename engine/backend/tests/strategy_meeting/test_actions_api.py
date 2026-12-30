"""Actions through the real routes (PLAN-V38 T5-1, choice 29), on the test database with a made-up
HubSpot (`FakeHubSpot`) and no AI:

- the page: Mine or Everyone with their counts, the four tiles, the three tabs, the rows and a
  page at a time, with no AI and no HubSpot request when it opens;
- the search (PLAN-V40 T6-4): an action found by its words, its project, its company and its
  owner, past the first 100 rows, while the tiles and the tabs keep counting every action;
- the tick sets the HubSpot task done, and Undo sets it back (with the status it had); either one
  sent twice, even at once, changes it once and never toggles;
- a person ticks (and undoes) their own actions, the Run tick anyone's, and a Viewer gets 403,
  each checked before HubSpot is asked anything;
- an action with no task yet is ticked in Contour HQ only, and one whose task was deleted in
  HubSpot says so, in plain words;
- Close this one, "Close both" and their Undo; "Mark it done" and Not yet;
- the task check: a task done in HubSpot shows done here, never opened again by a check.

Today is Wednesday 16 Dec 2026, 10 am in Melbourne. The meetings were on Tuesday 8 Dec and
Tuesday 15 Dec. Made-up people and companies only (Northwind, Quillstone, Jo Sample).
"""

import asyncio
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select, update

from apps.strategy_meeting.actions import (
    GONE_DONE,
    GONE_OPEN,
    NO_TASK_DONE,
    NO_TASK_OPEN,
    NOT_MADE_DONE,
    NOT_MADE_OPEN,
)
from apps.strategy_meeting.tables import Action, Meeting, Project
from core.api.deps import claude_dependency, settings_dependency
from core.claude.client import claude_holder
from core.config import Settings
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotWrite
from tests.core.auth_world import World, make_platform_admin
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, JOIN, RUN, add, as_person, company, deal, person

pytestmark = pytest.mark.integration

ACTIONS = f"{API}/actions"
TODAY = datetime(2026, 12, 15, 23, 0, tzinfo=UTC)  # 10 am on Wednesday 16 Dec in Melbourne
EIGHTH = date(2026, 12, 8)
FIFTEENTH = date(2026, 12, 15)
DOWN = HubSpotUnavailable("HubSpot didn't answer", "Try again.")
PROOF = 'Sam Sample\'s call note from Wed 16 Dec, 9:40 am says "the letter was sent".'


def ms(moment: datetime) -> str:
    return str(int(moment.timestamp() * 1000))


@dataclass
class Week:
    """The made-up team's actions, by a short name."""

    people: dict[str, uuid.UUID]
    ids: dict[str, uuid.UUID]


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """The settings the routes see: writing to HubSpot on. A test changes them in place."""
    chosen: dict[str, Any] = {"hubspot_write_enabled": True}

    def made() -> Settings:
        return Settings(_env_file=None, auth_required=True, anthropic_api_key=None, **chosen)

    world.app.dependency_overrides[settings_dependency] = made
    yield chosen


@pytest.fixture
def hubspot(world: World, monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """A made-up HubSpot with writing on, and a Claude that fails the test if it is asked."""

    def no_claude(*_: Any) -> Any:
        raise AssertionError("Actions never ask Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    fake = FakeHubSpot()
    fake.grant_writes()
    world.app.state.hubspot_provider = lambda: fake
    return fake


def at(day: int, hour: int = 2) -> datetime:
    return datetime(2026, 12, day, hour, 0, tzinfo=UTC)


async def a_week(world: World, hubspot: FakeHubSpot) -> Week:
    """Jo has two late actions from 8 Dec, each replaced by a newer one from 15 Dec on the same
    project, and one late one done. Sam has one due tomorrow that looks done, one done on time,
    and one after this week. The chair runs the meeting; Vera is a Viewer."""
    world.clock.now = TODAY
    await make_platform_admin(world)
    people = {
        "jo": (await person(world, "jo.sample", [JOIN], owner="301")).id,
        "sam": (await person(world, "sam.sample", [JOIN], owner="302")).id,
        "chair": (await person(world, "chair", [RUN])).id,
        "vera": (await person(world, "vera", [JOIN], role="viewer", owner="303")).id,
        "nobody": (await person(world, "nobody", [])).id,
    }
    await add(world, company("101", "Northwind Logistics"), company("102", "Quillstone Insurance"))
    await add(
        world,
        deal("9", "101", "Northwind fit-out", owner_id="301"),
        deal("11", "101", "Northwind level 3", owner_id="301"),
        deal("10", "102", "Quillstone office", owner_id="302"),
    )
    fit_out = Project(hubspot_deal_id="9", deal_name="Northwind fit-out", group_key="bd")
    level3 = Project(hubspot_deal_id="11", deal_name="Northwind level 3", group_key="bd")
    office = Project(hubspot_deal_id="10", deal_name="Quillstone office", group_key="cr")
    first = Meeting(meeting_on=EIGHTH, state="ended", started_at=at(7, 22), ended_at=at(7, 23))
    second = Meeting(
        meeting_on=FIFTEENTH, state="ended", started_at=at(14, 22), ended_at=at(14, 23)
    )
    await add(world, fit_out, level3, office, first, second)

    def action(
        key: str, meeting: Meeting, project: Project, owner: str, what: str, due: date, **more: Any
    ) -> Action:
        return Action(
            id=uuid.uuid4(),
            meeting_id=meeting.id,
            project_id=project.id,
            hubspot_deal_id=project.hubspot_deal_id,
            what=what,
            owner_id=people[owner],
            due_on=due,
            created_at=meeting.started_at + timedelta(minutes=len(key) + int(key[1:])),
            **more,
        )

    rows = {
        "a1": action(
            "a1", first, fit_out, "jo", "Ask Northwind for feedback on the layout",
            date(2026, 12, 11), hubspot_task_id="5001",
        ),
        "a2": action(
            "a2", first, level3, "jo", "Introduce Northwind to our Geelong team",
            date(2026, 12, 10),
        ),
        "a3": action(
            "a3", second, fit_out, "jo", "Send the second layout option", date(2026, 12, 18),
            hubspot_task_id="5003",
        ),
        "a4": action(
            "a4", second, level3, "jo", "Call the MD", date(2026, 12, 18), hubspot_task_id="5004"
        ),
        "a5": action(
            "a5", first, office, "sam", "Send the engagement letter", date(2026, 12, 17),
            hubspot_task_id="5005", looks_done=PROOF, looks_done_at=at(15, 20),
        ),
        "a6": action(
            "a6", first, office, "sam", "Book the budget meeting", date(2026, 12, 10),
            hubspot_task_id="5006", status="done", done_at=at(9, 3),
        ),
        "a7": action(
            "a7", second, office, "sam", "Send the cost plan before the review",
            date(2027, 1, 12), hubspot_task_id="5007",
        ),
        "a8": action(
            "a8", first, fit_out, "jo", "Send Northwind the strategy proposal",
            date(2026, 12, 10), hubspot_task_id="5008", status="done", done_at=at(11, 1),
        ),
    }  # fmt: skip
    await add(world, *rows.values())
    for task_id, owner in (("5001", "301"), ("5003", "301"), ("5004", "301"), ("5005", "302")):
        hubspot.add_task(
            task_id, companies=["101"], hs_task_status="NOT_STARTED", hubspot_owner_id=owner
        )
    hubspot.add_task(
        "5007", companies=["102"], hs_task_status="NOT_STARTED", hubspot_owner_id="302"
    )
    for task_id, owner in (("5006", "302"), ("5008", "301")):
        hubspot.add_task(task_id, hs_task_status="COMPLETED", hubspot_owner_id=owner)
    return Week(people, {key: row.id for key, row in rows.items()})


async def page_of(world: World, login: str, **query: Any) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(ACTIONS, params=query)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def post(world: World, login: str, path: str, body: Any = None) -> Any:
    async with as_person(world, login) as browser:
        return await browser.post(f"{ACTIONS}{path}", json=body)


async def action_of(world: World, action_id: uuid.UUID) -> Action:
    async with world.factory() as db:
        found = await db.get(Action, action_id)
    assert found is not None
    return found


def status_of(hubspot: FakeHubSpot, task_id: str) -> str | None:
    return hubspot.tasks[task_id].properties.get("hs_task_status")


# --- The page ------------------------------------------------------------------------------------


async def test_the_page_shows_mine_with_its_tiles_tabs_and_rows(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ids = week.ids
    jo = await page_of(world, "jo.sample")
    assert (jo["view"], jo["tab"], jo["today"], jo["mine"], jo["everyone"]) == (
        "mine",
        "now",
        "2026-12-16",
        4,
        6,
    )
    assert jo["words"].startswith("Everything agreed in strategy meetings.")
    assert [item["id"] for item in jo["items"]] == [
        str(ids["a2"]),  # late, due 10 Dec
        str(ids["a1"]),  # late, due 11 Dec
        str(ids["a3"]),  # due Fri 18 Dec
        str(ids["a4"]),
    ]
    assert jo["tiles"] == {
        "late": {
            "count": 2,
            "words": "2 from 8 Dec. Newer actions replace both.",
            "replaced": 2,
            "close_ids": [str(ids["a2"]), str(ids["a1"])],
            "button": "Close both",
        },
        "due_this_week": {
            "count": 2,
            "due_tomorrow": 0,
            "tomorrow_on": "2026-12-17",
            "words": "Nothing due tomorrow.",
            "head_starts": 0,
        },
        "looks_done": {
            "count": 0,
            "count_words": "None",
            "words": "Nothing to check right now.",
            "mark_ids": [],
            "button": None,
            "ai_on": False,
        },
        "done_on_time": {
            "since_first": {"on_time": 0, "of": 3},  # two late open, one done late
            "since": "2026-12-08",
            "last_meeting": {"on_time": 0, "of": 0},  # 15 Dec's aren't due yet
            "last_meeting_on": "2026-12-15",
            "words": "Since 8 Dec.",  # nothing from the last meeting is due yet
        },
    }
    assert jo["tabs"] == [
        {"tab": "now", "count": 4, "late": 2, "words": "4 open · 2 late", "found": None},
        {"tab": "later", "count": 0, "late": 0, "words": "0 open · after this week", "found": None},
        {"tab": "done", "count": 1, "late": 0, "words": "1 since 8 Dec", "found": None},
    ]
    assert (jo["q"], jo["tab_total"]) == (None, 4)  # no search: every row of the tab
    assert (jo["total"], jo["limit"], jo["offset"], jo["done_since"], jo["can_run"]) == (
        4,
        100,
        0,
        "2026-12-08",
        False,
    )
    late, no_task = jo["items"][1], jo["items"][0]
    assert late | {"id": None, "meeting_id": None, "project_id": None, "owner": None} == {
        "id": None,
        "what": "Ask Northwind for feedback on the layout",
        "company": "Northwind Logistics",
        "project": "Northwind fit-out",
        "project_id": None,
        "hubspot_deal_id": "9",
        "meeting_id": None,
        "meeting_on": "2026-12-08",
        "from_words": "Northwind Logistics · from the 8 Dec meeting",
        "owner": None,
        "mine": True,
        "due_on": "2026-12-11",
        "status": "open",
        "group": "late",
        "mark": {"kind": "late", "words": "Late · due Fri 11 Dec"},
        "done_at": None,
        "done_by": None,
        "on_time": None,
        "task": "sent",
        "task_words": None,
        "looks_done": None,
        "replaced_by": {
            "id": str(ids["a3"]),
            "what": "Send the second layout option",
            "meeting_on": "2026-12-15",
            "words": "A newer action from 15 Dec replaces this: Send the second layout option.",
        },
        "can_change": True,
        "head_start": None,
    }
    assert late["owner"] == {"id": str(week.people["jo"]), "name": "Jo Sample"}
    assert (no_task["task"], no_task["task_words"]) == ("none", NO_TASK_OPEN)
    assert hubspot.calls == []  # no HubSpot request when the page opens (and no AI: see fixture)


async def test_everyone_shows_the_team_and_each_tab(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ids = week.ids
    chair = await page_of(world, "chair", view="everyone")
    tiles = chair["tiles"]
    assert tiles["late"]["words"] == "Jo: 2 from 8 Dec. Newer actions replace both."
    assert tiles["late"]["close_ids"] == [str(ids["a2"]), str(ids["a1"])]
    assert tiles["due_this_week"] | {"tomorrow_on": None} == {
        "count": 3,
        "due_tomorrow": 1,
        "tomorrow_on": None,
        "words": "1 due tomorrow, Thu 17 Dec.",
        "head_starts": 0,
    }
    assert tiles["looks_done"] | {"ai_on": None} == {
        "count": 1,
        "count_words": "1 action",
        "words": "Quillstone Insurance: AI found proof in a call note or HubSpot.",
        "mark_ids": [str(ids["a5"])],
        "button": "Mark it done",
        "ai_on": None,
    }
    assert tiles["done_on_time"]["since_first"] == {"on_time": 1, "of": 4}
    assert [tab["words"] for tab in chair["tabs"]] == [
        "5 open · 2 late",
        "1 open · after this week",
        "2 since 8 Dec",
    ]
    assert chair["can_run"] is True
    looks = next(item for item in chair["items"] if item["id"] == str(ids["a5"]))
    assert looks["looks_done"] == {"proof": PROOF, "found_at": "2026-12-15T20:00:00Z"}
    assert (looks["mark"], looks["can_change"], looks["mine"]) == (
        {"kind": "tomorrow", "words": "Tomorrow"},
        True,
        False,
    )

    later = await page_of(world, "chair", view="everyone", tab="later")
    assert [(item["what"], item["mark"]["words"]) for item in later["items"]] == [
        ("Send the cost plan before the review", "Tue 12 Jan")
    ]
    done = await page_of(world, "chair", view="everyone", tab="done")
    assert [(item["what"], item["mark"]["words"], item["on_time"]) for item in done["items"]] == [
        ("Send Northwind the strategy proposal", "Done · in HubSpot", False),  # done 11 Dec
        ("Book the budget meeting", "Done · in HubSpot", True),  # done 9 Dec, due 10 Dec
    ]

    # Jo sees everyone's too, but may mark only their own: Sam's proof has no button for Jo.
    jo = await page_of(world, "jo.sample", view="everyone")
    assert (jo["tiles"]["looks_done"]["mark_ids"], jo["tiles"]["looks_done"]["button"]) == (
        [],
        None,
    )
    assert next(i for i in jo["items"] if i["id"] == str(ids["a5"]))["can_change"] is False

    one = await page_of(world, "jo.sample", limit=1, offset=1)
    assert ([item["id"] for item in one["items"]], one["total"]) == ([str(ids["a1"])], 4)
    async with as_person(world, "jo.sample") as browser:
        refused = await browser.get(ACTIONS, params={"limit": 201})
    assert refused.status_code == 422
    assert hubspot.calls == []


async def test_a_viewer_reads_and_someone_without_a_tick_is_turned_away(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    await a_week(world, hubspot)
    vera = await page_of(world, "vera", view="everyone")
    assert all(item["can_change"] is False for item in vera["items"])
    assert (vera["tiles"]["late"]["button"], vera["can_run"]) == (None, False)
    async with as_person(world, "nobody") as browser:
        assert (await browser.get(ACTIONS)).status_code == 403


# --- The search (PLAN-V40 T6-4, choice 44) -------------------------------------------------------


def whats(page: dict[str, Any]) -> list[str]:
    return [item["what"] for item in page["items"]]


def found_of(page: dict[str, Any]) -> dict[str, int | None]:
    return {tab["tab"]: tab["found"] for tab in page["tabs"]}


async def test_the_search_finds_an_action_by_its_words_project_company_and_owner(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    await a_week(world, hubspot)
    # By its words.
    words = await page_of(world, "chair", view="everyone", q="engagement")
    assert whats(words) == ["Send the engagement letter"]
    assert (words["q"], words["total"], words["tab_total"]) == ("engagement", 1, 5)
    assert found_of(words) == {"now": 1, "later": 0, "done": 0}
    # By its project: each word is looked for, so "level 3" is the project "Northwind level 3".
    project = await page_of(world, "chair", view="everyone", q="level 3")
    assert whats(project) == ["Introduce Northwind to our Geelong team", "Call the MD"]
    assert {item["project"] for item in project["items"]} == {"Northwind level 3"}
    assert (project["total"], project["tab_total"]) == (2, 5)
    # By its company, in each tab.
    company = await page_of(world, "chair", view="everyone", q="quillstone")
    assert whats(company) == ["Send the engagement letter"]
    assert found_of(company) == {"now": 1, "later": 1, "done": 1}
    later = await page_of(world, "chair", view="everyone", tab="later", q="quillstone")
    assert whats(later) == ["Send the cost plan before the review"]
    assert (later["total"], later["tab_total"]) == (1, 1)
    done = await page_of(world, "chair", view="everyone", tab="done", q="quillstone")
    assert whats(done) == ["Book the budget meeting"]
    assert (done["total"], done["tab_total"]) == (1, 2)
    # By its owner.
    owner = await page_of(world, "chair", view="everyone", q="jo")
    assert {item["owner"]["name"] for item in owner["items"]} == {"Jo Sample"}
    assert (owner["total"], owner["tab_total"]) == (4, 5)
    # Words from two of them: Jo's actions about a layout.
    both = await page_of(world, "chair", view="everyone", q="jo layout")
    assert whats(both) == [
        "Ask Northwind for feedback on the layout",
        "Send the second layout option",
    ]
    # Capitals and extra spaces don't matter, and the answer says the search as it was read.
    loud = await page_of(world, "chair", view="everyone", q="  QUILLSTONE   Letter ")
    assert (whats(loud), loud["q"]) == (["Send the engagement letter"], "QUILLSTONE Letter")
    # Nothing found is an empty tab, not an error. A % or an _ is looked for as it is.
    for nothing in ("zebra", "%", "_", "jo quillstone"):
        none = await page_of(world, "chair", view="everyone", q=nothing)
        assert (none["items"], none["total"], none["tab_total"]) == ([], 0, 5), nothing
        assert found_of(none) == {"now": 0, "later": 0, "done": 0}
    assert hubspot.calls == []  # no HubSpot request (and no AI: see the fixture)


async def test_the_search_narrows_the_rows_and_nothing_else(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    await a_week(world, hubspot)
    plain = await page_of(world, "chair", view="everyone")
    found = await page_of(world, "chair", view="everyone", q="quillstone")
    # The tiles, Mine and Everyone, and each tab's count and words keep counting every action.
    assert found["tiles"] == plain["tiles"]
    assert (found["mine"], found["everyone"]) == (plain["mine"], plain["everyone"])
    for key in ("tab", "count", "late", "words"):
        assert [tab[key] for tab in found["tabs"]] == [tab[key] for tab in plain["tabs"]]
    assert (plain["q"], plain["total"], plain["tab_total"]) == (None, 5, 5)
    assert found_of(plain) == {"now": None, "later": None, "done": None}
    # Only spaces is no search.
    blank = await page_of(world, "chair", view="everyone", q="   ")
    assert (blank["q"], blank["total"], whats(blank)) == (None, 5, whats(plain))
    # Mine is searched as Mine: Sam has nothing at Northwind.
    sam = await page_of(world, "sam.sample", q="northwind")
    assert (sam["items"], sam["total"], sam["tab_total"]) == ([], 0, 1)
    sam = await page_of(world, "sam.sample", q="letter")
    assert (whats(sam), sam["total"], sam["tab_total"]) == (["Send the engagement letter"], 1, 1)
    async with as_person(world, "chair") as browser:
        too_long = await browser.get(ACTIONS, params={"q": "x" * 101})
        assert too_long.status_code == 422
        assert (await browser.get(ACTIONS, params={"q": "x" * 100})).status_code == 200
    async with as_person(world, "nobody") as browser:
        assert (await browser.get(ACTIONS, params={"q": "letter"})).status_code == 403


async def test_the_search_finds_an_action_past_the_first_100_rows(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    async with world.factory() as db:
        meeting_id = (await db.scalars(select(Action.meeting_id).limit(1))).one()
        project = (await db.scalars(select(Project).where(Project.hubspot_deal_id == "10"))).one()
    # 130 more for the chair, due on Thursday, and one after them all, due on Saturday.
    more = [
        Action(
            meeting_id=meeting_id,
            project_id=project.id,
            hubspot_deal_id="10",
            what=f"Check drawing {number}",
            owner_id=week.people["chair"],
            due_on=date(2026, 12, 17),
        )
        for number in range(1, 131)
    ]
    chairs = Action(
        meeting_id=meeting_id,
        project_id=project.id,
        hubspot_deal_id="10",
        what="Order the zebra chairs",
        owner_id=week.people["chair"],
        due_on=date(2026, 12, 19),
    )
    await add(world, *more, chairs)
    plain = await page_of(world, "chair", view="everyone")
    assert (len(plain["items"]), plain["total"]) == (100, 136)
    assert "Order the zebra chairs" not in whats(plain)  # it is on the second page
    found = await page_of(world, "chair", view="everyone", q="zebra")
    assert whats(found) == ["Order the zebra chairs"]
    assert (found["total"], found["tab_total"], found["offset"]) == (1, 136, 0)
    assert found_of(found) == {"now": 1, "later": 0, "done": 0}
    # A search with many rows comes a page at a time too.
    first = await page_of(world, "chair", view="everyone", q="drawing")
    assert (len(first["items"]), first["total"], first["tab_total"]) == (100, 130, 136)
    second = await page_of(world, "chair", view="everyone", q="drawing", offset=100)
    assert (len(second["items"]), second["total"]) == (30, 130)
    seen = {item["id"] for item in first["items"]} | {item["id"] for item in second["items"]}
    assert len(seen) == 130
    # By the owner, past the first page: everything of the chair's.
    theirs = await page_of(world, "chair", view="everyone", q="chair", limit=200)
    assert (len(theirs["items"]), theirs["total"]) == (131, 131)
    assert hubspot.calls == []


# --- The tick and its Undo -----------------------------------------------------------------------


async def test_a_tick_sets_the_hubspot_task_done_and_undo_sets_it_back(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a3 = week.ids["a3"]
    hubspot.tasks["5003"].properties["hs_task_status"] = "IN_PROGRESS"

    ticked = await post(world, "jo.sample", f"/{a3}/done")
    assert ticked.status_code == 200, ticked.text
    body = ticked.json()
    assert (body["where"], body["words"]) == ("hubspot", "Done, and its HubSpot task too.")
    assert body["action"]["status"] == "done"
    assert body["action"]["mark"] == {"kind": "done", "words": "Done · in HubSpot"}
    assert body["action"]["done_by"] == {"id": str(week.people["jo"]), "name": "Jo Sample"}
    assert body["action"]["on_time"] is True
    assert status_of(hubspot, "5003") == "COMPLETED"
    async with world.factory() as db:
        writes = list(await db.scalars(select(HubSpotWrite)))
    assert [(write.app, write.status) for write in writes] == [("strategy_meeting", "done")]

    again = await post(world, "jo.sample", f"/{a3}/done")
    assert (again.json()["where"], again.json()["words"]) == ("nothing", "It's done already.")
    assert hubspot.calls.count("update_tasks") == 1  # nothing sent twice

    undone = await post(world, "jo.sample", f"/{a3}/reopen")
    assert undone.status_code == 200, undone.text
    assert (undone.json()["where"], undone.json()["words"]) == (
        "hubspot",
        "Open again, and its HubSpot task too.",
    )
    assert status_of(hubspot, "5003") == "IN_PROGRESS"  # the status it had before its tick
    found = await action_of(world, a3)
    assert (found.status, found.done_at, found.done_by) == ("open", None, None)


async def test_a_person_ticks_their_own_and_the_run_tick_anyones(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a3 = week.ids["a3"]
    refused = await post(world, "sam.sample", f"/{a3}/done")
    assert refused.status_code == 403
    assert refused.headers["content-type"].startswith("application/problem+json")
    assert refused.json()["code"] == "not_your_action"
    assert refused.json()["detail"] == (
        "Only the person this action is for, or someone who runs the meeting, can change it."
    )
    viewer = await post(world, "vera", f"/{a3}/done")
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")
    assert (await post(world, "nobody", f"/{a3}/done")).status_code == 403
    assert (await action_of(world, a3)).status == "open"
    assert hubspot.calls == []  # refused before HubSpot is asked anything

    chair = await post(world, "chair", f"/{a3}/done")
    assert chair.status_code == 200, chair.text
    assert status_of(hubspot, "5003") == "COMPLETED"
    assert (await action_of(world, a3)).done_by == week.people["chair"]
    asked = list(hubspot.calls)
    undo = await post(world, "sam.sample", f"/{a3}/reopen")  # an Undo is checked the same way
    assert (undo.status_code, undo.json()["code"]) == (403, "not_your_action")
    several = await post(world, "sam.sample", "/bulk", {"change": "reopen", "ids": [str(a3)]})
    assert (several.status_code, several.json()["changed"]) == (200, 0)
    close = await post(world, "sam.sample", f"/{week.ids['a1']}/close")
    assert (close.status_code, close.json()["code"]) == (403, "not_your_action")
    assert hubspot.calls == asked
    assert (status_of(hubspot, "5003"), (await action_of(world, a3)).status) == (
        "COMPLETED",
        "done",
    )
    missing = await post(world, "chair", f"/{uuid.uuid4()}/done")
    assert (missing.status_code, missing.json()["code"]) == (404, "action_not_found")


async def test_a_tick_or_its_undo_sent_twice_at_once_changes_it_once(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    """A retry or a double click while the first is still going: they take turns, so the second
    finds it so already, and HubSpot is sent one change each time, never a toggle."""
    week = await a_week(world, hubspot)
    a3 = week.ids["a3"]
    hubspot.tasks["5003"].properties["hs_task_status"] = "IN_PROGRESS"

    async def twice(path: str) -> list[str]:
        async with as_person(world, "jo.sample") as one, as_person(world, "jo.sample") as two:
            answers = await asyncio.gather(
                one.post(f"{ACTIONS}{path}"), two.post(f"{ACTIONS}{path}")
            )
        assert [answer.status_code for answer in answers] == [200, 200], answers[0].text
        return sorted(answer.json()["where"] for answer in answers)

    assert await twice(f"/{a3}/done") == ["hubspot", "nothing"]
    assert (status_of(hubspot, "5003"), (await action_of(world, a3)).status) == (
        "COMPLETED",
        "done",
    )
    assert await twice(f"/{a3}/reopen") == ["hubspot", "nothing"]
    assert (status_of(hubspot, "5003"), (await action_of(world, a3)).status) == (
        "IN_PROGRESS",  # back as it was, and not ticked again
        "open",
    )
    assert hubspot.calls.count("update_tasks") == 2
    async with world.factory() as db:
        writes = list(await db.scalars(select(HubSpotWrite).order_by(HubSpotWrite.created_at)))
    assert [write.plan["fields"][0]["value"] for write in writes] == ["COMPLETED", "IN_PROGRESS"]


async def test_an_action_with_no_task_yet_is_ticked_here_only(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ticked = await post(world, "jo.sample", f"/{week.ids['a2']}/done")
    assert ticked.status_code == 200, ticked.text
    body = ticked.json()
    assert (body["where"], body["words"]) == (
        "here_only",
        "Done. When the minutes are sent, its HubSpot task is made and ticked done.",
    )
    assert (body["action"]["mark"]["words"], body["action"]["task"]) == ("Done", "none")
    assert body["action"]["task_words"] == NO_TASK_DONE
    assert hubspot.calls == []  # HubSpot isn't asked at all


async def test_once_its_minutes_went_an_action_with_no_task_says_the_minutes_couldnt_make_one(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a2 = week.ids["a2"]
    async with world.factory() as db:  # its meeting's minutes went, with no task for it
        meeting_id = (await action_of(world, a2)).meeting_id
        await db.execute(
            update(Meeting)
            .where(Meeting.id == meeting_id)
            .values(minutes_sent_at=datetime.now(UTC))
        )
        await db.commit()
    listed = await page_of(world, "jo.sample", view="everyone")
    row = next(item for item in listed["items"] if item["id"] == str(a2))
    assert (row["task"], row["task_words"]) == ("none", NOT_MADE_OPEN)
    ticked = await post(world, "jo.sample", f"/{a2}/done")
    assert ticked.status_code == 200, ticked.text
    body = ticked.json()
    assert (body["where"], body["words"]) == (
        "here_only",
        "Done in Contour HQ only. The minutes couldn't make its HubSpot task.",
    )
    assert body["action"]["task_words"] == NOT_MADE_DONE
    assert hubspot.calls == []


async def test_an_action_whose_task_was_deleted_in_hubspot_says_so(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a4 = week.ids["a4"]
    del hubspot.tasks["5004"]  # deleted in HubSpot
    ticked = await post(world, "jo.sample", f"/{a4}/done")
    assert ticked.status_code == 200, ticked.text
    body = ticked.json()
    assert (body["where"], body["words"]) == (
        "here_only",
        "Done in Contour HQ only. Its HubSpot task isn't there any more: it may have been "
        "deleted in HubSpot.",
    )
    assert (body["action"]["task"], body["action"]["task_words"]) == ("gone", GONE_DONE)
    assert body["action"]["mark"]["words"] == "Done"
    assert (await action_of(world, a4)).task_gone_at is not None

    undone = await post(world, "jo.sample", f"/{a4}/reopen")
    assert undone.status_code == 200, undone.text
    assert undone.json()["where"] == "here_only"
    assert undone.json()["action"]["task_words"] == GONE_OPEN
    assert "update_tasks" not in hubspot.calls


async def test_hubspot_writing_off_or_down_changes_nothing(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a3 = week.ids["a3"]
    settings["hubspot_write_enabled"] = False
    off = await post(world, "jo.sample", f"/{a3}/done")
    assert (off.status_code, off.json()["code"]) == (409, "hubspot_writing_off")
    assert off.json()["detail"] == (
        "Sending to HubSpot is off for now, so the action wasn't ticked. An admin can switch it on."
    )
    settings["hubspot_write_enabled"] = True
    hubspot.fail["get_tasks"] = [DOWN]
    down = await post(world, "jo.sample", f"/{a3}/done")
    assert (down.status_code, down.json()["code"]) == (503, "hubspot_unavailable")
    assert down.headers["retry-after"] == "60"
    assert down.json()["detail"] == (
        "HubSpot didn't answer, so the action wasn't ticked. Try again in a minute."
    )
    assert (await action_of(world, a3)).status == "open"
    assert status_of(hubspot, "5003") == "NOT_STARTED"


# --- Close, Looks done and several at once -------------------------------------------------------


async def test_close_both_closes_both_tasks_and_undo_opens_them(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ids = week.ids
    async with world.factory() as db:
        await db.execute(
            update(Action).where(Action.id == ids["a2"]).values(hubspot_task_id="5002")
        )
        await db.commit()
    hubspot.add_task("5002", hs_task_status="NOT_STARTED", hubspot_owner_id="301")

    closed = await post(
        world, "chair", "/bulk", {"change": "close", "ids": [str(ids["a2"]), str(ids["a1"])]}
    )
    assert closed.status_code == 200, closed.text
    body = closed.json()
    assert (body["changed"], body["failed"], body["words"]) == (2, 0, "Closed both.")
    assert [item["where"] for item in body["items"]] == ["hubspot", "hubspot"]
    assert (status_of(hubspot, "5001"), status_of(hubspot, "5002")) == ("COMPLETED", "COMPLETED")
    a1, a2 = await action_of(world, ids["a1"]), await action_of(world, ids["a2"])
    assert (a1.status, a1.replaced_by_id) == ("closed", ids["a3"])
    assert (a2.status, a2.replaced_by_id) == ("closed", ids["a4"])
    late = (await page_of(world, "chair", view="everyone"))["tiles"]["late"]
    assert (late["count"], late["words"], late["button"]) == (0, "Every action is on time.", None)
    done = await page_of(world, "chair", view="everyone", tab="done")
    shown = {item["id"]: item for item in done["items"]}
    assert shown[str(ids["a1"])]["mark"] == {"kind": "closed", "words": "Closed"}
    assert shown[str(ids["a1"])]["replaced_by"]["id"] == str(ids["a3"])

    opened = await post(
        world, "chair", "/bulk", {"change": "reopen", "ids": [str(ids["a2"]), str(ids["a1"])]}
    )
    assert (opened.status_code, opened.json()["words"]) == (200, "Opened 2 again.")
    assert (status_of(hubspot, "5001"), status_of(hubspot, "5002")) == (
        "NOT_STARTED",
        "NOT_STARTED",
    )
    assert (await action_of(world, ids["a1"])).status == "open"

    nothing = await post(world, "jo.sample", f"/{ids['a3']}/close")
    assert (nothing.status_code, nothing.json()["code"]) == (409, "nothing_replaces_it")
    single = await post(world, "jo.sample", f"/{ids['a1']}/close")
    assert (single.status_code, single.json()["words"]) == (
        200,
        "Closed, and its HubSpot task too.",
    )
    tick = await post(world, "jo.sample", f"/{ids['a1']}/done")
    assert (tick.status_code, tick.json()["code"]) == (409, "action_closed")


async def test_several_at_once_answer_each_one(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ids = week.ids
    mixed = await post(
        world, "jo.sample", "/bulk", {"change": "done", "ids": [str(ids["a3"]), str(ids["a5"])]}
    )
    assert mixed.status_code == 200, mixed.text
    body = mixed.json()
    assert (body["changed"], body["failed"]) == (1, 1)
    assert body["words"] == (
        "Marked 1 of 2 done. Only the person this action is for, or someone who runs the "
        "meeting, can change it."
    )
    assert [item["ok"] for item in body["items"]] == [True, False]
    assert body["items"][1]["action"]["status"] == "open"

    hubspot.fail["get_tasks"] = [DOWN]
    reads = hubspot.calls.count("get_tasks")
    down = await post(
        world, "chair", "/bulk", {"change": "done", "ids": [str(ids["a4"]), str(ids["a5"])]}
    )
    assert down.json()["failed"] == 2  # HubSpot didn't answer, so the second isn't tried
    assert hubspot.calls.count("get_tasks") == reads + 1
    too_many = await post(
        world, "chair", "/bulk", {"change": "done", "ids": [str(uuid.uuid4())] * 26}
    )
    assert too_many.status_code == 422
    viewer = await post(world, "vera", "/bulk", {"change": "done", "ids": [str(ids["a3"])]})
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")


async def test_mark_it_done_and_not_yet(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    a5 = week.ids["a5"]
    hidden = await post(world, "sam.sample", f"/{a5}/not-yet")
    assert hidden.status_code == 200, hidden.text
    assert hidden.json()["words"] == (
        "OK. It stays open, and Looks done comes back only with newer proof."
    )
    assert (hidden.json()["action"]["looks_done"], hidden.json()["action"]["status"]) == (
        None,
        "open",
    )
    tile = (await page_of(world, "sam.sample"))["tiles"]["looks_done"]
    assert (tile["count"], tile["button"]) == (0, None)
    again = await post(world, "sam.sample", f"/{a5}/not-yet")
    assert again.json()["where"] == "nothing"

    # Newer proof shows again. Nothing is done until a person clicks Mark it done.
    async with world.factory() as db:
        await db.execute(
            update(Action).where(Action.id == a5).values(looks_done_at=TODAY + timedelta(hours=1))
        )
        await db.commit()
    tile = (await page_of(world, "sam.sample"))["tiles"]["looks_done"]
    assert (tile["mark_ids"], tile["button"]) == ([str(a5)], "Mark it done")
    assert (await action_of(world, a5)).status == "open"
    marked = await post(world, "sam.sample", "/bulk", {"change": "done", "ids": [str(a5)]})
    assert (marked.status_code, marked.json()["words"]) == (200, "Marked it done.")
    assert status_of(hubspot, "5005") == "COMPLETED"


# --- The task check ------------------------------------------------------------------------------


async def test_a_task_done_in_hubspot_shows_done_after_the_check(
    world: World, hubspot: FakeHubSpot, settings: dict[str, Any]
) -> None:
    week = await a_week(world, hubspot)
    ids = week.ids
    finished = datetime(2026, 12, 15, 22, 0, tzinfo=UTC)
    hubspot.tasks["5005"].properties.update(
        hs_task_status="COMPLETED", hs_task_completion_date=ms(finished)
    )
    checked = await post(world, "jo.sample", "/check")
    assert checked.status_code == 200, checked.text
    assert checked.json() | {"checked_at": None} == {
        "checked": True,
        "checked_at": None,
        "done": 1,
        "gone": 0,
        "words": None,
    }
    a5 = await action_of(world, ids["a5"])
    assert (a5.status, a5.done_at, a5.done_by) == ("done", finished, None)

    del hubspot.tasks["5007"]  # deleted in HubSpot
    soon = await post(world, "jo.sample", "/check")
    assert (soon.json()["checked"], soon.json()["gone"]) == (False, 0)  # read a moment ago
    world.clock.advance(minutes=2)
    later = await post(world, "jo.sample", "/check")
    assert (later.json()["checked"], later.json()["gone"]) == (True, 1)
    row = next(
        item
        for item in (await page_of(world, "chair", view="everyone", tab="later"))["items"]
        if item["id"] == str(ids["a7"])
    )
    assert (row["task"], row["task_words"]) == ("gone", GONE_OPEN)

    # A check never opens an action again, even when its task is open again in HubSpot.
    hubspot.tasks["5005"].properties["hs_task_status"] = "NOT_STARTED"
    world.clock.advance(minutes=2)
    assert (await post(world, "jo.sample", "/check")).json()["done"] == 0
    assert (await action_of(world, ids["a5"])).status == "done"

    viewer = await post(world, "vera", "/check")  # it changes Contour HQ's actions
    assert (viewer.status_code, viewer.json()["code"]) == (403, "viewer_read_only")
    hubspot.fail["search_tasks"] = [DOWN]
    world.clock.advance(minutes=2)
    down = await post(world, "jo.sample", "/check")
    assert down.json() | {"checked_at": None} == {
        "checked": False,
        "checked_at": None,
        "done": 0,
        "gone": 0,
        "words": "HubSpot didn't answer, so a task done there will show here a little later.",
    }
