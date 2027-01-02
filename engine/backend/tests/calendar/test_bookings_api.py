"""The booking routes (PLAN-V35 T6-4, choices 42 to 44): the card's draft, book, move, cancel,
finish, one booking and my bookings, with the fake Microsoft and the fake HubSpot.

Every company, person and address here is made up.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from apps.calendar.booking import INVITE_LINE
from apps.calendar.tables import Booking, Connection
from core.booked_meetings import booked_here
from core.hubspot.models import (
    HubSpotCompany,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
)
from core.person_zone import zone_for
from tests.calendar.world import API, BOOK, Cal
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.test_hubspot_activities import COMPANY, DEAL, Waits, contour

pytestmark = pytest.mark.integration

BOOKINGS = f"{API}/bookings"
DRAFT = f"{BOOKINGS}/draft"
CLASH = f"{API}/clash"
PAT, SAM, PAT_TOO = "201", "202", "203"
GUEST = "pat.sample@samplelogistics.example"
START = datetime(2026, 11, 9, 23, 0, tzinfo=UTC)  # Tuesday 10 Nov, 10:00 am in Melbourne
END = START + timedelta(hours=1)
THURSDAY = START + timedelta(days=2)
ADDRESS = "Level 3, 1 Sample Street, Melbourne, VIC 3000"
TITLE = "Sample Logistics Pty Ltd and Contour"


def iso(moment: datetime) -> str:
    return moment.isoformat().replace("+00:00", "Z")


def at(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


async def seed(cal: Cal, hubspot: FakeHubSpot | None = None) -> FakeHubSpot:
    """Sample Logistics in our HubSpot copy, with Pat (an email), Sam (none) and a second Pat,
    and one open deal. The app writes to the fake HubSpot."""
    fake = hubspot or contour()
    cal.world.app.state.hubspot_provider = lambda: fake
    cal.world.app.state.calendar_pause = Waits()
    async with cal.factory() as db:
        db.add(
            HubSpotCompany(
                hubspot_id=COMPANY,
                name="Sample Logistics Pty Ltd",
                source="api",
                street="Level 3, 1 Sample Street",
                city="Melbourne",
                state="VIC",
                postal_code="3000",
            )
        )
        db.add(
            HubSpotDealStage(
                pipeline_id="sales",
                stage_id="qualified",
                pipeline="Sales",
                label="Qualified",
                closed=False,
            )
        )
        await db.flush()
        db.add_all(
            [
                HubSpotContact(
                    hubspot_id=PAT,
                    hubspot_company_id=COMPANY,
                    name="Pat Sample",
                    job_title="Office Manager",
                    email=GUEST,
                ),
                HubSpotContact(hubspot_id=SAM, hubspot_company_id=COMPANY, name="Sam Sample"),
                HubSpotContact(
                    hubspot_id=PAT_TOO,
                    hubspot_company_id=COMPANY,
                    name="Pat Other",
                    email="pat.other@samplelogistics.example",
                ),
                HubSpotDeal(
                    hubspot_deal_id=DEAL,
                    hubspot_company_id=COMPANY,
                    name="Sample Logistics fit-out",
                    pipeline_id="sales",
                    stage_id="qualified",
                    stage="Qualified",
                    source="api",
                ),
            ]
        )
        await db.commit()
    return fake


def a_booking(**changes: Any) -> dict[str, Any]:
    values: dict[str, Any] = {
        "send_key": "card-key-0001",
        "source": "assistant",
        "title": TITLE,
        "starts_at": iso(START),
        "ends_at": iso(END),
        "place_kind": "their_office",
        "place": ADDRESS,
        "company_id": COMPANY,
        "contact_id": PAT,
        "deal_id": DEAL,
    }
    return values | changes


async def booked(browser: httpx.AsyncClient, **changes: Any) -> dict[str, Any]:
    answer = await browser.post(BOOKINGS, json=a_booking(**changes))
    assert answer.status_code == 201, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def rows(cal: Cal) -> list[Booking]:
    async with cal.factory() as db:
        return list(await db.scalars(select(Booking).order_by(Booking.created_at)))


# --- The draft --------------------------------------------------------------------------------


async def test_the_draft_reads_who_when_and_where_and_books_nothing(cal: Cal) -> None:
    """ "Meeting with Pat at Sample Logistics, Tuesday 10, at their office": the guest and their
    email from our copy, the time on my own clock, the place from the company's address."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        answer = await browser.post(
            DRAFT,
            json={"company_id": COMPANY, "who": "pat sample", "day": "next tuesday", "time": "10"},
        )
    assert answer.status_code == 200, answer.text
    card = answer.json()
    assert (card["ready"], card["problems"], card["state"]) == (True, [], "connected")
    assert card["contact"] == {
        "id": PAT,
        "name": "Pat Sample",
        "job_title": "Office Manager",
        "email": GUEST,  # shown to the person about to send the invite, from our copy
        "has_email": True,
    }
    assert card["contact_choices"] == []
    assert card["company"] == {"id": COMPANY, "name": "Sample Logistics Pty Ltd"}
    assert card["deal"] == {"id": DEAL, "name": "Sample Logistics fit-out"}  # its only open deal
    minutes = cal.settings.calendar_meeting_minutes  # nothing was said: the Calendar setting
    assert (at(card["starts_at"]), at(card["ends_at"])) == (
        START,
        START + timedelta(minutes=minutes),
    )
    assert (card["time_zone"], card["when_label"]) == (
        "Australia/Melbourne",
        "Tue 10 Nov, 10:00 am",
    )
    assert card["minutes"] == minutes
    assert (card["place_kind"], card["place"], card["title"]) == ("their_office", ADDRESS, TITLE)
    assert card["invite_text"] == f"{TITLE}\n\nAt your office: {ADDRESS}\n\n{INVITE_LINE}"
    assert (card["clashes"], card["in_past"]) == ([], False)
    assert card["log_to_hubspot"] is True
    # Nothing was saved, and nothing went to Outlook or HubSpot.
    assert await rows(cal) == [] and not cal.fake.live_events() and cal.fake.invites_sent == 0


async def test_the_draft_takes_no_email_and_no_notes_from_the_browser(cal: Cal) -> None:
    """Choice 42: the email is our copy's, and the invite never carries private notes. Neither
    has a field, in the draft or in the booking."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        for extra in ({"email": "someone.else@elsewhere.example"}, {"notes": "They are price shy"}):
            draft = await browser.post(DRAFT, json={"contact_id": PAT, **extra})
            assert draft.status_code == 422, draft.text
            sent = await browser.post(BOOKINGS, json=a_booking(**extra))
            assert sent.status_code == 422, sent.text
    assert await rows(cal) == [] and cal.fake.invites_sent == 0


async def test_a_clash_shows_and_never_stops_the_booking(cal: Cal) -> None:
    """The draft is ready without waiting for Outlook (PLAN-V41 T1-3): the clash check says what
    the time clashes with, and the rep decides."""
    await cal.person()
    await seed(cal)
    cal.fake.add_event("Team catch-up", START + timedelta(minutes=30), END)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        answer = await browser.post(DRAFT, json={"contact_id": PAT, "starts_at": iso(START)})
        card = answer.json()
        assert card["ready"] is True and card["clashes"] == []
        # The company comes from the contact when only the person is known.
        assert card["company"]["id"] == COMPANY
        times = {"starts_at": card["starts_at"], "ends_at": card["ends_at"]}
        checked = await browser.post(CLASH, json={**times, "place_kind": card["place_kind"]})
        [clash] = checked.json()["clashes"]
        assert (clash["title"], clash["travel"]) == ("Team catch-up", False)
        made = await booked(browser)
        assert made["status"] == "booked"


async def test_the_draft_never_asks_outlook(cal: Cal) -> None:
    """The card is ready at once however slow Outlook is (PLAN-V41 T1-3, choice 7). Outlook
    answers nothing here, and its token is due for renewal: no card waits for either."""
    jo = await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        cal.world.clock.advance(minutes=58)  # Outlook's token is about to run out
        asked = len(cal.fake.requests)
        cal.fake.fail("refresh", *["timeout"] * 20)
        cal.fake.fail("events", *["timeout"] * 20)

        async def card(**body: Any) -> dict[str, Any]:
            answer = await browser.post(DRAFT, json=body)
            assert answer.status_code == 200, answer.text
            shown: dict[str, Any] = answer.json()
            assert shown["clashes"] == []  # it stays in the answer, always empty
            return shown

        said = await card(company_id=COMPANY, who="pat sample", day="next tuesday", time="10")
        assert (said["ready"], said["state"], said["time_zone"]) == (
            True,
            "connected",
            "Australia/Melbourne",
        )
        # "Outside your hours" is the settings', by code: 8:30 am to 5:30 pm, a working day.
        for clock, outside in (("08:30", False), ("08:15", True), ("17:00", True)):
            shown = await card(contact_id=PAT, day="next tuesday", time=clock, minutes=60)
            assert (shown["outside_hours"], shown["ready"]) == (outside, True), clock
        saturday = await card(contact_id=PAT, day="14 november", time="10:00")
        assert saturday["outside_hours"] is True
        # With no time yet there is nothing to be outside of.
        assert (await card(contact_id=PAT))["outside_hours"] is False
        # A move's card, the same.
        moving = await card(booking_id=made["id"], day="12 november")
        assert moving["ready"] is True and at(moving["starts_at"]) == THURSDAY
        # A sign-in Microsoft refused before is known from our own table.
        async with cal.factory() as db:
            gone = update(Connection).where(Connection.user_id == jo.id)
            await db.execute(gone.values(status="reconnect", access_token=None))
            await db.commit()
        refused = await card(contact_id=PAT, day="next tuesday", time="10")
        assert (refused["state"], refused["ready"]) == ("reconnect", False)
        assert [problem["code"] for problem in refused["problems"]] == ["outlook_reconnect"]
    assert len(cal.fake.requests) == asked


async def test_the_card_learns_from_the_clash_check_that_the_sign_in_is_gone(cal: Cal) -> None:
    """Nobody has asked Microsoft since it ended the sign-in, so the draft says connected. The
    clash check the card sends beside it finds out, and the next draft says so too."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.world.clock.advance(minutes=58)  # Outlook's token is about to run out
        cal.fake.fail("refresh", "refused")
        body = {"contact_id": PAT, "starts_at": iso(START)}
        assert (await browser.post(DRAFT, json=body)).json()["state"] == "connected"
        checked = await browser.post(CLASH, json={"starts_at": iso(START), "ends_at": iso(END)})
        assert (checked.status_code, checked.json()["state"]) == (200, "reconnect")
        card = (await browser.post(DRAFT, json=body)).json()
        assert (card["state"], card["ready"]) == ("reconnect", False)


async def test_a_name_that_fits_two_people_or_nobody_is_never_picked(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        two = (await browser.post(DRAFT, json={"company_id": COMPANY, "who": "Pat"})).json()
        assert two["contact"] is None and two["ready"] is False
        assert "contact_unclear" in [problem["code"] for problem in two["problems"]]
        assert {person["name"] for person in two["contact_choices"]} == {"Pat Sample", "Pat Other"}
        nobody = (await browser.post(DRAFT, json={"company_id": COMPANY, "who": "Zed"})).json()
        assert nobody["contact"] is None
        assert "contact_not_found" in [problem["code"] for problem in nobody["problems"]]
        assert len(nobody["contact_choices"]) == 3  # the company's people, to pick from
        # Half a word is no fit: "Sam" is Sam Sample, never "Pat Sample".
        sam = (await browser.post(DRAFT, json={"company_id": COMPANY, "who": "Sam"})).json()
        assert sam["contact"]["id"] == SAM
        # With no company, only a whole name counts, across our copy.
        whole = (await browser.post(DRAFT, json={"who": "Pat Other"})).json()
        assert whole["contact"]["id"] == PAT_TOO and whole["company"]["id"] == COMPANY


async def test_a_guest_with_no_email_stops_the_draft_and_the_booking(cal: Cal) -> None:
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = (await browser.post(DRAFT, json={"contact_id": SAM, "starts_at": iso(START)})).json()
        assert card["ready"] is False
        assert (card["contact"]["email"], card["contact"]["has_email"]) == (None, False)
        [problem] = card["problems"]
        assert problem["code"] == "guest_no_email" and "Sam Sample has no email" in problem["words"]
        answer = await browser.post(BOOKINGS, json=a_booking(contact_id=SAM))
    assert answer.status_code == 409 and answer.json()["code"] == "guest_no_email"
    assert answer.headers["content-type"].startswith("application/problem+json")
    # Nothing was booked anywhere.
    assert await rows(cal) == [] and not cal.fake.live_events() and not fake.meetings


async def test_a_day_or_a_time_that_is_missing_or_passed_is_never_guessed(cal: Cal) -> None:
    await cal.person()
    await seed(cal)

    async def codes(browser: httpx.AsyncClient, **body: Any) -> list[str]:
        answer = await browser.post(DRAFT, json={"contact_id": PAT, **body})
        assert answer.status_code == 200, answer.text
        assert answer.json()["ready"] is False
        return [problem["code"] for problem in answer.json()["problems"]]

    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert await codes(browser, day="next tuesday") == ["time_missing"]
        assert await codes(browser, time="10am") == ["day_missing"]
        assert await codes(browser) == ["day_missing", "time_missing"]
        assert await codes(browser, day="december", time="10") == ["day_unreadable"]
        assert await codes(browser, day="3 november 2026", time="10") == ["day_unreadable"]
        assert await codes(browser, day="next tuesday", time="after lunch") == ["time_unreadable"]
        past = cal.world.clock.now - timedelta(minutes=1)
        assert await codes(browser, starts_at=iso(past)) == ["in_past"]
        # And the booking itself refuses a time that has passed, or a meeting that is too long.
        gone = await browser.post(
            BOOKINGS, json=a_booking(starts_at=iso(past), ends_at=iso(past + timedelta(hours=1)))
        )
        assert gone.status_code == 409 and gone.json()["code"] == "in_past"
        long = await browser.post(BOOKINGS, json=a_booking(ends_at=iso(START + timedelta(hours=9))))
        assert long.status_code == 422
    assert await rows(cal) == [] and cal.fake.invites_sent == 0


async def test_a_time_is_read_on_my_own_clock_in_perth(cal: Cal) -> None:
    """Choice 44: 10:00 for someone in Perth is 02:00 UTC, three hours after Melbourne's."""
    await cal.person()
    await seed(cal)
    cal.fake.zone_name = "W. Australia Standard Time"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = (
            await browser.post(DRAFT, json={"contact_id": PAT, "day": "next tuesday", "time": "10"})
        ).json()
        assert card["time_zone"] == "Australia/Perth"
        assert at(card["starts_at"]) == datetime(2026, 11, 10, 2, 0, tzinfo=UTC)
        assert card["when_label"] == "Tue 10 Nov, 10:00 am"
        made = await booked(browser, starts_at=card["starts_at"], ends_at=card["ends_at"])
        assert (made["time_zone"], made["when_label"]) == (
            "Australia/Perth",
            "Tue 10 Nov, 10:00 am",
        )


async def test_a_meeting_across_midnight_utc_keeps_its_own_day(cal: Cal) -> None:
    """8:00 am on Tuesday in Melbourne is 9:00 pm on Monday in UTC: the day shown, and the day
    "tomorrow" counts from, are Melbourne's."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = (
            await browser.post(DRAFT, json={"contact_id": PAT, "day": "10 november", "time": "8am"})
        ).json()
        assert at(card["starts_at"]) == datetime(2026, 11, 9, 21, 0, tzinfo=UTC)
        assert card["when_label"] == "Tue 10 Nov, 8:00 am"
        # Said at 7:00 am on Thursday 5 Nov in Melbourne (still Wednesday in UTC): tomorrow is
        # Friday the 6th.
        said = (
            await browser.post(
                DRAFT,
                json={
                    "contact_id": PAT,
                    "day": "tomorrow",
                    "time": "9:30",
                    "said_at": "2026-11-04T20:00:00Z",
                },
            )
        ).json()
        assert said["when_label"] == "Fri 6 Nov, 9:30 am"
        assert at(said["starts_at"]) == datetime(2026, 11, 5, 22, 30, tzinfo=UTC)


async def test_someone_not_connected_gets_the_card_with_what_to_do(cal: Cal) -> None:
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        card = (await browser.post(DRAFT, json={"contact_id": PAT, "starts_at": iso(START)})).json()
        assert (card["state"], card["ready"]) == ("not_connected", False)
        assert [problem["code"] for problem in card["problems"]] == ["outlook_not_connected"]
        answer = await browser.post(BOOKINGS, json=a_booking())
    assert answer.status_code == 409 and answer.json()["code"] == "outlook_not_connected"
    assert await rows(cal) == []


# --- Book, and my bookings ------------------------------------------------------------------------


async def test_a_booking_goes_to_outlook_and_hubspot_once_and_never_shows_the_email(
    cal: Cal,
) -> None:
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        assert (made["status"], made["hubspot_state"], made["needs_finish"]) == (
            "booked",
            "done",
            False,
        )
        assert made["contact"] == {"id": PAT, "name": "Pat Sample"}
        assert made["company"] == {"id": COMPANY, "name": "Sample Logistics Pty Ltd"}
        assert (made["when_label"], made["source"]) == ("Tue 10 Nov, 10:00 am", "assistant")
        assert made["follow_up"] == "none" and made["error"] is None
        # Outlook has the event with the guest, and the invite's text is built by code.
        [event] = cal.fake.live_events()
        assert event.guests == [GUEST] and cal.fake.invites_sent == 1
        assert event.body == f"{TITLE}\n\nAt your office: {ADDRESS}\n\n{INVITE_LINE}"
        # HubSpot has the meeting, linked once.
        [meeting] = fake.meetings.values()
        assert (meeting.companies, meeting.contacts, meeting.deals) == ((COMPANY,), (PAT,), (DEAL,))
        assert made["hubspot_meeting_id"] == meeting.id

        # A second click with the same key books nothing new.
        again = await browser.post(BOOKINGS, json=a_booking())
        assert again.status_code == 200 and again.json()["id"] == made["id"]
        assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
        assert len(fake.meetings) == 1 and len(await rows(cal)) == 1

        one = await browser.get(f"{BOOKINGS}/{made['id']}")
        assert one.status_code == 200 and one.json() == again.json()
        page = (await browser.get(BOOKINGS)).json()
        assert (page["total"], [item["id"] for item in page["items"]]) == (1, [made["id"]])
        assert (await browser.get(BOOKINGS, params={"when": "past"})).json()["total"] == 0
        # The guest's email is in no booking answer.
        for answer in (again, one):
            assert GUEST not in answer.text and "email" not in answer.json()["contact"]
        assert GUEST not in (await browser.get(BOOKINGS)).text
    # Our copy of HubSpot's meetings has it at once, so Meetings shows it without a wait.
    async with cal.factory() as db:
        copy = await db.get(HubSpotMeeting, made["hubspot_meeting_id"])
    assert copy is not None and copy.starts_at == START


async def test_the_core_reads_booked_here_and_my_time_zone_from_calendar(cal: Cal) -> None:
    """Calendar's own hooks, through the app's list of projects: Meetings' "Booked here" mark,
    and the time zone a call note's meeting is read in."""
    jo = await cal.person()
    pat = await cal.person("pat")
    await seed(cal)
    cal.fake.zone_name = "W. Australia Standard Time"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
    specs = cal.world.app.state.apps
    async with cal.factory() as db:
        mine = made["hubspot_meeting_id"]
        assert await booked_here(db, specs, [mine, "7777"]) == {mine}
        assert (await zone_for(db, specs, jo.id)).key == "Australia/Perth"
        # Someone who never connected is read in Melbourne.
        assert (await zone_for(db, specs, pat.id)).key == "Australia/Melbourne"


async def test_only_the_person_who_booked_sees_or_changes_a_booking(cal: Cal) -> None:
    """Someone else's booking is as if it weren't there: 404, for a teammate and for an Admin."""
    await cal.person()
    await cal.person("sam")
    await cal.person("ada", role="admin")
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
    one = f"{BOOKINGS}/{made['id']}"
    move = {
        "change_key": "move-key-0001",
        "starts_at": iso(THURSDAY),
        "ends_at": iso(THURSDAY + timedelta(hours=1)),
    }
    for login in ("sam", "ada"):
        async with cal.signed_in(login) as other:
            await cal.connect(other)
            assert (await other.get(BOOKINGS)).json()["total"] == 0
            answers = [
                await other.get(one),
                await other.get(f"{one}/brief"),
                await other.post(f"{one}/move", json=move),
                await other.post(f"{one}/cancel", json={"change_key": "cancel-key-01"}),
                await other.post(f"{one}/finish"),
                await other.post(f"{one}/follow-up/sort", json={"text": "It went well."}),
                await other.post(f"{one}/follow-up/send", json={"notes": "It went well."}),
                await other.post(f"{one}/follow-up/skip"),
            ]
            assert [answer.status_code for answer in answers] == [404] * 8, login
            assert {answer.json()["code"] for answer in answers} == {"booking_not_found"}
            # A draft that moves someone else's booking finds no booking either.
            card = (await other.post(DRAFT, json={"booking_id": made["id"]})).json()
            assert "booking_not_found" in [problem["code"] for problem in card["problems"]]
            assert card["contact"] is None and card["title"] != TITLE
    [row] = await rows(cal)
    assert (row.status, row.starts_at) == ("booked", START)
    assert len(cal.fake.live_events()) == 1


async def test_the_routes_need_the_tick_and_a_viewer_changes_nothing(cal: Cal) -> None:
    await cal.person("sam", features=())
    await cal.person("vee", role="viewer")
    await seed(cal)
    async with cal.signed_in("sam") as browser:
        assert (await browser.get(BOOKINGS)).status_code == 403
        assert (await browser.post(DRAFT, json={})).status_code == 403
        assert (await browser.post(BOOKINGS, json=a_booking())).status_code == 403
    async with cal.signed_in("vee") as browser:
        assert (await browser.get(BOOKINGS)).status_code == 200
        for answer in (
            await browser.post(DRAFT, json={}),
            await browser.post(BOOKINGS, json=a_booking()),
        ):
            assert answer.status_code == 403 and answer.json()["code"] == "viewer_read_only"
    assert await rows(cal) == []
    assert BOOK == "calendar.book"


# --- Move, cancel, finish -------------------------------------------------------------------------


async def test_a_move_changes_outlook_and_hubspot_once_and_a_cancel_ends_it(cal: Cal) -> None:
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        one = f"{BOOKINGS}/{made['id']}"
        # The move's own draft: the people, the place and the title are kept.
        card = (
            await browser.post(DRAFT, json={"booking_id": made["id"], "day": "12 november"})
        ).json()
        assert card["ready"] is True and card["clashes"] == []
        assert at(card["starts_at"]) == THURSDAY  # the day said, at the time it had
        assert (card["contact"]["id"], card["title"], card["place"]) == (PAT, TITLE, ADDRESS)
        # Half an hour later on its own day, the meeting would overlap only itself. With the
        # booking's id, its own event is left out.
        half_past = START + timedelta(minutes=30)
        times = {"starts_at": iso(half_past), "ends_at": iso(half_past + timedelta(hours=1))}
        alone = (await browser.post(CLASH, json=times)).json()
        assert [item["title"] for item in alone["clashes"]] == [TITLE]
        moving = await browser.post(CLASH, json={**times, "booking_id": made["id"]})
        assert moving.status_code == 200 and moving.json()["clashes"] == []
        move = {
            "change_key": "move-key-0001",
            "starts_at": card["starts_at"],
            "ends_at": card["ends_at"],
        }
        moved = await browser.post(f"{one}/move", json=move)
        assert moved.status_code == 200, moved.text
        assert (moved.json()["status"], moved.json()["hubspot_state"]) == ("moved", "done")
        assert moved.json()["when_label"] == "Thu 12 Nov, 10:00 am"
        [event] = cal.fake.live_events()
        assert event.start == THURSDAY and cal.fake.invites_sent == 1  # the same invite, moved
        [meeting] = fake.meetings.values()
        assert meeting.properties["hs_meeting_outcome"] == "RESCHEDULED"
        # A second click of the same move changes nothing.
        before = list(fake.calls)
        again = await browser.post(f"{one}/move", json=move)
        assert again.status_code == 200 and again.json()["status"] == "moved"
        assert [c for c in fake.calls[len(before) :] if c.startswith(("create_", "update_"))] == []
        # A move into the past is refused, and the meeting stays where it was.
        past = cal.world.clock.now - timedelta(hours=2)
        gone = await browser.post(
            f"{one}/move",
            json={
                "change_key": "move-key-0002",
                "starts_at": iso(past),
                "ends_at": iso(past + timedelta(hours=1)),
            },
        )
        assert gone.status_code == 409 and gone.json()["code"] == "in_past"

        cancelled = await browser.post(f"{one}/cancel", json={"change_key": "cancel-key-01"})
        assert cancelled.status_code == 200, cancelled.text
        assert (cancelled.json()["status"], cancelled.json()["hubspot_state"]) == (
            "cancelled",
            "done",
        )
        assert cancelled.json()["cancelled_at"] is not None
        assert cal.fake.live_events() == []
        assert meeting.properties["hs_meeting_outcome"] == "CANCELED"
        # Cancelled twice is cancelled once, and a cancelled meeting can't be moved.
        twice = await browser.post(f"{one}/cancel", json={"change_key": "cancel-key-02"})
        assert twice.status_code == 200 and cal.fake.cancellations_sent == 1
        late = await browser.post(f"{one}/move", json={**move, "change_key": "move-key-0003"})
        assert late.status_code == 409 and late.json()["code"] == "booking_cancelled"
        card = (await browser.post(DRAFT, json={"booking_id": made["id"]})).json()
        assert "booking_cancelled" in [problem["code"] for problem in card["problems"]]
        page = (await browser.get(BOOKINGS)).json()
        assert page["total"] == 0  # not upcoming any more
        assert (await browser.get(BOOKINGS, params={"when": "past"})).json()["total"] == 1


async def test_a_booking_outlook_never_answered_is_finished_without_a_second_invite(
    cal: Cal,
) -> None:
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")  # the look fails too
        made = await booked(browser)
        assert (made["status"], made["needs_finish"]) == ("sending", True)
        assert "can't be booked twice" in made["error"] and not fake.meetings
        done = await browser.post(f"{BOOKINGS}/{made['id']}/finish")
        assert done.status_code == 200, done.text
        assert (done.json()["status"], done.json()["hubspot_state"]) == ("booked", "done")
        assert done.json()["needs_finish"] is False
        # Pressed again: nothing more.
        await browser.post(f"{BOOKINGS}/{made['id']}/finish")
    assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
    assert len(fake.meetings) == 1


# --- A refusal says whether the booking is kept (PLAN-V41 T1-2) -----------------------------------


def made_event(cal: Cal) -> str:
    """Outlook's id for the one event there is."""
    [event] = cal.fake.events.values()
    return event.id


def refusal(answer: httpx.Response, status: int, code: str) -> str | None:
    """Checks that Outlook's refusal is this one, and gives the `booking_id` it carries."""
    assert (answer.status_code, answer.json()["code"]) == (status, code), answer.text
    assert answer.headers["content-type"].startswith("application/problem+json")
    found: str | None = answer.json().get("booking_id")
    return found


async def test_a_booking_outlook_refused_is_kept_and_the_answer_says_which(cal: Cal) -> None:
    """Outlook said no: the row waits in Calendar, and each answer about it carries its id, until
    Finish gets it in."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "403", "403", "403")
        kept = refusal(await browser.post(BOOKINGS, json=a_booking()), 503, "outlook_unavailable")
        [row] = await rows(cal)
        assert kept == str(row.id)
        waiting = (await browser.get(f"{BOOKINGS}/{kept}")).json()
        assert (waiting["status"], waiting["needs_finish"]) == ("failed", True)
        # "Try again" sends the same booking, and Outlook says no again.
        again = await browser.post(BOOKINGS, json=a_booking())
        assert refusal(again, 503, "outlook_unavailable") == kept
        # So does Finish, from Calendar.
        finish = f"{BOOKINGS}/{kept}/finish"
        assert refusal(await browser.post(finish), 503, "outlook_unavailable") == kept
        # Then the sign-in goes: the booking is still kept, and the answer still says so.
        cal.world.clock.advance(minutes=58)  # Outlook's token is about to run out
        cal.fake.fail("refresh", "refused")
        assert refusal(await browser.post(finish), 409, "outlook_reconnect") == kept
        again = await browser.post(BOOKINGS, json=a_booking())
        assert refusal(again, 409, "outlook_reconnect") == kept
        await cal.connect(browser)
        done = await browser.post(finish)
        assert done.status_code == 200 and done.json()["status"] == "booked"
        assert "booking_id" not in done.json()
    assert cal.fake.invites_sent == 1 and len(await rows(cal)) == 1


async def test_a_refusal_with_nothing_kept_carries_no_booking(cal: Cal) -> None:
    """Outlook couldn't be asked before anything was saved, or the sign-in was refused before
    Outlook took anything: nothing waits in Calendar, and the answer doesn't say it does."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        early = await browser.post(BOOKINGS, json=a_booking())
        assert refusal(early, 409, "outlook_not_connected") is None
        await cal.connect(browser)
        cal.world.clock.advance(minutes=58)  # Outlook's token is about to run out
        cal.fake.fail("refresh", "timeout", "timeout", "timeout")
        down = await browser.post(BOOKINGS, json=a_booking())
        assert refusal(down, 503, "outlook_unavailable") is None
        cal.fake.failures.clear()
        cal.fake.fail("create", "401")
        cal.fake.fail("refresh", "refused")
        gone = await browser.post(BOOKINGS, json=a_booking())
        assert refusal(gone, 409, "outlook_reconnect") is None
        assert (await browser.get(BOOKINGS, params={"when": "all"})).json()["total"] == 0
    assert await rows(cal) == [] and cal.fake.invites_sent == 0


async def test_a_refused_move_or_cancel_leaves_the_meeting_as_it_was(cal: Cal) -> None:
    """Nothing of it waits in Calendar, so the answer carries no booking."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        one = f"{BOOKINGS}/{made['id']}"
        move = {
            "change_key": "move-key-0001",
            "starts_at": iso(THURSDAY),
            "ends_at": iso(THURSDAY + timedelta(hours=1)),
        }
        cancel = {"change_key": "cancel-key-01"}
        cal.fake.fail("move", "403")
        refused = await browser.post(f"{one}/move", json=move)
        assert refusal(refused, 503, "outlook_unavailable") is None
        cal.fake.fail("cancel", "403")
        refused = await browser.post(f"{one}/cancel", json=cancel)
        assert refusal(refused, 503, "outlook_unavailable") is None
        now = (await browser.get(one)).json()
        assert (now["status"], now["needs_finish"], at(now["starts_at"])) == (
            "booked",
            False,
            START,
        )
        # The same move and the same cancel again, once Outlook takes them.
        assert (await browser.post(f"{one}/move", json=move)).json()["status"] == "moved"
        assert (await browser.post(f"{one}/cancel", json=cancel)).json()["status"] == "cancelled"


@pytest.mark.parametrize("change", ["move", "cancel"])
async def test_a_change_outlook_never_confirmed_is_not_forgotten_when_its_retry_is_refused(
    cal: Cal, change: str
) -> None:
    """Outlook moved (or cancelled) the meeting and told the guest, but its answer never came.
    "Try again" and Finish are refused. Contour can't know if the first one landed, so it still
    waits in Calendar, and each answer says so. (It was forgotten before PLAN-V41: Contour showed
    the old time while the guest had the new one.)"""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        one = f"{BOOKINGS}/{made['id']}"
        body: dict[str, Any] = {"change_key": "change-key-0001"}
        if change == "move":
            body |= {"starts_at": iso(THURSDAY), "ends_at": iso(THURSDAY + timedelta(hours=1))}
        cal.fake.fail(change, "timeout_after")
        cal.fake.fail("get", "timeout", "timeout", "timeout")  # the look fails too
        unsure = await browser.post(f"{one}/{change}", json=body)
        assert unsure.status_code == 200 and unsure.json()["needs_finish"] is True

        # A move looks at the event first, and a cancel is sent again: Outlook refuses either.
        retried = "get" if change == "move" else "cancel"
        cal.fake.fail(retried, "403")
        again = await browser.post(f"{one}/{change}", json=body)
        assert refusal(again, 503, "outlook_unavailable") == made["id"]
        cal.fake.fail(retried, "401")
        cal.fake.fail("refresh", "refused")
        finish = await browser.post(f"{one}/finish")
        assert refusal(finish, 409, "outlook_reconnect") == made["id"]
        finish = await browser.post(f"{one}/finish")  # and while nobody is connected
        assert refusal(finish, 409, "outlook_reconnect") == made["id"]
        assert (await browser.get(one)).json()["needs_finish"] is True

        await cal.connect(browser)
        done = await browser.post(f"{one}/finish")
        assert done.status_code == 200, done.text
        assert done.json()["needs_finish"] is False
        if change == "move":
            assert (done.json()["status"], at(done.json()["starts_at"])) == ("moved", THURSDAY)
            assert cal.fake.count(f"PATCH /v1.0/me/events/{made_event(cal)}") == 1
        else:
            assert done.json()["status"] == "cancelled" and cal.fake.cancellations_sent == 1


async def test_the_contract_has_what_the_booking_card_reads(cal: Cal) -> None:
    schema = cal.world.app.openapi()
    shapes, paths = schema["components"]["schemas"], schema["paths"]
    assert shapes["ClashIn"]["properties"]["booking_id"]["anyOf"][0]["format"] == "uuid"
    assert "booking_id" not in shapes["ClashIn"]["required"]
    assert (
        "waits in Calendar" in shapes["ProblemDetails"]["properties"]["booking_id"]["description"]
    )
    for path in ("/bookings", "/bookings/{booking_id}/finish"):
        refused = paths[f"{API}{path}"]["post"]["responses"]["503"]
        assert "`booking_id`" in refused["description"]
        [body] = refused["content"].values()
        assert body["schema"]["$ref"].endswith("/ProblemDetails")
    [fresh] = [
        item for item in paths[f"{API}/week"]["get"]["parameters"] if item["name"] == "fresh"
    ]
    assert fresh["required"] is False and fresh["schema"]["default"] is False


async def test_hubspot_being_off_keeps_the_booking_and_says_so(cal: Cal) -> None:
    await cal.person()
    fake = await seed(cal, contour(writes=False))
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser)
        assert (made["status"], made["hubspot_state"], made["needs_finish"]) == (
            "booked",
            "waiting",
            True,
        )
        assert "HubSpot" in made["error"] and cal.fake.invites_sent == 1 and not fake.meetings
        # "Also log in HubSpot" off for one booking: nothing is left to finish.
        plain = await booked(
            browser,
            send_key="card-key-0002",
            log_to_hubspot=False,
            starts_at=iso(THURSDAY),
            ends_at=iso(THURSDAY + timedelta(hours=1)),
        )
        assert (plain["hubspot_state"], plain["needs_finish"]) == ("off", False)
