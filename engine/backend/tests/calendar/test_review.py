"""What the review of Calendar found (PLAN-V35 T6-10), each with the case that showed it: a
morning time from the card's time box, a send key used again with other details, a note's
meeting booked on another device, a follow-up after a move HubSpot didn't take, a follow-up
task from someone with no HubSpot user, a contact from another company, a booking HubSpot can
never take, a second send that looks before it posts, and a sign-in nobody finished.

Every company, person and address here is made up.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from apps.calendar import app as calendar_app
from apps.calendar import connection_store, follow_up
from core.auth.models import User
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotMeeting
from tests.calendar.test_before_and_after import (
    book_at,
    ended,
    items_for,
    jo,
    soon,
    the_booking,
)
from tests.calendar.test_bookings_api import (
    BOOKINGS,
    DRAFT,
    PAT,
    START,
    THURSDAY,
    a_booking,
    at,
    booked,
    iso,
    rows,
    seed,
)
from tests.calendar.world import API, Cal
from tests.core.test_hubspot_activities import COMPANY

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


# --- 3. The same send key with new details never books the old meeting --------------------------

CREATE = "POST /v1.0/me/events"


def on_thursday(**changes: Any) -> dict[str, Any]:
    return a_booking(starts_at=iso(THURSDAY), ends_at=iso(THURSDAY + timedelta(hours=1)), **changes)


async def test_a_send_outlook_never_saw_leaves_no_row_so_the_key_books_the_new_details(
    cal: Cal,
) -> None:
    """Outlook answers 401 mid-booking and the refresh is refused: 409 `outlook_reconnect`, and
    the card opens again. The person reconnects, changes Tuesday to Thursday and sends with the
    same key: Outlook gets Thursday. (The row was kept as `failed` before, so Tuesday went.)"""
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "401")
        cal.fake.fail("refresh", "refused")
        refused = await browser.post(BOOKINGS, json=a_booking())
        assert (refused.status_code, refused.json()["code"]) == (409, "outlook_reconnect")
        # Nothing reached Outlook, so nothing is kept: no row to finish, and no old details.
        assert await rows(cal) == [] and not cal.fake.live_events()
        assert (await browser.get(BOOKINGS)).json()["total"] == 0

        await cal.connect(browser)
        again = await browser.post(BOOKINGS, json=on_thursday())
        assert again.status_code == 201, again.text
        assert (again.json()["status"], at(again.json()["starts_at"])) == ("booked", THURSDAY)
    [event] = cal.fake.live_events()
    assert event.start == THURSDAY and cal.fake.invites_sent == 1
    [meeting] = fake.meetings.values()
    assert meeting.properties["hs_meeting_start_time"] == str(int(THURSDAY.timestamp()) * 1000)
    assert len(await rows(cal)) == 1


async def test_a_refused_booking_sent_again_with_new_details_is_a_new_booking(cal: Cal) -> None:
    """Outlook refused the first send (the row is `failed`: no invite went). The same key with
    other details books those, under a new row and a new id for Outlook, and the refused one is
    gone. The same details again are the same row, sent again."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "403")
        first = await browser.post(BOOKINGS, json=a_booking())
        assert (first.status_code, first.json()["code"]) == (503, "outlook_unavailable")
        [failed] = await rows(cal)
        assert failed.status == "failed" and failed.starts_at == START

        again = await browser.post(BOOKINGS, json=on_thursday(title="Fit-out chat"))
        assert again.status_code == 201, again.text  # this send booked it
        made = again.json()
        assert (made["status"], made["title"], at(made["starts_at"])) == (
            "booked",
            "Fit-out chat",
            THURSDAY,
        )
        assert made["id"] != str(failed.id)
        # A third send with the key: the booked one, as it is. Nothing new.
        third = await browser.post(BOOKINGS, json=a_booking())
        assert third.status_code == 200 and third.json()["id"] == made["id"]
    [event] = cal.fake.live_events()
    assert (event.start, event.subject, event.transaction_id) == (
        THURSDAY,
        "Fit-out chat",
        made["id"],
    )
    assert cal.fake.invites_sent == 1 and [str(row.id) for row in await rows(cal)] == [made["id"]]


async def test_a_refused_booking_sent_again_as_it_was_says_it_is_booked_now(cal: Cal) -> None:
    """Try again after Outlook refused: the same row goes again, and the answer is 201 (this
    send booked it), not 200 ("already booked, nothing new was sent")."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "403")
        assert (await browser.post(BOOKINGS, json=a_booking())).status_code == 503
        [failed] = await rows(cal)
        again = await browser.post(BOOKINGS, json=a_booking())
        assert again.status_code == 201 and again.json()["id"] == str(failed.id)
        assert again.json()["status"] == "booked" and cal.fake.invites_sent == 1


async def test_a_booking_on_its_way_keeps_its_details_and_a_resend_looks_before_it_posts(
    cal: Cal,
) -> None:
    """Outlook made the event and never answered (`sending`). The same key with other details
    is refused in plain words: the first details may be in Outlook already. The same details
    again look in the calendar first and find the event, so Outlook gets one POST in all."""
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")  # the look fails too
        made = await booked(browser)
        assert made["status"] == "sending" and cal.fake.count(CREATE) == 1

        other = await browser.post(BOOKINGS, json=on_thursday())
        assert (other.status_code, other.json()["code"]) == (409, "booking_unfinished")
        assert "Finish" in other.json()["detail"]
        [row] = await rows(cal)
        assert (row.status, row.starts_at) == ("sending", START)  # as first sent
        assert cal.fake.count(CREATE) == 1  # nothing went to Outlook for the refusal

        again = await browser.post(BOOKINGS, json=a_booking())
        assert again.status_code == 201, again.text
        assert (again.json()["id"], again.json()["status"]) == (made["id"], "booked")
    # It looked first and found the event by the booking's own id: no second POST.
    assert cal.fake.count(CREATE) == 1
    assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
    assert len(fake.meetings) == 1


async def test_finish_looks_before_it_posts_and_posts_when_nothing_is_there(cal: Cal) -> None:
    """Finish on a `sending` booking: Outlook never got the first POST (a timeout before the
    work), so the look finds nothing and one more POST makes the event, once."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "timeout")  # nothing was made
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        made = await booked(browser)
        assert made["status"] == "sending" and not cal.fake.live_events()
        done = await browser.post(f"{BOOKINGS}/{made['id']}/finish")
        assert done.status_code == 200 and done.json()["status"] == "booked"
    assert cal.fake.count(CREATE) == 2  # the first that timed out, and one after the look
    assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1


async def test_a_booking_on_its_way_is_kept_when_outlook_needs_reconnecting(cal: Cal) -> None:
    """A `sending` booking may be in Outlook already, so a resend that finds the sign-in gone
    keeps it (it is never deleted, and never called refused). After reconnecting, Finish finds
    the event: one invite."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        made = await booked(browser)
        assert made["status"] == "sending"
        cal.fake.fail("events", "401")
        cal.fake.fail("refresh", "refused")
        gone = await browser.post(f"{BOOKINGS}/{made['id']}/finish")
        assert (gone.status_code, gone.json()["code"]) == (409, "outlook_reconnect")
        [row] = await rows(cal)
        assert row.status == "sending" and "Connect your Outlook calendar again" in (
            row.error or ""
        )
        await cal.connect(browser)
        done = await browser.post(f"{BOOKINGS}/{made['id']}/finish")
        assert done.status_code == 200 and done.json()["status"] == "booked"
    assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1


async def test_a_new_booking_outlook_may_have_made_is_kept_when_the_sign_in_then_goes(
    cal: Cal,
) -> None:
    """The first POST made the event and its answer never came; the look after it finds the
    sign-in gone. The row is new, but the event may be in Outlook: it is kept as `sending`,
    never deleted, so Finish finds the event after reconnecting and no second invite goes."""
    await cal.person()
    await seed(cal)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "401")
        cal.fake.fail("refresh", "refused")
        gone = await browser.post(BOOKINGS, json=a_booking())
        assert (gone.status_code, gone.json()["code"]) == (409, "outlook_reconnect")
        [row] = await rows(cal)
        assert row.status == "sending" and len(cal.fake.live_events()) == 1
        await cal.connect(browser)
        done = await browser.post(BOOKINGS, json=a_booking())
        assert done.status_code == 201 and done.json()["id"] == str(row.id)
        assert done.json()["status"] == "booked"
    assert cal.fake.count(CREATE) == 1 and cal.fake.invites_sent == 1


# --- 6c. The guest belongs to the company -------------------------------------------------------

OTHER_COMPANY, STRAY, LOOSE = "9002", "301", "302"


async def test_a_contact_known_to_be_with_another_company_is_refused(cal: Cal) -> None:
    """`POST /bookings` took any contact with any company. A contact our copy links to a
    different company is refused (422), in the draft too. One with no company link in our copy
    is let through: a thin copy never stops a real booking."""
    await cal.person()
    fake = await seed(cal)
    async with cal.factory() as db:
        db.add(HubSpotCompany(hubspot_id=OTHER_COMPANY, name="Northwind", source="api"))
        await db.flush()
        db.add_all(
            [
                HubSpotContact(
                    hubspot_id=STRAY,
                    hubspot_company_id=OTHER_COMPANY,
                    name="Jo Sample",
                    email="jo.sample@northwind.example",
                ),
                HubSpotContact(
                    hubspot_id=LOOSE, name="Kim Sample", email="kim.sample@example.test"
                ),
            ]
        )
        await db.commit()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        card = (
            await browser.post(
                DRAFT, json={"company_id": COMPANY, "contact_id": STRAY, "starts_at": iso(START)}
            )
        ).json()
        assert card["ready"] is False
        [problem] = card["problems"]
        assert problem["code"] == "contact_not_at_company"
        assert "Jo Sample" in problem["words"] and "Sample Logistics Pty Ltd" in problem["words"]

        refused = await browser.post(BOOKINGS, json=a_booking(contact_id=STRAY, deal_id=None))
        assert (refused.status_code, refused.json()["code"]) == (422, "contact_not_at_company")
        assert "Jo Sample" in refused.json()["detail"]
        assert await rows(cal) == [] and not cal.fake.live_events() and not fake.meetings

        # No company link in our copy: the booking goes, on the company that was sent.
        loose = await browser.post(
            BOOKINGS, json=a_booking(send_key="card-key-0002", contact_id=LOOSE)
        )
        assert loose.status_code == 201, loose.text
        assert loose.json()["company"]["id"] == COMPANY
        ready = (
            await browser.post(
                DRAFT, json={"company_id": COMPANY, "contact_id": LOOSE, "starts_at": iso(START)}
            )
        ).json()
        assert ready["ready"] is True
    async with cal.factory() as db:
        assert len((await db.scalars(select(HubSpotContact))).all()) == 5


# --- 4. A booking says which note it came from ---------------------------------------------------


async def test_a_booking_says_which_call_note_it_came_from(cal: Cal) -> None:
    """The note card asks "is this note's meeting booked?" on every device. The answer was
    only in the browser that booked it: the booking, alone and in the list, now carries the
    note's id (`source_ref`). One booked from the Calendar tab has none."""
    await cal.person()
    await seed(cal)
    note_id = "0f8b2c1e-6f0a-4b7e-9a51-2d3c4b5a6978"
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await booked(browser, source="call_note", source_ref=note_id)
        assert (made["source"], made["source_ref"]) == ("call_note", note_id)
        plain = await booked(
            browser,
            send_key="card-key-0002",
            source="calendar",
            starts_at=iso(START + timedelta(days=1)),
            ends_at=iso(START + timedelta(days=1, hours=1)),
        )
        assert plain["source_ref"] is None
        one = await browser.get(f"{BOOKINGS}/{made['id']}")
        assert one.json()["source_ref"] == note_id
        listed = await browser.get(BOOKINGS, params={"when": "all"})
        assert listed.status_code == 200, listed.text
        refs = {item["id"]: item["source_ref"] for item in listed.json()["items"]}
        assert refs == {made["id"]: note_id, plain["id"]: None}


# --- 5. A move HubSpot didn't take still gets its "How did it go?" ------------------------------


async def test_a_move_hubspot_did_not_take_is_still_asked_about_after_its_new_time(
    cal: Cal,
) -> None:
    """The move is in Outlook, where the meeting happens, but HubSpot was down for its half and
    nobody finished it. Our copy of HubSpot still holds the old time. That isn't "moved in
    HubSpot": the meeting was held at its Outlook time, so its follow-up is asked for."""
    await cal.person()
    fake = await seed(cal)
    start = soon(cal, hours=1)
    later = start + timedelta(hours=5)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        made = await book_at(browser, start)
        fake.fail["update_meetings"] = [HubSpotUnavailable("HubSpot had a problem", "502.")]
        moved = await browser.post(
            f"{BOOKINGS}/{made['id']}/move",
            json={
                "change_key": "move-key-0001",
                "starts_at": iso(later),
                "ends_at": iso(later + timedelta(hours=1)),
            },
        )
        assert moved.status_code == 200, moved.text
        assert (moved.json()["status"], moved.json()["hubspot_state"]) == ("moved", "failed")
    person = await jo(cal)
    cal.world.clock.now = later + timedelta(hours=1, minutes=15)  # the meeting has been
    [item] = await items_for(cal, person)
    assert item.key == f"follow_up:{made['id']}"
    async with cal.factory() as db:
        assert await follow_up.mark_due(db, cal.world.clock.now) == 1
        await db.commit()
    assert (await the_booking(cal, made["id"])).follow_up == "asked"
    # Once HubSpot has the move, a time changed there since does close the question.
    async with cal.signed_in() as browser:
        done = await browser.post(f"{BOOKINGS}/{made['id']}/finish")
        assert done.status_code == 200 and done.json()["hubspot_state"] == "done", done.text
    assert len(await items_for(cal, person)) == 1
    async with cal.factory() as db:
        await db.execute(update(HubSpotMeeting).values(starts_at=later + timedelta(days=1)))
        await db.commit()
    assert await items_for(cal, person) == []


# --- 2. Follow-up tasks from someone with no HubSpot user ---------------------------------------


async def test_follow_up_tasks_from_someone_with_no_hubspot_user_are_refused(cal: Cal) -> None:
    """Their tasks would land in HubSpot with no owner, where nobody sees them (PLAN-V23 choice
    15). The send is refused before anything is written; without the tasks it goes."""
    await cal.person()
    fake = await seed(cal)
    made, _ = await ended(cal)
    async with cal.factory() as db:
        await db.execute(update(User).values(hubspot_owner_id=None, no_hubspot_user=True))
        await db.commit()
    send = f"{BOOKINGS}/{made['id']}/follow-up/send"
    answer: dict[str, Any] = {
        "went": "held",
        "notes": "Pat wants a quote.",
        "tasks": [],
        "next_step": None,
    }
    task = {"subject": "Send the quote", "due": "2026-11-12", "kind": "email"}
    writes = len(fake.calls)
    async with cal.signed_in() as browser:
        refused = await browser.post(send, json=answer | {"tasks": [task]})
        assert refused.status_code == 409, refused.text
        assert refused.json()["code"] == "no_hubspot_user"
        assert refused.json()["title"] == "You don't have a HubSpot user"
        assert "teammate" in refused.json()["detail"]
        assert not fake.tasks and not fake.notes and len(fake.calls) == writes
        assert (await the_booking(cal, made["id"])).follow_up != "done"
        sent = await browser.post(send, json=answer)
        assert sent.status_code == 200 and sent.json()["status"] == "done", sent.text
    assert len(fake.notes) == 1 and not fake.tasks


# --- 6e. A sign-in nobody finished ---------------------------------------------------------------


async def test_a_sign_in_nobody_finished_is_never_connected_and_is_tidied(cal: Cal) -> None:
    """Jo presses Connect and closes Microsoft's page. The row that held the sign-in isn't a
    connection: nothing shows as connected and nothing books. Once its 10 minutes are up it
    is deleted, by the next person's Connect or the next meetings refresh, and Jo can connect
    as if nothing happened."""
    jo = await cal.person()
    pat = await cal.person("pat")
    await seed(cal)
    async with cal.signed_in() as browser:
        started = await browser.post(f"{API}/connect/start")
        assert started.status_code == 200, started.text
        row = await cal.row(jo)
        assert row is not None and row.status == "connecting" and row.state_verifier
        assert (await browser.get(f"{API}/connection")).json()["state"] == "not_connected"
        refused = await browser.post(BOOKINGS, json=a_booking())
        assert (refused.status_code, refused.json()["code"]) == (409, "outlook_not_connected")
        assert await rows(cal) == [] and cal.fake.count(CREATE) == 0
    # Still inside its 10 minutes: a tidy leaves it, so a slow sign-in can finish.
    cal.world.clock.advance(minutes=9)
    async with cal.factory() as db:
        await connection_store.tidy_sign_ins(db, cal.world.clock.now)
        await db.commit()
    assert await cal.row(jo) is not None
    # Past them: Pat's own Connect tidies Jo's.
    cal.world.clock.advance(minutes=2)
    async with cal.signed_in("pat") as browser:
        assert (await browser.post(f"{API}/connect/start")).status_code == 200
    assert await cal.row(jo) is None
    waiting = await cal.row(pat)
    assert waiting is not None and waiting.status == "connecting"
    # And the meetings refresh tidies Pat's, with nobody pressing anything.
    cal.world.clock.advance(minutes=11)
    async with cal.factory() as db:
        await calendar_app.meetings_refreshed(cal.world.app, db, cal.world.clock.now)
        await db.commit()
    assert await cal.row(pat) is None
    # Nothing is in Jo's way.
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert (await browser.get(f"{API}/connection")).json()["state"] == "connected"
        assert (await booked(browser))["status"] == "booked"


async def test_a_second_sign_in_nobody_finished_leaves_the_connection_and_clears_its_state(
    cal: Cal,
) -> None:
    """A connected person presses Connect again and walks away. The connection stays as it
    is; the sign-in's saved state (its hash and its locked verifier) goes with the tidy."""
    jo = await cal.person()
    async with cal.signed_in() as browser:
        await cal.connect(browser)
        assert (await browser.post(f"{API}/connect/start")).status_code == 200
    row = await cal.row(jo)
    assert row is not None and row.status == "connected" and row.state_hash
    cal.world.clock.advance(minutes=11)
    async with cal.factory() as db:
        await connection_store.tidy_sign_ins(db, cal.world.clock.now)
        await db.commit()
    row = await cal.row(jo)
    assert row is not None and row.status == "connected" and row.access_token
    assert (row.state_hash, row.state_browser_hash, row.state_verifier) == (None, None, None)
    assert row.state_expires_at is None
