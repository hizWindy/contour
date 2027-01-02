"""GET /companies/meetings/range (PLAN-V41 T2-1): client meetings for any days from real rows, each
once, with its step; whose they are; the line at the top; and what nobody may see.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company and person here is made up.
"""

import re
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from apps.calendar.tables import Booking, Connection
from apps.companies import api_meetings, meeting_booked
from apps.companies.tables import CallNote, MeetingForm
from core.auth import admin
from core.auth.models import User
from core.config import Settings
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotContact,
    HubSpotMeeting,
    HubSpotMeetingRead,
    HubSpotOwner,
    HubSpotOwnerTeam,
)
from core.hubspot.people import NO_NAME
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.world import Cal, build_cal
from tests.companies.test_today_tiles import counted
from tests.core.auth_world import FAST, GOOD

pytestmark = pytest.mark.integration

RANGE = "/api/v1/companies/meetings/range"
MEETINGS, BOOK = "companies.meetings", "calendar.book"
NOW = datetime(2027, 1, 5, 21, 30, tzinfo=UTC)  # Wednesday 6 Jan, 8:30 am in Melbourne
HOUR, DAY = timedelta(hours=1), timedelta(days=1)
MONDAY = datetime(2027, 1, 3, 13, 0, tzinfo=UTC)  # this week's Monday, midnight in Melbourne
TODAY_10AM = datetime(2027, 1, 5, 23, 0, tzinfo=UTC)
NORTHWIND, LOGISTICS, LABS = "101", "102", "103"
JO, SAM, PRIYA = "901", "902", "903"  # their HubSpot owners
LINK = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_sample"
OTHER_LINK = "https://webex.sample.example/meet/jo"  # a service that isn't one of the three
EMAIL = re.compile(r"[\w.+'-]+@[\w-]+(?:\.[\w-]+)+")
LONG_NUMBER = re.compile(r"\d[\d\s().-]{6,}\d")
NOT_A_NUMBER = re.compile(
    r'"(?:id|key|[a-z_]*_id|[a-z_]*_at|start|held_from|held_to|week_start)":"[^"]*"'
)


@pytest.fixture
async def cal(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    made.world.clock.now = NOW
    made.use(**MS_SETTINGS, meeting_forms_enabled=True, call_notes_enabled=True)
    yield made
    await made.outlook.aclose()


async def add(cal: Cal, *rows: object) -> None:
    async with cal.factory() as db:
        db.add_all(rows)
        await db.commit()


async def account(
    cal: Cal, login: str, owner: str | None, *, role: str = "staff", features: tuple[str, ...] = ()
) -> User:
    ticks = features or (MEETINGS, BOOK)
    async with cal.factory() as db:
        return await admin.create_person(
            db,
            email=f"{login}@contour.example",
            username=f"{login}.sample",
            name=f"{login.title()} Sample",
            role=role,
            password=GOOD,
            now=NOW,
            apps=sorted({tick.split(".")[0] for tick in ticks}),
            features=list(ticks),
            hasher=FAST,
            hubspot_owner_id=owner,
        )


async def a_copy(cal: Cal, *, read: bool = True) -> dict[str, User]:
    """Three companies, and Jo and Sam in one HubSpot team, with Priya in another."""
    await add(
        cal,
        HubSpotCompany(hubspot_id=NORTHWIND, name="Northwind", source="api"),
        HubSpotCompany(hubspot_id=LOGISTICS, name="Sample Logistics", source="api"),
        HubSpotCompany(hubspot_id=LABS, name="Sample Labs", source="api"),
        HubSpotOwner(owner_id=JO, name="Jo Sample"),
        HubSpotOwner(owner_id=SAM, name="Sam Sample"),
        HubSpotOwner(owner_id=PRIYA, name="Priya Sample"),
        HubSpotOwnerTeam(owner_id=JO, team_id="1", team_name="BD"),
        HubSpotOwnerTeam(owner_id=SAM, team_id="1", team_name="BD"),
        HubSpotOwnerTeam(owner_id=PRIYA, team_id="2", team_name="Delivery"),
    )
    if read:
        done = HubSpotMeetingRead(kind="full", state="done", started_at=NOW, finished_at=NOW)
        await add(cal, done)
    return {
        "jo": await account(cal, "jo", JO),
        "sam": await account(cal, "sam", SAM),
        "priya": await account(cal, "priya", PRIYA),
    }


def meeting(hubspot_id: str, starts_at: datetime, **changes: Any) -> HubSpotMeeting:
    values: dict[str, Any] = {
        "hubspot_id": hubspot_id,
        "hubspot_company_id": NORTHWIND,
        "owner_id": JO,
        "title": f"Meeting {hubspot_id}",
        "starts_at": starts_at,
        "ends_at": starts_at + HOUR,
        "where": "in_person",
        "location": "1 Sample Street, Melbourne",
        "outcome": "SCHEDULED",
    }
    return HubSpotMeeting(**(values | changes))


def booking(user: User | None, starts_at: datetime, **changes: Any) -> Booking:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "user_id": user.id if user is not None else None,
        "source": "calendar",
        "send_key": uuid.uuid4().hex,
        "status": "booked",
        "title": "Northwind and Contour",
        "starts_at": starts_at,
        "ends_at": starts_at + HOUR,
        "time_zone": "Australia/Melbourne",
        "place_kind": "their_office",
        "place": "1 Sample Street, Melbourne",
        "hubspot_company_id": NORTHWIND,
        "company_name": "Northwind",
    }
    return Booking(**(values | changes))


def pre_read(starts_at: datetime, *, by: User | None = None, **changes: Any) -> MeetingForm:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "company_key": NORTHWIND,
        "company_name": "Northwind",
        "title": "Typed by hand",
        "starts_at": starts_at,
        "status": "draft",
        "made_by": by.id if by is not None else None,
    }
    return MeetingForm(**(values | changes))


def note(meeting_id: str, user: User, status: str = "logged") -> CallNote:
    return CallNote(
        made_by=user.id,
        company_key=NORTHWIND,
        company_name="Northwind",
        text="They liked the plan.",
        source="transcript",
        called_at=NOW - DAY,
        status=status,
        meeting_id=meeting_id,
    )


async def ask(cal: Cal, login: str = "jo", **params: Any) -> dict[str, Any]:
    async with cal.signed_in(login) as browser:
        answer = await browser.get(RANGE, params=params)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def by_title(page: dict[str, Any], part: str = "items") -> dict[str, dict[str, Any]]:
    found = {item["title"]: item for item in page[part]}
    assert len(found) == len(page[part]), "two rows have the same title"
    return found


def titles(page: dict[str, Any], part: str = "items") -> list[str]:
    return [item["title"] for item in page[part]]


# --- One week, and what a row says ---------------------------------------------------------------


async def test_a_week_of_my_meetings_soonest_first_with_everything_a_row_says(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(
        cal,
        *(
            HubSpotContact(hubspot_id=str(300 + n), hubspot_company_id=NORTHWIND, name=name)
            for n, name in enumerate(["Priya North", NO_NAME, "Sam North", "Jo North", "Ana North"])
        ),
        meeting(
            "2",
            TODAY_10AM + DAY,
            title="Fit-out brief",
            contact_ids=["300", "301", "302", "303", "304"],
        ),
        meeting("1", TODAY_10AM, title="First talk", attendee_owner_ids=[SAM], ends_at=None),
        meeting("3", TODAY_10AM + 30 * DAY, title="Next month"),
        meeting("4", TODAY_10AM, title="Sam's own", owner_id=SAM),
        meeting("5", TODAY_10AM, title="Not a client", hubspot_company_id=None),
        meeting("6", TODAY_10AM, title="A company we don't have", hubspot_company_id="999"),
        pre_read(TODAY_10AM + DAY, by=people["sam"], meeting_id="2", status="sent", sent_at=NOW),
    )
    page = await ask(cal)
    assert titles(page) == ["First talk", "Fit-out brief"]
    assert page["items"][1] == {
        "key": "meeting:2",
        "meeting_id": "2",
        "booking_id": None,
        "title": "Fit-out brief",
        "starts_at": "2027-01-06T23:00:00Z",
        "ends_at": "2027-01-07T00:00:00Z",
        "company_key": NORTHWIND,
        "company_name": "Northwind",
        "where": "in_person",
        "platform": None,
        "place": "1 Sample Street, Melbourne",
        "people": ["Priya North", "Sam North", "Jo North"],
        "more_people": 2,  # one more name, and one we don't have
        "pre_read": {
            "id": page["items"][1]["pre_read"]["id"],
            "status": "sent",
            "sent_at": "2027-01-05T21:30:00Z",
        },
        "follow_up": "not_yet",
        "step": "ready",
        "button": "open_pre_read",
        "owner_name": "Jo Sample",
        "mine": True,
        "booked_here": False,
        "typed": False,
        "join_url": None,
        "notes_wait": None,
    }
    first = page["items"][0]
    assert (first["ends_at"], first["people"], first["more_people"]) == (None, [], 0)
    assert (first["step"], first["button"]) == ("to_prepare", "draft_it")
    assert {key: page[key] for key in ("start", "days", "who", "time_zone")} == {
        "start": "2027-01-04",
        "days": 7,
        "who": "mine",
        "time_zone": "Australia/Melbourne",
    }
    assert (page["starts_at"], page["ends_at"]) == ("2027-01-03T13:00:00Z", "2027-01-10T13:00:00Z")
    assert (page["held_from"], page["held_to"]) == ("2026-10-08", "2027-03-07")
    assert (page["meetings_state"], page["sentence"], page["linked"]) == ("ready", None, True)
    assert (page["team_state"], page["team_names"]) == ("ready", ["BD"])
    assert page["checked_at"] == "2027-01-05T21:30:00Z" and not page["syncing"]


async def test_the_days_are_mine_to_choose_in_my_own_time_zone(cal: Cal) -> None:
    people = await a_copy(cal)
    melbourne_midnight = MONDAY + 2 * DAY
    await add(
        cal,
        meeting("1", melbourne_midnight - timedelta(minutes=1), title="Tuesday's last minute"),
        meeting("2", melbourne_midnight, title="Wednesday's first"),
        meeting("3", melbourne_midnight + DAY - timedelta(minutes=1), title="Wednesday's last"),
        meeting("4", melbourne_midnight + DAY, title="Thursday's first"),
        meeting("5", melbourne_midnight + 41 * DAY, title="Six weeks on"),
        meeting("6", melbourne_midnight + 42 * DAY, title="A day past six weeks"),
    )
    page = await ask(cal, start="2027-01-06", days=1)
    assert titles(page) == ["Wednesday's first", "Wednesday's last"]
    page = await ask(cal, start="2027-01-06", days=42)
    assert titles(page) == [
        "Wednesday's first",
        "Wednesday's last",
        "Thursday's first",
        "Six weeks on",
    ]
    # A person in Perth has Perth's days: 3 hours behind Melbourne in January.
    await add(
        cal,
        Connection(user_id=people["jo"].id, status="connected", time_zone="Australia/Perth"),
        meeting("7", melbourne_midnight + 3 * HOUR, title="Perth's first"),
    )
    page = await ask(cal, start="2027-01-06", days=1)
    assert page["time_zone"] == "Australia/Perth" and page["starts_at"] == "2027-01-05T16:00:00Z"
    assert titles(page) == ["Perth's first", "Wednesday's last", "Thursday's first"]


@pytest.mark.parametrize(
    "params",
    [
        {"days": 0},
        {"days": 43},
        {"days": "many"},
        {"start": "1999-12-31"},
        {"start": "9999-12-31", "days": 42},
        {"start": "soon"},
        {"who": "everyone"},
    ],
    ids=str,
)
async def test_days_that_cant_be_are_refused(cal: Cal, params: dict[str, Any]) -> None:
    await account(cal, "jo", None)
    async with cal.signed_in() as browser:
        answer = await browser.get(RANGE, params=params)
    assert answer.status_code == 422, answer.text
    assert answer.headers["content-type"].startswith("application/problem+json")


# --- Who may ask, and whose they see -------------------------------------------------------------


async def test_who_may_ask(cal: Cal) -> None:
    await account(cal, "jo", None)
    await account(cal, "sam", None, features=("companies.call_logs", BOOK))
    await account(cal, "priya", None, role="viewer", features=(MEETINGS,))
    async with cal.world.browser() as browser:
        assert (await browser.get(RANGE)).status_code == 401
    async with cal.signed_in("sam") as browser:
        refused = await browser.get(RANGE)
        assert refused.status_code == 403 and refused.json()["code"] == "feature_not_allowed"
    async with cal.signed_in("priya") as browser:
        assert (await browser.get(RANGE)).status_code == 200
    cal.use(**MS_SETTINGS, meeting_forms_enabled=False)
    async with cal.signed_in() as browser:
        off = await browser.get(RANGE)
        assert off.status_code == 409 and off.json()["code"] == "meeting_forms_off"


async def test_mine_my_teams_and_everyones(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(
        cal,
        meeting("1", TODAY_10AM, title="Jo's"),
        meeting("2", TODAY_10AM, title="Sam's", owner_id=SAM),
        meeting("3", TODAY_10AM, title="Priya's", owner_id=PRIYA),
        meeting("4", TODAY_10AM, title="Priya's with Jo", owner_id=PRIYA, attendee_owner_ids=[JO]),
        booking(people["jo"], TODAY_10AM, title="Jo booked"),
        booking(people["sam"], TODAY_10AM, title="Sam booked"),
        booking(people["priya"], TODAY_10AM, title="Priya booked"),
        booking(None, TODAY_10AM, title="Someone who left booked"),
        pre_read(TODAY_10AM, by=people["jo"], title="Jo typed"),
        pre_read(TODAY_10AM, by=people["sam"], title="Sam typed"),
        booking(
            people["sam"],
            TODAY_10AM,
            title="Sam's own business",
            hubspot_company_id=None,
            company_name=None,
        ),
    )
    mine = {"Jo's", "Priya's with Jo", "Jo booked", "Jo typed"}
    team = mine | {"Sam's", "Sam booked"}
    everyone = team | {"Priya's", "Priya booked", "Someone who left booked"}
    assert set(titles(await ask(cal))) == set(titles(await ask(cal, who="mine"))) == mine
    page = await ask(cal, who="team")
    assert page["who"] == "team" and set(titles(page)) == team
    rows = by_title(await ask(cal, who="all"))
    assert set(rows) == everyone
    assert {title for title, row in rows.items() if row["mine"]} == mine
    assert {title: row["owner_name"] for title, row in rows.items()} == {
        "Jo's": "Jo Sample",
        "Sam's": "Sam Sample",
        "Priya's": "Priya Sample",
        "Priya's with Jo": "Priya Sample",
        "Jo booked": "Jo Sample",
        "Sam booked": "Sam Sample",
        "Priya booked": "Priya Sample",
        "Someone who left booked": None,
        "Jo typed": "Jo Sample",
    }
    # A booking with no company is for the person who booked it, and for nobody else.
    sams = by_title(await ask(cal, "sam", who="all"))
    assert "Sam's own business" in sams and "Jo typed" not in sams
    own = sams["Sam's own business"]
    assert (own["company_key"], own["company_name"], own["mine"]) == (None, None, True)
    assert (own["step"], own["button"], own["follow_up"]) == ("ready", None, "none")


async def test_when_it_cant_pick_out_mine_or_my_teams(cal: Cal) -> None:
    people = await a_copy(cal)
    new = await account(cal, "new", None)
    await add(
        cal,
        meeting("1", TODAY_10AM, title="Jo's"),
        booking(new, TODAY_10AM, title="New booked"),
        booking(people["jo"], TODAY_10AM, title="Jo booked"),
    )
    page = await ask(cal, "new")
    assert titles(page) == ["New booked"] and not page["linked"]
    assert "isn't linked to a HubSpot owner yet" in page["sentence"]
    page = await ask(cal, "new", who="team")
    assert page["items"] == [] and page["team_state"] == "not_linked" and page["sentence"]
    page = await ask(cal, "new", who="all")
    assert set(titles(page)) == {"Jo's", "New booked", "Jo booked"} and page["sentence"] is None


async def test_with_sign_in_off_everyones_show_and_none_is_mine(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(
        cal,
        meeting("1", TODAY_10AM, title="Jo's"),
        booking(people["jo"], TODAY_10AM, title="Jo booked"),
        booking(None, TODAY_10AM, title="Someone who left booked"),
        pre_read(TODAY_10AM, title="Typed by nobody"),
    )
    cal.use(**MS_SETTINGS, meeting_forms_enabled=True, auth_required=False)
    async with cal.world.browser() as browser:
        everyone = (await browser.get(RANGE, params={"who": "all"})).json()
        mine = (await browser.get(RANGE)).json()
    rows = by_title(everyone)
    assert set(rows) == {"Jo's", "Jo booked", "Someone who left booked", "Typed by nobody"}
    assert [title for title, row in rows.items() if row["mine"]] == ["Typed by nobody"]
    assert all(row["booking_id"] is None and row["join_url"] is None for row in rows.values())
    assert titles(mine) == ["Typed by nobody"]
    assert mine["sentence"].startswith("Nobody is signed in")


# --- One meeting, one row ------------------------------------------------------------------------


async def test_a_booking_and_its_hubspot_meeting_show_once_wherever_either_moved(cal: Cal) -> None:
    people = await a_copy(cal)
    jo = people["jo"]
    week = 7 * DAY
    await add(
        cal,
        # As booked, in both.
        meeting("1", TODAY_10AM, title="In both"),
        booking(jo, TODAY_10AM, title="In both", hubspot_meeting_id="1", hubspot_state="done"),
        # Moved here to next week, and HubSpot hasn't got it yet: the old time isn't shown.
        meeting("2", TODAY_10AM, title="Moved here"),
        booking(
            jo,
            TODAY_10AM + week,
            title="Moved here",
            status="moved",
            hubspot_meeting_id="2",
            hubspot_state="waiting",
        ),
        # Moved in HubSpot itself, from next week to tomorrow, by Sam who owns it there.
        meeting("3", TODAY_10AM + DAY, title="Moved there", owner_id=SAM, location="2 Sample Lane"),
        booking(
            jo, TODAY_10AM + week, title="Moved there", hubspot_meeting_id="3", hubspot_state="done"
        ),
        # Never linked: HubSpot made its own copy from Outlook.
        meeting("4", TODAY_10AM + 2 * HOUR, title="By itself"),
        booking(jo, TODAY_10AM + 2 * HOUR, title="By itself", hubspot_state="off"),
        # Not meetings yet, or never.
        booking(jo, TODAY_10AM, title="Still on its way", status="sending"),
        booking(jo, TODAY_10AM, title="Refused", status="failed"),
    )
    for who in ("mine", "all"):
        page = await ask(cal, who=who)
        assert titles(page) == ["In both", "By itself", "Moved there"]
        assert all(row["booked_here"] and row["booking_id"] for row in page["items"])
        assert [row["meeting_id"] for row in page["items"]] == ["1", "4", "3"]
        there = page["items"][2]
        assert there["place"] == "2 Sample Lane" and there["mine"]  # Jo booked it
        assert there["starts_at"] == "2027-01-06T23:00:00Z"
        assert titles(await ask(cal, start="2027-01-11", who=who)) == ["Moved here"]


async def test_my_meetings_and_all_say_the_same_of_one_meeting(cal: Cal) -> None:
    """HubSpot can log an Outlook event by itself, for each person on it. Jo's own copy of Sam's
    meeting has nothing written on it, and Sam's has: it is one meeting, and it is done."""
    people = await a_copy(cal)
    jo, sam = people["jo"], people["sam"]
    ago = NOW - DAY
    await add(
        cal,
        # Sam booked it, HubSpot has it, and Sam logged his notes there. Jo's copy is HubSpot's.
        meeting("1", ago, title="Sam's, with Jo", owner_id=SAM),
        booking(sam, ago, title="Sam's, with Jo", hubspot_meeting_id="1", hubspot_state="done"),
        note("1", sam),
        meeting("2", ago, title="Sam's, with Jo", owner_id=JO),
        # Sam moved this one here to tomorrow, and HubSpot hasn't got it yet. Jo is on it there.
        meeting("3", TODAY_10AM, title="Moved by Sam", owner_id=SAM, attendee_owner_ids=[JO]),
        booking(
            sam,
            TODAY_10AM + DAY,
            title="Moved by Sam",
            status="moved",
            hubspot_meeting_id="3",
            hubspot_state="failed",
        ),
        # Sam's next one, far ahead, with Jo's own copy again.
        meeting("4", TODAY_10AM + 30 * DAY, title="Next month", owner_id=SAM),
        booking(
            sam,
            TODAY_10AM + 30 * DAY,
            title="Next month",
            hubspot_meeting_id="4",
            hubspot_state="done",
        ),
        meeting("5", TODAY_10AM + 30 * DAY, title="Next month", owner_id=JO),
        booking(jo, NOW - 3 * DAY, title="Jo's own", follow_up="done"),
    )
    mine, everyones = await ask(cal, days=42), await ask(cal, who="all", days=42)
    assert mine["items"] == everyones["items"] and mine["top"] == everyones["top"]
    rows = by_title(mine)
    assert list(rows) == ["Sam's, with Jo", "Moved by Sam", "Next month"]
    first, moved, later = rows.values()
    assert (first["step"], first["follow_up"]) == ("done", "notes")
    assert first["mine"] and first["booked_here"] and first["booking_id"] is None
    assert moved["starts_at"] == "2027-01-06T23:00:00Z"
    assert later["key"].startswith("booking:") and later["mine"]
    # Two days on nothing is left this week, so the next one is far ahead: the same row again.
    cal.world.clock.now = NOW + 2 * DAY
    for who in ("mine", "all"):
        page = await ask(cal, who=who)
        assert page["top"]["next"]["key"] == later["key"]


async def test_a_pre_read_typed_by_hand_shows_once(cal: Cal) -> None:
    people = await a_copy(cal)
    jo = people["jo"]
    of_booking = pre_read(TODAY_10AM, by=jo, title="Booked", status="drafting")
    await add(
        cal,
        of_booking,
        # The booking moved; its pre-read wasn't told yet.
        booking(jo, TODAY_10AM + 2 * DAY, title="Booked", meeting_form_id=of_booking.id),
        meeting("1", TODAY_10AM, title="Typed first"),
        pre_read(TODAY_10AM, by=jo, title="typed  first", status="sent"),
        pre_read(TODAY_10AM + HOUR, by=jo, title="On its own", ends_at=None, where="online"),
        pre_read(TODAY_10AM + 8 * DAY, by=jo, title="Next week"),
    )
    rows = by_title(await ask(cal))
    assert list(rows) == ["Typed first", "On its own", "Booked"]
    first, alone, booked = rows.values()
    assert first["key"] == "meeting:1" and not first["typed"]
    assert (first["pre_read"]["status"], first["step"]) == ("sent", "ready")
    assert alone["typed"] and alone["key"] == f"form:{alone['pre_read']['id']}"
    assert (alone["where"], alone["platform"], alone["follow_up"]) == ("online", "teams", "none")
    assert (alone["meeting_id"], alone["booking_id"], alone["mine"]) == (None, None, True)
    assert booked["pre_read"] == {
        "id": str(of_booking.id),
        "status": "drafting",
        "sent_at": None,
    }
    assert (booked["step"], booked["button"]) == ("to_prepare", "open_pre_read")
    # Sam sees the booking and its pre-read's state, and not what Jo typed.
    assert titles(await ask(cal, "sam", who="all")) == ["Typed first", "Booked"]


# --- Steps, from real rows -----------------------------------------------------------------------


async def test_each_step_and_its_button_from_real_rows(cal: Cal) -> None:
    people = await a_copy(cal)
    jo, sam = people["jo"], people["sam"]
    ago = NOW - DAY
    await add(
        cal,
        meeting("1", ago, title="Nothing written"),
        meeting("2", ago, title="Notes logged"),
        note("2", jo),
        meeting("9", ago, title="Notes not sent"),
        note("9", jo, "to_confirm"),
        meeting("10", ago, title="Sam's notes wait", attendee_owner_ids=[SAM]),
        note("10", sam, "to_confirm"),
        meeting("11", NOW - 20 * DAY, title="Long ago, couldn't be sent"),
        note("11", jo, "failed"),
        meeting("12", ago, title="Two notes, one sent"),
        note("12", jo, "to_confirm"),
        note("12", sam, "partial"),
        meeting("3", ago, title="Held", outcome="COMPLETED"),
        meeting("4", ago, title="No-show", outcome="NO_SHOW"),
        meeting("5", TODAY_10AM, title="Cancelled there", outcome="CANCELED"),
        meeting("6", NOW - 20 * DAY, title="Long ago"),
        booking(jo, ago, title="Booked, not answered", follow_up="asked"),
        booking(jo, ago, title="Booked, answered", follow_up="done"),
        booking(jo, ago, title="Booked, skipped", follow_up="skipped"),
        booking(jo, TODAY_10AM, title="Cancelled here", status="cancelled"),
        booking(
            jo,
            ago,
            title="No company",
            hubspot_company_id=None,
            company_name=None,
        ),
        pre_read(ago, by=jo, title="Typed"),
        meeting("7", ago, title="Sam's", owner_id=SAM),
        booking(sam, ago, title="Sam booked"),
        # Sam booked it, and Jo is on it in HubSpot.
        meeting("8", ago, title="Sam booked, with Jo", owner_id=SAM, attendee_owner_ids=[JO]),
        booking(
            sam, ago, title="Sam booked, with Jo", hubspot_meeting_id="8", hubspot_state="done"
        ),
    )
    rows = by_title(await ask(cal, who="all", start="2026-12-14", days=42))
    assert {title: r["notes_wait"] for title, r in rows.items() if r["notes_wait"]} == {
        "Notes not sent": "to_confirm",
        "Sam's notes wait": "teammate",
        "Long ago, couldn't be sent": "needs_look",
    }
    assert {title: (r["step"], r["follow_up"], r["button"]) for title, r in rows.items()} == {
        "Nothing written": ("needs_follow_up", "waiting", "log_meeting"),
        "Notes logged": ("done", "notes", None),
        # Not in HubSpot yet, so not done: the one who wrote them can send them.
        "Notes not sent": ("needs_follow_up", "not_sent", "send_notes"),
        "Sam's notes wait": ("needs_follow_up", "not_sent", None),
        "Long ago, couldn't be sent": ("needs_follow_up", "not_sent", "send_notes"),
        "Two notes, one sent": ("done", "notes", None),
        "Held": ("done", "held", None),
        "No-show": ("done", "no_show", None),
        "Cancelled there": ("cancelled", "none", None),
        "Long ago": ("no_notes", "missed", "log_meeting"),
        "Booked, not answered": ("needs_follow_up", "waiting", "how_did_it_go"),
        "Booked, answered": ("done", "answered", None),
        "Booked, skipped": ("done", "skipped", None),
        "Cancelled here": ("cancelled", "none", None),
        "No company": ("done", "none", None),
        "Typed": ("done", "none", None),
        # A teammate's has no button: only they know how it went.
        "Sam's": ("needs_follow_up", "waiting", None),
        "Sam booked": ("needs_follow_up", "waiting", None),
        "Sam booked, with Jo": ("needs_follow_up", "waiting", "log_meeting"),
    }
    # With call notes off nothing can be logged. "How did it go?" is Calendar's own.
    cal.use(**MS_SETTINGS, meeting_forms_enabled=True, call_notes_enabled=False)
    rows = by_title(await ask(cal))
    assert rows["Nothing written"]["button"] is None
    assert rows["Notes not sent"]["button"] is None
    assert rows["Booked, not answered"]["button"] == "how_did_it_go"


async def test_a_meeting_moved_in_hubspot_itself_is_asked_about_at_its_new_time(cal: Cal) -> None:
    """Calendar skips "How did it go?" for a booking HubSpot moved. That says nothing about the
    new time."""
    people = await a_copy(cal)
    linked: dict[str, Any] = {"hubspot_state": "done", "follow_up": "skipped"}
    await add(
        cal,
        meeting("1", NOW - 2 * HOUR, title="Moved, and it has been"),
        booking(
            people["jo"],
            NOW - 3 * DAY,
            title="Moved, and it has been",
            hubspot_meeting_id="1",
            **linked,
        ),
        meeting("2", TODAY_10AM, title="Moved to today"),
        booking(
            people["jo"], NOW - 3 * DAY, title="Moved to today", hubspot_meeting_id="2", **linked
        ),
        # Moved there to an earlier time: its own time hasn't come, so only HubSpot can take notes.
        meeting("3", NOW - 4 * HOUR, title="Moved earlier"),
        booking(
            people["jo"],
            TODAY_10AM + DAY,
            title="Moved earlier",
            hubspot_meeting_id="3",
            hubspot_state="done",
        ),
    )
    rows = by_title(await ask(cal))
    steps = {title: (row["step"], row["button"]) for title, row in rows.items()}
    assert steps == {
        "Moved, and it has been": ("needs_follow_up", "how_did_it_go"),
        "Moved to today": ("to_prepare", "draft_it"),
        "Moved earlier": ("needs_follow_up", "log_meeting"),
    }


async def test_a_meeting_moved_in_outlook_itself_is_at_its_new_time_everywhere(
    cal: Cal, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Dragged from Thursday 10:00 am to Friday 11:00 am in Outlook (PLAN-V41 T2-11). The week's
    read sees it, and the days, the top line and the pre-read say it too, before HubSpot does."""

    async def pre_reads_on(session: AsyncSession) -> Settings:
        return Settings(_env_file=None, meeting_forms_enabled=True)

    monkeypatch.setattr(meeting_booked, "effective_settings", pre_reads_on)
    people = await a_copy(cal)
    thursday, friday = TODAY_10AM + DAY, TODAY_10AM + 2 * DAY + HOUR
    when = {"label": "When", "value": "Thu 7 Jan 2027, 10:00 am to 11:00 am", "source": "Typed in"}
    form = pre_read(thursday, by=people["jo"], meeting_id="1", where="in_person", facts=[when])
    at_hubspot = {"hubspot_meeting_id": "1", "hubspot_state": "done", "meeting_form_id": form.id}
    await add(
        cal,
        meeting("1", thursday),
        form,
        booking(
            people["jo"], thursday, outlook_event_id="evt-1", updated_at=NOW - DAY, **at_hubspot
        ),
    )
    cal.fake.add_event("Northwind and Contour", friday, friday + HOUR, id="evt-1")
    async with cal.signed_in("jo") as browser:
        await cal.connect(browser)
        before = (await browser.get(RANGE)).json()
        [shown] = (await browser.get("/api/v1/calendar/week")).json()["events"]
        after = (await browser.get(RANGE)).json()
    assert [item["starts_at"] for item in before["items"]] == ["2027-01-06T23:00:00Z"]
    new = "2027-01-08T00:00:00Z"
    assert shown["starts_at"] == new and after["top"]["next"]["starts_at"] == new
    assert [item["starts_at"] for item in after["items"]] == [new]
    async with cal.factory() as db:
        kept = await db.get(MeetingForm, form.id)
        assert kept is not None and kept.starts_at == friday
        said = {fact["label"]: fact["value"] for fact in kept.facts}
    assert said["When"] == "Fri 8 Jan 2027, 11:00 am to 12:00 pm"
    assert said["Where"] == "In person, 1 Sample Street, Melbourne"


async def test_a_pre_read_can_be_drafted_only_where_it_can_be_started(cal: Cal) -> None:
    people = await a_copy(cal)
    unknown: dict[str, Any] = {"hubspot_company_id": "999", "company_name": "Sample Health"}
    await add(
        cal,
        booking(people["jo"], TODAY_10AM, title="Mine, not in HubSpot"),
        booking(people["sam"], TODAY_10AM, title="Sam's, not in HubSpot"),
        booking(people["jo"], TODAY_10AM, title="A company not in our copy", **unknown),
    )
    rows = by_title(await ask(cal, who="all"))
    assert {title: (row["step"], row["button"]) for title, row in rows.items()} == {
        "Mine, not in HubSpot": ("to_prepare", "draft_it"),
        "Sam's, not in HubSpot": ("to_prepare", None),
        "A company not in our copy": ("to_prepare", None),
    }
    assert rows["A company not in our copy"]["company_name"] == "Sample Health"


# --- The line at the top, and Board's third list -------------------------------------------------


async def test_the_top_line_is_about_me_and_now_whatever_was_asked_for(cal: Cal) -> None:
    people = await a_copy(cal)
    jo = people["jo"]
    await add(
        cal,
        meeting("1", MONDAY + 10 * HOUR, title="Monday, held", outcome="COMPLETED"),
        meeting("2", MONDAY + DAY, title="Tuesday, nothing written"),
        meeting("3", NOW - timedelta(minutes=30), title="Under way"),
        meeting("4", TODAY_10AM, title="Cancelled today", outcome="CANCELED"),
        booking(jo, TODAY_10AM + HOUR, title="Booked today"),
        meeting("5", TODAY_10AM + 2 * DAY, title="Friday, ready"),
        pre_read(TODAY_10AM + 2 * DAY, meeting_id="5"),
        pre_read(TODAY_10AM + 3 * DAY, by=jo, title="Typed for Saturday", status="failed"),
        meeting("6", NOW - 6 * DAY, title="Last week, nothing written"),
        meeting("7", NOW - 9 * DAY, title="Too long ago"),
        meeting("8", TODAY_10AM + 9 * DAY, title="Next week"),
        meeting("9", TODAY_10AM, title="Sam's today", owner_id=SAM),
        meeting("10", NOW - 2 * DAY, title="Sam's, nothing written", owner_id=SAM),
        meeting("11", NOW - 2 * DAY, title="Sam's, held", owner_id=SAM, outcome="COMPLETED"),
    )
    asked = [
        await ask(cal),
        await ask(cal, who="all"),
        await ask(cal, who="team", start="2027-02-01", days=42),
        await ask(cal, start="2026-11-02", days=1),
    ]
    top = asked[0]["top"]
    assert all(page["top"] == top for page in asked)
    assert top["week_start"] == "2027-01-04"
    assert top["next"]["title"] == "Booked today"  # not the one under way, nor the cancelled one
    assert (top["this_week"], top["pre_reads_missing"]) == (6, 3)
    assert top["follow_ups_waiting"] == 2
    # The same numbers as Board and Table show for this week and My meetings.
    mine = asked[0]
    steps = [item["step"] for item in mine["items"]]
    assert sum(step != "cancelled" for step in steps) == top["this_week"]
    assert steps.count("to_prepare") == top["pre_reads_missing"]
    assert titles(mine, "follow_ups") == ["Last week, nothing written", "Tuesday, nothing written"]
    assert mine["done_this_week"] == 1
    # For everyone: everyone's follow-ups, whatever days were asked for.
    for page in asked[1:3]:
        assert titles(page, "follow_ups") == [
            "Last week, nothing written",
            "Sam's, nothing written",
            "Tuesday, nothing written",
        ]
        assert page["done_this_week"] == 2
    assert titles(asked[3], "follow_ups") == titles(mine, "follow_ups")
    assert asked[3]["items"] == []


async def test_nothing_at_all(cal: Cal) -> None:
    await a_copy(cal)
    page = await ask(cal)
    assert page["items"] == page["follow_ups"] == [] and page["done_this_week"] == 0
    assert page["top"] == {
        "week_start": "2027-01-04",
        "next": None,
        "this_week": 0,
        "pre_reads_missing": 0,
        "follow_ups_waiting": 0,
        "deals_no_meeting": None,  # Jo has no Deals tick (PLAN-V41 T2-10)
    }


async def test_my_next_meeting_can_be_far_ahead(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(cal, booking(people["jo"], TODAY_10AM + 200 * DAY, title="In July"))
    page = await ask(cal)
    assert page["items"] == [] and page["top"]["next"]["title"] == "In July"
    assert page["top"]["this_week"] == page["top"]["pre_reads_missing"] == 0


# --- Before HubSpot is read ----------------------------------------------------------------------


async def test_bookings_and_typed_pre_reads_show_before_hubspot_is_read(cal: Cal) -> None:
    people = await a_copy(cal, read=False)
    jo = people["jo"]
    await add(
        cal,
        meeting("1", TODAY_10AM, title="Not read yet"),
        booking(jo, TODAY_10AM, title="Booked", hubspot_meeting_id="1", hubspot_state="done"),
        pre_read(TODAY_10AM, by=jo, title="Typed"),
    )
    page = await ask(cal)
    assert sorted(titles(page)) == ["Booked", "Typed"]
    assert page["meetings_state"] == "off"  # no HubSpot key in the tests
    assert page["sentence"].endswith("The ones booked or typed in here still show.")
    assert page["checked_at"] is None


async def test_opening_it_starts_the_usual_refresh_and_waits_for_nothing(
    cal: Cal, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[object] = []
    monkeypatch.setattr(api_meetings, "refresh_meetings_soon", started.append)
    await a_copy(cal)
    await ask(cal)
    assert started == [cal.world.app]


# --- What nobody may see -------------------------------------------------------------------------


def details_in(text: str) -> list[str]:
    """The email addresses, the numbers that could be a phone's, and the links in an answer, with
    its ids and times taken out."""
    text = NOT_A_NUMBER.sub("", text)
    return [
        *EMAIL.findall(text),
        *LONG_NUMBER.findall(text),
        *re.findall(r"https?://|teams\.microsoft|zoom\.us", text),
    ]


async def test_no_answer_holds_an_email_a_phone_number_or_someone_elses_link(cal: Cal) -> None:
    people = await a_copy(cal)
    jo, sam = people["jo"], people["sam"]
    nasty = "Ring 0412 345 678 or pat@northwind.example"
    await add(
        cal,
        HubSpotCompany(hubspot_id="104", name="pat@northwind.example", source="api"),
        HubSpotContact(hubspot_id="301", hubspot_company_id=NORTHWIND, name="jo@northwind.example"),
        HubSpotContact(hubspot_id="302", hubspot_company_id=NORTHWIND, name="0412 345 678"),
        # HubSpot's own text is blanked when it is read; this is a row from before that.
        meeting(
            "1", TODAY_10AM, title=nasty, location=f"{nasty} {LINK}", contact_ids=["301", "302"]
        ),
        meeting("2", TODAY_10AM, title="A link", where="online", location=f"{LINK} {nasty}"),
        meeting("3", TODAY_10AM, title="A company's name", hubspot_company_id="104"),
        booking(
            sam,
            TODAY_10AM,
            title=f"Sam's {nasty}",
            place_kind="online",
            place=LINK,
            online_with="teams",
            join_url=LINK,
            contact_name="sam@northwind.example",
        ),
        booking(sam, TODAY_10AM, title="Typed a link", place_kind="other", place=f"At {LINK}"),
        pre_read(
            TODAY_10AM,
            by=jo,
            title=f"Typed {nasty}",
            status="sent",
            sent_to=[{"name": None, "address": "jo@contour.example", "email": True}],
        ),
    )
    async with cal.signed_in() as browser:
        for who in ("mine", "team", "all"):
            answer = await browser.get(RANGE, params={"who": who})
            assert answer.status_code == 200
            assert details_in(answer.text) == []
    rows = {item["key"]: item for item in answer.json()["items"]}
    assert len(rows) == 6
    assert rows["meeting:1"]["people"] == [] and rows["meeting:1"]["more_people"] == 2
    assert rows["meeting:2"]["platform"] == "teams" and rows["meeting:2"]["place"] is None


async def test_the_join_link_is_on_my_own_online_booking_only(cal: Cal) -> None:
    people = await a_copy(cal)
    jo = people["jo"]
    online: dict[str, Any] = {"place_kind": "online", "online_with": "zoom", "join_url": LINK}
    other: dict[str, Any] = {"place_kind": "online", "place": None, "join_url": OTHER_LINK}
    await add(
        cal,
        booking(jo, TODAY_10AM, title="Mine", **online),
        booking(jo, TODAY_10AM, title="Mine, no link", place_kind="online", online_with="teams"),
        # A call on another service names no platform (T2-11).
        booking(jo, TODAY_10AM, title="Mine, Webex", **other),
        booking(jo, TODAY_10AM, title="Mine, cancelled", status="cancelled", **online),
        # Moved to their office, and it keeps its link (choice 24).
        booking(jo, TODAY_10AM, title="Mine, at their office", online_with="teams", join_url=LINK),
        booking(people["sam"], TODAY_10AM, title="Sam's", **online),
        booking(people["sam"], TODAY_10AM, title="Sam's, Webex", **other),
        booking(None, TODAY_10AM, title="Someone who left", **online),
        meeting("1", TODAY_10AM, title="HubSpot's", where="online", location=LINK),
    )
    rows = by_title(await ask(cal, who="all"))
    links = {title: row["join_url"] for title, row in rows.items() if row["join_url"]}
    assert links == {"Mine": LINK, "Mine, Webex": OTHER_LINK}
    assert rows["Sam's, Webex"]["where"] == "online" and rows["Sam's, Webex"]["place"] is None
    assert {title: row["platform"] for title, row in rows.items()} == {
        "Mine": "zoom",
        "Mine, no link": "teams",
        "Mine, Webex": None,
        "Mine, cancelled": "zoom",
        "Mine, at their office": None,
        "Sam's": "zoom",
        "Sam's, Webex": None,
        "Someone who left": "zoom",
        "HubSpot's": "teams",
    }


@pytest.mark.parametrize(
    ("values", "where", "platform", "place"),
    [
        ({"place_kind": "online", "place": None}, "online", None, None),
        ({"place_kind": "online", "place": "Zoom"}, "online", "zoom", None),
        ({"place_kind": "online", "place": "Google Meet"}, "online", "meet", None),
        ({"place_kind": "online", "place": "Teams call"}, "online", "teams", None),
        ({"place_kind": "our_office", "place": "Level 2"}, "in_person", None, "Level 2"),
        ({"place_kind": "their_office", "place": None}, "in_person", None, None),
        ({"place_kind": "other", "place": "The cafe"}, "in_person", None, "The cafe"),
        ({"place_kind": "other", "place": "TBC"}, "unknown", None, "TBC"),
        ({"place_kind": "other", "place": "https://zoom.us/j/1"}, "online", "zoom", None),
    ],
    ids=str,
)
async def test_where_a_booking_is(
    cal: Cal, values: dict[str, Any], where: str, platform: str | None, place: str | None
) -> None:
    people = await a_copy(cal)
    await add(cal, booking(people["jo"], TODAY_10AM, **values))
    (row,) = (await ask(cal))["items"]
    assert (row["where"], row["platform"], row["place"]) == (where, platform, place)


async def test_the_answer_is_the_same_for_two_people_but_for_what_is_theirs(cal: Cal) -> None:
    people = await a_copy(cal)
    await add(cal, booking(people["jo"], TODAY_10AM, title="Jo booked"))
    (jos,) = (await ask(cal, who="all"))["items"]
    (sams,) = (await ask(cal, "sam", who="all"))["items"]
    assert jos["booking_id"] and not sams["booking_id"] and jos["key"] == sams["key"]
    theirs = {"booking_id", "mine", "button"}
    assert {k: v for k, v in jos.items() if k not in theirs} == {
        k: v for k, v in sams.items() if k not in theirs
    }


async def test_the_number_of_queries_doesnt_grow_with_the_number_of_meetings(
    cal: Cal, engine: AsyncEngine
) -> None:
    people = await a_copy(cal)
    await ask(cal)  # the first look also keeps the session's own time

    async def one_of_each(n: int) -> None:
        at = TODAY_10AM + n * HOUR
        await add(
            cal,
            HubSpotContact(hubspot_id=f"5{n:02}", hubspot_company_id=LABS, name=f"Ana {n}"),
            meeting(f"6{n:02}", at, title=f"HubSpot {n}", contact_ids=[f"5{n:02}"]),
            booking(people["jo"], at, title=f"Booked {n}", hubspot_meeting_id=f"7{n:02}"),
            pre_read(at, by=people["jo"], title=f"Typed {n}"),
            note(f"6{n:02}", people["jo"]),
        )

    await one_of_each(0)
    few, first = await counted(engine, lambda: ask(cal, who="all"))
    for n in range(1, 12):
        await one_of_each(n)
    many, all_of_them = await counted(engine, lambda: ask(cal, who="all"))
    assert (len(first["items"]), len(all_of_them["items"])) == (3, 36)
    assert many == few
