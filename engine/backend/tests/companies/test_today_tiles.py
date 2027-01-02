"""Today's tiles (PLAN-V33 T4-1) through Today's route, on the test database: a fake HubSpot for
the tasks and made-up meetings in place of core's reads. No Claude, and no real HubSpot.

- A meeting says who is coming (names only, never me) and where its pre-read is.
- Deals carry their amount. Every item carries its context: the last contact, the newest call's
  note on one line with email addresses and phone numbers blanked, and the deal's value and stage.
- One read gives every item's context: the number of queries doesn't grow with the tasks, or
  with my meetings in the next 15 days (PLAN-V41 T1-4).
- Since yesterday: on a Monday it counts from the start of Friday, Melbourne time; new leads
  show only with the Lead Finder's Results tick; with nothing to say the part is null; a pre-read
  counts by when it was sent to me and who sent it to me, as a teammate may send it again.
- My week: my calls since Monday (a call in both Contour and HubSpot counts once) and my first
  meetings this month, as Reporting counts them, with no Reporting tick; the targets only for
  the BD team; my tasks done since 00:00 today, counted by HubSpot with each read of my tasks,
  and null when it can't count them.
- A part that fails is left out, and the rest still shows.
- Nothing asks Claude.

Made-up companies and people only (Northwind, Jo Sample, Sample Logistics Pty Ltd).
"""

import logging
import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, date, datetime
from decimal import Decimal
from functools import partial
from typing import Any

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from apps.companies.meeting_store import MeetingSource
from apps.companies.tables import CallNote
from core.api.deps import claude_dependency, settings_dependency
from core.auth.features import Feature
from core.claude.client import claude_holder
from core.coresignal.changes import ChangeCompany, save_change
from core.coresignal.moves import Move
from core.hubspot import meetings as hubspot_meetings
from core.hubspot.client import HubSpotMissingScope, HubSpotUnavailable
from core.hubspot.meetings import MeetingsStatus
from core.hubspot.models import (
    HubSpotCall,
    HubSpotContact,
    HubSpotDeal,
    HubSpotDealStage,
    HubSpotMeeting,
    HubSpotOwner,
    HubSpotOwnerTeam,
    HubSpotWrite,
)
from core.hubspot.people import NO_NAME
from core.hubspot.tasks import done_count
from tests.companies.helpers import add, company
from tests.companies.test_assistant_api import COMPANIES, account
from tests.companies.test_call_notes_api import notes_settings
from tests.companies.test_meetings_api import form, meeting, melbourne
from tests.companies.test_today import DayMeetings, a_task, ms, sent_to, signed_in, today
from tests.core.auth_world import START, World
from tests.core.hubspot_fake import FakeHubSpot
from tests.lead_finder.factories import make_lead

pytestmark = pytest.mark.integration
# START is 8 pm on Wednesday 4 Nov 2026 in Melbourne. Mia Sample is HubSpot owner o1.
LONG_NOTE = (
    "Send the floor plan.\n\nJo asked us to call her on 0412 345 678 or write to "
    "jo.sample@example.com about the Level 3 fit-out, budget around 250k and a move in March "
    "next year after the lease ends."
)
NOTE_LINE = (
    "Send the floor plan. Jo asked us to call her on [number left out] or write to [email left "
    "out] about the Level 3 fit-out, budget around 250…"
)
CONTEXT = {
    "last_contact": "2026-11-03",
    "last_call": {"called_at": "2026-11-01T23:00:00Z", "note": NOTE_LINE},
    "deal": {
        "id": "701",
        "name": "Sample Logistics - Level 3",
        "stage": "Proposal",
        "amount_aud": "250000.00",
    },
}
ON_IT = {"attendee_owner_ids": ["o1", "o2", "o3", "o2"], "contact_ids": ["c1", "c2", "c3", "c9"]}
MEETINGS = [
    meeting("9201", "201", "o1", melbourne(4, 21), title="Walk-through", **ON_IT),
    meeting("9202", "202", "o1", melbourne(5, 9), title="Lease review"),
    meeting("9203", "201", "o1", melbourne(5, 11), title="Design brief"),
    meeting("9204", "201", "o1", melbourne(5, 14), title="Budget"),
]


def deal(deal_id: str, company_id: str, stage: str, **more: Any) -> HubSpotDeal:
    return HubSpotDeal(
        hubspot_deal_id=deal_id,
        hubspot_company_id=company_id,
        name=more.pop("name", f"Deal {deal_id}"),
        stage=stage,
        **more,
    )


@pytest.fixture
def settings(world: World) -> Iterator[dict[str, Any]]:
    """Call notes and Meetings on. A test changes them with `settings.update(...)`."""
    chosen: dict[str, Any] = {"meeting_forms_enabled": True}
    world.app.dependency_overrides[settings_dependency] = lambda: notes_settings(**chosen)
    yield chosen


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    fake = FakeHubSpot()
    a_task(fake, "501", melbourne(4, 9), hs_task_subject="Call Jo Sample back")
    world.app.state.hubspot_provider = lambda: fake
    return fake


@pytest.fixture
def meetings(world: World) -> DayMeetings:
    made = DayMeetings(meetings=list(MEETINGS))
    world.app.state.meeting_source = made.source()
    return made


async def a_copy(world: World) -> None:
    """Sample Logistics: talked to on 3 Nov, three calls (the newest with a note is 2 Nov's),
    my active deal, Lee's newer one and a won one. Northwind: nothing. Lee is o2; o3 has no name.
    Contacts: Jo Sample, one with no name, and one saved with only an address."""
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd", owner_id="o1", last_contacted=date(2026, 11, 3)),
        company("202", "Northwind"),
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        HubSpotOwner(owner_id="o3", name=None),
        HubSpotContact(hubspot_id="c1", hubspot_company_id="201", name="Jo Sample"),
        HubSpotContact(hubspot_id="c2", hubspot_company_id="201", name=NO_NAME),
        HubSpotContact(hubspot_id="c3", hubspot_company_id="201", name="jo.sample@example.com"),
        *(
            HubSpotDealStage(
                pipeline_id="default",
                stage_id=stage,
                pipeline="Sales Pipeline",
                label=label,
                closed=closed,
            )
            for stage, label, closed in (
                ("proposal", "Proposal", False),
                ("closedwon", "Ordered - Contract Signed", True),
            )
        ),
        HubSpotCall(
            hubspot_id="k1", hubspot_company_id="201", called_at=melbourne(2, 10), note=LONG_NOTE
        ),
        HubSpotCall(
            hubspot_id="k2", hubspot_company_id="201", called_at=melbourne(3, 10), note="  "
        ),  # newer, but no note
        HubSpotCall(
            hubspot_id="k3",
            hubspot_company_id="201",
            called_at=melbourne(1, 10),
            note="An older note",
        ),
    )
    stage = {"pipeline_id": "default", "stage_id": "proposal"}
    await add(
        world,
        deal(
            "701",
            "201",
            "Proposal",
            name="Sample Logistics - Level 3",
            owner_id="o1",
            amount_aud=Decimal("250000"),
            close_date=date(2026, 11, 2),
            created_in_hubspot=date(2026, 9, 1),
            **stage,
        ),
        deal(
            "702",
            "201",
            "Proposal",
            name="Sample Logistics - Perth",
            owner_id="o2",
            amount_aud=Decimal("90000"),
            created_in_hubspot=date(2026, 10, 1),
            **stage,
        ),
        deal(
            "703",
            "201",
            "Ordered - Contract Signed",
            owner_id="o1",
            created_in_hubspot=date(2026, 10, 20),
            pipeline_id="default",
            stage_id="closedwon",
        ),
        form("9201", "sent"),
        form("9203", "drafting"),
        form("9204", "failed"),
    )


# --- Who is coming, the pre-read, the amounts and the context ----------------------------------


async def test_a_meeting_says_who_is_coming_and_where_its_pre_read_is(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    walk, lease, brief, budget = found["meetings"]
    assert walk["attendees"] == [
        {"name": "Lee Sample", "side": "contour"},
        {"name": "Jo Sample", "side": "client"},
    ]  # never me (o1), once each; no name, "Name not on record" or an address never shows
    assert (lease["attendees"], brief["attendees"]) == ([], [])
    assert [m["pre_read"] for m in found["meetings"]] == [
        "ready",  # sent
        "not_started",  # none
        "drafting",
        "not_started",  # its last try failed
    ]
    assert walk["context"] == brief["context"] == CONTEXT  # its deal's value is the deal's
    assert lease["context"] == {"last_contact": None, "last_call": None, "deal": None}
    assert budget["form"]["status"] == "failed"  # the form itself is still there


async def test_every_item_gets_its_context_and_deals_their_amount(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    """The context: the company's last contact, its newest call with a note (one line, the
    address and the number blanked, cut to 140 characters) and its active deal, mine first
    (Lee's newer deal and the won one aren't it). A deal's own context is the deal itself."""
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    [task] = found["tasks"]
    assert task["context"] == CONTEXT
    [nudge] = found["deals"]  # 701's close date passed; 702 is Lee's, 703 won
    assert (nudge["id"], nudge["amount_aud"]) == ("701", "250000.00")
    assert nudge["context"] == CONTEXT
    assert "0412" not in str(found) and "jo.sample@example.com" not in str(found)


# --- One read, whatever the number of tasks ----------------------------------------------------


async def counted(
    engine: AsyncEngine, read: Callable[[], Awaitable[dict[str, Any]]]
) -> tuple[int, dict[str, Any]]:
    """How many statements the database ran while `read` ran, and its answer."""
    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        found = await read()
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)
    return len(statements), found


async def test_the_number_of_queries_doesnt_grow_with_the_number_of_tasks(
    world: World,
    engine: AsyncEngine,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
) -> None:
    await a_copy(world)
    await add(world, *(company(f"3{n:02}", f"Sample Company {n} Pty Ltd") for n in range(12)))
    hubspot.tasks.clear()
    for n in range(2):
        a_task(hubspot, f"60{n:02}", melbourne(4, 9), companies=(f"3{n:02}",))
    async with signed_in(world, "mia", owner="o1") as (client, _):
        await today(client)
        world.clock.advance(minutes=5)  # the kept tasks are read again
        few, two = await counted(engine, lambda: today(client))
        for n in range(2, 12):
            a_task(hubspot, f"60{n:02}", melbourne(4, 9), companies=(f"3{n:02}",))
        world.clock.advance(minutes=5)
        many, twelve = await counted(engine, lambda: today(client))
    assert (len(two["tasks"]), len(twelve["tasks"])) == (2, 12)
    assert all(task["context"] is not None for task in twelve["tasks"])
    assert many == few


async def test_my_meetings_ahead_are_one_read_however_many_there_are(
    world: World, engine: AsyncEngine, settings: dict[str, Any], hubspot: FakeHubSpot
) -> None:
    """Core's own reads of our copy, for my next meeting (PLAN-V41 T1-4): 15 days ahead, in as
    many queries with 61 meetings of mine as with one."""

    async def ready(session: AsyncSession) -> MeetingsStatus:
        return MeetingsStatus(state="ready")

    world.app.state.meeting_source = MeetingSource(
        upcoming=partial(hubspot_meetings.upcoming, now=START),
        past=partial(hubspot_meetings.past, now=START),
        status=ready,
    )
    names = [f"Sample Company {n} Pty Ltd" for n in range(12)]
    await add(world, *(company(f"3{n:02}", name) for n, name in enumerate(names)))
    await add(world, a_meeting("9400", "300", "o1", melbourne(17, 9)))
    async with signed_in(world, "mia", owner="o1") as (client, _):
        await today(client)
        few, one = await counted(engine, lambda: today(client))
        await add(
            world,
            *(
                a_meeting(f"95{n:02}", f"3{n % 12:02}", "o1", melbourne(6 + n % 12, 8 + n // 12))
                for n in range(60)
            ),
        )
        many, sixty = await counted(engine, lambda: today(client))
    assert one["next_meeting"]["meeting"]["company"]["name"] == names[0]
    assert sixty["next_meeting"]["meeting"]["title"] == "Meeting 9500"
    assert (one["meetings"], sixty["meetings"]) == ([], [])
    assert many == few


# --- A part that fails is left out ---------------------------------------------------------------


async def broken(session: AsyncSession, *_: Any, **__: Any) -> Any:
    """A read that fails in the database: the transaction can't go on until it is rolled back."""
    await session.execute(text("SELECT 1 / 0"))


async def test_a_part_that_fails_is_left_out_and_the_rest_still_shows(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The names and the context fail in the database. The meetings and the items still show,
    without them; the deal keeps its own context; the pre-reads after them still read who I am
    (the account isn't lost with the failed read); the log says which part, and nothing else."""
    monkeypatch.setattr("apps.companies.today.people_names", broken)
    monkeypatch.setattr("apps.companies.store.today_context", broken)
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today_tiles"):
            found = await today(client)
    assert [m["attendees"] for m in found["meetings"]] == [[], [], [], []]
    assert found["meetings"][0]["pre_read"] == "ready"
    assert [m["context"] for m in found["meetings"]] == [None] * 4
    assert found["tasks"][0]["context"] is None
    assert found["deals"][0]["context"] == {**CONTEXT, "last_call": None}
    assert found["calls"] == {"to_confirm": 0, "needs_look": 0}
    failed = [r for r in caplog.records if r.getMessage() == "today_part_failed"]
    assert [(r.__dict__["part"], r.__dict__["error"]) for r in failed] == [
        ("attendees", "DataError"),
        ("context", "DataError"),
    ]
    assert all("mia@" not in str(r.__dict__) for r in failed)


# --- No AI ---------------------------------------------------------------------------------------


async def test_nothing_asks_claude(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Every part reads our own data: Claude is never asked, and no part failed quietly."""
    asked: list[str] = []

    def no_claude(*_: Any) -> Any:
        asked.append("claude")
        raise AssertionError("Today never asks Claude")

    monkeypatch.setattr(claude_holder, "get", no_claude)
    world.app.dependency_overrides[claude_dependency] = no_claude
    await a_copy(world)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today_tiles"):
            found = await today(client)
    assert found["meetings"] and found["tasks"] and found["deals"]
    assert asked == []
    assert not [r for r in caplog.records if r.getMessage() == "today_part_failed"]


# --- Since yesterday (choice 23) -----------------------------------------------------------------

MONDAY = melbourne(9, 10)  # 10 am on Monday 9 Nov 2026 in Melbourne
EVERY_TICK: tuple[Feature, ...] = (*COMPANIES, "companies.deals", "lead_finder.results")
NEW_COO = Move(
    kind="new_leader", words="Jump on this now: a new COO", on=date(2026, 11, 2), role="COO"
)


async def a_move(world: World, hubspot_id: str, at: Any) -> None:
    async with world.factory() as session:
        await save_change(
            session,
            source="tracking",
            at=at,
            company=ChangeCompany(domain=f"sample{hubspot_id}.com.au", hubspot_id=hubspot_id),
            moves=[NEW_COO],
        )
        await session.commit()


async def a_weekend(world: World) -> dict[str, Any]:
    """Since Thursday: deals that moved, pre-reads sent, big moves and leads, either side of
    00:00 on Friday 6 Nov, Melbourne time."""
    lee = await account(world, "lee", owner="o2")
    stage = {"pipeline_id": "default", "stage_id": "proposal"}
    sent_to_mia = [sent_to(owner_id="o1", name="Mia Sample", task="sent")]
    on_friday = form("9301", "sent", sent_at=melbourne(6, 8), sent_by=lee.id, sent_to=sent_to_mia)
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd", owner_id="o1"),
        company("202", "Northwind", owner_id="o1"),
        *(
            HubSpotDealStage(
                pipeline_id="default",
                stage_id=stage_id,
                pipeline="Sales Pipeline",
                label=label,
                closed=closed,
            )
            for stage_id, label, closed in (
                ("proposal", "Proposal", False),
                ("closedwon", "Ordered - Contract Signed", True),
            )
        ),
        make_lead("Delta Freight", result="pass", created_at=melbourne(6, 1)),  # Friday
        make_lead("Echo Legal", result="pass", created_at=melbourne(5, 22)),  # Thursday
        make_lead("Foxtrot Foods", result="drop", created_at=melbourne(7, 1)),  # not good
        make_lead("Golf Mining", result="pass", created_at=melbourne(7, 2), hubspot_id="201"),
    )
    await add(
        world,
        deal(
            "801",
            "202",
            "Proposal",
            name="Northwind - Fitout",
            owner_id="o1",
            stage_entered_at=melbourne(6, 0, 30),
            **stage,
        ),  # 30 minutes into Friday
        deal(
            "802", "201", "Proposal", owner_id="o1", stage_entered_at=melbourne(5, 23, 30), **stage
        ),  # Thursday night
        deal(
            "803",
            "201",
            "Ordered - Contract Signed",
            owner_id="o1",
            stage_entered_at=melbourne(7, 10),
            pipeline_id="default",
            stage_id="closedwon",
        ),
        deal(
            "804", "201", "Proposal", owner_id="o2", stage_entered_at=melbourne(7, 11), **stage
        ),  # Lee's
        on_friday,
        form(
            "9302", "sent", sent_at=melbourne(5, 23, 59), sent_by=lee.id, sent_to=sent_to_mia
        ),  # Thursday
        form("9303", "draft", sent_to=sent_to_mia),
    )
    await a_move(world, "201", melbourne(7, 12))  # Saturday
    await a_move(world, "202", melbourne(5, 20))  # Thursday
    return {"pre_read": str(on_friday.id)}


async def test_on_a_monday_since_yesterday_counts_from_the_start_of_friday(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    world.clock.now = MONDAY
    made = await a_weekend(world)
    async with signed_in(world, "mia", owner="o1", features=EVERY_TICK) as (client, mia):
        await add(  # one I sent myself, on Saturday: not news to me
            world,
            form(
                "9304",
                "sent",
                sent_at=melbourne(7, 9),
                sent_by=mia.id,
                sent_to=[sent_to(owner_id="o1")],
            ),
        )
        found = await today(client)
    assert found["since_yesterday"] == {
        "start": "2026-11-05T13:00:00Z",  # 00:00 on Friday 6 Nov, Melbourne time
        "day": "2026-11-06",
        "words": "Since Friday",
        "new_leads": {
            "count": 1,  # Delta Freight; Thursday's, the dropped one and the one in HubSpot aren't
            "link": "/results?result=pass&result=director_review&created_since=2026-11-06",
        },
        "deals_moved": {
            "count": 1,  # Thursday night's, the won one and Lee's don't count
            "deals": [
                {
                    "id": "801",
                    "name": "Northwind - Fitout",
                    "company": {"key": "202", "name": "Northwind"},
                    "stage": "Proposal",
                    "moved_at": "2026-11-05T13:30:00Z",
                }
            ],
            "link": "/deals/801",
        },
        "news": {"count": 1, "link": "/companies/201"},  # Thursday's move is older
        "pre_reads": {"count": 1, "link": f"/assistant/meetings/{made['pre_read']}"},
    }


async def test_since_yesterday_reads_who_sent_each_pre_read_to_me_and_when(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    """A teammate may send someone's pre-read again (PLAN-V33): my line in it says when I got it
    and who first sent it to me. The pre-read's own sent_at and sent_by are for older lines."""
    world.clock.now = MONDAY
    mia, lee = await account(world, "mia", owner="o1"), await account(world, "lee", owner="o2")
    async with signed_in(world, "jos", owner="o3", features=EVERY_TICK) as (client, jo):
        again = form(
            "9311",
            "sent",
            sent_at=melbourne(5, 9),  # Mia sent it on Thursday ...
            sent_by=mia.id,
            sent_to=[
                sent_to(owner_id="o2", at=melbourne(5, 9).isoformat(), by=str(mia.id)),
                # ... and Lee sent it again to me on Saturday: news to me.
                sent_to(owner_id="o3", at=melbourne(7, 9).isoformat(), by=str(lee.id)),
            ],
        )
        await add(
            world,
            company("201", "Sample Logistics Pty Ltd", owner_id="o1"),
            again,
            form(  # Lee sent it on Friday, and I sent it to myself on Saturday: not news to me.
                "9312",
                "sent",
                sent_at=melbourne(6, 9),
                sent_by=lee.id,
                sent_to=[sent_to(owner_id="o3", at=melbourne(7, 10).isoformat(), by=str(jo.id))],
            ),
        )
        found = await today(client)
    assert found["since_yesterday"]["pre_reads"] == {
        "count": 1,
        "link": f"/assistant/meetings/{again.id}",
    }


async def test_new_leads_show_only_with_the_results_tick_and_nothing_to_say_is_null(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    world.clock.now = MONDAY
    await add(world, make_lead("Delta Freight", result="pass", created_at=melbourne(6, 1)))
    async with signed_in(world, "kim", owner="o5") as (client, _):  # the Companies ticks only
        kims = await today(client)
    finder: tuple[Feature, ...] = (*COMPANIES, "lead_finder.results")
    async with signed_in(world, "lee", owner="o2", features=finder) as (client, _):
        lees = await today(client)
    assert kims["since_yesterday"] is None  # nothing else to say: the line is left out
    assert lees["since_yesterday"]["new_leads"]["count"] == 1
    assert lees["since_yesterday"]["deals_moved"] is None


async def test_more_than_one_deal_that_moved_names_the_newest_three(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    """With the Deals tick its link is the Deals tab; without it, there is no one page."""
    world.clock.now = MONDAY
    stage = {"pipeline_id": "default", "stage_id": "proposal"}
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd"),
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="proposal",
            pipeline="Sales Pipeline",
            label="Proposal",
            closed=False,
        ),
    )
    await add(
        world,
        *(
            deal(
                f"80{n}",
                "201",
                "Proposal",
                owner_id="o1",
                stage_entered_at=melbourne(7, 9 + n),
                **stage,
            )
            for n in range(4)
        ),
    )
    deals_tick: tuple[Feature, ...] = (*COMPANIES, "companies.deals")
    async with signed_in(world, "mia", owner="o1", features=deals_tick) as (client, _):
        with_tab = (await today(client))["since_yesterday"]["deals_moved"]
    async with signed_in(world, "vic", owner="o1") as (client, _):  # no Deals tick
        without = (await today(client))["since_yesterday"]["deals_moved"]
    assert (with_tab["count"], with_tab["link"]) == (4, "/deals")
    assert [d["id"] for d in with_tab["deals"]] == ["803", "802", "801"]  # the newest first
    assert (without["count"], without["link"]) == (4, None)


# --- My week (choice 24) -------------------------------------------------------------------------


def a_call(call_id: str, owner: str, at: Any, company_id: str = "201") -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=call_id, hubspot_company_id=company_id, owner_id=owner, called_at=at
    )


def a_log(
    made_by: uuid.UUID, at: Any, *, landed: str | None = None, **more: Any
) -> tuple[HubSpotWrite | None, CallNote]:
    """A call logged in Contour, and the HubSpot write it became when its call `landed`."""
    write = None
    if landed is not None:
        write = HubSpotWrite(
            id=uuid.uuid4(),
            app="companies",
            subject=f"call_note:{landed}",
            status="done",
            plan={},
            result={"steps": [{"step": "call", "status": "done", "hubspot_id": landed}]},
        )
    log = CallNote(
        made_by=made_by,
        company_key="201",
        company_name="Sample Logistics Pty Ltd",
        text="Spoke to Jo Sample about the lease.",
        source=more.pop("source", "typed"),
        called_at=at,
        status=more.pop("status", "logged"),
        write_id=write.id if write is not None else None,
        **more,
    )
    return write, log


def a_meeting(meeting_id: str, company_id: str, owner: str, at: Any, **more: Any) -> HubSpotMeeting:
    return HubSpotMeeting(
        hubspot_id=meeting_id,
        hubspot_company_id=company_id,
        owner_id=owner,
        title=f"Meeting {meeting_id}",
        starts_at=at,
        **more,
    )


async def a_week(world: World, mia: uuid.UUID, lee: uuid.UUID) -> None:
    """START is 8 pm on Wednesday 4 Nov: the week began at 00:00 on Monday 2 Nov, the month on
    Sunday 1 Nov (Melbourne time)."""
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd"),
        *(company(f"30{n}", f"Sample Company {n} Pty Ltd") for n in range(1, 7)),
        a_call("h1", "o1", melbourne(3, 10)),  # mine, this week
        a_call("h2", "o1", melbourne(1, 10)),  # mine, last Sunday: last week
        a_call("h3", "o2", melbourne(3, 10)),  # Lee's
        a_call("h4", "o1", melbourne(3, 11)),  # the HubSpot call Contour's n1 became
        a_call("h5", "o1", melbourne(4, 9)),  # the HubSpot call a meeting's notes became
        # First meetings this month (each company's first that wasn't cancelled, with no deal
        # before it):
        a_meeting("m1", "301", "o1", melbourne(2, 10)),  # yes
        a_meeting("m0", "302", "o2", melbourne(20, 10, month=10)),  # 302 met Lee first
        a_meeting("m2", "302", "o1", melbourne(3, 10)),  # no: not 302's first
        a_meeting("m3", "303", "o1", melbourne(3, 11)),  # no: 303 had a deal before it
        a_meeting("m4", "304", "o1", melbourne(4, 9), outcome="CANCELED"),  # no: cancelled
        a_meeting("m5", "305", "o1", melbourne(25, 10, month=10), outcome="CANCELED"),
        a_meeting("m6", "305", "o1", melbourne(3, 14)),  # yes: the cancelled one doesn't count
        a_meeting("m7", "306", "o1", melbourne(6, 10)),  # no: Friday, not yet
        HubSpotDeal(
            hubspot_deal_id="903",
            hubspot_company_id="303",
            name="Sample Company 3 - Fitout",
            stage="Proposal",
            created_in_hubspot=date(2026, 10, 15),
        ),
    )
    logs = [
        a_log(mia, melbourne(3, 11), landed="h4"),  # in both: counted once, from HubSpot's copy
        a_log(mia, melbourne(4, 9, 30), status="to_confirm"),  # not sent yet: Contour's own
        a_log(mia, melbourne(4, 9), landed="h5", source="transcript"),  # a meeting's notes
        a_log(lee, melbourne(4, 10)),  # Lee's
    ]
    await add(world, *(write for write, _ in logs if write is not None))
    await add(world, *(log for _, log in logs))


async def test_my_week_counts_each_call_once_and_my_first_meetings_with_no_reporting_tick(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    lee = await account(world, "lee", owner="o2")
    async with signed_in(world, "mia", owner="o1") as (client, mia):  # no dashboards.bd tick
        await a_week(world, mia.id, lee.id)
        found = await today(client)
    assert found["my_week"] == {
        "week_start": "2026-11-01T13:00:00Z",  # 00:00 on Monday 2 Nov, Melbourne time
        "calls": 3,  # h1, h4 (with its Contour log) and the log not sent yet
        "calls_target": None,  # no BD team is set
        "month_start": "2026-10-31T13:00:00Z",  # 00:00 on Sunday 1 Nov, Melbourne time
        "first_meetings": 2,  # m1 and m6
        "first_meetings_target": None,
        "tasks_done_today": None,  # HubSpot isn't connected in this test
    }


async def test_my_week_shows_its_targets_only_to_the_bd_team(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    settings["bd_team_name"] = " bd  team "  # case and spaces don't matter, as in Reporting
    await add(
        world,
        HubSpotOwner(owner_id="o1", name="Mia Sample"),
        HubSpotOwner(owner_id="o2", name="Lee Sample"),
        HubSpotOwnerTeam(owner_id="o1", team_id="t1", team_name="BD Team"),
        HubSpotOwnerTeam(owner_id="o2", team_id="t2", team_name="Sales"),
    )
    async with signed_in(world, "mia", owner="o1") as (client, _):
        mias = (await today(client))["my_week"]
    async with signed_in(world, "lee", owner="o2") as (client, _):
        lees = (await today(client))["my_week"]
    assert (mias["calls_target"], mias["first_meetings_target"]) == (14, 4)
    assert (lees["calls_target"], lees["first_meetings_target"]) == (None, None)
    assert (lees["calls"], lees["first_meetings"]) == (0, 0)  # his numbers still show


async def test_my_week_needs_a_hubspot_user(
    world: World, settings: dict[str, Any], meetings: DayMeetings
) -> None:
    async with signed_in(world, "kim", owner=None) as (client, _):
        found = await today(client)
    assert found["my_week"] is None  # it counts by HubSpot user
    assert found["calls"] == {"to_confirm": 0, "needs_look": 0}  # the rest still shows


# --- My week's tasks done today, from HubSpot ----------------------------------------------------

MIDNIGHT = datetime(2026, 11, 3, 13, 0, tzinfo=UTC)  # 00:00 on Wednesday 4 Nov, Melbourne time


def a_done(hubspot: FakeHubSpot, task_id: str, done_at: datetime, owner: str = "o1") -> None:
    """A task ticked done in HubSpot at `done_at`."""
    a_task(
        hubspot,
        task_id,
        done_at,
        hs_task_status="COMPLETED",
        hs_task_completion_date=ms(done_at),
        hubspot_owner_id=owner,
    )


async def test_my_week_counts_my_tasks_done_today_with_each_read_of_my_tasks(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Mine, done since 00:00 today, Melbourne time: one search after each read of my tasks, and
    the count kept with them in between, so HubSpot is asked no more often than for the tasks."""
    a_done(hubspot, "611", melbourne(4, 8))
    a_done(hubspot, "612", melbourne(4, 0))  # 00:00 today counts
    a_done(hubspot, "613", melbourne(3, 23, 59))  # yesterday doesn't
    a_done(hubspot, "614", melbourne(4, 9), owner="o2")  # Lee's doesn't
    asked: list[datetime] = []

    async def counted(found: Any, owner_id: str, *, since: datetime) -> int:
        asked.append(since)
        return await done_count(found, owner_id, since=since)

    monkeypatch.setattr("apps.companies.today.done_count", counted)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        first = (await today(client))["my_week"]["tasks_done_today"]
        world.clock.advance(minutes=4)
        a_done(hubspot, "615", melbourne(4, 20, 2))  # done in HubSpot since
        kept = (await today(client))["my_week"]["tasks_done_today"]
        world.clock.advance(minutes=1)  # 5 minutes: my tasks are read again, and counted again
        again = (await today(client))["my_week"]["tasks_done_today"]
    assert (first, kept, again) == (2, 2, 3)
    assert asked == [MIDNIGHT, MIDNIGHT]


async def test_a_new_day_counts_my_tasks_done_again_at_once(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    world.clock.now = melbourne(4, 23, 58)
    a_done(hubspot, "611", melbourne(4, 23, 50))
    async with signed_in(world, "mia", owner="o1") as (client, _):
        before = (await today(client))["my_week"]["tasks_done_today"]
        world.clock.advance(minutes=3)  # 00:01 on Thursday: my tasks are kept, the count isn't
        after = (await today(client))["my_week"]["tasks_done_today"]
    assert (before, after) == (1, 0)


async def test_tasks_done_today_is_null_when_hubspot_wont_count_them(
    world: World,
    settings: dict[str, Any],
    hubspot: FakeHubSpot,
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A refused count leaves it null, and the rest of My week and of Today still shows. The log
    says the error's type, and nothing else."""

    async def refused(*_: Any, **__: Any) -> int:
        raise HubSpotMissingScope([])

    monkeypatch.setattr("apps.companies.today.done_count", refused)
    async with signed_in(world, "mia", owner="o1") as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today"):
            found = await today(client)
    week = found["my_week"]
    assert week["tasks_done_today"] is None
    assert (week["calls"], week["first_meetings"]) == (0, 0)
    assert (found["tasks_state"], [task["id"] for task in found["tasks"]]) == ("ok", ["501"])
    failed = [r for r in caplog.records if r.getMessage() == "today_done_failed"]
    assert [r.__dict__["error"] for r in failed] == ["HubSpotMissingScope"]
    assert all("mia@" not in str(r.__dict__) for r in failed)


async def test_while_my_tasks_cant_be_read_hubspot_isnt_asked_to_count(
    world: World, settings: dict[str, Any], hubspot: FakeHubSpot, meetings: DayMeetings
) -> None:
    hubspot.fail["search_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")]
    async with signed_in(world, "mia", owner="o1") as (client, _):
        found = await today(client)
    assert (found["tasks_state"], found["my_week"]["tasks_done_today"]) == ("failed", None)
    assert hubspot.calls == ["search_tasks"]  # the failed read only: no count


async def test_since_yesterday_and_my_week_fail_on_their_own(
    world: World,
    settings: dict[str, Any],
    meetings: DayMeetings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The deals that moved and My week fail in the database. Since yesterday keeps its other
    counts, My week is left out, the contexts read after them still show, and the log says which
    part, and nothing else."""
    monkeypatch.setattr("apps.companies.today_store.deals_moved", broken)
    monkeypatch.setattr("apps.companies.today_tiles.my_calls", broken)
    world.clock.now = MONDAY
    made = await a_weekend(world)
    async with signed_in(world, "mia", owner="o1", features=EVERY_TICK) as (client, _):
        with caplog.at_level(logging.WARNING, logger="apps.companies.today_tiles"):
            found = await today(client)
    since = found["since_yesterday"]
    assert since["deals_moved"] is None
    assert (since["new_leads"]["count"], since["news"]["count"]) == (1, 1)
    assert since["pre_reads"] == {"count": 1, "link": f"/assistant/meetings/{made['pre_read']}"}
    assert found["my_week"] is None
    assert [move["hubspot_id"] for move in found["moves"]] == ["201", "202"]
    assert all(move["context"] is not None for move in found["moves"])
    failed = [r for r in caplog.records if r.getMessage() == "today_part_failed"]
    assert [(r.__dict__["part"], r.__dict__["error"]) for r in failed] == [
        ("since_deals_moved", "DataError"),
        ("my_week", "DataError"),
    ]
    assert all("mia@" not in str(r.__dict__) for r in failed)
