"""What changed in Outlook itself reaches the booking (PLAN-V41 T2-11): a Teams link that came late,
and a meeting that was moved there. With the fake Microsoft and the fake HubSpot.

Every company, person, link and address here is made up.
"""

import asyncio
import logging
from dataclasses import replace
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking, booking_store, outlook_changes
from apps.calendar.booking import Context, MoveIn
from apps.calendar.microsoft import Event
from apps.calendar.outlook_changes import HUBSPOT_BEHIND, keep_up, late_link, moved_there
from apps.calendar.tables import Booking
from core.hubspot.client import HubSpotUnavailable
from tests.calendar.microsoft_fake import TEAMS_LINK, FakeEvent
from tests.calendar.test_booking import LATER, body, ready
from tests.calendar.test_bookings_api import BOOKINGS, END, START, at, booked, iso, rows, seed
from tests.calendar.world import API, Cal
from tests.core.hubspot_fake import FakeHubSpot

LATE = f"{TEAMS_LINK}late"
WEEK = f"{API}/week"
ON_TEAMS = {"place_kind": "online", "place": None}
HOUR, DAY = timedelta(hours=1), timedelta(days=1)
A_WHILE = timedelta(minutes=10)
DOWN = HubSpotUnavailable("HubSpot had a problem", "It answered 502.")


def a_row(**changes: Any) -> Booking:
    values: dict[str, Any] = {
        "status": "booked",
        "starts_at": START,
        "ends_at": END,
        "place_kind": "online",
        "online_with": "teams",
        "join_url": None,
        "pending_change": None,
        "updated_at": START - timedelta(days=1),
    }
    return Booking(**(values | changes))


def an_event(**changes: Any) -> Event:
    values: dict[str, Any] = {"id": "evt-1", "title": "A meeting", "start": START, "end": END}
    return Event(**(values | changes))


async def the_week(browser: httpx.AsyncClient) -> dict[str, Any]:
    answer = await browser.get(WEEK, params={"start": "2026-11-09", "fresh": True})
    assert answer.status_code == 200, answer.text
    week: dict[str, Any] = answer.json()
    return week


async def one(browser: httpx.AsyncClient, booking_id: str) -> dict[str, Any]:
    answer = await browser.get(f"{BOOKINGS}/{booking_id}")
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


# --- A Teams link that came late ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("changes", "kept"),
    [
        ({}, True),
        ({"status": "moved"}, True),
        ({"join_url": f"{TEAMS_LINK}its-own"}, False),  # it has one
        ({"place_kind": "our_office"}, False),  # it was on Teams, and isn't now
        ({"online_with": "zoom"}, False),
        ({"online_with": None, "place": "by phone"}, False),
        ({"status": "sending"}, False),
        ({"status": "cancelled"}, False),
    ],
)
def test_only_a_booked_teams_meeting_with_no_link_takes_a_late_one(
    changes: dict[str, Any], kept: bool
) -> None:
    row = a_row(**changes)
    assert late_link(row, an_event(join_url=LATE)) == (LATE if kept else None)
    assert late_link(row, an_event()) is None  # Outlook has none yet


@pytest.mark.integration
async def test_a_teams_link_that_comes_late_is_kept_by_the_weeks_read(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    await cal.person()
    await seed(cal)
    cal.fake.links = "never"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser, **ON_TEAMS)
        assert (made["join_url"], made["link_missing"]) == (None, True)
        await the_week(browser)  # nothing yet
        assert (await one(browser, made["id"]))["link_missing"] is True
        [event] = cal.fake.live_events()
        event.join_url = LATE
        asked = len(cal.fake.requests)
        with caplog.at_level(logging.DEBUG):
            [shown] = (await the_week(browser))["events"]
        assert cal.fake.requests[asked:] == ["GET /v1.0/me/calendarView"]  # the week, and no more
        assert shown["booking_id"] == made["id"] and LATE not in str(shown)
        now = await one(browser, made["id"])
        assert (now["join_url"], now["link_missing"]) == (LATE, False)
        assert all(LATE not in str(record.__dict__) for record in caplog.records)
        # Kept once: a link that changes there later is never put over it.
        event.join_url = f"{TEAMS_LINK}another"
        await the_week(browser)
        assert (await one(browser, made["id"]))["join_url"] == LATE


@pytest.mark.integration
async def test_a_late_link_is_never_put_over_what_changed_meanwhile(cal: Cal) -> None:
    """The save looks again: another read kept one, or a move or a cancel landed, a moment ago."""
    jo = await cal.person()
    cases = {
        "on Teams, with none": ({}, LATE),
        "another read kept one": ({"join_url": f"{TEAMS_LINK}first"}, f"{TEAMS_LINK}first"),
        "moved to an office": ({"place_kind": "our_office"}, None),
        "cancelled": ({"status": "cancelled"}, None),
    }
    async with cal.factory() as session:
        for name, (changes, link) in cases.items():
            row = a_row(
                user_id=jo.id,
                source="calendar",
                send_key=name,
                title="Northwind and Contour",
                time_zone="Australia/Melbourne",
                **changes,
            )
            session.add(row)
            await session.commit()
            await booking_store.keep_late_link(session, row.id, LATE)
            await session.commit()
            now = await booking_store.get(session, row.id)
            assert now is not None and now.join_url == link, name


@pytest.mark.integration
async def test_a_link_that_cant_be_saved_never_breaks_the_week(
    cal: Cal, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    await cal.person()
    await seed(cal)
    cal.fake.links = "never"

    async def broken(session: Any, booking_id: Any, link: str) -> None:
        raise RuntimeError(f"made up: {link}")

    monkeypatch.setattr(booking_store, "keep_late_link", broken)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        await booked(browser, **ON_TEAMS)
        tomorrow = {"starts_at": iso(START + timedelta(days=1)), "ends_at": iso(END + timedelta(1))}
        await booked(browser, send_key="card-key-0002", **ON_TEAMS, **tomorrow)
        for event in cal.fake.live_events():
            event.join_url = LATE
        with caplog.at_level(logging.DEBUG):
            week = await the_week(browser)
    assert [event["booked_here"] for event in week["events"]] == [True, True]
    lines = [line for line in caplog.records if line.getMessage() == "calendar_late_link_not_kept"]
    assert len(lines) == 2  # one that fails doesn't stop the next
    assert all(LATE not in str(record.__dict__) for record in caplog.records)
    assert [row.join_url for row in await rows(cal)] == [None, None]


# --- A meeting moved there ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("event", "row", "moved"),
    [
        ({"start": START + DAY, "end": END + DAY}, {}, True),
        ({"start": START + DAY, "end": END + DAY}, {"status": "moved"}, True),
        ({"end": END + timedelta(minutes=15)}, {}, True),  # the same start, and longer
        ({}, {}, False),
        ({"start": START + timedelta(seconds=30)}, {}, False),  # the seconds say nothing
        # The event no longer says when this meeting is.
        ({"start": START + DAY, "end": END + DAY, "all_day": True}, {}, False),
        ({"start": START + DAY, "end": END + DAY, "cancelled": True}, {}, False),
        ({"start": START + DAY, "end": END + DAY, "repeats": True}, {}, False),
        ({"start": START + DAY, "end": START + DAY}, {}, False),
        # The booking isn't a meeting, or something about it is on its way or has just changed.
        ({"start": START + DAY, "end": END + DAY}, {"status": "sending"}, False),
        ({"start": START + DAY, "end": END + DAY}, {"status": "failed"}, False),
        ({"start": START + DAY, "end": END + DAY}, {"status": "cancelled"}, False),
        ({"start": START + DAY, "end": END + DAY}, {"pending_change": {"key": "k"}}, False),
        ({"start": START + DAY, "end": END + DAY}, {"updated_at": START - HOUR}, False),
        ({"start": START + DAY, "end": END + DAY}, {"updated_at": START - 1.1 * HOUR}, True),
    ],
)
def test_which_meetings_were_moved_in_outlook(
    event: dict[str, Any], row: dict[str, Any], moved: bool
) -> None:
    now = START - HOUR + timedelta(minutes=1)
    assert moved_there(a_row(**row), an_event(**event), now) is moved


def drag(event: FakeEvent, by: timedelta) -> None:
    """The person drags the meeting to another time in Outlook."""
    event.start, event.end = event.start + by, event.end + by


def in_hubspot(hubspot: FakeHubSpot) -> str:
    """When the one meeting in HubSpot starts."""
    [meeting] = hubspot.meetings.values()
    return str(meeting.properties["hs_meeting_start_time"])


def millis(moment: Any) -> str:
    return str(int(moment.timestamp()) * 1000)


@pytest.mark.integration
async def test_a_meeting_moved_in_outlook_moves_its_booking_and_finish_tells_hubspot(
    cal: Cal,
) -> None:
    await cal.person()
    hubspot = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        assert made["hubspot_state"] == "done"
        [event] = cal.fake.live_events()
        drag(event, DAY + HOUR)
        cal.world.clock.now += A_WHILE
        asked, written = len(cal.fake.requests), len(hubspot.calls)
        [shown] = (await the_week(browser))["events"]
        assert at(shown["starts_at"]) == START + DAY + HOUR and shown["booking_id"] == made["id"]
        now = await one(browser, made["id"])
        assert (now["status"], at(now["starts_at"]), at(now["ends_at"])) == (
            "moved",
            START + DAY + HOUR,
            END + DAY + HOUR,
        )
        # A read never writes to HubSpot, and asks Outlook for the week only.
        assert cal.fake.requests[asked:] == ["GET /v1.0/me/calendarView"]
        assert len(hubspot.calls) == written and in_hubspot(hubspot) == millis(START)
        assert (now["hubspot_state"], now["needs_finish"]) == ("waiting", True)
        assert now["error"] == HUBSPOT_BEHIND

        done = (await browser.post(f"{BOOKINGS}/{made['id']}/finish")).json()
        assert (done["hubspot_state"], done["needs_finish"], done["error"]) == ("done", False, None)
        assert in_hubspot(hubspot) == millis(START + DAY + HOUR)
        # Outlook had it already: no second change, and no second invite.
        assert cal.fake.count(f"PATCH /v1.0/me/events/{event.id}") == 0
        assert cal.fake.invites_sent == 1

        # There, back, and there again: each move is its own write, so HubSpot always follows.
        for by in (-DAY, DAY):
            drag(event, by)
            cal.world.clock.now += A_WHILE
            await the_week(browser)
            await browser.post(f"{BOOKINGS}/{made['id']}/finish")
            assert in_hubspot(hubspot) == millis(event.start)


@pytest.mark.integration
async def test_a_moved_meeting_that_isnt_in_hubspot_waits_for_nothing_new(cal: Cal) -> None:
    """Not logged in HubSpot: there is nothing to finish. HubSpot was down when it was booked: it
    still waits, with the words it had, and Finish logs it at the new time."""
    await cal.person()
    hubspot = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        off = await booked(browser, log_to_hubspot=False)
        hubspot.fail["create_meetings"] = [DOWN]
        day = {"starts_at": iso(START + DAY), "ends_at": iso(END + DAY)}
        down = await booked(browser, send_key="card-key-0002", **day)
        assert (off["hubspot_state"], down["hubspot_state"]) == ("off", "failed")
        for event in cal.fake.live_events():
            drag(event, HOUR)
        cal.world.clock.now += A_WHILE
        await the_week(browser)
        now = await one(browser, off["id"])
        assert at(now["starts_at"]) == START + HOUR
        assert (now["hubspot_state"], now["needs_finish"], now["error"]) == ("off", False, None)
        now = await one(browser, down["id"])
        assert at(now["starts_at"]) == START + DAY + HOUR
        assert (now["hubspot_state"], now["error"]) == ("failed", down["error"])
        await browser.post(f"{BOOKINGS}/{down['id']}/finish")
        assert in_hubspot(hubspot) == millis(START + DAY + HOUR)


@pytest.mark.integration
async def test_a_move_that_cant_be_followed_never_breaks_the_week(
    cal: Cal, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        [event] = cal.fake.live_events()
        drag(event, DAY)
        cal.world.clock.now += A_WHILE

        async def broken(*args: Any, **values: Any) -> None:
            raise RuntimeError("made up")

        with monkeypatch.context() as patched:
            patched.setattr(outlook_changes, "_save", broken)
            [shown] = (await the_week(browser))["events"]
        assert at(shown["starts_at"]) == START + DAY
        assert "calendar_move_not_followed" in [line.getMessage() for line in caplog.records]
        assert at((await one(browser, made["id"]))["starts_at"]) == START
        await the_week(browser)  # the next read follows it
        assert at((await one(browser, made["id"]))["starts_at"]) == START + DAY


# --- Two things at once ---------------------------------------------------------------------------


def outlook_has(cal: Cal) -> list[Event]:
    """What one read of Outlook gives now."""
    return [
        Event(id=event.id, title=event.subject, start=event.start, end=event.end)
        for event in cal.fake.live_events()
    ]


async def follows(ctx: Context, events: list[Event]) -> None:
    """What the week's read does with these events: it has no HubSpot."""
    found = await booking_store.by_events(ctx.session, ctx.user_id, [event.id for event in events])
    await keep_up(replace(ctx, hubspot=None), events, found)


def later_than(ctx: Context, *, session: AsyncSession | None = None) -> Context:
    return replace(ctx, now=ctx.now + A_WHILE, session=session or ctx.session)


@pytest.mark.integration
async def test_two_reads_at_once_move_it_once_and_tell_the_pre_read_once(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, told, _), cal.factory() as other:
        await booking.book(ctx, body())
        [event] = cal.fake.live_events()
        drag(event, DAY)
        events, ids = outlook_has(cal), [event.id]
        reads = [later_than(ctx), later_than(ctx, session=other)]
        # Both have seen the booking at its old time before either saves.
        seen = [await booking_store.by_events(read.session, ctx.user_id, ids) for read in reads]
        for read, rows_seen in zip(reads, seen, strict=True):
            await keep_up(replace(read, hubspot=None), events, rows_seen)
        assert [meeting.what for meeting in told.meetings] == ["booked", "moved"]
        assert told.meetings[-1].starts_at == START + DAY


@pytest.mark.integration
async def test_an_older_read_never_undoes_a_move_made_here(cal: Cal) -> None:
    """Outlook was read, then the meeting was moved here, and only then does the read go on."""
    async with ready(cal) as (ctx, _, told, _):
        row = await booking.book(ctx, body())
        read, old = later_than(ctx), outlook_has(cal)
        change = MoveIn(change_key="move-key-0001", starts_at=LATER, ends_at=LATER + HOUR)
        pressed = replace(read, now=read.now + timedelta(seconds=5))
        await booking.move(pressed, row.id, change)
        await follows(read, old)
        now = await booking_store.get(ctx.session, row.id)
        assert now is not None and (now.starts_at, now.hubspot_state) == (LATER, "done")
        assert [meeting.starts_at for meeting in told.meetings] == [START, LATER]


async def someone_waits(cal: Cal) -> None:
    """Until one question to this database waits for a lock."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    async with cal.factory() as session, asyncio.timeout(20):
        while not await session.scalar(waiting):
            await session.rollback()
            await asyncio.sleep(0.02)


@pytest.mark.integration
async def test_a_move_made_here_starts_from_what_a_read_has_just_saved(cal: Cal) -> None:
    """Move is pressed while a read has the booking. It waits for it, and its own time wins."""
    async with ready(cal) as (ctx, _, _, _), cal.factory() as other:
        row = await booking.book(ctx, body())
        theirs = await booking_store.get(other, row.id, lock=True)
        assert theirs is not None
        theirs.status, theirs.starts_at, theirs.ends_at = "moved", LATER, LATER + HOUR
        await other.flush()
        change = MoveIn(
            change_key="move-key-0001", starts_at=START, ends_at=END, place_kind="our_office"
        )
        pressed = asyncio.create_task(booking.move(later_than(ctx), row.id, change))
        await someone_waits(cal)
        await other.commit()
        await pressed
        now = await booking_store.get(other, row.id)
        assert now is not None and (now.starts_at, now.place_kind) == (START, "our_office")


@pytest.mark.integration
async def test_a_move_in_outlook_while_hubspot_is_written_still_waits(
    cal: Cal, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Finish sends an earlier move, and a read finds a newer one before HubSpot has answered."""
    async with ready(cal) as (ctx, hubspot, _, _), cal.factory() as other:
        row = await booking.book(ctx, body())
        hubspot.fail["update_meetings"] = [DOWN]
        change = MoveIn(change_key="move-key-0001", starts_at=LATER, ends_at=LATER + HOUR)
        assert (await booking.move(ctx, row.id, change)).hubspot_state == "failed"
        [event] = cal.fake.live_events()
        drag(event, DAY)
        update = hubspot.update_object

        async def meanwhile(*args: Any) -> Any:
            monkeypatch.undo()
            await follows(later_than(ctx, session=other), outlook_has(cal))
            return await update(*args)

        monkeypatch.setattr(hubspot, "update_object", meanwhile)
        done = await booking.finish(later_than(ctx), row.id)
        assert in_hubspot(hubspot) == millis(LATER)  # the earlier one is in
        assert (done.starts_at, done.hubspot_state) == (LATER + DAY, "waiting")
        assert done.error == HUBSPOT_BEHIND
        done = await booking.finish(later_than(ctx), row.id)
        assert (in_hubspot(hubspot), done.hubspot_state) == (millis(LATER + DAY), "done")
