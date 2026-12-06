"""HubSpot tasks for the Assistant (PLAN-V22): a rep's open tasks for Today (T1-3), and a task
ticked done or opened again (T1-4). A new task is an activity (`activities.py`).

**The read** (`open_tasks`) is two requests, the way the meetings read is (`meetings.py`):
1. One search: the owner's tasks that aren't completed and are due before a time (overdue ones
   included), latest due first. HubSpot's search answer holds no links to other records (our
   search sends none, as for meetings), so
2. one batch read of the tasks' links to companies (`linked`, 100 tasks a request).

At most `TASKS_CAP` (100) tasks, so the links take one request. Latest due first means a rep with
many old overdue tasks still sees today's and the week's: only the oldest overdue ones are left
out, and `TaskRead.more` counts them. Each task is checked again in code: one owned by someone
else, completed, or with no due time is never kept.

A task's subject is kept as one line with its email addresses and phone numbers blanked, as a
meeting's title is. Its body is never read. Log lines hold ids, counts and states only, never a
subject.

**Done and reopen** (`set_status`) change one field, the task's status, through the writer's
parts (`writer.py`), so each is a row in `core.hubspot_writes` (its plan's kind is `task`, its one
step `status`):
1. The task is read again first. One HubSpot doesn't have is `TaskNotFound`; one that isn't the
   asking rep's (their HubSpot owner id) is `NotYourTask`, and nothing is written or saved.
2. The row is saved with the plan (the status now and the one to send), then claimed.
3. A task that has that status already is done, and nothing is sent. Otherwise the status is
   sent. A change that timed out is checked by reading the task again: there, done; not there,
   failed. A status sent twice can't double anything, so trying again is safe.
Reopen sets the status the task had before its last Done here (`status_before_done`), else Not
started.

**The Tasks page's reads** (PLAN-V33 T3-1, choices 16 and 17) go through the same search, 100
tasks a page (`search_objects` takes `after`), each up to `LIST_CAP` (500, TBC), then one batch
read of their links to companies (100 tasks a request):
- `open_tasks_of`: the open tasks of one owner (Mine) or several (My team, one cap for the whole
  team), of any date. Three searches fill the room in this order: the tasks due before the end
  of this week (overdue, today's and the week's), latest due first; then the later ones, soonest
  due first; then those with no due date, newest made first (a search of their own, so HubSpot's
  place for an empty sort field never loses them). So past the cap the ones left out are those
  with no due date first, then the furthest ahead, and the oldest overdue only when the tasks due
  by Sunday fill the cap on their own.
- `done_tasks`: an owner's tasks done since a moment (Done lately: the last 14 days, TBC), newest
  done first. `done_count` counts them with one search (My week's "tasks done today").
- `tasks_by_ids`: tasks by their HubSpot ids (Assigned by me), 100 ids a search, up to
  `IDS_READ` (1,000, TBC) ids: all of them are read, so a done task, or one left out by its
  owner, never takes the room of an older open one, and `more` counts the open ones past the cap.
Each keeps a task with no due date, a one-line subject blanked as above, and says how many more
HubSpot has past the cap (`TaskList.more`). Log lines hold counts only.

**One task** (`one_task`, PLAN-V33 T3-3) is read for the side panel: first its fields, without
its note. A task the caller may not open (`may_open`) stops there (`TaskNotOpen`): its note is
never read. Then its note, and its links to companies and deals. The note is read for that one
task only, as plain text with email addresses and phone numbers blanked, cut to 1,000 characters
(TBC), and never logged.

**Move it to** (`move_task`, T3-3) changes one field, the due time (`hs_timestamp`), as Done
changes the status: the task is read again and must be the rep's and open (a done task is
`TaskIsDone`, and nothing is written or saved), the row is saved (kind `task`, its one step
`due`), a time HubSpot has already is never sent, and a move that timed out is checked by reading
the task again. The time is sent as exact milliseconds, so Undo puts back the
very time read. A task's reminder isn't moved with it (TBC).
"""

import logging
import uuid
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hubspot.activities import (
    CONTOUR_ZONE,
    FOUND_DETAIL,
    MONTHS,
    WEEKDAYS,
    TaskKind,
    TaskPriority,
)
from core.hubspot.client import (
    BATCH_SIZE,
    Association,
    Filter,
    HubSpot,
    HubSpotError,
    HubSpotNotFound,
    HubSpotObject,
    HubSpotWritesOff,
    HubSpotWriteUncertain,
    primary_company,
)
from core.hubspot.meetings import without_contact_details
from core.hubspot.models import HubSpotWrite
from core.hubspot.people import plain
from core.hubspot.writer import (
    Claim,
    FieldChange,
    StepResult,
    WriteOut,
    WritePlan,
    claim_write,
    error_of,
    failed_step,
    save_preview,
    status_of,
    steps_json,
    write_out,
)

log = logging.getLogger(__name__)

DUE: Final = "hs_timestamp"  # a task's due time (HubSpot's own field for it)
OWNER: Final = "hubspot_owner_id"
STATUS: Final = "hs_task_status"
SUBJECT: Final = "hs_task_subject"
DONE: Final = "COMPLETED"  # HubSpot's status for a task that is done
OPEN: Final = "NOT_STARTED"  # HubSpot's status for a new task, and for one opened again
FIELDS: Final = (SUBJECT, STATUS, "hs_task_type", "hs_task_priority", DUE, OWNER)
TASKS_CAP: Final = BATCH_SIZE  # the most tasks one read keeps: one search, one links request
SUBJECT_CHARS: Final = 300
UNTITLED: Final = "Untitled task"
KINDS: Final[Mapping[str, TaskKind]] = {"CALL": "call", "EMAIL": "email"}  # anything else: todo
PRIORITIES: Final[Mapping[str, TaskPriority]] = {"LOW": "low", "MEDIUM": "medium", "HIGH": "high"}


@dataclass(frozen=True)
class OpenTask:
    """One of a rep's open tasks, as Today shows it."""

    id: str
    subject: str
    kind: TaskKind
    status: str  # HubSpot's, like NOT_STARTED or IN_PROGRESS: never COMPLETED here
    priority: TaskPriority | None
    due_at: datetime  # in UTC
    owner_id: str
    company_id: str | None = None  # its primary company, else the first one it is linked to
    url: str | None = None  # the task in HubSpot


@dataclass(frozen=True)
class TaskRead:
    """One read: the tasks kept, latest due first, and how many more HubSpot has."""

    tasks: tuple[OpenTask, ...]
    more: int = 0


def _ms(moment: datetime) -> str:
    return str(int(moment.astimezone(UTC).timestamp() * 1000))


def moment_of(value: str | None) -> datetime | None:
    """A HubSpot time: milliseconds since 1970, or ISO text. None when it can't be read."""
    text = (value or "").strip()
    if not text:
        return None
    try:
        if text.isascii() and text.isdigit():
            return datetime.fromtimestamp(int(text) / 1000, tz=UTC)
        moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (ValueError, OverflowError, OSError):
        return None
    return moment.astimezone(UTC) if moment.tzinfo else moment.replace(tzinfo=UTC)


def subject_of(value: str | None) -> str:
    """The subject as one line, email addresses and phone numbers blanked."""
    cleaned = " ".join(without_contact_details(value or "").split())
    return cleaned[:SUBJECT_CHARS].rstrip() or UNTITLED


def task_of(record: HubSpotObject, owner_id: str) -> OpenTask | None:
    """A searched task as Today keeps it, or None: owned by someone else, completed, or with no
    due time (it can't be placed)."""
    owner = (record.text(OWNER) or "").strip()
    status = (record.text(STATUS) or "").strip().upper()
    due_at = moment_of(record.text(DUE))
    if owner != owner_id or status == DONE or due_at is None:
        return None
    return OpenTask(
        id=record.id,
        subject=subject_of(record.text(SUBJECT)),
        kind=KINDS.get((record.text("hs_task_type") or "").strip().upper(), "todo"),
        status=status or OPEN,
        priority=PRIORITIES.get((record.text("hs_task_priority") or "").strip().upper()),
        due_at=due_at,
        owner_id=owner,
        url=record.url,
    )


def company_of(links: Sequence[Association]) -> str | None:
    """A task's company: the primary one, else the only one, else the first HubSpot lists."""
    return primary_company({"companies": links}) or (links[0].id if links else None)


async def open_tasks(
    hubspot: HubSpot, owner_id: str, *, due_before: datetime, limit: int = TASKS_CAP
) -> TaskRead:
    """The owner's open tasks due before `due_before` (overdue included), latest due first, each
    with its company. Two requests: the search, then the links (none when nothing is found).
    Raises `HubSpotMissingScope` when the key can't read tasks, and any other `HubSpotError`
    when HubSpot doesn't answer."""
    wanted = max(1, min(limit, TASKS_CAP))
    page = await hubspot.search_objects(
        "tasks",
        filters=[
            Filter(OWNER, "EQ", owner_id),
            Filter(STATUS, "NEQ", DONE),
            Filter(DUE, "LT", _ms(due_before)),
        ],
        properties=FIELDS,
        sort_by=DUE,
        descending=True,
        limit=wanted,
    )
    found = [task for record in page.results if (task := task_of(record, owner_id)) is not None]
    found = [task for task in found if task.due_at < due_before][:wanted]
    links = await hubspot.linked("tasks", "companies", [task.id for task in found]) if found else {}
    tasks = tuple(replace(task, company_id=company_of(links.get(task.id, ()))) for task in found)
    more = max(0, (page.total or 0) - len(page.results))
    log.info("hubspot_tasks_read", extra={"tasks": len(tasks), "more": more})
    return TaskRead(tasks=tasks, more=more)


# --- The Tasks page's reads (PLAN-V33 T3-1) -------------------------------------------------------

LIST_CAP: Final = 500  # the most tasks one list keeps (choice 16, TBC)
LIST_PAGE: Final = 100  # tasks asked for in one search page (choice 16)
IDS_A_SEARCH: Final = 100  # ids in one search's IN filter (HubSpot's own limit is TBC)
IDS_READ: Final = 1_000  # the most ids `tasks_by_ids` reads: 10 searches (Assigned by me, TBC)
OWNERS_A_SEARCH: Final = 100  # owners in one search's IN filter: far more than a team (TBC)
DONE_DAYS: Final = 14  # Done lately: the tasks done in the last 14 days (choice 16, TBC)
OBJECT_ID: Final = "hs_object_id"  # a record's id, as HubSpot's search knows it
DONE_AT: Final = "hs_task_completion_date"  # when the task was ticked done (the name is TBC)
MADE_AT: Final = "hs_createdate"
LIST_FIELDS: Final = (*FIELDS, DONE_AT, MADE_AT)
EPOCH: Final = datetime(1970, 1, 1, tzinfo=UTC)


@dataclass(frozen=True)
class TaskItem:
    """One task as the Tasks page lists it: anyone's, open or done, with or without a due date."""

    id: str
    subject: str
    kind: TaskKind
    status: str  # HubSpot's, like NOT_STARTED, IN_PROGRESS or COMPLETED
    priority: TaskPriority | None
    due_at: datetime | None  # in UTC. None: no due date
    owner_id: str | None  # None: nobody owns it in HubSpot
    done_at: datetime | None = None  # a done task: when it was done, when HubSpot says
    made_at: datetime | None = None  # when it was made in HubSpot
    company_id: str | None = None  # its primary company, else the first one it is linked to
    url: str | None = None  # the task in HubSpot

    @property
    def done(self) -> bool:
        return self.status == DONE


@dataclass(frozen=True)
class TaskList:
    """One list: the tasks kept, in the read's order, and how many more HubSpot has."""

    tasks: tuple[TaskItem, ...]
    more: int = 0

    @property
    def total(self) -> int:
        return len(self.tasks) + self.more


def exact_ms(moment: datetime) -> str:
    """A time as HubSpot's milliseconds since 1970, worked out exactly (a float can be one
    millisecond out), so a time read and sent back is the very same time."""
    return str((moment.astimezone(UTC) - EPOCH) // timedelta(milliseconds=1))


def item_of(record: HubSpotObject) -> TaskItem:
    """A searched or read task as the Tasks page keeps it, whoever owns it, done or not. Its
    subject is one line with email addresses and phone numbers blanked."""
    status = (record.text(STATUS) or "").strip().upper() or OPEN
    return TaskItem(
        id=record.id,
        subject=subject_of(record.text(SUBJECT)),
        kind=KINDS.get((record.text("hs_task_type") or "").strip().upper(), "todo"),
        status=status,
        priority=PRIORITIES.get((record.text("hs_task_priority") or "").strip().upper()),
        due_at=moment_of(record.text(DUE)),
        owner_id=(record.text(OWNER) or "").strip() or None,
        done_at=moment_of(record.text(DONE_AT)) if status == DONE else None,
        made_at=moment_of(record.text(MADE_AT)),
        url=record.url,
    )


async def _search(
    hubspot: HubSpot,
    filters: Sequence[Filter],
    *,
    cap: int,
    sort_by: str,
    descending: bool = True,
) -> tuple[list[HubSpotObject], int]:
    """Up to `cap` tasks, page by page (100 a page), each once, and how many HubSpot has."""
    found: dict[str, HubSpotObject] = {}
    total = 0
    after: str | None = None
    while len(found) < cap:
        page = await hubspot.search_objects(
            "tasks",
            filters=filters,
            properties=LIST_FIELDS,
            sort_by=sort_by,
            descending=descending,
            after=after,
            limit=min(LIST_PAGE, cap - len(found)),
        )
        for record in page.results:
            found.setdefault(record.id, record)
        total = max(total, page.total or 0)
        after = page.after
        if not after or not page.results:
            break
    return list(found.values())[:cap], max(total, len(found))


def _owners(owner_ids: Iterable[str]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(owner.strip() for owner in owner_ids if owner and owner.strip()))


def _owned_by(owners: tuple[str, ...]) -> Filter:
    if len(owners) == 1:
        return Filter(OWNER, "EQ", owners[0])
    return Filter(OWNER, "IN", values=owners)


async def _with_companies(
    hubspot: HubSpot, items: Sequence[TaskItem], companies: bool
) -> tuple[TaskItem, ...]:
    """Each task with its company: one batch read of links, 100 tasks a request."""
    if not companies or not items:
        return tuple(items)
    links = await hubspot.linked("tasks", "companies", [item.id for item in items])
    return tuple(replace(item, company_id=company_of(links.get(item.id, ()))) for item in items)


def _cap(cap: int) -> int:
    return max(1, min(cap, LIST_CAP))


async def open_tasks_of(
    hubspot: HubSpot,
    owner_ids: Sequence[str],
    *,
    week_ends: datetime,
    cap: int = LIST_CAP,
    companies: bool = True,
) -> TaskList:
    """The open tasks of these owners (mine, or my teams' owners), of any date, up to `cap`. The
    room is filled in this order, one search each, 100 a page: the tasks due before `week_ends`
    (the end of this week: overdue, today's and the week's), latest due first; then the later
    ones, soonest due first; then those with no due date, newest made first. `more`: how many
    HubSpot has that were left out: those with no due date first, then the furthest ahead, and
    the oldest overdue only when the tasks due before `week_ends` fill the cap on their own. Each
    task is checked again in code: one owned by someone else, or done, is never kept. With
    `companies`, one more request reads their companies. Raises `HubSpotMissingScope` when the
    key can't read tasks, and any other `HubSpotError` when HubSpot doesn't answer."""
    owners = _owners(owner_ids)[:OWNERS_A_SEARCH]
    if not owners:
        return TaskList(())
    cap = _cap(cap)
    open_ones = [_owned_by(owners), Filter(STATUS, "NEQ", DONE)]
    split = exact_ms(week_ends)
    searches = (  # each search's filters, its sort and whether latest first
        ([*open_ones, Filter(DUE, "LT", split)], DUE, True),
        ([*open_ones, Filter(DUE, "GTE", split)], DUE, False),
        ([*open_ones, Filter(DUE, "NOT_HAS_PROPERTY")], MADE_AT, True),
    )
    placed: dict[str, HubSpotObject] = {}
    total = 0
    for filters, sort_by, descending in searches:
        room = cap - len(placed)
        found, count = await _search(  # with no room left, it still counts them for `more`
            hubspot, filters, cap=max(1, room), sort_by=sort_by, descending=descending
        )
        total += count
        for record in found[: max(0, room)]:
            placed.setdefault(record.id, record)  # one moved while it was read: kept once
    items = [item_of(record) for record in placed.values()]
    kept = [item for item in items if item.owner_id in owners and not item.done]
    tasks = await _with_companies(hubspot, kept, companies)
    more = max(0, total - len(placed))
    log.info(
        "hubspot_task_list",
        extra={"read": "open", "owners": len(owners), "tasks": len(tasks), "more": more},
    )
    return TaskList(tasks=tasks, more=more)


def _done_since(owner_id: str, since: datetime) -> list[Filter]:
    return [
        Filter(OWNER, "EQ", owner_id),
        Filter(STATUS, "EQ", DONE),
        Filter(DONE_AT, "GTE", exact_ms(since)),
    ]


async def done_tasks(
    hubspot: HubSpot,
    owner_id: str,
    *,
    since: datetime,
    cap: int = LIST_CAP,
    companies: bool = True,
) -> TaskList:
    """The owner's tasks done since `since` (Done lately: the last 14 days), newest done first,
    up to `cap`, 100 a page. `more`: how many more HubSpot has. Raises as `open_tasks_of`."""
    owner = owner_id.strip()
    if not owner:
        return TaskList(())
    found, total = await _search(hubspot, _done_since(owner, since), cap=_cap(cap), sort_by=DONE_AT)
    items = [item_of(record) for record in found]
    kept = [
        item
        for item in items
        if item.owner_id == owner and item.done and (item.done_at is None or item.done_at >= since)
    ]
    tasks = await _with_companies(hubspot, kept, companies)
    more = max(0, total - len(found))
    log.info("hubspot_task_list", extra={"read": "done", "tasks": len(tasks), "more": more})
    return TaskList(tasks=tasks, more=more)


async def done_count(hubspot: HubSpot, owner_id: str, *, since: datetime) -> int:
    """How many of the owner's tasks were done since `since`, like "3 tasks done today" (My
    week, PLAN-V33 T4-1): one search that asks for one task and keeps HubSpot's count. Raises as
    `open_tasks_of`."""
    owner = owner_id.strip()
    if not owner:
        return 0
    page = await hubspot.search_objects(
        "tasks",
        filters=_done_since(owner, since),
        properties=(STATUS,),
        sort_by=DONE_AT,
        descending=True,
        limit=1,
    )
    return page.total if page.total is not None else len(page.results)


async def tasks_by_ids(
    hubspot: HubSpot,
    task_ids: Sequence[str],
    *,
    open_only: bool = False,
    skip_owners: Collection[str | None] = (),
    cap: int = LIST_CAP,
    companies: bool = True,
) -> TaskList:
    """These tasks as HubSpot has them now (Assigned by me), in the order given (newest first),
    100 ids a search, up to 1,000 ids (`IDS_READ`, TBC: older ones aren't read). A task HubSpot
    doesn't have (deleted) is left out, and so is a done one with `open_only`, and one owned by
    any of `skip_owners` (None: by nobody). Every id is read before the cap, so those left out
    never take the room of the ones kept. Up to `cap` are kept; `more`: the ones past it. Raises
    as `open_tasks_of`."""
    ids = list(dict.fromkeys(i.strip() for i in task_ids if i.strip().isascii()))
    ids = [task_id for task_id in ids if task_id.isdigit()][:IDS_READ]
    found: dict[str, HubSpotObject] = {}
    for start in range(0, len(ids), IDS_A_SEARCH):
        chunk = tuple(ids[start : start + IDS_A_SEARCH])
        filters = [Filter(OBJECT_ID, "IN", values=chunk)]
        if open_only:
            filters.append(Filter(STATUS, "NEQ", DONE))
        records, _ = await _search(hubspot, filters, cap=len(chunk), sort_by=DUE)
        found.update((record.id, record) for record in records if record.id in chunk)
    items = [item_of(found[task_id]) for task_id in ids if task_id in found]
    kept = [
        item for item in items if not (open_only and item.done) and item.owner_id not in skip_owners
    ]
    capped = kept[: _cap(cap)]
    tasks = await _with_companies(hubspot, capped, companies)
    more = len(kept) - len(capped)
    log.info("hubspot_task_list", extra={"read": "ids", "tasks": len(tasks), "more": more})
    return TaskList(tasks=tasks, more=more)


# --- Done and reopen (T1-4) ----------------------------------------------------------------------

STATUS_STEP: Final = "status"
STATUS_SUBJECT: Final = "task_status"  # the write's subject: task_status:<task id>:<a fresh key>
OPEN_STATUSES: Final = frozenset({"NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"})
NO_COMPANY: Final = "Company not known"
STATUS_LABEL: Final = "Status"
DONE_DETAIL: Final = "Ticked the task done."
REOPENED_DETAIL: Final = "Opened the task again."
ALREADY_DONE_DETAIL: Final = "HubSpot has this task done already, so nothing was sent."
ALREADY_OPEN_DETAIL: Final = "HubSpot has this task open already, so nothing was sent."
# A step's words say what happened. The route that shows one adds the next step.
NOT_THERE_DETAIL: Final = "HubSpot didn't answer, and the change isn't there."
UNREAD_DETAIL: Final = (
    "HubSpot didn't answer, so the change may or may not be there. Sending it again is safe: a "
    "status sent twice changes nothing."
)
GONE_DETAIL: Final = "This task isn't in HubSpot any more. It may have been deleted there."


class TaskNotFound(Exception):
    """HubSpot has no task with this id (or it was deleted)."""


class NotYourTask(Exception):
    """The task isn't the asking rep's: its HubSpot owner is someone else, or no one."""


class TaskIsDone(Exception):
    """The task is done, so it isn't moved: it is opened again first (PLAN-V33 T3-3)."""


@dataclass(frozen=True)
class StatusChange:
    """A Done or a reopen: the write, as the log has it, and the task as it is now (None once it
    is done). `item`: the task as the Tasks page lists it now, done or not (PLAN-V33 T3-2)."""

    write: WriteOut
    task: OpenTask | None
    item: TaskItem | None = None


def _digits(task_id: str) -> str:
    text = task_id.strip()
    if not (text.isascii() and text.isdigit()):
        raise TaskNotFound(task_id[:40])  # HubSpot's ids are digits: no such task
    return text


def _status_plan(
    found: HubSpotObject,
    *,
    current: str,
    target: str,
    owner_id: str,
    company: tuple[str, str] | None,
) -> dict[str, Any]:
    """What the log keeps: the task in words, and its status now and the one to send."""
    same = current == target
    already = ALREADY_DONE_DETAIL if target == DONE else ALREADY_OPEN_DETAIL
    due = moment_of(found.text(DUE))
    when = ""
    if due is not None:  # its day in Contour's time, as the activity writer words a task's
        day = due.astimezone(CONTOUR_ZONE).date()
        when = f", due {WEEKDAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]} {day.year}"
    plan = WritePlan(
        kind="task",
        action="update",
        company_id=company[0] if company is not None else None,
        company_name=company[1] if company is not None else NO_COMPANY,
        company_url=None,
        domain=None,
        fields=[
            FieldChange(
                property=STATUS,
                label=STATUS_LABEL,
                value=target,
                current=current,
                write=not same,
                reason=already if same else None,
            )
        ],
        list_name=None,
        list_id=None,
        owner_id=owner_id,
        tasks=[f"{subject_of(found.text(SUBJECT))}{when}."],
    )
    return plan.model_dump(mode="json") | {"task_id": found.id}


LOOK_BACK: Final = 20  # the newest status writes of one task read to find its last real change


async def status_before_done(session: AsyncSession, app: str, task_id: str) -> str | None:
    """The status a task had before its newest status change here that sent something, when that
    change was a Done and the status before it an open one (like In progress). Else None. A
    change that sent nothing (HubSpot had that status already) is passed over."""
    plans = await session.scalars(
        select(HubSpotWrite.plan)
        .where(
            HubSpotWrite.app == app,
            HubSpotWrite.subject.like(f"{STATUS_SUBJECT}:{_digits(task_id)}:%"),
            HubSpotWrite.status == "done",
        )
        .order_by(HubSpotWrite.created_at.desc())
        .limit(LOOK_BACK)
    )
    for plan in plans:
        fields = (plan or {}).get("fields") or []
        field = fields[0] if fields and isinstance(fields[0], dict) else {}
        if field.get("write") is not True:
            continue
        if field.get("value") != DONE:
            return None  # its last real change opened it again
        before = str(field.get("current") or "").strip().upper()
        return before if before in OPEN_STATUSES else None
    return None


async def set_status(
    session: AsyncSession,
    hubspot: HubSpot,
    *,
    app: str,
    task_id: str,
    owner_id: str,
    done: bool,
    reopen_to: str = OPEN,
    company: tuple[str, str] | None = None,
) -> StatusChange:
    """Ticks the rep's task done (`done`), or opens it again with `reopen_to`, once it is read
    again and is theirs. `company` (its id and name), when known, goes in the log. The caller
    holds no database connection: this commits as it goes.

    Raises `HubSpotWritesOff` while writing is off (before anything is read), `TaskNotFound`,
    `NotYourTask`, and any `HubSpotError` from reading the task. A send HubSpot refuses or doesn't
    answer is the write's failed step, never raised."""
    task_id = _digits(task_id)
    if not getattr(hubspot, "writes_allowed", False):
        raise HubSpotWritesOff
    found = await hubspot.get_object("tasks", task_id, properties=FIELDS)
    if found is None:
        raise TaskNotFound(task_id)
    if (found.text(OWNER) or "").strip() != owner_id:
        raise NotYourTask(task_id)
    current = (found.text(STATUS) or OPEN).strip().upper()
    target = DONE if done else (reopen_to if reopen_to in OPEN_STATUSES else OPEN)
    plan = _status_plan(found, current=current, target=target, owner_id=owner_id, company=company)
    row = await save_preview(
        session,
        None,
        app=app,
        subject=f"{STATUS_SUBJECT}:{task_id}:{uuid.uuid4().hex[:12]}",
        plan=plan,
        company_id=company[0] if company is not None else None,
        url=found.url,
    )
    claimed = await claim_write(session, row)
    claim = Claim.of(claimed)
    step = await _status_step(hubspot, task_id, current=current, target=target)
    await claim.save(
        session,
        {
            "result": steps_json([step]),
            "status": status_of([step]),
            "error": error_of([step]),
            "finished_at": datetime.now(UTC),
        },
    )
    saved = await session.get(HubSpotWrite, claimed.id, populate_existing=True)
    if saved is None:  # pragma: no cover - a write is never removed
        raise TaskNotFound(task_id)
    log.info(
        "hubspot_task_status",
        extra={"write_id": str(saved.id), "task_id": task_id, "status": step.status},
    )
    now = HubSpotObject(id=found.id, properties={**found.properties, STATUS: target}, url=found.url)
    return StatusChange(write=write_out(saved), task=task_of(now, owner_id), item=item_of(now))


async def _status_step(hubspot: HubSpot, task_id: str, *, current: str, target: str) -> StepResult:
    """Sends the status, unless the task has it already. A send that timed out is checked by
    reading the task again."""
    if current == target:
        already = ALREADY_DONE_DETAIL if target == DONE else ALREADY_OPEN_DETAIL
        return StepResult(step=STATUS_STEP, status="done", detail=already, hubspot_id=task_id)
    try:
        await hubspot.update_object("tasks", task_id, {STATUS: target})
    except HubSpotWriteUncertain:
        return await _checked(hubspot, task_id, target)
    except HubSpotNotFound:
        return StepResult(step=STATUS_STEP, status="failed", detail=GONE_DETAIL)
    except HubSpotError as error:
        return failed_step(STATUS_STEP, error)
    landed = DONE_DETAIL if target == DONE else REOPENED_DETAIL
    return StepResult(step=STATUS_STEP, status="done", detail=landed, hubspot_id=task_id)


async def _checked(hubspot: HubSpot, task_id: str, target: str) -> StepResult:
    """After a change that timed out: the task is read again. The status there: done. Not there:
    failed, and sending it again is safe."""
    try:
        found = await hubspot.get_object("tasks", task_id, properties=[STATUS])
    except HubSpotError:
        return StepResult(step=STATUS_STEP, status="failed", detail=UNREAD_DETAIL)
    if found is None:
        return StepResult(step=STATUS_STEP, status="failed", detail=GONE_DETAIL)
    if (found.text(STATUS) or "").strip().upper() == target:
        return StepResult(step=STATUS_STEP, status="done", detail=FOUND_DETAIL, hubspot_id=task_id)
    return StepResult(step=STATUS_STEP, status="failed", detail=NOT_THERE_DETAIL)


# --- One task, and Move it to (PLAN-V33 T3-3) -----------------------------------------------------

NOTE: Final = "hs_task_body"  # the task's note (HTML): read for one task at a time, never logged
NOTE_CHARS: Final = 1_000  # the most of a note the side panel shows (choice 18, TBC)
DUE_STEP: Final = "due"
DUE_SUBJECT: Final = "task_due"  # the write's subject: task_due:<task id>:<a fresh key>
DUE_LABEL: Final = "Due"
MOVED_DETAIL: Final = "Moved the task."
ALREADY_DUE_DETAIL: Final = "HubSpot has this task due then already, so nothing was sent."
MOVE_UNREAD_DETAIL: Final = (
    "HubSpot didn't answer, so the move may or may not be there. Sending it again is safe: a "
    "due time sent twice changes nothing."
)


def note_of(body: str | None) -> str | None:
    """A task's note as plain text, with email addresses and phone numbers blanked, cut to
    1,000 characters. None when it has none. Never logged."""
    text = plain(body)
    if text is None:
        return None
    text = without_contact_details(text).strip()
    if len(text) > NOTE_CHARS:
        text = f"{text[: NOTE_CHARS - 3].rstrip()}..."
    return text or None


@dataclass(frozen=True)
class OneTask:
    """One task for the side panel: as the page lists it, its note, and its deals' ids."""

    item: TaskItem
    note: str | None
    deal_ids: tuple[str, ...] = ()


class TaskNotOpen(Exception):
    """The task isn't open to the asker (the side panel's rule), so nothing more of it is read."""


async def one_task(
    hubspot: HubSpot, task_id: str, *, may_open: Callable[[TaskItem], bool] | None = None
) -> OneTask | None:
    """One task, read for the side panel: first its fields, without its note. With `may_open`, a
    task it refuses raises `TaskNotOpen`, and nothing more is read: not its note. Then its note,
    and its links to companies and to deals (four requests in all). None: HubSpot has no such
    task. Raises `TaskNotFound` for an id HubSpot can't have, `HubSpotMissingScope` when the key
    can't read tasks, and any other `HubSpotError` when HubSpot doesn't answer. The deals' links
    are a help only: when they can't be read, the task comes with no deal ids."""
    task_id = _digits(task_id)
    found = await hubspot.get_object("tasks", task_id, properties=LIST_FIELDS)
    if found is None:
        return None
    if may_open is not None and not may_open(item_of(found)):
        raise TaskNotOpen(task_id)
    noted = await hubspot.get_object("tasks", task_id, properties=(NOTE,))
    if noted is None:
        return None  # deleted in HubSpot between the two reads
    companies = await hubspot.linked("tasks", "companies", [task_id])
    try:
        deals = await hubspot.linked("tasks", "deals", [task_id])
    except HubSpotError as error:
        log.warning("hubspot_task_deals_failed", extra={"error": type(error).__name__})
        deals = {}
    item = replace(item_of(found), company_id=company_of(companies.get(task_id, ())))
    deal_ids = tuple(link.id for link in deals.get(task_id, ()))
    log.info("hubspot_task_read", extra={"task_id": task_id, "deals": len(deal_ids)})
    return OneTask(item=item, note=note_of(noted.text(NOTE)), deal_ids=deal_ids)


@dataclass(frozen=True)
class DueChange:
    """A move: the write, as the log has it, the task as it is now, and its due time before
    (Undo sends it back). None: it had no due date."""

    write: WriteOut
    item: TaskItem
    old_due_at: datetime | None


def day_words(moment: datetime) -> str:
    """A due time's day in Contour's time, as the writer words a task's: "Fri 6 Nov 2026"."""
    day = moment.astimezone(CONTOUR_ZONE).date()
    return f"{WEEKDAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]} {day.year}"


def _due_plan(
    found: HubSpotObject,
    *,
    current: str | None,
    target: str,
    due_at: datetime,
    owner_id: str,
    company: tuple[str, str] | None,
) -> dict[str, Any]:
    """What the log keeps: the task in words with its new day, and its due time now and the one
    to send, as HubSpot's milliseconds."""
    same = current == target
    plan = WritePlan(
        kind="task",
        action="update",
        company_id=company[0] if company is not None else None,
        company_name=company[1] if company is not None else NO_COMPANY,
        company_url=None,
        domain=None,
        fields=[
            FieldChange(
                property=DUE,
                label=DUE_LABEL,
                value=target,
                current=current,
                write=not same,
                reason=ALREADY_DUE_DETAIL if same else None,
            )
        ],
        list_name=None,
        list_id=None,
        owner_id=owner_id,
        tasks=[f"{subject_of(found.text(SUBJECT))}, due {day_words(due_at)}."],
    )
    return plan.model_dump(mode="json") | {"task_id": found.id}


async def move_task(
    session: AsyncSession,
    hubspot: HubSpot,
    *,
    app: str,
    task_id: str,
    owner_id: str,
    due_at: datetime,
    company: tuple[str, str] | None = None,
) -> DueChange:
    """Moves the rep's task to `due_at` (its due date, `hs_timestamp`), once it is read again
    and is theirs and open. `company` (its id and name), when known, goes in the log. The caller
    holds no database connection: this commits as it goes.

    Raises `HubSpotWritesOff` while writing is off (before anything is read), `TaskNotFound`,
    `NotYourTask`, `TaskIsDone` (nothing is saved or sent: it is opened again first), and any
    `HubSpotError` from reading the task. A send HubSpot refuses or doesn't answer is the write's
    failed step, never raised."""
    task_id = _digits(task_id)
    if not getattr(hubspot, "writes_allowed", False):
        raise HubSpotWritesOff
    found = await hubspot.get_object("tasks", task_id, properties=LIST_FIELDS)
    if found is None:
        raise TaskNotFound(task_id)
    if (found.text(OWNER) or "").strip() != owner_id:
        raise NotYourTask(task_id)
    if (found.text(STATUS) or "").strip().upper() == DONE:
        raise TaskIsDone(task_id)
    old = moment_of(found.text(DUE))
    current = exact_ms(old) if old is not None else None
    target = exact_ms(due_at)
    plan = _due_plan(
        found, current=current, target=target, due_at=due_at, owner_id=owner_id, company=company
    )
    row = await save_preview(
        session,
        None,
        app=app,
        subject=f"{DUE_SUBJECT}:{task_id}:{uuid.uuid4().hex[:12]}",
        plan=plan,
        company_id=company[0] if company is not None else None,
        url=found.url,
    )
    claimed = await claim_write(session, row)
    claim = Claim.of(claimed)
    step = await _due_step(hubspot, task_id, current=current, target=target)
    await claim.save(
        session,
        {
            "result": steps_json([step]),
            "status": status_of([step]),
            "error": error_of([step]),
            "finished_at": datetime.now(UTC),
        },
    )
    saved = await session.get(HubSpotWrite, claimed.id, populate_existing=True)
    if saved is None:  # pragma: no cover - a write is never removed
        raise TaskNotFound(task_id)
    log.info(
        "hubspot_task_due",
        extra={"write_id": str(saved.id), "task_id": task_id, "status": step.status},
    )
    landed = step.status == "done"
    properties = {**found.properties, DUE: target} if landed else found.properties
    now = HubSpotObject(id=found.id, properties=properties, url=found.url)
    return DueChange(write=write_out(saved), item=item_of(now), old_due_at=old)


async def _due_step(
    hubspot: HubSpot, task_id: str, *, current: str | None, target: str
) -> StepResult:
    """Sends the due time, unless the task has it already. A send that timed out is checked by
    reading the task again."""
    if current == target:
        return StepResult(
            step=DUE_STEP, status="done", detail=ALREADY_DUE_DETAIL, hubspot_id=task_id
        )
    try:
        await hubspot.update_object("tasks", task_id, {DUE: target})
    except HubSpotWriteUncertain:
        return await _due_checked(hubspot, task_id, target)
    except HubSpotNotFound:
        return StepResult(step=DUE_STEP, status="failed", detail=GONE_DETAIL)
    except HubSpotError as error:
        return failed_step(DUE_STEP, error)
    return StepResult(step=DUE_STEP, status="done", detail=MOVED_DETAIL, hubspot_id=task_id)


async def _due_checked(hubspot: HubSpot, task_id: str, target: str) -> StepResult:
    """After a move that timed out: the task is read again. The time there: done. Not there:
    failed, and sending it again is safe."""
    try:
        found = await hubspot.get_object("tasks", task_id, properties=[DUE])
    except HubSpotError:
        return StepResult(step=DUE_STEP, status="failed", detail=MOVE_UNREAD_DETAIL)
    if found is None:
        return StepResult(step=DUE_STEP, status="failed", detail=GONE_DETAIL)
    there = moment_of(found.text(DUE))
    if there is not None and exact_ms(there) == target:
        return StepResult(step=DUE_STEP, status="done", detail=FOUND_DETAIL, hubspot_id=task_id)
    return StepResult(step=DUE_STEP, status="failed", detail=NOT_THERE_DETAIL)
