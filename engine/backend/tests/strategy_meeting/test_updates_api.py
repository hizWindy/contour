"""Saving status updates through the real routes (PLAN-V38 T3-2, choices 3, 12, 20 and 21), on the
test database with the fake HubSpot:

- the status field replaced in HubSpot, with its old value kept in the write log, and written
  once;
- a suggested value written only when it's accepted ("Don't fill", then "Fill it");
- a rep changes, saves, moves and takes off only their own projects, and the Run tick anyone's;
  a Viewer gets 403;
- a HubSpot failure leaves the update "not saved", with Try again, and nothing written twice;
- "Keep the old one" keeps the status, and the rep's other changes still save (T3-5);
- an Edit frees a save a stopped backend left "saving" (T3-5), and one that leaves nothing to
  save keeps a saved update saved (PLAN-V40 T6-5);
- the next action as it stands comes in parts, so a kept card that gets new words keeps its day
  and owner, and "No next action" keeps AI's draft action off it (T3-5);
- a save that stays in Contour HQ never says HubSpot;
- the team tab, the tiles and the side menu's count;
- each card and team row in its section on Key projects, as the grid has it;
- a move or a take off through Key projects' own path: its rules, and history lines that say they
  came from the update;
- the deal's "Strategy meeting" field never refuses a move, and Admin can't set it.

The team and its projects are in `status_world.py`. Made-up names only.
"""

import uuid
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from apps.strategy_meeting import drafts, saving
from apps.strategy_meeting.tables import Project, ProjectChange, Update
from core.config import EDITABLE_KEYS
from core.hubspot.client import HubSpotWriteUncertain
from core.hubspot.models import HubSpotDeal, HubSpotWrite
from core.prefs.service import TEXT
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, add, as_person
from tests.strategy_meeting.status_world import (
    AMOUNT,
    CLOSE,
    MONDAY_SEVEN,
    NOTES,
    TUESDAY,
    FakeClaude,
    Team,
    a_hubspot,
    a_team,
    hubspot_writes,
    status_settings,
    use_claude,
    use_settings,
)

pytestmark = pytest.mark.integration

UPDATES = f"{API}/updates"
AI_ON = {"ai_strategy_drafts_enabled": True}
ACTION = "Book the board's sign-off (Jo Sample, by 12 Jan 2027)"


async def page(browser: httpx.AsyncClient, **query: str) -> dict[str, Any]:
    answer = await browser.get(UPDATES, params=query)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def card(found: dict[str, Any], deal_id: str) -> dict[str, Any]:
    (item,) = [item for item in found["items"] if item["deal_id"] == deal_id]
    return dict(item)


async def edit(
    browser: httpx.AsyncClient, team: Team, deal_id: str, version: int, **body: Any
) -> httpx.Response:
    return await browser.patch(
        f"{UPDATES}/{team.id_of(deal_id)}", json={"version": version, **body}
    )


async def preview(
    browser: httpx.AsyncClient, team: Team, *picks: tuple[str, int]
) -> httpx.Response:
    items = [{"project_id": team.id_of(deal_id), "version": version} for deal_id, version in picks]
    return await browser.post(f"{UPDATES}/preview", json={"items": items})


async def save(browser: httpx.AsyncClient, checked: dict[str, Any]) -> httpx.Response:
    """Saves what the preview gave, as the website does after its 5-second hold."""
    items = [
        {"project_id": item["project_id"], "version": item["version"], "write_id": item["write_id"]}
        for item in checked["items"]
    ]
    return await browser.post(f"{UPDATES}/save", json={"items": items})


def changes(item: dict[str, Any]) -> list[tuple[str, str, Any, Any, bool, bool]]:
    return [
        (
            change["field"],
            change["where"],
            change["before"],
            change["after"],
            change["written"],
            change["fill"],
        )
        for change in item["changes"]
    ]


# --- Saving to HubSpot ---------------------------------------------------------------------------


async def test_saving_replaces_the_status_in_hubspot_and_writes_an_accepted_fill_only(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_claude(world, FakeClaude())
    use_settings(world, **AI_ON)
    await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_SEVEN)
    text = "Lee Sample confirmed the budget of A$2.5M."

    async with as_person(world, "jo.sample") as browser:
        shown = card(await page(browser), "9")
        assert (shown["draft"]["by"], shown["goes_to_hubspot"]) == ("ai", True)
        # "Don't fill" on both, then "Fill it" on the contract date.
        skipped = await edit(
            browser,
            team,
            "9",
            shown["version"],
            fills=[{"field": "amount", "fill": False}, {"field": "close_date", "fill": False}],
        )
        assert skipped.status_code == 200, skipped.text
        assert [field["fill"] for field in skipped.json()["fields"]] == [False, False]
        taken = await edit(
            browser,
            team,
            "9",
            skipped.json()["version"],
            fills=[{"field": "close_date", "fill": True}],
        )
        assert taken.status_code == 200, taken.text

        checked = await preview(browser, team, ("9", taken.json()["version"]))
        assert checked.status_code == 200, checked.text
        (item,) = checked.json()["items"]
        assert (item["problem"], item["write_id"] is not None) == (None, True)
        assert changes(item) == [
            ("status", "hubspot", "Layout agreed.", text, True, False),
            ("close_date", "hubspot", None, "2027-06-30", True, True),
            ("next_action", "contour", None, ACTION, True, False),  # not mapped: kept here
        ]  # never the amount: "Don't fill"
        assert hubspot_writes(fake) == 0  # a preview writes nothing

        saved = await save(browser, checked.json())
        assert saved.status_code == 200, saved.text
        (result,) = saved.json()["items"]
        assert (result["saved"], result["problem"]) == (True, None)
        assert (result["card"]["state"], result["card"]["ready"]) == ("saved", True)
        assert result["card"]["now"]["text"] == text  # saved since the copy: shown at once

        again = await save(browser, checked.json())  # the same save, sent twice
        (twice,) = again.json()["items"]
        assert (twice["saved"], twice["problem"]) == (False, saving.CHANGED)
        count = await browser.get(f"{UPDATES}/count")

    deal = fake.deals["9"].properties
    assert (deal[NOTES], deal[CLOSE], deal.get(AMOUNT)) == (text, "2027-06-30", None)
    assert hubspot_writes(fake) == 1  # once, for both fields
    (write,) = await all_rows(world, HubSpotWrite)
    old = {field["property"]: field["current"] for field in write.plan["fields"]}
    assert old == {NOTES: "Layout agreed.", CLOSE: None}  # the old value, logged
    assert (write.app, write.status) == ("strategy_meeting", "done")
    assert count.json() == {"meeting_on": "2026-12-15", "to_check": 1}  # Southwind's is left


async def test_a_hubspot_failure_leaves_the_update_not_saved_with_try_again(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    async with as_person(world, "jo.sample") as browser:
        first = await preview(browser, team, ("9", 0))  # no draft saved yet: code's is made
        assert first.status_code == 200, first.text
        (item,) = first.json()["items"]
        assert item["version"] == 1 and item["write_id"] is not None
        fake.fail["update_deals"] = [
            HubSpotWriteUncertain("HubSpot didn't answer", "It timed out.")
        ]  # and the change never landed
        lost = await save(browser, first.json())
        (result,) = lost.json()["items"]
        assert (result["saved"], result["problem"]) == (False, saving.NOT_TAKEN)
        assert (result["card"]["state"], result["card"]["error"]) == (
            "not_saved",
            saving.NOT_TAKEN,
        )
        assert fake.deals["9"].properties[NOTES] == "Layout agreed."
        assert (await browser.get(f"{UPDATES}/count")).json()["to_check"] == 2

        # Try again: a fresh check, then the save.
        retry = await preview(browser, team, ("9", result["card"]["version"]))
        (again,) = retry.json()["items"]
        assert again["write_id"] not in (None, item["write_id"])
        done = await save(browser, retry.json())
        assert done.json()["items"][0]["saved"] is True

    code_text = fake.deals["9"].properties[NOTES] or ""
    assert code_text.startswith("No update yet. Since 15 Oct: a call on 12 Dec")
    assert hubspot_writes(fake) == 2  # the lost try, then the save: the field written once
    assert [write.status for write in await all_rows(world, HubSpotWrite)].count("done") == 1


async def test_a_second_save_of_the_same_update_writes_the_new_text(world: World) -> None:
    """Each save has its own subject in HubSpot's write log (the update's id and version), so a
    corrected update is written again, never answered with the first save."""
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    corrected = "Test fit sent. Pricing goes out next week."
    async with as_person(world, "jo.sample") as browser:
        first = await preview(browser, team, ("9", 0))
        saved = await save(browser, first.json())
        (result,) = saved.json()["items"]
        assert result["saved"] is True
        code_text = fake.deals["9"].properties[NOTES]

        changed = await edit(
            browser, team, "9", result["card"]["version"], own_text=corrected, choice="own"
        )
        assert changed.status_code == 200, changed.text
        assert (changed.json()["state"], changed.json()["will_save"]) == ("draft", corrected)
        second = await preview(browser, team, ("9", changed.json()["version"]))
        (item,) = second.json()["items"]
        assert item["write_id"] not in (None, first.json()["items"][0]["write_id"])
        assert changes(item)[0] == ("status", "hubspot", code_text, corrected, True, False)
        again = await save(browser, second.json())
        assert again.json()["items"][0]["saved"] is True

    assert fake.deals["9"].properties[NOTES] == corrected
    writes = await all_rows(world, HubSpotWrite)
    assert [write.status for write in writes] == ["done", "done"]
    assert len({write.subject for write in writes}) == 2
    assert hubspot_writes(fake) == 2


async def test_keeping_the_old_one_still_saves_the_reps_other_changes(world: World) -> None:
    """Rating 4 and a new contract date in Edit, then "Keep the old one" (T3-5): the status stays
    as HubSpot has it, and the rating and the date are saved."""
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    async with as_person(world, "jo.sample") as jo:
        changed = await edit(jo, team, "10", 0, fields={"rating": 4, "close_on": "2027-06-30"})
        assert changed.status_code == 200, changed.text
        kept = await edit(jo, team, "10", changed.json()["version"], choice="keep_old")
        assert kept.status_code == 200, kept.text
        shown = kept.json()
        assert (shown["choice"], shown["will_save"], shown["goes_to_hubspot"]) == (
            "keep_old",
            "Pricing sent.",
            True,  # the contract date
        )
        checked = await preview(jo, team, ("10", shown["version"]))
        assert checked.status_code == 200, checked.text
        (item,) = checked.json()["items"]
        assert (item["problem"], item["write_id"] is not None) == (None, True)
        assert changes(item) == [
            ("close_date", "hubspot", "2027-03-31", "2027-06-30", True, False),
            ("rating", "contour", None, "4", True, False),
        ]  # never the status or the next action: they are kept
        saved = await save(jo, checked.json())
        (result,) = saved.json()["items"]
        assert (result["saved"], result["problem"]) == (True, None)
        assert (result["card"]["state"], result["card"]["now"]["text"]) == (
            "saved",
            "Pricing sent.",
        )

    deal = fake.deals["10"].properties
    assert (deal[NOTES], deal[CLOSE]) == ("Pricing sent.", "2027-06-30")
    (write,) = await all_rows(world, HubSpotWrite)
    assert [field["property"] for field in write.plan["fields"]] == [CLOSE]
    async with world.factory() as db:
        southwind = await db.get(Project, team.projects["10"].id)
    assert southwind is not None and southwind.rating == 4


async def test_an_edit_frees_a_save_a_stopped_backend_left(world: World) -> None:
    """A card left "saving" for more than 5 minutes (the backend stopped part way, T3-5): an Edit
    makes it a draft again, and it saves at once, not 5 minutes after the Edit."""
    team = await a_team(world)
    use_settings(world, strategy_meeting_field_status=None)  # kept in Contour HQ: no HubSpot
    await add(
        world,
        Update(
            project_id=team.projects["9"].id,
            meeting_on=TUESDAY,
            owner_id=team.people["jo"].id,
            state="saving",
            code_text="No update yet.",
            updated_at=world.clock.now - saving.STUCK_AFTER - timedelta(minutes=1),
        ),
    )
    async with as_person(world, "jo.sample") as jo:
        shown = card(await page(jo), "9")
        assert shown["state"] == "saving"
        changed = await edit(jo, team, "9", shown["version"], fields={"rating": 4})
        assert changed.status_code == 200, changed.text
        assert changed.json()["state"] == "draft"  # waits to be saved, and isn't "saving"
        checked = await preview(jo, team, ("9", changed.json()["version"]))
        (item,) = checked.json()["items"]
        assert item["problem"] is None
        saved = await save(jo, checked.json())
    (result,) = saved.json()["items"]
    assert (result["saved"], result["problem"], result["card"]["state"]) == (True, None, "saved")


async def test_an_edit_that_leaves_nothing_to_save_keeps_a_saved_update_saved(world: World) -> None:
    """An Edit of a saved update makes it a draft that waits to be saved. Taking the change back
    leaves nothing to save, so it is saved again (`saving._settle`), not a draft to check."""
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # the words are kept in Contour HQ
    async with as_person(world, "jo.sample") as jo:
        checked = await preview(jo, team, ("10", 0))
        (result,) = (await save(jo, checked.json())).json()["items"]
        assert (result["saved"], result["card"]["state"]) == (True, "saved")
        version = result["card"]["version"]
        changed = await edit(jo, team, "10", version, fields={"close_on": "2027-06-30"})
        assert changed.json()["state"] == "draft"  # waits to be saved
        undone = await edit(jo, team, "10", changed.json()["version"], undo_fields=["close_date"])
        assert (undone.json()["state"], undone.json()["fields"]) == ("saved", [])
    assert hubspot_writes(fake) == 0


async def test_now_gives_the_next_action_in_parts_so_keeping_it_keeps_its_day_and_owner(
    world: World,
) -> None:
    """Southwind's last update had a next action, by 12 Jan for Jo: `now` gives it in parts
    (T3-5). A kept card that gets new words sends them back as the rep's own (the website's
    body), so the save keeps the day and the owner, and the next action is no change."""
    team = await a_team(world)
    use_settings(world, strategy_meeting_field_status=None)  # kept in Contour HQ: no HubSpot
    jo_id = team.people["jo"].id
    async with world.factory() as db:
        await db.execute(
            update(Update)
            .where(Update.project_id == team.projects["10"].id)
            .values(
                saved_next_action="Send the test fit",
                saved_next_action_on=date(2027, 1, 12),
                saved_next_action_owner_id=jo_id,
            )
        )
        await db.commit()
    parts = {
        "what": "Send the test fit",
        "due_on": "2027-01-12",
        "owner": {"id": str(jo_id), "name": "Jo Sample"},
    }
    async with as_person(world, "jo.sample") as jo:
        shown = card(await page(jo), "10")
        assert (shown["now"]["next_action"], shown["now"]["action"]) == ("Send the test fit", parts)
        kept = await edit(jo, team, "10", shown["version"], choice="keep_old")
        assert kept.status_code == 200, kept.text
        action = kept.json()["now"]["action"]
        own = await edit(
            jo,
            team,
            "10",
            kept.json()["version"],
            choice="own",
            own_text="Southwind signed the lease.",
            next_action={
                "what": action["what"],
                "due_on": action["due_on"],
                "owner_id": action["owner"]["id"],
            },
        )
        assert own.status_code == 200, own.text
        checked = await preview(jo, team, ("10", own.json()["version"]))
        (item,) = checked.json()["items"]
        assert changes(item) == [
            ("status", "contour", "Pricing sent.", "Southwind signed the lease.", True, False)
        ]  # the next action is the one there now: no change
        saved = await save(jo, checked.json())
    (result,) = saved.json()["items"]
    assert (result["saved"], result["card"]["now"]["action"]) == (True, parts)


async def test_no_next_action_keeps_ais_draft_action_off_a_kept_card(world: World) -> None:
    """A kept card with no next action there now gets new words (T3-5). "No next action" in the
    website's body keeps AI's draft action off it, and the save keeps none."""
    team = await a_team(world)
    use_settings(world, strategy_meeting_field_status=None)  # kept in Contour HQ: no HubSpot
    southwind = team.projects["10"].id
    await add(
        world,
        Update(
            project_id=southwind,
            meeting_on=TUESDAY,
            owner_id=team.people["jo"].id,
            state="draft",
            choice="keep_old",
            code_text="Pricing sent.",
            ai_text="Lee Sample confirmed the budget.",
            ai_next_action="Book the board's sign-off",
            ai_next_action_on=date(2027, 1, 12),
            ai_made_at=MONDAY_SEVEN,
        ),
    )
    async with as_person(world, "jo.sample") as jo:
        shown = card(await page(jo), "10")
        assert (shown["choice"], shown["now"]["action"], shown["no_next_action"]) == (
            "keep_old",
            None,
            False,
        )
        assert shown["draft"]["next_action"]["what"] == "Book the board's sign-off"
        both = await edit(
            jo,
            team,
            "10",
            shown["version"],
            next_action={"what": "Call the CFO"},
            no_next_action=True,
        )
        assert both.status_code == 422, both.text
        assert both.json()["detail"] == "Choose a next action or no next action, not both."
        own = await edit(
            jo,
            team,
            "10",
            shown["version"],
            choice="own",
            own_text="Southwind signed the lease.",
            no_next_action=True,
        )
        assert own.status_code == 200, own.text
        assert (own.json()["no_next_action"], own.json()["next_action"]) == (True, None)
        checked = await preview(jo, team, ("10", own.json()["version"]))
        (item,) = checked.json()["items"]
        assert changes(item) == [
            ("status", "contour", "Pricing sent.", "Southwind signed the lease.", True, False)
        ]  # never AI's next action
        saved = await save(jo, checked.json())
    (result,) = saved.json()["items"]
    assert (result["saved"], result["card"]["now"]["action"]) == (True, None)
    async with world.factory() as db:
        row = await db.scalar(
            select(Update).where(Update.project_id == southwind, Update.meeting_on == TUESDAY)
        )
    assert row is not None and (row.saved_text, row.saved_next_action) == (
        "Southwind signed the lease.",
        None,
    )


# --- Who may change what -------------------------------------------------------------------------


async def test_a_rep_changes_only_their_own_projects_and_the_run_tick_anyones(
    world: World,
) -> None:
    team = await a_team(world)
    fake: FakeHubSpot = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # kept in Contour HQ: no HubSpot

    async with as_person(world, "sam.sample") as sam:
        others = await sam.get(UPDATES, params={"person_id": str(team.people["jo"].id)})
        assert (others.status_code, others.json()["code"]) == (403, "updates_not_open")
        for answer in (
            await edit(sam, team, "9", 0, choice="keep_old"),
            await preview(sam, team, ("9", 0)),
            await sam.post(
                f"{UPDATES}/save",
                json={"items": [{"project_id": team.id_of("9"), "version": 1}]},
            ),
        ):
            assert (answer.status_code, answer.json()["code"]) == (403, "update_not_yours")
        assert await all_rows(world, HubSpotWrite) == []  # refused before any preview

    async with as_person(world, "jo.sample") as jo:
        moved = await edit(jo, team, "10", 0, fields={"group": "cr", "rating": 4})
        assert moved.status_code == 200, moved.text
        assert moved.json()["goes_to_hubspot"] is False  # never "to HubSpot" for this save
        checked = await preview(jo, team, ("10", moved.json()["version"]))
        (item,) = checked.json()["items"]
        assert {change["where"] for change in item["changes"]} == {"contour"}
        assert item["write_id"] is None
        assert (await save(jo, checked.json())).json()["items"][0]["saved"] is True

    async with as_person(world, "chair") as chair:
        jos = await page(chair, person_id=str(team.people["jo"].id))
        assert [item["deal_id"] for item in jos["items"]] == ["9", "10"]
        off = await edit(chair, team, "13", 0, fields={"take_off": True})
        assert off.status_code == 200, off.text
        checked = await preview(chair, team, ("13", off.json()["version"]))
        result = (await save(chair, checked.json())).json()["items"][0]
        assert result["saved"] is True
        everyone = await chair.get(f"{UPDATES}/team")

    async with world.factory() as db:
        southwind = await db.get(Project, team.projects["10"].id)
        westwind = await db.get(Project, team.projects["13"].id)
        history = list(await db.scalars(select(ProjectChange).order_by(ProjectChange.field)))
    assert southwind is not None and (southwind.group_key, southwind.rating) == ("cr", 4)
    assert westwind is not None and westwind.removed_at is not None
    assert westwind.removed_by == team.people["chair"].id
    assert [(row.field, row.via) for row in history] == [
        ("group", "update"),
        ("rating", "update"),
        ("taken_off", "update"),
    ]
    names = {row["person"]["name"] for row in everyone.json()["rows"]}
    assert "Max Sample" not in names  # Westwind's is off the list: Max owns nothing now
    assert hubspot_writes(fake) == 0


async def test_a_viewer_reads_and_changes_nothing(world: World) -> None:
    team = await a_team(world)
    a_hubspot(world)
    use_settings(world)
    async with as_person(world, "vera") as vera:
        read = await page(vera)
        assert (read["items"], read["can_save"]) == ([], False)
        for answer in (
            await edit(vera, team, "9", 0, choice="keep_old"),
            await preview(vera, team, ("9", 0)),
            await vera.post(
                f"{UPDATES}/save",
                json={"items": [{"project_id": team.id_of("9"), "version": 1}]},
            ),
            await vera.post(f"{UPDATES}/remind", json={"person_id": str(team.people["jo"].id)}),
        ):
            assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")


# --- The team, the tiles and the count -----------------------------------------------------------


async def test_the_team_tab_the_tiles_and_the_count(world: World) -> None:
    team = await a_team(world)
    use_settings(world)
    async with as_person(world, "jo.sample") as jo:
        rows = (await jo.get(f"{UPDATES}/team")).json()["rows"]
        mine = await page(jo)
        count = (await jo.get(f"{UPDATES}/count")).json()
    async with as_person(world, "sam.sample") as sam:
        sams = (await sam.get(f"{UPDATES}/count")).json()

    assert [
        (
            row["person"]["name"],
            row["role"],
            row["total"],
            row["ready"],
            row["mark"],
            row["is_me"],
            row["can_remind"],
        )
        for row in rows
    ] == [
        ("Jo Sample", "BD rep", 2, 0, "not_started", True, False),
        ("Max Sample", "BD rep", 1, 0, "not_started", False, True),
        ("Sam Sample", "BD rep", 1, 1, "ready", False, False),
    ]
    (sams_project,) = rows[2]["projects"]
    assert (sams_project["state"], sams_project["ready_reason"], sams_project["status"]) == (
        "up_to_date",
        "nothing_new",
        "Handover booked.",
    )
    tiles = mine["tiles"]
    assert (tiles["projects"], tiles["ready"]) == (4, 1)
    assert [person["person"]["name"] for person in tiles["not_started"]] == ["Max Sample"]
    assert tiles["mine_up_to_date"] == []
    assert (mine["person"]["name"], mine["can_save"], mine["ai_on"]) == ("Jo Sample", True, False)
    assert [item["deal_id"] for item in mine["items"]] == ["9", "10"]
    assert (count["to_check"], sams["to_check"]) == (2, 0)
    assert mine["person"]["id"] == str(team.people["jo"].id)


async def test_each_card_and_team_row_is_in_its_section_on_key_projects(world: World) -> None:
    team = await a_team(world)
    use_settings(world)
    async with world.factory() as db:  # Northwind's a Focus follow-up; Eastwind's due this quarter
        northwind = await db.get(Project, team.projects["9"].id)
        eastwind = await db.get(HubSpotDeal, "11")
        assert northwind is not None and eastwind is not None
        northwind.focus = True
        eastwind.close_date = date(2026, 12, 23)
        await db.commit()
    async with as_person(world, "chair") as chair:
        grid = await chair.get(f"{API}/projects")
        rows = (await chair.get(f"{UPDATES}/team")).json()["rows"]
    async with as_person(world, "jo.sample") as jo:
        mine = await page(jo)
    on_grid = {
        row["hubspot_deal_id"]: section["key"]
        for group in grid.json()["groups"]
        for section in group["sections"]
        for row in section["projects"]
    }
    assert on_grid == {"9": "bd_focus", "10": "bd_next", "11": "cr_now", "13": "bd_next"}
    assert [(item["deal_id"], item["section"]) for item in mine["items"]] == [
        ("9", on_grid["9"]),
        ("10", on_grid["10"]),
    ]
    in_team = {
        project["project_id"]: project["section"] for row in rows for project in row["projects"]
    }
    assert in_team == {team.id_of(deal_id): section for deal_id, section in on_grid.items()}


async def test_a_move_goes_through_key_projects_own_path_and_rules(world: World) -> None:
    team = await a_team(world)
    a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # kept in Contour HQ: no HubSpot
    async with world.factory() as db:
        northwind = await db.get(Project, team.projects["9"].id)
        assert northwind is not None
        northwind.focus = True
        await db.commit()

    async with as_person(world, "jo.sample") as jo:
        to_cr = await edit(jo, team, "9", 0, fields={"group": "cr"})  # a Focus project to CR
        focus = await edit(jo, team, "10", 0, fields={"focus": True})  # BD now
        assert to_cr.status_code == focus.status_code == 200, (to_cr.text, focus.text)
    async with as_person(world, "chair") as chair:  # Key projects moves Southwind's to CR
        moved = await chair.patch(
            f"{API}/projects/{team.id_of('10')}", json={"version": 1, "group": "cr"}
        )
        assert moved.status_code == 200, moved.text
    async with as_person(world, "jo.sample") as jo:
        checked = await preview(
            jo, team, ("9", to_cr.json()["version"]), ("10", focus.json()["version"])
        )
        items = {item["project_id"]: item for item in checked.json()["items"]}
        refused = items[team.id_of("10")]  # the list's rule, before anything is written
        assert refused["problem"] == (
            "Only a Business development project can be a Focus follow-up project."
        )
        answer = (await save(jo, {"items": [items[team.id_of("9")]]})).json()["items"]
        assert [item["saved"] for item in answer] == [True]

    async with world.factory() as db:
        northwind = await db.get(Project, team.projects["9"].id)
        southwind = await db.get(Project, team.projects["10"].id)
        history = list(await db.scalars(select(ProjectChange)))
    assert northwind is not None and (northwind.group_key, northwind.focus) == ("cr", False)
    assert southwind is not None and (southwind.group_key, southwind.focus) == ("cr", False)
    update_id = uuid.UUID(items[team.id_of("9")]["update_id"])
    assert sorted(
        (row.field, row.via, row.project_id, row.from_value, row.to_value, row.update_id)
        for row in history
    ) == [
        ("focus", "update", northwind.id, "true", "false", update_id),  # CR ends Focus follow-up
        ("group", "hand", southwind.id, "bd", "cr", None),
        ("group", "update", northwind.id, "bd", "cr", update_id),
    ]


async def test_the_deals_strategy_meeting_field_never_refuses_a_move(world: World) -> None:
    team = await a_team(world)
    a_hubspot(world)
    use_settings(  # named in engine/.env: Key projects doesn't follow it, so nothing reads it
        world, strategy_meeting_field_status=None, strategy_meeting_field_list="strategy_meeting"
    )
    async with as_person(world, "jo.sample") as jo:
        moved = await edit(jo, team, "10", 0, fields={"group": "cr"})
        assert moved.status_code == 200, moved.text
        checked = await preview(jo, team, ("10", moved.json()["version"]))
        (item,) = checked.json()["items"]
        assert item["problem"] is None
        assert (await save(jo, checked.json())).json()["items"][0]["saved"] is True
        places = {place["field"]: place["where"] for place in (await page(jo))["places"]}
    assert places["list"] == "contour"
    async with world.factory() as db:
        southwind = await db.get(Project, team.projects["10"].id)
    assert southwind is not None and southwind.group_key == "cr"
    assert "strategy_meeting_field_list" not in EDITABLE_KEYS  # not in Admin
    assert "strategy_meeting_field_list" not in TEXT
