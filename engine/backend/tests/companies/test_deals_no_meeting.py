"""Which of my open deals have no next meeting, and in which order (PLAN-V41 T2-10), as pure code:
made-up deals, and meetings joined with no database.
"""

from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any

import pytest

from apps.companies.deals.store import OpenDeal
from apps.companies.deals_no_meeting import with_no_next_meeting
from apps.companies.meeting_range import ClientMeeting, join
from core.booked_meetings import BookingRow
from core.hubspot.meetings import Meeting
from tests.companies.test_meeting_range import LABS, NORTHWIND, PEOPLE, booking, form, hub

TODAY = date(2027, 1, 6)
ONE_DAY = timedelta(days=1)


def a_deal(number: int = 1, company_id: str = NORTHWIND, **changes: Any) -> OpenDeal:
    values: dict[str, Any] = {
        "id": str(number),
        "name": f"Fit-out {number}",
        "company_id": company_id,
        "company_name": "Northwind" if company_id == NORTHWIND else "Sample Labs",
        "stage": "Qualified",
        "amount_aud": None,
        "close_date": None,
        "next_activity": None,
    }
    return OpenDeal(**(values | changes))


def joined(*said: Meeting | BookingRow) -> list[ClientMeeting]:
    """The meetings ahead, as the range read joins them."""
    return join(
        [one for one in said if isinstance(one, Meeting)],
        [one for one in said if isinstance(one, BookingRow)],
        [],
        PEOPLE,
    )


# Two deals with Northwind (1 and 2), and one with Sample Labs (3).
DEALS = [a_deal(1), a_deal(2), a_deal(3, LABS)]
CANCELLED = hub(outcome="CANCELED")
IN_BOTH = [hub(company_id=LABS), booking(hubspot_meeting_id="9101")]


@pytest.mark.parametrize(
    ("ahead", "left"),
    [
        ([], ["1", "2", "3"]),
        # One meeting with a company takes all its deals off: a meeting doesn't name its deal.
        ([hub()], ["3"]),
        ([booking()], ["3"]),
        ([hub(company_id=LABS)], ["1", "2"]),
        # Cancelled, in either place, is no meeting. The one that took its place is.
        ([CANCELLED], ["1", "2", "3"]),
        ([booking(what="cancelled")], ["1", "2", "3"]),
        ([CANCELLED, hub(2)], ["3"]),
        # Booked here for the deal itself, whatever company the booking names.
        ([booking(deal_id="3")], []),
        ([booking(deal_id="3", company_id=None)], ["1", "2"]),
        ([booking(deal_id="3", company_id=None, what="cancelled")], ["1", "2", "3"]),
        # HubSpot has our booking's meeting under another company: both have a meeting.
        (IN_BOTH, []),
        # A meeting with no company is nobody's here.
        ([hub(company_id=None)], ["1", "2", "3"]),
    ],
    ids=[
        "nothing ahead",
        "in HubSpot's copy",
        "booked here",
        "another company's",
        "cancelled in HubSpot",
        "cancelled here",
        "cancelled, and booked again",
        "booked for the deal",
        "booked for the deal alone",
        "the deal's own, cancelled",
        "under another company in HubSpot",
        "no company",
    ],
)
def test_a_meeting_ahead_takes_the_companys_deals_off(
    ahead: Sequence[Meeting | BookingRow], left: list[str]
) -> None:
    found = with_no_next_meeting(DEALS, joined(*ahead), TODAY)
    assert [deal.id for deal in found] == left


def test_my_own_typed_pre_read_is_a_meeting_ahead_too() -> None:
    """Calendar shows it as the next meeting, so the list can't say that there is none."""
    typed = join([], [], [form(company_key=LABS)], PEOPLE)
    assert [deal.id for deal in with_no_next_meeting(DEALS, typed, TODAY)] == ["1", "2"]


@pytest.mark.parametrize(
    ("next_activity", "listed"),
    [(None, True), (TODAY - ONE_DAY, True), (TODAY, False), (TODAY + 90 * ONE_DAY, False)],
    ids=["none", "yesterday", "today", "in three months"],
)
def test_hubspots_next_activity_takes_a_deal_off(next_activity: date | None, listed: bool) -> None:
    """The same rule as the Admin score: today still counts, and a day that passed doesn't. It is
    the deal's own, so the company's other deal stays."""
    deals = [a_deal(1, next_activity=next_activity), a_deal(2)]
    found = [deal.id for deal in with_no_next_meeting(deals, [], TODAY)]
    assert found == (["1", "2"] if listed else ["2"])


def test_the_soonest_close_date_comes_first() -> None:
    """Then the dates that have passed, the newest first, and then the deals with none."""
    deals = [
        a_deal(1, name="No date, b"),
        a_deal(2, name="no date, A"),
        a_deal(3, close_date=TODAY - 200 * ONE_DAY),
        a_deal(4, close_date=TODAY - ONE_DAY),
        a_deal(5, close_date=TODAY + 30 * ONE_DAY, name="Zebra"),
        a_deal(6, close_date=TODAY + 30 * ONE_DAY, name="Apple"),
        a_deal(7, close_date=TODAY),
        a_deal(9, name="No date, b"),
    ]
    found = with_no_next_meeting(deals, [], TODAY)
    assert [deal.id for deal in found] == ["7", "6", "5", "4", "3", "2", "1", "9"]
