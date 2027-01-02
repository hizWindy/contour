"""A card's buttons on Key projects, through the real routes (PLAN-V40 T6-5 and T6-7, choices 45
and 46, K-REVIEW's decision), on the test database with the fake HubSpot and the fake AI:

- a "Talk about these first" card (and the panel's) has the company's key, for Prep a call;
- the check of "Set a new date" or "Add a next action" carries the new value and writes nothing:
  the project's update is exactly as it was, and a check never saved leaves nothing behind;
- the save writes that one field and nothing else, with who and when in the project's history.
  The rep's own value for that field on the draft is replaced; their other unsaved edits and the
  update's state stay as they were;
- a check saves once, for its own field, project and person, while it is fresh;
- the server refuses a Viewer, someone else's project and no tick;
- HubSpot refusing, writes off and a value changed since the check change nothing, in plain
  words;
- a next action saved from a card leaves AI's draft of the status words to the day-before job;
- after a card's save, Key projects' row, totals and card follow.

The teams are in `status_world.py` and `key_world.py`. Made-up names only.
"""

import uuid
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, inspect, select, update

from apps.strategy_meeting import card_check, card_save, drafts, saving
from apps.strategy_meeting.tables import Project, ProjectChange, Update, UpdateField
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
    MONDAY_NOON,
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
NEW_CLOSE = {"close_on": "2027-06-30"}
NEW_STRATEGY = {"strategy_on": "2027-01-15"}


def an_action(team: Team, what: str = CALL) -> dict[str, Any]:
    return {"what": what, "due_on": "2026-12-18", "owner_id": str(team.people["jo"].id)}


def new_action(team: Team) -> dict[str, Any]:
    return {"next_action": an_action(team)}


def parts(team: Team) -> dict[str, Any]:
    """The next action as a card shows it."""
    jo = {"id": str(team.people["jo"].id), "name": "Jo Sample"}
    return {"what": CALL, "due_on": "2026-12-18", "owner": jo}


# --- The routes, as the website calls them -------------------------------------------------------


async def check(
    browser: httpx.AsyncClient, project_id: Any, field: str, value: dict[str, Any]
) -> httpx.Response:
    """A card's check: the one field, its new value, and no version."""
    body = {"items": [{"project_id": str(project_id)}], "only": [field], "value": value}
    return await browser.post(f"{UPDATES}/preview", json=body)


async def checked(
    browser: httpx.AsyncClient, project_id: Any, field: str, value: dict[str, Any]
) -> dict[str, Any]:
    answer = await check(browser, project_id, field, value)
    assert answer.status_code == 200, answer.text
    (item,) = answer.json()["items"]
    return dict(item)


async def save(
    browser: httpx.AsyncClient, project_id: Any, field: str, sealed: str
) -> httpx.Response:
    """A card's save, after the website's 5-second hold: the check's `card_check`, as it came."""
    body = {"items": [{"project_id": str(project_id), "card_check": sealed}], "only": [field]}
    return await browser.post(f"{UPDATES}/save", json=body)


async def saved(
    browser: httpx.AsyncClient, project_id: Any, field: str, sealed: str
) -> dict[str, Any]:
    answer = await save(browser, project_id, field, sealed)
    assert answer.status_code == 200, answer.text
    (result,) = answer.json()["items"]
    return dict(result)


async def save_card(
    browser: httpx.AsyncClient, project_id: Any, field: str, value: dict[str, Any]
) -> dict[str, Any]:
    """The check, then the save. The one result."""
    item = await checked(browser, project_id, field, value)
    assert (item["problem"], bool(item["card_check"])) == (None, True), item
    return await saved(browser, project_id, field, item["card_check"])


async def edit(
    browser: httpx.AsyncClient, project_id: Any, version: int, **body: Any
) -> dict[str, Any]:
    """Status updates' Edit: the rep's own unsaved changes on the draft."""
    answer = await browser.patch(f"{UPDATES}/{project_id}", json={"version": version, **body})
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def whole_save(browser: httpx.AsyncClient, project_id: Any, version: int) -> dict[str, Any]:
    """A whole update's check and save, as Status updates does."""
    pick = {"project_id": str(project_id), "version": version}
    first = await browser.post(f"{UPDATES}/preview", json={"items": [pick]})
    assert first.status_code == 200, first.text
    (item,) = first.json()["items"]
    again = {"project_id": item["project_id"], "version": item["version"]}
    body = {"items": [{**again, "write_id": item["write_id"]}]}
    answer = await browser.post(f"{UPDATES}/save", json=body)
    assert answer.status_code == 200, answer.text
    (result,) = answer.json()["items"]
    return dict(result)


async def cards_page(browser: httpx.AsyncClient) -> dict[str, Any]:
    answer = await browser.get(UPDATES)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def card(found: dict[str, Any], deal_id: str) -> dict[str, Any]:
    (item,) = [item for item in found["items"] if item["deal_id"] == deal_id]
    return dict(item)


async def to_check(browser: httpx.AsyncClient) -> int:
    return int((await browser.get(f"{UPDATES}/count")).json()["to_check"])


# --- What is stored ------------------------------------------------------------------------------


def columns(row: Any) -> dict[str, Any]:
    return {attr.key: getattr(row, attr.key) for attr in inspect(row).mapper.column_attrs}


async def snapshot(world: World, project_id: uuid.UUID) -> dict[str, Any]:
    """The project's updates, their fields, the project and its history, as stored."""
    async with world.factory() as db:
        rows = list(
            await db.scalars(
                select(Update).where(Update.project_id == project_id).order_by(Update.meeting_on)
            )
        )
        fields = list(
            await db.scalars(
                select(UpdateField)
                .where(UpdateField.update_id.in_([row.id for row in rows]))
                .order_by(UpdateField.update_id, UpdateField.field)
            )
        )
        project = await db.get(Project, project_id)
        history = list(
            await db.scalars(select(ProjectChange).where(ProjectChange.project_id == project_id))
        )
    return {
        "updates": [columns(row) for row in rows],
        "fields": [columns(row) for row in fields],
        "project": columns(project),
        "history": [columns(row) for row in history],
    }


async def updates_of(world: World, project_id: uuid.UUID) -> dict[date, Update]:
    async with world.factory() as db:
        rows = await db.scalars(select(Update).where(Update.project_id == project_id))
        return {row.meeting_on: row for row in rows}


# --- The check writes nothing --------------------------------------------------------------------


async def test_a_cards_check_leaves_the_update_exactly_as_it_was(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # the words are kept in Contour HQ
    northwind, southwind = team.projects["9"].id, team.projects["10"].id
    westwind = team.projects["13"].id  # Max's, with no update: the chair checks it
    async with as_person(world, "jo.sample") as jo:
        # Southwind: a draft with the rep's own unsaved edits, the card's three fields among them.
        await edit(
            jo,
            southwind,
            0,
            choice="own",
            own_text="Pricing agreed.",
            next_action=an_action(team, "Send the lease summary"),
            fields={"close_on": "2027-05-01", "strategy_on": "2027-02-01"},
        )
        # Northwind: saved for this meeting with "No next action".
        nothing = await edit(jo, northwind, 0, no_next_action=True)
        whole = await whole_save(jo, northwind, nothing["version"])
        assert (whole["saved"], whole["card"]["state"], whole["card"]["no_next_action"]) == (
            True,
            "saved",
            True,
        )
        for project_id in (southwind, northwind):
            before = await snapshot(world, project_id)
            for field, value in (
                ("close_date", NEW_CLOSE),
                ("strategy_on", NEW_STRATEGY),
                ("next_action", new_action(team)),
            ):
                item = await checked(jo, project_id, field, value)
                assert (item["problem"], item["write_id"]) == (None, None), (field, item)
                assert isinstance(item["card_check"], str) and item["card_check"], field
                assert [change["field"] for change in item["changes"]] == [field]
                assert item["update_id"] == str(before["updates"][-1]["id"])
                assert item["version"] == before["updates"][-1]["version"]
                assert await snapshot(world, project_id) == before, field
    async with as_person(world, "chair") as chair:
        item = await checked(chair, westwind, "next_action", new_action(team))
        assert (item["update_id"], item["version"], item["problem"]) == (None, 0, None)
        shown = [(change["field"], change["before"], change["after"]) for change in item["changes"]]
        assert shown == [("next_action", None, CALL_WORDS)]
    assert (await snapshot(world, westwind))["updates"] == []
    assert hubspot_writes(fake) == 0
    # Only the checks' own previews of Contract by, never written.
    assert {write.status for write in await all_rows(world, HubSpotWrite)} == {"previewed"}


async def test_a_check_never_saved_leaves_nothing_behind(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        before = await snapshot(world, northwind)
        page = await cards_page(jo)
        listed = (await jo.get(PROJECTS)).json()
        for field, value in (
            ("close_date", NEW_CLOSE),
            ("strategy_on", NEW_STRATEGY),
            ("next_action", new_action(team)),
        ):
            assert (await checked(jo, northwind, field, value))["card_check"]
        # Undo, Esc, a refusal or a closed tab: the website sends nothing more.
        assert await snapshot(world, northwind) == before
        assert await cards_page(jo) == page
        assert (await jo.get(PROJECTS)).json() == listed
    assert (before["updates"], before["history"]) == ([], [])
    assert (hubspot_writes(fake), fake.deals["9"].properties.get(CLOSE)) == (0, None)
    (write,) = await all_rows(world, HubSpotWrite)  # Contract by's preview, never applied
    assert (write.status, write.applied_at) == ("previewed", None)
    assert write.subject.startswith(f"strategy_card:{northwind}:close_date:")


# --- The save writes its one field ---------------------------------------------------------------


async def test_a_cards_save_writes_its_field_and_keeps_the_reps_other_edits(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = team.projects["10"].id
    jo_id = team.people["jo"].id
    async with as_person(world, "jo.sample") as jo:
        mine = await edit(
            jo,
            southwind,
            0,
            choice="own",
            own_text="Pricing agreed.",
            next_action=an_action(team, "Send the lease summary"),
            fields={
                "close_on": "2027-05-01",
                "strategy_on": "2027-02-01",
                "amount_cents": 300000000,
            },
        )
        assert [field["field"] for field in mine["fields"]] == [
            "amount",
            "close_date",
            "strategy_on",
        ]

        # Contract by, to HubSpot: the draft's own Contract by is replaced by the saved one.
        result = await save_card(jo, southwind, "close_date", NEW_CLOSE)
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        shown = result["card"]
        assert shown["close_on"] == "2027-06-30"
        assert [field["field"] for field in shown["fields"]] == ["amount", "strategy_on"]
        for key in ("state", "choice", "own_text", "next_action", "will_save", "saved_at"):
            assert shown[key] == mine[key], key
        assert shown["version"] == mine["version"] + 1

        # Strategy by, kept in Contour HQ.
        result = await save_card(jo, southwind, "strategy_on", NEW_STRATEGY)
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "contour")
        shown = result["card"]
        assert (shown["strategy_on"], [field["field"] for field in shown["fields"]]) == (
            "2027-01-15",
            ["amount"],
        )
        assert (shown["state"], shown["choice"], shown["own_text"]) == (
            "draft",
            "own",
            "Pricing agreed.",
        )

        # The next action: the draft's own is replaced by the saved one.
        result = await save_card(jo, southwind, "next_action", new_action(team))
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "contour")
        shown = result["card"]
        assert (shown["next_action"], shown["now"]["action"]) == (parts(team), parts(team))
        assert (shown["state"], shown["saved_at"], shown["own_text"]) == (
            "draft",
            None,
            "Pricing agreed.",
        )
        assert [field["field"] for field in shown["fields"]] == ["amount"]
        panel = (await jo.get(f"{PROJECTS}/{southwind}")).json()

    deal = fake.deals["10"].properties
    assert (deal[CLOSE], deal[AMOUNT], deal[NOTES]) == ("2027-06-30", "2500000", "Pricing sent.")
    assert hubspot_writes(fake) == 1  # Contract by, and nothing else
    (write,) = [row for row in await all_rows(world, HubSpotWrite) if row.status == "done"]
    assert [field["property"] for field in write.plan["fields"]] == [CLOSE]
    assert write.subject.startswith(f"strategy_card:{southwind}:close_date:")
    # Who and when, for each of the three fields, on this meeting's update.
    rows = await updates_of(world, southwind)
    lines = sorted(await all_rows(world, ProjectChange), key=lambda line: line.field)
    assert [
        (line.field, line.from_value, line.to_value, line.via, line.changed_by, line.changed_at)
        for line in lines
    ] == [
        ("close_date", "2027-03-31", "2027-06-30", "update", jo_id, MONDAY_NOON),
        ("next_action", None, CALL_WORDS, "update", jo_id, MONDAY_NOON),
        ("strategy_on", None, "2027-01-15", "update", jo_id, MONDAY_NOON),
    ]
    assert {line.update_id for line in lines} == {rows[TUESDAY].id}
    assert {(line["field"], line["via"], line["by"]["name"]) for line in panel["history"]} == {
        ("close_date", "update", "Jo Sample"),
        ("next_action", "update", "Jo Sample"),
        ("strategy_on", "update", "Jo Sample"),
    }
    # The update is the draft it was: never saved, and its last saved one keeps the action.
    assert (rows[TUESDAY].state, rows[TUESDAY].saved_at, rows[TUESDAY].saved_text) == (
        "draft",
        None,
        None,
    )
    assert (rows[LAST_MEETING].saved_next_action, rows[LAST_MEETING].saved_text) == (
        CALL,
        "Pricing sent.",
    )


async def test_a_saved_update_stays_saved_after_a_cards_save(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        nothing = await edit(jo, northwind, 0, no_next_action=True)
        whole = (await whole_save(jo, northwind, nothing["version"]))["card"]
        assert (whole["state"], whole["no_next_action"]) == ("saved", True)
        waiting = await to_check(jo)
        (was,) = (await snapshot(world, northwind))["updates"]

        result = await save_card(jo, northwind, "close_date", NEW_CLOSE)
        assert (result["saved"], result["where"], result["card"]["state"]) == (
            True,
            "hubspot",
            "saved",
        )
        result = await save_card(jo, northwind, "next_action", new_action(team))
        shown = result["card"]
        assert (shown["state"], shown["saved_at"], shown["ready"]) == (
            "saved",
            whole["saved_at"],
            True,
        )
        # The draft's "No next action" is replaced by the saved one.
        assert (shown["no_next_action"], shown["next_action"], shown["now"]["action"]) == (
            False,
            parts(team),
            parts(team),
        )
        assert await to_check(jo) == waiting
    (row,) = (await snapshot(world, northwind))["updates"]
    for key in ("state", "saved_at", "saved_by", "saved_text", "error", "choice", "own_text"):
        assert row[key] == was[key], key
    assert (row["saved_next_action"], row["next_action"], row["version"]) == (
        CALL,
        CALL,
        was["version"] + 2,
    )
    assert fake.deals["9"].properties[CLOSE] == "2027-06-30"


async def test_a_next_actions_line_keeps_its_link_and_no_phone_number(world: World) -> None:
    """People read the history again, so a link to join stays in it (PLAN-V41 T3-9)."""
    team = await a_team(world)
    a_hubspot(world)
    northwind = team.projects["9"].id
    said = "Join https://teams.microsoft.com/l/meetup-join/19%3ameeting_x and call {number}"
    action = an_action(team, said.format(number="0412 345 678"))
    async with as_person(world, "jo.sample") as jo:
        result = await save_card(jo, northwind, "next_action", {"next_action": action})
        assert result["saved"] is True
    (line,) = await all_rows(world, ProjectChange)
    assert line.to_value == (
        f"{said.format(number='[number left out]')} (Jo Sample, by 18 Dec 2026)"
    )


async def test_a_next_action_kept_in_hubspot_goes_there_with_its_line(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    assert fake.deal_fields is not None
    fake.deal_fields.append(deal_field(NEXT_STEP, "string", "textarea"))
    use_settings(world, strategy_meeting_field_next_action=NEXT_STEP)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        item = await checked(jo, northwind, "next_action", new_action(team))
        assert [(change["where"], change["after"]) for change in item["changes"]] == [
            ("hubspot", CALL_WORDS)
        ]
        result = await saved(jo, northwind, "next_action", item["card_check"])
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        assert result["card"]["now"]["action"] == parts(team)
    deal = fake.deals["9"].properties
    assert (deal[NEXT_STEP], deal[NOTES]) == (CALL_WORDS, "Layout agreed.")
    (line,) = await all_rows(world, ProjectChange)
    assert (line.field, line.from_value, line.to_value, line.changed_by) == (
        "next_action",
        None,
        CALL_WORDS,
        team.people["jo"].id,
    )


# --- Once, for its own field, project and person -------------------------------------------------


async def test_a_check_saves_once(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind, northwind = team.projects["10"].id, team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        for project_id, field, value in (
            (southwind, "close_date", NEW_CLOSE),  # HubSpot's, on an update from last week
            (northwind, "next_action", new_action(team)),  # Contour HQ's, on no update yet
        ):
            item = await checked(jo, project_id, field, value)
            first = await saved(jo, project_id, field, item["card_check"])
            again = await saved(jo, project_id, field, item["card_check"])
            assert (first["saved"], first["where"] is not None) == (True, True), field
            assert (again["saved"], again["problem"], again["where"]) == (
                False,
                card_save.PART_CHANGED,
                None,
            )
    assert hubspot_writes(fake) == 1
    assert sorted(line.field for line in await all_rows(world, ProjectChange)) == [
        "close_date",
        "next_action",
    ]


async def test_a_check_saves_only_its_own_field_project_and_person_while_fresh(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind, northwind = team.projects["10"].id, team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        sealed = (await checked(jo, southwind, "strategy_on", NEW_STRATEGY))["card_check"]
        before = await snapshot(world, southwind)
        changed = sealed[:40] + ("A" if sealed[40] != "A" else "B") + sealed[41:]
        for project_id, field, sent in (
            (southwind, "next_action", sealed),  # another field
            (southwind, "close_date", sealed),
            (northwind, "strategy_on", sealed),  # another project
            (southwind, "strategy_on", changed),  # changed on the way
            (southwind, "strategy_on", "not a check"),
        ):
            result = await saved(jo, project_id, field, sent)
            assert (result["saved"], result["problem"]) == (False, card_save.PART_CHECK_FIRST)
    async with as_person(world, "chair") as chair:  # the Run tick, with Jo's check
        result = await saved(chair, southwind, "strategy_on", sealed)
        assert (result["saved"], result["problem"]) == (False, card_save.PART_CHECK_FIRST)
    world.clock.now = MONDAY_NOON + card_check.LIVES + timedelta(seconds=1)
    async with as_person(world, "jo.sample") as jo:
        result = await saved(jo, southwind, "strategy_on", sealed)  # too old
        assert (result["saved"], result["problem"]) == (False, card_save.PART_CHECK_FIRST)
        assert await snapshot(world, southwind) == before
        result = await save_card(jo, southwind, "strategy_on", NEW_STRATEGY)  # a fresh one
        assert (result["saved"], result["where"]) == (True, "contour")
    assert fake.calls == []  # nothing of it is HubSpot's


async def test_a_value_kept_in_contour_hq_changed_since_the_check_is_refused(world: World) -> None:
    team = await a_team(world)
    a_hubspot(world)
    use_settings(world)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        item = await checked(jo, northwind, "strategy_on", NEW_STRATEGY)
        async with world.factory() as db:  # Key projects moved its date since, in another tab
            await db.execute(
                update(Project).where(Project.id == northwind).values(strategy_on=date(2027, 2, 2))
            )
            await db.commit()
        result = await saved(jo, northwind, "strategy_on", item["card_check"])
    assert (result["saved"], result["problem"]) == (
        False,
        card_save.PART_MOVED.format(named="Strategy by"),
    )
    assert result["card"]["strategy_on"] == "2027-02-02"
    assert await all_rows(world, ProjectChange) == []


# --- Who may -------------------------------------------------------------------------------------


async def test_the_server_refuses_a_viewer_someone_elses_project_and_no_tick(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    await person(world, "nina", [])  # no Strategy meeting tick
    southwind = team.projects["10"].id  # Jo's
    async with as_person(world, "jo.sample") as jo:
        sealed = (await checked(jo, southwind, "close_date", NEW_CLOSE))["card_check"]
    asked = list(fake.calls)
    for login, code in (
        ("vera", "viewer_read_only"),  # a Viewer, whatever their ticks
        ("sam.sample", "update_not_yours"),  # a rep, on someone else's project
        ("nina", "feature_not_allowed"),
    ):
        async with as_person(world, login) as browser:
            for answer in (
                await check(browser, southwind, "close_date", NEW_CLOSE),
                await save(browser, southwind, "close_date", sealed),
            ):
                assert (answer.status_code, answer.json()["code"]) == (403, code), login
                assert answer.headers["content-type"].startswith("application/problem+json")
    assert fake.calls == asked  # each was refused before HubSpot was asked anything
    assert list(await updates_of(world, southwind)) == [LAST_MEETING]

    async with as_person(world, "chair") as chair:  # the Run tick: anyone's project
        result = await save_card(chair, southwind, "close_date", NEW_CLOSE)
    assert (result["saved"], result["where"]) == (True, "hubspot")
    assert fake.deals["10"].properties[CLOSE] == "2027-06-30"
    (line,) = await all_rows(world, ProjectChange)
    assert (line.field, line.changed_by) == ("close_date", team.people["chair"].id)


# --- A save that can't be written changes nothing ------------------------------------------------


async def test_hubspot_refusing_leaves_everything_as_it_was(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind, northwind = team.projects["10"].id, team.projects["9"].id
    later = {"close_on": "2027-09-30"}
    async with as_person(world, "jo.sample") as jo:
        await edit(jo, southwind, 0, choice="own", own_text="Pricing agreed.", fields=NEW_CLOSE)
        for project_id in (southwind, northwind):  # a draft with the rep's edits, and no update
            waiting = await to_check(jo)
            before = await snapshot(world, project_id)
            item = await checked(jo, project_id, "close_date", later)
            fake.fail["update_deals"] = [
                HubSpotWriteUncertain("HubSpot didn't answer", "It timed out.")
            ]  # and the change never landed
            result = await saved(jo, project_id, "close_date", item["card_check"])
            assert (result["saved"], result["problem"], result["where"]) == (
                False,
                card_save.PART_NOT_TAKEN,
                None,
            )
            assert await snapshot(world, project_id) == before
            assert await to_check(jo) == waiting
            # Try again: a fresh check, then the save.
            result = await save_card(jo, project_id, "close_date", later)
            assert (result["saved"], result["where"]) == (True, "hubspot")
    assert (fake.deals["10"].properties[CLOSE], fake.deals["9"].properties[CLOSE]) == (
        "2027-09-30",
        "2027-09-30",
    )


async def test_writes_off_leave_everything_as_it_was(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = team.projects["10"].id
    async with as_person(world, "jo.sample") as jo:
        sealed = (await checked(jo, southwind, "close_date", NEW_CLOSE))["card_check"]
        before = await snapshot(world, southwind)
        use_settings(world, hubspot_write_enabled=False)  # sending to HubSpot is turned off
        off = await checked(jo, southwind, "close_date", NEW_CLOSE)
        assert (off["problem"], off["card_check"]) == (card_save.PART_OFF, None)
        result = await saved(jo, southwind, "close_date", sealed)
        assert (result["saved"], result["problem"]) == (False, card_save.PART_OFF)
        assert await snapshot(world, southwind) == before
        # A next action kept in Contour HQ still saves.
        result = await save_card(jo, southwind, "next_action", new_action(team))
        assert (result["saved"], result["where"]) == (True, "contour")
    assert (hubspot_writes(fake), fake.deals["10"].properties[CLOSE]) == (0, "2027-03-31")


async def test_a_deal_changed_in_hubspot_since_the_check_is_refused_as_a_whole_save_is(
    world: World,
) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world, strategy_meeting_field_status=None)  # Contract by is HubSpot's only part
    southwind = team.projects["10"].id
    async with as_person(world, "jo.sample") as jo:
        item = await checked(jo, southwind, "close_date", NEW_CLOSE)
        assert [(change["before"], change["after"]) for change in item["changes"]] == [
            ("2027-03-31", "2027-06-30")
        ]
        before = await snapshot(world, southwind)
        fake.deals["10"].properties[CLOSE] = "2027-04-30"  # someone changed it in HubSpot
        result = await saved(jo, southwind, "close_date", item["card_check"])
        assert (result["saved"], result["problem"]) == (
            False,
            card_save.PART_HELD.format(named="Contract by"),
        )
        assert await snapshot(world, southwind) == before

        # A whole update's save is refused the same way.
        mine = await edit(jo, southwind, 0, fields=NEW_CLOSE)
        pick = {"project_id": str(southwind), "version": mine["version"]}
        whole = (await jo.post(f"{UPDATES}/preview", json={"items": [pick]})).json()["items"][0]
        fake.deals["10"].properties[CLOSE] = "2027-05-31"
        again = {"project_id": str(southwind), "version": whole["version"]}
        body = {"items": [{**again, "write_id": whole["write_id"]}]}
        (result,) = (await jo.post(f"{UPDATES}/save", json=body)).json()["items"]
        assert (result["saved"], result["problem"]) == (
            False,
            saving.HELD.format(named="Contract by"),
        )
    assert (hubspot_writes(fake), fake.deals["10"].properties[CLOSE]) == (0, "2027-05-31")


# --- The request ---------------------------------------------------------------------------------


async def test_a_cards_change_names_one_field_and_its_value(world: World) -> None:
    team = await a_team(world)
    fake = a_hubspot(world)
    use_settings(world)
    southwind = str(team.projects["10"].id)
    one = {"project_id": southwind}
    two = [one, {"project_id": str(team.projects["9"].id)}]
    checks: list[dict[str, Any]] = [
        {"items": [one], "only": ["close_date", "strategy_on"], "value": NEW_CLOSE},
        {"items": [one], "only": ["amount"], "value": NEW_CLOSE},  # not a card's field
        {"items": [one], "only": ["close_date"]},  # no value
        {"items": [one], "only": ["close_date"], "value": NEW_STRATEGY},  # another field's
        {"items": [one], "only": ["close_date"], "value": {**NEW_CLOSE, **NEW_STRATEGY}},
        {"items": [{**one, "version": 1}], "only": ["close_date"], "value": NEW_CLOSE},
        {"items": two, "only": ["close_date"], "value": NEW_CLOSE},  # two projects
        {"items": [one], "only": ["close_date"], "value": {"close_on": "1999-12-31"}},
        {"items": [one]},  # a whole update's check needs its version
        {"items": [{**one, "version": 1}], "value": NEW_CLOSE},  # a value with no field
    ]
    with_id = {**one, "card_check": "x", "write_id": str(uuid.uuid4())}
    saves: list[dict[str, Any]] = [
        {"items": [{**one, "card_check": "x", "version": 1}], "only": ["close_date"]},
        {"items": [with_id], "only": ["close_date"]},
        {"items": [one], "only": ["close_date"]},  # no check
        {"items": [{**item, "card_check": "x"} for item in two], "only": ["close_date"]},
        {"items": [{**one, "card_check": "x" * 4_001}], "only": ["close_date"]},
        {"items": [{**one, "version": 1, "card_check": "x"}]},  # a whole save has no check
        {"items": [one]},  # a whole save needs its version
    ]
    async with as_person(world, "jo.sample") as jo:
        for body in checks:
            assert (await jo.post(f"{UPDATES}/preview", json=body)).status_code == 422, body
        for body in saves:
            assert (await jo.post(f"{UPDATES}/save", json=body)).status_code == 422, body
        # A next action needs words, and someone on the team.
        for action in ({"what": "   "}, {"what": CALL, "owner_id": str(uuid.uuid4())}):
            answer = await check(jo, southwind, "next_action", {"next_action": action})
            assert (answer.status_code, answer.json()["code"]) == (422, "update_invalid")
        # The value there now: nothing new to save.
        same = await checked(jo, southwind, "close_date", {"close_on": "2027-03-31"})
        assert (same["problem"], same["card_check"], same["changes"]) == (
            card_save.NOTHING_NEW,
            None,
            [],
        )
    assert list(await updates_of(world, team.projects["10"].id)) == [LAST_MEETING]
    assert hubspot_writes(fake) == 0
    for words in (
        card_save.NOTHING_NEW,
        card_save.PART_CHANGED,
        card_save.PART_CHECK_FIRST,
        card_save.PART_MOVED,
        card_save.PART_OFF,
        card_save.PART_DOWN,
        card_save.PART_NOT_TAKEN,
        card_save.PART_HELD,
        card_save.NO_OWNER,
        card_save.NO_WORDS,
        card_save.NO_DAY,
    ):
        assert not any(word in words for word in ("_", "/", "http", "Claude")), words


# --- AI's draft still comes (finding 1) ----------------------------------------------------------


async def test_a_next_action_saved_from_a_card_leaves_ais_draft_to_the_job(world: World) -> None:
    team = await a_team(world)
    a_hubspot(world)
    claude = use_claude(world, FakeClaude())
    use_settings(world, **AI_ON)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        result = await save_card(jo, northwind, "next_action", new_action(team))
        assert (result["saved"], result["card"]["draft"]["by"]) == (True, "code")
    await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_NOON)
    assert len(claude.asked) == 1  # Northwind: the only project with calls and meetings to read
    async with as_person(world, "jo.sample") as jo:
        shown = card(await cards_page(jo), "9")
    assert (shown["draft"]["by"], shown["now"]["action"], shown["next_action"]) == (
        "ai",
        parts(team),
        None,
    )
    row = (await updates_of(world, northwind))[TUESDAY]
    assert (row.saved_next_action, row.saved_at, row.ai_text is not None) == (CALL, None, True)


async def test_a_cards_next_action_in_place_of_the_drafts_leaves_ais_draft_to_the_job(
    world: World,
) -> None:
    team = await a_team(world)
    a_hubspot(world)
    claude = use_claude(world, FakeClaude())
    use_settings(world, **AI_ON)
    northwind = team.projects["9"].id
    async with as_person(world, "jo.sample") as jo:
        await edit(jo, northwind, 0, next_action=an_action(team, "Send the lease summary"))
        result = await save_card(jo, northwind, "next_action", new_action(team))
        assert result["card"]["next_action"] == parts(team)  # the draft's own, replaced
    await drafts.draft_all(world.app, status_settings(**AI_ON), now=MONDAY_NOON)
    assert len(claude.asked) == 1
    async with as_person(world, "jo.sample") as jo:
        shown = card(await cards_page(jo), "9")
        assert (shown["draft"]["by"], shown["next_action"], shown["now"]["action"]) == (
            "ai",
            parts(team),
            parts(team),
        )
        # A whole save of AI's draft keeps the saved next action: the rep's own wins over AI's.
        result = await whole_save(jo, northwind, shown["version"])
    assert (result["saved"], result["card"]["now"]["action"]) == (True, parts(team))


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


def row_of(page: dict[str, Any], deal_id: str) -> dict[str, Any]:
    found: dict[str, Any] = next(
        row
        for group in page["groups"]
        for section in group["sections"]
        for row in section["projects"]
        if row["hubspot_deal_id"] == deal_id
    )
    return found


async def test_a_card_has_the_companys_key_and_needs_no_version(world: World) -> None:
    listed = await key_list(world)
    use_settings(world, strategy_meeting_field_status=None)
    level3 = listed.projects["10"].id
    async with as_person(world, "jo.sample") as jo:
        cards = cards_of(await key_page(jo))
        assert {name: found["company_key"] for name, found in cards.items()} == {
            "Northwind level 3": "101",  # the key /companies/101 uses: HubSpot's company id
            "Northwind warehouse": "102",
            "Northwind HQ": "101",
            "Northwind store": "102",
        }
        assert not any("update_version" in found for found in cards.values())
        panel = (await jo.get(f"{PROJECTS}/{level3}")).json()
        assert panel["card"]["company_key"] == "101"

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
        result = await save_card(jo, level3, "close_date", {"close_on": "2027-02-10"})
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "hubspot")
        after = await key_page(jo)
        moved = row_of(after, "10")
        assert (moved["close_on"], moved["section"], moved["date_passed"]) == (
            "2027-02-10",
            "bd_next",
            False,
        )
        assert (sections_of(after)["bd_now"], sections_of(after)["bd_next"]) == (["9"], ["10"])
        assert (after["this_quarter"]["count"], after["next_quarter"]["count"]) == (2, 2)
        card_now = cards_of(after)["Northwind level 3"]
        assert [reason["kind"] for reason in card_now["reasons"]] == ["no_next_action"]

        # Add a next action: the card has no reason left, so it leaves.
        action = {"what": "Send the level 3 test fit", "due_on": "2027-01-12", "owner_id": jo_id}
        result = await save_card(jo, level3, "next_action", {"next_action": action})
        assert (result["saved"], result["problem"], result["where"]) == (True, None, "contour")
        last = await key_page(jo)
        assert "Northwind level 3" not in cards_of(last)
        row = row_of(last, "10")
        assert (row["next_action"]["what"], row["next_action"]["due_on"], row["talk_first"]) == (
            "Send the level 3 test fit",
            "2027-01-12",
            False,
        )
        assert row["next_action"]["owner"] == {"account_id": jo_id, "name": "Jo Sample"}
    assert fake.deals["10"].properties[CLOSE] == "2027-02-10"
    assert hubspot_writes(fake) == 1  # the date, once: the next action is kept in Contour HQ
