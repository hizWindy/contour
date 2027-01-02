"""Booking, moving and cancelling a client meeting (PLAN-V35 T6-4's service): Outlook (the fake
Microsoft), HubSpot (the fake) and the pre-read's hook, each done once, and a booking left
half-way finished later without a second invite.

Every company, person and address here is made up.
"""

import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking
from apps.calendar.booking import BookIn, BookingProblem, CancelIn, Context, MoveIn
from apps.calendar.connect import NotConnected
from apps.calendar.microsoft import MicrosoftRejected
from apps.calendar.tables import Booking
from core.apps import AppSpec
from core.auth.models import User
from core.booked_meetings import BookedMeeting
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotCompany, HubSpotContact, HubSpotWrite
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.world import Cal
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.test_hubspot_activities import COMPANY, DEAL, PERSON, TIMED_OUT, Waits, contour

pytestmark = pytest.mark.integration

START = datetime(2026, 11, 9, 23, 0, tzinfo=UTC)  # Tuesday 10 Nov, 10:00 am in Melbourne
END = START + timedelta(hours=1)
LATER = START + timedelta(days=2)
GUEST = "pat.sample@samplelogistics.example"
FORM_ID = uuid.UUID("00000000-0000-0000-0000-0000000000f1")


def body(**changes: Any) -> BookIn:
    values: dict[str, Any] = {
        "send_key": "card-key-0001",
        "source": "assistant",
        "title": "Sample Logistics and Contour",
        "starts_at": START,
        "ends_at": END,
        "place_kind": "their_office",
        "place": "Level 3, 1 Sample Street, Melbourne",
        "company_id": COMPANY,
        "contact_id": PERSON,
        "deal_id": DEAL,
    }
    return BookIn(**(values | changes))


def days_on(days: int) -> dict[str, Any]:
    """The same meeting this many days later: another meeting, for another card."""
    return {"starts_at": START + timedelta(days=days), "ends_at": END + timedelta(days=days)}


class Told:
    """A project's `meeting_booked` hook: it keeps what it was told and answers a pre-read."""

    def __init__(self) -> None:
        self.meetings: list[BookedMeeting] = []

    async def __call__(
        self, app: FastAPI, session: AsyncSession, booked: BookedMeeting
    ) -> uuid.UUID | None:
        self.meetings.append(booked)
        return FORM_ID

    def spec(self) -> AppSpec:
        return AppSpec(
            name="companies",
            title="Relationships",
            route_prefix="/companies",
            db_schema="companies",
            router=APIRouter(),
            check_rules=lambda: None,
            meeting_booked=self,
        )


@asynccontextmanager
async def ready(
    cal: Cal, *, hubspot: FakeHubSpot | None = None, connected: bool = True
) -> AsyncIterator[tuple[Context, FakeHubSpot, Told, User]]:
    """Jo, connected to Outlook, with Sample Logistics and Pat in our HubSpot copy."""
    jo = await cal.person()
    if connected:
        async with cal.signed_in() as browser:
            await cal.connect(browser)
    fake = hubspot or contour()
    told = Told()
    async with cal.factory() as session:
        session.add(
            HubSpotCompany(hubspot_id=COMPANY, name="Sample Logistics Pty Ltd", source="api")
        )
        session.add(
            HubSpotContact(
                hubspot_id=PERSON, hubspot_company_id=COMPANY, name="Pat Sample", email=GUEST
            )
        )
        await session.commit()
        yield (
            Context(
                session=session,
                settings=cal.settings,
                outlook=cal.outlook,
                hubspot=fake,
                user_id=jo.id,
                now=cal.world.clock.now,
                app=cal.world.app,
                specs=(told.spec(),),
                pause=Waits(),
            ),
            fake,
            told,
            jo,
        )


async def test_a_booking_goes_to_outlook_then_hubspot_then_the_pre_read(
    cal: Cal, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    async with ready(cal) as (ctx, hubspot, told, jo):
        row = await booking.book(ctx, body())
        assert (row.status, row.hubspot_state, row.error) == ("booked", "done", None)
        # Outlook: one event, with the contact as the guest and text built by code.
        [event] = cal.fake.live_events()
        assert event.id == row.outlook_event_id and event.transaction_id == str(row.id)
        assert event.guests == [GUEST] and cal.fake.invites_sent == 1
        assert (event.start, event.end) == (START, END)
        assert event.place == "Level 3, 1 Sample Street, Melbourne"
        assert event.body == (
            "Sample Logistics and Contour\n\n"
            "At your office: Level 3, 1 Sample Street, Melbourne\n\n"
            "If this time doesn't suit, reply to this invite and we'll find another."
        )
        # HubSpot: one meeting, linked to the person, the company and the deal, with its write.
        [meeting] = hubspot.meetings.values()
        assert meeting.id == row.hubspot_meeting_id
        assert (meeting.companies, meeting.contacts, meeting.deals) == (
            (COMPANY,),
            (PERSON,),
            (DEAL,),
        )
        write = await ctx.session.get(HubSpotWrite, row.hubspot_write_id)
        assert write is not None and (write.app, write.status) == ("calendar", "done")
        assert write.subject == f"booking:{row.id}"
        # The pre-read: the other projects were told, once, and its id is kept.
        [booked] = told.meetings
        assert booked.booking_id == row.id and booked.hubspot_meeting_id == meeting.id
        assert booked.company_id == COMPANY and booked.user_id == jo.id
        assert row.meeting_form_id == FORM_ID
        # Our row: the names for our screens, and never the guest's address.
        assert (row.company_name, row.contact_name) == ("Sample Logistics Pty Ltd", "Pat Sample")
        assert row.time_zone == "Australia/Melbourne" and row.source == "assistant"
        saved = (await ctx.session.execute(select(Booking.__table__))).mappings().one()
        assert GUEST not in str(dict(saved))
    logged = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert GUEST not in logged


async def test_the_same_send_key_books_nothing_new(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        first = await booking.book(ctx, body())
        again = await booking.book(
            ctx, body(title="Typed again", starts_at=LATER, ends_at=LATER + timedelta(hours=1))
        )
        assert again.id == first.id and again.title == "Sample Logistics and Contour"
        assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
        assert len(hubspot.meetings) == 1 and len(told.meetings) == 1
        other = await booking.book(ctx, body(send_key="card-key-0002", **days_on(1)))
        assert other.id != first.id and len(cal.fake.live_events()) == 2


async def test_a_meeting_is_created_once_after_outlook_times_out(cal: Cal) -> None:
    """Outlook made the event and the answer never came: the calendar is read first, the event
    is found by the booking's own id, and the guest gets one invite."""
    async with ready(cal) as (ctx, hubspot, _, _):
        cal.fake.fail("create", "timeout_after")
        row = await booking.book(ctx, body())
        assert row.status == "booked" and row.hubspot_state == "done"
        assert cal.fake.count("POST /v1.0/me/events") == 1
        assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
        assert len(hubspot.meetings) == 1


async def test_outlook_not_answering_at_all_keeps_the_booking_to_send_again(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")  # the look fails too
        row = await booking.book(ctx, body())
        assert row.status == "sending" and "can't be booked twice" in (row.error or "")
        assert not hubspot.meetings and not told.meetings  # nothing follows an unsure booking
        # Sent again with the same key (or finished): it looks first, and finds the event.
        done = await booking.finish(ctx, row.id)
        assert done.id == row.id and done.status == "booked" and done.hubspot_state == "done"
        assert len(cal.fake.live_events()) == 1 and cal.fake.invites_sent == 1
        assert len(hubspot.meetings) == 1 and len(told.meetings) == 1


async def test_hubspot_failing_half_way_keeps_the_booking_and_is_finished_later(cal: Cal) -> None:
    fake = contour()
    fake.fail["create_meetings"] = [HubSpotUnavailable("HubSpot had a problem", "It answered 502.")]
    async with ready(cal, hubspot=fake) as (ctx, hubspot, told, _):
        row = await booking.book(ctx, body())
        # Outlook is done and stays done; HubSpot's half is marked, in plain words.
        assert row.status == "booked" and row.hubspot_state == "failed"
        assert row.outlook_event_id and row.hubspot_meeting_id is None
        # HubSpot's own words, with no step's code name in front ("book: ...").
        assert (row.error or "").startswith("HubSpot")
        assert cal.fake.invites_sent == 1 and not hubspot.meetings
        done = await booking.finish(ctx, row.id)
        assert (done.hubspot_state, done.error) == ("done", None)
        assert len(hubspot.meetings) == 1 and done.hubspot_meeting_id
        # Never a second event or a second invite.
        assert cal.fake.count("POST /v1.0/me/events") == 1 and cal.fake.invites_sent == 1
        # The pre-read started with no HubSpot meeting. Once the meeting is there, its project
        # is told again, with the pre-read it already has, so it can join the two.
        first, again = told.meetings
        assert (first.hubspot_meeting_id, first.form_id) == (None, None)
        assert (again.hubspot_meeting_id, again.form_id) == (done.hubspot_meeting_id, FORM_ID)
        # And finishing a finished booking does nothing.
        await booking.finish(ctx, row.id)
        assert len(hubspot.meetings) == 1 and len(told.meetings) == 2


async def test_hubspot_timing_out_makes_one_meeting(cal: Cal) -> None:
    fake = contour()
    fake.fail_after["create_meetings"] = [TIMED_OUT]
    async with ready(cal, hubspot=fake) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        assert row.hubspot_state == "done" and len(hubspot.meetings) == 1
        assert hubspot.calls.count("create_meetings") == 1


async def test_hubspot_writing_off_waits_and_logging_can_be_switched_off(cal: Cal) -> None:
    async with ready(cal, hubspot=contour(writes=False)) as (ctx, hubspot, told, _):
        row = await booking.book(ctx, body())
        assert row.status == "booked" and row.hubspot_state == "waiting"
        assert not hubspot.meetings and len(told.meetings) == 1
        again = body(send_key="card-key-0002", log_to_hubspot=False, **days_on(1))
        off = await booking.book(ctx, again)
        assert off.hubspot_state == "off" and off.error is None
        by_setting = replace(ctx, settings=cal.use(**MS_SETTINGS, calendar_log_to_hubspot=False))
        quiet = await booking.book(by_setting, body(send_key="card-key-0003", **days_on(2)))
        assert quiet.hubspot_state == "off"
        none = replace(ctx, hubspot=None)
        waiting = await booking.book(none, body(send_key="card-key-0004", **days_on(3)))
        assert waiting.status == "booked" and waiting.hubspot_state == "waiting"


async def test_a_move_changes_outlook_and_hubspot_once(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        change = MoveIn(
            change_key="move-key-0001", starts_at=LATER, ends_at=LATER + timedelta(hours=1)
        )
        moved = await booking.move(ctx, row.id, change)
        assert (moved.status, moved.hubspot_state) == ("moved", "done")
        assert (moved.starts_at, moved.pending_change) == (LATER, None)
        [event] = cal.fake.live_events()
        assert event.start == LATER and event.place == "Level 3, 1 Sample Street, Melbourne"
        [meeting] = hubspot.meetings.values()
        assert meeting.properties["hs_meeting_outcome"] == "RESCHEDULED"
        assert meeting.properties["hs_meeting_start_time"] == str(int(LATER.timestamp()) * 1000)
        # The same key again changes nothing.
        patches, updates = (
            cal.fake.count(f"PATCH /v1.0/me/events/{event.id}"),
            hubspot.calls.count("update_meetings"),
        )
        await booking.move(ctx, row.id, change)
        assert cal.fake.count(f"PATCH /v1.0/me/events/{event.id}") == patches == 1
        assert hubspot.calls.count("update_meetings") == updates == 1
        assert cal.fake.invites_sent == 1 and len(hubspot.meetings) == 1


async def test_a_move_outlook_never_answered_is_finished_without_a_second_change(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        row = await booking.book(ctx, body())
        cal.fake.fail("move", "timeout_after")
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        change = MoveIn(
            change_key="move-key-0001", starts_at=LATER, ends_at=LATER + timedelta(hours=1)
        )
        unsure = await booking.move(ctx, row.id, change)
        assert unsure.status == "booked" and unsure.pending_change is not None
        assert "nothing is changed twice" in (unsure.error or "")
        done = await booking.finish(ctx, row.id)
        assert done.status == "moved" and done.starts_at == LATER and done.hubspot_state == "done"
        assert cal.fake.count(f"PATCH /v1.0/me/events/{row.outlook_event_id}") == 1


async def test_a_cancel_tells_the_guest_once_and_marks_hubspot(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, _, _):
        row = await booking.book(ctx, body())
        gone = await booking.cancel(ctx, row.id, CancelIn(change_key="cancel-key-01"))
        assert (gone.status, gone.hubspot_state) == ("cancelled", "done")
        assert gone.cancelled_at == ctx.now
        assert cal.fake.live_events() == [] and cal.fake.cancellations_sent == 1
        [meeting] = hubspot.meetings.values()
        assert meeting.properties["hs_meeting_outcome"] == "CANCELED"
        await booking.cancel(ctx, row.id, CancelIn(change_key="cancel-key-01"))
        await booking.cancel(ctx, row.id, CancelIn(change_key="cancel-key-02"))
        assert cal.fake.cancellations_sent == 1 and hubspot.calls.count("update_meetings") == 1
        with pytest.raises(BookingProblem) as refused:
            await booking.move(
                ctx,
                row.id,
                MoveIn(
                    change_key="move-key-0009", starts_at=LATER, ends_at=LATER + timedelta(hours=1)
                ),
            )
        assert refused.value.code == "booking_cancelled"


async def test_the_projects_hear_of_a_booking_a_move_and_a_cancel_once_each(cal: Cal) -> None:
    """PLAN-V41 T2-1: the message says which of the three it was. The same press again, or a
    booking finished later, tells nobody twice."""
    async with ready(cal) as (ctx, _, told, _):
        row = await booking.book(ctx, body())
        move = MoveIn(
            change_key="move-key-0001", starts_at=LATER, ends_at=LATER + timedelta(hours=1)
        )
        gone = CancelIn(change_key="cancel-key-01")
        for _ in range(2):
            await booking.book(ctx, body())
            await booking.move(ctx, row.id, move)
        for _ in range(2):
            await booking.cancel(ctx, row.id, gone)
            await booking.finish(ctx, row.id)
        assert [(one.what, one.starts_at, one.form_id) for one in told.meetings] == [
            ("booked", START, None),
            ("moved", LATER, FORM_ID),
            ("cancelled", LATER, FORM_ID),  # with its last time, and the pre-read it has
        ]
        assert {one.booking_id for one in told.meetings} == {row.id}


async def test_a_cancel_outlook_never_answered_is_told_once_it_is_known(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, told, _):
        row = await booking.book(ctx, body())
        cal.fake.fail("cancel", "timeout_after")
        cal.fake.fail("get", "timeout", "timeout", "timeout")
        unsure = await booking.cancel(ctx, row.id, CancelIn(change_key="cancel-key-01"))
        assert unsure.status == "booked" and unsure.pending_change is not None
        assert [one.what for one in told.meetings] == ["booked"]  # not yet: nobody knows
        done = await booking.finish(ctx, row.id)
        assert done.status == "cancelled"
        assert [one.what for one in told.meetings] == ["booked", "cancelled"]


async def test_a_cancelled_booking_finished_in_hubspot_later_is_not_told_again(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        row = await booking.book(ctx, body())
        hubspot.fail["update_meetings"] = [
            HubSpotUnavailable("HubSpot had a problem", "It answered 502.")
        ]
        gone = await booking.cancel(ctx, row.id, CancelIn(change_key="cancel-key-01"))
        assert (gone.status, gone.hubspot_state) == ("cancelled", "failed")
        assert (gone.error or "").startswith("HubSpot")
        done = await booking.finish(ctx, row.id)
        assert done.hubspot_state == "done"
        assert [one.what for one in told.meetings] == ["booked", "cancelled"]


async def test_what_cannot_be_booked_says_why_and_books_nothing(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        # A guest with no email in our copy.
        contact = await ctx.session.get(HubSpotContact, PERSON)
        assert contact is not None
        contact.email = None
        await ctx.session.commit()
        with pytest.raises(BookingProblem) as no_email:
            await booking.book(ctx, body())
        assert no_email.value.code == "guest_no_email" and "Pat Sample" in no_email.value.detail
        with pytest.raises(BookingProblem) as unknown:
            await booking.book(ctx, body(contact_id="999"))
        assert unknown.value.code == "contact_not_found"
        # Outlook refusing it: the row says so, and the same key can be sent again.
        contact.email = GUEST
        await ctx.session.commit()
        cal.fake.fail("create", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, body())
        [row] = (await ctx.session.scalars(select(Booking))).all()
        assert row.status == "failed" and "Microsoft didn't allow this" in (row.error or "")
        assert not cal.fake.live_events() and not hubspot.meetings and not told.meetings
        again = await booking.book(ctx, body())
        assert again.id == row.id and again.status == "booked" and cal.fake.invites_sent == 1
        # Somebody else's booking isn't mine to change.
        other = replace(ctx, user_id=uuid.uuid4())
        with pytest.raises(BookingProblem) as not_mine:
            await booking.cancel(other, row.id, CancelIn(change_key="cancel-key-01"))
        assert not_mine.value.code == "booking_not_found"


async def test_a_person_who_is_not_connected_books_nothing(cal: Cal) -> None:
    async with ready(cal, connected=False) as (ctx, hubspot, _, _):
        with pytest.raises(NotConnected):
            await booking.book(ctx, body())
        assert (await ctx.session.scalars(select(Booking))).all() == []
        assert cal.fake.requests == [] and not hubspot.meetings


def test_the_invite_is_built_by_code() -> None:
    assert booking.invite_text("Northwind and Contour", "online", None) == (
        "Northwind and Contour\n\nOnline\n\n" + booking.INVITE_LINE
    )
    assert booking.invite_text("Northwind and Contour", "other", "The cafe on Sample Street") == (
        "Northwind and Contour\n\nThe cafe on Sample Street\n\n" + booking.INVITE_LINE
    )
    assert booking.place_text("online", None) == "Online"
    assert booking.place_text("their_office", " 1 Sample Street ") == "1 Sample Street"
