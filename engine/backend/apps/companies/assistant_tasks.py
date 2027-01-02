"""A task on its own, and Done and reopen (PLAN-V22 T1-4, the contract's parts 2 and 3). The
routes are in api_assistant.py.

- **Adding a task** goes through core's activity writer (`ActivityRequest` with one `TaskIn`), as
  a call note's follow-ups do: the preview reads the company in HubSpot and saves the write as
  previewed (it works while writing is off); the send previews again with the card's words as
  sent, then writes. The write's subject is the person and their Idempotency-Key
  (`assistant_task:<person>:<key>`), so a repeated key gives back the first write, and HubSpot
  gets one task. A create that timed out is looked for, never sent again blind (the writer's rule).
- **For whom:** me by default (my HubSpot owner), or a teammate on the team list (an active
  HubSpot owner). The task is due at 9:00 am on its day, Melbourne time, as a follow-up is. Its
  words are sent with email addresses and phone numbers blanked, as a call note is saved.
- **No HubSpot user** (PLAN-V23 T3-2, choice 15): a task for myself, from an account marked "No
  HubSpot user", would land in HubSpot with no owner, where nobody sees it, so it is refused (409
  `no_hubspot_user`) and nothing is written. A task for a teammate goes as before.
- **On a deal** (PLAN-V29 T5-4, choice 35): the Deals tab's "Make it a task" sends the review's
  suggested email as one task (kind `email`), with the deal's id. The task is linked to the deal
  as well as the company, and the deal must be one of the company's in our copy (422
  `deal_not_on_company`). Contour sends no email itself. Someone with the Deals tick but neither
  the Call logs nor the Meetings tick may add a task only on a deal: without `deal_id`, 403
  `feature_not_allowed` (`NEEDS_A_DEAL`), and nothing is checked or sent.
- **Done and reopen** (core's `tasks.set_status`): the task is read again and must be mine (403
  `not_your_task` otherwise, and nothing is written; 409 `no_hubspot_link` when my account has no
  HubSpot owner linked). Each is a row in `core.hubspot_writes`.
  Reopen gives back the status the task had before its last Done here, else Not started.
- **Writing** is behind `hubspot_write_enabled` and the key's write access (409
  `hubspot_writing_off`, in the task's own words: the call notes' code says calls wait).
- **At most 20 tasks added a minute a person** (T1-6, TBC, as for commands: 429
  `too_many_tasks`). A repeated key gives back its first task, so it isn't counted. Kept in
  memory, so the count starts again when the backend restarts.
- **Today's copy** changes at once (`TaskCopy.change`), so Today shows the change before HubSpot's
  search does. So does the Tasks page's (PLAN-V33 T3-2, `tasks_page.TasksCopy`, given as a
  `TaskChanges`), for a Done or a reopen made on either page, and for a new task.
- **What we promised** (PLAN-V41 T3-9): a promise that the task keeps says "Looks done" at once, and
  after a reopen it doesn't (`promises_tasks.task_changed_here`). It never stops a Done.
- No database connection is held while HubSpot answers. Log lines hold ids and states only.
"""

import logging
from dataclasses import replace
from datetime import date, datetime
from typing import Final, Protocol

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies.assistant import CommandLimit, person_key
from apps.companies.assistant_schemas import AssistantTaskIn
from apps.companies.facts import scrub
from apps.companies.meeting_store import MeetingSource, company_names, my_owner
from apps.companies.note_batch import ActivityWriter
from apps.companies.note_store import DAY_RANGE_DETAIL, LAST_DAY, sending_state
from apps.companies.notes import MELBOURNE
from apps.companies.promises_tasks import task_changed_here
from apps.companies.today import TaskCopy
from core.api.access import can_feature
from core.api.errors import Problem
from core.auth import users
from core.auth.sessions import AuthContext
from core.config import Settings
from core.hubspot import tasks as core_tasks
from core.hubspot.activities import CONTOUR_ZONE, TASK_DUE_TIME, ActivityRequest, TaskIn
from core.hubspot.client import HubSpotError, HubSpotNotFound, HubSpotWritesOff
from core.hubspot.connection import open_hubspot
from core.hubspot.models import HubSpotCompany, HubSpotDeal, HubSpotOwner
from core.hubspot.owners import hubspot_user
from core.hubspot.tasks import OPEN, OpenTask, TaskItem, subject_of
from core.hubspot.writer import OPEN as REPLANNED
from core.hubspot.writer import WriteInProgress, WriteOut, latest_write

log = logging.getLogger(__name__)

APP: Final = "companies"
TASK_SUBJECT: Final = "assistant_task"  # the write's subject: assistant_task:<person>:<key>
ANYONE: Final = "anyone"  # the person, while sign-in is off
PRIORITY: Final = "medium"
RETRY_SECONDS: Final = 30
PLATFORM_ADMIN: Final = "the Platform admin"
TASKS_PER_MINUTE: Final = 20  # added by one person (T1-6, TBC, as for commands)
# The ticks that may add any task. With the Deals tick alone, a task needs a deal (PLAN-V29 T5-4).
ANY_TASK_TICKS: Final = ("companies.call_logs", "companies.meetings")
NEEDS_A_DEAL: Final = (
    "Your account can add a task only to a deal. Open the deal in Deals and press Make it a "
    "task, or ask your Platform admin for the Call logs tick."
)


class TaskChanges(Protocol):
    """The Tasks page's kept reads (`tasks_page.TasksCopy`): a change made here shows there at
    once. `made_by`: the person's key, for a task they gave someone. `known`: a task as the page
    has it, or None."""

    def change(self, item: TaskItem, now: datetime, *, made_by: str | None = None) -> None: ...

    def known(self, task_id: str) -> TaskItem | None: ...


# --- The words (PLAN-V15 "Words for errors", PLAN-V22 "Words for when things go wrong") ---------


def not_in_hubspot() -> Problem:
    return Problem(
        422,
        "This company isn't in HubSpot yet",
        "A task needs a company in HubSpot. Send it from the Lead Finder first, then add the task.",
        code="not_in_hubspot",
    )


def company_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that company",
        "It may have been merged or deleted in HubSpot. Pick the company again.",
        code="company_not_found",
    )


def task_empty() -> Problem:
    return Problem(422, "A task needs words", "Say or type what the task is.", code="task_empty")


def task_in_past() -> Problem:
    return Problem(
        422,
        "That day has passed",
        "A task can't be due before today. Pick today or a later day.",
        code="task_in_past",
    )


def day_out_of_range() -> Problem:
    return Problem(422, "That day is out of range", DAY_RANGE_DETAIL, code="day_out_of_range")


def needs_a_deal() -> Problem:
    """A task without a deal, from someone with the Deals tick only (403)."""
    return Problem(403, "Not open to you", NEEDS_A_DEAL, code="feature_not_allowed")


def may_add_any_task(auth: AuthContext | None) -> bool:
    """The Call logs or the Meetings tick (an Admin has every tick; sign-in off: anyone). Without
    either, the Deals tick adds a task only on a deal."""
    return any(can_feature(auth, tick) for tick in ANY_TASK_TICKS)


def deal_not_on_company() -> Problem:
    return Problem(
        422,
        "That deal isn't this company's",
        "Pick the deal again, or add the task to the company only.",
        code="deal_not_on_company",
    )


def owner_not_found() -> Problem:
    return Problem(
        422,
        "We can't find that person in HubSpot",
        "Pick who the task is for from the team list, or leave it with you.",
        code="owner_not_found",
    )


def writing_off(what: str) -> Problem:
    """HubSpot can't be written now (409 `hubspot_writing_off`). `what`: what didn't happen."""
    return Problem(
        409,
        "Sending to HubSpot is off",
        f"Sending to HubSpot is off for now, so {what}. An admin can switch it on.",
        code="hubspot_writing_off",
    )


def hubspot_unavailable(what: str) -> Problem:
    """HubSpot didn't answer before anything was sent (503). `what`: what didn't happen."""
    return Problem(
        503,
        "HubSpot didn't answer",
        f"HubSpot didn't answer, so {what}. Try again in a minute.",
        code="hubspot_unavailable",
        headers={"Retry-After": str(RETRY_SECONDS)},
    )


def hubspot_not_connected() -> Problem:
    return Problem(
        503,
        "HubSpot isn't connected",
        "HubSpot isn't connected yet, so nothing was checked. An admin can connect it on the "
        "HubSpot page in Admin.",
        code="hubspot_not_connected",
    )


def too_many_tasks(wait_seconds: int) -> Problem:
    return Problem(
        429,
        "Too many tasks",
        "That's a lot of tasks in one minute. Wait a moment, then try again.",
        code="too_many_tasks",
        headers={"Retry-After": str(wait_seconds)},
    )


def task_limit() -> CommandLimit:
    """The tasks a person may add in a minute (T1-6, TBC)."""
    return CommandLimit(per_minute=TASKS_PER_MINUTE)


def task_sending() -> Problem:
    return Problem(
        409,
        "This task is being added",
        "It is being sent to HubSpot right now. Wait a moment, then check Today.",
        code="task_sending",
    )


def task_not_found() -> Problem:
    return Problem(
        404,
        "We can't find that task",
        "It may have been deleted in HubSpot. Press Sync to see your tasks again.",
        code="task_not_found",
    )


def no_hubspot_user() -> Problem:
    """A task for myself, from an account with no HubSpot user (409, PLAN-V23 T3-2). The words
    are the plan's."""
    return Problem(
        409,
        "You don't have a HubSpot user",
        "You don't have a HubSpot user, so this task can't go to HubSpot. Give it to a teammate.",
        code="no_hubspot_user",
    )


def no_hubspot_link(asker: str) -> Problem:
    """My account has no HubSpot owner linked, so no task can be told to be mine (409)."""
    return Problem(
        409,
        "Your account isn't linked to HubSpot",
        f"Your account isn't linked to HubSpot, so your tasks can't be told apart. Ask {asker} "
        "to link it.",
        code="no_hubspot_link",
    )


def not_your_task(what: str = "tick it done or open it again") -> Problem:
    """The task isn't mine (403). `what`: what only the person it is for can do."""
    return Problem(
        403,
        "Not your task",
        f"Only the person the task is for can {what}. Ask them, or change it in HubSpot.",
        code="not_your_task",
    )


def task_not_changed(said: str | None) -> Problem:
    """HubSpot didn't take a Done, a reopen or a move (502). `said`: the step's own words."""
    return Problem(
        502,
        "HubSpot didn't take the change",
        f"{said or 'HubSpot refused it.'} You can check the task in HubSpot, then try again.",
        code="task_not_changed",
    )


# --- Adding a task -------------------------------------------------------------------------------


def write_subject(auth: AuthContext | None, key: str) -> str:
    """The write's subject: one per person and key, so a repeated key is the same write."""
    who = auth.user.id.hex if auth is not None else ANYONE
    return f"{TASK_SUBJECT}:{who}:{key}"


def due_at(day: date) -> datetime:
    """When HubSpot has the task due: 9:00 am on its day, Contour's time (as the writer sends)."""
    return datetime.combine(day, TASK_DUE_TIME, tzinfo=CONTOUR_ZONE)


async def task_request(
    session: AsyncSession,
    body: AssistantTaskIn,
    *,
    auth: AuthContext | None,
    writer: ActivityWriter,
    key: str,
    now: datetime,
) -> tuple[ActivityRequest, str]:
    """The write for one task, checked: a deal when the person has the Deals tick only, the
    company in our HubSpot copy, words, a day from today, a teammate on the team list, and the
    deal (if any) one of the company's. Also the company's name."""
    deal_id = (body.deal_id or "").strip() or None
    if deal_id is None and not may_add_any_task(auth):
        raise needs_a_deal()  # before anything else is looked up
    company_key = body.company_key.strip()
    if company_key.startswith("lead:"):
        raise not_in_hubspot()
    name = (
        await session.scalar(
            select(HubSpotCompany.name).where(HubSpotCompany.hubspot_id == company_key)
        )
        if company_key.isascii() and company_key.isdigit()
        else None
    )
    if name is None:
        raise company_not_found()
    subject = " ".join(scrub(body.subject, keep_links=True).split())
    if not subject:
        raise task_empty()
    today = now.astimezone(MELBOURNE).date()
    if body.due < today:
        raise task_in_past()
    if body.due > LAST_DAY:
        raise day_out_of_range()
    teammate = (body.owner_id or "").strip() or None
    if teammate is not None:
        active = await session.scalar(
            select(HubSpotOwner.owner_id).where(
                HubSpotOwner.owner_id == teammate, HubSpotOwner.archived.is_(False)
            )
        )
        if active is None:
            raise owner_not_found()
    elif auth is not None and hubspot_user(auth.user) == "none":
        raise no_hubspot_user()  # for myself, with no HubSpot user: nobody would see it
    if deal_id is not None:
        # Not asked here: `deals.visibility.may_see_deal` for this deal's owner. It is true for
        # every deal today, so nothing is missed yet. When Levi answers L10 (may every rep see
        # every owner's deals?), this needs that check too, or a task could name a deal its
        # maker may not see (PLAN-V29 T5-7).
        on_company = await session.scalar(
            select(HubSpotDeal.hubspot_deal_id).where(
                HubSpotDeal.hubspot_deal_id == deal_id,
                HubSpotDeal.hubspot_company_id == company_key,
            )
        )
        if on_company is None:
            raise deal_not_on_company()
    rep = await writer.owner_of(session, auth.user.id if auth is not None else None)
    request = ActivityRequest(
        app=APP,
        subject=write_subject(auth, key),
        company_id=company_key,
        deal_id=deal_id,
        owner_id=rep,
        tasks=[
            TaskIn(
                subject=subject,
                body=scrub(body.body, keep_links=True).strip(),
                due=body.due,
                kind=body.kind,
                priority=PRIORITY,
                owner_id=teammate if teammate != rep else None,
            )
        ],
    )
    return request, name


async def preview_task(
    session: AsyncSession,
    body: AssistantTaskIn,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    writer: ActivityWriter,
    key: str,
    now: datetime,
) -> WriteOut:
    """What adding this task would do: the company as HubSpot has it now, the task in words, and
    whether HubSpot can be written. Saved as a preview under the key; nothing is sent."""
    request, _ = await task_request(session, body, auth=auth, writer=writer, key=key, now=now)
    await session.commit()  # no connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise hubspot_not_connected()
            return await writer.preview(session, hubspot, request)
    except HubSpotNotFound:
        raise company_not_found() from None
    except HubSpotError as error:
        log.warning("assistant_task_preview_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("nothing was checked or sent") from None


async def add_task(
    session: AsyncSession,
    body: AssistantTaskIn,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    writer: ActivityWriter,
    copy: TaskCopy,
    limit: CommandLimit,
    key: str,
    now: datetime,
    tasks: TaskChanges | None = None,
) -> tuple[WriteOut, bool]:
    """Adds the task to HubSpot, once for this key: the write, and whether this call made it (a
    repeated key gives back the first write, and sends nothing). Writing off: 409, nothing sent.
    Over 20 new tasks in a minute: 429, before HubSpot is asked. `tasks`: the Tasks page's copy,
    which shows the new task at once too."""
    request, _ = await task_request(session, body, auth=auth, writer=writer, key=key, now=now)
    if not sending_state(app, settings).ready:
        raise writing_off("the task wasn't added")
    known = await latest_write(session, APP, request.subject)
    if known is None or known.status in REPLANNED:  # a repeated key isn't a new task
        wait = limit.take(person_key(auth), now)
        if wait is not None:
            raise too_many_tasks(wait)
    await session.commit()  # no connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotWritesOff
            previewed = await writer.preview(session, hubspot, request)
            new = previewed.status == "previewed"
            written = await writer.apply(session, hubspot, previewed.id)
    except HubSpotWritesOff:
        raise writing_off("the task wasn't added") from None
    except WriteInProgress:
        raise task_sending() from None
    except HubSpotNotFound:
        raise company_not_found() from None
    except HubSpotError as error:
        log.warning("assistant_task_add_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("the task wasn't added") from None
    log.info(
        "assistant_task_added",
        extra={"write_id": str(written.id), "status": written.status, "new": new},
    )
    if written.status == "done":
        made_by = auth.user.id.hex if auth is not None else None
        _show_new_task(copy, request, written, now, tasks=tasks, made_by=made_by)
    return written, new


def _show_new_task(
    copy: TaskCopy,
    request: ActivityRequest,
    written: WriteOut,
    now: datetime,
    *,
    tasks: TaskChanges | None = None,
    made_by: str | None = None,
) -> None:
    """Today and the Tasks page show the new task at once, for whoever it is for (an unassigned
    one: no one)."""
    [task] = request.tasks
    owner = task.owner_id or request.owner_id
    made = next((step.hubspot_id for step in written.steps if step.step == "task:1"), None)
    if owner is None or made is None:
        return
    shown = OpenTask(
        id=made,
        subject=subject_of(task.subject),
        kind=task.kind,
        status=OPEN,
        priority=task.priority,
        due_at=due_at(task.due),
        owner_id=owner,
        company_id=request.company_id,
    )
    copy.change(owner, made, shown, now)
    if tasks is not None:
        item = TaskItem(
            id=shown.id,
            subject=shown.subject,
            kind=shown.kind,
            status=shown.status,
            priority=shown.priority,
            due_at=shown.due_at,
            owner_id=owner,
            made_at=now,
            company_id=shown.company_id,
        )
        tasks.change(item, now, made_by=made_by)


# --- Done and reopen -----------------------------------------------------------------------------


async def change_status(
    session: AsyncSession,
    task_id: str,
    *,
    done: bool,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    source: MeetingSource,
    copy: TaskCopy,
    now: datetime,
    tasks: TaskChanges | None = None,
) -> None:
    """Ticks my task done (`done`), or opens it again, once HubSpot says it is mine. Today's copy
    and the Tasks page's (`tasks`) change at once."""
    what = "the task wasn't changed"
    if not sending_state(app, settings).ready:
        raise writing_off(what)
    me = await my_owner(session, auth, source)
    if me is None:
        raise no_hubspot_link(await users.platform_admin_name(session) or PLATFORM_ADMIN)
    reopen_to = OPEN
    if not done:
        reopen_to = await core_tasks.status_before_done(session, APP, task_id) or OPEN
    kept = copy.kept(me, task_id)
    listed = tasks.known(task_id) if tasks is not None else None
    company_id = kept.company_id if kept is not None else None
    company_id = company_id or (listed.company_id if listed is not None else None)
    company: tuple[str, str] | None = None
    if company_id is not None:
        names = await company_names(session, [company_id])
        if company_id in names:
            company = (company_id, names[company_id])
    await session.commit()  # no connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotWritesOff
            change = await core_tasks.set_status(
                session,
                hubspot,
                app=APP,
                task_id=task_id,
                owner_id=me,
                done=done,
                reopen_to=reopen_to,
                company=company,
            )
    except HubSpotWritesOff:
        raise writing_off(what) from None
    except core_tasks.TaskNotFound:
        raise task_not_found() from None
    except core_tasks.NotYourTask:
        raise not_your_task() from None
    except HubSpotError as error:
        log.warning("assistant_task_status_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("the task wasn't changed") from None
    step = change.write.steps[0] if change.write.steps else None
    if change.write.status != "done":
        if step is not None and step.detail == core_tasks.GONE_DETAIL:
            raise task_not_found()
        raise task_not_changed(step.detail if step is not None else None)
    if done:
        copy.change(me, task_id, None, now)
    elif change.task is not None:
        copy.change(me, task_id, replace(change.task, company_id=company_id), now)
    if tasks is not None and change.item is not None:
        tasks.change(replace(change.item, company_id=company_id), now)
    await task_changed_here(session, task_id, done=done)
