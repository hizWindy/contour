"""One meeting is booked once, whatever the key (PLAN-V41 T1-6).

Each card makes its own send key, and one meeting can be open in two: two tabs of call prep, or a
card that came back after its tab was closed. Without a check the client got two invites. What
counts as the same meeting: the same call note's while it isn't over, or one with the same guest at
the same start. The fake Microsoft counts every invite.

Every company, person and address here is made up.
"""

import asyncio
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar import booking, booking_store
from apps.calendar.booking import BookingProblem, Context
from apps.calendar.connect import NeedsReconnect
from apps.calendar.microsoft import MicrosoftRejected
from apps.calendar.tables import Booking
from core.hubspot.models import HubSpotContact
from tests.calendar.test_booking import END, LATER, body, days_on, ready
from tests.calendar.test_bookings_api import BOOKINGS, a_booking, booked, seed
from tests.calendar.world import Cal
from tests.core.test_hubspot_activities import COMPANY

pytestmark = pytest.mark.integration

WHEN = "Tue 10 Nov, 10:00 am"
IN_MELBOURNE = datetime.fromisoformat("2026-11-10T10:00:00+11:00")  # START, as a browser sends it
NOTE = "0f8b2c1e-6f0a-4b7e-9a51-2d3c4b5a6978"
OTHER_NOTE = "1a8b2c1e-6f0a-4b7e-9a51-2d3c4b5a6978"


async def refusal(ctx: Context, **changes: Any) -> BookingProblem:
    """Why the second card's booking is refused."""
    with pytest.raises(BookingProblem) as error:
        await booking.book(ctx, body(**({"send_key": "card-key-0002"} | changes)))
    return error.value


@pytest.fixture
def slow_to_save(monkeypatch: pytest.MonkeyPatch) -> None:
    """A booking takes a moment to be saved, so a second card looks before the first one is in."""
    add = booking_store.add

    async def after_a_moment(session: AsyncSession, **values: Any) -> Booking:
        await asyncio.sleep(0.3)
        return await add(session, **values)

    monkeypatch.setattr(booking_store, "add", after_a_moment)


async def rows(ctx: Context) -> list[tuple[str, str]]:
    found = await ctx.session.execute(
        select(Booking.send_key, Booking.status).order_by(Booking.created_at, Booking.send_key)
    )
    return [(key, status) for key, status in found]


async def test_the_same_guest_at_the_same_start_is_booked_once(cal: Cal) -> None:
    async with ready(cal) as (ctx, hubspot, told, _):
        await booking.book(ctx, body(source="call_prep"))
        twin = await refusal(ctx, source="call_prep", title="Typed again")
        assert (twin.code, twin.status, twin.title) == ("already_booked", 409, "Already booked")
        assert twin.detail == f"You have a meeting with Pat Sample at that time already: {WHEN}."
        # A longer meeting at the same start is the same hour of Pat's, in any time zone's words.
        for same in ({"ends_at": END + timedelta(minutes=30)}, {"starts_at": IN_MELBOURNE}):
            assert (await refusal(ctx, **same)).code == "already_booked"
        assert await rows(ctx) == [("card-key-0001", "booked")]  # nothing of the second is kept
        assert cal.fake.invites_sent == 1
        assert len(hubspot.meetings) == 1 and len(told.meetings) == 1


async def test_another_time_or_another_guest_is_another_meeting(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        ctx.session.add(
            HubSpotContact(
                hubspot_id="302",
                hubspot_company_id=COMPANY,
                name="Sam Sample",
                email="sam.sample@samplelogistics.example",
            )
        )
        await ctx.session.commit()
        await booking.book(ctx, body())
        await booking.book(ctx, body(send_key="card-key-0002", **days_on(1)))
        await booking.book(ctx, body(send_key="card-key-0003", contact_id="302"))
        # Time of my own, with no guest: no invite, so nobody is asked twice.
        for key in ("card-key-0004", "card-key-0005"):
            await booking.book(ctx, body(send_key=key, contact_id=None))
        assert [status for _, status in await rows(ctx)] == ["booked"] * 5
        assert cal.fake.invites_sent == 3


@pytest.mark.parametrize("how", ["moved", "cancelled"])
async def test_a_time_that_was_given_up_can_be_booked_again(cal: Cal, how: str) -> None:
    async with ready(cal) as (ctx, _, _, _):
        first = await booking.book(ctx, body())
        if how == "moved":
            later = booking.MoveIn(
                change_key="move-key-0001", starts_at=LATER, ends_at=LATER + timedelta(hours=1)
            )
            await booking.move(ctx, first.id, later)
            # Where it is now is taken.
            there = await refusal(ctx, starts_at=LATER, ends_at=LATER + timedelta(hours=1))
            assert there.code == "already_booked" and "Thu 12 Nov, 10:00 am" in there.detail
        else:
            await booking.cancel(ctx, first.id, booking.CancelIn(change_key="cancel-key-0001"))
        again = await booking.book(ctx, body(send_key="card-key-0003"))
        assert again.status == "booked" and again.id != first.id


async def test_a_call_note_books_one_meeting_until_it_is_over(cal: Cal) -> None:
    """The note is open in two tabs, and the second picks another time."""
    from_note = {"source": "call_note", "source_ref": NOTE}
    async with ready(cal) as (ctx, _, _, _):
        await booking.book(ctx, body(**from_note))
        twin = await refusal(ctx, **from_note, **days_on(2))
        assert twin.code == "already_booked"
        assert twin.detail == f"This call note's meeting is booked for {WHEN}. Move it in Calendar."
        # Another note, or the same id from another part of the site, is another meeting.
        other = {"source": "call_note", "source_ref": OTHER_NOTE}
        await booking.book(ctx, body(send_key="a-key-0003", **other, **days_on(2)))
        await booking.book(ctx, body(send_key="a-key-0004", source_ref=NOTE, **days_on(3)))
        # Once it was held, the note can lead to the next one.
        after = replace(ctx, now=END + timedelta(minutes=1))
        later = await booking.book(after, body(send_key="a-key-0005", **from_note, **days_on(4)))
        assert later.status == "booked"


async def test_one_on_its_way_holds_its_place(cal: Cal) -> None:
    """Outlook never answered, so the invite may be out: it is finished, not booked again."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "timeout_after")
        cal.fake.fail("events", "timeout", "timeout", "timeout")
        unsure = await booking.book(ctx, body())
        assert unsure.status == "sending"
        twin = await refusal(ctx)
        assert twin.code == "already_booked"
        assert twin.detail == (
            f"The first booking, for {WHEN}, isn't confirmed yet. Finish it in Calendar."
        )
        done = await booking.finish(ctx, unsure.id)
        assert done.status == "booked" and cal.fake.invites_sent == 1


async def test_one_outlook_refused_makes_room_and_never_comes_back(cal: Cal) -> None:
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, body())
        [refused] = (await ctx.session.scalars(select(Booking))).all()
        assert refused.status == "failed"
        old = refused.id
        second = await booking.book(ctx, body(send_key="card-key-0002"))
        assert await rows(ctx) == [("card-key-0002", "booked")]
        # "Try again" in the first tab, and "Finish" in a list that was open.
        again = await refusal(ctx, send_key="card-key-0001")
        assert again.code == "already_booked"
        with pytest.raises(BookingProblem) as gone:
            await booking.finish(ctx, old)
        assert gone.value.code == "booking_not_found"
        assert cal.fake.invites_sent == 1 and second.id != old


@pytest.mark.usefixtures("slow_to_save")
async def test_a_refused_one_sent_again_and_booked_afresh_at_once(cal: Cal) -> None:
    """ "Try again" on a refused booking in one tab, and "Book it" in another at that moment."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, body())

        async def tab(key: str) -> str:
            async with cal.factory() as session:
                try:
                    row = await booking.book(replace(ctx, session=session), body(send_key=key))
                except BookingProblem as problem:
                    return problem.code
                return row.status

        ends = await asyncio.gather(tab("card-key-0001"), tab("card-key-0002"))
        assert sorted(ends) == ["already_booked", "booked"]  # whoever is first
        assert [status for _, status in await rows(ctx)] == ["booked"]
        assert cal.fake.invites_sent == 1


async def test_a_refused_one_stays_refused_when_my_sign_in_has_ended(cal: Cal) -> None:
    """It never reached Outlook this time either, so other details are still a new meeting."""
    async with ready(cal) as (ctx, _, _, _):
        cal.fake.fail("create", "403")
        with pytest.raises(MicrosoftRejected):
            await booking.book(ctx, body())

        class Ended:
            """Outlook as it is when the sign-in ends between the first look and the send."""

            def __getattr__(self, name: str) -> Any:
                return getattr(cal.outlook, name)

            async def change(self, *_: Any, **__: Any) -> Any:
                raise NeedsReconnect("made up")

        ended: Any = Ended()
        with pytest.raises(NeedsReconnect):
            await booking.book(replace(ctx, outlook=ended), body())
        assert await rows(ctx) == [("card-key-0001", "failed")]
        moved = await booking.book(ctx, body(starts_at=LATER, ends_at=LATER + timedelta(hours=1)))
        assert moved.status == "booked" and moved.starts_at == LATER


@pytest.mark.usefixtures("slow_to_save")
async def test_two_tabs_at_the_same_moment_send_one_invite(cal: Cal) -> None:
    """Call prep is open in two tabs, and both press Book it: each card has its own key."""
    await cal.person()
    fake = await seed(cal)
    async with cal.signed_in() as one, cal.signed_in() as two:
        await cal.connect(one)
        answers = await asyncio.gather(
            *(
                browser.post(BOOKINGS, json=a_booking(send_key=key, source="call_prep"))
                for browser in (one, two)
                for key in (f"tab-{id(browser)}-a", f"tab-{id(browser)}-b")
            )
        )
        assert sorted(answer.status_code for answer in answers) == [201, 409, 409, 409]
        refused = [answer.json() for answer in answers if answer.status_code == 409]
        assert {answer["code"] for answer in refused} == {"already_booked"}
        assert all("booking_id" not in answer for answer in refused)  # nothing of it is kept
        assert cal.fake.invites_sent == 1 and len(fake.meetings) == 1


async def test_someone_else_can_book_the_same_guest_at_the_same_time(cal: Cal) -> None:
    """Each person's bookings are their own: Priya's invite isn't refused for Jo's."""
    await cal.person()
    await cal.person("priya")
    await seed(cal)
    async with cal.signed_in() as jo, cal.signed_in("priya") as priya:
        await cal.connect(jo)
        await cal.connect(priya)
        await booked(jo)
        await booked(priya)
        assert cal.fake.invites_sent == 2
