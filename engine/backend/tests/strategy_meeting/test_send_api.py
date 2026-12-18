"""Sending the minutes (PLAN-V38 T4-4, choices 22, 26 and 27), through the real routes, with the
fake HubSpot and the log email sender, on the test database.

- Nothing goes before Send (the website holds the click 5 seconds with Undo, so an Undo sends
  nothing), and only the Run tick sends.
- A task on its deal, owned by the action's owner; a deal's change through the replace writer; a
  note on each deal discussed, with only that deal's lines; an email to each person with their
  own actions first, only ever to a Contour address; and the log masking every address.
- A failed part is tried again alone: the others aren't sent again.
- A deal's change: a retry of the same value finishes its own write, so it never writes twice;
  a corrected value is written afresh, never shown as sent while HubSpot keeps the old one.
- Send the summary sends the emails only.
- An action ticked done before the minutes go gets its task made, then ticked done, in the same
  send.
- The minutes count as sent once every part for HubSpot went, by one send or several: Send the
  summary alone, or a part that failed, leaves "Minutes ready to send".
- A tick while the send runs is kept: one saved before its task is made ticks that task done, and
  one that read no task while the send made it goes through HubSpot.
- An action added after the minutes went waits for the next send, which makes its task and keeps
  the first time the minutes went.

Made-up people and deals only (Northwind, Jo Sample).
"""

import logging
import uuid
from collections.abc import Callable, Iterable, Iterator, Sequence
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import action_store
from apps.strategy_meeting.actions import NO_TASK_OPEN
from apps.strategy_meeting.tables import Action, Send
from core.email.sender import log_sender
from core.hubspot import activities
from core.hubspot.activities import ActivityRequest
from core.hubspot.client import HubSpot, HubSpotUnavailable
from core.hubspot.models import HubSpotWrite
from core.hubspot.writer import WriteOut
from tests.core.auth_world import World, all_rows
from tests.core.hubspot_fake import FakeHubSpot
from tests.dashboards.ai_fakes import FakeClaude
from tests.strategy_meeting.helpers import API, JOIN, person
from tests.strategy_meeting.meeting_world import (
    MEETINGS,
    Week,
    a_hubspot,
    a_week,
    call,
    fake_ai,
    ok,
    started,
)

pytestmark = pytest.mark.integration

OURS = "@contourinteriors.com.au"
Agreed = tuple[str, str, str, str]  # the project, what, its owner and its day
AGREED: tuple[Agreed, ...] = (
    ("northwind", "Send Northwind the revised plan", "jo", "2026-12-18"),
    ("contoso", "Book the Contoso workshop", "sam", "2026-12-21"),
)


@pytest.fixture
def ai(world: World) -> Iterator[FakeClaude]:
    yield from fake_ai(world)


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    return a_hubspot(world)


async def ended(
    world: World, week: Week, agreed: Sequence[Agreed] = AGREED
) -> tuple[str, dict[str, Any]]:
    """A meeting that discussed Northwind and Contoso, agreed an action on each and moved
    Northwind's contract date, then ended: its address and its minutes."""
    meeting = await started(world)
    one = f"{MEETINGS}/{meeting['id']}"
    for step, name in ((1, "northwind"), (2, "contoso")):
        mark = {"at_step": step, "project_id": week.project(name), "mark": "discussed"}
        await ok(world, "chair", "PUT", f"{one}/step", json=mark)
    for name, what, owner, due in agreed:
        action = {
            "project_id": week.project(name),
            "what": what,
            "owner_id": week.id(owner),
            "due_on": due,
        }
        await ok(world, "chair", "POST", f"{one}/actions", json=action)
    change = {
        "kind": "deal",
        "project_id": week.project("northwind"),
        "field": "close_date",
        "to_value": "2027-02-26",
    }
    await ok(world, "chair", "POST", f"{one}/changes", json=change)
    minutes: dict[str, Any] = await ok(world, "chair", "POST", f"{one}/end")
    return one, minutes


def keys(minutes: dict[str, Any], *groups: str) -> list[str]:
    """The keys of the parts that can be sent, in these groups (all four by default)."""
    wanted = groups or ("tasks", "changes", "notes", "emails")
    outgoing = minutes["outgoing"]
    return [part["key"] for group in wanted for part in outgoing[group] if part["problem"] is None]


def writes(hubspot: FakeHubSpot) -> list[str]:
    return [name for name in hubspot.calls if name.startswith(("create_", "update_"))]


def tasks_by_subject(hubspot: FakeHubSpot) -> dict[str, Any]:
    return {str(task.properties.get("hs_task_subject")): task for task in hubspot.tasks.values()}


def text_of(record: Any) -> str:
    return " ".join(str(value) for value in record.properties.values() if value)


async def change_writes(world: World) -> list[HubSpotWrite]:
    found = await all_rows(world, HubSpotWrite)
    return [row for row in found if row.subject.startswith("strategy_change:")]


async def test_send_puts_tasks_changes_notes_and_emails_where_they_belong(
    world: World,
    ai: FakeClaude,
    hubspot: FakeHubSpot,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    week = await a_week(world)
    week.people["lee"] = await person(
        world, "lee.partner", [JOIN], owner="303", name="Lee Partner", domain="other.test"
    )
    one, minutes = await ended(
        world, week, [*AGREED, ("contoso", "Check the Contoso budget", "lee", "2026-12-21")]
    )
    emails = minutes["outgoing"]["emails"]
    [lee] = [part for part in emails if part["person"]["id"] == week.id("lee")]
    assert lee["problem"] == "Not a Contour address, so it isn't sent."
    assert writes(hubspot) == [] and log_sender().sent == []  # nothing goes before Send

    for login in ("jo.sample", "vera"):  # the Run tick only, and never a Viewer
        refused = await call(world, login, "POST", f"{one}/send", json={"keys": keys(minutes)})
        assert refused.status_code == 403
    assert writes(hubspot) == [] and log_sender().sent == []

    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    assert answer["failed"] == []
    assert answer["words"] == (
        "Sent: 3 tasks, 1 change and a note on 2 deals in HubSpot, and 3 emails to the team."
    )

    made = tasks_by_subject(hubspot)
    northwind, contoso = made["Send Northwind the revised plan"], made["Book the Contoso workshop"]
    assert (northwind.properties["hubspot_owner_id"], northwind.deals) == ("301", ("9",))
    assert (contoso.properties["hubspot_owner_id"], contoso.deals) == ("302", ("10",))
    assert made["Check the Contoso budget"].properties["hubspot_owner_id"] == "303"
    actions = {row.what: row for row in await all_rows(world, Action)}
    assert actions["Send Northwind the revised plan"].hubspot_task_id == northwind.id

    assert hubspot.deals["9"].properties["closedate"] == "2027-02-26"
    [change] = await change_writes(world)
    assert (change.plan["kind"], change.status) == ("deal_replace", "done")

    notes = {record.deals: text_of(record) for record in hubspot.notes.values()}
    assert set(notes) == {("9",), ("10",)}  # Fabrikam wasn't discussed
    assert "Send Northwind the revised plan" in notes[("9",)]
    assert "Contoso" not in notes[("9",)]
    assert "Book the Contoso workshop" in notes[("10",)]
    assert "Northwind" not in notes[("10",)]

    emails = {email.to[0]: email for email in log_sender().sent}
    assert sorted(emails) == [f"chair{OURS}", f"jo.sample{OURS}", f"sam.sample{OURS}"]
    text = emails[f"jo.sample{OURS}"].text  # Jo came: her own actions first, then the summary
    assert text.index("what you agreed to do") < text.index("Send Northwind the revised plan")
    assert text.index("Send Northwind the revised plan") < text.index("Summary of the meeting")
    assert "Book the Contoso workshop" not in text.split("Summary of the meeting")[0]

    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    for login in ("chair", "jo.sample", "sam.sample", "lee.partner"):
        assert f"{login}@" not in logged
    assert f"***{OURS}" in logged

    again = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    assert again["words"] == "Nothing new to send: those parts went out before."
    assert len(log_sender().sent) == 3 and len(hubspot.notes) == 2


async def test_a_failed_part_is_tried_again_alone(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    hubspot.fail["create_tasks"] = [HubSpotUnavailable("HubSpot isn't answering", "Try again.")]

    first = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    [failed] = first["failed"]
    assert failed["key"].startswith("task:")
    assert first["words"] == (
        "Sent: 1 task, 1 change and a note on 2 deals in HubSpot, and 3 emails to the team. "
        "1 part didn't go: Try again sends only those."
    )
    shown = {part["key"]: part for part in first["minutes"]["outgoing"]["tasks"]}
    assert (shown[failed["key"]]["state"], shown[failed["key"]]["error"]) == (
        "failed",
        failed["words"],
    )
    before = (len(log_sender().sent), len(hubspot.notes), writes(hubspot).count("update_deals"))

    second = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [failed["key"]]})
    assert (second["words"], second["failed"]) == ("Sent: 1 task in HubSpot.", [])
    after = (len(log_sender().sent), len(hubspot.notes), writes(hubspot).count("update_deals"))
    assert after == before == (3, 2, 1)  # nothing else went again
    made = tasks_by_subject(hubspot)
    assert {"Send Northwind the revised plan", "Book the Contoso workshop"} <= set(made)
    assert len(made) == 3  # the two, and the last meeting's task: each once


async def test_when_nothing_went_the_answer_says_so(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    hubspot.fail["create_tasks"] = [HubSpotUnavailable("HubSpot isn't answering", "Try again.")]
    [northwind, _] = keys(minutes, "tasks")
    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [northwind]})
    assert answer["words"] == "Nothing went: 1 part didn't go. Try again sends only those."
    assert (answer["sent"], len(answer["failed"])) == (0, 1)


async def test_a_retry_of_a_deal_change_finishes_its_own_write_and_never_writes_twice(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    [key] = keys(minutes, "changes")
    await ok(world, "chair", "POST", f"{one}/send", json={"keys": [key]})
    assert hubspot.deals["9"].properties["closedate"] == "2027-02-26"

    async with world.factory() as db:  # the backend stopped after HubSpot had it, before "sent"
        part = (await db.scalars(select(Send).where(Send.key == key))).one()
        part.state, part.sent_at = "sending", None
        part.updated_at = world.clock.now - timedelta(minutes=10)
        await db.commit()

    again = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [key]})
    assert (again["words"], again["failed"]) == ("Sent: 1 change in HubSpot.", [])
    assert writes(hubspot).count("update_deals") == 1  # its write was given back done
    [write] = await change_writes(world)  # one subject, one write
    assert write.status == "done"


async def test_a_corrected_change_is_written_afresh_never_shown_as_sent_with_the_old_value(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot, monkeypatch: pytest.MonkeyPatch
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    [key] = keys(minutes, "changes")
    reads = hubspot.get_object
    edited: list[bool] = []

    async def someone_edits_hubspot(*args: Any, **more: Any) -> Any:
        """Someone changes the deal in HubSpot right after the writer's preview read it."""
        found = await reads(*args, **more)
        if not edited and "dealname" in more.get("properties", ()):
            edited.append(True)
            hubspot.deals["9"].properties["closedate"] = "2027-03-05"
        return found

    monkeypatch.setattr(hubspot, "get_object", someone_edits_hubspot)
    first = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [key]})
    assert [part["key"] for part in first["failed"]] == [key]
    assert hubspot.deals["9"].properties["closedate"] == "2027-03-05"  # HubSpot's kept

    fixed = {
        "kind": "deal",
        "project_id": week.project("northwind"),
        "field": "close_date",
        "to_value": "2027-03-12",
    }
    await ok(world, "chair", "POST", f"{one}/changes", json=fixed)  # the same change, corrected
    second = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [key]})
    assert (second["words"], second["failed"]) == ("Sent: 1 change in HubSpot.", [])
    assert hubspot.deals["9"].properties["closedate"] == "2027-03-12"
    tries = await change_writes(world)
    assert len({row.subject for row in tries}) == 2  # each try asked something else: its own write
    asked = sorted(field["value"] for row in tries for field in row.plan["fields"])
    assert asked == ["2027-02-26", "2027-03-12"]


async def test_send_the_summary_sends_the_emails_only(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes, "emails")})
    assert answer["words"] == "Sent: 3 emails to the team."
    assert writes(hubspot) == [] and await all_rows(world, HubSpotWrite) == []
    assert all(email.to[0].endswith(OURS) for email in log_sender().sent)


async def test_an_action_ticked_done_before_the_minutes_go_is_made_and_ticked_done(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, _ = await ended(world, week)
    agreed = {row.what: row for row in await all_rows(world, Action)}
    plan = agreed["Send Northwind the revised plan"]
    ticked = await ok(world, "jo.sample", "POST", f"{API}/actions/{plan.id}/done")
    assert ticked["where"] == "here_only"  # no task yet: the tick stays in Contour HQ
    minutes = await ok(world, "chair", "GET", f"{one}/minutes")
    shown = {part["what"]: part["done"] for part in minutes["outgoing"]["tasks"]}
    assert shown == {"Send Northwind the revised plan": True, "Book the Contoso workshop": False}

    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes, "tasks")})
    assert (answer["words"], answer["failed"]) == ("Sent: 2 tasks in HubSpot.", [])
    made = tasks_by_subject(hubspot)
    done, still = made["Send Northwind the revised plan"], made["Book the Contoso workshop"]
    assert (done.properties["hs_task_status"], done.properties["hubspot_owner_id"]) == (
        "COMPLETED",
        "301",
    )
    assert still.properties["hs_task_status"] == "NOT_STARTED"
    kept = {row.what: row for row in await all_rows(world, Action)}
    assert kept["Send Northwind the revised plan"].hubspot_task_id == done.id
    assert kept["Send Northwind the revised plan"].status == "done"


async def test_the_minutes_count_as_sent_once_every_part_for_hubspot_went(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)

    async def sent() -> tuple[bool, bool, bool]:
        """The minutes sent, the summary sent, and "Minutes ready to send" on the Now tile."""
        shown = await ok(world, "chair", "GET", f"{one}/minutes")
        now = await ok(world, "chair", "GET", f"{API}/now")
        return (
            shown["minutes_sent_at"] is not None,
            shown["summary_sent_at"] is not None,
            now["minutes_to_send"],
        )

    await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes, "emails")})
    assert await sent() == (False, True, True)  # Send the summary alone: the minutes wait
    hubspot.fail["create_tasks"] = [HubSpotUnavailable("HubSpot isn't answering", "Try again.")]
    hubspot_parts = keys(minutes, "tasks", "changes", "notes")
    first = await ok(world, "chair", "POST", f"{one}/send", json={"keys": hubspot_parts})
    [failed] = first["failed"]
    assert await sent() == (False, True, True)  # a part for HubSpot didn't go
    await ok(world, "chair", "POST", f"{one}/send", json={"keys": [failed["key"]]})
    assert await sent() == (True, True, False)  # its Try again went: the minutes are sent


# --- A tick while the minutes go, and an action added after them --------------------------------

PLAN = "Send Northwind the revised plan"
ADDED = "Send Northwind the signed brief"


async def action_of(world: World, what: str) -> Action:
    found: dict[str, Action] = {row.what: row for row in await all_rows(world, Action)}
    return found[what]


async def test_a_tick_saved_while_the_send_runs_ticks_the_task_it_makes_done(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot, monkeypatch: pytest.MonkeyPatch
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    plan = await action_of(world, PLAN)
    real = activities.preview_activity
    ticked: list[str] = []

    async def tick_first(
        session: AsyncSession, client: HubSpot, request: ActivityRequest
    ) -> WriteOut:
        """Jo ticks the action after the send read it, and before its task is made."""
        if request.subject == f"strategy_task:{plan.id}" and not ticked:
            answer = await ok(world, "jo.sample", "POST", f"{API}/actions/{plan.id}/done")
            ticked.append(answer["where"])
        return await real(session, client, request)

    monkeypatch.setattr(activities, "preview_activity", tick_first)
    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes, "tasks")})
    assert (ticked, answer["failed"]) == (["here_only"], [])  # no task yet when it was ticked
    made = tasks_by_subject(hubspot)[PLAN]
    assert made.properties["hs_task_status"] == "COMPLETED"
    kept = await action_of(world, PLAN)
    assert (kept.status, kept.hubspot_task_id) == ("done", made.id)


async def test_a_tick_that_read_no_task_while_the_send_made_one_ticks_it_in_hubspot(
    world: World,
    ai: FakeClaude,
    hubspot: FakeHubSpot,
    monkeypatch: pytest.MonkeyPatch,
    server_env: Callable[..., None],
) -> None:
    server_env(HUBSPOT_WRITE_ENABLED="true")
    week = await a_week(world)
    one, minutes = await ended(world, week)
    plan = await action_of(world, PLAN)
    real = action_store.rows
    armed, sent = [True], []

    async def send_meanwhile(
        session: AsyncSession, ids: Iterable[uuid.UUID]
    ) -> dict[uuid.UUID, action_store.Row]:
        """The tick reads the action with no task, then the minutes go before it saves."""
        found = await real(session, ids)
        if armed:
            armed.clear()
            tasks = {"keys": keys(minutes, "tasks")}
            sent.append((await ok(world, "chair", "POST", f"{one}/send", json=tasks))["words"])
        return found

    monkeypatch.setattr(action_store, "rows", send_meanwhile)
    ticked = await ok(world, "jo.sample", "POST", f"{API}/actions/{plan.id}/done")
    assert sent == ["Sent: 2 tasks in HubSpot."]
    assert ticked["where"] == "hubspot"  # never left "done" here and open in HubSpot
    made = tasks_by_subject(hubspot)[PLAN]
    assert made.properties["hs_task_status"] == "COMPLETED"
    kept = await action_of(world, PLAN)
    assert (kept.status, kept.hubspot_task_id) == ("done", made.id)


async def test_an_action_added_after_the_minutes_went_gets_its_task_on_the_next_send(
    world: World, ai: FakeClaude, hubspot: FakeHubSpot
) -> None:
    week = await a_week(world)
    one, minutes = await ended(world, week)
    await ok(world, "chair", "POST", f"{one}/send", json={"keys": keys(minutes)})
    went = (await ok(world, "chair", "GET", f"{one}/minutes"))["minutes_sent_at"]
    assert went is not None

    world.clock.advance(minutes=30)
    added = {
        "project_id": week.project("northwind"),
        "what": ADDED,
        "owner_id": week.id("jo"),
        "due_on": "2026-12-18",
    }
    await ok(world, "chair", "POST", f"{one}/actions", json=added)
    row = next(
        item
        for item in (await ok(world, "jo.sample", "GET", f"{API}/actions"))["items"]
        if item["what"] == ADDED
    )
    assert row["task_words"] == NO_TASK_OPEN  # it waits for the next send: not "couldn't make one"
    later = await ok(world, "chair", "GET", f"{one}/minutes")
    assert later["minutes_sent_at"] == went
    [key] = [part["key"] for part in later["outgoing"]["tasks"] if part["what"] == ADDED]

    answer = await ok(world, "chair", "POST", f"{one}/send", json={"keys": [key]})
    assert (answer["words"], answer["failed"]) == ("Sent: 1 task in HubSpot.", [])
    made = tasks_by_subject(hubspot)[ADDED]
    assert (await action_of(world, ADDED)).hubspot_task_id == made.id
    assert (await ok(world, "chair", "GET", f"{one}/minutes"))["minutes_sent_at"] == went
