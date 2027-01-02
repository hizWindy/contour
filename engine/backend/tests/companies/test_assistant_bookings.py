""" "Meeting with Pat at Sample Logistics, Thursday at 2" (PLAN-V35 T6-4): the Assistant's
`book_meeting`, `move_meeting` and `cancel_meeting`, from a typed command to the review card.

- the form has a time, a length and a place, stays small, and the prompt's version was raised
  once;
- the day and the time are read by core's one reader, in the person's own time zone: "Thursday
  at 2", "tomorrow 10:30", "next Tuesday morning" (a day and no time: code never picks one);
- a booking's card carries what Calendar's draft takes, and the draft is ready with it; the
  guest's email never reaches Claude or the card;
- a move and a cancel find the person's own upcoming booking with the company: several, or none,
  come back as choices with plain words, and nobody else's booking is ever listed;
- without the "Book meetings in Outlook" tick, with Calendar off or Outlook not connected, the
  card says so in plain words;
- the Assistant books, moves and cancels nothing: Outlook (fake) and the bookings stay as they
  were, and Outlook is never asked.

Companies never imports Calendar: the real Calendar is loaded in the test app, and the card
reads it through core's hooks. Every company, person and address here is made up.
"""

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import httpx
import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar.connect import CONNECT_FIRST, OFF_WORDS, RECONNECT_WORDS
from apps.calendar.tables import Connection
from apps.companies.assistant import PROMPT_VERSION, Assistant
from apps.companies.assistant_bookings import (
    ACTIONS,
    IN_PAST,
    NO_BOOKINGS,
    NO_GUEST,
    NO_SIGN_IN,
    NOT_LOADED,
    PICK_DAY_AND_TIME,
    PICK_NEW_TIME,
    PICK_TIME,
    TIME_UNREAD,
    booking_command,
    extra_words,
    may_book,
    said_when,
    when_words,
)
from apps.companies.assistant_find import NO_COMPANY, Context
from apps.companies.assistant_form import SYSTEM, CommandAnswer, blank_answer, command_prompt
from apps.companies.assistant_schemas import AssistantCardIn, AssistantCommand
from apps.companies.meeting_store import MeetingSource
from core.apps import AppSpec
from core.claude.forms import form_size
from core.config import Settings
from core.hubspot.matching import forget_loaded_copy
from core.hubspot.models import HubSpotCompany, HubSpotContact
from core.own_bookings import OwnBookings
from core.said_when import TIME_FORMS
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.test_bookings_api import (
    ADDRESS,
    BOOKINGS,
    DRAFT,
    END,
    GUEST,
    PAT,
    PAT_TOO,
    START,
    THURSDAY,
    at,
    booked,
    iso,
    rows,
    seed,
)
from tests.calendar.world import BOOK, Cal, build_cal
from tests.companies.test_assistant_api import COMPANIES, NOT_REAL_KEY, CommandClaude, ask, said
from tests.companies.test_meetings_api import FakeMeetings
from tests.core.test_hubspot_activities import COMPANY, OTHER_COMPANY
from tests.core.test_safe_deploys import FORBIDDEN, SETTING_NAMES

# The test clock starts at 8 pm on Wednesday 4 Nov 2026 in Melbourne (5 pm in Perth).
WEDNESDAY = date(2026, 11, 4)
ASSISTANT_ON: dict[str, Any] = {
    "call_notes_enabled": True,
    "call_notes_ai_enabled": True,
    "anthropic_api_key": NOT_REAL_KEY,
}
BOTH = (BOOK, *COMPANIES)  # the Calendar tick and every Companies tick
LEE = "211"  # Lee Sample, at Sample Freight Pty Ltd
LOGISTICS = "Sample Logistics Pty Ltd"
FREIGHT = "Sample Freight Pty Ltd"
PAT_AT_LOGISTICS = {"company": "Sample Logistics", "person": "Pat Sample"}
NOTHING_FOUND: dict[str, Any] = {
    "company_id": None,
    "contact_id": None,
    "who": None,
    "day": None,
    "day_words": "",
    "time": None,
    "time_words": "",
    "starts_at": None,
    "time_zone": "Australia/Melbourne",
    "minutes": None,
    "place_kind": None,
    "place": None,
    "online_with": None,
    "about": None,
    "unplaced": None,
    "found": None,
    "choices": [],
}


# --- Without a database: the form, the reader and the words ---------------------------------------


def test_the_form_has_a_time_a_length_and_a_place_and_stays_small() -> None:
    assert int(PROMPT_VERSION.removeprefix("assistant-")) >= 8  # raised once for these parts
    size = form_size(CommandAnswer)
    assert size.within_limits, size
    assert (size.union_fields, size.optional_fields) == (0, 0)  # nothing null, nothing optional
    assert size.characters < 4_000  # half of what Claude is known to take
    blank = blank_answer("book_meeting")
    assert (blank.time, blank.time_said, blank.minutes, blank.place, blank.place_said) == (
        "unknown",
        "",
        0,
        "unknown",
        "",
    )
    for action in ("book_meeting", "move_meeting", "cancel_meeting"):
        assert f"- {action}: " in SYSTEM
    assert TIME_FORMS in SYSTEM  # the time form is core's own, never a second list
    assert '"Thursday at 2" gives this thursday and 14:00' in SYSTEM
    assert 'like "morning" or "after lunch", is not a time: give unknown' in SYSTEM
    assert "Never pick a time yourself." in SYSTEM
    assert chr(0x2014) not in SYSTEM
    # The website's types leave the new parts optional, as the other late ones are.
    schema = AssistantCommand.model_json_schema()
    assert "booking" in schema["properties"] and "booking" not in schema["required"]
    # A meeting's card is a review card: "send it" and a change work on it.
    card = AssistantCardIn(action="move_meeting", boxes=["day", "time"])
    prompt = command_prompt("make it 3 pm", source="typed", today=WEDNESDAY, card=card)
    assert "A review card for a meeting to move is open. Its boxes: day, time." in prompt


@pytest.mark.parametrize(
    ("words", "when", "time", "day", "clock"),
    [
        ("Thursday at 2", "this thursday", "14:00", date(2026, 11, 5), "14:00"),
        ("Thursday at 2, the hour as said", "this thursday", "2", date(2026, 11, 5), "14:00"),
        ("Thursday at 2, a bare 02:00", "thursday", "02:00", date(2026, 11, 5), "14:00"),
        ("tomorrow 10:30", "tomorrow", "10:30", date(2026, 11, 5), "10:30"),
        ("next Tuesday morning", "next tuesday", "unknown", date(2026, 11, 10), None),
        ("Tuesday week at half past two", "next tuesday", "2:30 pm", date(2026, 11, 10), "14:30"),
        ("the 12th at noon", "12 november", "noon", date(2026, 11, 12), "12:00"),
        ("today at 9", "today", "9", WEDNESDAY, "09:00"),
        ("at 3, no day", "unknown", "15:00", None, "15:00"),
        ("nothing said", "unknown", "unknown", None, None),
    ],
)
def test_the_day_and_the_time_are_read_by_the_one_reader(
    words: str, when: str, time: str, day: date | None, clock: str | None
) -> None:
    found = said_when(said("book_meeting", when=when, time=time), WEDNESDAY)
    assert found.day == day, words
    assert (found.at.strftime("%H:%M") if found.at is not None else None) == clock, words
    assert (found.day_why, found.time_unread) == (None, False), words
    assert (found.no_day, found.no_time) == (day is None, clock is None)


def test_a_day_or_a_time_code_cant_use_is_never_guessed() -> None:
    # A part of the day isn't a time; a month isn't a day; a day that has passed stays passed.
    morning = said_when(said("book_meeting", when="next tuesday", time="morning"), WEDNESDAY)
    assert (morning.day, morning.at, morning.time_unread) == (date(2026, 11, 10), None, True)
    month = said_when(said("book_meeting", when="march 2027", time="10:00"), WEDNESDAY)
    assert (month.day, month.day_why) == (None, "only a month or a year was said")
    passed = said_when(said("book_meeting", when="2026-11-03"), WEDNESDAY)
    assert (passed.day, passed.day_why) == (None, "that day has passed")
    odd = said_when(said("book_meeting", when="the day after the launch"), WEDNESDAY)
    assert (odd.day, odd.day_why, odd.no_day) == (None, "it couldn't be read", False)
    midnight = said_when(said("book_meeting", time="00:00"), WEDNESDAY)
    assert (midnight.at, midnight.time_unread) == (None, True)


def test_the_read_back_says_the_day_the_time_the_place_and_the_length() -> None:
    both = said_when(said("book_meeting", when="this thursday", time="14:00"), WEDNESDAY)
    assert when_words(both, lead="on") == " on Thu 5 Nov at 2:00 pm"
    assert when_words(both, lead="to") == " to Thu 5 Nov at 2:00 pm"
    only_time = said_when(said("move_meeting", time="9:05"), WEDNESDAY)
    assert when_words(only_time, lead="on") == " at 9:05 am"
    assert when_words(only_time, lead="to") == " to 9:05 am"
    next_year = said_when(said("book_meeting", when="3 february"), WEDNESDAY)
    assert when_words(next_year, lead="on") == " on Wed 3 Feb 2027"
    assert when_words(said_when(said("book_meeting"), WEDNESDAY), lead="on") == ""
    assert extra_words(30, "their_office", None) == ", at their office, for 30 minutes"
    assert extra_words(None, "other", "12 Sample Street") == ", at 12 Sample Street"
    assert extra_words(None, "online", None) == ", online"
    assert extra_words(None, "our_office", None) == ", at our office"
    assert extra_words(None, None, None) == ""


def project(name: str, hook: OwnBookings | None = None) -> AppSpec:
    return AppSpec(
        name=name,
        title=name.title(),
        route_prefix=f"/{name}",
        db_schema=name,
        router=APIRouter(),
        check_rules=lambda: None,
        own_bookings=hook,
    )


async def never(*_: Any) -> Any:
    raise AssertionError("Calendar must not be asked")


def context(app: FastAPI | None) -> Context:
    return Context(
        said="",
        typed="",
        on_page=None,
        card=None,
        auth=None,  # sign-in is off
        settings=Settings(_env_file=None),
        meetings=MeetingSource(),
        leads=[],
        now=datetime(2026, 11, 4, 9, 0, tzinfo=UTC),
        today=WEDNESDAY,
        app=app,
    )


async def test_with_no_calendar_loaded_or_sign_in_off_the_card_says_so() -> None:
    db = cast(AsyncSession, None)  # nothing is read
    answer = said("book_meeting", **PAT_AT_LOGISTICS)
    alone = await booking_command(db, answer, context(None), None)
    assert (alone.action, alone.read_back) == ("book_meeting", NOT_LOADED)
    assert alone.booking is not None and alone.booking.state == "off"
    desk = OwnBookings(can_book=never, upcoming=never)
    for specs in ([], [project("companies")]):
        app = cast(FastAPI, SimpleNamespace(state=SimpleNamespace(apps=specs)))
        assert (await booking_command(db, answer, context(app), None)).read_back == NOT_LOADED
        assert may_book(context(app)) is False
    loaded = cast(FastAPI, SimpleNamespace(state=SimpleNamespace(apps=[project("calendar", desk)])))
    for action in ACTIONS:
        off = await booking_command(db, said(action), context(loaded), None)
        assert (off.action, off.read_back) == (action, NO_SIGN_IN)
        assert off.booking is not None
        assert off.booking.model_dump(mode="json") == {"state": "off", **NOTHING_FOUND}
        assert (off.company, off.person, off.unsure) == (None, None, None)
    assert may_book(context(loaded)) is False  # nobody is signed in, so there is no calendar


def test_no_word_a_person_sees_names_a_setting_or_a_command() -> None:
    texts = [
        NOT_LOADED,
        NO_SIGN_IN,
        NO_GUEST,
        NO_BOOKINGS,
        PICK_DAY_AND_TIME,
        PICK_NEW_TIME,
        TIME_UNREAD,
        IN_PAST,
    ]
    for text in texts:
        assert not FORBIDDEN.search(text) and not SETTING_NAMES.search(text), text
        assert chr(0x2014) not in text


# --- Through the route, with the real Calendar and a fake Outlook --------------------------------


@pytest.fixture(autouse=True)
def fresh_copy() -> Iterator[None]:
    forget_loaded_copy()  # each test has its own HubSpot copy
    yield
    forget_loaded_copy()


@pytest.fixture
async def cal(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[Cal]:
    made = build_cal(session_factory, **ASSISTANT_ON)
    yield made
    await made.outlook.aclose()


@pytest.fixture
def claude(cal: Cal) -> CommandClaude:
    made = CommandClaude()
    cal.world.app.state.assistant = Assistant(claude=lambda: made)
    cal.world.app.state.meeting_source = FakeMeetings(owners={}, coming=[]).source()
    return made


async def a_second_company(cal: Cal) -> None:
    async with cal.factory() as db:
        db.add(HubSpotCompany(hubspot_id=OTHER_COMPANY, name=FREIGHT, source="api"))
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


async def freight_meeting(browser: httpx.AsyncClient, key: str, days: int) -> dict[str, Any]:
    return await booked(
        browser,
        send_key=key,
        company_id=OTHER_COMPANY,
        contact_id=LEE,
        deal_id=None,
        title=f"{FREIGHT} and Contour",
        starts_at=iso(START + timedelta(days=days)),
        ends_at=iso(END + timedelta(days=days)),
    )


def ids(hits: list[dict[str, Any]]) -> list[str]:
    return [hit["id"] for hit in hits]


@pytest.mark.integration
async def test_a_typed_command_fills_the_booking_card_and_books_nothing(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    hubspot = await seed(cal)
    claude.replies = [
        said(
            "book_meeting",
            **PAT_AT_LOGISTICS,
            when="this thursday",
            when_said="Thursday",
            time="14:00",
            time_said="at 2",
            place="their_office",
        )
    ]
    words = f"Meeting with Pat Sample at Sample Logistics, Thursday at 2, at their office. {GUEST}"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        asked = len(cal.fake.requests)
        response = await browser.post(
            "/api/v1/companies/assistant/command", json={"text": words, "source": "typed"}
        )
        assert response.status_code == 200, response.text
        found = response.json()
        assert found["action"] == "book_meeting"
        assert found["read_back"] == (
            f"Book a meeting with Pat Sample at {LOGISTICS} on Thu 5 Nov at 2:00 pm, at their "
            "office."
        )
        assert found["booking"] == {
            "state": "connected",
            "company_id": COMPANY,
            "contact_id": PAT,
            "who": None,
            "day": "2026-11-05",
            "day_words": "Thursday",
            "time": "14:00",
            "time_words": "at 2",
            "starts_at": "2026-11-05T03:00:00Z",  # 2:00 pm in Melbourne
            "time_zone": "Australia/Melbourne",
            "minutes": None,
            "place_kind": "their_office",
            "place": None,
            "online_with": None,
            "about": None,
            "unplaced": None,
            "found": None,
            "choices": [],
        }
        assert found["unsure"] is None
        assert (found["company"]["found"]["key"], found["company"]["level"]) == (COMPANY, "sure")
        assert found["person"]["found"] == {
            "id": PAT,
            "name": "Pat Sample",
            "title": "Office Manager",
        }
        assert [found[key] for key in ("meeting", "task", "email", "open", "change")] == [None] * 5
        # The guest's email reached neither Claude nor the card.
        [request] = claude.asked
        assert GUEST not in request["prompt"] and "Pty Ltd" not in request["prompt"]
        assert "samplelogistics.example" not in response.text
        # Nothing was booked, and Outlook was never asked.
        assert await rows(cal) == [] and cal.fake.invites_sent == 0
        assert len(cal.fake.requests) == asked and hubspot.meetings == {}
        # What the card carries is what Calendar's draft takes: the draft is ready with it, and
        # only the draft shows the email.
        booking = found["booking"]
        draft = await browser.post(
            DRAFT,
            json={
                "company_id": booking["company_id"],
                "contact_id": booking["contact_id"],
                "day": booking["day"],
                "time": booking["time"],
                "place_kind": booking["place_kind"],
            },
        )
        assert draft.status_code == 200, draft.text
        card = draft.json()
        assert (card["ready"], card["problems"]) == (True, [])
        assert at(card["starts_at"]) == at(booking["starts_at"])
        assert (card["contact"]["email"], card["place"]) == (GUEST, ADDRESS)
    assert await rows(cal) == []


@pytest.mark.integration
async def test_the_day_and_time_words_reach_the_card_and_a_missing_part_is_asked_for(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    await seed(cal)
    start = f"Book a meeting with Pat Sample at {LOGISTICS}"
    asks: list[tuple[str, dict[str, Any], tuple[Any, ...]]] = [
        # (the words, Claude's answer, (day, time, starts_at, read_back, unsure))
        (
            "Book Pat Sample at Sample Logistics in for Thursday at 2",
            {"when": "this thursday", "time": "2", "time_said": "at 2"},
            (
                "2026-11-05",
                "14:00",
                "2026-11-05T03:00:00Z",
                f"{start} on Thu 5 Nov at 2:00 pm.",
                None,
            ),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics tomorrow 10:30",
            {"when": "tomorrow", "time": "10:30", "time_said": "10:30"},
            (
                "2026-11-05",
                "10:30",
                "2026-11-04T23:30:00Z",
                f"{start} on Thu 5 Nov at 10:30 am.",
                None,
            ),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics next Tuesday morning",
            {"when": "next tuesday", "time": "unknown", "time_said": "morning"},
            ("2026-11-10", None, None, f"{start} on Tue 10 Nov.", PICK_TIME),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics next Tuesday morning",
            {"when": "next tuesday", "time": "morning", "time_said": "morning"},  # off the form
            ("2026-11-10", None, None, f"{start} on Tue 10 Nov.", TIME_UNREAD),
        ),
        (
            "Book a meeting with Pat Sample at Sample Logistics",
            {},
            (None, None, None, f"{start}.", PICK_DAY_AND_TIME),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics at 3",
            {"time": "15:00"},
            (None, "15:00", None, f"{start} at 3:00 pm.", "Pick the day."),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics in March at 10",
            {"when": "march 2027", "time": "10:00"},
            (
                None,
                "10:00",
                None,
                f"{start} at 10:00 am.",
                "Pick the day: only a month or a year was said.",
            ),
        ),
        (
            "Meeting with Pat Sample at Sample Logistics today at 9",  # it is 8 pm already
            {"when": "today", "time": "09:00"},
            (
                "2026-11-04",
                "09:00",
                "2026-11-03T22:00:00Z",
                f"{start} on Wed 4 Nov at 9:00 am.",
                IN_PAST,
            ),
        ),
    ]
    claude.replies = [said("book_meeting", **PAT_AT_LOGISTICS, **answer) for _, answer, _ in asks]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for words, answer, (day, time, starts_at, read_back, unsure) in asks:
            found = await ask(browser, words)
            booking = found["booking"]
            assert (booking["day"], booking["time"], booking["starts_at"]) == (
                day,
                time,
                starts_at,
            ), words
            assert (found["read_back"], found["unsure"]) == (read_back, unsure), words
            assert booking["time_words"] == answer.get("time_said", ""), words
            assert (booking["company_id"], booking["contact_id"]) == (COMPANY, PAT), words
    assert await rows(cal) == [] and cal.fake.invites_sent == 0


@pytest.mark.integration
async def test_the_length_the_place_and_who_are_as_said_and_never_guessed(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    await seed(cal)
    when = {"when": "this thursday", "time": "14:00"}
    claude.replies = [
        said(
            "book_meeting",
            **PAT_AT_LOGISTICS,
            **when,
            minutes=30,
            place="other",
            place_said="12 Sample Street, Melbourne",
        ),
        said("book_meeting", **PAT_AT_LOGISTICS, **when, minutes=5, place="other"),
        said("book_meeting", **PAT_AT_LOGISTICS, **when, minutes=90, place="online"),
        said("book_meeting", company="Sample Logistics", person="Pat", **when),
        said("book_meeting", company="Sample Logistics", **when),
        said("book_meeting", **when),
        said("book_meeting", person="Pat Other", **when),
    ]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        street = await ask(browser, "Half an hour with Pat Sample at 12 Sample Street")
        assert street["read_back"].endswith(
            "on Thu 5 Nov at 2:00 pm, at 12 Sample Street, Melbourne, for 30 minutes."
        )
        booking = street["booking"]
        assert (booking["minutes"], booking["place_kind"], booking["place"]) == (
            30,
            "other",
            "12 Sample Street, Melbourne",
        )
        # A length no meeting can have, and a place with no words, are as if they weren't said.
        odd = (await ask(browser, "Five minutes with Pat Sample somewhere"))["booking"]
        assert (odd["minutes"], odd["place_kind"], odd["place"]) == (None, None, None)
        online = await ask(browser, "An hour and a half online with Pat Sample")
        assert online["read_back"].endswith(", online, for 90 minutes.")
        assert (online["booking"]["place_kind"], online["booking"]["place"]) == ("online", None)
        # Two people called Pat: the card asks, and the draft gets the name as heard.
        two = await ask(browser, "Meeting with Pat at Sample Logistics Thursday at 2")
        assert two["unsure"] == "Which Pat?"
        assert (two["booking"]["contact_id"], two["booking"]["who"]) == (None, "Pat")
        assert sorted(ids(two["person"]["choices"])) == [PAT, PAT_TOO]
        assert (
            two["read_back"] == f"Book a meeting with Pat at {LOGISTICS} on Thu 5 Nov at 2:00 pm."
        )
        # Nobody named, and nothing named at all.
        nobody = await ask(browser, "Meeting at Sample Logistics Thursday at 2")
        assert nobody["unsure"] == NO_GUEST
        assert (nobody["booking"]["company_id"], nobody["booking"]["who"]) == (COMPANY, None)
        nothing = await ask(browser, "Book a meeting Thursday at 2")
        assert (nothing["unsure"], nothing["read_back"]) == (
            NO_COMPANY,
            "Book a meeting on Thu 5 Nov at 2:00 pm.",
        )
        assert nothing["booking"]["company_id"] is None
        # A person named with no company comes first, with their company, as on a call.
        alone = await ask(browser, "Meeting with Pat Other Thursday at 2")
        [choice] = alone["person"]["choices"]
        assert (choice["id"], choice["company_key"]) == (PAT_TOO, COMPANY)
        assert (alone["booking"]["contact_id"], alone["booking"]["who"]) == (None, "Pat Other")
    assert await rows(cal) == []


@pytest.mark.integration
async def test_a_time_is_read_on_the_persons_own_clock_in_perth(
    cal: Cal, claude: CommandClaude
) -> None:
    """Choice 44. At 1 am on Thursday in Melbourne it is still 10 pm on Wednesday in Perth:
    "tomorrow" is Thursday for someone in Perth, and 10:30 there is 02:30 UTC."""
    cal.world.clock.now = datetime(2026, 11, 4, 14, 0, tzinfo=UTC)
    await cal.person(features=BOTH)
    await seed(cal)
    cal.fake.zone_name = "W. Australia Standard Time"
    claude.replies = [said("book_meeting", **PAT_AT_LOGISTICS, when="tomorrow", time="10:30")]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        found = await ask(browser, "Meeting with Pat Sample at Sample Logistics tomorrow 10:30")
    booking = found["booking"]
    assert (booking["time_zone"], booking["day"], booking["time"]) == (
        "Australia/Perth",
        "2026-11-05",
        "10:30",
    )
    assert booking["starts_at"] == "2026-11-05T02:30:00Z"
    assert found["read_back"].endswith("on Thu 5 Nov at 10:30 am.")


@pytest.mark.integration
async def test_without_the_tick_or_with_outlook_not_connected_the_card_says_so(
    cal: Cal, claude: CommandClaude
) -> None:
    jo = await cal.person(features=BOTH)
    await cal.person("kim", features=COMPANIES)  # no "Book meetings in Outlook" tick
    await seed(cal)
    book = said("book_meeting", **PAT_AT_LOGISTICS, when="this thursday", time="14:00")
    words = "Meeting with Pat Sample at Sample Logistics Thursday at 2"
    stopped = {**NOTHING_FOUND}
    async with cal.signed_in("kim") as browser:
        claude.replies = [
            book,
            said("move_meeting", company="Sample Logistics"),
            said("cancel_meeting", company="Sample Logistics"),
            said("unknown"),
        ]
        for action in ("book_meeting", "move_meeting", "cancel_meeting"):
            none = await ask(browser, words)
            assert none["action"] == action
            assert none["read_back"] == (
                "You don't have access to Book meetings in Outlook. Ask the Platform admin to "
                "turn it on."
            )
            assert none["booking"] == {"state": "no_access", **stopped}
            assert (none["company"], none["person"], none["unsure"]) == (None, None, None)
        unknown = await ask(browser, "Book me a holiday")
        assert "book a meeting" not in unknown["read_back"]
    asked = len(cal.fake.requests)
    async with cal.signed_in() as browser:
        claude.replies = [book, said("unknown"), book, book, book]
        # The tick, but Outlook isn't connected yet.
        first = await ask(browser, words)
        assert (first["action"], first["read_back"]) == ("book_meeting", CONNECT_FIRST)
        assert first["booking"] == {"state": "not_connected", **stopped}
        assert first["company"] is None  # nothing is looked up for a card that can't be sent
        unknown = await ask(browser, "Book me a holiday")
        assert "book a meeting or open a page" in unknown["read_back"]
        assert len(cal.fake.requests) == asked  # Outlook was never asked
        await cal.connect(browser)
        assert (await ask(browser, words))["booking"]["state"] == "connected"
        # Microsoft refused the saved sign-in: connect again.
        async with cal.factory() as db:
            await db.execute(
                update(Connection).where(Connection.user_id == jo.id).values(status="reconnect")
            )
            await db.commit()
        again = await ask(browser, words)
        assert (again["booking"]["state"], again["read_back"]) == ("reconnect", RECONNECT_WORDS)
        # Calendar isn't set up on this server.
        cal.use(**ASSISTANT_ON, **dict.fromkeys(MS_SETTINGS))
        off = await ask(browser, words)
        assert (off["action"], off["read_back"]) == ("book_meeting", OFF_WORDS)
        assert off["booking"] == {"state": "off", **stopped}
    assert await rows(cal) == []


@pytest.mark.integration
async def test_a_move_finds_my_one_booking_with_the_company_and_moves_nothing(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    await seed(cal)
    claude.replies = [
        said(
            "move_meeting",
            company="Sample Logistics",
            meeting="my 10 am",
            when="12 november",
            when_said="the 12th",
        ),
        said("move_meeting", company="Sample Logistics", when="12 november", time="15:00"),
        said("move_meeting", company="Sample Logistics", time="3 pm", time_said="3"),
        said("move_meeting", company="Sample Logistics"),
        said("move_meeting", company="Sample Logistics", place="online", minutes=30),
    ]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        asked = len(cal.fake.requests)
        found = await ask(browser, "Move my 10 am with Sample Logistics to the 12th")
        assert found["action"] == "move_meeting"
        assert found["read_back"] == (
            f"Move the meeting with {LOGISTICS} on Tue 10 Nov, 10:00 am to Thu 12 Nov."
        )
        booking = found["booking"]
        assert booking["found"] == {
            "id": made["id"],
            "title": f"{LOGISTICS} and Contour",
            "starts_at": "2026-11-09T23:00:00Z",
            "ends_at": "2026-11-10T00:00:00Z",
            "time_zone": "Australia/Melbourne",
            "when_label": "Tue 10 Nov, 10:00 am",
            "place_kind": "their_office",
            "place": ADDRESS,
            "company_id": COMPANY,
            "company_name": LOGISTICS,
            "contact_id": PAT,
            "contact_name": "Pat Sample",
        }
        assert booking["choices"] == [] and found["unsure"] is None
        # Only the day was said: the time stays the booking's own, which the draft works out.
        assert (booking["day"], booking["day_words"]) == ("2026-11-12", "the 12th")
        assert (booking["time"], booking["starts_at"], booking["state"]) == (
            None,
            None,
            "connected",
        )
        assert (found["company"]["found"]["key"], found["person"]) == (COMPANY, None)
        assert "samplelogistics.example" not in str(found)
        assert len(cal.fake.requests) == asked  # the Assistant never asks Outlook
        card = (
            await browser.post(
                DRAFT, json={"booking_id": booking["found"]["id"], "day": booking["day"]}
            )
        ).json()
        assert card["ready"] is True and at(card["starts_at"]) == THURSDAY
        asked = len(cal.fake.requests)
        # A new day and a new time, a new time only, nothing new, and a new place.
        both = await ask(browser, "Move the Sample Logistics meeting to the 12th at 3")
        assert both["read_back"].endswith("to Thu 12 Nov at 3:00 pm.")
        assert both["booking"]["starts_at"] == "2026-11-12T04:00:00Z"
        later = await ask(browser, "Move the Sample Logistics meeting to 3")
        assert later["read_back"].endswith("on Tue 10 Nov, 10:00 am to 3:00 pm.")
        assert (later["booking"]["day"], later["booking"]["time"]) == (None, "15:00")
        assert (later["booking"]["starts_at"], later["unsure"]) == (None, None)
        same = await ask(browser, "Move the Sample Logistics meeting")
        assert same["unsure"] == PICK_NEW_TIME and same["booking"]["found"]["id"] == made["id"]
        place = await ask(browser, "Make the Sample Logistics meeting half an hour online")
        assert place["read_back"].endswith("on Tue 10 Nov, 10:00 am, online, for 30 minutes.")
        assert place["unsure"] is None
        assert (place["booking"]["place_kind"], place["booking"]["minutes"]) == ("online", 30)
        assert len(cal.fake.requests) == asked
    # Nothing moved: the booking and the Outlook event are where they were.
    [row] = await rows(cal)
    assert (row.status, row.starts_at) == ("booked", START)
    [event] = cal.fake.live_events()
    assert event.start == START and cal.fake.invites_sent == 1


@pytest.mark.integration
async def test_several_bookings_are_listed_and_never_picked_and_only_my_own(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    await cal.person("sam", features=BOTH)
    await seed(cal)
    later = {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + timedelta(hours=1))}
    async with cal.signed_in("sam") as other:
        await cal.connect(other)
        sams = await booked(other, send_key="card-key-0009")  # Sam's own, the same company
    claude.replies = [
        said("move_meeting", company="Sample Logistics", when="this friday"),
        said("cancel_meeting", company="Sample Logistics"),
        said("cancel_meeting", company="Sample Logistics", when="12 november"),
        said("cancel_meeting", company="Sample Logistics", time="10:00"),
        said("cancel_meeting", company="Sample Logistics", when="11 november", time="10:00"),
        said("cancel_meeting", when="12 november"),
        said("cancel_meeting"),
        said("move_meeting", company="Sample Lojistics Typo Co", when="this friday"),
    ]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        thursday = await booked(browser, send_key="card-key-0002", **later)
        tuesday = await booked(browser)
        both = [tuesday["id"], thursday["id"]]  # the soonest first
        move = await ask(browser, "Move my meeting with Sample Logistics to Friday")
        assert move["action"] == "move_meeting"
        assert move["read_back"] == f"Move a meeting with {LOGISTICS} to Fri 6 Nov."
        assert move["unsure"] == (
            f"You have 2 upcoming meetings with {LOGISTICS} booked here. Pick the meeting to move."
        )
        assert move["booking"]["found"] is None and ids(move["booking"]["choices"]) == both
        assert [hit["when_label"] for hit in move["booking"]["choices"]] == [
            "Tue 10 Nov, 10:00 am",
            "Thu 12 Nov, 10:00 am",
        ]
        cancel = await ask(browser, "Cancel my meeting with Sample Logistics")
        assert cancel["read_back"] == f"Cancel a meeting with {LOGISTICS}."
        assert cancel["unsure"].endswith("Pick the meeting to cancel.")
        assert cancel["booking"]["found"] is None and ids(cancel["booking"]["choices"]) == both
        # The day that was said names one of them.
        named = await ask(browser, "Cancel the meeting with Sample Logistics on the 12th")
        assert named["read_back"] == (
            f"Cancel the meeting with {LOGISTICS} on Thu 12 Nov, 10:00 am."
        )
        assert named["booking"]["found"]["id"] == thursday["id"]
        assert named["booking"]["choices"] == [] and named["unsure"] is None
        # Both are at 10: the time alone doesn't tell them apart.
        at_ten = await ask(browser, "Cancel my 10 am with Sample Logistics")
        assert at_ten["booking"]["found"] is None and ids(at_ten["booking"]["choices"]) == both
        # A day none of them is on: both are listed, and none is taken.
        wrong = await ask(browser, "Cancel the meeting with Sample Logistics on the 11th at 10")
        assert wrong["unsure"] == (
            f"No upcoming meeting with {LOGISTICS} booked here is on Wed 11 Nov at 10:00 am. "
            "Pick the meeting to cancel."
        )
        assert wrong["booking"]["found"] is None and ids(wrong["booking"]["choices"]) == both
        # No company named: the day names it among all of my bookings.
        by_day = await ask(browser, "Cancel my meeting on the 12th")
        assert by_day["booking"]["found"]["id"] == thursday["id"]
        assert by_day["booking"]["company_id"] is None
        # Nothing named at all: every one of mine, to pick from.
        bare = await ask(browser, "Cancel my meeting")
        assert bare["read_back"] == "Cancel a meeting."
        assert bare["unsure"] == (
            "You have 2 upcoming meetings booked here. Pick the meeting to cancel."
        )
        assert ids(bare["booking"]["choices"]) == both
        # A company that isn't found: my bookings to pick from, never a guess.
        unknown = await ask(browser, "Move my meeting with Sample Lojistics Typo Co to Friday")
        assert unknown["booking"]["found"] is None
        assert ids(unknown["booking"]["choices"]) == both
        for answer in (move, cancel, named, at_ten, wrong, by_day, bare, unknown):
            assert sams["id"] not in str(answer)  # Sam's booking is never listed
    # Nothing was moved or cancelled.
    assert {row.status for row in await rows(cal)} == {"booked"}
    assert cal.fake.cancellations_sent == 0 and len(cal.fake.live_events()) == 3


@pytest.mark.integration
async def test_a_cancel_with_no_booking_says_so_and_lists_my_other_meetings(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    await seed(cal)
    await a_second_company(cal)
    cancel = said("cancel_meeting", company="Sample Logistics")
    claude.replies = [cancel, said("move_meeting"), cancel, said("cancel_meeting"), cancel, cancel]
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        none = await ask(browser, "Cancel my meeting with Sample Logistics")
        assert none["action"] == "cancel_meeting"
        assert none["read_back"] == f"Cancel a meeting with {LOGISTICS}."
        assert none["unsure"] == f"You have no upcoming meeting with {LOGISTICS} booked here."
        assert (none["booking"]["found"], none["booking"]["choices"]) == (None, [])
        assert none["booking"]["state"] == "connected"
        nothing = await ask(browser, "Move my meeting")
        assert (nothing["read_back"], nothing["booking"]["choices"]) == ("Move a meeting.", [])
        assert nothing["unsure"] == NO_BOOKINGS  # no meeting to move, so no new time to ask for
        # A meeting with another company: it is offered, never taken.
        freight = await freight_meeting(browser, "card-key-0003", days=1)
        other = await ask(browser, "Cancel my meeting with Sample Logistics")
        assert other["unsure"] == (
            f"You have no upcoming meeting with {LOGISTICS} booked here. Pick one of your other "
            "meetings."
        )
        assert other["booking"]["found"] is None
        assert ids(other["booking"]["choices"]) == [freight["id"]]
        # My only meeting, but the words didn't name it: it is a choice, not the answer.
        only = await ask(browser, "Cancel my meeting")
        assert only["unsure"] == "Pick the meeting to cancel."
        assert only["booking"]["found"] is None
        assert ids(only["booking"]["choices"]) == [freight["id"]]
        # A cancelled booking and one that has ended are no longer there to cancel.
        mine = await booked(browser)
        found = await ask(browser, "Cancel my meeting with Sample Logistics")
        assert found["booking"]["found"]["id"] == mine["id"]
        assert found["read_back"] == (
            f"Cancel the meeting with {LOGISTICS} on Tue 10 Nov, 10:00 am."
        )
        [row] = [row for row in await rows(cal) if str(row.id) == mine["id"]]
        assert (
            row.status == "booked" and cal.fake.cancellations_sent == 0
        )  # the card cancels nothing
        gone = await browser.post(
            f"{BOOKINGS}/{mine['id']}/cancel", json={"change_key": "cancel-key-01"}
        )
        assert gone.status_code == 200, gone.text
        after = await ask(browser, "Cancel my meeting with Sample Logistics")
        assert after["booking"]["found"] is None
        assert ids(after["booking"]["choices"]) == [freight["id"]]


@pytest.mark.integration
async def test_on_a_meetings_card_send_it_needs_no_request_and_a_time_changes(
    cal: Cal, claude: CommandClaude
) -> None:
    await cal.person(features=BOTH)
    card = {"action": "move_meeting", "boxes": ["day", "time", "place"]}
    claude.replies = [
        said("change", box="time", value="3 pm", time="15:00"),
        said("change", box="day", value="Friday at 3", when="this friday", time="3"),
        said("change", box="place", value="online"),
    ]
    async with cal.signed_in() as browser:
        send = await ask(browser, "Send it.", card=card)
        assert (send["action"], claude.asked) == ("send", [])
        time = await ask(browser, "Make it 3 pm", card=card)
        assert time["change"] == {"box": "time", "value": "3 pm", "day": None, "time": "15:00"}
        assert time["read_back"] == "Change time to 3:00 pm."
        assert "A review card for a meeting to move is open." in claude.asked[0]["prompt"]
        day = await ask(browser, "Make it Friday at 3", card=card)
        assert day["change"] == {
            "box": "day",
            "value": "Friday at 3",
            "day": "2026-11-06",
            "time": "15:00",
        }
        assert day["read_back"] == "Change day to Fri 6 Nov at 3:00 pm."
        place = await ask(browser, "Make it online", card=card)
        assert place["change"] == {"box": "place", "value": "online", "day": None, "time": None}
        for action in ("book_meeting", "cancel_meeting"):
            again = await ask(browser, "send it", card={"action": action, "boxes": ["day"]})
            assert again["action"] == "send"
        # A task has a day and no time of day: a time on its card is left out.
        claude.replies = [
            said("change", box="due", value="Monday at 3", when="this monday", time="15:00")
        ]
        due = await ask(browser, "Make it Monday at 3", card={"action": "task", "boxes": ["due"]})
        assert due["change"] == {
            "box": "due",
            "value": "Monday at 3",
            "day": "2026-11-09",
            "time": None,
        }
        assert due["read_back"] == "Change due to Mon 9 Nov."
    assert len(claude.asked) == 4
