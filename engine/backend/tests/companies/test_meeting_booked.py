"""Booking starts the pre-read (PLAN-V35 choice 43): Companies' side of the core's
`meeting_booked` hook, and Meetings' "Booked here" mark.

Every company and person here is made up.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import APIRouter, FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import meeting_booked as hook_module
from apps.companies import meeting_form, meeting_store
from apps.companies.app import APP
from apps.companies.meeting_booked import meeting_booked, where_of
from apps.companies.meeting_store import MeetingSource
from apps.companies.schemas import MeetingItem
from apps.companies.tables import MeetingForm
from core.apps import AppSpec
from core.auth import admin
from core.booked_meetings import BookedMeeting, BookingRow, BookingsAsk, tell_projects
from core.company_leads import CompanyLeads
from core.config import Settings
from core.hubspot.meetings import Meeting
from core.hubspot.models import HubSpotCompany
from tests.core.auth_world import FAST, GOOD

pytestmark = pytest.mark.integration

COMPANY = "55101"
START = datetime(2026, 11, 9, 23, 0, tzinfo=UTC)
END = START + timedelta(hours=1)
HUBSPOT_MEETING = Meeting(
    id="9101",
    company_id=COMPANY,
    owner_id="o1",
    title="Sample Logistics and Contour",
    starts_at=START,
    ends_at=END,
    where="in_person",
)


class Runner:
    """The pre-read runner, without Claude: it keeps which forms it was asked to draft."""

    def __init__(self) -> None:
        self.started: list[uuid.UUID] = []

    def start(self, form_id: uuid.UUID, hooks: Sequence[CompanyLeads]) -> None:
        self.started.append(form_id)


class Copy:
    """Our copy of HubSpot's meetings, made up."""

    def __init__(self, *meetings: Meeting) -> None:
        self.meetings = list(meetings)

    async def get(self, session: AsyncSession, meeting_id: str) -> Meeting | None:
        return next((m for m in self.meetings if m.id == meeting_id), None)


def an_app(copy: Copy) -> tuple[FastAPI, Runner]:
    app = FastAPI()
    runner = Runner()
    app.state.meeting_source = MeetingSource(get=copy.get)
    app.state.meeting_form_runner = runner
    return app, runner


def a_meeting(**changes: Any) -> BookedMeeting:
    values: dict[str, Any] = {
        "booking_id": uuid.uuid4(),
        "user_id": uuid.uuid4(),
        "title": "Sample Logistics and Contour. Call 0412 345 678",
        "starts_at": START,
        "ends_at": END,
        "place_kind": "their_office",
        "place": "Level 3, 1 Sample Street, Melbourne",
        "company_id": COMPANY,
        "company_name": "Sample Logistics Pty Ltd",
        "contact_id": "c55101",
        "deal_id": None,
        "hubspot_meeting_id": None,
    }
    return BookedMeeting(**(values | changes))


@pytest.fixture
def forms_on(monkeypatch: pytest.MonkeyPatch) -> None:
    async def settings(_: AsyncSession) -> Settings:
        return Settings(_env_file=None, meeting_forms_enabled=True)

    monkeypatch.setattr(hook_module, "effective_settings", settings)


async def a_company(session: AsyncSession) -> uuid.UUID:
    """Sample Logistics in our HubSpot copy, and Jo, who books the meetings. Gives Jo's id."""
    session.add(HubSpotCompany(hubspot_id=COMPANY, name="Sample Logistics Pty Ltd", source="api"))
    await session.commit()
    jo = await admin.create_person(
        session,
        email="jo@contour.example",
        username="jo.sample",
        name="Jo Sample",
        role="staff",
        password=GOOD,
        now=START,
        apps=["companies"],
        features=[],
        hasher=FAST,
    )
    return jo.id


async def forms(session: AsyncSession) -> list[MeetingForm]:
    return list(await session.scalars(select(MeetingForm).order_by(MeetingForm.created_at)))


def test_companies_registers_the_hook() -> None:
    assert APP.meeting_booked is meeting_booked
    assert [where_of(kind) for kind in ("online", "their_office", "our_office", "other")] == [
        "online",
        "in_person",
        "in_person",
        "unknown",
    ]


async def test_a_booked_meeting_starts_its_pre_read_once(
    session: AsyncSession, forms_on: None
) -> None:
    jo = await a_company(session)
    app, runner = an_app(Copy())
    booked = a_meeting(user_id=jo)
    form_id = await meeting_booked(app, session, booked)
    [form] = await forms(session)
    assert form.id == form_id and runner.started == [form_id]
    assert form.made_by == jo  # the person who booked is the pre-read's maker
    assert (form.company_key, form.company_name) == (COMPANY, "Sample Logistics Pty Ltd")
    assert (form.starts_at, form.ends_at, form.where) == (START, END, "in_person")
    assert form.meeting_id is None and form.status == "drafting"
    assert "0412" not in form.title  # kept with phone numbers left out, like every pre-read
    # Told a second time from the start (a retry): the same pre-read, and no second draft.
    assert await meeting_booked(app, session, booked) == form_id
    assert len(await forms(session)) == 1 and runner.started == [form_id]


async def test_a_meeting_in_our_copy_takes_that_meetings_own_pre_read(
    session: AsyncSession, forms_on: None
) -> None:
    jo = await a_company(session)
    app, runner = an_app(Copy(HUBSPOT_MEETING))
    form_id = await meeting_booked(app, session, a_meeting(user_id=jo, hubspot_meeting_id="9101"))
    [form] = await forms(session)
    assert (form.id, form.meeting_id) == (form_id, "9101") and runner.started == [form_id]
    # One that exists already (the morning job, or a person) is answered: nothing is drafted.
    again = a_meeting(user_id=jo, hubspot_meeting_id="9101")
    assert await meeting_booked(app, session, again) == form_id
    assert len(await forms(session)) == 1 and runner.started == [form_id]


async def test_told_again_the_pre_read_keeps_the_new_time_and_takes_the_hubspot_meeting(
    session: AsyncSession, forms_on: None
) -> None:
    jo = await a_company(session)
    app, runner = an_app(Copy())
    first = a_meeting(user_id=jo)
    form_id = await meeting_booked(app, session, first)
    assert form_id is not None
    later = START + timedelta(days=2)
    moved = BookedMeeting(
        **{
            **first.__dict__,
            "starts_at": later,
            "ends_at": later + timedelta(hours=1),
            "place_kind": "online",
            "hubspot_meeting_id": "9101",
            "form_id": form_id,
        }
    )
    assert await meeting_booked(app, session, moved) == form_id
    [form] = await forms(session)
    assert (form.starts_at, form.ends_at, form.where) == (
        later,
        later + timedelta(hours=1),
        "online",
    )
    assert form.meeting_id == "9101"
    assert runner.started == [form_id]  # nothing is drafted again
    # A pre-read that is gone answers nothing, and makes nothing.
    gone = BookedMeeting(**{**moved.__dict__, "form_id": uuid.uuid4()})
    assert await meeting_booked(app, session, gone) is None and len(await forms(session)) == 1


async def test_a_cancelled_meeting_starts_no_pre_read_and_changes_none(
    session: AsyncSession, forms_on: None
) -> None:
    """PLAN-V41 T2-1: a cancel tells the projects too. It needs no pre-read, and one it has stays
    as it was: it isn't moved, joined to the HubSpot meeting, or drafted again."""
    jo = await a_company(session)
    app, runner = an_app(Copy(HUBSPOT_MEETING))
    later = START + timedelta(days=2)
    gone: dict[str, Any] = {
        "what": "cancelled",
        "user_id": jo,
        "starts_at": later,
        "ends_at": later + timedelta(hours=1),
        "place_kind": "online",
        "hubspot_meeting_id": "9101",
    }
    # It had none.
    assert await meeting_booked(app, session, a_meeting(**gone)) is None
    assert (await session.scalars(select(MeetingForm))).all() == [] and runner.started == []
    # It has one.
    form_id = await meeting_booked(app, session, a_meeting(user_id=jo))
    assert form_id is not None and runner.started == [form_id]
    assert await meeting_booked(app, session, a_meeting(**gone, form_id=form_id)) is None
    [form] = (await session.scalars(select(MeetingForm))).all()
    await session.refresh(form)
    assert (form.id, form.starts_at, form.ends_at) == (form_id, START, END)
    assert (form.where, form.meeting_id) == ("in_person", None)
    assert runner.started == [form_id]


async def test_another_pre_read_keeps_its_hubspot_meeting(
    session: AsyncSession, forms_on: None
) -> None:
    jo = await a_company(session)
    app, _ = an_app(Copy(HUBSPOT_MEETING))
    # Typed before HubSpot had the meeting. Then someone started the HubSpot meeting's own.
    typed = await meeting_booked(app, session, a_meeting(user_id=jo))
    other = a_meeting(user_id=jo, hubspot_meeting_id="9101", title="Another")
    jobs = await meeting_booked(app, session, other)
    assert typed is not None and jobs is not None and typed != jobs
    again = a_meeting(user_id=jo, hubspot_meeting_id="9101", form_id=typed)
    assert await meeting_booked(app, session, again) == typed
    by_id = {form.id: form for form in await forms(session)}
    assert by_id[typed].meeting_id is None and by_id[jobs].meeting_id == "9101"


async def test_nothing_starts_while_pre_reads_are_off_or_the_company_is_unknown(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    jo = await a_company(session)
    app, runner = an_app(Copy())
    # Off, as it starts.
    assert await meeting_booked(app, session, a_meeting(user_id=jo)) is None
    assert await forms(session) == [] and runner.started == []

    async def on(_: AsyncSession) -> Settings:
        return Settings(_env_file=None, meeting_forms_enabled=True)

    monkeypatch.setattr(hook_module, "effective_settings", on)
    assert await meeting_booked(app, session, a_meeting(user_id=jo, company_id=None)) is None
    assert await meeting_booked(app, session, a_meeting(user_id=jo, company_id="999999")) is None
    assert await forms(session) == [] and runner.started == []


async def test_a_hook_that_fails_never_changes_the_booking(
    session: AsyncSession, forms_on: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The core calls the hook: what it raises is logged there, and the booking carries on."""
    jo = await a_company(session)
    app, _ = an_app(Copy())

    async def broken(*_: Any, **__: Any) -> Any:
        raise RuntimeError("the pre-read broke")

    monkeypatch.setattr(meeting_form, "start_form_for", broken)
    assert await tell_projects(app, session, [APP], a_meeting(user_id=jo)) is None
    assert await forms(session) == []


def an_item(meeting_id: str, *, typed: bool = False) -> MeetingItem:
    return MeetingItem(
        meeting=Meeting(id=meeting_id, title="A meeting", starts_at=START),
        company_name="Sample Logistics Pty Ltd",
        group=None,
        form=None,
        notes_logged=False,
        typed=typed,
    )


def a_booking_row(**changes: Any) -> BookingRow:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "user_id": None,
        "what": "booked",
        "title": "A meeting",
        "starts_at": START,
        "ends_at": START + timedelta(hours=1),
        "place_kind": "online",
        "place": None,
        "online_with": "teams",
        "company_id": "301",
        "company_name": "Sample Logistics Pty Ltd",
        "contact_id": None,
        "contact_name": None,
        "deal_id": None,
        "hubspot_meeting_id": None,
        "hubspot_done": True,
        "form_id": None,
        "follow_up": "none",
    }
    return BookingRow(**(values | changes))


async def test_meetings_booked_here_are_marked_through_the_core_hook(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    async def calendar(_: AsyncSession, meeting_ids: Sequence[str]) -> set[str]:
        assert list(meeting_ids) == ["9101", "9102"]  # a typed meeting is never asked about
        return {"9101"}

    spec = AppSpec(
        name="calendar",
        title="Calendar",
        route_prefix="/calendar",
        db_schema="calendar",
        router=APIRouter(),
        check_rules=lambda: None,
        booked_here=calendar,
    )
    items = [an_item("9101"), an_item("9102"), an_item("", typed=True)]
    await meeting_store.mark_booked_here(session, [spec], items)
    assert [found.booked_here for found in items] == [True, False, False]
    # With Calendar not loaded, no meeting is marked.
    await meeting_store.mark_booked_here(session, [], items)
    assert [found.booked_here for found in items] == [False, False, False]


@pytest.mark.parametrize(
    ("follow_up", "answered"),
    [("none", False), ("asked", False), ("skipped", False), ("done", True)],
)
async def test_an_answered_meeting_says_so(
    session: AsyncSession, follow_up: str, answered: bool
) -> None:
    """Its row never asks for notes that HubSpot has (PLAN-V41 T3-9)."""
    asked: list[BookingsAsk] = []

    async def here(_: AsyncSession, meeting_ids: Sequence[str]) -> set[str]:
        return {"9101"} & set(meeting_ids)

    async def rows(_: AsyncSession, ask: BookingsAsk) -> list[BookingRow]:
        asked.append(ask)
        return [a_booking_row(hubspot_meeting_id="9101", follow_up=follow_up)]

    spec = AppSpec(
        name="calendar",
        title="Calendar",
        route_prefix="/calendar",
        db_schema="calendar",
        router=APIRouter(),
        check_rules=lambda: None,
        booked_here=here,
        bookings=rows,
    )
    items = [an_item("9101"), an_item("9102")]
    await meeting_store.mark_booked_here(session, [spec], items)
    assert [item.answered for item in items] == [answered, False]
    assert [set(ask.meeting_ids) for ask in asked] == [{"9101"}]  # only the ones booked here
    await meeting_store.mark_booked_here(session, [spec], items[1:])
    assert len(asked) == 1  # none was: nothing more is read
