"""Plan my day's two routes (PLAN-V41 T3-5, choice 37), under /api/v1/companies/day-plan.

Behind the same ticks as Tasks, where the plan shows: Call logs or Meetings, either one. They answer
only for the person who is signed in, and take nobody's id. A Viewer may read, and never plans.

- **Reading** is free and quick: our own tables only. It adds what has happened to each task since
  the plan was made, from what Tasks knows (`TasksCopy`): done, moved to a later day, or gone. So
  the website reads the plan again after its list, and after a Done or a Move. A task whose promise
  isn't open any more has code's reason without it.
- **"Plan the rest of my day"** starts a plan from now in the background, and the page reads it
  until it is ready. Code's plan is there within a few seconds, before Claude answers.

Nothing here writes to HubSpot. How a plan is made is in `day_plan.py` and `day_plan_job.py`.
"""

import logging
import uuid
from collections.abc import Callable, Collection, Iterable
from datetime import date, datetime
from typing import Annotated, Any, Final, Literal, NoReturn

from fastapi import APIRouter, Depends, FastAPI, Request, Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import day_plan_store as store
from apps.companies.api_assistant import TasksCopyDep
from apps.companies.day_plan import (
    PlanItem,
    PlanMeeting,
    PlanTask,
    next_working_day,
)
from apps.companies.day_plan_job import (
    STEPS,
    STUCK,
    STUCK_WORDS,
    DayPlanRunner,
    Hours,
    Person,
    day_plan_runner,
    hours_of,
    specs_of,
)
from apps.companies.helper_models import DayPlan
from apps.companies.tasks_page import TasksCopy, my_scope
from core.ai_notes import MELBOURNE
from core.api.access import SignedInDep, need
from core.api.deps import SessionDep, SettingsDep
from core.api.errors import Problem
from core.api.signin import NowDep
from core.auth.models import User
from core.config import Settings
from core.hubspot.activities import TaskKind
from core.hubspot.connection import hubspot_set_up

log = logging.getLogger(__name__)

router = APIRouter(prefix="/day-plan")

READS = need("companies.call_logs", "companies.meetings")
CHANGES = need("companies.call_logs", "companies.meetings", write=True)

PlanState = Literal[
    "ready",
    "making",
    "none",
    "weekend",
    "hubspot_off",
    "signed_out",
    "not_linked",
    "no_hubspot_user",
]
TaskNow = Literal["open", "done", "moved"]

# --- Words for a person ---------------------------------------------------------------------------

TASKS_MISSING: Final = "HubSpot is slow right now, so your tasks aren't in this plan."
CALENDAR_FAILED: Final = (
    "Outlook didn't answer, so this plan only knows your client meetings. Your other events may be "
    "in the way."
)
NOTHING_DUE: Final = "You have no tasks that are late or due today."
NO_ROOM: Final = "Your calendar has no room for a task in the rest of today."
OVER_TITLE: Final = "Your working day is over"
OVER: Final = "There is nothing left of today to plan. Tomorrow's tasks are in the list."
WEEKEND_TITLE: Final = "It's the weekend"
WEEKEND: Final = "Days are planned on weekdays."
LIMIT_TITLE: Final = "You've planned today 6 times"
LIMIT: Final = "That is the most for one day. Your tasks are in the list."
NOT_FOR_YOU_TITLE: Final = "There is no day plan for this account"
NOT_FOR_YOU: Final = (
    "A plan is made from your own HubSpot tasks, and this account has none. An admin can link you "
    "to HubSpot in Admin, People."
)


# --- The answer ----------------------------------------------------------------------------------


class PlannedTask(BaseModel):
    """One of the day's tasks."""

    id: str = Field(description="HubSpot's task id, the same as in Tasks")
    subject: str = Field(description="Email addresses and phone numbers are blanked")
    kind: TaskKind
    minutes: int = Field(description="How long the plan keeps for it")
    due_at: datetime
    reason: str = Field(
        description="Why it is here, like 'You promised this by today.' Once that promise isn't "
        "open any more, it is code's next reason"
    )
    state: TaskNow = Field(
        description="`done`: ticked off since. `moved`: due on a later day now. Both stay in the "
        "plan, so the day still reads as it went"
    )
    company_key: str | None = None
    company_name: str | None = None
    hubspot_url: str | None = None


class PlannedMeeting(BaseModel):
    key: str = Field(description="The key Calendar opens it by, like `booking:<id>`")
    company_key: str | None = None
    company_name: str | None = Field(None, description="null: a meeting with no company")


class PlannedItem(BaseModel):
    """One stretch of the day. `task` and `meeting` have their own part. `busy`: the time is taken
    in Outlook, and no more is said. `gap`: free, for 15 minutes or more."""

    kind: Literal["task", "meeting", "busy", "gap"]
    starts_at: datetime
    ends_at: datetime
    task: PlannedTask | None = None
    meeting: PlannedMeeting | None = None


class MyDayPlan(BaseModel):
    state: PlanState = Field(
        description="`ready`: the plan is here. `making`: one is being made, and the plan from "
        "before, or code's own, is here while it is. `none`: not planned yet. Show nothing for the "
        "other five"
    )
    day: date = Field(description="Today, by Melbourne's day")
    time_zone: str = Field(description="The person's own, like Australia/Perth: show times in it")
    ai_written: bool = Field(description="AI picked the order. false: it is code's own")
    notes: list[str] = Field(
        description="Plain lines about this plan, ready to show: why AI didn't pick the order, "
        "what is missing, or that nothing fits"
    )
    items: list[PlannedItem] = Field(description="The day in order")
    did_not_fit: list[PlannedTask] = Field(description="'Didn't fit today', in the plan's order")
    tasks_missing: bool = Field(
        description="HubSpot didn't answer: offer 'Try again', and show the gaps"
    )
    more_tasks: int = Field(
        description="Late tasks the plan left out, because it takes 15 at most. They are in Tasks"
    )
    planned_from: datetime | None = Field(description="Where the plan starts")
    written_at: datetime | None = Field(description="When it was made")
    move_to: date = Field(description="Where 'Move to tomorrow' goes: on a Friday, Monday")
    can_plan: bool = Field(description="'Plan the rest of my day' would make one now")
    why_not: str | None = Field(
        description="Why it wouldn't, in plain words: like the 409's title and its line"
    )
    plans_left: int = Field(description="How often it can still be pressed today")
    stage: int = Field(description="With `making`: how many steps are done")
    steps: int = Field(description="Reading the tasks, then putting them in order")


# --- Reading mine ---------------------------------------------------------------------------------


def _problem_state(app: FastAPI, user: User | None) -> PlanState | None:
    """Why this person has no plan at all, or None."""
    if user is None:
        return "signed_out"
    if user.no_hubspot_user:
        return "no_hubspot_user"
    if not user.hubspot_owner_id:
        return "not_linked"
    return None if hubspot_set_up(app) else "hubspot_off"


def _read[Part: BaseModel](part: type[Part], kept: Iterable[Any] | None) -> list[Part]:
    """What a row keeps, read back. One that can't be read is left out."""
    found: list[Part] = []
    for one in kept or ():
        try:
            found.append(part.model_validate(one))
        except ValidationError:
            log.warning("day_plan_bad_row")  # and nothing of what it holds
    return found


def _now(
    copy: TasksCopy, owner_id: str, today: date, written_at: datetime | None
) -> Callable[[str], TaskNow | None]:
    """What has happened to a task since the plan was made, as far as Tasks knows. None: it is
    gone, or someone else's now."""
    read_since = written_at is not None and copy.read_since(my_scope(owner_id), written_at)

    def state(task_id: str) -> TaskNow | None:
        item = copy.known(task_id)
        if item is None:
            return None if read_since else "open"
        if item.done:
            return "done"
        if item.owner_id != owner_id:
            return None
        if item.due_at is None or item.due_at.astimezone(MELBOURNE).date() > today:
            return "moved"
        return "open"

    return state


def _promises_in(row: DayPlan) -> set[uuid.UUID]:
    """The promises the plan's tasks keep."""
    tasks = [item.task for item in _read(PlanItem, row.items)] + _read(PlanTask, row.did_not_fit)
    return {task.promise for task in tasks if task is not None and task.promise is not None}


def _task(task: PlanTask, now: TaskNow, settled: Collection[uuid.UUID]) -> PlannedTask:
    """`settled`: the promises that aren't open any more, so none of them is a reason."""
    shown = task.model_dump(exclude={"promise", "otherwise"})
    if task.promise in settled and task.otherwise:
        shown["reason"] = task.otherwise
    return PlannedTask(**shown, state=now)


def _meeting(meeting: PlanMeeting | None) -> PlannedMeeting | None:
    return PlannedMeeting(**meeting.model_dump()) if meeting is not None else None


def _notes(row: DayPlan, *, placed: int, left_out: int) -> list[str]:
    """What the plan says about itself, the most useful first."""
    facts = row.facts or {}
    found: list[str] = []
    if row.tasks_missing:
        found.append(TASKS_MISSING)
    elif not placed and left_out:
        found.append(NO_ROOM)
    elif not placed and facts.get("tasks") == 0:
        found.append(NOTHING_DUE)
    if row.error:
        found.append(row.error)
    if facts.get("calendar") == "failed":
        found.append(CALENDAR_FAILED)
    return found


def _may_plan(row: DayPlan | None, hours: Hours, *, making: bool) -> tuple[str, str] | None:
    """Why "Plan the rest of my day" can't make one now: a title and a line. None: it can."""
    if hours.weekend:
        return WEEKEND_TITLE, WEEKEND
    if hours.over:
        return OVER_TITLE, OVER
    if row is not None and not making and not row.tasks_missing and row.remakes >= store.REMAKES:
        return LIMIT_TITLE, LIMIT
    return None


def _out(
    row: DayPlan | None,
    hours: Hours,
    *,
    state: PlanState,
    now_of: Callable[[str], TaskNow | None],
    settled: Collection[uuid.UUID] = (),
) -> MyDayPlan:
    stuck = row is not None and row.status == "drafting" and state != "making"
    why = _may_plan(row, hours, making=state == "making")
    answer = MyDayPlan(
        state=state,
        day=hours.today,
        time_zone=hours.zone.key,
        ai_written=False,
        notes=[],
        items=[],
        did_not_fit=[],
        tasks_missing=False,
        more_tasks=0,
        planned_from=None,
        written_at=None,
        move_to=next_working_day(hours.today),
        can_plan=why is None and state in ("ready", "none"),
        why_not=f"{why[0]}. {why[1]}" if why is not None else None,
        plans_left=max(0, store.REMAKES - (row.remakes if row is not None else 0)),
        stage=0,
        steps=STEPS,
    )
    if row is None:
        return answer
    answer.stage = row.stage
    if stuck:
        answer.notes = [STUCK_WORDS]
    if row.written_at is None:  # its first try never got as far as a plan
        answer.notes = [row.error] if row.error else answer.notes
        return answer
    for item in _read(PlanItem, row.items):
        task: PlannedTask | None = None
        if item.task is not None:
            now = now_of(item.task.id)
            if now is None:
                continue
            task = _task(item.task, now, settled)
        answer.items.append(
            PlannedItem(
                kind=item.kind,
                starts_at=item.starts_at,
                ends_at=item.ends_at,
                task=task,
                meeting=_meeting(item.meeting),
            )
        )
    for left in _read(PlanTask, row.did_not_fit):
        now = now_of(left.id)
        if now is not None:
            answer.did_not_fit.append(_task(left, now, settled))
    answer.ai_written = row.ai_written
    answer.tasks_missing = row.tasks_missing
    answer.more_tasks = int((row.facts or {}).get("more") or 0)
    answer.planned_from, answer.written_at = row.planned_from, row.written_at
    placed = sum(item.task is not None for item in answer.items)
    answer.notes += _notes(row, placed=placed, left_out=len(answer.did_not_fit))
    return answer


async def _mine(
    session: AsyncSession,
    *,
    user: User,
    hours: Hours,
    runner: DayPlanRunner,
    copy: TasksCopy,
    now: datetime,
) -> MyDayPlan:
    """The person's plan for today, as it is now."""
    row = await store.of_day(session, user.id, hours.today)
    state: PlanState = "none"
    if row is not None:
        # One a restart left half made isn't being made any more, whatever its row says.
        left = not runner.running(row.id) and row.started_at < now - STUCK
        if row.status == "drafting" and not left:
            state = "making"
        elif row.written_at is not None:
            state = "ready"
    written_at = row.written_at if row is not None else None
    now_of = _now(copy, user.hubspot_owner_id or "", hours.today, written_at)
    promises = _promises_in(row) if row is not None else set()
    settled = promises - await store.still_open(session, promises)
    return _out(row, hours, state=state, now_of=now_of, settled=settled)


async def my_plan(
    session: AsyncSession,
    *,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    runner: DayPlanRunner,
    copy: TasksCopy,
    now: datetime,
) -> MyDayPlan:
    """The signed-in person's plan for today."""
    problem = _problem_state(app, user)
    user_id = user.id if user is not None else None
    hours = await hours_of(session, specs_of(app), user_id, settings, now)
    if problem is None and hours.weekend:
        problem = "weekend"
    if user is None or problem is not None:
        return _out(None, hours, state=problem or "signed_out", now_of=lambda _: None)
    return await _mine(session, user=user, hours=hours, runner=runner, copy=copy, now=now)


# --- "Plan the rest of my day" --------------------------------------------------------------------


def _refuse(title: str, detail: str, code: str) -> NoReturn:
    raise Problem(409, title, detail, code=code)


async def plan_now(
    session: AsyncSession,
    *,
    app: FastAPI,
    user: User | None,
    settings: Settings,
    runner: DayPlanRunner,
    copy: TasksCopy,
    now: datetime,
) -> tuple[MyDayPlan, bool]:
    """(the person's plan, whether one is being made from this press)."""
    if user is None or _problem_state(app, user) is not None:
        _refuse(NOT_FOR_YOU_TITLE, NOT_FOR_YOU, "day_plan_not_for_you")
    hours = await hours_of(session, specs_of(app), user.id, settings, now)
    if hours.weekend:
        _refuse(WEEKEND_TITLE, WEEKEND, "day_plan_weekend")
    if hours.over:
        _refuse(OVER_TITLE, OVER, "day_plan_day_over")
    taken = await store.take(
        session, user.id, hours.today, now=now, stuck_before=now - STUCK, made_by=user.id
    )
    await session.commit()
    if taken is not None:
        runner.start(taken, Person.of(user), hours, settings, now)
    plan = await _mine(session, user=user, hours=hours, runner=runner, copy=copy, now=now)
    if taken is None and plan.state != "making":
        _refuse(LIMIT_TITLE, LIMIT, "day_plan_limit")
    return plan, taken is not None


# --- The routes -----------------------------------------------------------------------------------


def runner_of(request: Request) -> DayPlanRunner:
    """The app's day plan runner, made on first use. A test puts its own in app.state."""
    return day_plan_runner(request.app)


RunnerDep = Annotated[DayPlanRunner, Depends(runner_of)]


@router.get(
    "",
    response_model=MyDayPlan,
    dependencies=[Depends(READS)],
    summary="My plan for today",
    description=(
        "The signed-in person's own plan for today: their tasks that are late or due today (15 at "
        "most) in the gaps between their client meetings and what their Outlook calendar has, each "
        "with a length and a short reason, then the tasks that didn't fit. It is made each weekday "
        "morning, and by POST. `state` of a task says what happened to it since, as far as Tasks "
        "knows: read this again after Tasks' own list, and after a Done or a Move. While one is "
        "being made (`making`), read it every 2 seconds. Code's own order is here first, and AI's "
        "takes its place. A busy time never says what it is. Free: our own tables only, never "
        "HubSpot, Outlook or Claude. Behind the Call logs or the Meetings tick (403 "
        "`feature_not_allowed`); a Viewer may read it."
    ),
)
async def read_my_day_plan(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    copy: TasksCopyDep,
    now: NowDep,
) -> MyDayPlan:
    return await my_plan(
        session,
        app=request.app,
        user=auth.user if auth is not None else None,
        settings=settings,
        runner=runner,
        copy=copy,
        now=now,
    )


@router.post(
    "",
    response_model=MyDayPlan,
    status_code=202,
    dependencies=[Depends(CHANGES)],
    summary="Plan the rest of my day",
    description=(
        "Makes the signed-in person's plan again, from now to the end of their working day: 202, "
        "`making`. Read it with GET every 2 seconds. Their tasks are read from HubSpot and the "
        "busy times from their own Outlook calendar, each in 10 seconds at most, then AI picks the "
        "order inside Plan my day's switch, its own limit for the day and the daily limit. Without "
        "AI the tasks are in the order they're due, and `notes` says why. 200 with the plan as it "
        "is while one is being made. At most 6 times a day (409 `day_plan_limit`); a plan whose "
        "tasks are missing doesn't count. 409 `day_plan_day_over` once the working day is over, "
        "`day_plan_weekend` at a weekend, and `day_plan_not_for_you` for someone with no HubSpot "
        "tasks of their own. It changes nothing in HubSpot or Outlook. One small Claude request, "
        "about US$0.03 (TBC). Behind the Call logs or the Meetings tick; a Viewer gets 403 "
        "`viewer_read_only`."
    ),
    responses={200: {"model": MyDayPlan, "description": "One is being made already: as it is"}},
)
async def plan_rest_of_my_day(
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    auth: SignedInDep,
    runner: RunnerDep,
    copy: TasksCopyDep,
    now: NowDep,
) -> MyDayPlan:
    plan, started = await plan_now(
        session,
        app=request.app,
        user=auth.user if auth is not None else None,
        settings=settings,
        runner=runner,
        copy=copy,
        now=now,
    )
    if not started:
        response.status_code = 200
    return plan
