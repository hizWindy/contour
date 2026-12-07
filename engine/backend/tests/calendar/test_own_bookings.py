"""What Calendar tells the Assistant through core's hook (PLAN-V35 T6-4): whether a person can
book now, and their own upcoming bookings. Both read Calendar's own tables: Outlook is never
asked, and the guest's email is never told.

Every company, person and address here is made up.
"""

from dataclasses import fields
from datetime import timedelta

import pytest
from sqlalchemy import update

from apps.calendar.app import APP
from apps.calendar.connect import CONNECT_FIRST, OFF_WORDS, RECONNECT_WORDS
from apps.calendar.own_bookings import DESK
from apps.calendar.tables import Connection
from core.hubspot.models import HubSpotCompany, HubSpotContact
from core.own_bookings import CanBook, OwnBooking, can_book, upcoming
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
from tests.core.test_hubspot_activities import COMPANY, OTHER_COMPANY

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
