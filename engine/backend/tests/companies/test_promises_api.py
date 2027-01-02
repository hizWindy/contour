"""PLAN-V41 T3-3: what the pages see of what we promised, and its buttons (`api_promises.py`).

- **The list** is the meeting's company's: the open promises of the last 90 days, the soonest day
  first. Everyone with the Meetings tick sees the same ones, each in words about who said it.
- **"Done" and "Not a promise"** take one off for everyone, and Undo puts it back. "Make it a task"
  joins it to the task I made for that company, and to no other.
- **Its task ticked done in Contour HQ:** it says "Looks done" at once, and Undo takes that back.
- **HubSpot too slow for the tasks:** the list says so. Switched off: nothing shows at all.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company and person here is made up.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies.helper_models import Promise, PromiseRead
from apps.companies.promises_service import NOT_CHECKED
from core.auth.models import User
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotSync, HubSpotWrite
from tests.calendar.world import Cal, build_cal
from tests.companies.test_meeting_range_api import (
    DAY,
    HOUR,
    JO,
    LABS,
    LOGISTICS,
    NORTHWIND,
    NOW,
    PRIYA,
    a_copy,
    account,
    add,
    meeting,
)
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

API = "/api/v1/companies/promises"
MEETINGS = "/api/v1/companies/meetings"
SETTINGS: dict[str, Any] = {"ai_promises_enabled": True, "meeting_forms_enabled": True}
TODAY = date(2027, 1, 6)


@pytest.fixture
async def cal(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    made.world.clock.now = NOW
    made.use(**SETTINGS)
    yield made
    await made.outlook.aclose()


async def promised(cal: Cal, *rows: tuple[str, dict[str, Any]], at: str = NORTHWIND) -> None:
    """Promises to a company, each with its words, in a read of its own."""
    for words, more in rows:
        read = PromiseRead(
            id=uuid.uuid4(),
            source=more.get("source", "call"),
            source_id=uuid.uuid4().hex,
            company_key=at,
            status="read",
            found=1,
            finished_at=NOW,
        )
        values: dict[str, Any] = {
            "source": read.source,
            "said_at": NOW - 5 * DAY,
            "created_at": NOW - 4 * DAY,
            "task_checked_at": NOW - HOUR,
            **more,
        }
        await add(cal, read)
        await add(
            cal,
            Promise(
                read_id=read.id,
                position=0,
                source_id=read.source_id,
                company_key=at,
                company_name="Northwind",
                words=words,
                quote=f"I'll {words}",
                **values,
            ),
        )


async def listed(cal: Cal, login: str = "jo", **params: Any) -> dict[str, Any]:
    async with cal.signed_in(login) as browser:
        answer = await browser.get(API, params={"company_key": NORTHWIND, **params})
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def words(page: dict[str, Any]) -> list[str]:
    return [one["words"] for one in page["promises"]]


async def row(cal: Cal, said: str) -> Promise:
    async with cal.factory() as db:
        found = await db.scalar(select(Promise).where(Promise.words == said))
    assert found is not None
    return found


# --- The list ------------------------------------------------------------------------------------


async def test_the_open_ones_of_the_last_90_days_the_soonest_day_first(cal: Cal) -> None:
    people = await a_copy(cal)
    jo = people["jo"]
    decided = {"decided_at": NOW, "decided_by": jo.id}
    await promised(
        cal,
        ("No day, newest", {"said_at": NOW - DAY}),
        ("No day, older", {"said_at": NOW - 9 * DAY}),
        ("Friday", {"due_on": TODAY + timedelta(days=2)}),
        ("Today", {"due_on": TODAY}),
        ("Yesterday", {"due_on": TODAY - timedelta(days=1)}),
        ("Done", {"state": "done", **decided}),
        ("No promise", {"state": "not_a_promise", **decided}),
        ("Long ago", {"said_at": NOW - 91 * DAY}),
    )
    await promised(cal, ("Another company's", {}), at=LABS)
    began = NOW - 2 * HOUR
    await add(
        cal,
        HubSpotSync(
            mode="changes",
            trigger="schedule",
            status="done",
            started_at=began,
            finished_at=began + timedelta(minutes=1),
        ),
    )
    page = await listed(cal)
    assert words(page) == ["Yesterday", "Today", "Friday", "No day, newest", "No day, older"]
    assert [one["late"] for one in page["promises"]] == [True, False, False, False, False]
    assert (page["on"], page["total"], page["sentence"]) == (True, 5, None)
    assert datetime.fromisoformat(page["copied_at"]) == began
    brief = await listed(cal, limit=3)
    assert words(brief) == ["Yesterday", "Today", "Friday"] and brief["total"] == 5
    assert (await listed(cal, company_key=LOGISTICS))["promises"] == []


async def test_each_says_who_said_it_where_and_when(cal: Cal) -> None:
    people = await a_copy(cal)
    await promised(
        cal,
        ("Mine by account", {"user_id": people["jo"].id}),
        ("Mine by owner", {"owner_id": JO, "source": "meeting", "said_at": NOW - 6 * DAY}),
        ("Hers", {"owner_id": PRIYA, "source": "note", "said_at": NOW - 7 * DAY}),
        ("Nobody's", {"owner_id": "999", "said_at": NOW - 8 * DAY}),
    )
    page = await listed(cal)
    assert [(one["said"], one["source"]) for one in page["promises"]] == [
        ("From your call on 1 Jan", "call"),
        ("From your meeting on 31 Dec 2026", "meeting"),
        ("From Priya's meeting on 30 Dec 2026", "meeting"),
        ("From a call on 29 Dec 2026", "call"),
    ]
    first = page["promises"][0]
    assert first["quote"] == "I'll Mine by account"
    assert (await listed(cal, "priya"))["promises"][2]["said"] == (
        "From your meeting on 30 Dec 2026"
    )


async def test_looks_done_follows_the_task_and_a_gone_one_counts_as_none(cal: Cal) -> None:
    await a_copy(cal)
    task = {"hubspot_task_id": "501", "task_link": "matched", "due_on": TODAY - timedelta(days=1)}
    await promised(
        cal,
        ("Open", {**task, "task_state": "open"}),
        ("Closed", {**task, "task_state": "done", "said_at": NOW - 6 * DAY}),
        ("Gone", {**task, "task_state": "gone", "said_at": NOW - 7 * DAY}),
        ("None", {"said_at": NOW - 8 * DAY}),
    )
    page = await listed(cal)
    assert [(one["words"], one["task_state"], one["late"]) for one in page["promises"]] == [
        ("Open", "open", True),
        ("Closed", "done", False),  # its day has passed, and it looks done: not late
        ("Gone", None, True),
        ("None", None, False),
    ]


async def test_the_list_says_when_hubspot_was_too_slow_for_the_tasks(cal: Cal) -> None:
    await a_copy(cal)
    await promised(cal, ("Checked", {}), ("Not checked", {"task_checked_at": None}))
    assert (await listed(cal))["sentence"] is None  # no HubSpot is set up: there are no tasks
    cal.world.app.state.hubspot_provider = FakeHubSpot
    assert (await listed(cal))["sentence"] == NOT_CHECKED
    async with cal.factory() as db:  # read this minute: its task is being looked for
        await db.execute(update(Promise).values(created_at=NOW - timedelta(seconds=20)))
        await db.commit()
    assert (await listed(cal))["sentence"] is None


async def test_switched_off_nothing_shows(cal: Cal) -> None:
    await a_copy(cal)
    await promised(cal, ("Send the plan", {}))
    await add(cal, meeting("1", NOW + DAY))
    cal.use(**{**SETTINGS, "ai_promises_enabled": False})
    assert await listed(cal) == {
        "on": False,
        "promises": [],
        "total": 0,
        "sentence": None,
        "copied_at": None,
    }
    async with cal.signed_in() as browser:
        assert (await browser.get(MEETINGS)).json()["items"][0]["promises"] == 0


async def test_a_meetings_row_says_how_many(cal: Cal) -> None:
    now = cal.world.clock.now = datetime.now(UTC)  # Meetings' own lists go by the real time
    await a_copy(cal)
    said = {"said_at": now - DAY}
    await promised(cal, ("One", said), ("Two", said), ("Old", {"said_at": now - 91 * DAY}))
    await add(
        cal,
        meeting("1", now + DAY),
        meeting("2", now + 2 * DAY, hubspot_company_id=LABS),
        meeting("3", now - 2 * DAY),
    )
    async with cal.signed_in() as browser:
        coming = (await browser.get(MEETINGS)).json()["items"]
        past = (await browser.get(MEETINGS, params={"when": "past"})).json()["items"]
    assert [(one["meeting"]["id"], one["promises"]) for one in coming] == [("1", 2), ("2", 0)]
    assert [one["promises"] for one in past] == [2]


# --- The buttons ---------------------------------------------------------------------------------


@pytest.mark.parametrize("state", ["done", "not_a_promise"])
async def test_a_button_takes_it_off_for_everyone_and_undo_puts_it_back(
    cal: Cal, state: str
) -> None:
    people = await a_copy(cal)
    await promised(cal, ("Send the plan", {}))
    (shown,) = (await listed(cal))["promises"]
    address = f"{API}/{shown['id']}"
    async with cal.signed_in() as browser:
        for _ in range(2):  # twice is fine
            answer = await browser.patch(address, json={"state": state})
            assert answer.status_code == 200, answer.text
            assert answer.json() == {**shown, "state": state}
    saved = await row(cal, "Send the plan")
    assert (saved.state, saved.decided_by, saved.decided_at) == (state, people["jo"].id, NOW)
    assert words(await listed(cal, "sam")) == []
    async with cal.signed_in("sam") as browser:  # Undo, by anyone
        answer = await browser.patch(address, json={"state": "open"})
        assert answer.json() == {**shown, "said": "From a call on 1 Jan"}
    saved = await row(cal, "Send the plan")
    assert (saved.state, saved.decided_by, saved.decided_at) == ("open", None, None)
    assert words(await listed(cal)) == ["Send the plan"]


async def test_a_button_on_a_promise_that_isnt_there(cal: Cal) -> None:
    await a_copy(cal)
    await promised(cal, ("Send the plan", {}))
    async with cal.signed_in() as browser:
        for send in (
            browser.patch(f"{API}/{uuid.uuid4()}", json={"state": "done"}),
            browser.put(f"{API}/{uuid.uuid4()}/task", json={"write_id": str(uuid.uuid4())}),
        ):
            answer = await send
            assert (answer.status_code, answer.json()["code"]) == (404, "promise_not_found")
        saved = await row(cal, "Send the plan")
        answer = await browser.patch(f"{API}/{saved.id}", json={"state": "gone"})
        assert answer.status_code == 422


def a_task(user: User | None, **more: Any) -> HubSpotWrite:
    """A task made with the app's own task form."""
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "app": "companies",
        "subject": f"assistant_task:{user.id.hex if user is not None else 'anyone'}:key-1",
        "status": "done",
        "plan": {"request": {"tasks": [{"subject": "Send the plan", "due": "2027-01-08"}]}},
        "result": {"steps": [{"step": "task:1", "status": "done", "hubspot_id": "777"}]},
        "hubspot_company_id": NORTHWIND,
        **more,
    }
    return HubSpotWrite(**values)


async def test_make_it_a_task_joins_the_task_i_made(cal: Cal) -> None:
    people = await a_copy(cal)
    await promised(cal, ("Send the plan", {"task_checked_at": None}))
    write = a_task(people["jo"])
    await add(cal, write)
    saved = await row(cal, "Send the plan")
    async with cal.signed_in() as browser:
        for _ in range(2):  # twice is fine
            answer = await browser.put(f"{API}/{saved.id}/task", json={"write_id": str(write.id)})
            assert answer.status_code == 200, answer.text
            assert (answer.json()["task_state"], answer.json()["state"]) == ("open", "open")
    saved = await row(cal, "Send the plan")
    assert (saved.hubspot_task_id, saved.task_link, saved.task_checked_at) == ("777", "made", NOW)
    assert words(await listed(cal)) == ["Send the plan"]  # it stays until the task is done


async def test_only_a_task_i_made_for_that_company_can_be_joined(cal: Cal) -> None:
    people = await a_copy(cal)
    await promised(cal, ("Send the plan", {}))
    saved = await row(cal, "Send the plan")
    jo = people["jo"]
    wrong = [
        a_task(people["sam"]),  # somebody else's
        a_task(None),
        a_task(jo, hubspot_company_id=LABS),
        a_task(jo, app="strategy_meeting"),
        a_task(jo, subject=f"call_note:{jo.id}"),
        a_task(jo, status="previewed", result={}),
        a_task(jo, result={"steps": [{"step": "task:1", "status": "failed"}]}),
    ]
    await add(cal, *wrong)
    async with cal.signed_in() as browser:
        for write_id in [*(write.id for write in wrong), uuid.uuid4()]:
            answer = await browser.put(f"{API}/{saved.id}/task", json={"write_id": str(write_id)})
            assert (answer.status_code, answer.json()["code"]) == (422, "promise_task_unknown")
    assert (await row(cal, "Send the plan")).hubspot_task_id is None


# --- Its task, ticked done here ------------------------------------------------------------------

TASKS = "/api/v1/companies/assistant/tasks"
IN_A_TASK = {"hubspot_task_id": "501", "task_link": "made", "task_state": "open"}


@pytest.fixture
def hubspot(cal: Cal) -> FakeHubSpot:
    """HubSpot with Jo's task 501, which a promise can be in. It can be written."""
    fake = FakeHubSpot()
    fake.grant_writes()
    fake.add_task(
        "501",
        companies=(NORTHWIND,),
        hs_task_subject="Send the plan",
        hs_task_status="IN_PROGRESS",
        hs_timestamp=str(int((NOW + DAY).timestamp() * 1000)),
        hubspot_owner_id=JO,
    )
    cal.world.app.state.hubspot_provider = lambda: fake
    cal.use(**SETTINGS, hubspot_write_enabled=True)
    return fake


async def tick(cal: Cal, what: str) -> int:
    """Jo's press on the Tasks page or on Today: done, or reopen (its Undo)."""
    async with cal.signed_in("jo") as browser:
        return (await browser.post(f"{TASKS}/501/{what}")).status_code


async def states(cal: Cal) -> dict[str, tuple[str, str | None]]:
    """Each promise: what a person said of it, and its task."""
    async with cal.factory() as db:
        return {one.words: (one.state, one.task_state) for one in await db.scalars(select(Promise))}


async def test_a_task_ticked_done_here_looks_done_at_once_and_undo_takes_it_back(
    cal: Cal, hubspot: FakeHubSpot
) -> None:
    """Contour HQ closed it itself, so nobody waits for the morning's look (T3-9)."""
    jo = (await a_copy(cal))["jo"]
    await promised(
        cal,
        ("Mine", IN_A_TASK),
        ("Priya's", {**IN_A_TASK, "task_link": "matched", "owner_id": PRIYA}),
        ("Settled", {**IN_A_TASK, "state": "done", "decided_at": NOW, "decided_by": jo.id}),
        ("In another task", {**IN_A_TASK, "hubspot_task_id": "502"}),
    )
    before = await states(cal)
    assert await tick(cal, "done") == 204
    assert await states(cal) == {**before, "Mine": ("open", "done"), "Priya's": ("open", "done")}
    shown = {one["words"]: one["task_state"] for one in (await listed(cal))["promises"]}
    assert shown == {"Mine": "done", "Priya's": "done", "In another task": "open"}
    assert await tick(cal, "done") == 204  # a second press changes nothing
    assert await tick(cal, "reopen") == 204
    assert await states(cal) == before
    # HubSpot was asked for the one task and told, each time, and for nothing else.
    assert {name for name in hubspot.calls if "task" in name} == {"get_tasks", "update_tasks"}
    assert hubspot.calls.count("get_tasks") == 3 and hubspot.calls.count("update_tasks") == 2


async def test_a_done_that_hubspot_didnt_take_marks_nothing(cal: Cal, hubspot: FakeHubSpot) -> None:
    await a_copy(cal)
    await promised(cal, ("Mine", IN_A_TASK))
    hubspot.fail["update_tasks"] = [HubSpotUnavailable("HubSpot had a problem", "It answered 502.")]
    assert await tick(cal, "done") == 502
    assert await states(cal) == {"Mine": ("open", "open")}


async def test_a_promise_that_cant_be_marked_never_stops_the_done(
    cal: Cal, hubspot: FakeHubSpot, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The database refuses it, and the task is done all the same: the morning's look finds it."""
    await a_copy(cal)
    await promised(cal, ("Mine", IN_A_TASK))

    async def refused(session: AsyncSession, *_: Any, **__: Any) -> None:
        await session.execute(text("SELECT 1 / 0"))

    monkeypatch.setattr("apps.companies.promises_store.save_task", refused)
    assert await tick(cal, "done") == 204
    assert hubspot.tasks["501"].properties["hs_task_status"] == "COMPLETED"
    assert await states(cal) == {"Mine": ("open", "open")}


# --- Who may -------------------------------------------------------------------------------------


async def test_the_meetings_tick_is_needed_and_a_viewer_reads_only(cal: Cal) -> None:
    await a_copy(cal)
    await account(cal, "pat", None, features=("companies.call_logs",))
    await account(cal, "lee", None, role="viewer", features=("companies.meetings",))
    await promised(cal, ("Send the plan", {}))
    saved = await row(cal, "Send the plan")
    async with cal.world.browser() as nobody:
        assert (await nobody.get(API, params={"company_key": NORTHWIND})).status_code == 401
    async with cal.signed_in("pat") as browser:
        answer = await browser.get(API, params={"company_key": NORTHWIND})
        assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
        answer = await browser.patch(f"{API}/{saved.id}", json={"state": "done"})
        assert answer.status_code == 403
    assert words(await listed(cal, "lee")) == ["Send the plan"]
    async with cal.signed_in("lee") as browser:
        for send in (
            browser.patch(f"{API}/{saved.id}", json={"state": "done"}),
            browser.put(f"{API}/{saved.id}/task", json={"write_id": str(uuid.uuid4())}),
        ):
            answer = await send
            assert (answer.status_code, answer.json()["code"]) == (403, "viewer_read_only")
