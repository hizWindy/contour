"""Key projects through the real routes (PLAN-V38 T2-1, choices 8 to 14), on the made-up list of
`key_world.py`: the page's sections, totals, cards and changes; the panel; who may add, move and
take off, and Undo a take off (PLAN-V40 T6-7); the suggested first list; and no AI or HubSpot
request when the page opens.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import delete, update

from apps.strategy_meeting.tables import Project, ProjectChange
from core.api.deps import claude_dependency
from core.claude.client import claude_holder
from core.hubspot.models import HubSpotDeal
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, as_person
from tests.strategy_meeting.key_world import (
    COPIED_AT,
    FULL_AT,
    NOW,
    at,
    deals,
    key_list,
    people,
)

pytestmark = pytest.mark.integration

PROJECTS = f"{API}/projects"


async def page_of(world: World, login: str) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(PROJECTS)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def rows_of(page: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Every row on the page, by its deal id."""
    return {
        row["hubspot_deal_id"]: row
        for group in page["groups"]
        for section in group["sections"]
        for row in section["projects"]
    }


def sections_of(page: dict[str, Any]) -> dict[str, list[str]]:
    return {
        section["key"]: [row["hubspot_deal_id"] for row in section["projects"]]
        for group in page["groups"]
        for section in group["sections"]
    }


@pytest.fixture
def no_outside(world: World, monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """No AI and no HubSpot: Claude fails the test if asked, and the fake HubSpot counts calls."""

    def no_claude(*_: Any) -> Any:
        raise AssertionError("Key projects never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    fake = FakeHubSpot()
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def test_the_page_has_its_sections_totals_cards_and_changes(
    world: World, no_outside: FakeHubSpot
) -> None:
    await key_list(world)
    page = await page_of(world, "jo.sample")
    assert sections_of(page) == {
        "bd_now": ["10", "9"],  # by date: 5 Dec (passed), then 22 Dec
        "bd_next": [],
        "bd_focus": ["13"],
        "cr_now": ["12"],
        "cr_next": ["11"],
    }
    # Every total is the sum of its rows; a row with no value adds nothing and is counted.
    for group in page["groups"]:
        for section in group["sections"]:
            values = [row["amount_cents"] for row in section["projects"]]
            assert section["total_cents"] == sum(value or 0 for value in values)
            assert section["no_value"] == values.count(None)
            assert section["count"] == len(values)
        assert group["total_cents"] == sum(section["total_cents"] for section in group["sections"])
        assert group["count"] == sum(section["count"] for section in group["sections"])
    bd, cr = page["groups"]
    assert (bd["name"], bd["total_cents"], bd["no_value"]) == (
        "Business development",
        510_000_000,
        1,
    )
    assert (cr["name"], cr["total_cents"]) == ("Client relations", 205_000_000)
    assert page["this_quarter"] == {
        "first_day": "2026-10-01",
        "last_day": "2026-12-31",
        "words": "Oct to Dec 2026",
        "count": 3,
        "total_cents": 330_000_000,  # A$2.1M and A$1.2M, and one with no value
        "no_value": 1,
        "change_cents": -30_000_000,  # A$3.6M on the last meeting's list, with the one taken off
    }
    assert page["next_quarter"]["words"] == "Jan to Mar 2027"
    assert page["next_quarter"]["total_cents"] == 85_000_000

    rows = rows_of(page)
    nine = rows["9"]
    assert {key: nine[key] for key in ("company_name", "location", "group", "section")} == {
        "company_name": "Northwind",
        "location": "Melbourne",
        "group": "bd",
        "section": "bd_now",
    }
    assert (nine["date_kind"], nine["date_on"], nine["date_moves"], nine["date_moved"]) == (
        "strategy",
        "2026-12-22",
        1,
        False,
    )
    assert nine["value_change_cents"] == 20_000_000
    assert [change["kind"] for change in nine["changes"]] == ["value", "strategy_on"]
    assert nine["bd_rep"]["name"] == "Jo Sample" and nine["bd_rep"]["account_id"]
    assert nine["next_action"] == {
        "what": "Send the test fit",
        "due_on": None,
        "owner": None,
        "late": False,
        "source": "hubspot",
    }
    assert (nine["mine"], nine["can_change"], nine["new"], nine["talk_first"]) == (
        True,
        True,
        False,
        False,
    )
    assert (rows["10"]["date_passed"], rows["10"]["amount_cents"]) == (True, None)
    assert rows["11"]["mine"] is False and rows["11"]["can_change"] is False
    assert rows["12"]["next_action"]["late"] is True
    assert rows["12"]["next_action"]["owner"]["name"] == "Sam Sample"
    assert rows["13"]["focus"] is True
    assert [deal_id for deal_id, row in rows.items() if row["new"]] == ["10", "13", "11"]

    assert [
        (card["deal_name"], [r["kind"] for r in card["reasons"]]) for card in page["cards"]
    ] == [
        ("Northwind level 3", ["date_passed", "no_next_action"]),
        ("Northwind warehouse", ["late_action"]),
        ("Northwind HQ", ["quiet"]),
        ("Northwind store", ["no_next_action"]),
    ]
    first = page["cards"][0]
    assert first["reasons"][0] == {
        "kind": "date_passed",
        "words": "Contract by passed 12 days ago.",
        "source": "HubSpot: contract by 5 Dec",
    }
    assert first["ask"]["name"] == "Jo Sample" and first["question"] is None  # AI is off
    assert page["cards"][1]["ask"]["name"] == "Sam Sample"

    changes = page["changes"]
    assert changes["since_on"] == "2026-12-15"
    assert changes["words"] == "3 new, 1 taken off, 1 value up and 1 date moved."
    assert (changes["projects"], changes["new"], changes["taken_off"]) == (4, 3, 1)
    assert [dropped["deal_name"] for dropped in changes["dropped"]] == ["Northwind old"]

    assert page["count"] == 5
    assert page["copied_at"] == COPIED_AT.isoformat().replace("+00:00", "Z")
    assert page["not_shown"] == {"count": 2, "as_of": FULL_AT.isoformat().replace("+00:00", "Z")}
    assert (page["can_run"], page["moved_times"], page["meeting_on"]) == (False, 2, "2026-12-22")
    assert no_outside.calls == []

    chair = await page_of(world, "chair")
    assert chair["can_run"] is True
    assert all(row["can_change"] and not row["mine"] for row in rows_of(chair).values())
    viewer = await page_of(world, "vera")  # a Viewer with both ticks reads, and changes nothing
    assert viewer["can_run"] is False
    assert not any(row["can_change"] for row in rows_of(viewer).values())


async def test_no_meeting_yet_and_an_empty_list(world: World) -> None:
    await key_list(world, meeting=False)
    page = await page_of(world, "jo.sample")
    assert page["changes"] is None  # "No meeting yet."
    assert page["this_quarter"]["change_cents"] is None
    assert not any(row["new"] or row["changes"] for row in rows_of(page).values())


async def test_without_a_tick_there_is_no_list(world: World) -> None:
    await key_list(world)
    async with as_person(world, "nina") as browser:
        for answer in (
            await browser.get(PROJECTS),
            await browser.get(f"{PROJECTS}/suggested"),
            await browser.post(PROJECTS, json={"hubspot_deal_id": "14"}),
        ):
            assert answer.status_code == 403, answer.text


async def test_only_the_run_tick_adds_and_a_deal_taken_off_comes_back_the_same(
    world: World,
) -> None:
    listed = await key_list(world)
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "14"})
        assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    async with as_person(world, "vera") as browser:
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "14"})
        assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
    async with as_person(world, "chair") as browser:
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "14"})
        assert answer.status_code == 201, answer.text
        added = answer.json()
        assert (added["group"], added["focus"], added["on_list"], added["version"]) == (
            "bd",  # a Whales Pipeline deal starts in BD
            False,
            True,
            1,
        )
        again = await browser.post(PROJECTS, json={"hubspot_deal_id": "14"})
        assert (again.status_code, again.json()["code"]) == (409, "already_on_list")
        for missing in ("16", "999"):  # closed, or not in the copy
            answer = await browser.post(PROJECTS, json={"hubspot_deal_id": missing})
            assert (answer.status_code, answer.json()["code"]) == (404, "deal_not_found")
            assert "Sync with HubSpot" in answer.json()["detail"]
        answer = await browser.post(
            PROJECTS, json={"hubspot_deal_id": "15", "group": "cr", "focus": True}
        )
        assert (answer.status_code, answer.json()["code"]) == (422, "focus_bd_only")
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "x" * 40})
        assert answer.status_code == 422
        # The deal taken off before comes back as the same row, with its history.
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "20", "group": "cr"})
        assert answer.status_code == 201, answer.text
        back = answer.json()
        assert back["id"] == str(listed.projects["20"].id)
        assert (back["group"], back["version"], back["on_list"]) == ("cr", 2, True)
    lines = [
        (line.field, line.via, line.changed_by)
        for line in await all_rows(world, ProjectChange)
        if line.project_id == listed.projects["20"].id
    ]
    assert lines == [("added", "hand", listed.people["chair"].id)]


async def test_a_rep_moves_and_takes_off_only_their_own_project(world: World) -> None:
    listed = await key_list(world)
    nine, eleven, ten = (listed.projects[key].id for key in ("9", "11", "10"))
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.patch(f"{PROJECTS}/{nine}", json={"version": 1, "rating": 4})
        assert answer.status_code == 200, answer.text
        assert (answer.json()["rating"], answer.json()["version"]) == (4, 2)
        stale = await browser.patch(f"{PROJECTS}/{nine}", json={"version": 1, "rating": 5})
        assert (stale.status_code, stale.json()["code"]) == (409, "project_changed")
        same = await browser.patch(f"{PROJECTS}/{nine}", json={"version": 2, "rating": 4})
        assert same.json()["version"] == 2  # nothing changed: no new version
        theirs = await browser.patch(f"{PROJECTS}/{eleven}", json={"version": 1, "rating": 2})
        assert (theirs.status_code, theirs.json()["code"]) == (403, "not_your_project")
        theirs = await browser.delete(f"{PROJECTS}/{eleven}", params={"version": 1})
        assert (theirs.status_code, theirs.json()["code"]) == (403, "not_your_project")
        blank = await browser.patch(f"{PROJECTS}/{nine}", json={"version": 2, "group": None})
        assert blank.status_code == 422
        gone = await browser.delete(f"{PROJECTS}/{ten}", params={"version": 1})
        assert gone.status_code == 200, gone.text
        assert (gone.json()["on_list"], gone.json()["version"]) == (False, 2)
        again = await browser.patch(f"{PROJECTS}/{ten}", json={"version": 2, "rating": 1})
        assert (again.status_code, again.json()["code"]) == (404, "project_not_found")
        panel = await browser.get(f"{PROJECTS}/{ten}")  # taken off: the panel says so
        assert (panel.status_code, panel.json()["code"]) == (404, "project_off_list")
        never = await browser.get(f"{PROJECTS}/{uuid.uuid4()}")
        assert (never.status_code, never.json()["code"]) == (404, "project_not_found")
    async with as_person(world, "vera") as browser:
        answer = await browser.patch(f"{PROJECTS}/{nine}", json={"version": 2, "rating": 1})
        assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
    async with as_person(world, "chair") as browser:
        moved = await browser.patch(
            f"{PROJECTS}/{eleven}", json={"version": 1, "group": "bd", "focus": True}
        )
        assert moved.status_code == 200, moved.text
        assert (moved.json()["group"], moved.json()["focus"]) == ("bd", True)
        back = await browser.patch(f"{PROJECTS}/{eleven}", json={"version": 2, "group": "cr"})
        assert (back.json()["group"], back.json()["focus"]) == ("cr", False)  # BD only
        no = await browser.patch(f"{PROJECTS}/{eleven}", json={"version": 3, "focus": True})
        assert (no.status_code, no.json()["code"]) == (422, "focus_bd_only")
        dated = await browser.patch(
            f"{PROJECTS}/{eleven}", json={"version": 3, "strategy_on": "2027-01-20"}
        )
        assert dated.json()["strategy_on"] == "2027-01-20"
    # The history keeps every change, and the row taken off is still there.
    history = [
        (line.field, line.from_value, line.to_value, line.via)
        for line in sorted(await all_rows(world, ProjectChange), key=lambda row: row.changed_at)
        if line.project_id in (nine, ten, eleven)
    ]
    assert ("rating", "3", "4", "hand") in history
    assert ("taken_off", "bd", None, "hand") in history
    assert ("group", "cr", "bd", "hand") in history
    assert ("focus", "true", "false", "hand") in history
    assert ("strategy_on", None, "2027-01-20", "hand") in history
    kept = {row.id: row for row in await all_rows(world, Project)}
    assert kept[ten].removed_at is not None and kept[ten].removed_by == listed.people["jo"].id


async def restore(browser: Any, project_id: Any, version: int) -> Any:
    return await browser.post(f"{PROJECTS}/{project_id}/restore", json={"version": version})


async def test_undo_of_take_it_off_puts_the_same_row_back_for_the_same_people(
    world: World,
) -> None:
    listed = await key_list(world)
    ten = listed.projects["10"].id  # Jo's
    added_at = at(1)
    async with world.factory() as db:
        await db.execute(
            update(Project)
            .where(Project.id == ten)
            .values(added_by=listed.people["chair"].id, added_at=added_at)
        )
        await db.commit()
    async with as_person(world, "jo.sample") as jo:
        gone = await jo.delete(f"{PROJECTS}/{ten}", params={"version": 1})
        assert (gone.json()["on_list"], gone.json()["version"]) == (False, 2)
    for login, status, code in (
        ("sam.sample", 403, "not_your_project"),  # a rep, on someone else's project
        ("vera", 403, "viewer_read_only"),
        ("nina", 403, "feature_not_allowed"),
    ):
        async with as_person(world, login) as browser:
            answer = await restore(browser, ten, 2)
            assert (answer.status_code, answer.json()["code"]) == (status, code), login
    async with as_person(world, "jo.sample") as jo:
        stale = await restore(jo, ten, 1)
        assert (stale.status_code, stale.json()["code"]) == (409, "project_changed")
        never = await restore(jo, uuid.uuid4(), 1)
        assert (never.status_code, never.json()["code"]) == (404, "project_not_found")
        back = await restore(jo, ten, 2)
        assert back.status_code == 200, back.text
        assert (back.json()["id"], back.json()["on_list"], back.json()["version"]) == (
            str(ten),
            True,
            3,
        )
        twice = await restore(jo, ten, 2)  # Undo pressed twice: it is back, so it is done
        assert twice.status_code == 200, twice.text
        assert twice.json() == back.json()
        assert "10" in rows_of((await jo.get(PROJECTS)).json())
    kept = {row.id: row for row in await all_rows(world, Project)}[ten]
    assert (kept.added_by, kept.added_at) == (listed.people["chair"].id, added_at)  # as it was
    assert (kept.removed_at, kept.removed_by, kept.group_key) == (None, None, "bd")
    history = [
        (line.field, line.via, line.changed_by)
        for line in sorted(await all_rows(world, ProjectChange), key=lambda row: row.changed_at)
        if line.project_id == ten
    ]
    jo_id = listed.people["jo"].id
    assert history == [("taken_off", "hand", jo_id), ("added", "hand", jo_id)]


async def test_undo_works_when_the_deal_left_the_copy_and_is_done_when_it_is_back(
    world: World,
) -> None:
    listed = await key_list(world)
    nine, hq = listed.projects["9"].id, listed.projects["13"].id
    async with as_person(world, "chair") as chair:
        gone = await chair.delete(f"{PROJECTS}/{nine}", params={"version": 1})
        assert gone.status_code == 200, gone.text
        async with world.factory() as db:  # its deal closed and left the copy since
            await db.execute(delete(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "9"))
            await db.commit()
        again = await chair.post(PROJECTS, json={"hubspot_deal_id": "9"})
        assert (again.status_code, again.json()["code"]) == (404, "deal_not_found")  # Add can't
        back = await restore(chair, nine, 2)
        assert back.status_code == 200, back.text
        assert (back.json()["on_list"], back.json()["rating"], back.json()["strategy_on"]) == (
            True,
            3,
            "2026-12-22",
        )  # as it was, with its rating and strategy date

        # Someone adds the project back before Undo: Undo is done, and changes nothing.
        off = await chair.delete(f"{PROJECTS}/{hq}", params={"version": 1})
        assert off.status_code == 200, off.text
        added = await chair.post(PROJECTS, json={"hubspot_deal_id": "13"})
        assert added.status_code == 201, added.text
    async with as_person(world, "jo.sample") as jo:  # Northwind HQ's rep
        done = await restore(jo, hq, off.json()["version"])
        assert done.status_code == 200, done.text
        assert done.json() == added.json()
    lines = [line.field for line in await all_rows(world, ProjectChange) if line.project_id == hq]
    assert sorted(lines) == ["added", "taken_off"]  # Add's own line: none from Undo


async def test_the_panel_says_where_each_fact_is_from(world: World) -> None:
    listed = await key_list(world)
    project_id = listed.projects["10"].id
    async with as_person(world, "chair") as browser:
        await browser.patch(f"{PROJECTS}/{project_id}", json={"version": 1, "rating": 2})
    async with as_person(world, "jo.sample") as browser:
        answer = await browser.get(f"{PROJECTS}/{project_id}")
    assert answer.status_code == 200, answer.text
    panel = answer.json()
    assert (panel["group_name"], panel["section_name"]) == (
        "Business development",
        "To handover/strategy this quarter",
    )
    assert panel["card"]["reasons"][0]["words"] == "Contract by passed 12 days ago."
    assert panel["since_on"] == "2026-12-15" and panel["description"] is None
    sources = {source["fact"]: (source["where"], source["words"]) for source in panel["sources"]}
    assert sources["value"] == ("hubspot", "From HubSpot's Amount.")
    assert sources["rating"] == ("contour", "Kept in Contour HQ.")
    assert sources["location"] == ("hubspot", "From the company's city in HubSpot.")
    assert sources["description"][0] == "nowhere"
    assert [(line["field"], line["to_value"], line["by"]["name"]) for line in panel["history"]] == [
        ("rating", "2", "Chair Sample")
    ]


async def test_set_up_suggests_open_deals_of_two_million_or_more(world: World) -> None:
    world.clock.now = NOW
    await people(world)
    await deals(world)
    async with as_person(world, "jo.sample") as browser:
        assert (await browser.get(f"{PROJECTS}/suggested")).status_code == 403
    async with as_person(world, "chair") as browser:
        empty = (await browser.get(PROJECTS)).json()
        assert (empty["count"], empty["cards"], empty["can_run"]) == (0, [], True)
        suggested = (await browser.get(f"{PROJECTS}/suggested")).json()
        assert suggested["min_value_cents"] == 200_000_000
        assert [(deal["hubspot_deal_id"], deal["group"]) for deal in suggested["deals"]] == [
            ("13", "bd"),  # A$3M
            ("14", "bd"),  # A$2.5M
            ("9", "bd"),  # A$2.1M; never the closed A$5M one
        ]
        assert suggested["more"] is False
        answer = await browser.post(
            f"{PROJECTS}/set-up",
            json={
                "deals": [
                    {"hubspot_deal_id": "14"},
                    {"hubspot_deal_id": "9", "group": "cr"},
                    {"hubspot_deal_id": "404"},
                ]
            },
        )
        assert answer.status_code == 200, answer.text
        assert answer.json() == {"added": 2, "already": 0, "not_found": ["404"]}
        again = await browser.post(
            f"{PROJECTS}/set-up", json={"deals": [{"hubspot_deal_id": "14"}]}
        )
        assert again.json() == {"added": 0, "already": 1, "not_found": []}
        page = (await browser.get(PROJECTS)).json()
        assert sections_of(page)["cr_next"] == ["9"]  # moved to CR at set-up
        assert sections_of(page)["bd_next"] == ["14"]
        left = (await browser.get(f"{PROJECTS}/suggested")).json()
        assert [deal["hubspot_deal_id"] for deal in left["deals"]] == ["13"]
        found = (await browser.get(f"{PROJECTS}/deals", params={"q": "KIOSK"})).json()
        assert [deal["hubspot_deal_id"] for deal in found["deals"]] == ["15"]
        found = (await browser.get(f"{PROJECTS}/deals", params={"q": "100%_"})).json()
        assert found["deals"] == []  # the words are words, never a pattern
    lines = [(line.field, line.via) for line in await all_rows(world, ProjectChange)]
    assert lines == [("added", "set_up"), ("added", "set_up")]


async def test_with_sign_in_off_anyone_runs_the_list(world: World) -> None:
    listed = await key_list(world)
    world.settings(auth_required=False)
    async with world.browser() as browser:
        page = (await browser.get(PROJECTS)).json()
        assert page["can_run"] is True
        assert not any(row["mine"] for row in rows_of(page).values())
        answer = await browser.post(PROJECTS, json={"hubspot_deal_id": "14"})
        assert answer.status_code == 201, answer.text
        project_id = listed.projects["11"].id
        moved = await browser.patch(f"{PROJECTS}/{project_id}", json={"version": 1, "rating": 5})
        assert moved.status_code == 200, moved.text
