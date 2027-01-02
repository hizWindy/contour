"""The Tasks page (PLAN-V33 Part 3, choices 15 to 17): all my open HubSpot tasks of any date in
five groups, then Done lately; My team's; and the tasks Contour gave others in my name. The route
is in api_assistant.py, beside Today's. HubSpot's tasks are read by core (`core/hubspot/tasks.py`,
T3-1), and our own writes by tasks_store.py. It makes no Claude request, so it is free.

- **The views** (`view`, choice 17):
  - **Mine** (the default): my open tasks of any date, with no due date too, up to 500 (TBC),
    then Done lately: my tasks done in the last 14 days (TBC), newest done first. Past the cap,
    the ones left out are those with no due date first, then the furthest ahead, and the oldest
    overdue only when the tasks due by Sunday fill the cap on their own (core's `open_tasks_of`).
  - **My team**: the open tasks of the owners in my HubSpot teams (`teams_of`), me included, as
    Meetings' My team (who may see whose tasks is TBC with Levi, L4). Not in a team, or HubSpot
    has no teams: empty, with words.
  - **Assigned by me**: the tasks Contour made in my name for someone else (tasks_store.gave),
    the newest 1,000 (TBC). Their state is read from HubSpot by id, every one of them: only the
    open ones that someone else owns show, up to 500, and `more` counts the rest. Tasks made in
    HubSpot itself don't show.
- **The groups** (choice 16), by Melbourne days: Overdue, Today, This week (after today, to
  Sunday), Later and No date. Each is soonest due first; No date is newest made first.
- **Every task up to the cap is sent**, so the type filter and the search work on the page, and
  typing never waits on HubSpot. Others' tasks are read-only (`can_change` false), and so is
  every task for a Viewer.
- **Kept like Today's** (`TasksCopy`, in memory, so it starts again when the backend restarts):
  each view's read for 5 minutes, and a view nobody asked for in an hour is let go. Sync
  (`fresh=true`) reads again, but HubSpot is asked at most once a minute a view. Assigned by me
  reads again as soon as Contour has given another task. A read gets 20 seconds (TBC). A Done,
  an Open again, a Move (T3-3) or a new task made here, or on Today, shows at once on every kept
  view that has the task (or should), and is laid over the reads of the next 2 minutes, as
  HubSpot's search lags behind a change.
- **Who:** the same people as Today (the Call logs or the Meetings tick; a Viewer may read). An
  account marked "No HubSpot user" gets Today's state for that (`none`, with no words, and no
  HubSpot request) for Mine and My team; Assigned by me goes by the Contour account, so it still
  shows. An account not linked yet: `no_owner`, with words to ask for the link.
- **One task** (T3-3, choice 18): its side panel reads the task from HubSpot again, then its
  note (for this task only, plain text, email addresses and phone numbers blanked, at most 1,000
  characters, never logged), then from our copy its company's last contact, its deal (the one it
  is linked to, else the company's only open deal), its owner, and who made it when Contour
  knows. It opens for my own task, a task of someone in my HubSpot teams (My team's rule, TBC
  with Levi, L4), and a task Contour made in my name; any other: 403 `task_not_open`, decided
  on the task's owner before its note is read. A task HubSpot doesn't have is 404
  `task_not_found` only when it was open to me as far as our copies know; else 403 too, so the
  answer never tells whether someone else's task exists.
- **Move it to** (T3-3, choice 19) writes the task's due time (`hs_timestamp`) at 9:00 am
  Melbourne time on the day picked, as a new task is (`assistant_tasks.due_at`), through core's
  `move_task`, with Done's guards: my own task (403 `not_your_task`), writing on (409
  `hubspot_writing_off`), and a row in `core.hubspot_writes`. A done task isn't moved (409
  `task_done`: open it again first), and nothing is sent. The answer holds the old due time;
  Undo sends that exact time back (`due_at`). Today and Tasks show the move at once.
- No database connection is held while HubSpot answers. No email address or phone number is in
  the answer (each subject is blanked in core), and log lines hold counts and states only.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, time, timedelta
from typing import Final

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import tasks_store
from apps.companies.assistant_schemas import (
    AssistantTaskItem,
    AssistantTaskMoved,
    AssistantTaskMoveIn,
    AssistantTaskPanel,
    AssistantTasks,
    TaskDeal,
    TaskListGroup,
    TaskOwner,
    TasksState,
    TasksTeamState,
    TasksView,
    TodayCompany,
)
from apps.companies.assistant_tasks import (
    APP,
    day_out_of_range,
    due_at,
    hubspot_not_connected,
    hubspot_unavailable,
    no_hubspot_link,
    not_your_task,
    task_in_past,
    task_not_changed,
    task_not_found,
    writing_off,
)
from apps.companies.meeting_store import (
    MeetingSource,
    clock_words,
    company_names,
    my_owner,
    owner_names,
    team_state_of,
)
from apps.companies.note_store import FIRST_DAY, LAST_DAY, sending_state
from apps.companies.notes import MELBOURNE
from apps.companies.today import (
    CHANGES_HOLD,
    FROM_EARLIER,
    KEEP_FOR,
    NO_ACCOUNT,
    NO_CLIENT,
    PLATFORM_ADMIN,
    READ_EVERY,
    ReadProblem,
    TaskCopy,
    day_of,
    day_words,
    no_hubspot_user,
)
from core.api.errors import Problem
from core.auth import users
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext
from core.config import Settings
from core.hubspot import tasks as core_tasks
from core.hubspot.client import (
    HubSpot,
    HubSpotError,
    HubSpotMissingScope,
    HubSpotUnavailable,
    HubSpotWritesOff,
)
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.owners import shown_name
from core.hubspot.tasks import DONE_DAYS, LIST_CAP, OpenTask, TaskItem, TaskList

log = logging.getLogger(__name__)

READ_SECONDS: Final = 20.0  # the longest wait for one view's read: up to 10 searches (TBC)
FORGET_AFTER: Final = timedelta(hours=1)  # a view nobody asked for in an hour is let go
PANEL_SECONDS: Final = 10.0  # the longest wait for one task's four reads (TBC)
WEEKDAYS: Final = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
GROUPS: Final[tuple[TaskListGroup, ...]] = ("overdue", "today", "this_week", "later", "no_date")

# --- The words (as Today's, for this page) --------------------------------------------------------

NO_LINK: Final = (
    "Your account isn't linked to HubSpot yet, so your tasks can't show. Ask {asker} to link it."
)
NOT_CONNECTED: Final = "HubSpot isn't connected yet, so your tasks can't show."
NO_ACCESS: Final = (
    "HubSpot won't let Contour read tasks yet. An admin can check Contour's access in HubSpot."
)
CANT_READ: Final = "HubSpot didn't answer, so your tasks can't show yet. Try Sync in a minute."
NO_TEAM: Final = "You aren't in a HubSpot team yet, so My team is empty."
NO_TEAMS_IN_HUBSPOT: Final = "HubSpot has no teams yet, so My team is empty."
TEAM_WORDS: Final[dict[TasksTeamState, str]] = {
    "no_team": NO_TEAM,
    "none_in_hubspot": NO_TEAMS_IN_HUBSPOT,
}
MOVED: Final = "Moved to {day}."  # the toast, like "Moved to Wednesday 9 Dec."
DUE_ALREADY: Final = "It's due {day} already."  # a move HubSpot had already: nothing was sent


def task_not_open() -> Problem:
    """A task that isn't mine, my team's, or one I gave through Contour (403, My team's rule)."""
    return Problem(
        403,
        "This task isn't open to you",
        "It is for someone outside your HubSpot teams. Ask them about it, or look in HubSpot.",
        code="task_not_open",
    )


def task_done() -> Problem:
    """A move of a task that is done (409): nothing is sent."""
    return Problem(
        409,
        "This task is done",
        "Open it again first, then move it.",
        code="task_done",
    )


def tasks_not_readable() -> Problem:
    """HubSpot won't let Contour read tasks (503)."""
    return Problem(503, "We can't read HubSpot tasks", NO_ACCESS, code="hubspot_no_access")


def move_needs_a_day() -> Problem:
    """A move with no day, or with a day and a time (422)."""
    return Problem(
        422,
        "Pick a day",
        "Pick the day to move the task to, then try again.",
        code="move_needs_a_day",
    )


# --- What one view lists, and its read ------------------------------------------------------------


@dataclass(frozen=True)
class Scope:
    """Whose tasks one view lists: the open tasks of `owners` (Mine, My team), or the tasks
    `maker` gave anyone but `me` (Assigned by me). Two people with the same scope share its read
    (a team's members do)."""

    view: TasksView
    owners: frozenset[str] = frozenset()
    maker: str | None = None  # Assigned by me: the person's key
    me: str | None = None  # Mine: whose Done lately. Assigned by me: whose own tasks don't count

    def takes(self, item: TaskItem, made_by: str | None) -> bool:
        """Whether a task changed or added here belongs in this view, when its read hasn't it."""
        if item.owner_id is None:
            return False
        if self.view == "assigned":
            return made_by is not None and made_by == self.maker and item.owner_id != self.me
        return item.owner_id in self.owners


def my_scope(me: str) -> Scope:
    """Mine: this HubSpot owner's own tasks."""
    return Scope("mine", owners=frozenset({me}), me=me)


@dataclass(frozen=True)
class TaskSet:
    """One view's read: its open tasks, and Done lately (Mine only)."""

    open: TaskList
    done: TaskList | None = None


def _has(read: TaskSet, task_id: str) -> bool:
    lists = (read.open, read.done) if read.done is not None else (read.open,)
    return any(task.id == task_id for found in lists for task in found.tasks)


def _with(read: TaskSet, scope: Scope, item: TaskItem, made_by: str | None) -> TaskSet:
    """A read with one task as it is now: open, in Done lately (Mine), or out of the view."""
    if not _has(read, item.id) and not scope.takes(item, made_by):
        return read
    opened = [task for task in read.open.tasks if task.id != item.id]
    if not item.done:
        opened.append(item)
    done = read.done
    if done is not None:
        rest = [task for task in done.tasks if task.id != item.id]
        mine = item.done and item.owner_id in scope.owners
        done = replace(done, tasks=(item, *rest) if mine else tuple(rest))
    return TaskSet(open=replace(read.open, tasks=tuple(opened)), done=done)


type SetReader = Callable[[], Awaitable[TaskSet]]


@dataclass
class _Kept:
    """One view's tasks: the last good read and what it was read for, the last try, how it
    ended, and a lock so two asks at once make one read."""

    read: TaskSet | None = None
    basis: tuple[str, ...] = ()  # Assigned by me: the task ids it read
    read_at: datetime | None = None
    tried_at: datetime | None = None
    asked_at: datetime | None = None  # when someone last asked for this view
    problem: ReadProblem | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


@dataclass(frozen=True)
class KeptSet:
    """What the page shows of one view, and from when."""

    state: TasksState
    read: TaskSet | None = None
    read_at: datetime | None = None
    from_earlier: bool = False  # the last read failed, so these are from an earlier one


class TasksCopy:
    """Each view's tasks as last read from HubSpot, by whose tasks it lists (`Scope`), with the
    changes made here since. It lives on `app.state.tasks_page`; a test puts its own."""

    def __init__(self) -> None:
        self._kept: dict[Scope, _Kept] = {}
        self._changes: dict[str, tuple[TaskItem, str | None, datetime]] = {}

    async def tasks(
        self,
        scope: Scope,
        *,
        now: datetime,
        fresh: bool,
        read: SetReader,
        basis: Sequence[str] = (),
    ) -> KeptSet:
        """The view's tasks: kept, or read now when the copy is 5 minutes old, Sync asks, or
        `basis` changed (Assigned by me: another task was given), but never twice in a
        minute. The views nobody asked for in an hour are let go first."""
        self._forget(now)
        entry = self._kept.setdefault(scope, _Kept())
        entry.asked_at = now
        async with entry.lock:
            if self._due(entry, now, fresh=fresh or tuple(basis) != entry.basis):
                problem: ReadProblem | None = None
                found: TaskSet | None = None
                try:
                    found = await read()
                except HubSpotMissingScope:
                    problem = "no_access"
                except (HubSpotError, TimeoutError) as error:
                    log.warning("tasks_page_failed", extra={"error": type(error).__name__})
                    problem = "failed"
                except Exception as error:  # a fault here shows as a failed read
                    log.warning("tasks_page_fault", extra={"error": type(error).__name__})
                    problem = "failed"
                entry.tried_at, entry.problem = now, problem
                if found is not None:
                    entry.read, entry.read_at = self._laid_over(scope, found, now), now
                    entry.basis = tuple(basis)
            return self._shown(entry)

    def change(self, item: TaskItem, now: datetime, *, made_by: str | None = None) -> None:
        """A change made here: `item` as it is now (done, open again, moved, or new). Each kept
        view that has it, or should, changes at once, and the reads of the next 2 minutes get it
        too. `made_by`: the person's key, for a task they gave."""
        known = self.known(item.id)
        if item.company_id is None and known is not None:  # read again with no links
            item = replace(item, company_id=known.company_id)
        if item.done and item.done_at is None:
            item = replace(item, done_at=now)
        self._prune(now)
        self._changes[item.id] = (item, made_by, now)
        for scope, entry in self._kept.items():
            if entry.read is not None:
                entry.read = _with(entry.read, scope, item, made_by)

    def known(self, task_id: str) -> TaskItem | None:
        """A task as a change made here left it, else as a kept read has it. None: never kept."""
        changed = self._changes.get(task_id)
        if changed is not None:
            return changed[0]
        for entry in self._kept.values():
            read = entry.read
            if read is None:
                continue
            lists = (read.open, read.done) if read.done is not None else (read.open,)
            found = next(
                (task for kept in lists for task in kept.tasks if task.id == task_id), None
            )
            if found is not None:
                return found
        return None

    def changed(self, now: datetime) -> tuple[TaskItem, ...]:
        """The tasks changed or made here in the last 2 minutes, each as it is now. HubSpot's
        search may not show them yet, so a fresh read of it needs them (Plan my day)."""
        self._prune(now)
        return tuple(item for item, _, _ in self._changes.values())

    def read_since(self, scope: Scope, moment: datetime) -> bool:
        """Whether this view was read from HubSpot after `moment`. Then a task it doesn't know
        isn't in the view any more: deleted, or someone else's now."""
        entry = self._kept.get(scope)
        return entry is not None and entry.read_at is not None and entry.read_at > moment

    def _forget(self, now: datetime) -> None:
        """Lets go of each view nobody asked for in an hour, like a team that has changed or a
        person who has gone: the next ask reads it again. One being read is kept."""
        for scope, entry in list(self._kept.items()):
            asked = entry.asked_at
            if asked is not None and now - asked >= FORGET_AFTER and not entry.lock.locked():
                del self._kept[scope]

    @staticmethod
    def _due(entry: _Kept, now: datetime, *, fresh: bool) -> bool:
        if entry.tried_at is not None and now - entry.tried_at < READ_EVERY:
            return False
        if fresh or entry.read_at is None:
            return True
        return now - entry.read_at >= KEEP_FOR

    def _laid_over(self, scope: Scope, found: TaskSet, now: datetime) -> TaskSet:
        """A fresh read, with the changes of the last 2 minutes HubSpot's search may not show
        yet: a task done here goes to Done lately (or out), and one opened again, moved or added
        here is shown as it is now."""
        self._prune(now)
        for item, made_by, _ in self._changes.values():
            found = _with(found, scope, item, made_by)
        return found

    def _prune(self, now: datetime) -> None:
        """Forgets the changes made here over 2 minutes ago: HubSpot's search shows them now."""
        for task_id, (_, _, at) in list(self._changes.items()):
            if now - at >= CHANGES_HOLD:
                del self._changes[task_id]

    @staticmethod
    def _shown(entry: _Kept) -> KeptSet:
        if entry.problem == "no_access":
            return KeptSet(state="no_access")
        if entry.read is None:
            return KeptSet(state="failed")
        return KeptSet(
            state="ok",
            read=entry.read,
            read_at=entry.read_at,
            from_earlier=entry.problem == "failed",
        )


# --- Reading HubSpot ------------------------------------------------------------------------------


async def _done_lately(hubspot: HubSpot, owner_id: str, now: datetime) -> TaskList:
    """My tasks done in the last 14 days. A read that fails leaves Done lately empty, and the
    open tasks still show."""
    try:
        return await core_tasks.done_tasks(hubspot, owner_id, since=now - timedelta(days=DONE_DAYS))
    except HubSpotMissingScope:
        raise
    except HubSpotError as error:
        log.warning("tasks_page_done_failed", extra={"error": type(error).__name__})
        return TaskList(())


def reader(app: FastAPI, scope: Scope, given: Sequence[str], now: datetime) -> SetReader:
    """The view's read: Mine and My team by owner (Mine with Done lately), Assigned by me by
    the given tasks' ids, keeping only the open ones someone else owns."""

    async def read() -> TaskSet:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotUnavailable(NO_CLIENT, CANT_READ)
            if scope.view == "assigned":
                theirs = await core_tasks.tasks_by_ids(
                    hubspot, given, open_only=True, skip_owners=(None, scope.me)
                )
                return TaskSet(open=theirs)
            opened = await core_tasks.open_tasks_of(
                hubspot, sorted(scope.owners), week_ends=week_ends(now)
            )
            done = None
            if scope.view == "mine" and scope.me is not None:
                done = await _done_lately(hubspot, scope.me, now)
            return TaskSet(open=opened, done=done)

    return read


# --- The page -------------------------------------------------------------------------------------


def week_ends(now: datetime) -> datetime:
    """When this week ends: midnight at the start of next Monday, Melbourne time. The open read
    keeps the tasks due before it first (`group_of` ends the week on Sunday too)."""
    today = day_of(now)
    return datetime.combine(today + timedelta(days=7 - today.weekday()), time(0), tzinfo=MELBOURNE)


def group_of(item: TaskItem, today: date) -> TaskListGroup:
    """An open task's group, by its Melbourne day. The week ends on Sunday."""
    if item.due_at is None:
        return "no_date"
    day = day_of(item.due_at)
    if day < today:
        return "overdue"
    if day == today:
        return "today"
    sunday = today + timedelta(days=6 - today.weekday())
    return "this_week" if day <= sunday else "later"


def _soonest_first(task: AssistantTaskItem) -> tuple[int, float, int, str]:
    """A dated task's place: its group, then soonest due first."""
    due = task.due_at.timestamp() if task.due_at is not None else 0.0
    return (GROUPS.index(task.group), due, len(task.id), task.id)


@dataclass(frozen=True)
class Names:
    """The names an answer needs, from our copy: companies and HubSpot owners."""

    companies: dict[str, str]
    owners: dict[str, str]


async def names_of(session: AsyncSession, items: Iterable[TaskItem]) -> Names:
    found = list(items)
    return Names(
        companies=await company_names(session, (task.company_id for task in found)),
        owners=await owner_names(session, (task.owner_id or "" for task in found)),
    )


def item_out(
    item: TaskItem,
    names: Names,
    *,
    today: date,
    me: str | None,
    viewer: bool,
    group: TaskListGroup | None = None,
) -> AssistantTaskItem:
    """One task as the page shows it. `can_change`: my own task, and I'm not a Viewer."""
    company = None
    if item.company_id is not None and item.company_id in names.companies:
        company = TodayCompany(key=item.company_id, name=names.companies[item.company_id])
    owner = None
    if item.owner_id is not None:
        owner = TaskOwner(
            id=item.owner_id, name=shown_name(item.owner_id, names.owners.get(item.owner_id))
        )
    return AssistantTaskItem(
        id=item.id,
        subject=item.subject,
        kind=item.kind,
        status=item.status,
        priority=item.priority,
        group=group or ("done" if item.done else group_of(item, today)),
        due=day_of(item.due_at) if item.due_at is not None else None,
        due_at=item.due_at,
        done_at=item.done_at,
        owner=owner,
        company=company,
        hubspot_url=item.url,
        can_change=not viewer and me is not None and item.owner_id == me,
    )


def _newest_made_first(task: TaskItem) -> tuple[bool, float, int, str]:
    """A task with no due date's place: newest made first, an unknown making time last."""
    made = -task.made_at.timestamp() if task.made_at is not None else 0.0
    return (task.made_at is None, made, -len(task.id), task.id)


def _newest_done_first(task: TaskItem) -> tuple[bool, float, int, str]:
    done = -task.done_at.timestamp() if task.done_at is not None else 0.0
    return (task.done_at is None, done, -len(task.id), task.id)


async def _sentence(
    session: AsyncSession,
    kept: KeptSet,
    auth: AuthContext | None,
    team: TasksTeamState | None,
    now: datetime,
) -> str | None:
    """The page's plain words when the tasks can't show, show from an earlier read, or My team
    is empty. None for an account with no HubSpot user: nothing to fix, as Today."""
    if kept.state == "none":
        return None
    if kept.state == "ok":
        if kept.from_earlier and kept.read_at is not None:
            return FROM_EARLIER.format(time=clock_words(kept.read_at, now))
        return TEAM_WORDS.get(team) if team is not None else None
    if kept.state == "off":
        return NOT_CONNECTED
    if kept.state == "no_owner":
        if auth is None:
            return NO_ACCOUNT
        return NO_LINK.format(asker=await users.platform_admin_name(session) or PLATFORM_ADMIN)
    return NO_ACCESS if kept.state == "no_access" else CANT_READ


async def build_tasks(
    session: AsyncSession,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    source: MeetingSource,
    copy: TasksCopy,
    view: TasksView,
    now: datetime,
    fresh: bool,
) -> AssistantTasks:
    """One view of the Tasks page. The database is read first, and its connection let go,
    before HubSpot is asked."""
    none = no_hubspot_user(auth)  # no HubSpot user: Mine and My team ask HubSpot nothing
    me = None if none else await my_owner(session, auth, source)
    team: TasksTeamState | None = None
    scope: Scope | None = None
    given: list[str] = []
    if view == "mine" and me is not None:
        scope = my_scope(me)
    elif view == "team":
        teams = await source.teams_of(session, me)
        team = team_state_of(me, teams)
        if team == "ready":
            scope = Scope(view, owners=teams.members)
    elif view == "assigned" and auth is not None:
        given = [item.task_id for item in await tasks_store.gave(session, auth.user.id, me)]
        scope = Scope(view, maker=auth.user.id.hex, me=me)
    if session.in_transaction():
        await session.rollback()  # it only read: no connection waits on HubSpot
    if not hubspot_set_up(app):
        kept = KeptSet(state="off")
    elif none and view != "assigned":
        kept = KeptSet(state="none")
    elif auth is None or (me is None and view != "assigned"):
        kept = KeptSet(state="no_owner")
    elif scope is None:
        kept = KeptSet(state="ok")  # My team, with no team to read
    else:
        read = reader(app, scope, given, now)
        kept = await copy.tasks(scope, now=now, fresh=fresh, read=read, basis=given)
    found = kept.read
    opened = found.open if found is not None else TaskList(())
    done = found.done if found is not None and found.done is not None else TaskList(())
    names = await names_of(session, (*opened.tasks, *done.tasks))
    sentence = await _sentence(session, kept, auth, team, now)
    if session.in_transaction():
        await session.rollback()
    today = day_of(now)
    viewer = auth is not None and is_viewer(auth.user.role)

    def out(item: TaskItem, group: TaskListGroup | None = None) -> AssistantTaskItem:
        return item_out(item, names, today=today, me=me, viewer=viewer, group=group)

    dated = [out(task) for task in opened.tasks if task.due_at is not None]
    no_date = sorted((task for task in opened.tasks if task.due_at is None), key=_newest_made_first)
    finished = sorted((task for task in done.tasks if task.done), key=_newest_done_first)
    log.info(
        "tasks_page",
        extra={
            "view": view,
            "tasks_state": kept.state,
            "tasks": len(opened.tasks),
            "more": opened.more,
            "done": len(done.tasks),
        },
    )
    return AssistantTasks(
        view=view,
        state=kept.state,
        sentence=sentence,
        team_state=team,
        tasks=[*sorted(dated, key=_soonest_first), *(out(task) for task in no_date)],
        more=opened.more,
        cap=LIST_CAP,
        done=[out(task, "done") for task in finished],
        done_more=done.more,
        done_days=DONE_DAYS,
        checked_at=kept.read_at or now,
    )


# --- One task (T3-3) ------------------------------------------------------------------------------


async def task_panel(
    session: AsyncSession,
    task_id: str,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    source: MeetingSource,
    copy: TaskCopy,
    tasks: TasksCopy,
    now: datetime,
) -> AssistantTaskPanel:
    """One task's side panel: the task and its note, read from HubSpot just now, then its
    company's last contact, its deal, its owner and its maker from our copy. Open for my own
    task, my team's (My team's rule), and one I gave through Contour; with sign-in off, any.
    HubSpot is asked for the task's owner first, and for its note only when it is open to me.
    One HubSpot doesn't have is 404 only when it was open to me as far as Contour knows (our
    copies of Today and Tasks, or I gave it); else 403, as for a task that isn't open to me, so
    the answer never tells whether someone else's task exists."""
    none = no_hubspot_user(auth)
    me = None if none else await my_owner(session, auth, source)
    teams = await source.teams_of(session, me)
    team = teams.members if team_state_of(me, teams) == "ready" else frozenset()
    maker = await tasks_store.maker_of(session, task_id)
    if session.in_transaction():
        await session.rollback()  # no connection waits on HubSpot
    gave_it = auth is not None and maker is not None and maker.user_id == auth.user.id

    def may_open(owner_id: str | None) -> bool:
        mine = me is not None and owner_id == me
        teammates = owner_id is not None and owner_id in team
        return auth is None or mine or teammates or gave_it

    if not hubspot_set_up(app):
        raise hubspot_not_connected()
    found: core_tasks.OneTask | None = None
    try:
        async with asyncio.timeout(PANEL_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotUnavailable(NO_CLIENT, CANT_READ)
            found = await core_tasks.one_task(
                hubspot, task_id, may_open=lambda item: may_open(item.owner_id)
            )
    except core_tasks.TaskNotOpen:
        raise task_not_open() from None
    except core_tasks.TaskNotFound:
        found = None
    except HubSpotMissingScope:
        raise tasks_not_readable() from None
    except (HubSpotError, TimeoutError) as error:
        log.warning("tasks_page_task_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable("the task couldn't be opened") from None
    if found is None:
        known = tasks.known(task_id) or (copy.kept(me, task_id) if me is not None else None)
        if may_open(known.owner_id if known is not None else None):
            raise task_not_found()
        raise task_not_open()
    item = found.item
    mine = me is not None and item.owner_id == me
    names = await names_of(session, [item])
    last_contact = await tasks_store.last_contact_of(session, item.company_id)
    deal = await tasks_store.deal_of(session, found.deal_ids, item.company_id)
    if session.in_transaction():
        await session.rollback()
    viewer = auth is not None and is_viewer(auth.user.role)
    log.info("tasks_page_task", extra={"task_id": item.id, "mine": mine, "deal": deal is not None})
    return AssistantTaskPanel(
        task=item_out(item, names, today=day_of(now), me=me, viewer=viewer),
        note=found.note,
        last_contact=last_contact,
        deal=(
            TaskDeal(
                id=deal.id,
                name=deal.name,
                stage=deal.stage,
                amount_aud=deal.amount_aud,
                hubspot_url=deal.hubspot_url,
            )
            if deal is not None
            else None
        ),
        made_by=maker.name if maker is not None else None,
        made_at=maker.made_at if maker is not None else None,
    )


# --- Move it to (T3-3) ----------------------------------------------------------------------------


def due_of(body: AssistantTaskMoveIn, now: datetime) -> datetime:
    """When the moved task is due: 9:00 am Melbourne time on the day picked (today or later), or
    Undo's exact time. Both, or neither: 422."""
    if (body.day is None) == (body.due_at is None):
        raise move_needs_a_day()
    if body.day is not None:
        if body.day < day_of(now):
            raise task_in_past()
        if body.day > LAST_DAY:
            raise day_out_of_range()
        return due_at(body.day)
    moment = body.due_at
    assert moment is not None  # one of the two, checked above
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    if not FIRST_DAY <= day_of(moment) <= LAST_DAY:
        raise day_out_of_range()
    return moment


def moved_words(due: datetime, now: datetime, *, changed: bool = True) -> str:
    """The toast's words: "Moved to Wednesday 9 Dec." ("9 Dec 2027" in another year). Nothing
    sent, as HubSpot had that time already: "It's due Wednesday 9 Dec already."."""
    day = day_of(due)
    words = f"{WEEKDAYS[day.weekday()]} {day_words(day, day_of(now))}"
    return (MOVED if changed else DUE_ALREADY).format(day=words)


async def move(
    session: AsyncSession,
    task_id: str,
    body: AssistantTaskMoveIn,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    source: MeetingSource,
    copy: TaskCopy,
    tasks: TasksCopy,
    now: datetime,
) -> AssistantTaskMoved:
    """Moves my task to another day, once HubSpot says it is mine. Today's copy and the Tasks
    page's change at once."""
    what = "the task wasn't moved"
    due = due_of(body, now)
    if not sending_state(app, settings).ready:
        raise writing_off(what)
    me = await my_owner(session, auth, source)
    if me is None:
        raise no_hubspot_link(await users.platform_admin_name(session) or PLATFORM_ADMIN)
    kept, listed = copy.kept(me, task_id), tasks.known(task_id)
    company_id = (kept.company_id if kept is not None else None) or (
        listed.company_id if listed is not None else None
    )
    names = await company_names(session, [company_id])
    company = (company_id, names[company_id]) if company_id in names else None
    await session.commit()  # no connection waits on HubSpot
    try:
        async with open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotWritesOff
            change = await core_tasks.move_task(
                session,
                hubspot,
                app=APP,
                task_id=task_id,
                owner_id=me,
                due_at=due,
                company=company,
            )
    except HubSpotWritesOff:
        raise writing_off(what) from None
    except core_tasks.TaskNotFound:
        raise task_not_found() from None
    except core_tasks.NotYourTask:
        raise not_your_task("move it") from None
    except core_tasks.TaskIsDone:
        raise task_done() from None
    except HubSpotError as error:
        log.warning("tasks_page_move_failed", extra={"error": type(error).__name__})
        raise hubspot_unavailable(what) from None
    step = change.write.steps[0] if change.write.steps else None
    if change.write.status != "done":
        if step is not None and step.detail == core_tasks.GONE_DETAIL:
            raise task_not_found()
        raise task_not_changed(step.detail if step is not None else None)
    item = replace(change.item, company_id=change.item.company_id or company_id)
    tasks.change(item, now)
    if item.due_at is not None and not item.done and item.owner_id is not None:
        shown = OpenTask(
            id=item.id,
            subject=item.subject,
            kind=item.kind,
            status=item.status,
            priority=item.priority,
            due_at=item.due_at,
            owner_id=item.owner_id,
            company_id=item.company_id,
            url=item.url,
        )
        copy.change(me, task_id, shown, now)
    listed_names = await names_of(session, [item])
    if session.in_transaction():
        await session.rollback()
    viewer = auth is not None and is_viewer(auth.user.role)
    changed = step is not None and step.detail != core_tasks.ALREADY_DUE_DETAIL
    return AssistantTaskMoved(
        task=item_out(item, listed_names, today=day_of(now), me=me, viewer=viewer),
        old_due_at=change.old_due_at,
        sentence=moved_words(due, now, changed=changed),
        changed=changed,
        write_id=change.write.id,
    )
