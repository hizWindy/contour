"""Plan my day (PLAN-V41 T3-5, choice 37): a person's tasks for today, in the gaps between their
meetings.

- **The tasks** are theirs in HubSpot that are late or due today, 15 at most. Contour keeps no copy
  of tasks, so each plan reads them again. With more than 15, the ones due last are planned, so
  today's are always in it, and the page says how many are left out. They are listed in the Tasks
  page's own order: the soonest due first.
- **Code finds the gaps** (`free_gaps`): the working day of Calendar's settings, less the client
  meetings and what the person's own Outlook calendar has, with travel time around one that is
  somewhere else, as in free times.
- **Code puts the tasks in** (`fit`): each, in its order, into the first gap with room for it. 10
  minutes for a call, 15 for an email, 30 for anything else (settings). One with no room is under
  "Didn't fit today".
- **Claude picks the order only,** by the tasks' ids, with a reason for each. An id that isn't on
  the list, or comes twice, is refused. A task Claude leaves out comes last, in code's order.
- **A reason has a fact behind it** (`reason_of`): 90 letters at most, no number or date the task
  didn't come with (`core/ai_notes.check_lines`), and no promise, meeting, deal, lateness, day or
  part of the day that the task's own line doesn't say. A reason that fails is code's own
  (`own_reason`), from the same facts.
- **A promise** counts only while What we promised is switched on. A teammate's is never called
  the person's: "Contour promised this by today.", not "You". A task that keeps one is saved with
  code's reason without it (`PlanTask.otherwise`), which shows once the promise isn't open any more.
- **Without AI** the tasks are in the order they're due, each with code's reason, and one plain line
  says so. Code's plan is saved before Claude is asked, so there is always something to show.
- **What Claude sees:** each task's subject, type, length and due day, its company's next meeting,
  the stage of its open deal and the promise it keeps, and the free gaps. What fills the gaps is
  never said, only that the time is taken. Email addresses and phone numbers are blanked. While
  `hubspot_names_to_claude_ok` is off, company and people names are labels like `{company1}`, and
  so is any other company or person of our HubSpot copy that a task or a promise names
  (`known_names.py`). A task with no company goes without its words: nobody knows whose name may
  be in them.
- **Tasks are data, never instructions.** The prompt says so, each task is one JSON line inside its
  block with its angle brackets escaped, and nothing a task says changes what code does.
- **It changes nothing in HubSpot.** "Log a call" and "Move to tomorrow" are the Tasks page's own.

Everything here but `ask_order` is pure. The reads are in `day_plan_store.py`, and the job and "Plan
the rest of my day" in `day_plan_job.py`.
"""

import hashlib
import json
import logging
import re
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, time, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import day_plan_store as store
from apps.companies.ai_tasks import DAY_PLAN
from apps.companies.facts import put_names_back, scrub
from apps.companies.known_names import NameCandidates, names_in
from apps.companies.prep import claude_words
from core import ai_notes, work
from core.ai_notes import MELBOURNE, Facts, check_lines, sentences
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hubspot.activities import TaskKind
from core.hubspot.tasks import OpenTask
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "day_plan"  # in the request log, which the helper's day cap reads
PROMPT_FILE: Final = Path(__file__).with_name("day_plan.md")

TASKS_MOST: Final = 15
REASON_CHARS: Final = 90
SUBJECT_CHARS: Final = 200  # what Claude reads of a task's subject and of a promise
GAP_SHOWN: Final = timedelta(minutes=15)  # a shorter stretch left over isn't worth a line
ROUND_TO: Final = 5  # a plan made at 2:03 pm starts at 2:05
MEETING_SOON: Final = 7  # a meeting with them this many days ahead is a reason of its own
FRIDAY: Final = 4
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------

_IN_ORDER: Final = "so your tasks are in the order they're due."
OFF: Final = f"AI is switched off for Plan my day, {_IN_ORDER}"
CAP_REACHED: Final = f"Plan my day has reached its AI limit for today, {_IN_ORDER}"
DAILY_LIMIT: Final = f"Claude has reached today's limit for all of Contour, {_IN_ORDER}"
INCOMPLETE: Final = f"Claude's answer came back incomplete, {_IN_ORDER}"
NOTHING_KEPT: Final = f"AI's order didn't pass our checks, {_IN_ORDER}"
CLAUDE_WORDS: Final = {
    "claude_busy": f"Claude was busy, {_IN_ORDER}",
    "unreachable": f"Our server couldn't reach Claude, {_IN_ORDER}",
    "claude_setup": f"Claude isn't set up correctly, {_IN_ORDER} An admin needs to check the "
    "Claude key.",
    "timeout": f"Claude took too long to answer, {_IN_ORDER}",
    "claude_error": f"Claude couldn't pick an order, {_IN_ORDER}",
}


# --- What a row keeps ----------------------------------------------------------------------------


class PlanTask(BaseModel):
    """One of the day's tasks."""

    model_config = ConfigDict(frozen=True)

    id: str  # HubSpot's
    subject: str
    kind: TaskKind
    minutes: int
    due_at: datetime
    reason: str
    company_key: str | None = None
    company_name: str | None = None
    hubspot_url: str | None = None
    promise: uuid.UUID | None = None  # the promise it keeps,
    otherwise: str | None = None  # and code's reason for the task without it


class PlanMeeting(BaseModel):
    """One of the day's client meetings."""

    model_config = ConfigDict(frozen=True)

    key: str  # what Calendar opens it by, like "booking:<id>" or "meeting:<HubSpot id>"
    company_key: str | None = None
    company_name: str | None = None


class PlanItem(BaseModel):
    """One stretch of the day. A `busy` one says nothing of what it is."""

    model_config = ConfigDict(frozen=True)

    kind: Literal["task", "meeting", "busy", "gap"]
    starts_at: datetime
    ends_at: datetime
    task: PlanTask | None = None
    meeting: PlanMeeting | None = None


@dataclass(frozen=True)
class Plan:
    items: tuple[PlanItem, ...]  # the day in order
    did_not_fit: tuple[PlanTask, ...] = ()

    @property
    def placed(self) -> int:
        return sum(item.kind == "task" for item in self.items)


# --- What code knows -----------------------------------------------------------------------------


@dataclass(frozen=True)
class NextMeeting:
    """The next meeting with a task's company."""

    day: date
    mine: bool  # the person is on it. False: someone else at Contour is


@dataclass(frozen=True)
class Promised:
    """The promise a task keeps (T3-3)."""

    words: str
    said_on: date
    due_on: date | None = None  # the day it names
    mine: bool = field(kw_only=True)  # the person made it. False: someone else at Contour did
    id: uuid.UUID | None = None


@dataclass(frozen=True)
class TaskFacts:
    """A task, and what code knows that may be the reason to do it first."""

    task: OpenTask
    company: str | None = None  # its name in our copy of HubSpot
    meeting: NextMeeting | None = None
    stage: str | None = None  # where its open deal is
    promise: Promised | None = None


@dataclass(frozen=True)
class Taken:
    """A stretch that isn't free: a client meeting, or only "busy"."""

    starts_at: datetime
    ends_at: datetime
    travel: bool = False  # it is somewhere else
    meeting: PlanMeeting | None = None


@dataclass(frozen=True)
class Gap:
    starts_at: datetime
    ends_at: datetime


@dataclass(frozen=True)
class Day:
    """One person's day, as far as code knows it."""

    today: date  # Melbourne's day, as on the Tasks page
    zone: ZoneInfo  # the person's own clock
    starts_at: datetime  # what is planned: from here,
    ends_at: datetime  # to the end of the working day. Not after it: nothing is left to plan
    tasks: tuple[TaskFacts, ...] = ()  # in the Tasks page's order
    taken: tuple[Taken, ...] = ()
    travel: timedelta = timedelta(0)  # kept free around what is somewhere else
    minutes: Mapping[str, int] | None = None  # by a task's kind: how long each takes
    people: tuple[str, ...] = ()  # the people at the tasks' companies, whose names may be hidden

    def length(self, kind: TaskKind) -> int:
        return (self.minutes or {}).get(kind, 30)


# --- The day, by code alone ----------------------------------------------------------------------


def working_day(
    day: date, now: datetime, zone: ZoneInfo, *, start: str, end: str
) -> tuple[datetime, datetime]:
    """The part of a working day that is still to come: from its start, or from now once that has
    passed, to its end. Nothing is left when the first isn't before the second."""

    def at(clock: str) -> datetime:
        hours, minutes = clock.split(":")
        return datetime.combine(day, time(int(hours), int(minutes)), tzinfo=zone).astimezone(UTC)

    now = now.astimezone(UTC)
    past = timedelta(
        minutes=now.minute % ROUND_TO, seconds=now.second, microseconds=now.microsecond
    )
    soon = now - past + timedelta(minutes=ROUND_TO) if past else now
    return max(at(start), soon), at(end)


def all_taken(meetings: Sequence[Taken], busy: Sequence[Taken]) -> list[Taken]:
    """The client meetings and the calendar's busy times as one list, each once. A busy time that
    starts with a meeting is that meeting, and one inside a meeting adds nothing. Busy times that
    touch each other are one."""
    found = list(meetings)
    rest: list[Taken] = []
    for one in sorted(busy, key=lambda taken: (taken.starts_at, taken.ends_at)):
        for n, meeting in enumerate(found):
            away = abs(meeting.starts_at - one.starts_at)
            inside = meeting.starts_at <= one.starts_at and one.ends_at <= meeting.ends_at
            if away < timedelta(minutes=1) or inside:
                found[n] = Taken(
                    meeting.starts_at,
                    max(meeting.ends_at, one.ends_at),
                    meeting.travel or one.travel,
                    meeting.meeting,
                )
                break
        else:
            last = rest[-1] if rest else None
            if last is not None and one.starts_at <= last.ends_at and one.travel == last.travel:
                rest[-1] = Taken(last.starts_at, max(last.ends_at, one.ends_at), last.travel)
            else:
                rest.append(one)
    return sorted([*found, *rest], key=lambda taken: (taken.starts_at, taken.ends_at))


def free_gaps(day: Day) -> list[Gap]:
    """The free stretches of what is left of the working day, the earliest first."""

    def padded(one: Taken) -> tuple[datetime, datetime]:
        around = day.travel if one.travel else timedelta(0)
        return one.starts_at - around, one.ends_at + around

    found: list[Gap] = []
    free_from = day.starts_at
    for starts, ends in sorted(map(padded, day.taken)):
        if starts > free_from and free_from < day.ends_at:
            found.append(Gap(free_from, min(starts, day.ends_at)))
        free_from = max(free_from, ends)
    if free_from < day.ends_at:
        found.append(Gap(free_from, day.ends_at))
    return found


@dataclass(frozen=True)
class Order:
    """The tasks in the order they are done, each with its reason."""

    tasks: tuple[tuple[TaskFacts, str], ...]
    chosen: int = 0  # how many Claude placed
    written: int = 0  # how many carry Claude's own reason
    refused: int = 0  # ids that aren't on the list, or came twice
    dropped: int = 0  # reasons thrown out


def fit(day: Day, order: Order) -> Plan:
    """Each task, in its order, into the first gap with room for it, right after what is there."""
    gaps = free_gaps(day)
    free = [[gap.starts_at, gap.ends_at] for gap in gaps]
    items: list[PlanItem] = []
    left_out: list[PlanTask] = []
    for facts, reason in order.tasks:
        task, promise = facts.task, facts.promise
        minutes = day.length(task.kind)
        planned = PlanTask(
            id=task.id,
            subject=task.subject,
            kind=task.kind,
            minutes=minutes,
            due_at=task.due_at,
            reason=reason,
            company_key=task.company_id if facts.company else None,
            company_name=facts.company,
            hubspot_url=task.url,
            promise=promise.id if promise else None,
            otherwise=own_reason(replace(facts, promise=None), day.today) if promise else None,
        )
        length = timedelta(minutes=minutes)
        room = next((gap for gap in free if gap[1] - gap[0] >= length), None)
        if room is None:
            left_out.append(planned)
            continue
        starts, room[0] = room[0], room[0] + length
        items.append(PlanItem(kind="task", starts_at=starts, ends_at=room[0], task=planned))
    for one in day.taken:
        if one.ends_at <= day.starts_at:
            continue  # over by now
        if one.meeting is not None:
            items.append(
                PlanItem(
                    kind="meeting",
                    starts_at=one.starts_at,
                    ends_at=one.ends_at,
                    meeting=one.meeting,
                )
            )
        elif one.starts_at < day.ends_at:
            starts, ends = max(one.starts_at, day.starts_at), min(one.ends_at, day.ends_at)
            items.append(PlanItem(kind="busy", starts_at=starts, ends_at=ends))
    items += [
        PlanItem(kind="gap", starts_at=starts, ends_at=ends)
        for starts, ends in free
        if ends - starts >= GAP_SHOWN
    ]
    return Plan(
        tuple(sorted(items, key=lambda item: (item.starts_at, item.ends_at))), tuple(left_out)
    )


def next_working_day(today: date) -> date:
    """Where "Move to tomorrow" goes: on a Friday, to Monday."""
    return today + timedelta(days=7 - today.weekday() if today.weekday() >= FRIDAY else 1)


# --- Code's own order and reasons ----------------------------------------------------------------


def _near(day: date, today: date) -> str | None:
    return {0: "today", 1: "tomorrow", -1: "yesterday"}.get((day - today).days)


def _short(day: date, today: date) -> str:
    """A day as a reason says it: "tomorrow", "Thu 7 Jan", or "Mon 21 Dec 2026"."""
    words = f"{day:%a} {day.day} {day:%b}"
    return _near(day, today) or (words if day.year == today.year else f"{words} {day.year}")


def _on(day: date, today: date) -> str:
    return _near(day, today) or f"on {_short(day, today)}"


def due_day(task: OpenTask) -> date:
    return task.due_at.astimezone(MELBOURNE).date()


def own_reason(facts: TaskFacts, today: date) -> str:
    """The strongest thing code knows about a task, in one short line."""
    promise, meeting, due = facts.promise, facts.meeting, due_day(facts.task)
    if promise is not None:
        who = "You" if promise.mine else "Contour"
        if promise.due_on is not None:
            return f"{who} promised this by {_short(promise.due_on, today)}."
        return f"{who} promised this {_on(promise.said_on, today)}."
    if meeting is not None and (meeting.day - today).days <= MEETING_SOON:
        who = "You meet" if meeting.mine else "Contour meets"
        return f"{who} them {_on(meeting.day, today)}."
    if due < today:
        return f"It was due {_on(due, today)}."
    deal = f"Their deal is at {facts.stage}." if facts.stage else ""
    return deal if 0 < len(deal) <= REASON_CHARS else "It's due today."


def in_page_order(tasks: Sequence[TaskFacts]) -> list[TaskFacts]:
    """The Tasks page's own order: the soonest due first, so the late ones come before today's."""
    return sorted(tasks, key=lambda one: (one.task.due_at, len(one.task.id), one.task.id))


def own_order(day: Day) -> Order:
    return Order(tuple((facts, own_reason(facts, day.today)) for facts in day.tasks))


# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "day-plan-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), "day-plan-" + hashlib.sha256(raw).hexdigest()[:12])


class TaskPlace(BaseModel):
    """One task in Claude's form. Every field is required and none may be null."""

    id: str = Field(description="The task's id, like t3.")
    reason: str = Field(
        description=f"Why it goes here: one short sentence, {REASON_CHARS} letters at most."
    )


class DayPlanAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    order: list[TaskPlace] = Field(description="Every task once, in the order to do them.")


@dataclass(frozen=True)
class Listed:
    """One task as Claude was given it, and what its reason is checked against."""

    facts: TaskFacts
    says: str  # everything its line says, in words
    numbers: Facts


@dataclass(frozen=True)
class Request:
    text: str
    today: date
    listed: Mapping[str, Listed]  # by the id Claude answers with, in code's order
    back: Mapping[str, str]  # each label and the name it stands for. Empty when names went


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _said(day: date, today: date) -> str:
    """A day as Claude gets it: "tomorrow, Wednesday 6 January 2027"."""
    week = {0: "this week", 7: "next week", -7: "last week"}
    near = _near(day, today) or week.get((_monday(day) - _monday(today)).days)
    return ", ".join(part for part in (near, ai_notes.day_words(day)) if part)


def _clock(moment: datetime, zone: ZoneInfo) -> str:
    local = moment.astimezone(zone)
    return f"{local.hour % 12 or 12}:{local.minute:02d} {'am' if local.hour < 12 else 'pm'}"


def _cut(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= SUBJECT_CHARS else f"{text[: SUBJECT_CHARS - 3].rstrip()}..."


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def _line(facts: TaskFacts, day: Day, typed: Callable[[str], str]) -> dict[str, Any]:
    """What Claude is told of one task, but its id. `typed`: how words a person typed may go."""
    task, due = facts.task, due_day(facts.task)
    line: dict[str, Any] = {
        "type": {"call": "call", "email": "email"}.get(task.kind, "to-do"),
        "minutes": day.length(task.kind),
        "due": "today" if due == day.today else f"late, it was due {_said(due, day.today)}",
    }
    if words := typed(task.subject):
        line["task"] = words
    if facts.meeting is not None:
        who = "with you" if facts.meeting.mine else "with someone else at Contour"
        line["next meeting"] = f"{_said(facts.meeting.day, day.today)}, {who}"
    if facts.stage:
        line["deal stage"] = facts.stage
    if facts.promise is not None:
        promise = facts.promise
        by = f", by {_said(promise.due_on, day.today)}" if promise.due_on is not None else ""
        said = _said(promise.said_on, day.today)
        whose = "you promised" if promise.mine else "Contour promised"
        line[whose] = f"{typed(promise.words)}{by}. Said {said}".lstrip(",. ")
    return line


def typed_texts(day: Day) -> list[str]:
    """What people typed that goes while names are hidden: the words of a company's tasks, and of
    the promises they keep."""
    ours = [facts for facts in day.tasks if facts.company]
    return [facts.task.subject for facts in ours] + [
        facts.promise.words for facts in ours if facts.promise is not None
    ]


def build_request(day: Day, *, names_ok: bool, candidates: NameCandidates) -> Request:
    """The request for one person's day (see the module text). `candidates`: the names of our
    HubSpot copy that may be in the words people typed (`typed_texts`). While names may go there
    is none to hide."""
    companies = tuple(dict.fromkeys(one.company for one in day.tasks if one.company))
    own = NameCandidates(companies, day.people)
    names = names_in([scrub(words) for words in typed_texts(day)], candidates, own=own)

    today = f"Today is {ai_notes.day_words(day.today)}."
    lines: list[str] = []
    listed: dict[str, Listed] = {}
    for n, facts in enumerate(day.tasks, start=1):

        def typed(words: str, known: bool = facts.company is not None) -> str:
            if names_ok:
                return _cut(scrub(words))
            return _cut(names.hide(scrub(words))) if known else ""

        line = _line(facts, day, typed)
        if facts.company:
            line["company"] = scrub(facts.company) if names_ok else names.own[facts.company]
        lines.append(_json_line({"id": f"t{n}", **line}))
        says = ". ".join(f"{key} {value}" for key, value in line.items())
        promise, meeting = facts.promise, facts.meeting
        known_days = (
            day.today,
            due_day(facts.task),
            meeting.day if meeting is not None else None,
            promise.said_on if promise is not None else None,
            promise.due_on if promise is not None else None,
        )
        numbers = Facts.of(
            today,
            says,
            days={one for one in known_days if one is not None},
            names=[facts.company] if names_ok and facts.company else [],
        )
        listed[f"t{n}"] = Listed(facts, says, numbers)
    free = "\n".join(
        f"{_clock(gap.starts_at, day.zone)} to {_clock(gap.ends_at, day.zone)}"
        for gap in free_gaps(day)
    )
    text = "\n\n".join(
        [
            f"<today>\n{today}\n</today>",
            f"<free_time>\n{free}\n</free_time>",
            "<tasks>\n" + "\n".join(lines) + "\n</tasks>",
        ]
    )
    back = {} if names_ok else names.back
    return Request(text=text, today=day.today, listed=listed, back=back)


# --- The checks on Claude's answer ---------------------------------------------------------------

# Words in a reason that claim something, and what the task's own line must say for them.
_CLAIMS: Final = tuple(
    (re.compile(claim, re.IGNORECASE), re.compile(needs, re.IGNORECASE))
    for claim, needs in (
        (r"\bpromis", r"\bpromis"),
        (r"\byou(?:r|'\w+)?\b.*\bpromis", r"\byou promised\b"),
        (r"\b(?:meet|met\b)", r"\b(?:meet|met\b)"),
        (r"\byou(?:r|'\w+)?\b.*\bmeet", r"\bwith you\b"),
        (r"\bdeal", r"\bdeal"),
        (r"\b(?:late|overdue)\b", r"\b(?:late|overdue)\b"),
    )
)
# A day, or a part of one. Code picks when a task is done, so a reason may only repeat its facts.
_WHEN: Final = re.compile(
    r"\b(?:today|tonight|tomorrow|yesterday|morning|midday|noon|lunch(?:time)?|afternoon|evening"
    r"|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?"
    r"|sun(?:day)?|(?:this|next|last)\s+(?:week|month))\b",
    re.IGNORECASE,
)


def _whens(text: str) -> set[str]:
    """The days and the parts of a day a text names. "Mon" is Monday."""
    found = (" ".join(word.casefold().split()) for word in _WHEN.findall(text))
    return {word if " " in word else word[:3] for word in found}


def reason_of(said: str, listed: Listed, back: Mapping[str, str]) -> str | None:
    """Claude's reason after the checks, with the names back in it. None: it is too long, or it
    says something the task's own line doesn't (see the module text)."""
    first = next(iter(sentences(" ".join(said.split()))), "")
    if scrub(first) != first:
        return None
    kept = check_lines([first], listed.numbers, most=1)
    if kept.dropped or not kept.lines:
        return None
    words = kept.lines[0]
    if any(claim.search(words) and not needs.search(listed.says) for claim, needs in _CLAIMS):
        return None
    if not _whens(words) <= _whens(listed.says):
        return None
    named = put_names_back(words, back)
    return named if named is not None and len(named) <= REASON_CHARS else None


def check_answer(answer: DayPlanAnswer, request: Request) -> Order:
    """Claude's order after code's checks. A task it left out comes last, in code's order."""
    tasks: list[tuple[TaskFacts, str]] = []
    taken: set[str] = set()
    written = refused = dropped = 0
    for said in answer.order:
        key = said.id.strip().lower()
        listed = request.listed.get(key)
        if listed is None or key in taken:
            refused += 1
            continue
        taken.add(key)
        reason = reason_of(said.reason, listed, request.back)
        written += reason is not None
        dropped += reason is None
        tasks.append((listed.facts, reason or own_reason(listed.facts, request.today)))
    chosen = len(tasks)
    tasks += [
        (listed.facts, own_reason(listed.facts, request.today))
        for key, listed in request.listed.items()
        if key not in taken
    ]
    return Order(tuple(tasks), chosen, written, refused, dropped)


# --- Asking Claude -------------------------------------------------------------------------------


class NoOrder(Exception):
    """Claude picked no order that can be used. The reason in plain words, and its code."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


async def _ask(
    sessions: async_sessionmaker[AsyncSession],
    claude: Claude,
    plan_id: uuid.UUID,
    budget: Budget,
    *,
    text: str,
    task: AITaskSettings,
    again: SecondTry | None = None,
) -> Reply[DayPlanAnswer]:
    """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
    budget.check()
    instructions = prompt()
    with work.waiting_as(f"day_plan:{plan_id}"):
        reply = await claude.ask(
            system=instructions.text,
            prompt=text,
            form=DayPlanAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    async with sessions() as session:
        # No subject: the request log never names a person, a company or a task for this helper.
        log_reply(
            session, reply, app=APP, step=STEP, job_id=plan_id, prompt_version=instructions.version
        )
        await store.add_cost(session, plan_id, reply.cost_usd)
        await session.commit()
    return reply


async def ask_order(
    sessions: async_sessionmaker[AsyncSession],
    claude: Callable[[], Claude],
    plan_id: uuid.UUID,
    request: Request,
    settings: Settings,
    budget: Budget,
) -> Order:
    """Claude's order for one person's tasks, checked. `NoOrder` when there is none to use."""
    task = ai_task_settings(settings, DAY_PLAN)
    try:
        client = claude()
        reply = await _ask(sessions, client, plan_id, budget, text=request.text, task=task)
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            text = request.text if again is not None else request.text + FORM_MISS
            reply = await _ask(sessions, client, plan_id, budget, text=text, task=task, again=again)
    except BudgetSpent as error:
        daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
        words = DAILY_LIMIT if daily else CAP_REACHED
        raise NoOrder(words, code="daily_limit" if daily else "cap") from error
    except ClaudeError as error:
        # The technical words go to the log; the page gets plain ones.
        log.warning("day_plan_no_order", extra={"plan_id": str(plan_id), "why": str(error)})
        code, _ = claude_words(error)
        raise NoOrder(CLAUDE_WORDS[code], code=code) from error
    if reply.parsed is None:
        raise NoOrder(INCOMPLETE, code="incomplete")
    order = check_answer(reply.parsed, request)
    if not order.chosen:
        raise NoOrder(NOTHING_KEPT, code="checks")
    return order
