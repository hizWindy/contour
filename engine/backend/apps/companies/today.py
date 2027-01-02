"""Today, the Assistant's first page (PLAN-V22 T1-3, choices 6 to 9): my open HubSpot tasks, my
meetings today and tomorrow, my calls to confirm, and my open deals that need a nudge, the most
urgent first. It makes no Claude request, so it is free. The route is in api_assistant.py.

- **Tasks** come from HubSpot (`core/hubspot/tasks.py`: one search, then one read of their links
  to companies). They are read when Today opens and kept for 5 minutes a person (`TaskCopy`, in
  memory, so it starts again when the backend restarts: TBC). Sync (`fresh=true`) reads them
  again, but HubSpot is asked at most once a minute a person, whatever asks. A read gets 10
  seconds (TBC). A Done, a reopen or a new task (T1-4) changes the kept copy at once, and is laid
  over the reads of the next 2 minutes, as HubSpot's search lags behind a change (TBC).
- **No HubSpot link, no tasks** (choice 9): Today says so, and the rest still shows.
- **No HubSpot user** (PLAN-V23 T3-3, choice 16): for an account marked "No HubSpot user",
  `tasks_state` is `none`, with no words and no HubSpot request at all. Tasks, meetings and deals
  go by HubSpot user, so the parts are only the pre-reads sent to them and their calls (to
  confirm, and those that need a look). An account not linked yet (`not_set`) keeps the link
  message.
- **Meetings** come from our copy of HubSpot (core's meeting reads, as Meetings has them): the
  ones I own or am on, today and tomorrow (Melbourne), not cancelled, with a client company in
  our copy, each with its pre-read; and my own pre-reads for meetings typed in on those days.
- **My next meeting** (PLAN-V41 T1-4, `next_meeting`): the first of the same meetings after today,
  up to 14 days ahead, so "Your day" can name it on a day with none. It comes from the same reads
  of our own tables, 15 days ahead: no new HubSpot request. While my account isn't linked to
  HubSpot, or HubSpot's meetings can't be read yet, it is "not known": which meetings are mine
  can't be told.
- **Calls:** my notes to confirm and those that need a look, as `GET /call-notes/summary` counts.
- **Deals:** my open deals (`stage_kind`) whose close date has passed, or whose company nobody has
  talked to for `today_quiet_days` days (14, TBC with Levi), at most 50 (`store.deals_to_nudge`).
  These nudges keep the Companies page's rule for an open stage (PLAN-V29 choice 30, L7).
- **Deal steps** (PLAN-V29 T5-6, choice 37): my active deals with a check to act on, from the
  Deals tab's own list (`deals.service.ordered`): HubSpot's closed flag decides active, and the
  order is the tab's, red first. Each has its top check and one suggested action, like "Call the
  CFO: not contacted for 3 months", for Make it a task (the task route, with the deal), Open deal
  and Not now (`deals/not_now.py`: hidden for 7 days, for me). At most 10. Only with the Deals
  tick, never for a Viewer (TBC with Levi, L7: which rule the nudges should use).
- **Jump on this now** (PLAN-V30 T2-3, `moves`): the big moves Core Signal saw in the last 31
  days (core/coresignal/changes.py: the monthly tracking's and the change alerts'), at my HubSpot
  companies (I own the company, or an active deal on it) and, with a project's tick, at that
  project's companies that aren't in HubSpot (the Lead Finder's leads). One line a move, newest
  first, at most 10. Read free: Core Signal is never asked. It has no part in `parts` (the
  website's words for each part stay as they are): the website shows it when it isn't empty.
- **Pre-reads sent to me** (PLAN-V23 T2-3, choice 9): sent pre-reads for meetings from today on
  (Melbourne), soonest first, at most 20, each with the meeting, its company and who sent it.
  Found in each pre-read's list of who got it (`sent_to`): by my HubSpot user, and by my own
  address (the only way for someone without a HubSpot user). Nobody signed in: none. One on a
  Lead Finder lead shows only to those who may see the lead, as its page does.
- **Who sees what** (`parts`): tasks and deals, anyone with the Assistant; meetings and pre-reads,
  the Meetings tick while pre-meeting forms are on (a pre-read opens only with that tick); calls,
  the Call logs tick while call notes are on.
- With sign-in off nobody is "me": no tasks, and everyone's meetings and deals (as Home does).
- **The tiles** (PLAN-V33 T4-1, `today_tiles.py`): who is coming to each meeting and where its
  pre-read is, the deals' amounts, every item's context (one read for all of them, after the
  tasks), Since yesterday and My week. Each new part is read on its own: one that fails is left
  out, and the rest still shows. None asks Claude. My week's tasks done today is one HubSpot
  search (`done_count`, since 00:00 Melbourne time), made after each good read of my tasks and
  kept with them (`DoneToday`), so HubSpot is asked no more often than for the tasks. It is null
  while the tasks can't be read, or when the count fails.
- **Other projects' items** (PLAN-V35 T1-4, `items`): what Finance, Ops, Calendar and the AI
  helpers add through core's hook (`core/today_items.py`, `AppSpec.today_items`), each for Next up
  or for Waiting on you, in the hook's fixed order, at most 5 in each. They are read from our own
  tables with the rest, before HubSpot is asked: no Claude and no HubSpot request. A project whose
  read fails is left out, and Today still opens. Like Jump on this now, they have no part in
  `parts`. This file never changes for a new kind of item.
- No database connection is held while HubSpot answers. Log lines hold counts and states only.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Final, Literal

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import note_store, store
from apps.companies.assistant_schemas import (
    DealReason,
    TasksState,
    Today,
    TodayCalls,
    TodayCompany,
    TodayContext,
    TodayContextDeal,
    TodayDeal,
    TodayDealStep,
    TodayFirstCall,
    TodayFirstCalls,
    TodayMeeting,
    TodayMeetingAhead,
    TodayMove,
    TodayNextMeeting,
    TodayPart,
    TodayPreRead,
    TodayTask,
)
from apps.companies.deals import not_now
from apps.companies.deals import service as deals_service
from apps.companies.deals.visibility import DealAccess
from apps.companies.first_calls import picks_today
from apps.companies.meeting_store import (
    Entry,
    MeetingSource,
    cancelled,
    client_meetings,
    clock_words,
    company_names,
    forms_of,
    my_owner,
    typed_meetings,
)
from apps.companies.notes import MELBOURNE
from apps.companies.tables import MeetingForm
from apps.companies.today_store import PeopleNames, people_names, sent_to_me
from apps.companies.today_tiles import (
    RESULTS_TICK,
    Viewer,
    attendees_of,
    context_of,
    deal_context,
    meeting_people,
    my_week,
    on_its_own,
    pre_read_state,
    since_yesterday,
)
from core import demo, today_items
from core.api.access import can_feature
from core.apps import AppSpec
from core.auth import users
from core.auth.features import is_viewer
from core.auth.models import User
from core.auth.sessions import AuthContext
from core.company_leads import CompanyLeads
from core.config import Settings
from core.coresignal.changes import moves_for_person
from core.coresignal.moves import MOVE_DAYS
from core.hubspot.client import HubSpotError, HubSpotMissingScope, HubSpotUnavailable
from core.hubspot.connection import hubspot_set_up, open_hubspot
from core.hubspot.owners import hubspot_user
from core.hubspot.tasks import OpenTask, TaskRead, done_count, open_tasks

log = logging.getLogger(__name__)

KEEP_FOR: Final = timedelta(minutes=5)  # a read is kept this long a person (choice 7, TBC)
READ_EVERY: Final = timedelta(minutes=1)  # HubSpot is asked at most this often a person
CHANGES_HOLD: Final = timedelta(minutes=2)  # a change made here is laid over reads this long
READ_SECONDS: Final = 10.0  # the longest wait for HubSpot's tasks (TBC)
SOON_DAYS: Final = 7  # tasks due in the next 7 days show, folded (choice 6)
DEALS_CAP: Final = 50
DEAL_STEPS_CAP: Final = 10  # my deals with a check to act on, red first (choice 37)
DEALS_FEATURE: Final = "companies.deals"
# The checks whose one action is a call to make: Make it a task makes a call task for them.
CALL_CHECKS: Final = frozenset({"no_contact", "senior_not_contacted"})
PRE_READS_CAP: Final = 20  # the most pre-reads sent to me that Today lists
MOVES_CAP: Final = 10  # the most "Jump on this now" lines (PLAN-V30 T2-3)
NEXT_DAYS: Final = 14  # how far ahead my next meeting is looked for (PLAN-V41 choice 8)
# How far ahead my meetings are read: from now, 15 days hold all of the 14th day (Melbourne).
MEETING_DAYS_READ: Final = NEXT_DAYS + 1
BEFORE_CAP: Final = 200  # the most tasks a person's copy remembers as they were before
MONTHS: Final = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

# --- The words (PLAN-V22 "Words for when things go wrong") ---------------------------------------

NO_LINK: Final = "Today needs your account linked to HubSpot. Ask {asker} to link it."
NO_ACCOUNT: Final = "Nobody is signed in, so there are no tasks of your own to show."
CANT_READ: Final = "We can't read your HubSpot tasks yet. Your meetings and calls still show."
NOT_CONNECTED: Final = (
    "HubSpot isn't connected yet, so your tasks can't show. Your meetings and calls still show."
)
FROM_EARLIER: Final = (
    "HubSpot didn't answer, so these tasks are from {time}. Try again in a minute."
)
NO_CLIENT: Final = "HubSpot isn't connected"  # a read with no client: it counts as failed
PLATFORM_ADMIN: Final = "the Platform admin"

ReadProblem = Literal["no_access", "failed"]
type TaskReader = Callable[[], Awaitable[TaskRead]]


# --- Each person's tasks, kept for 5 minutes --------------------------------------------------


@dataclass
class _Entry:
    """One person's tasks: the last good read, the last try, how it ended, the changes made here
    (task id -> the task as it is now, or None once done, and when), and each changed task as it
    was before its change (so a reopen keeps its company)."""

    read: TaskRead | None = None
    read_at: datetime | None = None
    tried_at: datetime | None = None
    problem: ReadProblem | None = None
    changes: dict[str, tuple[OpenTask | None, datetime]] = field(default_factory=dict)
    before: dict[str, OpenTask] = field(default_factory=dict)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


@dataclass(frozen=True)
class KeptTasks:
    """What Today shows of one person's tasks, and from when."""

    state: TasksState
    tasks: tuple[OpenTask, ...] = ()
    more: int = 0
    read_at: datetime | None = None
    from_earlier: bool = False  # the last read failed, so these are from an earlier one


def _with_change(read: TaskRead, task_id: str, task: OpenTask | None) -> TaskRead:
    tasks = [kept for kept in read.tasks if kept.id != task_id]
    if task is not None:
        tasks.append(task)
    tasks.sort(key=lambda kept: kept.due_at, reverse=True)
    return replace(read, tasks=tuple(tasks))


class TaskCopy:
    """Each person's open tasks as last read from HubSpot, by their HubSpot owner id, with the
    changes made here since. It lives on `app.state.today_tasks`; a test puts its own."""

    def __init__(self) -> None:
        self._entries: dict[str, _Entry] = {}

    def _entry(self, owner: str) -> _Entry:
        return self._entries.setdefault(owner, _Entry())

    async def tasks(self, owner: str, *, now: datetime, fresh: bool, read: TaskReader) -> KeptTasks:
        """The person's tasks: kept, or read now when the copy is 5 minutes old (or Sync asks),
        but never twice in a minute. Two asks at once make one read."""
        entry = self._entry(owner)
        async with entry.lock:
            if self._due(entry, now, fresh):
                problem: ReadProblem | None = None
                found: TaskRead | None = None
                try:
                    found = await read()
                except HubSpotMissingScope:
                    problem = "no_access"
                except (HubSpotError, TimeoutError) as error:
                    log.warning("today_tasks_failed", extra={"error": type(error).__name__})
                    problem = "failed"
                except Exception as error:  # a fault here never stops the rest of Today
                    log.warning("today_tasks_fault", extra={"error": type(error).__name__})
                    problem = "failed"
                entry.tried_at, entry.problem = now, problem
                if found is not None:
                    entry.read, entry.read_at = self._laid_over(entry, found, now), now
            return self._shown(entry)

    def change(self, owner: str, task_id: str, task: OpenTask | None, now: datetime) -> None:
        """A change made here (T1-4): `task` as it is now, or None once it is done. The kept copy
        changes at once, and the reads of the next 2 minutes get it too."""
        entry = self._entry(owner)
        known = self.kept(owner, task_id)
        if known is not None:
            entry.before.pop(task_id, None)
            entry.before[task_id] = known
            while len(entry.before) > BEFORE_CAP:  # the oldest go first
                del entry.before[next(iter(entry.before))]
        self._prune(entry, now)
        entry.changes[task_id] = (task, now)
        if entry.read is not None:
            entry.read = _with_change(entry.read, task_id, task)

    def held(self, owner: str) -> tuple[OpenTask, ...]:
        """The person's tasks as Today read them last, with the changes made here, or none. It
        never reads HubSpot (the mic's hint list, PLAN-V23 T1-1)."""
        entry = self._entries.get(owner)
        if entry is None or entry.read is None:
            return ()
        return entry.read.tasks

    def kept(self, owner: str, task_id: str) -> OpenTask | None:
        """A task as the copy has it now, else as a change made here left it, else as it was
        before its last change here (a task ticked done). None when it was never kept."""
        entry = self._entries.get(owner)
        if entry is None:
            return None
        found = entry.read.tasks if entry.read is not None else ()
        kept = next((task for task in found if task.id == task_id), None)
        changed = entry.changes.get(task_id)
        if kept is None and changed is not None:
            kept = changed[0]
        return kept or entry.before.get(task_id)

    @staticmethod
    def _due(entry: _Entry, now: datetime, fresh: bool) -> bool:
        if entry.tried_at is not None and now - entry.tried_at < READ_EVERY:
            return False
        if fresh or entry.read_at is None:
            return True
        return now - entry.read_at >= KEEP_FOR

    @staticmethod
    def _laid_over(entry: _Entry, found: TaskRead, now: datetime) -> TaskRead:
        """A fresh read, with the changes of the last 2 minutes that HubSpot's search may not
        show yet: a task done here is left out, and one added or opened again here is added when
        the read doesn't have it (when it does, HubSpot's own record wins). A task moved here
        (PLAN-V33 T3-3) keeps its new due time while the read still has the old one."""
        TaskCopy._prune(entry, now)
        read_due = {task.id: task.due_at for task in found.tasks}
        for task_id, (task, _) in entry.changes.items():
            if task is None or read_due.get(task_id) != task.due_at:
                found = _with_change(found, task_id, task)
        return found

    @staticmethod
    def _prune(entry: _Entry, now: datetime) -> None:
        """Forgets the changes made here over 2 minutes ago: HubSpot's search shows them now."""
        for task_id, (_, at) in list(entry.changes.items()):
            if now - at >= CHANGES_HOLD:
                del entry.changes[task_id]

    @staticmethod
    def _shown(entry: _Entry) -> KeptTasks:
        if entry.problem == "no_access":
            return KeptTasks(state="no_access")
        if entry.read is None:
            return KeptTasks(state="failed")
        return KeptTasks(
            state="ok",
            tasks=entry.read.tasks,
            more=entry.read.more,
            read_at=entry.read_at,
            from_earlier=entry.problem == "failed",
        )


# --- Tasks done today, for My week (PLAN-V33 T4-1) -----------------------------------------------


@dataclass(frozen=True)
class DoneCount:
    """How many tasks a person ticked done on a day (Melbourne), as HubSpot counted them after
    the read of their tasks made at `read_at`. None: HubSpot didn't count them."""

    day: date
    read_at: datetime | None
    count: int | None


class DoneToday:
    """Each person's tasks done today, by their HubSpot owner id, for My week. HubSpot counts them
    with each good read of the person's tasks (`tasks_done_today`), so it is asked no more often
    than for the tasks: at most once a minute a person. A count from another day is never shown.
    It lives on `app.state.today_done`; a test puts its own."""

    def __init__(self) -> None:
        self._counts: dict[str, DoneCount] = {}

    def get(self, owner: str) -> DoneCount | None:
        return self._counts.get(owner)

    def put(self, owner: str, count: DoneCount) -> None:
        self._counts[owner] = count


# --- Today ---------------------------------------------------------------------------------------


def no_hubspot_user(auth: AuthContext | None) -> bool:
    """The signed-in account is marked "No HubSpot user" (PLAN-V23 T3-1)."""
    return auth is not None and hubspot_user(auth.user) == "none"


def parts_of(auth: AuthContext | None, settings: Settings) -> list[TodayPart]:
    meetings = settings.meeting_forms_enabled and can_feature(auth, "companies.meetings")
    calls = settings.call_notes_enabled and can_feature(auth, "companies.call_logs")
    parts: list[TodayPart] = []
    if no_hubspot_user(auth):
        # Tasks, meetings and deals go by HubSpot user (PLAN-V23 choice 16).
        parts += ["pre_reads"] if meetings else []
        parts += ["calls"] if calls else []
        return parts
    parts.append("tasks")
    parts += ["meetings", "pre_reads"] if meetings else []
    parts += ["calls"] if calls else []
    parts.append("deals")
    return parts


def day_of(moment: datetime) -> date:
    return moment.astimezone(MELBOURNE).date()


def window_end(today: date) -> datetime:
    """Tasks due before this show: the end of the 7th day after today, Melbourne time."""
    return datetime.combine(today + timedelta(days=SOON_DAYS + 1), time(0), tzinfo=MELBOURNE)


def day_words(day: date, today: date) -> str:
    """Like "12 Nov", or "12 Nov 2025" in another year."""
    words = f"{day.day} {MONTHS[day.month - 1]}"
    return words if day.year == today.year else f"{words} {day.year}"


def why_of(deal: store.DealToNudge, today: date, quiet_days: int) -> tuple[str, list[DealReason]]:
    """Why a deal needs a nudge, in words and as reasons."""
    words: list[str] = []
    reasons: list[DealReason] = []
    if deal.close_date is not None and deal.close_date < today:
        words.append(f"Close date passed, {day_words(deal.close_date, today)}")
        reasons.append("close_date_passed")
    if deal.last_contact is None:
        words.append("No contact on record")
        reasons.append("quiet")
    else:
        days = (today - deal.last_contact).days
        if days >= quiet_days:
            words.append(f"No contact for {days} {'day' if days == 1 else 'days'}")
            reasons.append("quiet")
    return ". ".join(words), reasons


def task_out(task: OpenTask, names: dict[str, str], today: date) -> TodayTask:
    due = day_of(task.due_at)
    company = None
    if task.company_id is not None and task.company_id in names:
        company = TodayCompany(key=task.company_id, name=names[task.company_id])
    return TodayTask(
        id=task.id,
        subject=task.subject,
        kind=task.kind,
        priority=task.priority,
        due=due,
        due_at=task.due_at,
        overdue=due < today,
        group="overdue" if due < today else "today" if due == today else "soon",
        company=company,
        hubspot_url=task.url,
    )


def in_order(tasks: Iterable[TodayTask]) -> list[TodayTask]:
    """Overdue first, then today's, then the next 7 days', each soonest due first."""
    rank = {"overdue": 0, "today": 1, "soon": 2}
    return sorted(tasks, key=lambda task: (rank[task.group], task.due_at, task.id))


async def my_tasks(
    app: FastAPI,
    copy: TaskCopy,
    *,
    auth: AuthContext | None,
    me: str | None,
    now: datetime,
    fresh: bool,
) -> KeptTasks:
    """My open tasks, kept or read now. HubSpot isn't connected: off. No link: no_owner."""
    if not hubspot_set_up(app):
        return KeptTasks(state="off")
    if auth is None or me is None:
        return KeptTasks(state="no_owner")
    due_before = window_end(day_of(now))

    async def read() -> TaskRead:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                raise HubSpotUnavailable(NO_CLIENT, CANT_READ)
            return await open_tasks(hubspot, me, due_before=due_before)

    kept = await copy.tasks(me, now=now, fresh=fresh, read=read)
    shown = tuple(task for task in kept.tasks if task.due_at < due_before)
    return replace(kept, tasks=shown)


async def count_done(app: FastAPI, me: str, day: date) -> int | None:
    """One HubSpot search: how many of my tasks were done since 00:00 on `day`, Melbourne time
    (`done_count`). None when HubSpot doesn't answer in time or refuses: the field stays null."""
    since = datetime.combine(day, time(0), tzinfo=MELBOURNE)
    try:
        async with asyncio.timeout(READ_SECONDS), open_hubspot(app) as hubspot:
            if hubspot is None:
                return None
            return await done_count(hubspot, me, since=since)
    except (HubSpotError, TimeoutError) as error:  # HubSpotMissingScope is a HubSpotError
        log.warning("today_done_failed", extra={"error": type(error).__name__})
    except Exception as error:  # a fault here never stops the rest of Today
        log.warning("today_done_fault", extra={"error": type(error).__name__})
    return None


async def tasks_done_today(
    app: FastAPI, done: DoneToday, *, me: str, kept: KeptTasks, now: datetime
) -> int | None:
    """My tasks done today, for My week (PLAN-V33 T4-1): counted once for each good read of my
    tasks from HubSpot, and again on a new day; else as counted then. None while my tasks can't
    be read (HubSpot not connected, refusing or not answering: no use asking), or when the count
    failed."""
    if kept.state != "ok" or kept.from_earlier:
        return None
    today = day_of(now)
    known = done.get(me)
    if known is None or known.day != today or known.read_at != kept.read_at:
        count = await count_done(app, me, today)
        known = DoneCount(day=today, read_at=kept.read_at, count=count)
        done.put(me, known)
    return known.count


@dataclass(frozen=True)
class MyMeetings:
    """What Today shows of my meetings: today's and tomorrow's, and my next one after today."""

    shown: list[TodayMeeting] = field(default_factory=list)
    next: TodayNextMeeting | None = None


def soonest_first(entry: Entry) -> tuple[datetime, str]:
    return entry.meeting.starts_at, entry.meeting.id


def next_after(entries: Iterable[Entry], today: date) -> Entry | None:
    """The first meeting after today, up to `NEXT_DAYS` days ahead, tomorrow's included
    (Melbourne days; PLAN-V41 choice 8). None: none in that time."""
    last = today + timedelta(days=NEXT_DAYS)
    ahead = (entry for entry in entries if today < day_of(entry.meeting.starts_at) <= last)
    return min(ahead, key=soonest_first, default=None)


def next_meeting_of(entries: Iterable[Entry], today: date, *, known: bool) -> TodayNextMeeting:
    """My next meeting as Today sends it. Not `known` (which meetings are mine can't be told): it
    says only that, whatever I typed in, as a sooner one could be missing."""
    if not known:
        return TodayNextMeeting(state="not_known", meeting=None)
    entry = next_after(entries, today)
    if entry is None:
        return TodayNextMeeting(state="none", meeting=None)
    return TodayNextMeeting(
        state="found",
        meeting=TodayMeetingAhead(
            title=entry.meeting.title,
            starts_at=entry.meeting.starts_at,
            company=TodayCompany(key=entry.meeting.company_id or "", name=entry.company_name),
        ),
    )


async def my_meetings(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    me: str | None,
    source: MeetingSource,
    now: datetime,
) -> MyMeetings:
    """My meetings today and tomorrow (Melbourne), soonest first, and my next one after today
    (PLAN-V41 T1-4): from our copy of HubSpot's (with a client company, not cancelled), and my
    own typed-in pre-reads, in one read `MEETING_DAYS_READ` days ahead. Each of today's and
    tomorrow's says who is coming (one read of their names) and where its pre-read is (PLAN-V33
    T4-1)."""
    today = day_of(now)
    tomorrow = today + timedelta(days=1)
    known = (await source.status(session)).state == "ready" and (auth is None or me is not None)
    entries: list[Entry] = []
    if known:
        read = [
            *await source.past(session, owner_id=me, days=1),
            *await source.upcoming(session, owner_id=me, days=MEETING_DAYS_READ),
        ]
        picked = [m for m in read if not cancelled(m) and day_of(m.starts_at) >= today]
        entries += [
            Entry(meeting, name) for meeting, name in await client_meetings(session, picked)
        ]
    for upcoming in (False, True):
        typed = await typed_meetings(
            session, auth, upcoming=upcoming, now=now, days=MEETING_DAYS_READ
        )
        entries += [entry for entry in typed if day_of(entry.meeting.starts_at) >= today]
    shown = sorted(
        (entry for entry in entries if day_of(entry.meeting.starts_at) <= tomorrow),
        key=soonest_first,
    )
    forms = await forms_of(session, [entry.meeting.id for entry in shown if entry.meeting.id])
    owners, contacts = meeting_people([entry.meeting for entry in shown])
    names = await on_its_own(
        session, "attendees", lambda: people_names(session, owners, contacts), PeopleNames()
    )
    meetings: list[TodayMeeting] = []
    for entry in shown:
        meeting, form = entry.meeting, entry.typed or forms.get(entry.meeting.id)
        meetings.append(
            TodayMeeting(
                id=meeting.id or None,
                title=meeting.title,
                starts_at=meeting.starts_at,
                ends_at=meeting.ends_at,
                day="today" if day_of(meeting.starts_at) == today else "tomorrow",
                company=TodayCompany(key=meeting.company_id or "", name=entry.company_name),
                form=form,
                hubspot_url=meeting.hubspot_url,
                attendees=attendees_of(meeting, me, names),
                pre_read=pre_read_state(form),
            )
        )
    return MyMeetings(shown=meetings, next=next_meeting_of(entries, today, known=known))


async def my_pre_reads(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    me: str | None,
    now: datetime,
    leads: Sequence[CompanyLeads] = (),
) -> list[TodayPreRead]:
    """The pre-reads sent to me, for meetings from today on (Melbourne), soonest first, at most
    20 (PLAN-V23 T2-3): by my HubSpot user, and by my own address. An older pre-read kept its
    address under `email` (see `FormRecipient`), so that is looked at too. One on a Lead Finder
    lead only when I may see the lead (`leads`: the projects whose companies I may see), as its
    page (`meeting_form.read_form`) does. None with sign-in off."""
    if auth is None:
        return []
    start = datetime.combine(day_of(now), time(0), tzinfo=MELBOURNE)
    where = [
        MeetingForm.status == "sent",
        MeetingForm.starts_at >= start,
        sent_to_me(auth.user.email, me),  # kept in lower case, as each pre-read's addresses are
    ]
    if not leads:  # no project's companies to see: no pre-read on a lead
        where.append(MeetingForm.company_key.not_like("lead:%"))
    rows = await session.execute(
        select(MeetingForm, User.name)
        .outerjoin(User, User.id == MeetingForm.sent_by)
        .where(*where)
        .order_by(MeetingForm.starts_at, MeetingForm.id)
        .limit(PRE_READS_CAP)
    )
    found: list[TodayPreRead] = []
    for form, sent_by in rows.all():
        key = form.company_key
        if key.startswith("lead:") and await note_store.company_named(session, key, leads) is None:
            continue  # a lead I may not see: its page would answer "not found"
        found.append(
            TodayPreRead(
                form_id=form.id,
                title=form.title,
                starts_at=form.starts_at,
                company=TodayCompany(key=key, name=form.company_name),
                sent_by=sent_by,
            )
        )
    return found


async def my_deals(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    me: str | None,
    settings: Settings,
    now: datetime,
) -> tuple[list[TodayDeal], int]:
    """My open deals that need a nudge, and how many more there are. No link: none."""
    if auth is not None and me is None:
        return [], 0
    today = day_of(now)
    quiet_days = settings.today_quiet_days
    rows, total = await store.deals_to_nudge(
        session, me, on=today, quiet_days=quiet_days, limit=DEALS_CAP
    )
    deals: list[TodayDeal] = []
    for row in rows:
        why, reasons = why_of(row, today, quiet_days)
        deals.append(
            TodayDeal(
                id=row.deal_id,
                name=row.name,
                company=TodayCompany(key=row.company_key, name=row.company_name),
                stage=row.stage,
                close_date=row.close_date,
                last_contact=row.last_contact,
                why=why,
                reasons=reasons,
                hubspot_url=row.hubspot_url,
                amount_aud=row.amount_aud,
                context=own_context(
                    row.deal_id, row.name, row.stage, row.amount_aud, row.last_contact
                ),
            )
        )
    return deals, max(0, total - len(rows))


def own_context(
    deal_id: str,
    name: str,
    stage: str | None,
    amount_aud: Decimal | None,
    last_contact: date | None,
) -> TodayContext:
    """A deal's own context (PLAN-V33 T4-1): the deal itself, with its own last contact. Its
    company's newest call is added once every item's context is read (`with_contexts`)."""
    return TodayContext(
        last_contact=last_contact,
        last_call=None,
        deal=TodayContextDeal(id=deal_id, name=name, stage=stage, amount_aud=amount_aud),
    )


def may_see_deal_steps(auth: AuthContext | None) -> bool:
    """The Deals tick, never a Viewer (PLAN-V29 choice 37). With sign-in off, anyone."""
    return can_feature(auth, DEALS_FEATURE) and not (auth is not None and is_viewer(auth.user.role))


async def my_deal_steps(
    session: AsyncSession, auth: AuthContext | None, *, settings: Settings, now: datetime
) -> list[TodayDealStep]:
    """My active deals with a check to act on, each with its top check and one suggested action:
    the Deals tab's own list (its rule for active, choice 30, and its order, red first), without
    the ones I said Not now to, at most 10. None without the Deals tick, or for a Viewer.

    A deal counts when any check flags it. Since PLAN-V40 that includes a deal only the
    engagement checks flag: they don't count toward the rating, so it is green, and its step,
    like "Book a meeting with the decision maker", still reaches Today."""
    if not may_see_deal_steps(auth):
        return []
    listed = await deals_service.ordered(
        session, DealAccess.of(auth), owner="me", rating=None, q=None, settings=settings, now=now
    )
    hidden = await not_now.hidden_now(session, auth, now)
    steps: list[TodayDealStep] = []
    for item in listed.rows:
        row, top = item.row, item.row.top_flag
        if top is None or row.deal_id in hidden:
            continue
        steps.append(
            TodayDealStep(
                id=row.deal_id,
                name=row.name,
                company=TodayCompany(key=row.company_key, name=row.company_name),
                stage=row.stage,
                rating=row.rating,
                flags=row.flags,
                check=top.id,
                words=top.words,
                action=top.action or top.words,
                task_kind="call" if top.id in CALL_CHECKS else "todo",
                hubspot_url=row.hubspot_url,
                amount_aud=row.amount_aud,
                context=own_context(
                    row.deal_id, row.name, row.stage, row.amount_aud, row.last_contact
                ),
            )
        )
        if len(steps) == DEAL_STEPS_CAP:
            break
    return steps


async def my_moves(
    session: AsyncSession,
    auth: AuthContext | None,
    *,
    me: str | None,
    leads: Sequence[CompanyLeads],
    now: datetime,
) -> list[TodayMove]:
    """Jump on this now (PLAN-V30 T2-3): one line for each big move Core Signal saw in the last
    31 days at my HubSpot companies and, with a project's tick, at its companies that aren't in
    HubSpot. With sign-in off, every HubSpot company's. Free."""
    found = await moves_for_person(
        session,
        owner_id=me,
        apps=[hook.app for hook in leads],
        since=now - timedelta(days=MOVE_DAYS),
        everyone=auth is None,
        limit=MOVES_CAP,
    )
    names = await company_names(session, (item.hubspot_id for item in found))
    lines: list[TodayMove] = []
    for item in found:
        name = names.get(item.hubspot_id or "") or item.name or item.domain or "A company"
        for move in item.moves:
            lines.append(
                TodayMove(
                    id=item.id,
                    name=name,
                    hubspot_id=item.hubspot_id,
                    link=None if item.hubspot_id else item.link,
                    kind=move.kind,
                    words=move.words,
                    on=move.on,
                    found_at=item.found_at,
                )
            )
    return lines[:MOVES_CAP]


async def my_first_calls(
    session: AsyncSession, auth: AuthContext | None, now: datetime
) -> TodayFirstCalls | None:
    """My three first calls today (PLAN-V35 T5-3), from the row the morning job saved. One read
    of our own table: no Claude request, no HubSpot request. None when none were picked for me."""
    if auth is None:
        return None
    found = await picks_today(session, auth.user.id, now)
    if found is None:
        return None
    return TodayFirstCalls(
        day=found.day,
        picks=[
            TodayFirstCall(
                company=TodayCompany(key=pick.key, name=pick.name),
                why_now=pick.why_now,
                first_line=pick.first_line,
                reasons=list(pick.reasons),
                kinds=list(pick.kinds),
                ai_written=pick.ai_written,
            )
            for pick in found.picks
        ],
        ai_written=found.ai_written,
        note=found.note,
        tasks_note=found.tasks_note,
        made_at=found.made_at,
    )


@dataclass(frozen=True)
class Listed:
    """Today's items that carry a context (PLAN-V33 T4-1)."""

    tasks: list[TodayTask]
    meetings: list[TodayMeeting]
    pre_reads: list[TodayPreRead]
    deals: list[TodayDeal]
    deal_steps: list[TodayDealStep]
    moves: list[TodayMove]


async def with_contexts(session: AsyncSession, me: str | None, listed: Listed) -> Listed:
    """Every item with its company's context, from one read however many items there are
    (PLAN-V33 T4-1, `store.today_context`). When the read fails, each item keeps what it had:
    none, or a deal's own (without its company's newest call)."""
    keys = [
        *(task.company.key for task in listed.tasks if task.company is not None),
        *(meeting.company.key for meeting in listed.meetings),
        *(form.company.key for form in listed.pre_reads),
        *(deal.company.key for deal in listed.deals),
        *(step.company.key for step in listed.deal_steps),
        *(move.hubspot_id for move in listed.moves if move.hubspot_id),
    ]
    nothing: dict[str, store.CompanyContext] = {}
    found = await on_its_own(
        session, "context", lambda: store.today_context(session, keys, me), nothing
    )

    def of(key: str | None) -> dict[str, TodayContext | None]:
        return {"context": context_of(found.get(key)) if key else None}

    return Listed(
        tasks=[
            task.model_copy(update=of(task.company.key if task.company else None))
            for task in listed.tasks
        ],
        meetings=[
            meeting.model_copy(update=of(meeting.company.key)) for meeting in listed.meetings
        ],
        pre_reads=[form.model_copy(update=of(form.company.key)) for form in listed.pre_reads],
        deals=[
            deal.model_copy(
                update={"context": deal_context(deal.context, found.get(deal.company.key))}
            )
            for deal in listed.deals
        ],
        deal_steps=[
            step.model_copy(
                update={"context": deal_context(step.context, found.get(step.company.key))}
            )
            for step in listed.deal_steps
        ],
        moves=[move.model_copy(update=of(move.hubspot_id)) for move in listed.moves],
    )


async def tasks_sentence(
    session: AsyncSession, kept: KeptTasks, auth: AuthContext | None, now: datetime
) -> str | None:
    """The tasks' plain words when they can't show, or show from an earlier read. None for
    someone with no HubSpot user: they have no HubSpot tasks, and nothing to fix."""
    if kept.state == "none":
        return None
    if kept.state == "ok":
        if kept.from_earlier and kept.read_at is not None:
            return FROM_EARLIER.format(time=clock_words(kept.read_at, now))
        return None
    if kept.state == "off":
        return NOT_CONNECTED
    if kept.state == "no_owner":
        if auth is None:
            return NO_ACCOUNT
        return NO_LINK.format(asker=await users.platform_admin_name(session) or PLATFORM_ADMIN)
    return CANT_READ


async def build_today(
    session: AsyncSession,
    *,
    app: FastAPI,
    auth: AuthContext | None,
    settings: Settings,
    source: MeetingSource,
    copy: TaskCopy,
    done: DoneToday,
    now: datetime,
    fresh: bool,
    leads: Sequence[CompanyLeads] = (),
    specs: Sequence[AppSpec] = (),
    companies_shown: bool = True,
) -> Today:
    """Today, from our copy and HubSpot's tasks. The database is read first, and its connection
    let go, before HubSpot is asked. `leads`: the projects whose companies this person may see.
    `specs`: every loaded project, for the items each adds (PLAN-V35 T1-4). `companies_shown`:
    false while the demo site hides Companies, with Research and Deals (PLAN-V39 choice 11): then
    Today is as for someone with none of those ticks, with no link into them and no deal steps."""
    parts = parts_of(auth, settings)
    none = no_hubspot_user(auth)  # no HubSpot user: HubSpot isn't asked at all
    me = None if none else await my_owner(session, auth, source)
    viewer = Viewer(
        user_id=auth.user.id if auth is not None else None,
        address=auth.user.email if auth is not None else None,
        owner_id=me,
        results=can_feature(auth, RESULTS_TICK) and demo.shows(app, "lead_finder"),
        companies=companies_shown and can_feature(auth, "companies.companies"),
        deals=companies_shown and can_feature(auth, DEALS_FEATURE),
        pre_reads="pre_reads" in parts,
    )
    meetings = (
        await my_meetings(session, auth, me=me, source=source, now=now)
        if "meetings" in parts
        else MyMeetings()
    )
    pre_reads = (
        await my_pre_reads(session, auth, me=me, now=now, leads=leads)
        if "pre_reads" in parts
        else []
    )
    calls = TodayCalls(to_confirm=0, needs_look=0)
    if "calls" in parts:
        counted = await note_store.summary(session, auth, now)
        calls = TodayCalls(to_confirm=counted.to_confirm, needs_look=counted.needs_look)
    deals, deals_more = (
        ([], 0) if none else await my_deals(session, auth, me=me, settings=settings, now=now)
    )
    deal_steps = (
        []
        if none or "deals" not in parts or not companies_shown  # the Deals tab's own list
        else await my_deal_steps(session, auth, settings=settings, now=now)
    )
    # Jump on this now has no part of its own: everyone gets theirs (PLAN-V30 T2-3).
    moves = await my_moves(session, auth, me=me, leads=leads, now=now)
    since = await since_yesterday(session, viewer, everyone=auth is None, leads=leads, now=now)
    week = await on_its_own(
        session, "my_week", lambda: my_week(session, viewer, settings, now), None
    )
    # My first calls, as the morning job saved them (PLAN-V35 T5-3): never a Claude request here.
    first_calls = await on_its_own(
        session, "first_calls", lambda: my_first_calls(session, auth, now), None
    )
    # What the other projects add (PLAN-V35 T1-4): our own tables only, each project on its own.
    # The same read as `GET /api/v1/today/items`, for people who can't open Today.
    items = demo.shown_links(app, await today_items.for_person(session, specs, auth, now))
    if session.in_transaction():
        await session.rollback()  # it only read: no connection waits on HubSpot
    kept = (
        KeptTasks(state="none")
        if none
        else await my_tasks(app, copy, auth=auth, me=me, now=now, fresh=fresh)
    )
    if week is not None and me is not None:  # HubSpot's count, with no connection held
        tasks_done = await tasks_done_today(app, done, me=me, kept=kept, now=now)
        week = week.model_copy(update={"tasks_done_today": tasks_done})
    names = await company_names(session, (task.company_id for task in kept.tasks))
    today = day_of(now)
    tasks = in_order(task_out(task, names, today) for task in kept.tasks)
    listed = await with_contexts(
        session, me, Listed(tasks, meetings.shown, pre_reads, deals, deal_steps, moves)
    )
    sentence = await tasks_sentence(session, kept, auth, now)
    if session.in_transaction():
        await session.rollback()
    log.info(
        "today",
        extra={
            "tasks_state": kept.state,
            "tasks": len(tasks),
            "meetings": len(meetings.shown),
            "next_meeting": meetings.next.state if meetings.next is not None else None,
            "pre_reads": len(pre_reads),
            "deals": len(deals),
            "deal_steps": len(deal_steps),
            "moves": len(moves),
            "items": len(items),
            "first_calls": first_calls is not None,
            "since_yesterday": since is not None,
            "my_week": week is not None,
        },
    )
    return Today(
        parts=parts,
        tasks=listed.tasks,
        tasks_state=kept.state,
        tasks_sentence=sentence,
        tasks_more=kept.more,
        meetings=listed.meetings,
        next_meeting=meetings.next,
        pre_reads=listed.pre_reads,
        calls=calls,
        deals=listed.deals,
        deals_more=deals_more,
        deal_steps=listed.deal_steps,
        moves=listed.moves,
        since_yesterday=since,
        my_week=week,
        items=items,
        first_calls=first_calls,
        quiet_days=settings.today_quiet_days,
        checked_at=kept.read_at or now,
    )
