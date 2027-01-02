"""What changed in Outlook itself reaches the booking (PLAN-V41 T2-11): a Teams link that came late.
With the fake Microsoft and the fake HubSpot.

Every company, person, link and address here is made up.
"""

import logging
from datetime import timedelta
from typing import Any

import httpx
import pytest

from apps.calendar import booking_store
from apps.calendar.microsoft import Event
from apps.calendar.outlook_changes import late_link
from apps.calendar.tables import Booking
from tests.calendar.microsoft_fake import TEAMS_LINK
from tests.calendar.test_bookings_api import BOOKINGS, END, START, booked, iso, rows, seed
from tests.calendar.world import API, Cal

LATE = f"{TEAMS_LINK}late"
WEEK = f"{API}/week"
ON_TEAMS = {"place_kind": "online", "place": None}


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
