"""A card's buttons on Key projects, through the real routes (PLAN-V40 T6-5, choices 45 and 46),
on the test database with the fake HubSpot:

- a "Talk about these first" card (and the panel's) has the company's key, for Prep a call, and
  the version of the project's status update, for a change to it;
- "Set a new date" and "Add a next action" save that one field only, through the Edit, the check
  and the save, with the status words, the choice and AI's fills left exactly as they are;
- the answer says where it was saved (HubSpot or Contour HQ), and the row, the totals and the
  card follow;
- the server refuses a Viewer, and someone else's project without the Run tick;
- a save that can't be written says why in plain words and changes nothing;
- a whole update's check can't be saved as a part, or a part's as a whole;
- an update that was saved stays saved after a card's save, and after its Undo.

The teams are in `status_world.py` and `key_world.py`. Made-up names only.
"""

from datetime import date
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select

from apps.strategy_meeting import drafts, saving
from apps.strategy_meeting.tables import Project, ProjectChange, Update
from core.hubspot.client import HubSpotWriteUncertain
from core.hubspot.models import HubSpotDeal, HubSpotWrite
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot, deal_definitions, deal_field
from tests.strategy_meeting.helpers import API, as_person, person
from tests.strategy_meeting.key_world import key_list
from tests.strategy_meeting.status_world import (
    AMOUNT,
    CLOSE,
    LAST_MEETING,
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
PROJECTS = f"{API}/projects"
AI_ON = {"ai_strategy_drafts_enabled": True}
NEXT_STEP = "risks___challenges"  # the next action's HubSpot field, once the field map names it
CALL = "Call Lee about the board date"
CALL_WORDS = f"{CALL} (Jo Sample, by 18 Dec 2026)"


async def cards_page(browser: httpx.AsyncClient) -> dict[str, Any]:
    answer = await browser.get(UPDATES)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def card(found: dict[str, Any], deal_id: str) -> dict[str, Any]:
    (item,) = [item for item in found["items"] if item["deal_id"] == deal_id]
    return dict(item)


async def edit(
    browser: httpx.AsyncClient, project_id: Any, version: int, **body: Any
) -> httpx.Response:
    return await browser.patch(f"{UPDATES}/{project_id}", json={"version": version, **body})


async def check(
    browser: httpx.AsyncClient, project_id: Any, version: int, only: list[str] | None
) -> httpx.Response:
    body: dict[str, Any] = {"items": [{"project_id": str(project_id), "version": version}]}
    if only is not None:
        body["only"] = only
    return await browser.post(f"{UPDATES}/preview", json=body)


async def save(
    browser: httpx.AsyncClient, checked: dict[str, Any], only: list[str] | None
) -> httpx.Response:
    """Saves what the check gave, as the website does after its 5-second hold."""
    body: dict[str, Any] = {
        "items": [
            {
                "project_id": item["project_id"],
                "version": item["version"],
                "write_id": item["write_id"],
            }
            for item in checked["items"]
        ]
    }
    if only is not None:
        body["only"] = only
    return await browser.post(f"{UPDATES}/save", json=body)


async def save_field(
    browser: httpx.AsyncClient, project_id: Any, version: int, only: list[str]
) -> dict[str, Any]:
    """The check, then the save, of the named fields. The one result."""
    checked = await check(browser, project_id, version, only)
    assert checked.status_code == 200, checked.text
    saved = await save(browser, checked.json(), only)
    assert saved.status_code == 200, saved.text
    (result,) = saved.json()["items"]
    return dict(result)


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


async def updates_of(world: World, project_id: Any) -> dict[date, Update]:
    async with world.factory() as db:
        rows = await db.scalars(select(Update).where(Update.project_id == project_id))
        return {row.meeting_on: row for row in rows}


async def to_check(browser: httpx.AsyncClient) -> int:
    return int((await browser.get(f"{UPDATES}/count")).json()["to_check"])


def next_action(team: Team) -> dict[str, Any]:
    return {"what": CALL, "due_on": "2026-12-18", "owner_id": str(team.people["jo"].id)}


# --- Set a new date ------------------------------------------------------------------------------


async def test_set_a_new_date_saves_the_contract_date_only_to_hubspot(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = team.id_of("10")
    async with as_person(world, "jo.sample") as jo:
        waiting = await to_check(jo)
        changed = await edit(jo, southwind, 0, fields={"close_on": "2027-06-30"})
        assert changed.status_code == 200, changed.text
        before = changed.json()
        assert [field["field"] for field in before["fields"]] == ["close_date"]

        checked = await check(jo, southwind, before["version"], ["close_date"])
        assert checked.status_code == 200, checked.text
        (item,) = checked.json()["items"]
        assert (item["problem"], item["write_id"] is not None) == (None, True)
        assert changes(item) == [
            ("close_date", "hubspot", "2027-03-31", "2027-06-30", True, False)
        ]  # that one field: never the status words or the next action
        assert hubspot_writes(fake) == 0  # a check writes nothing

        saved = await save(jo, checked.json(), ["close_date"])
        assert saved.status_code == 200, saved.text
        (result,) = saved.json()["items"]
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        shown = result["card"]
        assert (shown["close_on"], shown["fields"]) == ("2027-06-30", [])  # the deal's own now
        # The update itself is as it was: a draft that was never saved, with the same words.
        assert (shown["state"], shown["saved_at"], shown["ready"]) == ("draft", None, False)
        for key in ("choice", "will_save", "own_text", "next_action", "no_next_action"):
            assert shown[key] == before[key], key
        assert (shown["draft"]["text"], shown["now"]["text"]) == (
            before["draft"]["text"],
            "Pricing sent.",
        )
        assert shown["version"] == before["version"] + 1
        assert await to_check(jo) == waiting

        again = await save(jo, checked.json(), ["close_date"])  # the same save, sent twice
        (twice,) = again.json()["items"]
        assert (twice["saved"], twice["problem"], twice["where"]) == (
            False,
            saving.PART_CHANGED,
            None,
        )

    deal = fake.deals["10"].properties
    assert (deal[NOTES], deal[CLOSE], deal[AMOUNT]) == ("Pricing sent.", "2027-06-30", "2500000")
    assert hubspot_writes(fake) == 1
    (write,) = await all_rows(world, HubSpotWrite)
    assert [field["property"] for field in write.plan["fields"]] == [CLOSE]
    assert [field["current"] for field in write.plan["fields"]] == ["2027-03-31"]  # logged
    assert (write.app, write.status) == ("strategy_meeting", "done")
    assert write.subject.endswith(":close_date")  # a part's own subject
    rows = await updates_of(world, team.projects["10"].id)
    assert (rows[TUESDAY].saved_at, rows[TUESDAY].saved_text) == (None, None)
    assert rows[LAST_MEETING].saved_text == "Pricing sent."


async def test_set_a_new_date_keeps_strategy_by_in_contour_hq_and_ais_fills_as_they_are(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_claude(world, FakeClaude())
    use_settings(world, **AI_ON)
    await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_SEVEN)
    northwind = team.id_of("9")
    async with as_person(world, "jo.sample") as jo:
        drafted = card(await cards_page(jo), "9")
        fills = [field for field in drafted["fields"] if field["source"] == "ai"]
        assert sorted(field["field"] for field in fills) == ["amount", "close_date"]
        changed = await edit(
            jo, northwind, drafted["version"], fields={"strategy_on": "2027-01-15"}
        )
        assert changed.status_code == 200, changed.text
        asked = len(fake.calls)

        checked = await check(jo, northwind, changed.json()["version"], ["strategy_on"])
        (item,) = checked.json()["items"]
        assert (item["problem"], item["write_id"]) == (None, None)  # nothing goes to HubSpot
        assert changes(item) == [("strategy_on", "contour", None, "2027-01-15", True, False)]
        saved = await save(jo, checked.json(), ["strategy_on"])
        (result,) = saved.json()["items"]
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "contour")
        shown = result["card"]
        assert shown["strategy_on"] == "2027-01-15"
        # AI's draft and its fills are exactly as they were, and nothing of them was written.
        assert shown["fields"] == drafted["fields"]
        assert shown["draft"] == drafted["draft"]
        assert (shown["state"], shown["saved_at"], shown["will_save"]) == (
            "draft",
            None,
            drafted["will_save"],
        )
    assert len(fake.calls) == asked  # HubSpot was asked nothing
    deal = fake.deals["9"].properties
    assert (deal[NOTES], deal.get(CLOSE), deal.get(AMOUNT)) == ("Layout agreed.", None, None)
    assert await all_rows(world, HubSpotWrite) == []
    async with world.factory() as db:
        project = await db.get(Project, team.projects["9"].id)
    assert project is not None and project.strategy_on == date(2027, 1, 15)
    lines = [(line.field, line.via, line.to_value) for line in await all_rows(world, ProjectChange)]
    assert lines == [("strategy_on", "update", "2027-01-15")]  # the list's history says so


# --- Add a next action ---------------------------------------------------------------------------


async def test_add_a_next_action_saves_it_only_and_key_projects_shows_it(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    jo_id = str(team.people["jo"].id)
    parts = {"what": CALL, "due_on": "2026-12-18", "owner": {"id": jo_id, "name": "Jo Sample"}}
    async with as_person(world, "jo.sample") as jo:
        for deal_id in ("9", "10"):  # never saved, and saved for the last meeting
            project_id = team.id_of(deal_id)
            changed = await edit(jo, project_id, 0, next_action=next_action(team))
            assert changed.status_code == 200, changed.text
            before = changed.json()
            checked = await check(jo, project_id, before["version"], ["next_action"])
            (item,) = checked.json()["items"]
            assert (item["problem"], item["write_id"]) == (None, None)
            assert changes(item) == [("next_action", "contour", None, CALL_WORDS, True, False)]
            saved = await save(jo, checked.json(), ["next_action"])
            (result,) = saved.json()["items"]
            assert (result["saved"], result["problem"], result["where"]) == (
                True,
                None,
                "contour",
            )
            shown = result["card"]
            assert (shown["now"]["next_action"], shown["now"]["action"]) == (CALL, parts)
            assert shown["next_action"] == parts  # it stays on the update as the rep's own
            assert (shown["state"], shown["saved_at"], shown["ready"]) == ("draft", None, False)
            assert (shown["now"]["text"], shown["will_save"]) == (
                before["now"]["text"],
                before["will_save"],
            )
            # A whole save of the update later keeps it: the same action isn't a change.
            whole = await check(jo, project_id, shown["version"], None)
            assert "next_action" not in [change[0] for change in changes(whole.json()["items"][0])]
        listed = (await jo.get(PROJECTS)).json()
    rows = {
        row["hubspot_deal_id"]: row
        for group in listed["groups"]
        for section in group["sections"]
        for row in section["projects"]
    }
    for deal_id in ("9", "10"):
        assert rows[deal_id]["next_action"] == {
            "what": CALL,
            "due_on": "2026-12-18",
            "owner": {"account_id": jo_id, "name": "Jo Sample"},
            "late": False,
            "source": "update",
        }
        assert rows[deal_id]["status_on"] == (None if deal_id == "9" else "2026-12-05")
    assert hubspot_writes(fake) == 0  # only the whole updates' checks are in the write log
    assert {write.status for write in await all_rows(world, HubSpotWrite)} == {"previewed"}
    # Northwind's update was never saved: this meeting's keeps the action, and stays unsaved.
    northwind = await updates_of(world, team.projects["9"].id)
    assert (northwind[TUESDAY].saved_next_action, northwind[TUESDAY].saved_at) == (CALL, None)
    assert northwind[TUESDAY].saved_text is None
    # Southwind's last saved update keeps it, with its words as they were.
    southwind = await updates_of(world, team.projects["10"].id)
    assert (southwind[LAST_MEETING].saved_next_action, southwind[LAST_MEETING].saved_text) == (
        CALL,
        "Pricing sent.",
    )
    assert southwind[TUESDAY].saved_next_action is None


async def test_a_next_action_kept_in_hubspot_goes_there_and_keeps_its_day_and_owner(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    assert fake.deal_fields is not None
    fake.deal_fields.append(deal_field(NEXT_STEP, "string", "textarea"))
    use_settings(world, strategy_meeting_field_next_action=NEXT_STEP)
    northwind = team.id_of("9")
    jo_id = str(team.people["jo"].id)
    async with as_person(world, "jo.sample") as jo:
        changed = await edit(jo, northwind, 0, next_action=next_action(team))
        assert changed.status_code == 200, changed.text
        checked = await check(jo, northwind, changed.json()["version"], ["next_action"])
        (item,) = checked.json()["items"]
        assert (item["problem"], item["write_id"] is not None) == (None, True)
        assert changes(item) == [("next_action", "hubspot", None, CALL_WORDS, True, False)]
        saved = await save(jo, checked.json(), ["next_action"])
        (result,) = saved.json()["items"]
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        assert result["card"]["now"]["action"] == {
            "what": CALL,
            "due_on": "2026-12-18",
            "owner": {"id": jo_id, "name": "Jo Sample"},
        }
    deal = fake.deals["9"].properties
    assert (deal[NEXT_STEP], deal[NOTES]) == (CALL_WORDS, "Layout agreed.")
    (write,) = await all_rows(world, HubSpotWrite)
    assert [field["property"] for field in write.plan["fields"]] == [NEXT_STEP]
    assert write.subject.endswith(":next_action")


# --- Who may -------------------------------------------------------------------------------------


async def test_the_server_refuses_a_viewer_and_someone_elses_project(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    await person(world, "nina", [])  # no Strategy meeting tick
    southwind = team.id_of("10")  # Jo's
    part = {"items": [{"project_id": southwind, "version": 1}], "only": ["close_date"]}

    async def tries(browser: httpx.AsyncClient) -> list[httpx.Response]:
        return [
            await edit(browser, southwind, 0, fields={"close_on": "2027-06-30"}),
            await browser.post(f"{UPDATES}/preview", json=part),
            await browser.post(f"{UPDATES}/save", json=part),
        ]

    for login, code in (
        ("vera", "viewer_read_only"),  # a Viewer, whatever their ticks
        ("sam.sample", "update_not_yours"),  # a rep, on someone else's project
        ("nina", "feature_not_allowed"),
    ):
        async with as_person(world, login) as browser:
            for answer in await tries(browser):
                assert (answer.status_code, answer.json()["code"]) == (403, code), login
                assert answer.headers["content-type"].startswith("application/problem+json")
    assert fake.calls == []  # each was refused before HubSpot was asked anything
    # And no update was made for this meeting.
    assert list(await updates_of(world, team.projects["10"].id)) == [LAST_MEETING]

    async with as_person(world, "chair") as chair:  # the Run tick: anyone's project
        changed = await edit(chair, southwind, 0, fields={"close_on": "2027-06-30"})
        assert changed.status_code == 200, changed.text
        result = await save_field(chair, southwind, changed.json()["version"], ["close_date"])
    assert (result["saved"], result["where"]) == (True, "hubspot")
    assert fake.deals["10"].properties[CLOSE] == "2027-06-30"


# --- A save that can't be written ----------------------------------------------------------------


async def test_a_save_hubspot_didnt_take_says_why_and_changes_nothing(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = team.id_of("10")
    async with as_person(world, "jo.sample") as jo:
        waiting = await to_check(jo)
        changed = await edit(jo, southwind, 0, fields={"close_on": "2027-06-30"})
        first = await check(jo, southwind, changed.json()["version"], ["close_date"])
        (item,) = first.json()["items"]
        fake.fail["update_deals"] = [
            HubSpotWriteUncertain("HubSpot didn't answer", "It timed out.")
        ]  # and the change never landed
        lost = await save(jo, first.json(), ["close_date"])
        (result,) = lost.json()["items"]
        assert (result["saved"], result["problem"], result["where"]) == (
            False,
            saving.PART_NOT_TAKEN,
            None,
        )
        shown = result["card"]
        # Nothing changed: the update is the draft it was, never "not saved", and the date
        # still waits on it.
        assert (shown["state"], shown["error"], shown["close_on"]) == ("draft", None, "2027-03-31")
        assert [field["field"] for field in shown["fields"]] == ["close_date"]
        assert fake.deals["10"].properties[CLOSE] == "2027-03-31"
        assert await to_check(jo) == waiting

        # Try again: a fresh check, then the save.
        retry = await check(jo, southwind, shown["version"], ["close_date"])
        (again,) = retry.json()["items"]
        assert again["write_id"] not in (None, item["write_id"])
        done = await save(jo, retry.json(), ["close_date"])
        assert (done.json()["items"][0]["saved"], done.json()["items"][0]["where"]) == (
            True,
            "hubspot",
        )
    assert fake.deals["10"].properties[CLOSE] == "2027-06-30"
    assert [write.status for write in await all_rows(world, HubSpotWrite)].count("done") == 1


async def test_a_refused_check_says_why_in_plain_words(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, hubspot_write_enabled=False)  # sending to HubSpot is off
    southwind = team.id_of("10")
    async with as_person(world, "jo.sample") as jo:
        changed = await edit(jo, southwind, 0, fields={"close_on": "2027-06-30"})
        version = changed.json()["version"]
        off = await check(jo, southwind, version, ["close_date"])
        (item,) = off.json()["items"]
        assert (item["problem"], item["write_id"]) == (saving.PART_OFF, None)
        result = await save_field(jo, southwind, version, ["close_date"])
        assert (result["saved"], result["problem"]) == (False, saving.PART_CHECK_FIRST)
        assert (result["card"]["state"], result["card"]["version"]) == ("draft", version)

        # A field with nothing new on the update: there is nothing to save.
        nothing = await check(jo, southwind, version, ["next_action"])
        assert nothing.json()["items"][0]["problem"] == saving.NOTHING_NEW
        result = await save_field(jo, southwind, version, ["next_action", "strategy_on"])
        assert (result["saved"], result["problem"]) == (False, saving.NOTHING_NEW)

        # The update changed since the page had it.
        stale = await check(jo, southwind, version - 1, ["close_date"])
        assert stale.json()["items"][0]["problem"] == saving.PART_CHANGED

        # Only a card's own fields can be named.
        for only in ([], ["amount"], ["status"], ["close_date"] * 4):
            body = {"items": [{"project_id": southwind, "version": version}], "only": only}
            for path in ("preview", "save"):
                assert (await jo.post(f"{UPDATES}/{path}", json=body)).status_code == 422, only
    assert hubspot_writes(fake) == 0
    for words in (
        saving.PART_OFF,
        saving.PART_DOWN,
        saving.PART_NOT_TAKEN,
        saving.PART_CHANGED,
        saving.PART_CHECK_FIRST,
        saving.PART_HELD,
        saving.NOTHING_NEW,
    ):
        assert not any(word in words for word in ("_", "/", "http", "Claude")), words


async def test_a_whole_check_cant_be_saved_as_a_part_or_a_part_as_a_whole(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = team.id_of("10")
    async with as_person(world, "jo.sample") as jo:
        changed = await edit(jo, southwind, 0, fields={"close_on": "2027-06-30"})
        version = changed.json()["version"]
        whole = await check(jo, southwind, version, None)
        part = await check(jo, southwind, version, ["close_date"])
        whole_id = whole.json()["items"][0]["write_id"]
        part_id = part.json()["items"][0]["write_id"]
        assert whole_id and part_id and whole_id != part_id

        as_part = await save(jo, whole.json(), ["close_date"])
        (result,) = as_part.json()["items"]
        assert (result["saved"], result["problem"]) == (False, saving.PART_CHECK_FIRST)
        as_whole = await save(jo, part.json(), None)
        (result,) = as_whole.json()["items"]
        assert (result["saved"], result["problem"]) == (False, saving.CHECK_FIRST)
        assert result["card"]["state"] == "draft"
    assert hubspot_writes(fake) == 0
    assert fake.deals["10"].properties[CLOSE] == "2027-03-31"


# --- An update that was saved stays saved --------------------------------------------------------


async def test_a_saved_update_stays_saved_after_a_cards_save_and_after_its_undo(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # the words are kept in Contour HQ
    southwind = team.id_of("10")
    async with as_person(world, "jo.sample") as jo:
        first = await check(jo, southwind, 0, None)
        saved = await save(jo, first.json(), None)  # the whole update, in Status updates
        (result,) = saved.json()["items"]
        assert (result["saved"], result["card"]["state"], result["where"]) == (True, "saved", None)
        whole = result["card"]
        waiting = await to_check(jo)

        # A card's date: the Edit makes it a draft for the hold, and the save leaves it saved.
        changed = await edit(jo, southwind, whole["version"], fields={"close_on": "2027-06-30"})
        assert changed.json()["state"] == "draft"
        result = await save_field(jo, southwind, changed.json()["version"], ["close_date"])
        assert (result["saved"], result["where"]) == (True, "hubspot")
        shown = result["card"]
        assert (shown["state"], shown["saved_at"], shown["ready"]) == (
            "saved",
            whole["saved_at"],
            True,
        )
        assert (shown["now"]["text"], shown["close_on"]) == (whole["now"]["text"], "2027-06-30")
        assert await to_check(jo) == waiting

        # Undo in the hold: the website takes the change back, and the update is saved again.
        changed = await edit(jo, southwind, shown["version"], fields={"close_on": "2027-09-30"})
        assert changed.json()["state"] == "draft"
        undone = await edit(jo, southwind, changed.json()["version"], undo_fields=["close_date"])
        assert (undone.json()["state"], undone.json()["fields"]) == ("saved", [])
        assert await to_check(jo) == waiting
    assert fake.deals["10"].properties[CLOSE] == "2027-06-30"
    assert hubspot_writes(fake) == 1


# --- Key projects: the card, the row and the totals ----------------------------------------------


def key_hubspot(world: World) -> FakeHubSpot:
    """Northwind level 3 as HubSpot has it, with the deals write scope and writing on."""
    fake = FakeHubSpot(
        deal_fields=[
            *deal_definitions(leave_out=(CLOSE, AMOUNT)),
            deal_field(CLOSE, "date", "date"),
            deal_field(AMOUNT, "number", "number"),
        ]
    )
    fake.grant_deal_writes()
    fake.add_deal("10", "101", dealname="Northwind level 3", **{CLOSE: "2026-12-05"})
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def key_page(browser: httpx.AsyncClient) -> dict[str, Any]:
    answer = await browser.get(PROJECTS)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def sections_of(page: dict[str, Any]) -> dict[str, list[str]]:
    return {
        section["key"]: [row["hubspot_deal_id"] for row in section["projects"]]
        for group in page["groups"]
        for section in group["sections"]
    }


def cards_of(page: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {card["deal_name"]: card for card in page["cards"]}


async def test_a_card_has_the_companys_key_and_its_updates_version(world: World) -> None:
    listed = await key_list(world)
    use_settings(world, strategy_meeting_field_status=None)
    level3 = listed.projects["10"].id
    async with as_person(world, "jo.sample") as jo:
        cards = cards_of(await key_page(jo))
        assert {name: (c["company_key"], c["update_version"]) for name, c in cards.items()} == {
            "Northwind level 3": ("101", 0),  # the key /companies/101 uses: HubSpot's company id
            "Northwind warehouse": ("102", 0),
            "Northwind HQ": ("101", 0),
            "Northwind store": ("102", 0),
        }
        panel = (await jo.get(f"{PROJECTS}/{level3}")).json()
        assert (panel["card"]["company_key"], panel["card"]["update_version"]) == ("101", 0)

        # A change to its status update moves the version the card gives.
        changed = await edit(jo, level3, 0, fields={"close_on": "2027-02-10"})
        assert changed.status_code == 200, changed.text
        cards = cards_of(await key_page(jo))
        assert cards["Northwind level 3"]["update_version"] == changed.json()["version"]

        # A deal that isn't in the copy has no company to prep a call for.
        async with world.factory() as db:
            await db.execute(delete(HubSpotDeal).where(HubSpotDeal.hubspot_deal_id == "11"))
            await db.commit()
        cards = cards_of(await key_page(jo))
        assert cards["Northwind store"]["company_key"] is None


async def test_after_a_cards_save_the_row_the_totals_and_the_card_follow(world: World) -> None:
    listed = await key_list(world)
    use_settings(world, strategy_meeting_field_status=None)
    fake = key_hubspot(world)
    level3 = listed.projects["10"].id
    jo_id = str(listed.people["jo"].id)
    async with as_person(world, "jo.sample") as jo:
        before = await key_page(jo)
        first = cards_of(before)["Northwind level 3"]
        assert [reason["kind"] for reason in first["reasons"]] == ["date_passed", "no_next_action"]
        assert sections_of(before)["bd_now"] == ["10", "9"]
        assert (before["this_quarter"]["count"], before["next_quarter"]["count"]) == (3, 1)

        # Set a new date: Contract by, as the row's date is. It moves to next quarter.
        changed = await edit(jo, level3, first["update_version"], fields={"close_on": "2027-02-10"})
        assert changed.status_code == 200, changed.text
        result = await save_field(jo, level3, changed.json()["version"], ["close_date"])
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        after = await key_page(jo)
        row = next(
            row
            for group in after["groups"]
            for section in group["sections"]
            for row in section["projects"]
            if row["hubspot_deal_id"] == "10"
        )
        assert (row["close_on"], row["section"], row["date_passed"]) == (
            "2027-02-10",
            "bd_next",
            False,
        )
        assert (sections_of(after)["bd_now"], sections_of(after)["bd_next"]) == (["9"], ["10"])
        assert (after["this_quarter"]["count"], after["next_quarter"]["count"]) == (2, 2)
        card_now = cards_of(after)["Northwind level 3"]
        assert [reason["kind"] for reason in card_now["reasons"]] == ["no_next_action"]
        assert card_now["update_version"] == result["card"]["version"]

        # Add a next action: the card has no reason left, so it leaves.
        action = {"what": "Send the level 3 test fit", "due_on": "2027-01-12", "owner_id": jo_id}
        changed = await edit(jo, level3, card_now["update_version"], next_action=action)
        assert changed.status_code == 200, changed.text
        result = await save_field(jo, level3, changed.json()["version"], ["next_action"])
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "contour")
        last = await key_page(jo)
        assert "Northwind level 3" not in cards_of(last)
        row = next(
            row
            for group in last["groups"]
            for section in group["sections"]
            for row in section["projects"]
            if row["hubspot_deal_id"] == "10"
        )
        assert (row["next_action"]["what"], row["next_action"]["due_on"], row["talk_first"]) == (
            "Send the level 3 test fit",
            "2027-01-12",
            False,
        )
        assert row["next_action"]["owner"] == {"account_id": jo_id, "name": "Jo Sample"}
    assert fake.deals["10"].properties[CLOSE] == "2027-02-10"
    assert hubspot_writes(fake) == 1  # the date, once: the next action is kept in Contour HQ
