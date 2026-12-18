"""What a person does on the Actions page, and the check of the actions' tasks (PLAN-V38 T5-1,
choices 29 and 43).

- **The tick** marks the action done, and its HubSpot task too (`core/hubspot/tasks.set_status`,
  through the writer's log, behind HubSpot's write switch). **Undo** opens both again, the task
  with the status it had before. **Close this one** marks the task done and the action closed,
  naming the newer action that replaces it. **Not yet** hides "Looks done" until the morning job
  finds newer proof. Nothing is ever done or closed without a person's click.
- **No task yet** (the minutes aren't sent): the change is made in Contour HQ only, and the
  answer says so. **A task deleted in HubSpot**: the same, the action remembers it, and its row
  says so in plain words.
- **Several at once** ("Mark 2 done", "Close both", and their Undo): one after the other, each
  with its own answer. When HubSpot doesn't answer or writing is off, the rest wait.
- **Who may** is checked on the action before anything is sent: the person it's for, or the Run
  tick (`Viewer.may_change`). The core's write path checks fields, not records, so this is the
  record's check. The task is always the action's own (`hubspot_task_id`), never one the request
  names.
- **Safe to repeat:** each change names the status it wants, never a toggle. A tick sent again
  (a retry, a double click) finds the action done, says so and sends HubSpot nothing; an Undo
  sent again the same. Changes of one action take turns in this server (App Platform runs one),
  so two at once run one after the other, in the order they came. Across servers, the
  conditional update still moves an action once, and HubSpot is sent nothing it has already.
- **The task check** reads the open actions' tasks from HubSpot: a task done there shows done
  here, as of when HubSpot says (never opened again by a check). The page asks for it when it
  opens, at most once a minute, and the morning job asks too.

The person must hold no database connection while HubSpot answers: each change commits first.
Log lines hold ids, counts and codes only: never a name.
"""

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final, Literal, cast

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import action_store
from apps.strategy_meeting.action_rules import BOTH, Status
from apps.strategy_meeting.actions import Viewer, outs, replacer_of
from apps.strategy_meeting.schemas import (
    StrategyActionChange,
    StrategyActionChangeItemOut,
    StrategyActionChangeOut,
    StrategyActionsChangeOut,
    StrategyActionsCheckOut,
    StrategyChangeWhere,
)
from core.api.errors import Problem
from core.config import Settings
from core.hubspot import tasks as core_tasks
from core.hubspot.client import HubSpotError, HubSpotWritesOff
from core.hubspot.connection import hubspot_set_up, open_hubspot

log = logging.getLogger(__name__)

APP: Final = "strategy_meeting"  # the HubSpot write log's project
RETRY_AFTER: Final = "60"
CHECK_EVERY: Final = timedelta(minutes=1)  # the page's task check reads HubSpot this often at most
CHECK_SECONDS: Final = 20.0  # the most one task check waits on HubSpot
CONFIRM_MAX: Final = 20  # tasks a search missed, read one by one to see whether they were deleted

Change = Literal["done", "close", "reopen", "not_yet"]

WHAT: Final[dict[Change, str]] = {
    "done": "the action wasn't ticked",
    "close": "the action wasn't closed",
    "reopen": "the action wasn't opened again",
    "not_yet": "nothing was changed",
}
# The answer's first words, by change and by where it was made.
DONE_WORDS: Final[dict[Change, tuple[str, str]]] = {
    "done": ("Done, and its HubSpot task too.", "Done in Contour HQ only."),
    "close": ("Closed, and its HubSpot task too.", "Closed in Contour HQ only."),
    "reopen": ("Open again, and its HubSpot task too.", "Open again in Contour HQ only."),
    "not_yet": ("", ""),
}
SO_ALREADY: Final[dict[Change, str]] = {
    "done": "It's done already.",
    "close": "It's closed already.",
    "reopen": "It's open already.",
    "not_yet": "There's no Looks done on it now, so nothing changed.",
}
NOT_YET_WORDS: Final = "OK. It stays open, and Looks done comes back only with newer proof."
NO_TASK_WHY: Final = "Its HubSpot task is made when the minutes are sent."
# A change to an action with no task yet, before its minutes went: the whole answer, by change.
# Done: the send makes its task, then ticks it done. Closed: the minutes never make one for it.
BEFORE_MINUTES: Final[dict[Change, str]] = {
    "done": "Done. When the minutes are sent, its HubSpot task is made and ticked done.",
    "close": "Closed. It won't get a HubSpot task.",
    "reopen": f"Open again. {NO_TASK_WHY}",
    "not_yet": "",
}
NOT_MADE_WHY: Final = "The minutes couldn't make its HubSpot task."
GONE_WHY: Final = "Its HubSpot task isn't there any more: it may have been deleted in HubSpot."
NOT_SET_UP: Final = "HubSpot isn't connected yet, so a task done there can't show here yet."
NO_ANSWER: Final = "HubSpot didn't answer, so a task done there will show here a little later."


# --- Refusals, in plain words ----------------------------------------------------------------


class Refused(Exception):
    """One action's change refused. `problem` is the answer for a single change; several at once
    keep its words."""

    def __init__(self, problem: Problem) -> None:
        super().__init__(problem.detail)
        self.problem = problem

    @property
    def stops_the_rest(self) -> bool:
        """HubSpot is out of reach or writing is off: the next ones would fail the same way."""
        return self.problem.code in ("hubspot_unavailable", "hubspot_writing_off")


def not_found() -> Refused:
    return Refused(
        Problem(
            404,
            "No such action",
            "There's no such action. It may have gone with its meeting.",
            code="action_not_found",
        )
    )


def not_yours() -> Refused:
    return Refused(
        Problem(
            403,
            "Not your action",
            "Only the person this action is for, or someone who runs the meeting, can change it.",
            code="not_your_action",
        )
    )


def closed_already() -> Refused:
    return Refused(
        Problem(
            409,
            "This action is closed",
            "This action is closed, because a newer one replaces it. Undo the close to tick it.",
            code="action_closed",
        )
    )


def done_already() -> Refused:
    return Refused(
        Problem(
            409,
            "This action is done",
            "This action is done already, so there's nothing to close.",
            code="action_done",
        )
    )


def nothing_replaces() -> Refused:
    return Refused(
        Problem(
            409,
            "Nothing replaces it",
            "No newer action replaces this one, so it stays open. Tick it when it's done.",
            code="nothing_replaces_it",
        )
    )


def writing_off(what: str) -> Refused:
    return Refused(
        Problem(
            409,
            "Sending to HubSpot is off",
            f"Sending to HubSpot is off for now, so {what}. An admin can switch it on.",
            code="hubspot_writing_off",
        )
    )


def unavailable(what: str) -> Refused:
    return Refused(
        Problem(
            503,
            "HubSpot didn't answer",
            f"HubSpot didn't answer, so {what}. Try again in a minute.",
            code="hubspot_unavailable",
            headers={"Retry-After": RETRY_AFTER},
        )
    )


def task_changed() -> Refused:
    return Refused(
        Problem(
            409,
            "Its task changed",
            "Its HubSpot task changed at the same time. Try again.",
            code="task_changed",
        )
    )


def not_changed(said: str | None) -> Refused:
    first = said or "HubSpot didn't take the change."
    return Refused(
        Problem(
            502,
            "The task wasn't changed",
            f"{first} You can check the task in HubSpot, then try again.",
            code="task_not_changed",
        )
    )


def changed_meanwhile() -> Refused:
    return Refused(
        Problem(
            409,
            "Changed at the same time",
            "Someone changed this action at the same time. Look again, then try again.",
            code="action_changed",
        )
    )


# --- One action ----------------------------------------------------------------------------------


class _Turns:
    """One change of an action at a time, in this server (see the module text). A lock goes once
    nobody holds or waits for it, so they never pile up."""

    def __init__(self) -> None:
        self._locks: dict[uuid.UUID, asyncio.Lock] = {}
        self._users: dict[uuid.UUID, int] = {}

    @asynccontextmanager
    async def of(self, action_id: uuid.UUID) -> AsyncIterator[None]:
        lock = self._locks.setdefault(action_id, asyncio.Lock())
        self._users[action_id] = self._users.get(action_id, 0) + 1
        try:
            async with lock:
                yield
        finally:
            self._users[action_id] -= 1
            if self._users[action_id] == 0:
                del self._users[action_id]
                del self._locks[action_id]


_TURNS: Final = _Turns()


@dataclass(frozen=True)
class Changed:
    action_id: uuid.UUID
    where: StrategyChangeWhere
    words: str


SentTo = Literal["sent", "gone"]


async def _send(
    app: FastAPI,
    settings: Settings,
    session: AsyncSession,
    *,
    task_id: str,
    done: bool,
    reopen_to: str,
    company: tuple[str, str] | None,
    what: str,
) -> SentTo:
    """Sets the action's task done or open again. The task is read first for its HubSpot owner:
    here, who may tick it is Contour HQ's rule (the action's owner or the Run tick), so a task
    moved to another rep in HubSpot is still the action's. The caller holds no connection."""
    if not hubspot_set_up(app) or not settings.hubspot_write_enabled:
        raise writing_off(what)
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None or not getattr(hubspot, "writes_allowed", False):
                raise HubSpotWritesOff
            found = await hubspot.get_object("tasks", task_id, properties=[core_tasks.OWNER])
            if found is None:
                return "gone"
            change = await core_tasks.set_status(
                session,
                hubspot,
                app=APP,
                task_id=task_id,
                owner_id=(found.text(core_tasks.OWNER) or "").strip(),
                done=done,
                reopen_to=reopen_to,
                company=company,
            )
    except HubSpotWritesOff:
        raise writing_off(what) from None
    except core_tasks.TaskNotFound:
        return "gone"
    except core_tasks.NotYourTask:
        raise task_changed() from None
    except HubSpotError as error:
        log.warning("strategy_action_task_failed", extra={"error": type(error).__name__})
        raise unavailable(what) from None
    step = change.write.steps[0] if change.write.steps else None
    if change.write.status != "done":
        if step is not None and step.detail == core_tasks.GONE_DETAIL:
            return "gone"
        raise not_changed(step.detail if step is not None else None)
    return "sent"


async def _reopen_to(session: AsyncSession, task_id: str) -> str:
    """The status an Undo gives the task back: the one it had before its tick, like In progress."""
    try:
        return await core_tasks.status_before_done(session, APP, task_id) or core_tasks.OPEN
    except core_tasks.TaskNotFound:  # not a HubSpot id: the send says it's gone
        return core_tasks.OPEN


def _target(change: Change, status: Status) -> tuple[Status, Status] | None:
    """The move a change makes from this status, or None when it is so already. Raises when the
    change can't be made from it."""
    if change == "done":
        if status == "done":
            return None
        if status == "closed":
            raise closed_already()
        return "open", "done"
    if change == "close":
        if status == "closed":
            return None
        if status == "done":
            raise done_already()
        return "open", "closed"
    return None if status == "open" else (status, "open")


async def change_one(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    action_id: uuid.UUID,
    change: StrategyActionChange,
    viewer: Viewer,
    now: datetime,
) -> Changed:
    """One tick, Undo or close (see the module text): safe to repeat, and in turn with any other
    change of the same action. Raises `Refused`."""
    await session.commit()  # nothing waits for its turn holding a connection
    async with _TURNS.of(action_id):
        return await _change(
            session, app, settings, action_id=action_id, change=change, viewer=viewer, now=now
        )


async def _change(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    action_id: uuid.UUID,
    change: StrategyActionChange,
    viewer: Viewer,
    now: datetime,
    retried: bool = False,
) -> Changed:
    """`change_one`, in its turn. Who may is checked before HubSpot is asked anything. A change
    made here only waits for a task it doesn't know of: if the minutes' send made the action's
    task meanwhile, it is made once more, through HubSpot (`retried`)."""
    row = (await action_store.rows(session, [action_id])).get(action_id)
    if row is None:
        raise not_found()
    action = row.action
    if not viewer.may_change(action.owner_id):
        raise not_yours()
    move = _target(change, cast(Status, action.status))
    if move is None:
        return Changed(action_id, "nothing", SO_ALREADY[change])
    was, to = move
    replacer = await replacer_of(session, action_id, now) if change == "close" else None
    if change == "close" and replacer is None:
        raise nothing_replaces()
    task_id = action.hubspot_task_id
    where: StrategyChangeWhere = "here_only"
    why = NOT_MADE_WHY if row.minutes_sent else NO_TASK_WHY
    if task_id is not None and action.task_gone_at is not None:
        why = GONE_WHY
    elif task_id is not None:
        reopen_to = await _reopen_to(session, task_id) if to == "open" else core_tasks.OPEN
        company = (
            (row.company_id, row.company_name)
            if row.company_id is not None and row.company_name
            else None
        )
        await session.commit()  # no connection waits on HubSpot
        sent = await _send(
            app,
            settings,
            session,
            task_id=task_id,
            done=to != "open",
            reopen_to=reopen_to,
            company=company,
            what=WHAT[change],
        )
        if sent == "gone":
            await action_store.mark_gone(session, [action_id], now)
            why = GONE_WHY
            log.info("strategy_action_task_gone", extra={"action_id": str(action_id)})
        else:
            where = "hubspot"
    moved = await action_store.change_status(
        session,
        action_id,
        was=was,
        to=to,
        by=viewer.user_id,
        now=now,
        replaced_by=replacer,
        no_task=task_id is None,
    )
    await session.commit()
    if not moved:
        again = (await action_store.rows(session, [action_id])).get(action_id)
        if again is not None and again.action.status == to:
            return Changed(action_id, "nothing", SO_ALREADY[change])
        if (
            not retried
            and task_id is None
            and again is not None
            and again.action.status == was
            and again.action.hubspot_task_id is not None
        ):
            return await _change(
                session,
                app,
                settings,
                action_id=action_id,
                change=change,
                viewer=viewer,
                now=now,
                retried=True,
            )
        raise changed_meanwhile()
    first, here = DONE_WORDS[change]
    log.info(
        "strategy_action_changed",
        extra={"action_id": str(action_id), "change": change, "where": where},
    )
    if where == "hubspot":
        return Changed(action_id, where, first)
    if task_id is None and not row.minutes_sent:
        return Changed(action_id, where, BEFORE_MINUTES[change])
    return Changed(action_id, where, f"{here} {why}")


async def not_yet(
    session: AsyncSession, *, action_id: uuid.UUID, viewer: Viewer, now: datetime
) -> Changed:
    """Not yet: "Looks done" stops showing on this action until there's newer proof."""
    row = (await action_store.rows(session, [action_id])).get(action_id)
    if row is None:
        raise not_found()
    if not viewer.may_change(row.action.owner_id):
        raise not_yours()
    hidden = await action_store.not_yet(session, action_id, now)
    await session.commit()
    return Changed(action_id, "nothing", NOT_YET_WORDS if hidden else SO_ALREADY["not_yet"])


async def one_out(
    session: AsyncSession, changed: Changed, *, viewer: Viewer, now: datetime
) -> StrategyActionChangeOut:
    """The action after its change, as its row shows it."""
    found = await outs(session, [changed.action_id], now=now, viewer=viewer)
    if changed.action_id not in found:  # pragma: no cover - it was there a moment ago
        raise not_found().problem
    return StrategyActionChangeOut(
        action=found[changed.action_id], where=changed.where, words=changed.words
    )


# --- Several at once -----------------------------------------------------------------------------


def _many_words(change: StrategyActionChange, done: int, asked: int) -> str:
    if change == "done":
        return "Marked it done." if asked == 1 else f"Marked {done} done."
    if change == "close":
        if asked == 1:
            return "Closed it."
        return "Closed both." if asked == BOTH else f"Closed all {asked}."
    return "Opened it again." if asked == 1 else f"Opened {done} again."


async def change_many(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    *,
    ids: Sequence[uuid.UUID],
    change: StrategyActionChange,
    viewer: Viewer,
    now: datetime,
) -> StrategyActionsChangeOut:
    """ "Mark 2 done", "Close both" and their Undo: one after the other, each with its own answer
    (see the module text)."""
    wanted = list(dict.fromkeys(ids))
    results: list[tuple[uuid.UUID, Changed | None, str]] = []
    stopped: str | None = None
    for action_id in wanted:
        if stopped is not None:
            results.append((action_id, None, stopped))
            continue
        try:
            made = await change_one(
                session, app, settings, action_id=action_id, change=change, viewer=viewer, now=now
            )
        except Refused as refused:
            await session.rollback()
            results.append((action_id, None, refused.problem.detail or refused.problem.title))
            if refused.stops_the_rest:
                stopped = refused.problem.detail or refused.problem.title
            continue
        results.append((action_id, made, made.words))
    found = await outs(session, wanted, now=now, viewer=viewer)
    items = [
        StrategyActionChangeItemOut(
            id=action_id,
            ok=made is not None,
            where=made.where if made is not None else None,
            words=words,
            action=found.get(action_id),
        )
        for action_id, made, words in results
    ]
    good = sum(1 for item in items if item.ok)
    failed = len(items) - good
    if failed == 0:
        words = _many_words(change, good, len(items))
    else:
        verb = {"done": "Marked", "close": "Closed", "reopen": "Opened"}[change]
        tail = {"done": " done", "close": "", "reopen": " again"}[change]
        first_failure = next(item.words for item in items if not item.ok)
        words = f"{verb} {good} of {len(items)}{tail}. {first_failure}"
    return StrategyActionsChangeOut(changed=good, failed=failed, items=items, words=words)


# --- The task check ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Checked:
    read: bool  # HubSpot was read
    done: int = 0  # actions now done, because their task is done in HubSpot
    gone: int = 0  # actions whose task is newly gone
    words: str | None = None  # why HubSpot wasn't read


async def check_tasks(session: AsyncSession, app: FastAPI, now: datetime) -> Checked:
    """Reads the open actions' tasks from HubSpot, read only (see the module text)."""
    listed = await action_store.open_with_tasks(session)
    await session.commit()  # no connection waits on HubSpot
    if not listed:
        return Checked(read=True)
    if not hubspot_set_up(app):
        return Checked(read=False, words=NOT_SET_UP)
    gone: list[uuid.UUID] = []
    try:
        async with asyncio.timeout(CHECK_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return Checked(read=False, words=NOT_SET_UP)
            read = await core_tasks.tasks_by_ids(
                hubspot, [item.task_id for item in listed], companies=False
            )
            by_id = {task.id: task for task in read.tasks}
            # A search may miss a task made a moment ago: each one missed is read on its own.
            for item in [item for item in listed if item.task_id not in by_id][:CONFIRM_MAX]:
                record = await hubspot.get_object(
                    "tasks",
                    item.task_id,
                    properties=[core_tasks.STATUS, core_tasks.DONE_AT],
                )
                if record is None:
                    gone.append(item.id)
                else:
                    by_id[item.task_id] = core_tasks.item_of(record)
    except (TimeoutError, HubSpotError) as error:
        log.warning("strategy_task_check_failed", extra={"error": type(error).__name__})
        return Checked(read=False, words=NO_ANSWER)
    done = [
        (item.id, task.done_at or now)
        for item in listed
        if (task := by_id.get(item.task_id)) is not None and task.done
    ]
    back = [item.id for item in listed if item.gone and item.task_id in by_id]
    made_done = await action_store.done_in_hubspot(session, done, now)
    newly_gone = await action_store.mark_gone(session, gone, now)
    await action_store.mark_found(session, back, now)
    await session.commit()
    log.info(
        "strategy_task_check",
        extra={"tasks": len(listed), "done": made_done, "gone": newly_gone, "back": len(back)},
    )
    return Checked(read=True, done=made_done, gone=newly_gone)


@dataclass
class CheckState:
    """The page's task check: one at a time, at most once a minute for this backend."""

    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_at: datetime | None = None


def check_state(app: FastAPI) -> CheckState:
    found: CheckState | None = getattr(app.state, "strategy_task_check", None)
    if found is None:
        found = CheckState()
        app.state.strategy_task_check = found
    return found


async def check_from_page(
    session: AsyncSession, app: FastAPI, now: datetime
) -> StrategyActionsCheckOut:
    """The page's task check (see the module text). Read less than a minute ago, or being read
    now: nothing is read, and the answer says when it was."""
    state = check_state(app)
    fresh = state.last_at is not None and now - state.last_at < CHECK_EVERY
    if fresh or state.lock.locked():
        return StrategyActionsCheckOut(
            checked=False, checked_at=state.last_at, done=0, gone=0, words=None
        )
    async with state.lock:
        result = await check_tasks(session, app, now)
        if result.read:
            state.last_at = now
    return StrategyActionsCheckOut(
        checked=result.read,
        checked_at=state.last_at,
        done=result.done,
        gone=result.gone,
        words=result.words,
    )
