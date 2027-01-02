"""GET /companies/deals/no-next-meeting (PLAN-V41 T2-10), and the same number in the line at the top
of Calendar: my own open deals with nothing coming up, a free time for each from one read of the
made-up Outlook at most, and how a deal leaves the list as soon as its meeting is booked.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company, person and address is made up.
"""

import asyncio
import re
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from apps.companies import deals_no_meeting
from core.auth.models import User
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealContact,
    HubSpotDealStage,
    HubSpotMeetingRead,
    HubSpotOwner,
)
from core.hubspot.people import NO_NAME
from core.own_bookings import FAILED_WORDS
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.world import Cal, build_cal
from tests.companies.test_meeting_range_api import (
    DAY,
    HOUR,
    JO,
    LABS,
    LOGISTICS,
    NORTHWIND,
    NOW,
    SAM,
    TODAY_10AM,
    account,
    add,
    booking,
    meeting,
    titles,
)
from tests.companies.test_meeting_range_api import ask as ask_range
from tests.companies.test_today_tiles import counted
from tests.core.test_hubspot_activities import Waits, contour

pytestmark = pytest.mark.integration

LIST = "/api/v1/companies/deals/no-next-meeting"
MEETINGS, BOOK, DEALS = "companies.meetings", "calendar.book", "companies.deals"
ALL = (MEETINGS, BOOK, DEALS)
TODAY = date(2027, 1, 6)
ONE_DAY = timedelta(days=1)
GUEST = "jo.north@northwind.example"
EVENTS = "GET /v1.0/me/calendarView"
EMAIL = re.compile(r"[\w.+'-]+@[\w-]+(?:\.[\w-]+)+")


@pytest.fixture
async def cal(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    made.world.clock.now = NOW
    made.use(**MS_SETTINGS, meeting_forms_enabled=True)
    yield made
    await made.outlook.aclose()


async def a_copy(cal: Cal, *, read: bool = True) -> dict[str, User]:
    """Three companies, an open and a closed stage, and Jo and Sam with the Deals tick."""
    await add(
        cal,
        HubSpotCompany(hubspot_id=NORTHWIND, name="Northwind", source="api"),
        HubSpotCompany(hubspot_id=LOGISTICS, name="Sample Logistics", source="api"),
        HubSpotCompany(hubspot_id=LABS, name="Sample Labs", source="api"),
        HubSpotOwner(owner_id=JO, name="Jo Sample"),
        HubSpotOwner(owner_id=SAM, name="Sam Sample"),
        *(
            HubSpotDealStage(
                pipeline_id="sales", stage_id=key, pipeline="Sales", label=label, closed=closed
            )
            for key, label, closed in (
                ("qualified", "Qualified Deal", False),
                ("won", "Ordered - Contract Signed", True),
            )
        ),
    )
    if read:
        done = HubSpotMeetingRead(kind="full", state="done", started_at=NOW, finished_at=NOW)
        await add(cal, done)
    return {
        "jo": await account(cal, "jo", JO, features=ALL),
        "sam": await account(cal, "sam", SAM, features=ALL),
    }


def a_deal(deal_id: str, company_id: str = NORTHWIND, **changes: Any) -> HubSpotDeal:
    values: dict[str, Any] = {
        "hubspot_deal_id": deal_id,
        "hubspot_company_id": company_id,
        "name": f"Fit-out {deal_id}",
        "pipeline_id": "sales",
        "stage_id": "qualified",
        "stage": "Qualified Deal",
        "owner_id": JO,
        "source": "api",
    }
    return HubSpotDeal(**(values | changes))


async def ask(cal: Cal, login: str = "jo", *, connect: bool = False) -> dict[str, Any]:
    async with cal.signed_in(login) as browser:
        if connect:
            await cal.connect(browser)
        answer = await browser.get(LIST)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def ids(page: dict[str, Any]) -> list[str]:
    return [item["deal_id"] for item in page["items"]]


# --- The list, and a free time for each ----------------------------------------------------------


async def test_my_deals_with_nothing_coming_up_each_with_its_own_free_time(cal: Cal) -> None:
    await a_copy(cal)
    await add(
        cal,
        HubSpotContact(
            hubspot_id="301", hubspot_company_id=NORTHWIND, name="Jo North", email=GUEST
        ),
        HubSpotContact(hubspot_id="302", hubspot_company_id=NORTHWIND, name="Sam North"),
        HubSpotContact(hubspot_id="303", hubspot_company_id=LABS, name=NO_NAME),
        *(a_deal(str(n), close_date=TODAY + n * ONE_DAY) for n in range(3, 7)),
        a_deal("1", close_date=TODAY + ONE_DAY, amount_aud=Decimal("250000.00")),
        a_deal("2", LABS, close_date=TODAY + 2 * ONE_DAY),
        a_deal("7", close_date=TODAY - ONE_DAY),
        # Not mine, or not open.
        a_deal("8", LOGISTICS, owner_id=SAM),
        a_deal("9", LOGISTICS, stage_id="won", stage="Ordered - Contract Signed"),
        a_deal("10", LOGISTICS, stage_id="unknown", stage="Not in our copy"),
    )
    await add(
        cal,
        HubSpotDealContact(hubspot_deal_id="1", hubspot_contact_id="301"),
        # Someone from another company is no reason to doubt who it is.
        HubSpotDealContact(hubspot_deal_id="1", hubspot_contact_id="303"),
        HubSpotDealContact(hubspot_deal_id="2", hubspot_contact_id="303"),
        # Two people of its company: code never picks.
        HubSpotDealContact(hubspot_deal_id="3", hubspot_contact_id="301"),
        HubSpotDealContact(hubspot_deal_id="3", hubspot_contact_id="302"),
    )
    cal.fake.add_event(
        "Away all Friday", TODAY_10AM + 2 * DAY - HOUR, TODAY_10AM + 2 * DAY + 8 * HOUR
    )
    before = cal.fake.count(EVENTS)
    page = await ask(cal, connect=True)
    assert cal.fake.count(EVENTS) == before + 1  # one read of Outlook, for all five
    assert (page["state"], page["sentence"], page["days_ahead"]) == ("ready", None, 60)
    assert page["total"] == 7 and ids(page) == ["1", "2", "3", "4", "5"]  # the soonest close first
    assert page["items"][0] == {
        "deal_id": "1",
        "name": "Fit-out 1",
        "company_key": NORTHWIND,
        "company_name": "Northwind",
        "stage": "Qualified Deal",
        "amount_aud": "250000.00",
        "close_date": "2027-01-07",
        "contact_id": "301",
        "contact_name": "Jo North",
        "time": {
            "starts_at": "2027-01-05T23:00:00Z",
            "ends_at": "2027-01-06T00:00:00Z",
            "label": "Wed 6 Jan, 10:00 am",
        },
    }
    assert [(item["contact_id"], item["contact_name"]) for item in page["items"]] == [
        ("301", "Jo North"),
        ("303", None),  # HubSpot has no name for them
        (None, None),
        (None, None),
        (None, None),
    ]
    # Each its own, in the order of the list: a day with no room is skipped.
    assert [item["time"]["label"] for item in page["items"]] == [
        "Wed 6 Jan, 10:00 am",
        "Wed 6 Jan, 2:00 pm",
        "Thu 7 Jan, 10:00 am",
        "Mon 11 Jan, 10:00 am",
        "Tue 12 Jan, 10:00 am",
    ]
    assert page["times"] == {
        "state": "connected",
        "sentence": None,
        "time_zone": "Australia/Melbourne",
        "minutes": cal.settings.calendar_meeting_minutes,
    }
    assert not EMAIL.search(str(page))
    assert cal.fake.invites_sent == 0


async def test_a_nearly_full_week_gives_times_to_the_first_deals_only(cal: Cal) -> None:
    await a_copy(cal)
    await add(cal, *(a_deal(str(n), close_date=TODAY + n * ONE_DAY) for n in range(1, 4)))
    cal.fake.add_event("Today until 3", NOW, TODAY_10AM + 5 * HOUR)
    cal.fake.add_event("The rest of the week", TODAY_10AM + 8 * HOUR, TODAY_10AM + 7 * DAY)
    page = await ask(cal, connect=True)
    assert [item["time"] and item["time"]["label"] for item in page["items"]] == [
        "Wed 6 Jan, 3:30 pm",
        None,
        None,
    ]
    assert page["times"]["state"] == "connected"
    assert page["times"]["sentence"] == deals_no_meeting.NO_ROOM


# --- It leaves the list as soon as its meeting is booked -----------------------------------------


async def test_a_deal_leaves_the_list_as_soon_as_its_meeting_is_booked_here(cal: Cal) -> None:
    """Booked with the form, as Book on the list opens it. The top line's number goes down too."""
    await a_copy(cal)
    await add(
        cal,
        HubSpotContact(
            hubspot_id="301", hubspot_company_id=NORTHWIND, name="Jo North", email=GUEST
        ),
        a_deal("1", close_date=TODAY + ONE_DAY),
        a_deal("2", LABS),
        HubSpotDealContact(hubspot_deal_id="1", hubspot_contact_id="301"),
    )
    hubspot = contour()
    cal.world.app.state.hubspot_provider = lambda: hubspot
    cal.world.app.state.calendar_pause = Waits()
    first = await ask(cal, connect=True)
    assert ids(first) == ["1", "2"]
    assert (await ask_range(cal))["top"]["deals_no_meeting"] == 2
    deal = first["items"][0]
    async with cal.signed_in() as browser:
        made = await browser.post(
            "/api/v1/calendar/bookings",
            json={
                "send_key": "card-key-0001",
                "source": "calendar",
                "title": "Northwind and Contour",
                "starts_at": deal["time"]["starts_at"],
                "ends_at": deal["time"]["ends_at"],
                "place_kind": "their_office",
                "place": "1 Sample Street, Melbourne",
                "company_id": deal["company_key"],
                "contact_id": deal["contact_id"],
                "deal_id": deal["deal_id"],
            },
        )
        assert made.status_code == 201, made.text
    after = await ask(cal)
    assert (after["total"], ids(after)) == (1, ["2"])
    # Its time is taken now, so the next deal gets another one.
    assert after["items"][0]["time"]["label"] == "Wed 6 Jan, 2:00 pm"
    assert (await ask_range(cal))["top"]["deals_no_meeting"] == 1


async def test_a_deal_leaves_the_list_when_hubspots_copy_has_its_meeting(cal: Cal) -> None:
    """Whoever at Contour it is with. One meeting takes all of the company's deals off."""
    await a_copy(cal)
    await add(cal, a_deal("1"), a_deal("2"), a_deal("3", LABS))
    for passed in (
        meeting("51", NOW - HOUR, title="Under way"),
        meeting("52", TODAY_10AM, title="Cancelled", outcome="CANCELED"),
    ):
        await add(cal, passed)
        assert ids(await ask(cal)) == ["1", "2", "3"]
    await add(cal, meeting("53", TODAY_10AM + 50 * DAY, title="Sam's", owner_id=SAM))
    page = await ask(cal)
    assert (page["total"], ids(page)) == (1, ["3"])


async def test_a_booking_by_anyone_and_however_far_ahead_counts(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(
        cal,
        a_deal("1"),
        a_deal("2", LOGISTICS),
        a_deal("3", LABS),
        a_deal("4", LABS, next_activity_at=datetime(2027, 1, 5, 13, 30, tzinfo=UTC)),
        a_deal("5", LABS, next_activity_at=datetime(2027, 1, 5, 12, 30, tzinfo=UTC)),
        # Sam's, in July: past what our copy of HubSpot holds.
        booking(people["sam"], TODAY_10AM + 200 * DAY),
        # Jo booked it for the deal, and named no company.
        booking(
            people["jo"],
            TODAY_10AM,
            hubspot_company_id=None,
            company_name=None,
            hubspot_deal_id="2",
        ),
        booking(people["jo"], TODAY_10AM, hubspot_company_id=LABS, status="cancelled"),
        booking(people["jo"], TODAY_10AM, hubspot_company_id=LABS, status="failed"),
    )
    # Deal 4's next activity is today in Melbourne (0:30 am), and deal 5's was yesterday.
    assert ids(await ask(cal)) == ["3", "5"]


# --- Without Outlook, or without the tick to book ------------------------------------------------


@pytest.mark.parametrize(
    ("connect", "failures", "state", "says"),
    [
        (False, {}, "not_connected", "Connect your Outlook calendar first."),
        (
            True,
            {"events": ["401"] * 9, "refresh": ["refused"]},
            "reconnect",
            "Connect your Outlook",
        ),
        (True, {"events": ["500"] * 9}, "failed", "Outlook"),
    ],
    ids=["not connected", "connect again", "no answer"],
)
async def test_without_outlook_the_deals_still_come_and_it_says_why(
    cal: Cal, connect: bool, failures: dict[str, list[str]], state: str, says: str
) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"), a_deal("2", LABS))
    for what, how in failures.items():
        cal.fake.fail(what, *how)
    page = await ask(cal, connect=connect)
    assert (page["state"], page["total"], ids(page)) == ("ready", 2, ["1", "2"])
    assert [item["time"] for item in page["items"]] == [None, None]
    assert page["times"]["state"] == state and says in page["times"]["sentence"]


async def test_with_calendar_not_set_up_the_deals_still_come(cal: Cal) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"))
    cal.use(meeting_forms_enabled=True)  # no Microsoft app in the settings
    cal.world.app.state.outlook = None
    page = await ask(cal)
    assert ids(page) == ["1"] and page["items"][0]["time"] is None
    assert page["times"]["state"] == "off" and page["times"]["sentence"]


async def test_someone_who_may_not_book_sees_the_deals_and_outlook_isnt_asked(cal: Cal) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"), a_deal("2", LABS, owner_id=SAM))
    await account(cal, "lee", JO, features=(MEETINGS, DEALS))
    await account(cal, "kim", SAM, role="viewer", features=ALL)
    asked = len(cal.fake.requests)
    for login, deal_id, words in (
        ("lee", "1", deals_no_meeting.NO_TICK),
        ("kim", "2", deals_no_meeting.VIEWER),
    ):
        page = await ask(cal, login)
        assert ids(page) == [deal_id] and page["items"][0]["time"] is None
        assert (page["times"]["state"], page["times"]["sentence"]) == ("no_access", words)
    assert len(cal.fake.requests) == asked


async def test_a_slow_outlook_gives_up_and_the_deals_come(
    cal: Cal, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"))
    monkeypatch.setattr(deals_no_meeting, "OUTLOOK_SECONDS", 0.05)

    async def slow(*args: Any) -> Any:
        await asyncio.sleep(60)

    async with cal.signed_in() as browser:
        await cal.connect(browser)
        monkeypatch.setattr(cal.outlook.client, "events", slow)
        page = (await browser.get(LIST)).json()
    assert ids(page) == ["1"]
    assert (page["times"]["state"], page["times"]["sentence"]) == ("failed", FAILED_WORDS)
    assert "deal_times_unread" in caplog.messages


async def test_an_empty_list_never_asks_outlook(cal: Cal) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"), meeting("51", TODAY_10AM))
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        asked = len(cal.fake.requests)
        page = (await browser.get(LIST)).json()
    assert page == {
        "state": "ready",
        "sentence": None,
        "days_ahead": 60,
        "total": 0,
        "items": [],
        "times": None,
    }
    assert len(cal.fake.requests) == asked


# --- Who may ask, and when there is no list ------------------------------------------------------


async def test_who_may_ask(cal: Cal) -> None:
    await a_copy(cal)
    await account(cal, "lee", JO, features=(MEETINGS, BOOK))
    async with cal.world.browser() as browser:
        assert (await browser.get(LIST)).status_code == 401
    async with cal.signed_in("lee") as browser:
        refused = await browser.get(LIST)
        assert refused.status_code == 403 and refused.json()["code"] == "feature_not_allowed"
        assert refused.headers["content-type"].startswith("application/problem+json")


async def test_with_no_deals_of_my_own_it_says_why(cal: Cal) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"))
    await account(cal, "lee", None, features=ALL)
    kim = await account(cal, "kim", None, features=ALL)
    async with cal.factory() as db:
        await db.execute(update(User).where(User.id == kim.id).values(no_hubspot_user=True))
        await db.commit()
    for login, state, words in (
        ("lee", "not_linked", "Admin, People"),
        ("kim", "no_hubspot_user", "no HubSpot user"),
    ):
        page = await ask(cal, login)
        assert (page["state"], page["total"], page["items"]) == (state, 0, [])
        assert words in page["sentence"] and page["times"] is None
        assert (await ask_range(cal, login))["top"]["deals_no_meeting"] is None
    cal.use(**MS_SETTINGS, meeting_forms_enabled=True, auth_required=False)
    async with cal.world.browser() as browser:
        page = (await browser.get(LIST)).json()
        assert (page["state"], page["items"]) == ("signed_out", []) and page["sentence"]
    assert cal.fake.requests == []


async def test_before_hubspots_meetings_are_read_nobody_can_tell(cal: Cal) -> None:
    await a_copy(cal, read=False)
    await add(cal, a_deal("1"))
    page = await ask(cal)
    assert (page["state"], page["total"], page["items"]) == ("waiting", 0, [])
    assert page["sentence"].endswith(deals_no_meeting.CANT_TELL) and page["times"] is None
    assert (await ask_range(cal))["top"]["deals_no_meeting"] is None


# --- The line at the top -------------------------------------------------------------------------


async def test_the_top_line_has_the_same_number_for_people_with_the_deals_tick(cal: Cal) -> None:
    await a_copy(cal)
    await add(
        cal,
        *(a_deal(str(n)) for n in range(1, 8)),
        a_deal("8", LABS, owner_id=SAM),
        a_deal("9", LOGISTICS),
        meeting("51", TODAY_10AM, title="Today's", hubspot_company_id=LOGISTICS),
    )
    await account(cal, "lee", JO, features=(MEETINGS, BOOK))
    total = (await ask(cal))["total"]
    assert total == 7
    for days in ({}, {"start": "2026-11-02", "days": 1}, {"who": "all"}):
        assert (await ask_range(cal, **days))["top"]["deals_no_meeting"] == total
    assert (await ask_range(cal, "sam"))["top"]["deals_no_meeting"] == 1
    # Without the tick the line has its four facts, and the page is as it was.
    page = await ask_range(cal, "lee")
    assert page["top"]["deals_no_meeting"] is None and titles(page) == ["Today's"]
    assert cal.fake.requests == []  # the top line never asks Outlook


async def test_the_number_of_queries_doesnt_grow_with_the_number_of_deals(
    cal: Cal, engine: AsyncEngine
) -> None:
    await a_copy(cal)
    await add(cal, a_deal("1"))
    await ask(cal)  # the first look also keeps the session's own time
    few, first = await counted(engine, lambda: ask(cal))
    await add(cal, *(a_deal(str(n), LABS) for n in range(2, 40)))
    many, all_of_them = await counted(engine, lambda: ask(cal))
    assert (first["total"], all_of_them["total"]) == (1, 39)
    assert many == few
