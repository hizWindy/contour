"""What Calendar tells the Assistant through core's hook (PLAN-V35 T6-4): whether a person can
book now, and their own upcoming bookings. Both read Calendar's own tables: Outlook is never
asked, and the guest's email is never told.

The Strategy meeting's head start (PLAN-V38 T6-5) also reads free times and books one through
the hook: only for a person Calendar lets book, and once a send key, through Calendar's own path.

Plan my day (PLAN-V41 T3-5) asks when a person is busy: times alone, never what or with whom.

Every company, person and address here is made up.
"""

import uuid
from dataclasses import fields
from datetime import timedelta

import pytest
from sqlalchemy import update

from apps.calendar.app import APP
from apps.calendar.connect import CONNECT_FIRST, OFF_WORDS, RECONNECT_WORDS
from apps.calendar.own_bookings import DESK, NOT_ALLOWED_WORDS
from apps.calendar.tables import Connection
from core.hubspot.models import HubSpotCompany, HubSpotContact
from core.own_bookings import (
    BookAsk,
    BusyTime,
    BusyTimes,
    CanBook,
    FreeTimes,
    OwnBooking,
    book,
    busy_times,
    can_book,
    free_times,
    upcoming,
)
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.test_bookings_api import (
    ADDRESS,
    BOOKINGS,
    END,
    GUEST,
    PAT,
    START,
    THURSDAY,
    TITLE,
    booked,
    iso,
    seed,
)
from tests.calendar.world import Cal
from tests.core.test_hubspot_activities import COMPANY, DEAL, OTHER_COMPANY

pytestmark = pytest.mark.integration

LEE = "211"  # Lee Sample, at Sample Freight Pty Ltd


async def a_second_company(cal: Cal) -> None:
    async with cal.factory() as db:
        db.add(
            HubSpotCompany(hubspot_id=OTHER_COMPANY, name="Sample Freight Pty Ltd", source="api")
        )
        await db.flush()
        db.add(
            HubSpotContact(
                hubspot_id=LEE,
                hubspot_company_id=OTHER_COMPANY,
                name="Lee Sample",
                email="lee.sample@samplefreight.example",
            )
        )
        await db.commit()


def test_calendar_hands_the_hook_over() -> None:
    assert APP.own_bookings is DESK
    # A booking is told by its title, time, place and names: there is no field for an email.
    assert not [field.name for field in fields(OwnBooking) if "email" in field.name]


async def test_whether_a_person_can_book_is_read_from_our_own_row(cal: Cal) -> None:
    jo = await cal.person()
    specs = [APP]
    async with cal.factory() as db:
        assert await can_book(db, specs, cal.settings, jo.id) == CanBook(
            "not_connected", CONNECT_FIRST
        )
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    asked = len(cal.fake.requests)
    async with cal.factory() as db:
        assert await can_book(db, specs, cal.settings, jo.id) == CanBook("connected")
    # Microsoft refused the saved sign-in: connect again.
    async with cal.factory() as db:
        await db.execute(
            update(Connection).where(Connection.user_id == jo.id).values(status="reconnect")
        )
        await db.commit()
        assert await can_book(db, specs, cal.settings, jo.id) == CanBook(
            "reconnect", RECONNECT_WORDS
        )
    # The Microsoft app's keys were taken away: Calendar is off, whatever is saved.
    off = cal.use(**dict.fromkeys(MS_SETTINGS))
    async with cal.factory() as db:
        assert await can_book(db, specs, off, jo.id) == CanBook("off", OFF_WORDS)
    assert len(cal.fake.requests) == asked  # Outlook was never asked


async def test_upcoming_gives_only_my_own_live_bookings_that_have_not_ended(cal: Cal) -> None:
    jo = await cal.person()
    sam = await cal.person("sam")
    await seed(cal)
    await a_second_company(cal)
    later = {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + timedelta(hours=1))}
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        thursday = await booked(browser, send_key="card-key-0002", **later)
        tuesday = await booked(browser)
        freight = await booked(
            browser,
            send_key="card-key-0003",
            company_id=OTHER_COMPANY,
            contact_id=LEE,
            deal_id=None,
            title="Sample Freight Pty Ltd and Contour",
            starts_at=iso(START + timedelta(days=1)),
            ends_at=iso(END + timedelta(days=1)),
        )
        gone = await booked(
            browser,
            send_key="card-key-0004",
            starts_at=iso(START + timedelta(days=3)),
            ends_at=iso(END + timedelta(days=3)),
        )
        cancelled = await browser.post(
            f"{BOOKINGS}/{gone['id']}/cancel", json={"change_key": "cancel-key-01"}
        )
        assert cancelled.status_code == 200, cancelled.text
    async with cal.signed_in("sam") as other:
        await cal.connect(other)
        await booked(other, send_key="card-key-0005")  # Sam's own, with the same company
    asked = len(cal.fake.requests)
    now = cal.world.clock.now
    specs = [APP]
    async with cal.factory() as db:
        mine = await upcoming(db, specs, jo.id, now, limit=10)
        assert mine is not None
        # The soonest first; the cancelled one and Sam's are left out.
        assert [str(row.id) for row in mine] == [tuesday["id"], freight["id"], thursday["id"]]
        first = mine[0]
        assert (first.title, first.when_label, first.time_zone) == (
            TITLE,
            "Tue 10 Nov, 10:00 am",
            "Australia/Melbourne",
        )
        assert (first.starts_at, first.ends_at) == (START, END)
        assert (first.place_kind, first.place) == ("their_office", ADDRESS)
        assert (first.company_id, first.company_name) == (COMPANY, "Sample Logistics Pty Ltd")
        assert (first.contact_id, first.contact_name) == (PAT, "Pat Sample")
        assert GUEST not in repr(mine)
        # One company's only, and never more than the limit.
        theirs = await upcoming(db, specs, jo.id, now, company_id=OTHER_COMPANY, limit=10)
        assert theirs is not None and [str(row.id) for row in theirs] == [freight["id"]]
        two = await upcoming(db, specs, jo.id, now, limit=2)
        assert two is not None and [str(row.id) for row in two] == [tuesday["id"], freight["id"]]
        assert await upcoming(db, specs, jo.id, now, company_id="999", limit=10) == []
        # Sam sees Sam's own only.
        sams = await upcoming(db, specs, sam.id, now, limit=10)
        assert sams is not None and len(sams) == 1 and sams[0].company_id == COMPANY
        # Once a meeting has ended it is no longer upcoming; one still running is.
        running = await upcoming(db, specs, jo.id, START + timedelta(minutes=30), limit=10)
        assert running is not None and len(running) == 3
        ended = await upcoming(db, specs, jo.id, END, limit=10)
        assert ended is not None and [str(row.id) for row in ended] == [
            freight["id"],
            thursday["id"],
        ]
    assert len(cal.fake.requests) == asked  # Outlook was never asked


async def test_free_times_and_one_booking_for_another_projects_button(cal: Cal) -> None:
    jo = await cal.person()
    kim = await cal.person("kim", features=())  # no Book meetings in Outlook tick
    await seed(cal)
    app, specs, now = cal.world.app, [APP], cal.world.clock.now
    async with cal.factory() as db:
        # Not connected yet: no times, and Calendar's own words.
        first = await free_times(
            db, specs, app, cal.settings, jo.id, now, minutes=60, place_kind="their_office"
        )
        assert first is not None and (first.state, first.slots) == ("not_connected", ())
        # Kim may not book at all: Calendar's rule comes first, and Outlook is never asked.
        assert len(cal.fake.requests) == 0
        refused = await free_times(
            db, specs, app, cal.settings, kim.id, now, minutes=60, place_kind="online"
        )
        assert refused is not None and (refused.state, refused.words) == (
            "failed",
            NOT_ALLOWED_WORDS,
        )
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    async with cal.factory() as db:
        found = await free_times(
            db, specs, app, cal.settings, jo.id, now, minutes=60, place_kind="their_office"
        )
    assert found is not None and found.state == "connected" and len(found.slots) == 3
    slot = found.slots[0]
    assert slot.starts_at >= now and slot.ends_at - slot.starts_at == timedelta(hours=1)
    assert cal.fake.invites_sent == 0  # reading free times books nothing

    ask = BookAsk(
        send_key="strategy-action:0001",
        source_ref="strategy-action:0001",
        title="Sample Logistics Pty Ltd and Contour: Site walk",
        starts_at=slot.starts_at,
        ends_at=slot.ends_at,
        place_kind="their_office",
        place=ADDRESS,
        company_id=COMPANY,
        contact_id=PAT,
        deal_id=DEAL,
    )
    async with cal.factory() as db:
        no = await book(db, specs, app, cal.settings, kim.id, now, ask)
        assert no is not None and (no.booked, no.status, no.code) == (
            False,
            403,
            "booking_not_allowed",
        )
        made = await book(db, specs, app, cal.settings, jo.id, now, ask)
        assert made is not None and made.booked and made.when_label == slot.label
        again = await book(db, specs, app, cal.settings, jo.id, now, ask)  # a second click
        assert again is not None and (again.booked, again.booking_id) == (True, made.booking_id)
        mine = await upcoming(db, specs, jo.id, now, limit=10)
    assert cal.fake.invites_sent == 1  # booked once
    assert mine is not None and [row.id for row in mine] == [made.booking_id]
    assert (mine[0].company_id, mine[0].contact_id) == (COMPANY, PAT)
    assert GUEST not in repr((made, again, mine))


async def test_one_read_of_outlook_gives_a_free_time_to_each_of_several_meetings(cal: Cal) -> None:
    """PLAN-V41 T2-10: "Deals with no next meeting" asks for up to 5 at once. Left out, the hook
    gives the best 3, as before."""
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    cal.fake.add_event("All morning", START - timedelta(hours=1), START + timedelta(hours=3))
    app, specs, now = cal.world.app, [APP], cal.world.clock.now

    async def asked(most: int | None = None) -> FreeTimes:
        before = len(cal.fake.requests)
        async with cal.factory() as db:
            found = await free_times(
                db,
                specs,
                app,
                cal.settings,
                jo.id,
                now,
                minutes=60,
                place_kind="their_office",
                most=most,
            )
        assert len(cal.fake.requests) == before + 1  # one read, however many were asked for
        assert found is not None and found.state == "connected"
        return found

    five, three = await asked(5), await asked()
    assert [slot.label for slot in five.slots] == [
        "Thu 5 Nov, 10:00 am",
        "Thu 5 Nov, 2:00 pm",  # today is over, so four days have room: one of them has two
        "Fri 6 Nov, 10:00 am",
        "Mon 9 Nov, 10:00 am",
        "Tue 10 Nov, 2:00 pm",  # its morning is taken
    ]
    assert [slot.label for slot in three.slots] == [
        "Thu 5 Nov, 10:00 am",
        "Fri 6 Nov, 10:00 am",
        "Mon 9 Nov, 10:00 am",
    ]
    assert five.minutes == 60 and five.time_zone == "Australia/Melbourne"
    assert cal.fake.invites_sent == 0


@pytest.mark.parametrize("unsure", [False, True])
async def test_an_online_booking_from_another_project_gets_teams_and_books_once(
    cal: Cal, unsure: bool
) -> None:
    """PLAN-V41 T2-8: the Strategy meeting's "A head start" names no platform, so its online
    meeting gets Teams. That is filled in before the same-booking check, so a second click finds
    the first one, even when Outlook never answered it."""
    jo = await cal.person()
    await seed(cal)
    app, specs, now = cal.world.app, [APP], cal.world.clock.now
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    ask = BookAsk(
        send_key="strategy-action:0002",
        source_ref="strategy-action:0002",
        title="Sample Logistics Pty Ltd and Contour: Catch-up",
        starts_at=START,
        ends_at=END,
        place_kind="online",
        place=None,
        company_id=COMPANY,
        contact_id=PAT,
        deal_id=DEAL,
    )
    if unsure:
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
    async with cal.factory() as db:
        first = await book(db, specs, app, cal.settings, jo.id, now, ask)
        again = await book(db, specs, app, cal.settings, jo.id, now, ask)
    assert first is not None and again is not None
    assert (again.booked, again.booking_id) == (True, first.booking_id)
    [event] = cal.fake.live_events()
    assert (event.place, event.online) == ("Microsoft Teams", True) and cal.fake.invites_sent == 1
    assert cal.fake.count("POST /v1.0/me/events") == 1
    async with cal.signed_in() as browser:
        mine = (await browser.get(f"{BOOKINGS}/{first.booking_id}")).json()
    assert (mine["online_with"], mine["join_url"]) == ("teams", event.join_url)
    assert event.join_url and event.join_url not in repr((first, again))  # only the booker's


# --- When a person is busy (PLAN-V41 T3-5) -------------------------------------------------------


async def test_when_i_am_busy_says_only_when_and_whether_it_takes_travel(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    """Plan my day's question: the day's events as times alone. One that is free, cancelled or on
    another day isn't there, and one somewhere else says so."""
    jo = await cal.person()
    hour = timedelta(hours=1)
    day = START - timedelta(minutes=90)  # 8:30 am in Melbourne
    there = "Level 3, 1 Sample Street, Melbourne"
    cal.fake.add_event("Team catch-up", START - hour, START, place="Contour office")
    cal.fake.add_event("Northwind: a walk-through", START + hour, START + 2 * hour, place=there)
    cal.fake.add_event("Maybe lunch", START + 3 * hour, START + 4 * hour, show_as="free")
    cal.fake.add_event("Tomorrow's", START + timedelta(days=1), END + timedelta(days=1))
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    async with cal.factory() as db:
        found = await busy_times(
            db,
            [APP],
            cal.world.app,
            cal.settings,
            jo.id,
            cal.world.clock.now,
            begins=day,
            ends=day + 9 * hour,
        )
    assert found == BusyTimes(
        "connected",
        times=(
            BusyTime(START - hour, START),
            BusyTime(START + hour, START + 2 * hour, travel=True),
        ),
    )
    # There is no field for a title, a place or who is on it, and no log line tells one.
    assert {field.name for field in fields(BusyTime)} == {"starts_at", "ends_at", "travel"}
    assert "Northwind" not in caplog.text and "Team catch-up" not in caplog.text


async def test_a_calendar_that_cant_be_read_says_why_and_never_raises(cal: Cal) -> None:
    jo = await cal.person()
    lee = await cal.person("lee", features=("companies.call_logs",))  # may not use Calendar
    now = cal.world.clock.now

    async def asked(who: uuid.UUID) -> BusyTimes | None:
        async with cal.factory() as db:
            return await busy_times(
                db, [APP], cal.world.app, cal.settings, who, now, begins=START, ends=END
            )

    assert await asked(jo.id) == BusyTimes("not_connected", CONNECT_FIRST)
    assert await asked(lee.id) == BusyTimes("not_connected", NOT_ALLOWED_WORDS)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    assert await asked(jo.id) == BusyTimes("connected")  # a free calendar has no times
    cal.outlook.kept.drop(jo.id)
    cal.fake.fail("events", "500", "500", "500")  # a read is asked at most 3 times
    failed = await asked(jo.id)
    assert failed is not None and failed.state == "failed" and failed.words and not failed.times
    async with cal.factory() as db:  # with no project that books meetings, nobody tells
        nobody = await busy_times(
            db, [], cal.world.app, cal.settings, jo.id, now, begins=START, ends=END
        )
    assert nobody is None
