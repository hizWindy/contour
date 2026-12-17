"""AI task 3, live (PLAN-V38 T4-2, choices 25 and 43): a spoken or typed note becomes the actions
and HubSpot changes it asks for, for the chair to confirm ("Add", "Add both", "Not now").

- **Saved first, as it was made.** The note is saved before AI reads it, with email addresses and
  phone numbers cut out. The browser's own key makes a note sent twice save once, and the second
  send gets the first one back: AI isn't asked again.
- **Only when asked, in the people lane.** AI reads a note when it is sent, inside the request,
  in the people lane (a person waits), behind the task's own switch and its cap for the day
  (`core/ai_notes.may_ask`). No database connection waits on Claude.
- **Switched off, or at a limit:** the note is kept as it is ("kept"), and the chair adds the
  action by hand. The meeting works the same.
- **What AI gives:** actions (what, the owner's label and the due day as said), changes to the
  deal's close date, amount, strategy date or rating (choice 12's named list: never the stage),
  a task moved or closed, and "Already open: ... So no new action.".
- **Code checks every part** before the chair sees it:
  - An owner is someone on the team that the note names: their whole name, or a first name no
    one else on the team has. Anything else is asked ("Who owns this?"), never guessed.
  - The due day is read by code from AI's words (`core/said_when.py`). No day said: by the next
    meeting, and the card says why. A weekend moves to the Monday.
  - The number check (`core/ai_notes.py`): an action's words, a day and a new value hold only
    numbers the note and the card gave. A made-up number throws the part out.
  - A field off the list, a value that isn't one, or the value the deal has already: thrown out.
  - Each part keeps its own key and state, so Add and Not now work on it later.
- **What Claude sees:** the note (as data, in JSON), the project's four values, the team's names
  and the project's open actions. Never the deal's or the company's name, an email address or a
  phone number. The request log keeps no words.
"""

import asyncio
import hashlib
import json
import logging
import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, cast

from pydantic import BaseModel, Field
from sqlalchemy import update

from apps.strategy_meeting import agreed_store, note_store
from apps.strategy_meeting.agreements import CHANGE_FIELDS, current_value
from apps.strategy_meeting.ai_tasks import TASKS
from apps.strategy_meeting.meeting_context import (
    APP,
    Ask,
    copy_of,
    get_open,
    next_meeting_after,
    people,
    team,
)
from apps.strategy_meeting.meeting_order import short_day
from apps.strategy_meeting.meeting_words import (
    DATE_FIELDS,
    FIELD_LABELS,
    TASK_CLOSE_LABEL,
    TASK_DUE_LABEL,
    shown,
)
from apps.strategy_meeting.schemas import (
    StrategyActionRefOut,
    StrategyAlreadyOpenOut,
    StrategyNoteIn,
    StrategyNoteOut,
    StrategyPersonOut,
    StrategyProposedActionOut,
    StrategyProposedChangeOut,
)
from apps.strategy_meeting.tables import Action, AgreedChange, Meeting, MeetingProject, Note
from core.ai_notes import (
    DAILY_LIMIT_WORDS,
    Facts,
    Gate,
    cents_words,
    check_text,
    day_words,
    may_ask,
    strip_contacts,
    tidy,
)
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.api.errors import Problem
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off, get_claude
from core.claude.daily import DailyLimitReached
from core.said_when import DATE_FORMS, NO_DATE, Unreadable, read_when, task_day
from core.searches.service import log_reply

log = logging.getLogger(__name__)

PROMPT_FILE: Final = Path(__file__).with_name("meeting_notes.md")
STEP: Final = "strategy_notes"
TASK: Final = next(task for task in TASKS if task.key == "strategy_notes")
NOTE_SECONDS: Final = 45.0  # the longest wait for AI to read one note (TBC, M1 measures it)
STOPPED_AFTER: Final = timedelta(minutes=2)  # a note still waiting then: its read stopped
MOST_ACTIONS: Final = 5
MOST_CHANGES: Final = 4
MOST_OPEN: Final = 4

OFF_WORDS: Final = "AI is off, so this note is kept as it is. Add any action by hand."
SLOW_WORDS: Final = (
    "AI took too long to read this note. It is kept as it is: add any action by hand."
)
FAILED_WORDS: Final = "AI couldn't read this note. It is kept as it is: add any action by hand."
STOPPED_WORDS: Final = (
    "AI didn't finish reading this note. It is kept as it is: add any action by hand."
)
NO_DAY_WORDS: Final = "No day was said, so it is due by the next meeting."
RETRY: Final = (
    "\n\nYour last answer didn't fit the form. Answer again with the form's fields only: empty "
    "lists when the note has nothing for them."
)


# --- Claude's form -----------------------------------------------------------------------------


class HeardAction(BaseModel):
    what: str = Field(description="What to do, in a few plain words, starting with a verb")
    owner: str = Field(
        description="The owner's label from the team list, like p2, only when the note names "
        "them. Else unsure"
    )
    owner_said: str = Field(description="The owner's name as the note says it, or empty")
    when: str = Field(description=f"The due day as the note says it, as one of: {DATE_FORMS}")
    replaces: str = Field(description="The open action this one replaces, like a1, or none")


class HeardChange(BaseModel):
    field: str = Field(description="close_date, amount, strategy_date or rating. Nothing else")
    said: str = Field(
        description="The new value in the note's own words: a day as one of the date forms, an "
        "amount as said, or a rating from 1 to 5"
    )


class HeardTaskChange(BaseModel):
    action: str = Field(description="The open action's label, like a1")
    kind: Literal["move", "close"]
    when: str = Field(description="A move's new due day as one of the date forms. Else unknown")


class NotesAnswer(BaseModel):
    """What one meeting note asks for (core.claude.forms)."""

    actions: list[HeardAction]
    changes: list[HeardChange]
    task_changes: list[HeardTaskChange]
    already_open: list[str] = Field(
        description="The labels of open actions that already cover something said, like a1"
    )


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


def read_prompt(path: Path, name: str) -> Prompt:
    """Instructions from their file. The version changes with every edit of the file."""
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"{name}-{digest}")


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once."""
    return read_prompt(PROMPT_FILE, "meeting-notes")


def ai_on(ask: Ask) -> bool:
    """Whether AI reads the notes now: the task's own switch."""
    return bool(ask.settings.ai_strategy_notes_enabled)


def claude_of(ask: Ask) -> Claude:
    """The app's own Claude when it has one (the fake backend's, a test's), else the shared one."""
    own = getattr(ask.app.state, "claude_provider", None) if ask.app is not None else None
    return cast(Claude, own()) if own is not None else get_claude()


def failed_words(error: BaseException) -> str:
    """Plain words for why AI didn't answer. The details go to the log only."""
    if isinstance(error, TimeoutError):
        return SLOW_WORDS
    if isinstance(error, DailyLimitReached):
        return DAILY_LIMIT_WORDS
    return FAILED_WORDS


async def ask_claude[T: BaseModel](
    ask: Ask,
    *,
    system: str,
    text: str,
    form: type[T],
    budget: Budget,
    task: AITaskSettings,
    again: SecondTry | None = None,
) -> Reply[T]:
    """One request for this task, inside its cap. The caller holds no database connection."""
    budget.check()
    reply = await claude_of(ask).ask(
        system=system,
        prompt=text,
        form=form,
        model=task.model,
        effort=again.effort if again is not None else task.effort,
        max_continues=0,  # no web tools, so no paused turn to resume
        max_tokens=again.max_tokens if again is not None else task.max_tokens,
        thinking=task.thinking,
    )
    budget.record(reply, 0)
    return reply


async def ask_twice[T: BaseModel](
    ask: Ask,
    *,
    system: str,
    text: str,
    form: type[T],
    budget: Budget,
    task: AITaskSettings,
    step: str,
    version: str,
    job_id: uuid.UUID | None,
    reminder: str = RETRY,
) -> Reply[T]:
    """A request, and one more when the answer didn't fit the form: a cut-off answer again at low
    effort, any other miss with a reminder. Each is in the request log, with no words."""
    reply = await ask_claude(ask, system=system, text=text, form=form, budget=budget, task=task)
    log_reply(ask.session, reply, app=APP, step=step, job_id=job_id, prompt_version=version)
    if reply.parsed is None:
        again = after_cut_off(reply)
        retry = text if again is not None else text + reminder
        reply = await ask_claude(
            ask, system=system, text=retry, form=form, budget=budget, task=task, again=again
        )
        log_reply(ask.session, reply, app=APP, step=step, job_id=job_id, prompt_version=version)
    return reply


# --- Saving a note -----------------------------------------------------------------------------


def blank_note() -> Problem:
    return Problem(
        422,
        "Nothing to save",
        "The note has no words left once email addresses and phone numbers are cut out.",
        code="meeting_note_blank",
    )


async def save(ask: Ask, meeting_id: uuid.UUID, body: StrategyNoteIn) -> Note:
    """Saves a note as it was made, then has AI read it when it may (see the module text). A note
    sent twice saves once, and AI reads it once."""
    meeting = await get_open(ask, meeting_id)
    copy = await copy_of(ask, meeting.id, body.project_id)
    text = _lines(body)
    if not text:
        raise blank_note()
    gate = await may_ask(ask.session, ask.settings, "strategy_notes", now=ask.now)
    words = None if gate.ok else (OFF_WORDS if gate.code == "off" else gate.words)
    note, is_new = await note_store.save_once(
        ask.session,
        meeting_id=meeting.id,
        client_key=body.client_key,
        body=text[:4000].strip(),
        project_id=copy.project_id if copy is not None else None,
        author_id=ask.user_id,
        ai_state="waiting" if gate.ok else "kept",
        ai_note=words,
        now=ask.now,
    )
    await ask.session.commit()  # saved before AI reads it, and no connection waits on Claude
    if is_new and gate.ok:
        await read(ask, meeting, note, copy, gate)
    found = await note_store.get(ask.session, meeting.id, note.id)
    if found is None:  # pragma: no cover - a note is never removed while its meeting is open
        raise LookupError("the note is gone")
    await ask.session.refresh(found)
    return found


def _lines(body: StrategyNoteIn) -> str:
    """A note of several lines, each tidied."""
    kept = (" ".join(strip_contacts(line).split()) for line in body.body.splitlines())
    return "\n".join(line for line in kept if line)


@dataclass(frozen=True)
class Context:
    """What AI is given for one note, and what code checks its answer against."""

    note_text: str
    today: date
    next_on: date
    copy: MeetingProject | None
    changes: Sequence[AgreedChange]
    team: Sequence[StrategyPersonOut]
    open_actions: Sequence[Action]
    owners: Mapping[uuid.UUID, str]  # an open action's owner's name, by account

    @property
    def team_labels(self) -> dict[str, StrategyPersonOut]:
        return {f"p{number}": person for number, person in enumerate(self.team, 1)}

    @property
    def action_labels(self) -> dict[str, Action]:
        return {f"a{number}": action for number, action in enumerate(self.open_actions, 1)}

    def values(self) -> dict[str, str]:
        """The project's four values, as Claude is told them."""
        if self.copy is None:
            return {}
        found: dict[str, str] = {}
        for field in CHANGE_FIELDS:
            value = current_value(self.copy, self.changes, field)
            found[field] = _said(field, value) if value is not None else "none"
        return found

    def facts(self) -> Facts:
        """Everything Claude was given, for the number check of an action's words."""
        said = [self.note_text, *self.values().values(), *(a.what for a in self.open_actions)]
        days = [self.today, self.next_on, *(a.due_on for a in self.open_actions)]
        return Facts.of(*said, days=days, names=[person.name for person in self.team])

    def note_facts(self) -> Facts:
        """What the note itself says, for a new value: it must be the note's."""
        return Facts.of(self.note_text, names=[person.name for person in self.team])


def _said(field: str, value: str) -> str:
    """A value as Claude is told it: a day in words, money in dollars."""
    if field in DATE_FIELDS:
        try:
            return day_words(date.fromisoformat(value))
        except ValueError:
            return value
    if field == "amount" and value.isdigit():
        return cents_words(int(value) * 100)
    return value


def as_data(text: str) -> str:
    """Text that can't close the block it sits in."""
    return text.replace("<", "\\u003c").replace(">", "\\u003e")


def request_text(context: Context) -> str:
    """What Claude is given for one note."""
    labels = {person.id: label for label, person in context.team_labels.items()}
    open_rows = [
        as_data(
            json.dumps(
                {
                    "label": label,
                    "what": action.what,
                    "owner": labels.get(action.owner_id, "someone else")
                    if action.owner_id
                    else "nobody",
                    "due": day_words(action.due_on),
                },
                ensure_ascii=False,
            )
        )
        for label, action in context.action_labels.items()
    ]
    project = (
        as_data(json.dumps(context.values(), ensure_ascii=False))
        if context.copy is not None
        else "No project: the note is about the meeting as a whole."
    )
    team_rows = [
        f"{label} | {as_data(person.name)}" for label, person in context.team_labels.items()
    ]
    note = as_data(json.dumps(context.note_text, ensure_ascii=False))
    return "\n".join(
        [
            "<meeting>",
            f"Today is {day_words(context.today)}. The next meeting is "
            f"{day_words(context.next_on)}.",
            "</meeting>",
            "",
            "<project>",
            project,
            "</project>",
            "",
            "<team>",
            *team_rows,
            "</team>",
            "",
            "<open_actions>",
            *(open_rows or ["none"]),
            "</open_actions>",
            "",
            "<note>",
            note,
            "</note>",
        ]
    )


async def read(
    ask: Ask, meeting: Meeting, note: Note, copy: MeetingProject | None, gate: Gate
) -> None:
    """Has AI read a saved note, and saves what code kept of its answer. Never raises for AI's
    sake: a failure is saved as the note's state, in plain words."""
    session = ask.session
    open_actions: list[Action] = []
    if copy is not None and copy.project_id is not None:
        found = await agreed_store.open_on(session, [copy.project_id])
        open_actions = found.get(copy.project_id, [])
    members = await team(session)
    names = {member.id: member.name for member in members}
    context = Context(
        note_text=note.body,
        today=ask.today,
        next_on=next_meeting_after(ask.settings, ask.today),
        copy=copy,
        changes=await agreed_store.changes_of(session, meeting.id),
        team=members,
        open_actions=open_actions,
        owners=names,
    )
    text = request_text(context)
    if session.in_transaction():
        await session.commit()  # it only read: no connection waits on Claude
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    task = ai_task_settings(ask.settings, TASK)
    version = prompt().version
    try:
        async with asyncio.timeout(NOTE_SECONDS):
            reply = await ask_twice(
                ask,
                system=prompt().text,
                text=text,
                form=NotesAnswer,
                budget=budget,
                task=task,
                step=STEP,
                version=version,
                job_id=note.id,
            )
    except (TimeoutError, DailyLimitReached, BudgetSpent, ClaudeError) as error:
        log.warning(
            "strategy_note_not_read", extra={"note_id": str(note.id), "why": type(error).__name__}
        )
        await _settle(ask, note.id, meeting.id, budget.spent_usd, None, failed_words(error))
        return
    answer = reply.parsed
    if answer is None:
        log.warning("strategy_note_not_read", extra={"note_id": str(note.id), "why": "form"})
        await _settle(ask, note.id, meeting.id, budget.spent_usd, None, FAILED_WORDS)
        return
    result = sort_answer(answer, context)
    log.info(
        "strategy_note_read",
        extra={
            "note_id": str(note.id),
            "actions": len(result["actions"]),
            "changes": len(result["changes"]),
            "already_open": len(result["already_open"]),
            "dropped": result["dropped"],
            "cost_usd": str(budget.spent_usd),
        },
    )
    await _settle(ask, note.id, meeting.id, budget.spent_usd, result, None)


async def _settle(
    ask: Ask,
    note_id: uuid.UUID,
    meeting_id: uuid.UUID,
    cost: Decimal,
    result: dict[str, Any] | None,
    words: str | None,
) -> None:
    values: dict[str, Any] = {
        "ai_state": "done" if result is not None else "failed",
        "ai_result": result,
        "ai_note": words,
        "cost_usd": Note.cost_usd + cost,
        "updated_at": ask.now,
    }
    session = ask.session
    await session.execute(update(Note).where(Note.id == note_id).values(**values))
    await session.execute(
        update(Meeting).where(Meeting.id == meeting_id).values(cost_usd=Meeting.cost_usd + cost)
    )
    await session.commit()


# --- Code's checks on AI's answer --------------------------------------------------------------


def words_of(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def has_run(words: Sequence[str], run: Sequence[str]) -> bool:
    size = len(run)
    return size > 0 and any(
        list(words[i : i + size]) == list(run) for i in range(len(words) - size + 1)
    )


def named_in(name: str, text: str, team_names: Sequence[str]) -> bool:
    """Whether `text` names this person: their whole name, or a first name nobody else on the
    team has."""
    words = words_of(text)
    whole = words_of(name)
    if has_run(words, whole):
        return True
    first = whole[0] if whole else ""
    if not first or first not in words:
        return False
    return sum(1 for other in team_names if words_of(other)[:1] == [first]) == 1


def due_of(words: str, today: date, next_on: date, facts: Facts) -> tuple[date, str | None]:
    """The due day from AI's words for it, and why code chose it when they didn't give one."""
    said = _END_OF.sub("", _BY.sub("", words.strip()))  # "by Friday", "by the end of March"
    if said.lower() in NO_DATE:
        return next_on, NO_DAY_WORDS
    if any(ch.isdigit() for ch in said) and check_text(said, facts).empty:
        return next_on, "The day AI heard wasn't said, so it is due by the next meeting."
    try:
        when = read_when(said, today)
    except Unreadable:
        return next_on, NO_DAY_WORDS
    if when is None:
        return next_on, NO_DAY_WORDS
    day, why = task_day(when, today)
    if why is not None:
        return day, f"{why[:1].upper()}{why[1:]}, so it is due {short_day(day)}."
    return day, None


_AMOUNT: Final = re.compile(
    r"^(?:aud|au\$|a\$|\$)?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*"
    r"(k|thousand|m|mil|million|mn|b|bn|billion)?\s*(?:dollars|aud)?\.?$"
)
_SIZES: Final[dict[str, int]] = {
    "k": 1_000,
    "thousand": 1_000,
    "m": 1_000_000,
    "mil": 1_000_000,
    "million": 1_000_000,
    "mn": 1_000_000,
    "b": 1_000_000_000,
    "bn": 1_000_000_000,
    "billion": 1_000_000_000,
}
_RATING_WORDS: Final = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
_BY: Final = re.compile(r"^by\s+", re.IGNORECASE)
_END_OF: Final = re.compile(
    r"^(?:by\s+)?(?:the\s+)?end\s+of\s+(?!(?:the\s+)?month\b)", re.IGNORECASE
)


def amount_of(said: str) -> int | None:
    """Whole dollars from an amount as said: "2.4 million", "A$2,400,000", "600k"."""
    found = _AMOUNT.match(said.strip().lower())
    if found is None:
        return None
    try:
        number = Decimal(found.group(1).replace(",", ""))
    except InvalidOperation:  # pragma: no cover - the pattern allows numbers only
        return None
    dollars = number * _SIZES.get(found.group(2) or "", 1)
    if dollars <= 0 or dollars > 1_000_000_000:
        return None
    return int(dollars.to_integral_value())


def rating_of(said: str) -> int | None:
    """A rating from "4", "four", "4 out of 5" or "4/5"."""
    first = (words_of(said) or [""])[0]
    if first in _RATING_WORDS:
        return _RATING_WORDS[first]
    if first.isdigit() and 1 <= int(first) <= 5:
        return int(first)
    return None


def value_of(field: str, said: str, today: date, facts: Facts) -> str | None:
    """A new value from AI's words for it, in a change's plain form. None: not one, or it holds
    a number that wasn't said (`facts`: what was said)."""
    text = said.strip()
    if not text or text.lower() in NO_DATE:
        return None
    if check_text(text, facts).empty:
        return None
    if field in DATE_FIELDS:
        try:
            when = read_when(_END_OF.sub("", _BY.sub("", text)), today)  # "end of February"
        except Unreadable:
            return None
        if when is None or when.precision == "year":
            return None
        if when.precision == "month":  # "end of february": the month's last day for a date by
            following = date(when.on.year + when.on.month // 12, when.on.month % 12 + 1, 1)
            return (following - timedelta(days=1)).isoformat()
        return when.on.isoformat()
    if field == "amount":
        dollars = amount_of(text)
        return str(dollars) if dollars is not None else None
    if field == "rating":
        rating = rating_of(text)
        return str(rating) if rating is not None else None
    return None


def _open_words(action: Action, owners: Mapping[uuid.UUID, str]) -> str:
    who = owners.get(action.owner_id) if action.owner_id is not None else None
    whom = f", {who}" if who else ""
    return f"Already open: {action.what}{whom}, by {short_day(action.due_on)}. So no new action."


def sort_answer(answer: NotesAnswer, context: Context) -> dict[str, Any]:
    """What code keeps of AI's answer (see the module text), as the note's `ai_result`."""
    facts = context.facts()
    team_labels = context.team_labels
    team_names = [person.name for person in context.team]
    open_labels = context.action_labels
    project_id = str(context.copy.project_id) if context.copy is not None else None
    dropped = 0
    already: dict[str, dict[str, Any]] = {}

    def keep_open(label: str) -> None:
        action = open_labels.get(label.strip().lower())
        if action is not None and str(action.id) not in already and len(already) < MOST_OPEN:
            already[str(action.id)] = {
                "key": f"o{len(already) + 1}",
                "state": "new",
                "action_id": str(action.id),
                "words": _open_words(action, context.owners),
            }

    for label in answer.already_open:
        keep_open(label)

    actions: list[dict[str, Any]] = []
    for heard in answer.actions:
        checked = check_text(tidy(strip_contacts(heard.what)), facts, most=1)
        what = checked.lines[0][:500].strip() if not checked.empty else ""
        if not what:
            dropped += 1
            continue
        same = next(
            (a for a in context.open_actions if a.what.strip().lower() == what.lower()), None
        )
        if same is not None:
            keep_open(next(k for k, v in open_labels.items() if v.id == same.id))
            continue
        if len(actions) >= MOST_ACTIONS:
            continue
        person = team_labels.get(heard.owner.strip().lower())
        if person is not None and not named_in(person.name, context.note_text, team_names):
            person = None  # AI named someone the note doesn't: ask, never guess
        heard_name = " ".join(heard.owner_said.split())[:200] or None
        due_on, reason = due_of(heard.when, context.today, context.next_on, facts)
        old = open_labels.get(heard.replaces.strip().lower())
        actions.append(
            {
                "key": f"a{len(actions) + 1}",
                "state": "new",
                "project_id": project_id,
                "what": what,
                "owner_id": str(person.id) if person is not None else None,
                "owner_heard": None if person is not None else heard_name,
                "ask_owner": person is None,
                "due_on": due_on.isoformat(),
                "due_reason": reason,
                "replaces": str(old.id) if old is not None else None,
                "replaces_what": old.what if old is not None else None,
                "action_id": None,
            }
        )

    changes: list[dict[str, Any]] = []
    for heard_change in answer.changes:
        field = heard_change.field.strip().lower()
        if field not in CHANGE_FIELDS or context.copy is None or len(changes) >= MOST_CHANGES:
            dropped += 1
            continue
        value = value_of(field, heard_change.said, context.today, context.note_facts())
        before = current_value(context.copy, context.changes, field)
        if value is None or value == before:
            dropped += 1
            continue
        changes.append(
            {
                "key": f"c{len(changes) + 1}",
                "state": "new",
                "kind": "deal",
                "project_id": project_id,
                "field": field,
                "from_value": before,
                "to_value": value,
                "action_id": None,
                "action_what": None,
                "change_id": None,
            }
        )
    for heard_task in answer.task_changes:
        action = open_labels.get(heard_task.action.strip().lower())
        if action is None or len(changes) >= MOST_CHANGES:
            dropped += 1
            continue
        to_value: str | None = None
        if heard_task.kind == "move":
            if heard_task.when.strip().lower() in NO_DATE:
                dropped += 1
                continue
            due_on, reason = due_of(heard_task.when, context.today, context.next_on, facts)
            if reason is not None or due_on == action.due_on:
                dropped += 1
                continue
            to_value = due_on.isoformat()
        changes.append(
            {
                "key": f"c{len(changes) + 1}",
                "state": "new",
                "kind": "task_due" if heard_task.kind == "move" else "task_close",
                "project_id": str(action.project_id) if action.project_id else project_id,
                "field": None,
                "from_value": action.due_on.isoformat() if heard_task.kind == "move" else None,
                "to_value": to_value,
                "action_id": str(action.id),
                "action_what": action.what,
                "change_id": None,
            }
        )
    return {
        "actions": actions,
        "changes": changes,
        "already_open": list(already.values()),
        "dropped": dropped,
    }


# --- The note on screen ------------------------------------------------------------------------


def _uuid(value: object) -> uuid.UUID | None:
    if isinstance(value, str) and value:
        try:
            return uuid.UUID(value)
        except ValueError:
            return None
    return None


def _state(value: object) -> Literal["new", "added", "not_now"]:
    return "added" if value == "added" else "not_now" if value == "not_now" else "new"


def _note_state(
    note: Note, now: datetime
) -> tuple[Literal["waiting", "done", "kept", "failed"], str | None]:
    if note.ai_state == "waiting" and now - note.updated_at > STOPPED_AFTER:
        return "failed", STOPPED_WORDS  # its read stopped (the backend restarted)
    match note.ai_state:
        case "done":
            return "done", note.ai_note
        case "kept":
            return "kept", note.ai_note
        case "failed":
            return "failed", note.ai_note
        case _:
            return "waiting", note.ai_note


def _field(value: object) -> Literal["close_date", "amount", "strategy_date", "rating"] | None:
    match value:
        case "close_date" | "amount" | "strategy_date" | "rating":
            return value
        case _:
            return None


def _kind(value: object) -> Literal["deal", "task_due", "task_close"]:
    return "task_due" if value == "task_due" else "task_close" if value == "task_close" else "deal"


async def note_of(ask: Ask, note: Note) -> StrategyNoteOut:
    """One note as the meeting's screen shows it, with its people's names."""
    persons = {member.id: member for member in await team(ask.session)}
    persons.update(await people(ask.session, [note.author_id]))
    return note_out(note, persons, ask.now)


def note_out(
    note: Note, persons: Mapping[uuid.UUID, StrategyPersonOut], now: datetime
) -> StrategyNoteOut:
    """A note, with what AI heard in it."""
    state, words = _note_state(note, now)
    result = (note.ai_result or {}) if state == "done" else {}
    actions = []
    for item in result.get("actions", []):
        owner_id = _uuid(item.get("owner_id"))
        replaces = _uuid(item.get("replaces"))
        due_on = date.fromisoformat(str(item.get("due_on")))
        actions.append(
            StrategyProposedActionOut(
                key=str(item.get("key")),
                state=_state(item.get("state")),
                project_id=_uuid(item.get("project_id")),
                what=str(item.get("what") or ""),
                owner=persons.get(owner_id) if owner_id is not None else None,
                owner_heard=item.get("owner_heard"),
                ask_owner=owner_id is None or owner_id not in persons,
                due_on=due_on,
                due_reason=item.get("due_reason"),
                replaces=StrategyActionRefOut(
                    id=replaces, what=str(item.get("replaces_what") or "")
                )
                if replaces is not None
                else None,
                action_id=_uuid(item.get("action_id")),
            )
        )
    changes = []
    for item in result.get("changes", []):
        kind = _kind(item.get("kind"))
        field = _field(item.get("field"))
        value_field = "task_due" if kind == "task_due" else field
        label = (
            TASK_DUE_LABEL
            if kind == "task_due"
            else TASK_CLOSE_LABEL
            if kind == "task_close"
            else FIELD_LABELS.get(field or "", "")
        )
        changes.append(
            StrategyProposedChangeOut(
                key=str(item.get("key")),
                state=_state(item.get("state")),
                kind=kind,
                project_id=_uuid(item.get("project_id")),
                field=field,
                field_label=label,
                from_value=shown(value_field, item.get("from_value")),
                to_value=shown(value_field, item.get("to_value")),
                action_id=_uuid(item.get("action_id")),
                action_what=item.get("action_what"),
                change_id=_uuid(item.get("change_id")),
            )
        )
    already = [
        StrategyAlreadyOpenOut(
            key=str(item.get("key")),
            state=_state(item.get("state")),
            action_id=action_id,
            words=str(item.get("words") or ""),
        )
        for item in result.get("already_open", [])
        if (action_id := _uuid(item.get("action_id"))) is not None
    ]
    return StrategyNoteOut(
        id=note.id,
        client_key=note.client_key,
        project_id=note.project_id,
        author=persons.get(note.author_id) if note.author_id is not None else None,
        body=note.body,
        created_at=note.created_at,
        ai_state=state,
        ai_words=words,
        actions=actions,
        changes=changes,
        already_open=already,
        dropped=int(result.get("dropped") or 0),
    )
