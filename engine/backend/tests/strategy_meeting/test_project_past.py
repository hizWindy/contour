"""One project's actions and meetings through the real routes (PLAN-V40 T6-2, choice 41), on the
made-up list of `key_world.py` with one more meeting, on the test database:

- a project's actions from every meeting, the open ones first (the late ones on top), then the
  done and closed ones, newest first, a page at a time;
- its meetings, newest first, each with its day, what was said, and the actions and changes
  agreed for it;
- nothing from another project;
- a project that was taken off the list still reading its past, while its panel is a 404;
- the same access as the panel: either tick (a Viewer too), 403 without one, anyone with sign-in
  off;
- the panel's two counts, for the tabs;
- no AI request and no HubSpot request.

Today is Thursday 17 Dec 2026. The meetings were on Tuesday 8 Dec and Tuesday 15 Dec. Made-up
people and companies only (Northwind, Jo Sample).
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import update

from apps.strategy_meeting.tables import Action, AgreedChange, Meeting, Note, Project
from core.api.deps import claude_dependency
from core.claude.client import claude_holder
from tests.core.auth_world import World
from tests.core.hubspot_fake import FakeHubSpot
from tests.strategy_meeting.helpers import API, add, as_person
from tests.strategy_meeting.key_world import Listed, key_list

pytestmark = pytest.mark.integration

PROJECTS = f"{API}/projects"
EIGHTH = date(2026, 12, 8)
FIFTEENTH = date(2026, 12, 15)


def at(day: int, hour: int = 2, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=UTC)


@dataclass
class Past:
    listed: Listed
    first: Meeting  # 8 Dec
    last: Meeting  # 15 Dec
    ids: dict[str, uuid.UUID]  # the warehouse's actions, by a short name

    def project(self, deal_id: str) -> uuid.UUID:
        return self.listed.projects[deal_id].id


@pytest.fixture
def no_outside(world: World, monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """No AI and no HubSpot: Claude fails the test if asked, and the fake HubSpot counts calls."""

    def no_claude(*_: Any) -> Any:
        raise AssertionError("A project's past never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    fake = FakeHubSpot()
    world.app.state.hubspot_provider = lambda: fake
    return fake


async def a_past(world: World) -> Past:
    """The warehouse (deal 12, Sam's) has four actions over two meetings: one late, one due
    later, one done and one closed. Each meeting has notes and a change for it. The fit-out
    (deal 9) and the project taken off the list (deal 20) have their own."""
    listed = await key_list(world)
    last = listed.meeting
    assert last is not None
    people = {key: user.id for key, user in listed.people.items()}
    warehouse, fit_out, old = (listed.projects[key] for key in ("12", "9", "20"))
    first = Meeting(
        meeting_on=EIGHTH,
        state="ended",
        started_at=at(7, 22),
        ended_at=at(7, 23),
        chair_id=people["chair"],
        minutes_sent_at=at(7, 23, 30),
    )
    await add(world, first)

    def action(meeting: Meeting, project_id: uuid.UUID, deal_id: str, **values: Any) -> Action:
        return Action(
            id=uuid.uuid4(),
            meeting_id=meeting.id,
            project_id=project_id,
            hubspot_deal_id=deal_id,
            **values,
        )

    budget = action(
        last,
        warehouse.id,
        "12",
        what="Confirm the budget",
        owner_id=people["jo"],
        due_on=date(2026, 12, 22),
        created_at=at(14, 22, 20),
    )
    walk = action(
        first,
        warehouse.id,
        "12",
        what="Book the site walk",
        owner_id=people["sam"],
        due_on=date(2026, 12, 12),
        status="done",
        done_at=at(11, 3),
        done_by=people["sam"],
        created_at=at(7, 22, 10),
    )
    plan = action(
        first,
        warehouse.id,
        "12",
        what="Send the first cost plan",
        owner_id=people["sam"],
        due_on=date(2026, 12, 11),
        status="closed",
        done_at=at(15, 1),
        done_by=people["chair"],
        created_at=at(7, 22, 15),
    )
    theirs = action(
        last,
        fit_out.id,
        "9",
        what="Send the test fit",
        owner_id=people["jo"],
        due_on=date(2026, 12, 18),
        created_at=at(14, 22, 25),
    )
    gone = action(
        last,
        old.id,
        "20",
        what="Close the old file",
        owner_id=people["sam"],
        due_on=date(2026, 12, 16),
        status="done",
        done_at=at(16, 1),
        created_at=at(14, 22, 30),
    )
    await add(world, budget, walk, plan, theirs, gone)
    async with world.factory() as db:  # the list's own action was the meeting's first
        await db.execute(
            update(Action)
            .where(Action.what == "Send the handover pack")
            .values(created_at=at(14, 22, 10))
        )
        await db.commit()

    def note(meeting: Meeting, project: Project | None, key: str, who: str, body: str) -> Note:
        """A note in a meeting. Its minute is its key's number, so the keys say the order."""
        when = meeting.started_at + timedelta(minutes=int(key[1:]) if key[1:].isdigit() else 59)
        return Note(
            meeting_id=meeting.id,
            project_id=project.id if project is not None else None,
            author_id=people[who],
            client_key=key,
            body=body,
            ai_state="done",
            created_at=when,
            updated_at=when,
        )

    await add(
        world,
        note(first, warehouse, "n1", "chair", "They want the warehouse open by March."),
        note(first, warehouse, "n2", "sam", "Sam walks the site next week."),
        note(last, warehouse, "n3", "chair", "The handover pack is late."),
        note(last, fit_out, "n4", "jo", "The fit-out's test fit goes out on Friday."),
        note(last, old, "n5", "sam", "The old one is finished."),
        note(last, None, "n6", "chair", "Welcome back, everyone."),
        # What AI read in the meeting's transcript is the meeting's own row, never a project's.
        note(last, warehouse, "transcript", "chair", "The whole transcript."),
        AgreedChange(
            meeting_id=first.id,
            project_id=warehouse.id,
            hubspot_deal_id="12",
            kind="deal",
            field="close_date",
            from_value="2026-12-09",
            to_value="2026-12-30",
            created_by=people["chair"],
            created_at=at(7, 22, 20),
        ),
        AgreedChange(
            meeting_id=last.id,
            project_id=warehouse.id,
            hubspot_deal_id="12",
            action_id=walk.id,
            kind="task_due",
            from_value="2026-12-10",
            to_value="2026-12-12",
            created_by=people["chair"],
            created_at=at(14, 22, 40),
        ),
        AgreedChange(
            meeting_id=last.id,
            project_id=fit_out.id,
            hubspot_deal_id="9",
            kind="deal",
            field="amount",
            from_value="1900000",
            to_value="2100000",
            created_by=people["chair"],
            created_at=at(14, 22, 41),
        ),
    )
    return Past(listed, first, last, {"budget": budget.id, "walk": walk.id, "plan": plan.id})


async def read(world: World, login: str, path: str, **query: Any) -> dict[str, Any]:
    async with as_person(world, login) as browser:
        answer = await browser.get(f"{PROJECTS}/{path}", params=query)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def test_a_projects_actions_come_from_every_meeting_open_ones_first(
    world: World, no_outside: FakeHubSpot
) -> None:
    past = await a_past(world)
    page = await read(world, "sam.sample", f"{past.project('12')}/actions")
    assert page["project"] == {
        "id": str(past.project("12")),
        "hubspot_deal_id": "12",
        "deal_name": "Northwind warehouse",
        "company_name": "Northwind Labs",
        "on_list": True,
    }
    assert page["today"] == "2026-12-17"
    # Open first, the late one on top; then the done and closed ones, the newest first.
    assert [(row["what"], row["status"], row["group"]) for row in page["items"]] == [
        ("Send the handover pack", "open", "late"),
        ("Confirm the budget", "open", "later"),
        ("Send the first cost plan", "closed", "done"),
        ("Book the site walk", "done", "done"),
    ]
    assert [row["meeting_on"] for row in page["items"]] == [
        "2026-12-15",
        "2026-12-15",
        "2026-12-08",
        "2026-12-08",
    ]
    assert (page["total"], page["open"], page["late"], page["done"]) == (4, 2, 1, 2)
    assert (page["limit"], page["offset"]) == (100, 0)
    # Nothing from another project, and each row is the Actions page's own.
    assert {row["project_id"] for row in page["items"]} == {str(past.project("12"))}
    late, later = page["items"][0], page["items"][1]
    assert (late["owner"]["name"], late["mine"], late["can_change"]) == ("Sam Sample", True, True)
    assert (later["owner"]["name"], later["mine"], later["can_change"]) == (
        "Jo Sample",
        False,
        False,
    )
    assert late["head_start"] is None
    # The Run tick may change anyone's, and a Viewer nobody's.
    chairs = await read(world, "chair", f"{past.project('12')}/actions")
    assert all(row["can_change"] for row in chairs["items"])
    veras = await read(world, "vera", f"{past.project('12')}/actions")
    assert not any(row["can_change"] for row in veras["items"])
    assert no_outside.calls == []


async def test_a_projects_actions_come_a_page_at_a_time(
    world: World, no_outside: FakeHubSpot
) -> None:
    past = await a_past(world)
    page = await read(world, "jo.sample", f"{past.project('12')}/actions", limit=2, offset=1)
    assert [row["what"] for row in page["items"]] == [
        "Confirm the budget",
        "Send the first cost plan",
    ]
    # The counts are the project's, whatever the page.
    assert (page["total"], page["open"], page["late"], page["done"]) == (4, 2, 1, 2)
    assert (page["limit"], page["offset"]) == (2, 1)
    async with as_person(world, "jo.sample") as browser:
        for query in ({"limit": 0}, {"limit": 201}, {"offset": -1}):
            answer = await browser.get(f"{PROJECTS}/{past.project('12')}/actions", params=query)
            assert answer.status_code == 422, answer.text


async def test_a_projects_meetings_come_newest_first_with_notes_actions_and_changes(
    world: World, no_outside: FakeHubSpot
) -> None:
    past = await a_past(world)
    page = await read(world, "jo.sample", f"{past.project('12')}/meetings")
    assert page["project"]["deal_name"] == "Northwind warehouse"
    assert (page["total"], page["limit"], page["offset"]) == (2, 50, 0)
    last, first = page["items"]
    assert (last["meeting_id"], last["meeting_on"], last["state"]) == (
        str(past.last.id),
        "2026-12-15",
        "ended",
    )
    assert last["minutes_sent_at"] is None
    assert (first["meeting_id"], first["meeting_on"], first["state"]) == (
        str(past.first.id),
        "2026-12-08",
        "ended",
    )
    assert first["minutes_sent_at"] == "2026-12-07T23:30:00Z"
    # What was said about it, the oldest first. Never another project's note, a note about no
    # project, or the transcript's own row.
    assert [(note["body"], note["author"]["name"]) for note in last["notes"]] == [
        ("The handover pack is late.", "Chair Sample")
    ]
    assert [(note["body"], note["author"]["name"]) for note in first["notes"]] == [
        ("They want the warehouse open by March.", "Chair Sample"),
        ("Sam walks the site next week.", "Sam Sample"),
    ]
    # The actions agreed for it, as they stand now.
    assert [
        (row["what"], row["owner"]["name"], row["due_on"], row["status"], row["late"])
        for row in last["actions"]
    ] == [
        ("Send the handover pack", "Sam Sample", "2026-12-10", "open", True),
        ("Confirm the budget", "Jo Sample", "2026-12-22", "open", False),
    ]
    assert [(row["what"], row["status"], row["late"]) for row in first["actions"]] == [
        ("Book the site walk", "done", False),
        ("Send the first cost plan", "closed", False),
    ]
    # The changes agreed for it, as the minutes say them.
    assert [{key: change[key] for key in change if key != "id"} for change in first["changes"]] == [
        {
            "kind": "deal",
            "field": "close_date",
            "field_label": "Close date",
            "from_value": "Wed 9 Dec 2026",
            "to_value": "Wed 30 Dec 2026",
            "action_what": None,
            "where": "hubspot",
        }
    ]
    (moved,) = last["changes"]
    assert (moved["kind"], moved["action_what"]) == ("task_due", "Book the site walk")
    assert (moved["from_value"], moved["to_value"]) == ("Thu 10 Dec 2026", "Sat 12 Dec 2026")
    assert no_outside.calls == []


async def test_a_projects_meetings_come_a_page_at_a_time_and_an_open_one_is_listed(
    world: World, no_outside: FakeHubSpot
) -> None:
    past = await a_past(world)
    today = Meeting(
        meeting_on=date(2026, 12, 17),
        state="open",
        started_at=at(17, 0, 30),
        chair_id=past.listed.people["chair"].id,
    )
    await add(world, today)
    await add(
        world,
        Note(
            meeting_id=today.id,
            project_id=past.project("12"),
            author_id=past.listed.people["chair"].id,
            client_key="n9",
            body="The pack went out this morning.",
            created_at=at(17, 0, 40),
            updated_at=at(17, 0, 40),
        ),
    )
    page = await read(world, "jo.sample", f"{past.project('12')}/meetings", limit=2)
    assert page["total"] == 3
    assert [(row["meeting_on"], row["state"]) for row in page["items"]] == [
        ("2026-12-17", "open"),
        ("2026-12-15", "ended"),
    ]
    more = await read(world, "jo.sample", f"{past.project('12')}/meetings", limit=2, offset=2)
    assert [(row["meeting_on"], row["state"]) for row in more["items"]] == [("2026-12-08", "ended")]
    assert (more["total"], more["limit"], more["offset"]) == (3, 2, 2)
    async with as_person(world, "jo.sample") as browser:
        for query in ({"limit": 0}, {"limit": 101}, {"offset": -1}):
            answer = await browser.get(f"{PROJECTS}/{past.project('12')}/meetings", params=query)
            assert answer.status_code == 422, answer.text


async def test_another_project_reads_only_its_own(world: World, no_outside: FakeHubSpot) -> None:
    past = await a_past(world)
    actions = await read(world, "jo.sample", f"{past.project('9')}/actions")
    assert [row["what"] for row in actions["items"]] == ["Send the test fit"]
    assert (actions["total"], actions["open"], actions["late"], actions["done"]) == (1, 1, 0, 0)
    meetings = await read(world, "jo.sample", f"{past.project('9')}/meetings")
    (only,) = meetings["items"]
    assert only["meeting_on"] == "2026-12-15"
    assert [note["body"] for note in only["notes"]] == [
        "The fit-out's test fit goes out on Friday."
    ]
    assert [row["what"] for row in only["actions"]] == ["Send the test fit"]
    assert [
        (change["field_label"], change["from_value"], change["to_value"])
        for change in only["changes"]
    ] == [("Amount", "A$1,900,000", "A$2,100,000")]
    # A project with nothing yet reads as empty lists, not as an error.
    nothing = await read(world, "jo.sample", f"{past.project('11')}/actions")
    assert (nothing["items"], nothing["total"]) == ([], 0)
    none = await read(world, "jo.sample", f"{past.project('11')}/meetings")
    assert (none["items"], none["total"]) == ([], 0)


async def test_a_project_taken_off_the_list_still_reads_its_past(
    world: World, no_outside: FakeHubSpot
) -> None:
    past = await a_past(world)
    old = past.project("20")
    async with as_person(world, "jo.sample") as browser:
        assert (await browser.get(f"{PROJECTS}/{old}")).status_code == 404  # its panel is gone
    actions = await read(world, "jo.sample", f"{old}/actions")
    assert actions["project"] == {
        "id": str(old),
        "hubspot_deal_id": "20",
        "deal_name": "Northwind old",
        "company_name": "Northwind",
        "on_list": False,
    }
    assert [(row["what"], row["status"]) for row in actions["items"]] == [
        ("Close the old file", "done")
    ]
    meetings = await read(world, "jo.sample", f"{old}/meetings")
    assert meetings["project"]["on_list"] is False
    (only,) = meetings["items"]
    assert [note["body"] for note in only["notes"]] == ["The old one is finished."]
    assert [row["what"] for row in only["actions"]] == ["Close the old file"]
    assert no_outside.calls == []


async def test_an_id_that_never_was_a_project_is_a_404(world: World) -> None:
    await a_past(world)
    async with as_person(world, "jo.sample") as browser:
        for tab in ("actions", "meetings"):
            answer = await browser.get(f"{PROJECTS}/{uuid.uuid4()}/{tab}")
            assert (answer.status_code, answer.json()["code"]) == (404, "project_not_found")
            assert answer.headers["content-type"].startswith("application/problem+json")
            answer = await browser.get(f"{PROJECTS}/not-an-id/{tab}")
            assert answer.status_code == 422


async def test_the_same_people_as_the_panel_read_a_projects_past(world: World) -> None:
    past = await a_past(world)
    paths = [f"{PROJECTS}/{past.project('12')}{tab}" for tab in ("", "/actions", "/meetings")]
    for login in ("jo.sample", "sam.sample", "chair", "vera"):  # either tick, a Viewer too
        async with as_person(world, login) as browser:
            for path in paths:
                assert (await browser.get(path)).status_code == 200, (login, path)
    async with as_person(world, "nina") as browser:  # no tick
        for path in paths:
            answer = await browser.get(path)
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    async with world.browser() as browser:  # not signed in
        for path in paths:
            assert (await browser.get(path)).status_code == 401


async def test_with_sign_in_off_anyone_reads_a_projects_past(world: World) -> None:
    past = await a_past(world)
    world.settings(auth_required=False)
    async with world.browser() as browser:
        actions = (await browser.get(f"{PROJECTS}/{past.project('12')}/actions")).json()
        assert actions["total"] == 4
        assert all(row["can_change"] for row in actions["items"])
        assert not any(row["mine"] for row in actions["items"])
        meetings = await browser.get(f"{PROJECTS}/{past.project('12')}/meetings")
        assert meetings.status_code == 200, meetings.text
        assert meetings.json()["total"] == 2


async def test_the_panel_carries_the_two_counts(world: World, no_outside: FakeHubSpot) -> None:
    past = await a_past(world)
    panel = await read(world, "jo.sample", str(past.project("12")))
    assert (panel["action_count"], panel["meeting_count"]) == (4, 2)
    panel = await read(world, "jo.sample", str(past.project("9")))
    assert (panel["action_count"], panel["meeting_count"]) == (1, 1)
    panel = await read(world, "jo.sample", str(past.project("11")))
    assert (panel["action_count"], panel["meeting_count"]) == (0, 0)
    assert no_outside.calls == []
