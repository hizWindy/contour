"""The bookings another project reads through the core's `bookings` hook (PLAN-V41 T2-1): by person
and days, by HubSpot meeting and by pre-read, and only the ones Outlook has confirmed.

Every company and person here is made up.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from apps.calendar.app import APP
from apps.calendar.tables import Booking
from core.booked_meetings import BookingRow, BookingsAsk, read_bookings
from tests.calendar.world import Cal

pytestmark = pytest.mark.integration

MONDAY = datetime(2027, 1, 3, 13, 0, tzinfo=UTC)  # midnight in Melbourne
WEEK = (MONDAY, MONDAY + timedelta(days=7))
HOUR, DAY = timedelta(hours=1), timedelta(days=1)


def a_booking(
    user_id: uuid.UUID | None, title: str, starts_at: datetime, **changes: Any
) -> Booking:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "user_id": user_id,
        "source": "calendar",
        "send_key": uuid.uuid4().hex,
        "status": "booked",
        "title": title,
        "starts_at": starts_at,
        "ends_at": starts_at + HOUR,
        "time_zone": "Australia/Melbourne",
        "place_kind": "online",
    }
    return Booking(**(values | changes))


async def asked(cal: Cal, **ask: Any) -> list[str]:
    async with cal.factory() as session:
        rows = await read_bookings(session, [APP], BookingsAsk(**ask))
    assert [row.starts_at for row in rows] == sorted(row.starts_at for row in rows)
    return [row.title for row in rows]


async def test_bookings_by_person_and_days_and_by_what_they_are_joined_to(cal: Cal) -> None:
    jo, sam = (await cal.person()).id, (await cal.person("sam")).id
    form_id = uuid.uuid4()
    async with cal.factory() as session:
        session.add_all(
            [
                a_booking(jo, "First minute", WEEK[0]),
                a_booking(jo, "The minute before", WEEK[0] - timedelta(minutes=1)),
                a_booking(jo, "The week after", WEEK[1], hubspot_meeting_id="9101"),
                a_booking(sam, "Sam's", MONDAY + DAY, meeting_form_id=form_id),
                a_booking(None, "Someone who left", MONDAY + 2 * DAY),
                a_booking(jo, "Moved", MONDAY + 3 * DAY, status="moved"),
                a_booking(jo, "Cancelled", MONDAY + 4 * DAY, status="cancelled"),
                # Not meetings yet, or never.
                a_booking(jo, "On its way", MONDAY + DAY, status="sending"),
                a_booking(jo, "Refused", MONDAY + DAY, status="failed", hubspot_meeting_id="9102"),
            ]
        )
        await session.commit()
    mine = ["First minute", "Moved", "Cancelled"]
    everyones = ["First minute", "Sam's", "Someone who left", "Moved", "Cancelled"]
    assert await asked(cal, windows=[WEEK], user_ids=[jo]) == mine
    assert await asked(cal, windows=[WEEK]) == everyones
    assert await asked(cal, windows=[WEEK], user_ids=[]) == []  # nobody's is never everyone's
    two = [(WEEK[0] - DAY, WEEK[0]), (WEEK[1], WEEK[1] + DAY)]
    assert await asked(cal, windows=two, user_ids=[jo]) == ["The minute before", "The week after"]
    # Of a HubSpot meeting or a pre-read: whoever booked it, and whenever it starts. Each once.
    assert await asked(cal, meeting_ids=["9101", "9102", "9999"]) == ["The week after"]
    assert await asked(cal, form_ids=[form_id, uuid.uuid4()]) == ["Sam's"]
    joined = {"windows": [WEEK], "user_ids": [jo], "meeting_ids": ["9101"], "form_ids": [form_id]}
    assert await asked(cal, **joined) == [
        "First minute",
        "Sam's",
        "Moved",
        "Cancelled",
        "The week after",
    ]


async def test_a_booking_as_another_project_reads_it(cal: Cal) -> None:
    jo = await cal.person()
    link = "https://zoom.us/j/1234567890"
    row = a_booking(
        jo.id,
        "Northwind and Contour",
        MONDAY,
        status="moved",
        place="Zoom",
        online_with="zoom",
        join_url=link,
        about="The lease ends in June.",
        hubspot_company_id="101",
        company_name="Northwind",
        hubspot_contact_id="301",
        contact_name="Priya Sample",
        hubspot_deal_id="501",
        hubspot_meeting_id="9101",
        hubspot_state="done",
        follow_up="asked",
    )
    async with cal.factory() as session:
        session.add(row)
        await session.commit()
        [read] = await read_bookings(session, [APP], BookingsAsk(meeting_ids=["9101"]))
    assert read == BookingRow(
        id=row.id,
        user_id=jo.id,
        what="moved",
        title="Northwind and Contour",
        starts_at=MONDAY,
        ends_at=MONDAY + HOUR,
        place_kind="online",
        place="Zoom",
        online_with="zoom",
        company_id="101",
        company_name="Northwind",
        contact_id="301",
        contact_name="Priya Sample",
        deal_id="501",
        hubspot_meeting_id="9101",
        hubspot_done=True,
        form_id=None,
        follow_up="asked",
        about="The lease ends in June.",
        join_url=link,
    )
