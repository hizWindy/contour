"""PLAN-V41 T3-5: Plan my day, made and shown, with a made-up Claude, HubSpot and calendar.

- **A full day, an empty day, a day off and a day with more than fits** each read right.
- **A task finished after the plan was made** shows as done, one moved on as moved, and one that is
  gone isn't shown. Only Tasks' own copy is asked: reading a plan never reads HubSpot.
- **HubSpot not answering:** the meetings and the gaps show, and the page says the tasks are
  missing. Making it again doesn't count as one of the day's six.
- **Claude off, out of money, failing or wrong:** the tasks are in the order they're due, with one
  plain line.
- **Only the person can read theirs,** two starts at once make one and pay once, and a restart
  never leaves one waiting for good. No log holds a word of it, and nothing is written to HubSpot.

The rules alone are in `test_day_plan.py`. Made-up companies and people only.
"""

import asyncio
import dataclasses
import logging
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from decimal import Decimal
from typing import Any, cast

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from apps.companies.api_day_plan import (
    CALENDAR_FAILED,
    NO_ROOM,
    NOTHING_DUE,
    TASKS_MISSING,
    WEEKEND,
)
from apps.companies.day_plan import (
    CAP_REACHED,
    CLAUDE_WORDS,
    INCOMPLETE,
    NOTHING_KEPT,
    OFF,
    TASKS_MOST,
    DayPlanAnswer,
    TaskPlace,
)
from apps.companies.day_plan_job import (
    JOB,
    JOBS,
    NOBODY,
    STOPPED,
    STUCK,
    STUCK_WORDS,
    TASKS_READ,
    day_plan_runner,
    estimate_job,
    laid_over,
    plan_all,
    start_job,
    stop_day_plans,
)
from apps.companies.day_plan_job import WEEKEND as WEEKEND_JOB
from apps.companies.day_plan_store import REMAKES, people
from apps.companies.helper_models import DayPlan, Promise, PromiseRead
from apps.companies.meeting_store import MeetingSource
from core.api.deps import settings_dependency
from core.auth.models import User
from core.claude.client import ClaudeError, Reply, claude_holder
from core.claude.pricing import Usage
from core.config import Settings
from core.hubspot.client import HubSpotUnavailable
from core.hubspot.meetings import MeetingsStatus
from core.hubspot.models import HubSpotContact, HubSpotDealStage, HubSpotMeeting
from core.hubspot.tasks import OpenTask, TaskItem, TaskRead, exact_ms
from core.own_bookings import FAILED_WORDS, BusyTime, BusyTimes, OwnBookings
from core.schedules.jobs import JobContext, JobSkipped
from core.searches.models import SearchLog
from tests.companies.helpers import add, company, deal
from tests.companies.test_known_names import JOINS, another_client, names_reads
from tests.companies.test_meetings_api import melbourne
from tests.companies.test_weekly_report import browser, rep
from tests.core.auth_world import World
from tests.core.hubspot_fake import FakeHubSpot

pytestmark = pytest.mark.integration

API = "/api/v1/companies/day-plan"
TASKS = "/api/v1/companies/assistant/tasks"
MORNING = melbourne(10, 6, 55)  # Tuesday 10 Nov 2026, when the job starts
SATURDAY = melbourne(7, 10)
HOUR = timedelta(hours=1)


def at(hour: int, minute: int = 0) -> datetime:
    return melbourne(10, hour, minute)


# --- The made-up Claude --------------------------------------------------------------------------


def order(*places: tuple[str, str]) -> DayPlanAnswer:
    return DayPlanAnswer(order=[TaskPlace(id=key, reason=reason) for key, reason in places])


# The late call is t1, the email t2 and the to-do t3: the order they're due.
GOOD = order(
    ("t2", "You meet them today, so have this ready."),
    ("t1", "It was due on Thursday."),
    ("t3", "It's due today."),
)


@dataclass
class FakeClaude:
    """Answers every request with the same form, and keeps what it was asked."""

    answer: DayPlanAnswer | Exception | None = field(default_factory=lambda: GOOD)
    asked: list[dict[str, Any]] = field(default_factory=list)
    meanwhile: Any = None  # awaited while Claude "thinks"

    async def ask(self, *, system: str, prompt: str, form: Any, **more: Any) -> Reply[Any]:
        self.asked.append({"system": system, "prompt": prompt, **more})
        if self.meanwhile is not None:
            await self.meanwhile()
        if isinstance(self.answer, Exception):
            raise self.answer
        return Reply(
            model="claude-sonnet-5-5",
            stop_reason="end_turn",
            parsed=self.answer,
            text="",
            sources=(),
            queries=(),
            usage=Usage(input_tokens=2_000, output_tokens=300),
            cost_usd=Decimal("0.02"),
            request_id=f"req_{uuid.uuid4().hex[:8]}",
        )


@pytest.fixture
def claude(world: World) -> Iterator[FakeClaude]:
    fake = FakeClaude()
    world.app.state.claude_provider = lambda: fake
    claude_holder._daily = None  # no other test's spend is remembered
    yield fake
    claude_holder._daily = None


def plan_settings(**changes: Any) -> Settings:
    values: dict[str, Any] = {
        "ai_day_plan_enabled": True,
        "anthropic_api_key": None,
        "auth_required": True,
        "call_notes_enabled": True,
        "hubspot_write_enabled": True,
    }
    return Settings(_env_file=None, **(values | changes))


ON = plan_settings()
PROMISES_ON = plan_settings(ai_promises_enabled=True)


@pytest.fixture
def page(world: World) -> dict[str, Any]:
    """The Settings values the routes see. Change it and the next request has it."""
    values: dict[str, Any] = {}
    world.app.dependency_overrides[settings_dependency] = lambda: plan_settings(**values)
    return values


# --- A day: three tasks, a client meeting and something in Outlook -------------------------------


@dataclass
class Desk:
    """Calendar's part, made up: when the person is busy, or why that can't be read."""

    answer: BusyTimes = field(
        default_factory=lambda: BusyTimes("connected", times=(BusyTime(at(13), at(14)),))
    )
    asked: list[tuple[uuid.UUID, datetime, datetime]] = field(default_factory=list)

    async def busy(
        self, session: Any, app: Any, settings: Any, user_id: uuid.UUID, now: Any, *span: datetime
    ) -> BusyTimes:
        self.asked.append((user_id, span[0], span[1]))
        return self.answer

    async def nothing(self, *_: Any) -> Any:
        return None


@pytest.fixture
def desk(world: World) -> Desk:
    made = Desk()
    parts = OwnBookings(can_book=made.nothing, upcoming=made.nothing, busy=made.busy)
    world.app.state.apps = [
        dataclasses.replace(spec, own_bookings=parts) if spec.name == "calendar" else spec
        for spec in world.app.state.apps
    ]
    return made


def a_task(fake: FakeHubSpot, task_id: str, due: datetime, **more: Any) -> None:
    companies = more.pop("companies", ("201",))
    values: dict[str, str | None] = {
        "hs_task_subject": f"Task {task_id}",
        "hs_task_status": "NOT_STARTED",
        "hs_task_type": "TODO",
        "hs_timestamp": exact_ms(due),
        "hubspot_owner_id": "o1",
        **more,
    }
    fake.add_task(task_id, companies=companies, **values)


@pytest.fixture
def hubspot(world: World) -> FakeHubSpot:
    fake = FakeHubSpot()
    fake.grant_writes()
    for key, name in (("201", "Sample Logistics Pty Ltd"), ("202", "Northwind")):
        fake.add_company(key, name=name)
    a_task(
        fake,
        "602",
        melbourne(5, 9),
        hs_task_subject="Ring Northwind about the second floor",
        hs_task_type="CALL",
        companies=("202",),
    )
    a_task(fake, "601", at(9), hs_task_subject="Send the fit-out options", hs_task_type="EMAIL")
    a_task(fake, "603", at(12), hs_task_subject="Check the floor plan", companies=())
    a_task(fake, "604", melbourne(11, 9), hs_task_subject="Tomorrow's task")
    a_task(fake, "605", at(9), hubspot_owner_id="o2", hs_task_subject="Someone else's task")
    world.app.state.hubspot_provider = lambda: fake

    async def ready(session: AsyncSession) -> MeetingsStatus:
        return MeetingsStatus(state="ready")

    world.app.state.meeting_source = MeetingSource(status=ready)
    return fake


async def jo_has_a_day(world: World) -> User:
    """Jo Sample, and what our copy of HubSpot knows: a meeting across town from 10 to 11."""
    jo = await rep(world, "jo")
    await add(
        world,
        company("201", "Sample Logistics Pty Ltd"),
        company("202", "Northwind"),
        HubSpotMeeting(
            hubspot_id="901",
            hubspot_company_id="201",
            owner_id="o1",
            title="Sample Logistics and Contour",
            starts_at=at(10),
            ends_at=at(11),
            where="in_person",
            location="Level 3, 1 Sample Street, Richmond",
        ),
    )
    return jo


async def promised(world: World, **more: Any) -> None:
    """A promise to Northwind, by noon today. The late call (602) keeps it."""
    heard = PromiseRead(source="call", source_id="k1", company_key="202")
    await add(world, heard)
    values: dict[str, Any] = {
        "source": "call",
        "source_id": "k1",
        "company_key": "202",
        "company_name": "Northwind",
        "words": "Send the second floor's price",
        "quote": "I'll send the price of the second floor on Tuesday.",
        "said_at": melbourne(5, 11),
        "due_on": melbourne(10, 12).date(),
        "hubspot_task_id": "602",
        "task_link": "made",
        **more,
    }
    await add(world, Promise(read_id=heard.id, position=0, **values))


async def row_of(world: World, user: User) -> DayPlan | None:
    async with world.factory() as db:
        return await db.scalar(select(DayPlan).where(DayPlan.user_id == user.id))


async def how_many(world: World) -> int:
    async with world.factory() as db:
        return await db.scalar(select(func.count()).select_from(DayPlan)) or 0


async def read(
    world: World, login: str = "jo", path: str = API, now: datetime | None = None
) -> dict[str, Any]:
    world.clock.now = now or MORNING
    async with browser(world, login) as client:
        answer = await client.get(path)
        assert answer.status_code == 200, answer.text
        return cast("dict[str, Any]", answer.json())


def told(plan: dict[str, Any]) -> list[str]:
    """The day as the page shows it: "08:30 task 601" in Melbourne's time."""
    lines = []
    for item in plan["items"]:
        starts = datetime.fromisoformat(item["starts_at"]) + timedelta(hours=11)
        what = f" {item['task']['id']}" if item["task"] else ""
        lines.append(f"{starts:%H:%M} {item['kind']}{what}")
    return lines


def reasons(plan: dict[str, Any]) -> dict[str, str]:
    return {item["task"]["id"]: item["task"]["reason"] for item in plan["items"] if item["task"]}


CODES_DAY = [
    "08:30 task 602",  # the late call
    "08:40 task 601",
    "08:55 task 603",
    "10:00 meeting",
    "11:30 gap",  # after the way back
    "13:00 busy",
    "14:00 gap",
]


# --- A full day ----------------------------------------------------------------------------------


async def test_a_full_day_is_planned_around_the_meetings(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    done = await plan_all(world.app, ON, MORNING)
    assert (done.people, done.made, done.failed) == (1, 1, 0)
    hubspot.calls.clear()
    plan = await read(world)
    assert (plan["state"], plan["day"], plan["time_zone"]) == (
        "ready",
        "2026-11-10",
        "Australia/Melbourne",
    )
    assert told(plan) == [
        "08:30 task 601",
        "08:45 task 602",
        "08:55 task 603",
        "10:00 meeting",
        "11:30 gap",
        "13:00 busy",
        "14:00 gap",
    ]
    assert reasons(plan) == {
        "601": "You meet them today, so have this ready.",
        "602": "It was due on Thursday.",
        "603": "It's due today.",
    }
    first = plan["items"][0]["task"]
    assert (first["subject"], first["kind"], first["minutes"], first["state"]) == (
        "Send the fit-out options",
        "email",
        15,
        "open",
    )
    assert (first["company_key"], first["company_name"]) == ("201", "Sample Logistics Pty Ltd")
    meeting = plan["items"][3]["meeting"]
    assert (meeting["company_key"], meeting["company_name"]) == ("201", "Sample Logistics Pty Ltd")
    assert meeting["key"] == "meeting:901"
    busy = plan["items"][5]
    assert busy["task"] is None and busy["meeting"] is None  # it only says the time is taken
    assert (plan["ai_written"], plan["notes"], plan["did_not_fit"]) == (True, [], [])
    assert (plan["can_plan"], plan["plans_left"], plan["move_to"]) == (True, REMAKES, "2026-11-11")
    assert hubspot.calls == []  # reading a plan reads our own tables only

    # The calendar was asked for the working day and the travel around it.
    assert desk.asked == [(jo.id, at(8), at(18))]
    (asked,) = claude.asked
    for secret in ("Northwind", "Sample Logistics", "Jo Sample", "602", "901"):
        assert secret not in asked["prompt"]
    row = await row_of(world, jo)
    assert row is not None
    assert (row.trigger, row.status, row.stage, row.remakes) == ("job", "ready", 2, 0)
    assert row.cost_usd == Decimal("0.02")
    assert (await plan_all(world.app, ON, MORNING)).skipped == 1  # today has its plan
    assert len(claude.asked) == 1


async def test_what_a_promise_and_a_deal_say_is_told_to_claude(
    world: World, claude: FakeClaude, hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    await promised(world, user_id=jo.id, words="Send Pat Sample the second floor's price")
    await add(
        world,
        HubSpotDealStage(
            pipeline_id="default",
            stage_id="proposal",
            pipeline="Sales Pipeline",
            label="Proposal Submitted",
            closed=False,
        ),
        deal("d1", "202", "Proposal Submitted", pipeline_id="default", stage_id="proposal"),
        HubSpotContact(hubspot_id="301", hubspot_company_id="202", name="Pat Sample"),
    )
    await plan_all(world.app, PROMISES_ON, MORNING)
    (asked,) = claude.asked
    late = next(line for line in asked["prompt"].splitlines() if line.startswith('{"id": "t1"'))
    assert '"task": "Ring {company' in late and '"deal stage": "Proposal Submitted"' in late
    assert '"you promised": "Send {person1} the second floor\'s price, by today' in late
    assert "Pat Sample" not in asked["prompt"]


@pytest.mark.parametrize(
    ("settings", "owner", "reason"),
    [
        (PROMISES_ON, "o1", "You promised this by today."),
        (PROMISES_ON, "o2", "Contour promised this by today."),  # Sam did
        (ON, "o1", "It was due on Thu 5 Nov."),  # What we promised is switched off
        (ON, "o2", "It was due on Thu 5 Nov."),
    ],
)
async def test_a_promise_is_its_makers_and_counts_only_while_promises_are_on(
    world: World,
    claude: FakeClaude,
    page: dict[str, Any],
    hubspot: FakeHubSpot,
    desk: Desk,
    settings: Settings,
    owner: str,
    reason: str,
) -> None:
    """T3-9's review: Sam's promise was Jo's in her plan, even while the helper was off."""
    await jo_has_a_day(world)
    await rep(world, "sam", owner="o2")
    await promised(world, owner_id=owner)
    claude.answer = order()  # Claude says nothing, so each reason is code's
    await plan_all(world.app, settings, MORNING)
    assert reasons(await read(world))["602"] == reason
    asked = next(one["prompt"] for one in claude.asked if "Ring {company" in one["prompt"])
    assert ("promised" in asked) == (settings is PROMISES_ON)


@pytest.mark.parametrize("state", ["done", "not_a_promise"])
@pytest.mark.parametrize("room", [True, False])
async def test_a_reason_goes_with_its_promise(
    world: World,
    claude: FakeClaude,
    page: dict[str, Any],
    hubspot: FakeHubSpot,
    desk: Desk,
    state: str,
    room: bool,
) -> None:
    """T3-9's review: after "Not a promise" the plan still said "You promised"."""
    jo = await jo_has_a_day(world)
    await promised(world, user_id=jo.id)
    said = "You promised them the second floor." if room else "You promised this by today."
    claude.answer = order(("t1", said))
    if not room:  # so the task is under "Didn't fit today", with code's own reason
        desk.answer = BusyTimes("connected", times=(BusyTime(at(0), at(23)),))
    await plan_all(world.app, PROMISES_ON, MORNING)

    async def reason() -> str:
        plan = await read(world)
        left: dict[str, str] = {task["id"]: task["reason"] for task in plan["did_not_fit"]}
        assert ("602" in left) is not room
        return (reasons(plan) | left)["602"]

    assert await reason() == said
    for now_is, shown in ((state, "It was due on Thu 5 Nov."), ("open", said)):  # then Undo
        async with world.factory() as db:
            decided = None if now_is == "open" else MORNING
            await db.execute(update(Promise).values(state=now_is, decided_at=decided))
            await db.commit()
        assert await reason() == shown


async def test_no_name_of_our_copy_goes_and_it_is_read_once_for_all_the_tasks(
    world: World, claude: FakeClaude, hubspot: FakeHubSpot, desk: Desk, engine: AsyncEngine
) -> None:
    jo = await jo_has_a_day(world)
    await add(world, *another_client())
    a_task(hubspot, "606", at(9), hs_task_subject=JOINS)  # a task of Sample Logistics
    claude.answer = order(("t3", "Ask {person1} of {company3} first."))
    with names_reads(engine) as reads:
        await plan_all(world.app, ON, MORNING)
    assert len(reads) == 2  # the companies once and the people once, whatever the number of tasks
    (asked,) = claude.asked
    assert '"task": "{person1} from {company3} will join."' in asked["prompt"]
    assert "Priya" not in asked["prompt"] and "Northwind" not in asked["prompt"]
    row = await row_of(world, jo)
    assert row is not None
    (first, *_) = (item["task"] for item in row.items if item["kind"] == "task")
    assert (first["id"], first["reason"]) == (
        "606",
        "Ask Priya Example of Northwind Traders first.",
    )


async def test_more_than_15_tasks_keeps_todays_and_says_how_many_are_left_out(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    hubspot.page_size = TASKS_READ  # as HubSpot answers: no more than it was asked for
    for n in range(30):
        a_task(hubspot, str(700 + n), melbourne(2, 9) - n * HOUR, companies=())
    claude.answer = ClaudeError("Claude answered 500", "a technical line")
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    planned = [*reasons(plan), *(task["id"] for task in plan["did_not_fit"])]
    assert len(planned) == TASKS_MOST and {"601", "602", "603"} <= set(planned)
    assert plan["more_tasks"] == 33 - TASKS_MOST


# --- An empty day, a day off and a day that is too full ------------------------------------------


async def test_an_empty_day_shows_the_meetings_and_the_gaps(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    hubspot.tasks.clear()
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    assert told(plan) == ["08:30 gap", "10:00 meeting", "11:30 gap", "13:00 busy", "14:00 gap"]
    assert (plan["notes"], plan["ai_written"]) == ([NOTHING_DUE], False)
    assert claude.asked == []  # there is nothing to put in order


async def test_a_day_off_has_room_for_nothing(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await rep(world, "jo")
    desk.answer = BusyTimes("connected", times=(BusyTime(melbourne(10, 0), melbourne(11, 0)),))
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    assert told(plan) == ["08:30 busy"]
    assert [task["id"] for task in plan["did_not_fit"]] == ["602", "601", "603"]
    assert plan["notes"] == [NO_ROOM]
    assert claude.asked == []


async def test_a_weekend_has_no_plan(
    world: World,
    claude: FakeClaude,
    page: dict[str, Any],
    hubspot: FakeHubSpot,
    desk: Desk,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await jo_has_a_day(world)
    saved_settings(monkeypatch, ON)
    with pytest.raises(JobSkipped) as skipped:
        await start_job(context(world, SATURDAY))
    assert skipped.value.reason == WEEKEND_JOB
    plan = await read(world, now=SATURDAY)
    assert (plan["state"], plan["items"], plan["can_plan"]) == ("weekend", [], False)
    async with browser(world, "jo") as client:
        refused = await client.post(API)
    assert (refused.status_code, refused.json()["code"]) == (409, "day_plan_weekend")
    assert refused.json()["detail"] == WEEKEND
    assert await how_many(world) == 0 and claude.asked == []


async def test_what_doesnt_fit_is_listed_apart(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    desk.answer = BusyTimes("connected", times=(BusyTime(at(11), at(18)),))
    a_task(hubspot, "606", at(13), hs_task_subject="Write the brief", companies=())
    a_task(hubspot, "607", at(14), hs_task_subject="Ring the builder", hs_task_type="CALL")
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    # 8:30 to 9:30 is free. The second half hour has no room, and the last call still has.
    assert told(plan) == [
        "08:30 task 601",
        "08:45 task 602",
        "08:55 task 603",
        "10:00 meeting",
        "11:00 busy",
    ]
    assert [task["id"] for task in plan["did_not_fit"]] == ["606", "607"]
    assert plan["did_not_fit"][0]["reason"] == "It's due today."


# --- What happened since -------------------------------------------------------------------------


async def test_a_task_finished_or_moved_after_the_plan_was_made_says_so(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    await plan_all(world.app, ON, MORNING)
    async with world.factory() as db:  # a plan keeps the real time, and this clock is made up
        await db.execute(update(DayPlan).values(written_at=MORNING))
        await db.commit()
    world.clock.now = MORNING + HOUR
    async with browser(world, "jo") as client:

        async def states() -> dict[str, str]:
            plan = (await client.get(API)).json()
            return {
                item["task"]["id"]: item["task"]["state"] for item in plan["items"] if item["task"]
            }

        assert await states() == {"601": "open", "602": "open", "603": "open"}
        assert (await client.post(f"{TASKS}/602/done")).status_code == 204
        moved = await client.post(f"{TASKS}/603/move", json={"day": "2026-11-11"})
        assert moved.status_code == 200, moved.text
        assert await states() == {"601": "open", "602": "done", "603": "moved"}
        # Deleted in HubSpot: once Tasks has read its list again, the plan leaves it out.
        del hubspot.tasks["601"]
        hubspot.tasks["602"].properties["hs_task_completion_date"] = exact_ms(world.clock.now)
        world.clock.now += timedelta(minutes=6)
        assert (await client.get(TASKS)).status_code == 200
        assert await states() == {"602": "done", "603": "moved"}


def test_changes_made_here_are_laid_over_what_hubspot_says() -> None:
    """HubSpot's search may be a minute behind: what was done, moved or made here counts."""
    before = melbourne(11, 0)

    def theirs(task_id: str) -> OpenTask:
        return OpenTask(
            id=task_id,
            subject=f"Task {task_id}",
            kind="todo",
            status="NOT_STARTED",
            priority=None,
            due_at=at(9),
            owner_id="o1",
            company_id="201",
        )

    def ours(task_id: str, **more: Any) -> TaskItem:
        values: dict[str, Any] = {
            "id": task_id,
            "subject": f"Changed {task_id}",
            "kind": "todo",
            "status": "NOT_STARTED",
            "priority": None,
            "due_at": at(9),
            "owner_id": "o1",
        }
        return TaskItem(**(values | more))

    read_now = TaskRead((theirs("1"), theirs("2"), theirs("3"), theirs("4")), more=2)
    changed = [
        ours("1", status="COMPLETED"),
        ours("2", due_at=melbourne(12, 9)),  # moved to Thursday
        ours("3", owner_id="o2"),
        ours("4"),
        ours("5", due_at=at(8)),  # made a moment ago
        ours("6", due_at=None),
    ]
    found = laid_over(read_now, changed, "o1", before)
    assert [(task.id, task.subject, task.company_id) for task in found.tasks] == [
        ("5", "Changed 5", None),
        ("4", "Changed 4", "201"),  # the change doesn't say its company, and HubSpot did
    ]
    assert (found.more, found.unread) == (2, False)


# --- HubSpot or Outlook not answering ------------------------------------------------------------


async def test_when_hubspot_doesnt_answer_the_meetings_and_gaps_show(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    hubspot.fail["search_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")] * 9
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    assert (plan["state"], plan["tasks_missing"], plan["notes"]) == ("ready", True, [TASKS_MISSING])
    assert told(plan) == ["08:30 gap", "10:00 meeting", "11:30 gap", "13:00 busy", "14:00 gap"]
    assert claude.asked == []

    hubspot.fail["search_tasks"] = []
    assert (await plan_all(world.app, ON, MORNING)).skipped == 1  # the morning has made its plan
    async with browser(world, "jo") as client:
        assert (await client.post(API)).status_code == 202
        await day_plan_runner(world.app).wait()
        again = (await client.get(API)).json()
    assert told(again)[:3] == ["08:30 task 601", "08:45 task 602", "08:55 task 603"]
    assert (again["tasks_missing"], again["notes"]) == (False, [])
    assert again["plans_left"] == REMAKES  # HubSpot's fault, so it doesn't count
    row = await row_of(world, jo)
    assert row is not None and (row.trigger, row.remakes) == ("person", 0)


async def test_run_now_makes_a_plan_without_its_tasks_again(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    hubspot.fail["search_tasks"] = [HubSpotUnavailable("HubSpot didn't answer", "Try again.")] * 9
    await plan_all(world.app, ON, MORNING)
    hubspot.fail["search_tasks"] = []
    done = await plan_all(world.app, ON, MORNING + HOUR, by_hand=True)
    assert (done.made, done.skipped) == (1, 0)
    plan = await read(world)
    assert not plan["tasks_missing"] and len(reasons(plan)) == 3


@pytest.mark.parametrize(
    ("answer", "notes"),
    [
        (BusyTimes("failed", FAILED_WORDS), [CALENDAR_FAILED]),
        (BusyTimes("not_connected", "Connect your calendar first."), []),  # no fault: no line
    ],
)
async def test_without_outlook_the_plan_goes_by_the_client_meetings(
    world: World,
    claude: FakeClaude,
    page: dict[str, Any],
    hubspot: FakeHubSpot,
    desk: Desk,
    answer: BusyTimes,
    notes: list[str],
) -> None:
    await jo_has_a_day(world)
    desk.answer = answer
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    assert told(plan)[3:] == ["10:00 meeting", "11:30 gap"]
    assert plan["notes"] == notes


# --- Without Claude ------------------------------------------------------------------------------


async def test_switched_off_the_tasks_are_in_the_order_theyre_due(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    await plan_all(world.app, plan_settings(ai_day_plan_enabled=False), MORNING)
    plan = await read(world)
    assert told(plan) == CODES_DAY
    assert (plan["ai_written"], plan["notes"]) == (False, [OFF])
    assert reasons(plan) == {
        "602": "It was due on Thu 5 Nov.",
        "601": "You meet them today.",
        "603": "It's due today.",
    }
    assert claude.asked == []


@pytest.mark.parametrize(
    ("answer", "line", "asked"),
    [
        (ClaudeError("Claude answered 500", "technical"), CLAUDE_WORDS["claude_error"], 1),
        (None, INCOMPLETE, 2),  # one more try for the form
        (order(("t9", "Made up.")), NOTHING_KEPT, 1),
        (order(), NOTHING_KEPT, 1),
    ],
)
async def test_when_claude_cant_help_codes_own_order_stays(
    world: World,
    claude: FakeClaude,
    page: dict[str, Any],
    hubspot: FakeHubSpot,
    desk: Desk,
    answer: DayPlanAnswer | Exception | None,
    line: str,
    asked: int,
) -> None:
    jo = await jo_has_a_day(world)
    claude.answer = answer
    assert (await plan_all(world.app, ON, MORNING)).failed == 1
    plan = await read(world)
    assert told(plan) == CODES_DAY
    assert (plan["state"], plan["ai_written"], plan["notes"]) == ("ready", False, [line])
    assert len(claude.asked) == asked
    row = await row_of(world, jo)
    assert row is not None and "technical" not in (row.error or "")


async def test_at_its_cap_for_the_day_codes_own_order_stays(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    await add(
        world,
        SearchLog(
            app="companies",
            step="day_plan",
            model="claude-sonnet-5-5",
            cost_usd=Decimal("1.00"),
            answer_ok=True,
            created_at=MORNING,
        ),
    )
    await plan_all(world.app, ON, MORNING)
    plan = await read(world)
    assert (told(plan), plan["notes"], plan["ai_written"]) == (CODES_DAY, [CAP_REACHED], False)
    assert claude.asked == []


# --- "Plan the rest of my day" -------------------------------------------------------------------


async def test_plan_the_rest_of_my_day_starts_from_now(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    world.clock.now = at(14, 3)
    seen: dict[str, Any] = {}
    async with browser(world, "jo") as client:
        assert (await client.get(API)).json()["state"] == "none"

        async def reads_it() -> None:  # while Claude thinks, code's plan is there
            seen.update((await client.get(API)).json())

        claude.meanwhile = reads_it
        started = await client.post(API)
        assert (started.status_code, started.json()["state"]) == (202, "making")
        second = await client.post(API)  # a second click changes nothing
        assert (second.status_code, second.json()["state"]) == (200, "making")
        await day_plan_runner(world.app).wait()
        plan = (await client.get(API)).json()
    assert (seen["state"], seen["stage"], seen["steps"]) == ("making", 1, 2)
    assert told(seen) == ["14:05 task 602", "14:15 task 601", "14:30 task 603", "15:00 gap"]
    assert told(plan) == ["14:05 task 601", "14:20 task 602", "14:30 task 603", "15:00 gap"]
    assert (plan["state"], plan["planned_from"]) == ("ready", "2026-11-10T03:05:00Z")
    assert len(claude.asked) == 1
    row = await row_of(world, jo)
    assert row is not None and (row.trigger, row.made_by, row.remakes) == ("person", jo.id, 1)


async def test_six_a_day_and_not_after_hours(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    await plan_all(world.app, ON, MORNING)  # the morning's own doesn't count
    world.clock.now = at(9)
    async with browser(world, "jo") as client:
        for left in range(REMAKES, 0, -1):
            assert (await client.get(API)).json()["plans_left"] == left
            assert (await client.post(API)).status_code == 202
            await day_plan_runner(world.app).wait()
        plan = (await client.get(API)).json()
        assert (plan["can_plan"], plan["plans_left"]) == (False, 0)
        refused = await client.post(API)
        assert (refused.status_code, refused.json()["code"]) == (409, "day_plan_limit")
        said = refused.json()
        assert plan["why_not"] == f"{said['title']}. {said['detail']}"
    world.clock.now = melbourne(11, 17, 31)
    async with browser(world, "jo") as client:
        late = await client.post(API)
        assert (late.status_code, late.json()["code"]) == (409, "day_plan_day_over")
    assert len(claude.asked) == 1 + REMAKES


async def test_nobody_reads_or_makes_someone_elses(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    await rep(world, "pat", owner="o2")
    await rep(world, "ana", owner=None)
    await rep(world, "vic", owner="o9", role="viewer")
    await rep(world, "lee", owner="o3", features=("companies.companies",))
    await plan_all(world.app, ON, MORNING)
    for path in (API, f"{API}?user_id={jo.id}", f"{API}?person=jo.sample&owner_id=o1"):
        plan = await read(world, "pat", path)
        assert "601" not in reasons(plan) and "602" not in reasons(plan)
    assert (await read(world, "ana"))["state"] == "not_linked"
    assert (await read(world, "vic"))["state"] == "none"  # a Viewer reads, and has none
    for login, status, code in (
        ("vic", 403, "viewer_read_only"),
        ("ana", 409, "day_plan_not_for_you"),
        ("lee", 403, "feature_not_allowed"),
    ):
        async with browser(world, login) as client:
            refused = await client.post(API)
            assert (refused.status_code, refused.json()["code"]) == (status, code), login
    async with world.browser() as nobody:
        assert (await nobody.get(API)).status_code == 401


async def test_the_top_bar_has_the_ones_people_press_for(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    await rep(world, "pat", owner="o2")
    await plan_all(world.app, ON, MORNING)
    world.clock.now = at(9)
    seen: list[dict[str, Any]] = []
    async with browser(world, "jo") as client, browser(world, "pat") as other:

        async def plans(who: Any) -> list[dict[str, Any]]:
            answer = await who.get("/api/v1/running")
            assert answer.status_code == 200, answer.text
            return [item for item in answer.json()["yours"] if item["kind"] == "day_plan"]

        assert await plans(client) == []  # the morning job's isn't the person's press

        async def looks() -> None:
            seen.extend(await plans(client))

        claude.meanwhile = looks
        assert (await client.post(API)).status_code == 202
        await day_plan_runner(world.app).wait()
        (ready,) = await plans(client)
        assert await plans(other) == []
    (running,) = seen
    assert (running["status"], running["subject"]) == ("running", "Tuesday 10 November")
    assert (running["stage"], running["steps"], running["link"]) == (1, 2, "/assistant/tasks")
    assert ready["status"] == "ready"


# --- Two at once, a restart, a person who goes ---------------------------------------------------


async def test_two_starts_at_once_make_one_and_pay_once(
    world: World, claude: FakeClaude, hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)

    async def a_moment() -> None:
        await asyncio.sleep(0.05)

    claude.meanwhile = a_moment
    first, second = await asyncio.gather(
        plan_all(world.app, ON, MORNING), plan_all(world.app, ON, MORNING)
    )
    assert sorted((first.made, second.made)) == [0, 1]
    assert (len(claude.asked), await how_many(world)) == (1, 1)


async def test_when_contour_stops_codes_plan_stays(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    await jo_has_a_day(world)
    thinking = asyncio.Event()

    async def for_ever() -> None:
        thinking.set()
        await asyncio.sleep(60)

    claude.meanwhile = for_ever
    world.clock.now = at(8, 30)
    async with browser(world, "jo") as client:
        assert (await client.post(API)).status_code == 202
        await thinking.wait()
        await stop_day_plans(world.app)
        plan = (await client.get(API)).json()
    assert (plan["state"], plan["notes"], plan["can_plan"]) == ("ready", [STOPPED], True)
    assert told(plan) == CODES_DAY


async def test_one_a_restart_left_half_made_is_made_again(
    world: World, claude: FakeClaude, page: dict[str, Any], hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)
    await add(
        world,
        DayPlan(
            user_id=jo.id,
            day=MORNING.astimezone(melbourne(10, 0).tzinfo).date() + timedelta(days=1),
            started_at=MORNING - STUCK - timedelta(seconds=1),
        ),
    )
    async with world.factory() as db:  # by Melbourne's day, whatever UTC says
        await db.execute(update(DayPlan).values(day=melbourne(10, 12).date()))
        await db.commit()
    plan = await read(world)
    assert (plan["state"], plan["notes"], plan["can_plan"]) == ("none", [STUCK_WORDS], True)
    assert (await plan_all(world.app, ON, MORNING)).made == 1
    assert (await read(world))["state"] == "ready"


async def test_a_person_deleted_meanwhile_gets_no_plan_back(
    world: World, claude: FakeClaude, hubspot: FakeHubSpot, desk: Desk
) -> None:
    jo = await jo_has_a_day(world)

    async def deleted() -> None:
        async with world.factory() as db:
            await db.execute(delete(DayPlan).where(DayPlan.user_id == jo.id))
            await db.execute(update(User).where(User.id == jo.id).values(active=False))
            await db.commit()

    claude.meanwhile = deleted
    await plan_all(world.app, ON, MORNING)
    assert (len(claude.asked), await how_many(world)) == (1, 0)
    assert (await plan_all(world.app, ON, MORNING)).people == 0


async def test_it_writes_nothing_to_hubspot_and_no_log_holds_a_word_of_it(
    world: World,
    claude: FakeClaude,
    hubspot: FakeHubSpot,
    desk: Desk,
    caplog: pytest.LogCaptureFixture,
) -> None:
    jo = await jo_has_a_day(world)
    caplog.set_level(logging.DEBUG, logger="apps.companies")
    await plan_all(world.app, ON, MORNING)
    assert set(hubspot.calls) == {"search_tasks", "linked_tasks_companies"}  # reads, and no write
    async with world.factory() as db:
        (asked,) = (await db.scalars(select(SearchLog))).all()
    assert (asked.app, asked.step, asked.subject, asked.note) == (
        "companies",
        "day_plan",
        None,
        None,
    )
    row = await row_of(world, jo)
    assert row is not None
    kept = " ".join(
        [*(str(vars(record)) for record in caplog.records), str(row.facts), str(vars(asked))]
    )
    assert "day_plans_done" in kept
    for word in ("fit-out", "floor", "Northwind", "Sample Logistics", "Jo Sample"):
        assert word not in kept


# --- The job's own rules -------------------------------------------------------------------------


def context(world: World, now: datetime = MORNING) -> JobContext:
    return JobContext(app=world.app, schedule_id=uuid.uuid4(), settings={}, now=now)


def saved_settings(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> None:
    async def effective(_: object) -> Settings:
        return settings

    monkeypatch.setattr("apps.companies.day_plan_job.effective_settings", effective)


async def test_the_job_is_off_runs_at_6_55_and_says_what_it_may_cost(
    world: World,
    claude: FakeClaude,
    hubspot: FakeHubSpot,
    desk: Desk,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    (spec,) = JOBS
    assert spec.key == JOB == "companies.day_plans"
    assert spec.default is not None and not spec.default.enabled
    when = spec.default.cadence
    assert (when.every, when.unit, when.at) == (1, "days", time(6, 55))

    saved_settings(monkeypatch, ON)
    with pytest.raises(JobSkipped) as nobody:
        await start_job(context(world))
    assert nobody.value.reason == NOBODY
    await jo_has_a_day(world)
    estimate = await estimate_job(context(world))
    assert (estimate.problem, estimate.typical_usd) == (None, Decimal("0.025"))
    assert estimate.worst_usd == estimate.cap_usd == Decimal("1")
    result = await start_job(context(world))
    assert result.ref == "day-plans:2026-11-10"
    await world.app.state.day_plans_job
    assert len(claude.asked) == 1

    # Switched off in Settings: the plans are still made, for free.
    saved_settings(monkeypatch, plan_settings(ai_day_plan_enabled=False))
    free = await estimate_job(context(world))
    assert (free.problem, free.typical_usd, free.worst_usd) == (None, Decimal(0), Decimal(0))


async def test_who_gets_a_plan(world: World) -> None:
    """A HubSpot user with Call logs or Meetings. Never a Viewer: they can't do a task."""
    await rep(world, "jo")
    await rep(world, "kim", owner="o2", features=("companies.meetings",))
    await rep(world, "pat", owner=None)
    await rep(world, "lee", owner="o3", features=("companies.companies",))
    await rep(world, "vic", owner="o4", role="viewer")
    gone = await rep(world, "sam", owner="o5")
    async with world.factory() as db:
        await db.execute(update(User).where(User.id == gone.id).values(active=False))
        await db.commit()
        assert [user.name for user in await people(db)] == ["Jo Sample", "Kim Sample"]
