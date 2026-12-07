"""What the review of Calendar found (PLAN-V35 T6-10), each with the case that showed it: a
morning time from the card's time box, a send key used again with other details, a note's
meeting booked on another device, a follow-up after a move HubSpot didn't take, a follow-up
task from someone with no HubSpot user, a contact from another company, a booking HubSpot can
never take, a second send that looks before it posts, and a sign-in nobody finished.

Every company, person and address here is made up.
"""

from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from tests.calendar.test_bookings_api import DRAFT, PAT, at, seed
from tests.calendar.world import Cal

pytestmark = pytest.mark.integration

TUESDAY = "2026-11-10"  # the day the card's date box sends, in the person's own zone


# --- 1. The card's time box is the exact clock time ---------------------------------------------


async def drafted(browser: httpx.AsyncClient, **body: Any) -> dict[str, Any]:
    answer = await browser.post(DRAFT, json={"contact_id": PAT, **body})
    assert answer.status_code == 200, answer.text
    card: dict[str, Any] = answer.json()
    return card


@pytest.mark.parametrize(
    ("box", "label", "utc"),
    [
        ("06:30", "Tue 10 Nov, 6:30 am", datetime(2026, 11, 9, 19, 30, tzinfo=UTC)),
        ("01:15", "Tue 10 Nov, 1:15 am", datetime(2026, 11, 9, 14, 15, tzinfo=UTC)),
        ("00:00", "Tue 10 Nov, 12:00 am", datetime(2026, 11, 9, 13, 0, tzinfo=UTC)),
        ("12:00", "Tue 10 Nov, 12:00 pm", datetime(2026, 11, 10, 1, 0, tzinfo=UTC)),
        ("12:30", "Tue 10 Nov, 12:30 pm", datetime(2026, 11, 10, 1, 30, tzinfo=UTC)),
        ("13:05", "Tue 10 Nov, 1:05 pm", datetime(2026, 11, 10, 2, 5, tzinfo=UTC)),
        ("23:59", "Tue 10 Nov, 11:59 pm", datetime(2026, 11, 10, 12, 59, tzinfo=UTC)),
    ],
)
async def test_a_time_from_the_cards_time_box_books_at_that_time(
    cal: Cal, box: str, label: str, utc: datetime
) -> None:
    """The time box sends a zero-padded 24-hour HH:MM. 06:30 is 6:30 in the morning: it was
    read as spoken words before, where "6:30" is 6:30 pm, so the meeting was 12 hours late."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = await drafted(browser, day=TUESDAY, time=box)
    assert card["problems"] == [] and card["ready"] is True
    assert (card["when_label"], at(card["starts_at"])) == (label, utc)


async def test_a_time_as_said_is_still_read_as_people_say_it(cal: Cal) -> None:
    """Spoken or typed words keep their reading: "at 6" is 6 pm, "8" is 8 am, "6:30" is the
    evening, and am or pm always wins."""
    await cal.person()
    await seed(cal)
    said = {
        "at 6": "Tue 10 Nov, 6:00 pm",
        "8": "Tue 10 Nov, 8:00 am",
        "6:30": "Tue 10 Nov, 6:30 pm",
        "6:30 am": "Tue 10 Nov, 6:30 am",
        "2": "Tue 10 Nov, 2:00 pm",
    }
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for words, label in said.items():
            card = await drafted(browser, day=TUESDAY, time=words)
            assert card["when_label"] == label, words
        # A move keeps the booking's own day when only the box's time changes: covered by the
        # same reader, so one unreadable time is still never guessed.
        bad = await drafted(browser, day=TUESDAY, time="25:00")
        assert [problem["code"] for problem in bad["problems"]] == ["time_unreadable"]
