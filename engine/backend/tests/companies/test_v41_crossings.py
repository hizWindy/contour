"""PLAN-V41 T3-9: what crosses Calendar and the Assistant's helpers, on one made-up day.

Each helper has its own tests. These run them together, as a real morning does, with one made-up
Claude, HubSpot and Outlook:

- **A promise in yesterday's note** is found at 6:35. The week's summary waits for it, and tells
  Claude about it. The meeting's row, its list (the pre-read and the brief read that one), and Plan
  my day have it too.
- **A meeting booked a moment ago** is in the next plan for the day, and no task is put over it or
  over the way there. So is a meeting that was moved, and a cancelled one leaves its time free.
- **"How did it go?"** starts the thank-you email and reads the notes for a promise, in one send.

It is Wednesday 6 Jan 2027, 8:30 am in Melbourne. Every company and person here is made up.
"""

import asyncio
import json
import re
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import day_plan_job, promises_job, thank_you_writer, week_summary_job
from apps.companies.day_plan import DayPlanAnswer, TaskPlace
from apps.companies.promises import PromiseAnswer, PromisesAnswer
from apps.companies.thank_you import EmailLine, ThankYouAnswer
from apps.companies.week_summary import MeetingLines, WeekSummaryAnswer
from core.claude.client import Reply, claude_holder
from core.claude.pricing import Usage
from core.config import Settings
from core.hubspot.models import HubSpotContact
from core.hubspot.tasks import exact_ms
from core.schedules.jobs import JobContext
from tests.calendar.microsoft_fake import MS_SETTINGS
from tests.calendar.world import Cal, build_cal
from tests.companies.test_meeting_range_api import (
    DAY,
    JO,
    NORTHWIND,
    NOW,
    TODAY_10AM,
    a_copy,
    add,
    booking,
    meeting,
)
from tests.companies.test_week_summary_job import a_call
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

API = "/api/v1"
GUEST = "301"
SETTINGS: dict[str, Any] = {
    "anthropic_api_key": None,
    "ai_promises_enabled": True,
    "ai_week_summary_enabled": True,
    "ai_day_plan_enabled": True,
    "ai_thank_you_enabled": True,
    "call_notes_enabled": True,
    "meeting_forms_enabled": True,
    "prep_enabled": False,
}


def at(hour: int, minute: int = 0) -> datetime:
    """A time today in Melbourne."""
    return TODAY_10AM + timedelta(hours=hour - 10, minutes=minute)


# --- One made-up Claude for every helper ---------------------------------------------------------


def _promises(prompt: str) -> PromisesAnswer:
    """Each "I'll ... by ..." of the note."""
    note = json.loads(prompt.splitlines()[1])["note"]
    found = []
    for quote in re.findall(r"I'll [^.\n]+", note):
        what, _, when = quote.removeprefix("I'll ").partition(" by ")
        by_when = f"by {when}" if when else ""
        found.append(PromiseAnswer(what=what, whose="ours", quote=quote, by_when=by_when))
    return PromisesAnswer(promises=found)


def _summary(prompt: str) -> WeekSummaryAnswer:
    """For each meeting, one suggestion that rests on its promise, or on its first fact."""
    body = prompt.split("<meetings>\n")[1].split("\n</meetings>")[0]
    lines = []
    for one in (json.loads(line) for line in body.split("\n")):
        facts = {fact["id"]: fact["is"] for fact in one["known"]}
        rests_on = [key for key, what in facts.items() if "promise" in what] or list(facts)[:1]
        lines.append(
            MeetingLines(
                id=one["id"],
                about="A talk about the floor plans.",
                about_sources=rests_on,
                suggestion="Bring the floor plans." if rests_on else "",
                suggestion_sources=rests_on,
            )
        )
    return WeekSummaryAnswer(week="Your client meetings are here.", meetings=lines)


def _plan(prompt: str) -> DayPlanAnswer:
    """Every task, in the order it was given."""
    ids = re.findall(r'"id": ?"(t\d+)"', prompt)
    return DayPlanAnswer(order=[TaskPlace(id=key, reason="It's due today.") for key in ids])


def _thanks(prompt: str) -> ThankYouAnswer:
    """The next step that the notes name, and no more."""
    (quote,) = re.findall(r"I'll send [^.\n]+", prompt)[:1] or [""]
    step = EmailLine(text="We'll send the floor plans by Friday.", quote=quote)
    return ThankYouAnswer(thanks=EmailLine(text="", quote=""), agreed=[], next_steps=[step])


ANSWERS: dict[type[BaseModel], Callable[[str], BaseModel]] = {
    PromisesAnswer: _promises,
    WeekSummaryAnswer: _summary,
    DayPlanAnswer: _plan,
    ThankYouAnswer: _thanks,
}


@dataclass
class FakeClaude:
    """Answers each helper's own form, and keeps what it was asked, in order."""

    asked: list[tuple[type[BaseModel], str]] = field(default_factory=list)
    slow: type[BaseModel] | None = None  # this form's answer takes a moment

    def of(self, form: type[BaseModel]) -> list[str]:
        return [prompt for one, prompt in self.asked if one is form]

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Reply[Any]:
        self.asked.append((form, prompt))
        if form is self.slow:
            await asyncio.sleep(0.2)
        return Reply(
            model="claude-sonnet-5-5",
            stop_reason="end_turn",
            parsed=ANSWERS[form](prompt),
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=1_500, output_tokens=150),
            cost_usd=Decimal("0.01"),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


@pytest.fixture
async def cal(
    session_factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Cal]:
    made = build_cal(session_factory)
    made.world.clock.now = NOW
    made.world.app.state.clock = lambda: made.world.clock.now
    made.use(**MS_SETTINGS, **SETTINGS)

    async def current(_session: AsyncSession) -> Settings:
        return made.settings

    for module in (
        "promises_job",
        "week_summary_job",
        "day_plan_job",
        "thank_you_writer",
        "meeting_booked",
        "app",
    ):
        monkeypatch.setattr(f"apps.companies.{module}.effective_settings", current)
    monkeypatch.setattr("apps.companies.week_summary_job.LOOK_EVERY", timedelta(seconds=0.01))
    claude_holder._daily = None  # no other test's spend is remembered
    yield made
    claude_holder._daily = None
    app = made.world.app
    await promises_job.stop_promises(app)
    await week_summary_job.stop_week_summaries(app)
    await day_plan_job.stop_day_plans(app)
    await thank_you_writer.stop_thank_yous(app)
    await made.outlook.aclose()


@pytest.fixture
def claude(cal: Cal) -> FakeClaude:
    fake = FakeClaude()
    cal.world.app.state.claude_provider = lambda: fake
    return fake


@pytest.fixture
def hubspot(cal: Cal) -> FakeHubSpot:
    fake = FakeHubSpot()
    fake.grant_writes()
    fake.add_company(NORTHWIND, name="Northwind")
    cal.world.app.state.hubspot_provider = lambda: fake
    return fake


def a_task(fake: FakeHubSpot, task_id: str, subject: str, due: datetime, kind: str) -> None:
    fake.add_task(
        task_id,
        companies=(NORTHWIND,),
        hs_task_subject=subject,
        hs_task_status="NOT_STARTED",
        hs_task_type=kind,
        hs_timestamp=exact_ms(due),
        hubspot_owner_id=JO,
    )


async def told(cal: Cal, method: str, path: str, *, status: int = 200, **more: Any) -> Any:
    async with cal.signed_in() as browser:
        answer = await browser.request(method, f"{API}{path}", **more)
    assert answer.status_code == status, answer.text
    return answer.json()


# --- A promise, from the note to everywhere it helps -------------------------------------------


async def test_a_promise_in_a_note_reaches_the_summary_the_meeting_and_the_day(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot
) -> None:
    jo = (await a_copy(cal))["jo"]
    a_task(hubspot, "601", "Send the floor plans", at(12), "EMAIL")
    a_task(hubspot, "602", "Ring about the lease", at(12), "CALL")
    await add(
        cal,
        booking(jo, TODAY_10AM, title="Test fits", hubspot_meeting_id="71"),
        meeting("71", TODAY_10AM, title="Test fits"),
        a_call(
            "c1", NORTHWIND, "They liked it. I'll send the floor plans by Wednesday.", NOW - DAY
        ),
    )
    app, claude.slow = cal.world.app, PromisesAnswer

    def a_start() -> JobContext:
        return JobContext(app=app, schedule_id=uuid.uuid4(), settings={}, now=NOW)

    # The morning's three jobs. The summary starts while the notes are still being read.
    await promises_job.start_job(a_start())
    await week_summary_job.start_job(a_start())
    await app.state.week_summaries_job
    await day_plan_job.start_job(a_start())
    await app.state.day_plans_job
    asked = [form for form, _ in claude.asked]
    assert asked == [PromisesAnswer, WeekSummaryAnswer, DayPlanAnswer]

    # Claude was told of it, and the page says what the suggestion rests on.
    assert "a promise we still have to keep, due on Wednesday 6" in claude.of(WeekSummaryAnswer)[0]
    page = await told(cal, "GET", "/companies/week-summary")
    (mine,) = page["meetings"]
    assert mine["suggestion"] == "Bring the floor plans."
    assert [source["kind"] for source in mine["suggestion_sources"]] == ["promise"]

    # The meeting's row counts it. The pre-read and the brief read the company's own list.
    days = await told(cal, "GET", "/companies/meetings")
    (row,) = [one for one in days["items"] if one["company_name"] == "Northwind"]
    assert row["promises"] == 1
    listed = await told(cal, "GET", "/companies/promises", params={"company_key": NORTHWIND})
    (promise,) = listed["promises"]
    assert (promise["words"], promise["due_on"]) == ("Send the floor plans", "2027-01-06")

    # Its HubSpot task is joined to it, so the plan for today knows that it keeps a promise.
    assert "you promised" in claude.of(DayPlanAnswer)[0]
    plan = await told(cal, "GET", "/companies/day-plan")
    assert plan["ai_written"]
    assert {item["task"]["id"] for item in plan["items"] if item["task"]} == {"601", "602"}

    # Done takes it off everywhere that lists it.
    await told(cal, "PATCH", f"/companies/promises/{promise['id']}", json={"state": "done"})
    listed = await told(cal, "GET", "/companies/promises", params={"company_key": NORTHWIND})
    assert listed["promises"] == []
    days = await told(cal, "GET", "/companies/meetings")
    assert {one["promises"] for one in days["items"]} == {0}


# --- A booking, and the plan for the rest of the day --------------------------------------------


def the_day(plan: dict[str, Any]) -> list[tuple[str, datetime, datetime]]:
    return [
        (
            item["kind"],
            datetime.fromisoformat(item["starts_at"]),
            datetime.fromisoformat(item["ends_at"]),
        )
        for item in plan["items"]
    ]


async def planned(cal: Cal) -> dict[str, Any]:
    """ "Plan the rest of my day", and the plan once it is ready."""
    await told(cal, "POST", "/companies/day-plan", status=202)
    await day_plan_job.day_plan_runner(cal.world.app).wait()
    plan: dict[str, Any] = await told(cal, "GET", "/companies/day-plan")
    assert plan["state"] == "ready"
    return plan


async def test_the_rest_of_the_day_keeps_clear_of_a_meeting_booked_a_moment_ago(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot
) -> None:
    await a_copy(cal)
    await add(
        cal,
        HubSpotContact(
            hubspot_id=GUEST,
            hubspot_company_id=NORTHWIND,
            name="Pat Sample",
            email="pat.sample@northwind.example",
        ),
    )
    for task_id, kind in (("601", "CALL"), ("602", "EMAIL"), ("603", "TODO"), ("604", "TODO")):
        a_task(hubspot, task_id, f"Task {task_id}", at(12), kind)
    async with cal.signed_in() as browser:
        await cal.connect(browser)
    before = await planned(cal)
    assert {kind for kind, *_ in the_day(before)} == {"task", "gap"}

    # Booked for 9:00 today, at their office: no task may be in it, or on the way there and back.
    booked = await told(
        cal,
        "POST",
        "/calendar/bookings",
        status=201,
        json={
            "send_key": "card-key-0001",
            "source": "calendar",
            "title": "Northwind and Contour",
            "starts_at": at(9).isoformat(),
            "ends_at": at(10).isoformat(),
            "place_kind": "their_office",
            "place": "1 Sample Street, Melbourne",
            "company_id": NORTHWIND,
            "contact_id": GUEST,
        },
    )
    travel = timedelta(minutes=cal.settings.calendar_travel_minutes)
    after = await planned(cal)
    met = [(starts, ends) for kind, starts, ends in the_day(after) if kind == "meeting"]
    assert met == [(at(9), at(10))]
    tasks = [(starts, ends) for kind, starts, ends in the_day(after) if kind == "task"]
    assert len(tasks) + len(after["did_not_fit"]) == 4
    assert all(ends <= at(9) - travel or starts >= at(10) + travel for starts, ends in tasks)

    # Moved to 2:00 pm: the morning is free again, and the afternoon is kept.
    await told(
        cal,
        "POST",
        f"/calendar/bookings/{booked['id']}/move",
        json={
            "change_key": "move-key-0001",
            "starts_at": at(14).isoformat(),
            "ends_at": at(15).isoformat(),
        },
    )
    moved = the_day(await planned(cal))
    assert [(starts, ends) for kind, starts, ends in moved if kind == "meeting"] == [
        (at(14), at(15))
    ]
    assert not [
        one
        for kind, *one in moved
        if kind == "task" and one[0] < at(15) + travel and one[1] > at(14) - travel
    ]
    assert moved[0][:2] == ("task", before_first := the_day(before)[0][1]), before_first

    # Cancelled: nothing is left of it.
    await told(
        cal,
        "POST",
        f"/calendar/bookings/{booked['id']}/cancel",
        json={"change_key": "cancel-key-001"},
    )
    assert {kind for kind, *_ in the_day(await planned(cal))} == {"task", "gap"}


# --- "How did it go?" ---------------------------------------------------------------------------


async def test_how_did_it_go_starts_the_email_and_reads_the_promise(
    cal: Cal, claude: FakeClaude, hubspot: FakeHubSpot
) -> None:
    jo = (await a_copy(cal))["jo"]
    held = booking(
        jo,
        NOW - DAY,
        title="Northwind and Contour",
        hubspot_contact_id=GUEST,
        contact_name="Pat Sample",
        hubspot_meeting_id="71",
    )
    pat = HubSpotContact(hubspot_id=GUEST, hubspot_company_id=NORTHWIND, name="Pat Sample")
    await add(cal, pat, held)
    hubspot.add_meeting("71", companies=(NORTHWIND,), hs_meeting_title="Northwind and Contour")

    async def step() -> tuple[str, str]:
        """Which of Board's lists it is in, and what its follow-up says."""
        days = await told(
            cal, "GET", "/companies/meetings/range", params={"start": "2027-01-04", "days": 7}
        )
        (one,) = [item for item in days["items"] if item["booking_id"] == str(held.id)]
        return one["step"], one["follow_up"]

    assert await step() == ("needs_follow_up", "waiting")
    answer: dict[str, Any] = {
        "went": "held",
        "notes": "They want two desks. I'll send the floor plans by Friday.",
        "tasks": [],
        "next_step": None,
    }
    sent = await told(cal, "POST", f"/calendar/bookings/{held.id}/follow-up/send", json=answer)
    assert sent["status"] == "done"
    assert (await step())[0] == "done"  # its card leaves the list at once

    await thank_you_writer.writer_of(cal.world.app).wait()
    await asyncio.gather(*promises_job._state(cal.world.app).after)
    email = await told(
        cal, "GET", "/companies/meetings/thank-you", params={"booking_id": str(held.id)}
    )
    assert email["state"] == "ready" and "We'll send the floor plans by Friday" in email["body"]
    listed = await told(cal, "GET", "/companies/promises", params={"company_key": NORTHWIND})
    assert [one["words"] for one in listed["promises"]] == ["Send the floor plans"]
    assert {form for form, _ in claude.asked} == {ThankYouAnswer, PromisesAnswer}

    # Pressed again, it writes and asks nothing more.
    await told(cal, "POST", f"/calendar/bookings/{held.id}/follow-up/send", json=answer)
    await thank_you_writer.writer_of(cal.world.app).wait()
    await asyncio.gather(*promises_job._state(cal.world.app).after)
    assert len(claude.asked) == 2
