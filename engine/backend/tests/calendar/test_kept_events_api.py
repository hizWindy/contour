"""Each person's Outlook events, kept for 30 seconds (PLAN-V41 T1-3, choice 7), over the API: how
often Outlook is read, whose events answer, and what empties them.

The fake Microsoft has one calendar: a test puts one person's events in it, then another's.
Every company, person, address and event here is made up.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from apps.calendar import connect
from apps.calendar.microsoft import Event
from apps.calendar.tables import Connection
from core.auth.models import User
from tests.calendar.test_bookings_api import (
    BOOKINGS,
    END,
    START,
    THURSDAY,
    a_booking,
    booked,
    iso,
    seed,
)
from tests.calendar.world import API, Cal

pytestmark = pytest.mark.integration

READ = "GET /v1.0/me/calendarView"
# The harness's clock starts on Wednesday 4 November 2026. `START` is Tuesday 10 November, 10:00
# am in Melbourne: the next week.
THIS_WEEK, NEXT_WEEK = "2026-11-02", "2026-11-09"
THIS_FRIDAY = datetime(2026, 11, 5, 23, 0, tzinfo=UTC)  # 10:00 am in Melbourne
HOUR = timedelta(hours=1)


async def week(browser: httpx.AsyncClient, start: str = NEXT_WEEK, **more: Any) -> list[str]:
    """The titles the week view shows."""
    answer = await browser.get(f"{API}/week", params={"start": start, **more})
    assert answer.status_code == 200, answer.text
    assert answer.json()["state"] == "connected"
    return [event["title"] for event in answer.json()["events"]]


async def clash(browser: httpx.AsyncClient, start: datetime, **more: Any) -> list[str]:
    """What an hour from `start` clashes with."""
    body = {"starts_at": iso(start), "ends_at": iso(start + HOUR), "place_kind": "online", **more}
    answer = await browser.post(f"{API}/clash", json=body)
    assert answer.status_code == 200, answer.text
    assert answer.json()["state"] == "connected"
    return [item["title"] for item in answer.json()["clashes"]]


# --- How often Outlook is read ----------------------------------------------------------------


async def test_three_tries_in_one_week_read_outlook_once(cal: Cal) -> None:
    """Tuesday 10:00 is taken, Tuesday 2:00 is free, Friday 10:00 is free: one read. The week
    view of that week needs none. A time in another week is another list."""
    await cal.person()
    cal.fake.add_event("Team catch-up", START, END)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await clash(browser, START) == ["Team catch-up"]
        assert await clash(browser, START + 4 * HOUR) == []
        assert await clash(browser, START + timedelta(days=3)) == []
        assert cal.fake.count(READ) == 1
        assert await week(browser) == ["Team catch-up"]
        assert cal.fake.count(READ) == 1
        assert await clash(browser, THIS_FRIDAY) == []
        assert cal.fake.count(READ) == 2


async def test_a_month_is_kept_too_beside_the_week(cal: Cal) -> None:
    """PLAN-V41 T2-1: `days` uses the same memory. A month is its own read, and its own list."""
    await cal.person()
    cal.fake.add_event("Team catch-up", START, END)
    cal.fake.add_event("In three weeks", START + timedelta(days=21), END + timedelta(days=21))
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for _ in range(2):
            assert await week(browser) == ["Team catch-up"]
            assert await week(browser, days=42) == ["Team catch-up", "In three weeks"]
        assert cal.fake.count(READ) == 2 and len(cal.outlook.kept) == 2
        # Sync empties both.
        assert await week(browser, days=42, fresh="true") == ["Team catch-up", "In three weeks"]
        assert cal.fake.count(READ) == 3 and len(cal.outlook.kept) == 1


async def test_outlook_is_read_again_after_30_seconds(cal: Cal) -> None:
    await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await clash(browser, START) == []
        cal.fake.add_event("Added in Outlook", START, END)
        cal.world.clock.advance(seconds=29)
        assert await clash(browser, START) == []  # as it was read: at most 30 seconds old
        assert cal.fake.count(READ) == 1
        cal.world.clock.advance(seconds=1)
        assert await clash(browser, START) == ["Added in Outlook"]
        assert cal.fake.count(READ) == 2


async def test_requests_at_once_for_one_week_read_outlook_once(cal: Cal) -> None:
    await cal.person()
    cal.fake.add_event("Team catch-up", START, END)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        found = await asyncio.gather(
            clash(browser, START), week(browser), clash(browser, START), week(browser)
        )
    assert list(found) == [["Team catch-up"]] * 4
    assert cal.fake.count(READ) == 1


async def test_a_failed_read_is_never_kept(cal: Cal) -> None:
    """Outlook can't be reached: the card says so. "Try again" a second later reads Outlook."""
    await cal.person()
    cal.fake.add_event("Team catch-up", START, END)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        body = {"starts_at": iso(START), "ends_at": iso(END)}
        refused = await browser.post(f"{API}/clash", json=body)
        assert (refused.status_code, refused.json()["code"]) == (503, "outlook_unavailable")
        assert len(cal.outlook.kept) == 0
        assert await clash(browser, START) == ["Team catch-up"]


async def test_free_times_are_read_from_outlook_each_time(cal: Cal) -> None:
    """A free time is offered to a client, so it must be free now, not 30 seconds ago."""
    await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await week(browser, THIS_WEEK) == []
        first = (await browser.get(f"{API}/free-times")).json()["slots"]
        assert first[0]["label"] == "Thu 5 Nov, 10:00 am"
        cal.fake.add_event("Added in Outlook", THIS_FRIDAY - 24 * HOUR, THIS_FRIDAY - 23 * HOUR)
        then = (await browser.get(f"{API}/free-times")).json()["slots"]
        assert then[0]["label"] == "Thu 5 Nov, 2:00 pm"
    assert cal.fake.count(READ) == 3


# --- Whose events answer ----------------------------------------------------------------------


async def test_one_persons_events_never_answer_another_persons_question(cal: Cal) -> None:
    await cal.person()
    await cal.person("priya")
    async with cal.signed_in() as jo, cal.signed_in("priya") as priya:
        await cal.connect(jo)
        await cal.connect(priya)
        cal.fake.add_event("Jo's site visit", START, END)
        assert await week(jo) == ["Jo's site visit"]
        cal.fake.events = {}  # from here, Outlook has Priya's calendar
        cal.fake.add_event("Priya's lunch", START, END)
        assert await week(priya) == ["Priya's lunch"]
        assert cal.fake.count(READ) == 2
        # The same week, asked again by both: each gets their own, from memory.
        assert await clash(priya, START) == ["Priya's lunch"]
        assert await clash(jo, START) == await week(jo) == ["Jo's site visit"]
        assert cal.fake.count(READ) == 2


async def test_an_old_accounts_events_never_answer_after_another_one_is_connected(
    cal: Cal,
) -> None:
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.add_event("On the old account", START, END)
        assert await week(browser) == ["On the old account"]
        cal.fake.account_id = "00000000-0000-0000-0000-00000000b002"
        cal.fake.events = {}
        cal.fake.add_event("On the new account", START, END)
        await cal.connect(browser)
        assert await week(browser) == await clash(browser, START) == ["On the new account"]
        # A list is tied to the sign-in that read it too, not only emptied when it changes.
        cal.fake.events = {}
        async with cal.factory() as db:
            changed = update(Connection).where(Connection.user_id == jo.id)
            await db.execute(changed.values(microsoft_id="00000000-0000-0000-0000-00000000c003"))
            await db.commit()
        assert await week(browser) == [] and len(cal.outlook.kept) == 2


async def test_nothing_kept_answers_someone_who_is_not_connected_any_more(cal: Cal) -> None:
    """Our own table is asked before the memory: a connection that ended any other way (Microsoft
    refused it, or its row is gone) shows no events, kept or not."""
    jo = await cal.person()
    cal.fake.add_event("Team catch-up", START, END)
    body = {"starts_at": iso(START), "ends_at": iso(END)}
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await week(browser) == ["Team catch-up"]

        async def states() -> set[str]:
            shown = (await browser.get(f"{API}/week", params={"start": NEXT_WEEK})).json()
            asked = (await browser.post(f"{API}/clash", json=body)).json()
            assert (shown["events"], asked["clashes"]) == ([], [])
            return {shown["state"], asked["state"]}

        async with cal.factory() as db:
            refused = update(Connection).where(Connection.user_id == jo.id)
            await db.execute(refused.values(status="reconnect", access_token=None))
            await db.commit()
        assert await states() == {"reconnect"}
        async with cal.factory() as db:
            await connect.forget(db, jo.id)
            await db.commit()
        assert await states() == {"not_connected"}
        assert len(cal.outlook.kept) == 1  # it was there all along
    assert cal.fake.count(READ) == 1


# --- What empties them --------------------------------------------------------------------------


@dataclass
class Scene:
    """Jo, connected, with one booking in Outlook and one Outlook never got."""

    cal: Cal
    jo: httpx.AsyncClient
    user: User
    made: dict[str, Any]
    waiting: dict[str, Any]


async def books(scene: Scene) -> None:
    times = {"starts_at": iso(THIS_FRIDAY), "ends_at": iso(THIS_FRIDAY + HOUR)}
    await booked(scene.jo, send_key="card-key-0003", **times)


async def books_and_outlook_never_answers(scene: Scene) -> None:
    scene.cal.fake.fail("create", "timeout_after")
    scene.cal.fake.fail("events", "timeout", "timeout", "timeout")  # the look fails too
    await books(scene)


async def moves(scene: Scene) -> None:
    times = {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + HOUR)}
    moved = await scene.jo.post(
        f"{BOOKINGS}/{scene.made['id']}/move", json={"change_key": "move-key-0001", **times}
    )
    assert moved.status_code == 200 and moved.json()["status"] == "moved", moved.text


async def cancels(scene: Scene) -> None:
    gone = await scene.jo.post(
        f"{BOOKINGS}/{scene.made['id']}/cancel", json={"change_key": "cancel-key-01"}
    )
    assert gone.status_code == 200 and gone.json()["status"] == "cancelled", gone.text


async def finishes(scene: Scene) -> None:
    done = await scene.jo.post(f"{BOOKINGS}/{scene.waiting['id']}/finish")
    assert done.status_code == 200 and done.json()["status"] == "booked", done.text


async def finishes_with_nothing_left_for_outlook(scene: Scene) -> None:
    done = await scene.jo.post(f"{BOOKINGS}/{scene.made['id']}/finish")
    assert done.status_code == 200 and done.json()["status"] == "booked", done.text


async def disconnects(scene: Scene) -> None:
    gone = await scene.jo.delete(f"{API}/connection")
    assert gone.status_code == 200 and gone.json()["state"] == "not_connected"


async def is_disconnected_by_an_admin(scene: Scene) -> None:
    await scene.cal.person("ada", role="admin")
    async with scene.cal.signed_in("ada") as admin:
        gone = await admin.delete(f"{API}/connections/{scene.user.id}")
        assert gone.status_code == 200 and gone.json()["state"] == "not_connected"


async def is_deleted(scene: Scene) -> None:
    await scene.cal.person("root", role="platform_admin")
    async with scene.cal.signed_in("root") as root:
        gone = await root.delete(f"/api/v1/people/{scene.user.id}")
        assert gone.status_code == 200, gone.text


@pytest.mark.parametrize(
    ("change", "still_connected"),
    [
        (books, True),
        (books_and_outlook_never_answers, True),
        (moves, True),
        (cancels, True),
        (finishes, True),
        (finishes_with_nothing_left_for_outlook, True),
        (disconnects, False),
        (is_disconnected_by_an_admin, False),
        (is_deleted, False),
    ],
)
async def test_each_change_empties_all_my_weeks_and_nobody_elses(
    cal: Cal, change: Callable[[Scene], Awaitable[None]], still_connected: bool
) -> None:
    user = await cal.person()
    await cal.person("priya")
    await seed(cal)
    async with cal.signed_in() as jo, cal.signed_in("priya") as priya:
        await cal.connect(jo)
        await cal.connect(priya)
        made = await booked(jo)
        cal.fake.fail("create", "timeout")  # Outlook never got this one: it waits in Calendar
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        waiting = await booked(
            jo,
            send_key="card-key-0002",
            title="Waiting",
            starts_at=iso(START + 4 * HOUR),
            ends_at=iso(START + 5 * HOUR),
        )
        assert waiting["status"] == "sending"
        for browser in (jo, priya):
            for start in (THIS_WEEK, NEXT_WEEK):
                await week(browser, start)
        assert len(cal.outlook.kept) == 4

        await change(Scene(cal, jo, user, made, waiting))

        assert len(cal.outlook.kept) == 2
        before = cal.fake.count(READ)
        for start in (THIS_WEEK, NEXT_WEEK):
            await week(priya, start)
        assert cal.fake.count(READ) == before  # the two that are left are hers
        if still_connected:
            shown = [*await week(jo, THIS_WEEK), *await week(jo, NEXT_WEEK)]
            assert cal.fake.count(READ) == before + 2
            # What Outlook has now is what shows, also when it never answered the change.
            assert sorted(shown) == sorted(event.subject for event in cal.fake.live_events())


async def test_sync_reads_outlook_again_and_empties_all_my_weeks(cal: Cal) -> None:
    await cal.person()
    await cal.person("priya")
    async with cal.signed_in() as jo, cal.signed_in("priya") as priya:
        await cal.connect(jo)
        await cal.connect(priya)
        for browser in (jo, priya):
            for start in (THIS_WEEK, NEXT_WEEK):
                assert await week(browser, start) == []
        assert cal.fake.count(READ) == 4
        cal.fake.add_event("Added in Outlook", START, END)
        # A page that opens may show what was read a moment ago. Sync never does.
        assert await week(jo) == await week(jo, fresh="false") == []
        assert await week(jo, fresh="true") == ["Added in Outlook"]
        assert cal.fake.count(READ) == 5
        assert await week(jo) == await clash(jo, START) == ["Added in Outlook"]
        assert cal.fake.count(READ) == 5  # what Sync read is kept in its turn
        await week(jo, THIS_WEEK)
        assert cal.fake.count(READ) == 6  # the other week was emptied too
        assert await week(priya, THIS_WEEK) == await week(priya) == []
        assert cal.fake.count(READ) == 6  # and nobody else's


async def test_a_read_on_its_way_when_a_meeting_is_booked_never_puts_old_events_back(
    cal: Cal, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The week was being read while the rep booked: that page shows the week as it was asked
    for, and the next look has the booking."""
    await cal.person()
    await seed(cal)
    asked, answers = asyncio.Event(), asyncio.Event()
    real = cal.outlook.client.events

    async def slow(access: str, start: datetime, end: datetime) -> list[Event]:
        found = await real(access, start, end)  # as the calendar is when the question arrives
        asked.set()
        await answers.wait()
        return found

    async with cal.signed_in() as browser:
        await cal.connect(browser)
        monkeypatch.setattr(cal.outlook.client, "events", slow)
        early = asyncio.create_task(week(browser))
        await asyncio.wait_for(asked.wait(), timeout=10)
        made = await booked(browser)
        answers.set()
        assert await early == []
        assert len(cal.outlook.kept) == 0
        assert await week(browser) == [made["title"]]


# --- Private ------------------------------------------------------------------------------------


async def test_no_event_reaches_a_log_line(cal: Cal, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    await cal.person()
    await seed(cal)
    cal.fake.add_event("Redundancy talk", START, END, place="7 Quiet Lane")
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await week(browser) == ["Redundancy talk"]
        assert await clash(browser, START) == ["Redundancy talk"]
        assert await week(browser, fresh="true") == ["Redundancy talk"]
        await booked(browser, title="Quiet booking")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        assert (await browser.get(f"{API}/week", params={"start": NEXT_WEEK})).status_code == 503
        cal.fake.fail("create", "403")
        times = {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + HOUR)}
        body = a_booking(send_key="card-key-0002", title="Quiet booking", **times)
        assert (await browser.post(BOOKINGS, json=body)).status_code == 503
    lines = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "calendar_booked" in lines  # the log was read
    for private in ("Redundancy talk", "7 Quiet Lane", "Quiet booking"):
        assert private not in lines
