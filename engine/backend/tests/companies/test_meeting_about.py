"""A booked meeting's pre-read knows what the booking said (PLAN-V41 T2-8): what it's about, in the
rep's own words, and the platform of an online one. And its day and place, for as long as HubSpot
still has the old ones (T2-11). With a fake Claude and made-up meetings.

Made-up companies and people only (Sample Logistics Pty Ltd, Jo Sample).
"""

import asyncio
import uuid
from collections.abc import Iterator
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.calendar.tables import Booking
from apps.companies import meeting_booked as hook_module
from apps.companies import meeting_form
from apps.companies.facts import build_facts
from apps.companies.meeting_form import ABOUT_LABEL, MeetingFormRunner, booking_of
from apps.companies.tables import MeetingForm
from core.auth.models import User
from core.booked_meetings import BookedMeeting, BookingRow, BookingsAsk, bookings_on
from core.config import Settings
from core.hubspot.meetings import where_of
from tests.companies.helpers import signed_in_as
from tests.companies.test_meeting_form import (
    WALK_THROUGH,
    Drafts,
    FormClaude,
    Meetings,
    a_client,
    form_of,
    meetings,
    melbourne,
    settings,
    started,
)
from tests.core.auth_world import World

pytestmark = pytest.mark.integration

__all__ = ["meetings", "settings"]  # the two fixtures this file takes as they are

ABOUT = "The test fit Jo Sample asked for.\nThey want two options for Perth."
LINK = "https://zoom.us/j/81234567890"
OTHER_LINK = "https://webex.sample.example/meet/jo"  # a service that isn't one of the three
TYPED = melbourne(6, 14)  # a meeting HubSpot doesn't have
WHO = "Who we meet"


@pytest.fixture
def drafts(world: World, meetings: Meetings) -> Iterator[Drafts]:
    """The app's own runner, as the routes make it, with a fake Claude: it reads the bookings of
    the projects on this app."""
    claude = FormClaude()
    chosen: dict[str, Any] = {}

    async def settings_now(_: AsyncSession) -> Settings:
        return Settings(_env_file=None, **chosen)

    runner = MeetingFormRunner(
        sessions=world.factory,
        claude=lambda: claude,
        meetings=meetings.source(),
        bookings=bookings_on(world.app),
        settings=settings_now,
        clock=lambda: world.clock.now,
    )
    world.app.state.meeting_form_runner = runner
    yield Drafts(runner, claude, chosen)


async def book(world: World, login: str, start: datetime, **values: Any) -> uuid.UUID:
    """A meeting this person booked in Calendar, as its row stands."""
    async with world.factory() as db:
        person = await db.scalar(select(User).where(User.email == f"{login}@example.test"))
        assert person is not None
        row = Booking(
            **(
                {
                    "user_id": person.id,
                    "source": "calendar",
                    "send_key": f"key-{uuid.uuid4()}",
                    "status": "booked",
                    "title": "Test fit",
                    "starts_at": start,
                    "ends_at": start + timedelta(hours=1),
                    "time_zone": "Australia/Melbourne",
                    "place_kind": "online",
                    "online_with": "zoom",
                    "join_url": LINK,
                    "about": ABOUT,
                    "hubspot_company_id": "201",
                    "company_name": "Sample Logistics Pty Ltd",
                    "contact_name": "Robin Sample",
                }
                | values
            )
        )
        db.add(row)
        await db.commit()
        return row.id


def typed_in(**values: Any) -> dict[str, Any]:
    return {
        "company_key": "201",
        "title": "Test fit",
        "starts_at": TYPED.isoformat(),
        "ends_at": (TYPED + timedelta(hours=1)).isoformat(),
        "where": "online",
    } | values


async def about_of(world: World, form: dict[str, Any]) -> str | None:
    async with world.factory() as db:
        row = await db.get(MeetingForm, uuid.UUID(form["id"]))
        assert row is not None
        return row.about


async def test_the_draft_hears_what_the_booking_is_about_and_its_platform(
    world: World, settings: dict[str, Any], drafts: Drafts
) -> None:
    """A booking HubSpot doesn't have: its pre-read is found by who booked it, when, and with
    which company, because its first draft starts before the booking knows its pre-read."""
    await a_client(world)
    async with signed_in_as(world, "mia", ["companies"]) as client:
        await book(world, "mia", TYPED + timedelta(seconds=20))
        form = await started(client, **typed_in())
        await drafts.runner.wait()
        ready = await form_of(client, form)
        [asked] = drafts.claude.asked
        line = next(line for line in asked["prompt"].splitlines() if ABOUT_LABEL in line)
        assert "They want two options for Perth." in line
        # Its name is hidden like any other, and the place and the link never go.
        assert "Jo Sample" not in line and "{person" in line
        assert "(Zoom)" in asked["prompt"] and "https://" not in asked["prompt"]
        where = [fact["value"] for fact in ready["facts"] if fact["label"] == "Where"]
        assert where == ["Zoom"]
        # It isn't one of the facts the pre-read lists.
        assert "two options" not in str(ready["facts"])
        assert await about_of(world, form) == ABOUT


async def test_a_redraft_and_a_colleagues_pre_read_have_it_too(
    world: World, settings: dict[str, Any], drafts: Drafts
) -> None:
    """The HubSpot meeting's own pre-read: whoever starts it, and however often it is drafted."""
    await a_client(world)
    async with signed_in_as(world, "mia", ["companies"]) as client:
        await book(
            world,
            "mia",
            WALK_THROUGH.starts_at - timedelta(days=1),  # HubSpot has it at another time
            hubspot_meeting_id=WALK_THROUGH.id,
            hubspot_state="done",  # it had the booking as it stands: someone moved it there
            place_kind="their_office",
            online_with=None,
            join_url=None,
        )
    async with signed_in_as(world, "lee", ["companies"]) as client:
        form = await started(client, meeting_id=WALK_THROUGH.id)
        await drafts.runner.wait()
        again = await client.post(f"/api/v1/companies/meetings/forms/{form['id']}/redraft")
        assert again.status_code in (200, 202), again.text
        await drafts.runner.wait()
        ready = await form_of(client, form)
    assert len(drafts.claude.asked) == 2
    for asked in drafts.claude.asked:
        assert "They want two options for Perth." in asked["prompt"]
    # HubSpot's own words still say where it is.
    where = [fact["value"] for fact in ready["facts"] if fact["label"] == "Where"]
    assert where == ["In person, Level 3, 120 Sample St, Perth"]


@pytest.mark.parametrize("in_hubspot", [True, False])
@pytest.mark.parametrize(
    ("booked", "hubspots", "reads"),
    [
        ({"place_kind": "online", "place": "by phone"}, "by phone", "Online, by phone"),
        ({"place_kind": "online", "place": "Webex"}, "Webex", "Online, Webex"),
        ({"place_kind": "online", "place": "WhatsApp"}, "WhatsApp", "Online, WhatsApp"),
        (
            {"place_kind": "online", "place": "Jo's video room"},
            "Jo's video room",
            "Online, Jo's video room",
        ),
        ({"place_kind": "online", "join_url": OTHER_LINK}, "Online", "Online"),
        ({"place_kind": "other", "place": f"Webex: {OTHER_LINK}"}, "Webex", "Online, Webex"),
    ],
)
async def test_an_online_meeting_on_none_of_the_three_platforms_says_online(
    world: World,
    settings: dict[str, Any],
    drafts: Drafts,
    meetings: Meetings,
    booked: dict[str, Any],
    hubspots: str,
    reads: str,
    in_hubspot: bool,
) -> None:
    """T2-11: the same with HubSpot and without it. Never "Teams", and never "In person, by phone".
    `hubspots`: what HubSpot has as its place. The link is only the booker's."""
    await a_client(world)
    its_place = {"location": hubspots, "where": where_of("CUSTOM", hubspots)}
    meetings.meetings = [WALK_THROUGH.model_copy(update=its_place)]
    row = {"online_with": None, "join_url": None} | booked
    asked = typed_in()
    if in_hubspot:
        row |= {"hubspot_meeting_id": WALK_THROUGH.id, "hubspot_state": "done"}
        asked = {"meeting_id": WALK_THROUGH.id}
    async with signed_in_as(world, "mia", ["companies"]) as client:
        await book(world, "mia", WALK_THROUGH.starts_at if in_hubspot else TYPED, **row)
        form = await started(client, **asked)
        await drafts.runner.wait()
        ready = await form_of(client, form)
    assert [fact["value"] for fact in ready["facts"] if fact["label"] == "Where"] == [reads]
    [request] = drafts.claude.asked
    assert "(Online)" in request["prompt"]  # never the words beside it
    assert OTHER_LINK not in str(ready) and OTHER_LINK not in request["prompt"]


async def test_a_booking_that_isnt_in_hubspot_says_who_we_meet(
    world: World, settings: dict[str, Any], drafts: Drafts
) -> None:
    """T2-11: its guest, by name and job title, as a logged meeting's contacts are."""
    await a_client(world)
    async with signed_in_as(world, "mia", ["companies"]) as client:
        await book(world, "mia", TYPED, hubspot_contact_id="c201", contact_name="Jo Sample")
        form = await started(client, **typed_in())
        await drafts.runner.wait()
        ready = await form_of(client, form)
    met = [(fact["value"], fact["source"]) for fact in ready["facts"] if fact["label"] == WHO]
    assert met == [("Jo Sample (Manager)", "HubSpot contacts")]
    [asked] = drafts.claude.asked
    assert "is on the meeting" in asked["prompt"] and "Jo Sample" not in asked["prompt"]


def day_and_place_of(form: dict[str, Any]) -> list[tuple[str, str]]:
    return [(f["value"], f["source"]) for f in form["facts"] if f["label"] in ("When", "Where")]


@pytest.mark.parametrize("state", ["waiting", "failed"])
async def test_a_redraft_keeps_a_move_that_hubspot_doesnt_have_yet(
    world: World, settings: dict[str, Any], drafts: Drafts, state: str
) -> None:
    """HubSpot's meeting still has the old day and the old place. The booking is newer."""
    await a_client(world)
    async with signed_in_as(world, "mia", ["companies"]) as client:
        form = await started(client, meeting_id=WALK_THROUGH.id)
        await drafts.runner.wait()
        before = await form_of(client, form)
        await book(
            world,
            "mia",
            WALK_THROUGH.starts_at + timedelta(days=1, hours=4),
            status="moved",
            hubspot_meeting_id=WALK_THROUGH.id,
            hubspot_state=state,
            place_kind="our_office",  # it was on Zoom once, and keeps the link for later
        )
        again = await client.post(f"/api/v1/companies/meetings/forms/{form['id']}/redraft")
        assert again.status_code == 202, again.text
        await drafts.runner.wait()
        ready = await form_of(client, form)
    told = "HubSpot meeting"
    assert day_and_place_of(before) == [
        ("Thu 5 Nov 2026, 10:00 am to 11:00 am", told),
        ("In person, Level 3, 120 Sample St, Perth", told),
    ]
    assert day_and_place_of(ready) == [
        ("Fri 6 Nov 2026, 2:00 pm to 3:00 pm", told),
        ("In person, Our office", told),
    ]
    assert ready["meeting"]["starts_at"] == "2026-11-06T03:00:00Z"
    assert "Fri 6 Nov 2026" in drafts.claude.asked[-1]["prompt"]


async def test_a_move_that_lands_while_the_facts_are_read_still_counts(
    world: World, settings: dict[str, Any], drafts: Drafts, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The draft has read the old day and hasn't saved its facts yet. Whichever of the two is
    saved last, the pre-read says the new day."""
    await a_client(world)
    reading, go = asyncio.Event(), asyncio.Event()

    async def slow(*args: Any, **more: Any) -> Any:
        reading.set()
        await go.wait()
        return await build_facts(*args, **more)

    async def forms_on(_: AsyncSession) -> Settings:
        return Settings(_env_file=None, meeting_forms_enabled=True)

    monkeypatch.setattr(meeting_form, "build_facts", slow)
    monkeypatch.setattr(hook_module, "effective_settings", forms_on)
    later = TYPED + timedelta(days=1)

    async def told(form_id: str) -> None:
        async with world.factory() as db:
            mia = await db.scalar(select(User).where(User.email == "mia@example.test"))
            assert mia is not None
            moved = BookedMeeting(
                booking_id=uuid.uuid4(),
                user_id=mia.id,
                title="Test fit",
                starts_at=later,
                ends_at=later + timedelta(hours=1),
                place_kind="online",
                place=None,
                online_with="zoom",
                company_id="201",
                company_name="Sample Logistics Pty Ltd",
                contact_id=None,
                deal_id=None,
                hubspot_meeting_id=None,
                form_id=uuid.UUID(form_id),
                what="moved",
            )
            await hook_module.meeting_booked(world.app, db, moved)

    async with signed_in_as(world, "mia", ["companies"]) as client:
        form = await started(client, **typed_in(where="in_person"))
        await reading.wait()
        move = asyncio.create_task(told(form["id"]))
        await asyncio.wait({move}, timeout=1)  # it lands now, or waits for the facts
        go.set()
        await move
        await drafts.runner.wait()
        ready = await form_of(client, form)
    assert ready["status"] == "draft"
    assert day_and_place_of(ready) == [
        ("Sat 7 Nov 2026, 2:00 pm to 3:00 pm", "Typed in"),
        ("Zoom", "Typed in"),
    ]


async def test_a_meeting_that_was_not_booked_here_drafts_as_before(
    world: World, settings: dict[str, Any], drafts: Drafts
) -> None:
    await a_client(world)
    async with signed_in_as(world, "lee", ["companies"]):
        pass  # Lee has an account
    async with signed_in_as(world, "mia", ["companies"]) as client:
        # Lee's booking at the same minute with the same company isn't Mia's meeting. Nor is
        # Mia's own, half an hour later.
        await book(world, "lee", TYPED)
        await book(world, "mia", TYPED + timedelta(minutes=30))
        form = await started(client, **typed_in())
        await drafts.runner.wait()
        ready = await form_of(client, form)
    [asked] = drafts.claude.asked
    assert ABOUT_LABEL not in asked["prompt"] and "two options" not in asked["prompt"]
    where = [fact["value"] for fact in ready["facts"] if fact["label"] == "Where"]
    assert where == ["Teams"]  # an online meeting that names no platform is Teams at Contour
    assert await about_of(world, form) is None


# --- Which booking it is --------------------------------------------------------------------------

MIA, LEE = uuid.uuid4(), uuid.uuid4()
AT = datetime(2026, 11, 9, 23, 0, tzinfo=UTC)


def a_row(**values: Any) -> BookingRow:
    base = BookingRow(
        id=uuid.uuid4(),
        user_id=MIA,
        what="booked",
        title="Test fit",
        starts_at=AT,
        ends_at=AT + timedelta(hours=1),
        place_kind="online",
        place=None,
        online_with="teams",
        company_id="201",
        company_name="Sample Logistics Pty Ltd",
        contact_id=None,
        contact_name=None,
        deal_id=None,
        hubspot_meeting_id=None,
        hubspot_done=False,
        form_id=None,
        follow_up="none",
    )
    return replace(base, **values)


async def test_the_booking_that_is_the_pre_reads_own_comes_first() -> None:
    form = MeetingForm(
        id=uuid.uuid4(),
        company_key="201",
        title="Test fit",
        starts_at=AT + timedelta(seconds=30),
        made_by=MIA,
        meeting_id="9101",
    )
    asks: list[BookingsAsk] = []

    async def among(*rows: BookingRow) -> BookingRow | None:
        async def ask(_: AsyncSession, wanted: BookingsAsk) -> list[BookingRow]:
            asks.append(wanted)
            return list(rows)

        return await booking_of(None, form, ask)  # type: ignore[arg-type]

    plain = a_row()
    by_meeting = a_row(user_id=LEE, hubspot_meeting_id="9101", company_id="999")
    by_form = a_row(user_id=LEE, form_id=form.id)
    assert await among() is None
    assert await among(plain) is plain
    assert await among(plain, by_meeting) is by_meeting
    assert await among(plain, by_form) is by_form
    # Cancelled and booked again at the same time: the one that stands. Then the same title.
    gone = a_row(what="cancelled")
    assert await among(gone, plain) is plain and await among(gone) is gone
    other = a_row(title="Another talk")
    assert await among(other, plain) is plain and await among(other) is other
    # Someone else's booking that is joined to nothing, or one with another company, never is it.
    assert await among(a_row(user_id=LEE), a_row(company_id="202")) is None
    # It asks for the minute, for its maker, and for the two ids.
    assert asks[0] == BookingsAsk(
        windows=[(AT, AT + timedelta(minutes=1))],
        user_ids=[MIA],
        meeting_ids=["9101"],
        form_ids=[form.id],
    )
    # The morning job's pre-read has no maker: only the two ids count.
    form.made_by = None
    assert await among(plain, a_row(user_id=None)) is None
    assert await among(by_meeting) is by_meeting and asks[-1].user_ids == []
