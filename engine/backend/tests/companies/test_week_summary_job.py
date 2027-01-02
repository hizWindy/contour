"""PLAN-V41 T2-6: when the week's summary is written, and what Calendar reads of it. With a made-up
Claude and HubSpot, and real rows.

- **The page's read never asks AI,** whatever state the summary is in.
- **The job** writes each person's week after What we promised has ended, and on a Friday the next
  week too. One person's fault never stops the next.
- **After a change** it is written again once the meetings have settled: five quick changes are one
  rewrite, 4 times a day at most.
- **"Write it again"** 6 times a day at most, and two presses at once write one.
- **A line goes with its promise** once that is done or was none, and "Write it again" is offered.
- **When it can't be written,** the text from before stays, with one plain line.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company and person here is made up.
"""

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from apps.calendar.tables import Booking
from apps.companies import promises_job
from apps.companies.api_week_summary import PROMISE_CHANGED
from apps.companies.app import APP, meetings_refreshed
from apps.companies.helper_models import Promise, PromiseRead, WeekSummary
from apps.companies.meeting_booked import meeting_booked
from apps.companies.person_deleted import person_deleted
from apps.companies.week_summary import MeetingLines, WeekSummaryAnswer
from apps.companies.week_summary_gather import Person
from apps.companies.week_summary_job import (
    CLAUDE_WORDS,
    INCOMPLETE,
    JOB,
    JOBS,
    NOBODY,
    NOTHING_KEPT,
    STILL_RUNNING,
    STOPPED,
    STUCK_WORDS,
    WEEKEND,
    WeekSummaryRunner,
    after_promises,
    estimate_job,
    job_running,
    start_job,
    stop_week_summaries,
    write_all,
)
from apps.companies.week_summary_store import CHANGES_A_DAY, WRITES_A_DAY, take
from core.ai_notes import HELPERS, may_ask, off_words
from core.auth.models import User
from core.booked_meetings import BookedMeeting
from core.claude.client import ClaudeError, Reply, claude_holder
from core.claude.pricing import Usage
from core.config import Settings
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.models import HubSpotCall, HubSpotDeal, HubSpotDealStage, HubSpotMeeting
from core.hubspot.tasks import exact_ms
from core.schedules.jobs import JobContext, JobSkipped
from core.searches.models import SearchLog
from tests.calendar.world import Cal, build_cal
from tests.companies.test_known_names import JOINS, another_client, names_reads
from tests.companies.test_meeting_range_api import (
    BOOK,
    DAY,
    HOUR,
    JO,
    LABS,
    LOGISTICS,
    MEETINGS,
    MONDAY,
    NORTHWIND,
    NOW,
    TODAY_10AM,
    a_copy,
    account,
    add,
    booking,
    meeting,
)
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

PAGE = "/api/v1/companies/week-summary"
RUNNING = "/api/v1/running"
WEEK = date(2027, 1, 4)
SETTINGS: dict[str, Any] = {
    "anthropic_api_key": None,
    "ai_week_summary_enabled": True,
    "ai_promises_enabled": True,
    "meeting_forms_enabled": False,  # the summary doesn't need the pre-reads
    "call_notes_enabled": True,
}
SETTLES = timedelta(seconds=0.05)


# --- The made-up Claude --------------------------------------------------------------------------


def written_from(prompt: str) -> WeekSummaryAnswer:
    """A good answer, made from the request: each suggestion rests on the first fact."""
    body = prompt.split("<meetings>\n")[1].split("\n</meetings>")[0]
    lines = []
    for one in (json.loads(line) for line in body.split("\n")):
        facts = [fact["id"] for fact in one["known"]]
        lines.append(
            MeetingLines(
                id=one["id"],
                about=f"A talk with {one['company']}." if "company" in one else "A talk.",
                about_sources=facts[-1:],
                suggestion="Ask who signs off." if facts else "",
                suggestion_sources=facts[:1],
            )
        )
    return WeekSummaryAnswer(week="Your client meetings are here.", meetings=lines)


@dataclass
class FakeClaude:
    asked: list[dict[str, Any]] = field(default_factory=list)
    answers: list[WeekSummaryAnswer | Exception | None] = field(default_factory=list)  # used first
    meanwhile: Callable[[], Any] | None = None  # awaited while Claude "thinks"
    cost: str = "0.02"

    def meetings(self, number: int = -1) -> list[dict[str, Any]]:
        """The meetings of one request, as Claude read them."""
        body = self.asked[number]["prompt"].split("<meetings>\n")[1].split("\n</meetings>")[0]
        return [json.loads(line) for line in body.split("\n")]

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Reply[Any]:
        self.asked.append({"system": system, "prompt": prompt, **more})
        if self.meanwhile is not None:
            await self.meanwhile()
        answer = self.answers.pop(0) if self.answers else written_from(prompt)
        if isinstance(answer, Exception):
            raise answer
        return Reply(
            model="claude-sonnet-5-5",
            stop_reason="end_turn",
            parsed=answer,
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=6_000, output_tokens=600),
            cost_usd=Decimal(self.cost),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


# --- The app, and a week of Jo's -----------------------------------------------------------------


@pytest.fixture
async def cal(
    session_factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    made.world.clock.now = NOW
    made.world.app.state.clock = lambda: made.world.clock.now
    made.use(**SETTINGS)

    async def current(_session: AsyncSession) -> Settings:
        return made.settings

    for module in ("week_summary_job", "meeting_booked", "app"):
        monkeypatch.setattr(f"apps.companies.{module}.effective_settings", current)
    made.world.app.state.week_summary_runner = WeekSummaryRunner(made.world.app, settles=SETTLES)
    claude_holder._daily = None  # no other test's spend is remembered
    yield made
    claude_holder._daily = None
    await stop_week_summaries(made.world.app)
    await made.outlook.aclose()


@pytest.fixture
def claude(cal: Cal) -> FakeClaude:
    fake = FakeClaude()
    cal.world.app.state.claude_provider = lambda: fake
    return fake


@pytest.fixture
def hubspot(cal: Cal) -> FakeHubSpot:
    fake = FakeHubSpot()
    cal.world.app.state.hubspot_provider = lambda: fake
    return fake


def runner(cal: Cal) -> WeekSummaryRunner:
    found: WeekSummaryRunner = cal.world.app.state.week_summary_runner
    return found


def a_call(call_id: str, company_id: str, said: str, at: datetime) -> HubSpotCall:
    return HubSpotCall(
        hubspot_id=call_id,
        hubspot_company_id=company_id,
        owner_id=JO,
        outcome="Connected",
        called_at=at,
        note=said,
        hubspot_url=f"https://app.hubspot.com/{call_id}",
    )


async def jos_week(cal: Cal) -> dict[str, User]:
    """Monday with Northwind (over), today with Northwind (booked here), tomorrow with Sample
    Logistics, and on Friday a first meeting with Sample Labs."""
    people = await a_copy(cal)
    await add(
        cal,
        meeting("m-over", MONDAY + 10 * HOUR, title="First look", notes="They liked the plan."),
        booking(
            people["jo"], TODAY_10AM, title="Test fits", about="Choosing between two test fits"
        ),
        meeting("m-log", TODAY_10AM + DAY, hubspot_company_id=LOGISTICS, title="Lease talk"),
        meeting("m-labs", TODAY_10AM + 2 * DAY, hubspot_company_id=LABS, title="Hello"),
        meeting("m-off", TODAY_10AM + 3 * HOUR, outcome="CANCELED", title="Called off"),
        meeting("m-sam", TODAY_10AM, owner_id="902", title="Sam's own"),
        *(
            a_call(f"c{n}", NORTHWIND, f"Call number {n}.", NOW - n * DAY)
            for n in (20, 21, 22, 23)  # the last 3 go
        ),
        HubSpotDealStage(
            pipeline_id="p", stage_id="s1", pipeline="Sales", label="Proposal", closed=False
        ),
        HubSpotDeal(
            hubspot_deal_id="d1",
            hubspot_company_id=NORTHWIND,
            name="Northwind HQ",
            stage="Proposal",
            pipeline_id="p",
            stage_id="s1",
            amount_aud=Decimal(480_000),
            close_date=date(2027, 3, 1),
            hubspot_url="https://app.hubspot.com/d1",
        ),
    )
    return people


async def promised(cal: Cal, company: str, words: str, **more: Any) -> None:
    """A promise of one of their notes, due yesterday."""
    note = uuid.uuid4().hex
    done = {"decided_at": NOW} if more.get("state", "open") != "open" else {}
    values: dict[str, Any] = {
        "source": "call",
        "source_id": note,
        "company_key": company,
        "company_name": "x",
        "words": words,
        "quote": words,
        "said_at": NOW - 10 * DAY,
        "due_on": date(2027, 1, 5),
        "position": 0,
        **done,
        **more,
    }
    read = PromiseRead(
        id=uuid.uuid4(),
        source="call",
        source_id=note,
        company_key=company,
        status="read",
        finished_at=NOW,
    )
    await add(cal, read)
    await add(cal, Promise(read_id=read.id, **values))


async def row(cal: Cal, user: User, week: date = WEEK) -> WeekSummary | None:
    async with cal.factory() as db:
        return await db.scalar(
            select(WeekSummary).where(
                WeekSummary.user_id == user.id, WeekSummary.week_start == week
            )
        )


async def count(cal: Cal) -> int:
    async with cal.factory() as db:
        return await db.scalar(select(func.count()).select_from(WeekSummary)) or 0


async def read(cal: Cal, login: str = "jo", **params: Any) -> dict[str, Any]:
    async with cal.signed_in(login) as browser:
        answer = await browser.get(PAGE, params=params)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def press(cal: Cal, login: str = "jo", *, status: int = 202) -> dict[str, Any]:
    async with cal.signed_in(login) as browser:
        answer = await browser.post(PAGE)
    assert answer.status_code == status, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def write(cal: Cal, **settings: Any) -> Any:
    return await write_all(cal.world.app, cal.use(**{**SETTINGS, **settings}), cal.world.clock.now)


def titles(page: dict[str, Any]) -> list[str]:
    return [one["meeting"]["title"] for one in page["meetings"]]


def by_title(page: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {one["meeting"]["title"]: one for one in page["meetings"]}


# --- One summary ---------------------------------------------------------------------------------


async def test_a_week_is_written_from_what_we_know_of_each_client(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot
) -> None:
    people = await jos_week(cal)
    await promised(cal, NORTHWIND, "send the revised floor plan")
    await promised(cal, NORTHWIND, "never mind", state="not_a_promise")
    hubspot.add_task(
        "601",
        companies=(NORTHWIND,),
        hs_task_subject="Send the fees",
        hs_task_status="NOT_STARTED",
        hs_timestamp=exact_ms(NOW + DAY),
        hubspot_owner_id=JO,
    )
    hubspot.add_task(
        "602",
        companies=("999",),
        hs_task_subject="Somebody else's company",
        hs_task_status="NOT_STARTED",
        hs_timestamp=exact_ms(NOW),
        hubspot_owner_id=JO,
    )
    done = await write(cal)
    assert (done.written, done.failed, len(claude.asked)) == (2, 0, 2)  # Jo's and Sam's

    (northwind, logistics, labs) = next(
        found for n in range(2) if len(found := claude.meetings(n)) == 3
    )
    assert northwind["about"] == "Choosing between two test fits"
    assert [(one["is"], one.get("words")) for one in northwind["known"]] == [
        (
            "a promise we still have to keep, late: it was due on Tuesday 5 January 2027, said on "
            "Sunday 27 December 2026",
            "send the revised floor plan",
        ),
        (
            "an open deal, at the stage Proposal, worth A$480,000, to close on Monday 1 March 2027",
            None,
        ),
        ("the last meeting with notes, on Monday 4 January 2027", "They liked the plan."),
        ("a call on Thursday 17 December 2026, ended as Connected", "Call number 20."),
        ("a call on Wednesday 16 December 2026, ended as Connected", "Call number 21."),
        ("a call on Tuesday 15 December 2026, ended as Connected", "Call number 22."),
        ("an open task of yours, due on Thursday 7 January 2027", "Send the fees"),
    ]
    assert (logistics["known"], labs["known"]) == ([], [])

    page = await read(cal)
    assert titles(page) == ["First look", "Test fits", "Lease talk", "Hello"]
    assert (page["state"], page["ai_written"], page["changed"], page["notes"]) == (
        "ready",
        True,
        False,
        [],
    )
    assert page["worth_it"] is False  # nothing changed since: no reason to write it again
    assert page["week"] == "Your client meetings are here."
    shown = by_title(page)
    assert shown["Test fits"]["about"] == "A talk with Northwind."
    assert shown["Test fits"]["about_sources"] == [
        {
            "kind": "task",
            "label": "Task, 7 Jan",
            "url": shown["Test fits"]["about_sources"][0]["url"],
        }
    ]
    assert shown["Test fits"]["suggestion"] == "Ask who signs off."
    assert [one["label"] for one in shown["Test fits"]["suggestion_sources"]] == ["Promise, 27 Dec"]
    assert shown["Lease talk"]["known"] == "First meeting. Nothing saved yet."
    assert (shown["First look"]["about"], shown["First look"]["known"]) == ("First look", None)
    kept = await row(cal, people["jo"])
    assert kept is not None and kept.cost_usd == Decimal("0.02")
    assert kept.facts["asked"] == 3 and kept.facts["names_ok"] is False
    async with cal.factory() as db:
        logged = list(await db.scalars(select(SearchLog)))
    assert {(one.app, one.step) for one in logged} == {("companies", "week_summary")}


async def test_no_name_of_our_copy_goes_and_it_is_read_once_for_all_the_notes(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot, engine: AsyncEngine
) -> None:
    """T3-9's review: the call is with Sample Logistics, and the person it names went."""
    await jos_week(cal)
    await add(cal, *another_client(), a_call("c1", LOGISTICS, JOINS, NOW - DAY))
    hubspot.add_task(
        "601",
        companies=(LOGISTICS,),
        hs_task_subject="Ring Priya Example",
        hs_task_status="NOT_STARTED",
        hs_timestamp=exact_ms(NOW + DAY),
        hubspot_owner_id=JO,
    )
    with names_reads(engine) as reads:
        await write(cal)
    assert len(reads) == 4  # Jo's week and Sam's: the companies once and the people once for each
    jos = next(n for n in range(2) if len(claude.meetings(n)) == 3)
    call, task = (one["words"] for one in claude.meetings(jos)[1]["known"])
    person, company = call.removesuffix(" will join.").split(" from ")
    assert task == f"Ring {person}"  # what HubSpot answers this moment is hidden too
    for name in ("Priya", "Northwind", "Sample"):
        assert name not in claude.asked[jos]["prompt"], name

    line = MeetingLines(
        id="m2",
        about="A talk.",
        about_sources=[],
        suggestion=f"Ask {person} of {company} to join.",
        suggestion_sources=[claude.meetings(jos)[1]["known"][0]["id"]],
    )
    claude.answers = [WeekSummaryAnswer(week="", meetings=[line])]
    await press(cal)
    await runner(cal).wait()
    shown = by_title(await read(cal))["Lease talk"]
    assert shown["suggestion"] == "Ask Priya Example of Northwind Traders to join."


async def test_the_pages_read_never_asks_ai_or_hubspot(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot
) -> None:
    people = await jos_week(cal)
    states = []

    async def look() -> dict[str, Any]:
        page = await read(cal)
        states.append(page["state"])
        return page

    page = await look()  # nothing is written yet
    assert page["week"] == "4 client meetings, on Mon, Wed, Thu and Fri."
    assert (page["ai_written"], page["written_at"], page["notes"]) == (False, None, [])
    assert page["worth_it"] is True  # AI can write the first one
    found = by_title(page)
    assert (found["Test fits"]["about"], found["Lease talk"]["about"]) == (
        "Choosing between two test fits",
        "Lease talk",
    )
    assert found["Test fits"]["known"] == "Last contact 4 Jan, a meeting."
    assert found["Lease talk"]["known"] == "No contact on record."
    assert all(one["suggestion"] is None for one in page["meetings"])
    async with cal.factory() as db:
        assert await take(db, people["jo"].id, WEEK, "job", now=NOW, stuck_before=NOW - HOUR)
        await db.commit()
    page = await look()
    assert (page["stage"], page["steps"], page["can_write"]) == (0, 2, False)
    assert titles(page) == ["First look", "Test fits", "Lease talk", "Hello"]  # code's own lines
    cal.world.clock.now = NOW + 10 * HOUR  # and a restart left it half made
    page = await look()
    assert page["notes"] == [f"{STUCK_WORDS} Here's what we know."]
    cal.use(**{**SETTINGS, "ai_week_summary_enabled": False})
    page = await look()
    assert page["notes"] == ["AI is off for this. Here's what we know."]
    assert (page["can_write"], page["why_not"]) == (
        False,
        "AI is off for this. An admin can switch it on in Admin, AI.",
    )
    assert states == ["own", "writing", "own", "own"]
    assert (await read(cal, week_start="2027-02-03"))["state"] == "no_meetings"
    assert claude.asked == [] and hubspot.calls == []


async def test_a_meeting_that_is_over_keeps_what_was_written_and_no_suggestion(
    cal: Cal, claude: FakeClaude
) -> None:
    people = await jos_week(cal)
    await write(cal)
    cal.world.clock.now = NOW + DAY - HOUR  # Thursday 7:30 am: the test fits are over
    await write(cal)
    assert [one["company"] for one in claude.meetings()] == ["{company1}", "{company2}"]
    found = by_title(await read(cal))
    assert found["Test fits"]["about"] == "A talk with Northwind."
    assert found["Test fits"]["about_sources"] != []  # its sources were kept with it
    assert (found["Test fits"]["suggestion"], found["Test fits"]["known"]) == (None, None)
    # The meeting is another company's now, so nothing of Northwind may show for it.
    async with cal.factory() as db:
        changed = update(Booking).where(Booking.user_id == people["jo"].id)
        await db.execute(changed.values(hubspot_company_id=LABS, company_name="Sample Labs"))
        await db.commit()
    found = by_title(await read(cal))
    assert found["Test fits"]["about"] == "Choosing between two test fits"
    assert found["Test fits"]["about_sources"] == []


async def test_with_more_than_12_meetings_ai_writes_about_the_next_12(
    cal: Cal, claude: FakeClaude
) -> None:
    await a_copy(cal)
    await add(cal, *(meeting(f"m{n:02}", NOW + (n + 1) * HOUR) for n in range(14)))
    await write(cal)
    assert len(claude.meetings()) == 12
    page = await read(cal)
    assert len(page["meetings"]) == 14
    assert page["notes"] == [
        "AI writes about your next 12 meetings. For the others, here's what we know."
    ]


async def test_when_hubspot_is_slow_it_goes_without_the_tasks_and_says_so(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot, monkeypatch: pytest.MonkeyPatch
) -> None:
    await jos_week(cal)

    async def too_slow(*_: Any, **__: Any) -> Any:
        raise HubSpotUnavailable("HubSpot is slow", "a technical line")

    monkeypatch.setattr(hubspot, "search_objects", too_slow)
    done = await write(cal)
    assert (done.written, done.failed) == (2, 0)
    page = await read(cal)
    assert page["state"] == "ready"
    assert page["notes"] == ["HubSpot was slow, so your open tasks aren't in this summary."]
    assert (page["can_write"], page["worth_it"]) == (True, True)  # the next try may have them


# --- When a promise isn't open any more ----------------------------------------------------------


async def the_promise(cal: Cal, **now_is: Any) -> None:
    """The one promise here, as a button on the pre-read or HubSpot's task leaves it."""
    async with cal.factory() as db:
        if "state" not in now_is:
            await db.execute(update(Promise).values(**now_is))
            await db.commit()
            return
        promise_id = await db.scalar(select(Promise.id))
    async with cal.signed_in("jo") as browser:
        answer = await browser.patch(f"/api/v1/companies/promises/{promise_id}", json=now_is)
    assert answer.status_code == 200, answer.text


@pytest.mark.parametrize("state", ["done", "not_a_promise"])
async def test_a_suggestion_goes_with_its_promise_and_write_it_again_is_offered(
    cal: Cal, claude: FakeClaude, state: str
) -> None:
    """T3-9's review: it stayed, with the promise as its source, and nothing was offered."""
    await jos_week(cal)
    await promised(cal, NORTHWIND, "send the revised floor plan")
    await write(cal)
    before = await read(cal)
    fits = by_title(before)["Test fits"]
    assert fits["suggestion"] == "Ask who signs off."
    assert [one["kind"] for one in fits["suggestion_sources"]] == ["promise"]
    assert (before["notes"], before["worth_it"]) == ([], False)

    await the_promise(cal, state=state)
    page = await read(cal)
    fits = by_title(page)["Test fits"]
    assert (fits["suggestion"], fits["suggestion_sources"]) == (None, [])
    assert fits["known"] == "Last contact 4 Jan, a meeting."
    assert fits["about"] == "A talk with Northwind."  # it rests on a call
    assert (page["notes"], page["worth_it"]) == ([PROMISE_CHANGED], True)
    assert page["changed"] is False  # no meeting did

    await the_promise(cal, state="open")  # Undo
    assert await read(cal) == before

    await the_promise(cal, state=state)
    claude.asked.clear()
    await press(cal)
    await runner(cal).wait()
    page = await read(cal)
    assert "floor plan" not in claude.asked[0]["prompt"]
    assert (page["notes"], page["worth_it"]) == ([], False)
    fits = by_title(page)["Test fits"]
    assert [one["kind"] for one in fits["suggestion_sources"]] == ["deal"]


async def test_what_a_meeting_is_about_goes_too_until_the_meeting_is_over(
    cal: Cal, claude: FakeClaude
) -> None:
    """Here the promise is all we know, and its task was ticked off in HubSpot."""
    await jos_week(cal)
    await promised(cal, LABS, "send the price list", hubspot_task_id="601", task_link="made")
    await write(cal)
    written = by_title(await read(cal))["Hello"]
    assert written["about"] == "A talk with Sample Labs."
    assert written["suggestion"] == "Ask who signs off."
    await the_promise(cal, task_state="done")
    page = await read(cal)
    hello = by_title(page)["Hello"]
    assert (hello["about"], hello["about_sources"], hello["suggestion"]) == ("Hello", [], None)
    assert page["notes"] == [PROMISE_CHANGED]

    cal.world.clock.now = TODAY_10AM + 2 * DAY + 2 * HOUR  # the week's last meeting is over
    page = await read(cal)
    hello = by_title(page)["Hello"]
    assert hello["about"] == written["about"]  # that is how it was
    assert (page["notes"], page["worth_it"]) == ([], False)  # there is nothing to write again


# --- After a change ------------------------------------------------------------------------------


async def changed(cal: Cal, user: User, one: Booking, what: Any = "booked") -> None:
    """What Calendar tells us once a booking is in Outlook."""
    told = BookedMeeting(
        booking_id=one.id,
        user_id=user.id,
        title=one.title,
        starts_at=one.starts_at,
        ends_at=one.ends_at,
        place_kind=one.place_kind,
        place=one.place,
        company_id=one.hubspot_company_id,
        company_name=one.company_name,
        contact_id=None,
        deal_id=None,
        hubspot_meeting_id=None,
        what=what,
    )
    async with cal.factory() as db:
        assert await meeting_booked(cal.world.app, db, told) is None  # pre-reads are off


async def booked(cal: Cal, user: User, hours: int, **more: Any) -> Booking:
    """A new booking, `hours` after today's meeting, and Calendar tells us."""
    one = booking(user, TODAY_10AM + hours * HOUR, **{"title": f"New {hours}", **more})
    await add(cal, one)
    await changed(cal, user, one)
    return one


async def test_five_quick_changes_are_one_rewrite(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    await write(cal)
    claude.asked.clear()
    app = cal.world.app
    app.state.week_summary_runner = WeekSummaryRunner(app, settles=timedelta(seconds=1.5))
    for hours in range(2, 7):
        await booked(cal, people["jo"], hours)
    page = await read(cal)
    assert (page["state"], page["changed"]) == ("ready", True)
    assert len(titles(page)) == 9  # each shows at once, before the rewrite
    assert claude.asked == []
    await runner(cal).wait()
    assert len(claude.asked) == 1
    page = await read(cal)
    assert (page["changed"], page["writes_left"]) == (False, WRITES_A_DAY)
    assert by_title(page)["New 4"]["about"] == "A talk with Northwind."
    kept = await row(cal, people["jo"])
    assert kept is not None and kept.changed_at is None
    assert (kept.trigger, kept.change_rewrites, kept.made_by) == ("change", 1, None)


async def test_a_change_that_is_undone_writes_nothing(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    await write(cal)
    claude.asked.clear()
    app = cal.world.app
    app.state.week_summary_runner = WeekSummaryRunner(app, settles=timedelta(seconds=30))
    one = await booked(cal, people["jo"], 3)
    await asyncio.gather(*runner(cal)._looks)
    assert len(runner(cal)._waiting) == 1
    async with cal.factory() as db:
        await db.execute(update(Booking).where(Booking.id == one.id).values(status="cancelled"))
        await db.commit()
    await changed(cal, people["jo"], one, "cancelled")
    await runner(cal).wait()  # at once: the timer is gone
    kept = await row(cal, people["jo"])
    assert kept is not None and (kept.changed_at, kept.change_rewrites) == (None, 0)
    assert claude.asked == []


async def test_it_is_written_again_4_times_a_day_at_most(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    await write(cal)
    claude.asked.clear()
    for hours in range(2, 2 + CHANGES_A_DAY + 2):
        await booked(cal, people["jo"], hours)
        await runner(cal).wait()
    assert len(claude.asked) == CHANGES_A_DAY
    page = await read(cal)
    assert (page["changed"], page["worth_it"]) == (True, True)  # and the page says so
    cal.world.clock.now = NOW + DAY
    await booked(cal, people["jo"], 30)
    await runner(cal).wait()
    assert len(claude.asked) == CHANGES_A_DAY + 1


async def test_a_meeting_changed_in_hubspot_has_that_persons_week_written_again(
    cal: Cal, claude: FakeClaude
) -> None:
    people = await jos_week(cal)
    await write(cal)
    claude.asked.clear()

    async def refreshed() -> None:
        async with cal.factory() as db:
            await meetings_refreshed(cal.world.app, db, NOW)
        await runner(cal).wait()

    await refreshed()
    assert claude.asked == []  # nothing changed
    async with cal.factory() as db:
        moved = update(HubSpotMeeting).where(HubSpotMeeting.hubspot_id == "m-log")
        await db.execute(moved.values(starts_at=TODAY_10AM + DAY + 2 * HOUR))
        await db.commit()
    # A restart can lose the timer. The page says so by itself, and the next read writes it.
    assert (await read(cal))["changed"] is True
    await refreshed()
    assert len(claude.asked) == 1
    sams = await row(cal, people["sam"])
    assert sams is not None and sams.trigger == "job"


async def test_a_booking_gives_a_week_its_first_summary_this_week_only(
    cal: Cal, claude: FakeClaude
) -> None:
    people = await a_copy(cal)
    no_tick = await account(cal, "ana", None, features=(BOOK,))
    for user, hours in ((people["jo"], 7 * 24), (no_tick, 2)):  # next week, and no Meetings tick
        await booked(cal, user, hours)
        await runner(cal).wait()
    assert (await count(cal), claude.asked) == (0, [])
    await booked(cal, people["jo"], 2)
    await runner(cal).wait()
    kept = await row(cal, people["jo"])
    assert kept is not None and (kept.status, kept.trigger) == ("ready", "change")


async def test_a_change_while_it_is_being_written_waits_for_its_turn(
    cal: Cal, claude: FakeClaude
) -> None:
    people = await jos_week(cal)
    thinking, go_on = asyncio.Event(), asyncio.Event()

    async def think() -> None:
        thinking.set()
        await go_on.wait()

    claude.meanwhile = think
    await press(cal)
    await thinking.wait()
    await booked(cal, people["jo"], 4)
    await asyncio.sleep(4 * SETTLES.total_seconds())
    assert len(claude.asked) == 1  # one at a time
    go_on.set()
    await runner(cal).wait()
    assert len(claude.asked) == 2
    assert (await read(cal))["changed"] is False


async def test_while_it_is_off_nothing_starts(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    cal.use(**{**SETTINGS, "ai_week_summary_enabled": False})
    await booked(cal, people["jo"], 2)
    async with cal.factory() as db:
        await meetings_refreshed(cal.world.app, db, NOW)
    assert not runner(cal)._looks and not runner(cal)._waiting
    assert (await count(cal), claude.asked) == (0, [])


# --- "Write it again" ----------------------------------------------------------------------------


async def test_write_it_again_starts_one_and_the_page_reads_it(
    cal: Cal, claude: FakeClaude
) -> None:
    people = await jos_week(cal)
    started = await press(cal)
    assert (started["state"], started["stage"], started["writes_left"]) == (
        "writing",
        0,
        WRITES_A_DAY - 1,
    )
    await runner(cal).wait()
    page = await read(cal)
    assert (page["state"], page["ai_written"]) == ("ready", True)
    kept = await row(cal, people["jo"])
    assert kept is not None and kept.made_by == people["jo"].id
    async with cal.signed_in() as browser:  # and the top bar knows of it
        running = (await browser.get(RUNNING)).json()
    (mine,) = [one for one in running["yours"] if one["kind"] == "week_summary"]
    assert (mine["subject"], mine["status"], mine["link"]) == (
        "The week of 4 January",
        "ready",
        "/calendar?summary=2027-01-04",
    )


async def test_write_it_again_over_a_written_summary_says_so_at_once(
    cal: Cal, claude: FakeClaude
) -> None:
    """The answer to the press has the steps, and the lines from before stay until the new ones
    are here. A second press in that moment asks for nothing."""
    people = await jos_week(cal)
    await press(cal)
    await runner(cal).wait()
    await booked(cal, people["jo"], 2)
    before = await read(cal)
    assert (before["state"], before["changed"]) == ("ready", True)
    asked, go_on = len(claude.asked), asyncio.Event()
    claude.meanwhile = go_on.wait
    async with cal.signed_in() as one, cal.signed_in() as two:
        answers = await asyncio.gather(one.post(PAGE), two.post(PAGE))
    assert sorted(answer.status_code for answer in answers) == [200, 202]
    assert all(answer.json()["state"] == "writing" for answer in answers)
    assert all(answer.json()["week"] == before["week"] for answer in answers)
    go_on.set()
    await runner(cal).wait()
    assert len(claude.asked) == asked + 1
    after = await read(cal)
    assert (after["state"], after["changed"]) == ("ready", False)


async def test_two_presses_at_once_write_one(cal: Cal, claude: FakeClaude) -> None:
    await jos_week(cal)
    go_on = asyncio.Event()
    claude.meanwhile = go_on.wait
    async with cal.signed_in() as one, cal.signed_in() as two:
        answers = await asyncio.gather(one.post(PAGE), two.post(PAGE))
    assert sorted(answer.status_code for answer in answers) == [200, 202]
    assert all(answer.json()["state"] == "writing" for answer in answers)
    go_on.set()
    await runner(cal).wait()
    assert (len(claude.asked), await count(cal)) == (1, 1)


async def test_it_can_be_pressed_6_times_a_day(cal: Cal, claude: FakeClaude) -> None:
    await jos_week(cal)
    for _ in range(WRITES_A_DAY):
        await press(cal)
        await runner(cal).wait()
    page = await read(cal)
    assert (page["can_write"], page["writes_left"]) == (False, 0)
    refused = await press(cal, status=409)
    assert refused["code"] == "week_summary_limit"
    assert page["why_not"] == f"{refused['title']}. {refused['detail']}"
    assert len(claude.asked) == WRITES_A_DAY
    cal.world.clock.now = NOW + DAY
    assert (await read(cal))["writes_left"] == WRITES_A_DAY


async def test_why_it_cannot_be_pressed(cal: Cal, claude: FakeClaude) -> None:
    await jos_week(cal)
    cal.use(**{**SETTINGS, "ai_week_summary_enabled": False})
    assert (await press(cal, status=409))["code"] == "ai_off"
    cal.use(**{**SETTINGS, "ai_week_summary_cap_usd": Decimal(0)})
    refused = await press(cal, status=409)
    assert (refused["code"], refused["detail"]) == (
        "week_summary_ai_limit",
        "The week's summary has reached its AI limit for today.",
    )
    cal.use(**SETTINGS)
    cal.world.clock.now = NOW + 3 * DAY  # Saturday: every meeting is over
    assert (await press(cal, status=409))["code"] == "week_summary_nothing_to_write"
    page = await read(cal)
    assert page["why_not"] == (
        "There is nothing left to sum up. Each client meeting of this week has started or is over."
    )
    assert (await count(cal), claude.asked) == (0, [])


async def test_who_may_read_it_and_who_may_press(cal: Cal, claude: FakeClaude) -> None:
    await jos_week(cal)
    await account(cal, "vic", None, role="viewer", features=(MEETINGS, BOOK))
    await account(cal, "ana", None, features=(BOOK,))
    async with cal.signed_in("vic") as browser:
        assert (await browser.get(PAGE)).json()["state"] == "no_meetings"
        assert (await browser.post(PAGE)).json()["code"] == "viewer_read_only"
    async with cal.signed_in("ana") as browser:
        for answer in (await browser.get(PAGE), await browser.post(PAGE)):
            assert (answer.status_code, answer.json()["code"]) == (403, "feature_not_allowed")
    async with cal.world.browser() as browser:
        assert (await browser.get(PAGE)).status_code == 401


# --- When it can't be written --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("answers", "why", "counts"),
    [
        ([ClaudeError("Claude answered 500", "technical")], CLAUDE_WORDS["claude_error"], False),
        ([None, None], INCOMPLETE, True),
        ([WeekSummaryAnswer(week="You have 99 meetings.", meetings=[])], NOTHING_KEPT, True),
    ],
)
async def test_when_it_cannot_be_written_the_text_from_before_stays(
    cal: Cal, claude: FakeClaude, answers: list[Any], why: str, counts: bool
) -> None:
    await jos_week(cal)
    await write(cal)
    claude.answers = list(answers)
    await press(cal)
    await runner(cal).wait()
    page = await read(cal)
    assert (page["state"], page["week"]) == ("ready", "Your client meetings are here.")
    assert page["notes"] == [f"{why} This is the summary from before."]
    assert page["worth_it"] is True  # another try may go better
    assert page["writes_left"] == WRITES_A_DAY - counts  # a try AI never answered is given back


async def test_with_nothing_from_before_codes_own_lines_show_and_say_why(
    cal: Cal, claude: FakeClaude
) -> None:
    await jos_week(cal)
    claude.answers = [ClaudeError("Claude answered 500", "technical")]
    await press(cal)
    await runner(cal).wait()
    page = await read(cal)
    assert (page["state"], page["ai_written"]) == ("own", False)
    assert page["notes"] == ["Claude couldn't write this. Here's what we know."]
    assert page["week"] == "4 client meetings, on Mon, Wed, Thu and Fri."


async def test_a_stop_keeps_the_text_and_says_so(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    thinking = asyncio.Event()

    async def think() -> None:
        thinking.set()
        await asyncio.Event().wait()

    claude.meanwhile = think
    await press(cal)
    await thinking.wait()
    await booked(cal, people["jo"], 5)
    await runner(cal).stop()
    kept = await row(cal, people["jo"])
    assert kept is not None
    assert (kept.status, kept.error, kept.person_rewrites) == ("failed", STOPPED, 0)
    runner(cal).look()
    assert not runner(cal)._looks and not runner(cal)._waiting  # nothing starts again


async def test_a_person_deleted_meanwhile_takes_it_with_them(
    cal: Cal, claude: FakeClaude, caplog: pytest.LogCaptureFixture
) -> None:
    people = await jos_week(cal)

    async def gone() -> None:
        async with cal.factory() as db:
            assert "week_summaries" in await person_deleted(cal.world.app, db, people["jo"].id)
            await db.commit()

    claude.meanwhile = gone
    await press(cal)
    with caplog.at_level(logging.INFO):
        await runner(cal).wait()
    assert await count(cal) == 0
    assert not [record for record in caplog.records if record.levelno >= logging.ERROR]


async def test_no_log_line_holds_a_name_or_a_word_of_a_note(
    cal: Cal, claude: FakeClaude, caplog: pytest.LogCaptureFixture
) -> None:
    await jos_week(cal)
    await promised(cal, NORTHWIND, "send the revised floor plan")
    with caplog.at_level(logging.DEBUG, logger="apps.companies"):
        claude.answers = [None, WeekSummaryAnswer(week="99 meetings.", meetings=[])]
        await write(cal)
    lines = " ".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "week_summaries_done" in lines
    for word in ("Northwind", "Sample", "floor plan", "99 meetings", "Call number"):
        assert word not in lines


# --- The job -------------------------------------------------------------------------------------


def a_start(cal: Cal, now: datetime = NOW) -> JobContext:
    cal.world.clock.now = now
    return JobContext(app=cal.world.app, schedule_id=uuid.uuid4(), settings={}, now=now)


async def the_job(cal: Cal) -> Any:
    return await cal.world.app.state.week_summaries_job


async def test_it_starts_on_weekdays_and_one_start_at_a_time(cal: Cal, claude: FakeClaude) -> None:
    await jos_week(cal)
    with pytest.raises(JobSkipped, match=WEEKEND):
        await start_job(a_start(cal, NOW + 3 * DAY))
    cal.use(**{**SETTINGS, "ai_week_summary_enabled": False})
    with pytest.raises(JobSkipped, match=off_words(HELPERS["week_summary"])):
        await start_job(a_start(cal))
    cal.use(**SETTINGS)
    context = a_start(cal)
    assert (await start_job(context)).ref == "week-summaries:2027-01-06"
    assert await job_running(context)
    with pytest.raises(JobSkipped, match=STILL_RUNNING):
        await start_job(context)
    done = await the_job(cal)
    assert (done.people, done.written, done.skipped) == (3, 2, 1)  # Priya meets nobody
    assert not await job_running(context)
    await start_job(context)  # a second start on the same day writes nothing twice
    assert ((await the_job(cal)).written, len(claude.asked)) == (0, 2)


async def test_it_says_so_when_nobody_gets_one(cal: Cal, claude: FakeClaude) -> None:
    await account(cal, "ana", None, features=(BOOK,))
    with pytest.raises(JobSkipped, match=NOBODY):
        await start_job(a_start(cal))


async def test_on_a_friday_it_writes_next_week_too(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    await add(cal, meeting("m-next", TODAY_10AM + 7 * DAY, title="Next week's"))
    friday = a_start(cal, NOW + 2 * DAY)
    await start_job(friday)
    await the_job(cal)
    this_week = await row(cal, people["jo"])
    next_week = await row(cal, people["jo"], WEEK + 7 * DAY)
    assert this_week is not None and next_week is not None
    assert (
        "The week of Monday 11 January 2027. It has 1 client meeting." in claude.asked[-1]["prompt"]
    )
    page = await read(cal, week_start="2027-01-15")
    assert (page["week_start"], titles(page)) == ("2027-01-11", ["Next week's"])


async def test_it_waits_for_what_we_promised_to_end(
    cal: Cal, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    await jos_week(cal)
    monkeypatch.setattr("apps.companies.week_summary_job.LOOK_EVERY", timedelta(seconds=0.01))
    reading = asyncio.Event()
    promises_job._state(cal.world.app).job = asyncio.create_task(reading.wait())
    await start_job(a_start(cal))
    await asyncio.sleep(0.2)
    assert claude.asked == []
    await promised(cal, NORTHWIND, "send the revised floor plan")
    reading.set()
    await the_job(cal)
    assert any("send the revised floor plan" in one["prompt"] for one in claude.asked)
    context = a_start(cal)
    assert await after_promises(context)  # it isn't running: no wait at all
    stuck = asyncio.create_task(asyncio.Event().wait())
    promises_job._state(cal.world.app).job = stuck
    assert not await after_promises(context, most=timedelta(seconds=0.05))  # not for ever
    stuck.cancel()


async def test_while_what_we_promised_is_off_no_promise_is_given(
    cal: Cal, claude: FakeClaude
) -> None:
    await jos_week(cal)
    await promised(cal, NORTHWIND, "send the revised floor plan")
    await write(cal, ai_promises_enabled=False)
    assert not any("floor plan" in one["prompt"] for one in claude.asked)


async def test_one_persons_fault_never_stops_the_next_and_the_cap_does(
    cal: Cal, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def today(session: AsyncSession, *of: Any, **more: Any) -> Any:
        """The request log keeps the computer's own time: here it is the test's day."""
        await session.execute(update(SearchLog).values(created_at=NOW))
        return await may_ask(session, *of, **more)

    for module in ("week_summary_job", "api_week_summary"):
        monkeypatch.setattr(f"apps.companies.{module}.may_ask", today)
    people = await jos_week(cal)
    claude.answers = [ValueError("a fault of ours")]
    done = await write(cal)
    assert (done.written, done.failed, done.left) == (1, 1, 0)
    async with cal.factory() as db:
        await db.execute(delete(WeekSummary))
        await db.execute(delete(SearchLog))
        await db.commit()
    done = await write(cal, ai_week_summary_cap_usd=Decimal("0.02"))
    assert (done.written, done.failed, done.left) == (1, 0, 2)
    late = "jo" if await row(cal, people["jo"]) is None else "sam"
    page = await read(cal, late)
    assert page["notes"] == [
        "The week's summary has reached its AI limit for today. Here's what we know."
    ]


async def test_what_a_start_would_cost(cal: Cal, claude: FakeClaude) -> None:
    await a_copy(cal)
    estimate = await estimate_job(a_start(cal))
    assert (estimate.valid, estimate.problem, estimate.typical_usd) == (True, None, Decimal("0.09"))
    assert "US$0.03 a person (TBC), for 3 people" in estimate.basis
    cal.use(**{**SETTINGS, "ai_week_summary_enabled": False})
    estimate = await estimate_job(a_start(cal))
    assert estimate.problem == off_words(HELPERS["week_summary"])
    assert estimate.typical_usd == 0


def test_the_job_is_one_of_companies_and_starts_off() -> None:
    (job,) = JOBS
    assert job.key == JOB and job in APP.jobs
    assert job.default is not None and not job.default.enabled
    assert (job.default.cadence.at.hour, job.default.cadence.at.minute) == (6, 40)


async def test_a_deleted_or_switched_off_account_gets_none(cal: Cal, claude: FakeClaude) -> None:
    people = await jos_week(cal)
    async with cal.factory() as db:
        await db.execute(update(User).where(User.id == people["jo"].id).values(active=False))
        await db.commit()
        none = await take(db, people["jo"].id, WEEK, "job", now=NOW, stuck_before=NOW - HOUR)
        assert none is None
    done = await write(cal)
    assert (done.people, done.written) == (2, 1)
    assert Person.of(people["jo"]).owner_id == JO
