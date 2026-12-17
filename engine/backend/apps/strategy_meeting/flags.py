"""AI task 2, the question to ask (PLAN-V38 T2-4, choices 14 and 43): one short question on each
"Talk about these first" card, like "What is the new strategy date?", written ahead.

- **Code writes the reasons** (`rules.reasons_of`). The question is extra: with the switch off,
  or when AI fails, the card shows code's reasons alone. The page reads the saved question and
  never asks Claude (`project_list.py`).
- **Written after each HubSpot copy** (`synced.py`), for the cards on the list then, in one
  request for all of them. Only a card whose facts changed is asked again: each card's facts
  have a key (`CardFacts.key`, their hash with the prompt's version), saved with its question,
  and the page shows a question only while the card's key is the same. A question that failed
  is asked again at the next copy.
- **The facts are stable:** days and numbers, never "12 days ago", so a card isn't asked again
  each morning only because a day went by.
- **Names:** the company's and project's names, the status update and the next action go to
  Claude only while HubSpot names may (`hubspot_names_to_claude_ok`). Without them the card
  gives its facts alone. Email addresses and phone numbers are cut out of every text first.
- **The gate** (`core.ai_notes.may_ask`): the switch, its cap for the day and the daily limit,
  in the jobs lane. A closed gate writes nothing.
- **The number check** (`core.ai_notes.check_lines`): a question with a number or a date that
  isn't one of the card's facts is thrown out, as is one that isn't a question.

It never raises: a failure is saved on the rows in plain words, and logged without a name.
"""

import hashlib
import json
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Final

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import written_store
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.rules import (
    DATE_LABELS,
    GROUP_NAMES,
    SECTION_NAMES,
    DateKind,
    GroupKey,
    Reason,
    SectionKey,
)
from apps.strategy_meeting.tables import WrittenAhead
from core import work
from core.ai_notes import Facts, cents_words, check_lines, day_words, may_ask, strip_contacts
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.searches.service import log_reply

log = logging.getLogger(__name__)

KIND: Final = "question"
STEP: Final = "strategy_question"
TASK: Final = next(task for task in TASKS if task.key == STEP)
PROMPT_FILE: Final = Path(__file__).with_name("flag_words.md")
QUESTION_MAX: Final = 200  # characters of a kept question
TEXT_MAX: Final = 600  # characters of a rep's own words sent with a card
STUCK: Final = timedelta(minutes=10)  # a question still drafting after this was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# Words saved on a row (Admin's Data tab shows them). The card shows code's reasons either way.
OURS: Final = "so the card shows code's reasons"
NOTHING_KEPT: Final = f"AI's question didn't pass our checks, {OURS}."
INCOMPLETE: Final = f"Claude's answer came back incomplete, {OURS}."
CAP_REACHED: Final = f"The question to ask has reached its AI limit for today, {OURS}."
DAILY_LIMIT: Final = f"Claude has reached today's limit for all of Contour, {OURS}."
CLAUDE_FAILED: Final = f"Claude couldn't write the question, {OURS}."
SERVER_FAULT: Final = f"Something went wrong on our side while AI was writing, {OURS}."

type ClaudeSource = Callable[[], Claude]


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-question-{digest}")


# --- A card's facts ------------------------------------------------------------------------------


@dataclass(frozen=True)
class QuestionView:
    """What a card's question is written from (`project_list.py` makes it)."""

    project_id: uuid.UUID
    group: GroupKey
    section: SectionKey
    reasons: tuple[Reason, ...]
    date_kind: DateKind
    day: date | None  # the date that places it
    history: tuple[date, ...]  # that date at the last meetings, oldest first
    strategy_on: date | None
    close_on: date | None
    cents: int | None
    rating: int | None
    last_activity: date | None
    has_next_action: bool
    next_action_on: date | None
    # The rep's and HubSpot's words: sent only while HubSpot names may go to Claude.
    company_name: str | None
    deal_name: str
    status: str | None
    next_action: str | None


@dataclass(frozen=True)
class CardFacts:
    """One card as Claude is told it, and what checks its question."""

    project_id: uuid.UUID
    line: dict[str, str]  # the card's JSON line, without its id
    facts: Facts
    key: str  # the hash of the line, the prompt's version and the names switch
    code_lines: tuple[str, ...]  # code's reasons, the fallback


def _text(value: str | None) -> str | None:
    if not value:
        return None
    clean = " ".join(strip_contacts(value).split())[:TEXT_MAX].strip()
    return clean or None


def _why(view: QuestionView) -> list[str]:
    """The reasons as stable facts: days, never "12 days ago"."""
    label = DATE_LABELS[view.date_kind].lower()
    said: list[str] = []
    for reason in view.reasons:
        if reason.kind == "put_first":
            said.append("the last meeting asked to talk about it first")
        elif reason.kind == "date_passed" and view.day is not None:
            said.append(f"the {label} passed: it was {day_words(view.day)}")
        elif reason.kind == "late_action" and view.next_action_on is not None:
            said.append(f"the next action was due {day_words(view.next_action_on)}, still open")
        elif reason.kind == "moved" and view.day is not None:
            days = ", then ".join(day_words(day) for day in view.history)
            said.append(f"the {label} keeps moving: it was {days}, now {day_words(view.day)}")
        elif reason.kind == "quiet":
            said.append(
                f"no calls, emails or meetings in HubSpot since {day_words(view.last_activity)}"
                if view.last_activity is not None
                else "no calls, emails or meetings in HubSpot yet"
            )
        elif reason.kind == "no_next_action":
            said.append("there is no next action")
    return said


def facts_for(view: QuestionView, *, names_ok: bool) -> CardFacts:
    """A card's line for Claude, its facts for the check, and its key."""
    line: dict[str, str] = {
        "group": GROUP_NAMES[view.group],
        "section": SECTION_NAMES[view.section],
        "why": "; ".join(_why(view)),
    }
    if view.cents is not None:
        line["value"] = cents_words(view.cents)
    if view.rating is not None:
        line["rating"] = f"{view.rating} out of 5"
    if view.strategy_on is not None:
        line["strategy_date"] = day_words(view.strategy_on)
    if view.close_on is not None:
        line["contract_by"] = day_words(view.close_on)
    if view.last_activity is not None:
        line["last_activity"] = day_words(view.last_activity)
    if view.next_action_on is not None:
        line["next_action_due"] = day_words(view.next_action_on)
    names: list[str] = []
    if names_ok:
        texts = {
            "company": _text(view.company_name),
            "project": _text(view.deal_name),
            "status_update": _text(view.status),
            "next_action": _text(view.next_action),
        }
        line |= {key: value for key, value in texts.items() if value}
        names = [name for name in (texts["company"], texts["project"]) if name]
    days = [
        day
        for day in (view.day, view.strategy_on, view.close_on, view.last_activity)
        if day is not None
    ]
    days += [*view.history, *([view.next_action_on] if view.next_action_on else [])]
    said = [value for key, value in line.items() if key not in ("company", "project")]
    key = hashlib.sha256(
        json.dumps(
            {"prompt": prompt().version, "names": names_ok, "line": line},
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()
    return CardFacts(
        project_id=view.project_id,
        line=line,
        facts=Facts.of(*said, days=days, names=names),
        key=key,
        code_lines=tuple(reason.words for reason in view.reasons),
    )


def shown_question(row: WrittenAhead | None, card: CardFacts, *, on: bool) -> str | None:
    """The question the page shows: AI's, while the switch is on and the card's facts are the
    ones it was written for. None otherwise: the card shows code's reasons alone."""
    if not on or row is None or row.status != "ready" or row.facts_key != card.key:
        return None
    lines = row.lines if isinstance(row.lines, list) else []
    first = lines[0] if lines else None
    return first if isinstance(first, str) and first else None


# --- The answer ----------------------------------------------------------------------------------


class QuestionItem(BaseModel):
    id: str = Field(description="The card's id, exactly as given, like c1.")
    question: str = Field(description="One short question for the rep, ending with a ?.")


class QuestionsAnswer(BaseModel):
    """Claude's form (core.claude.forms): one question a card."""

    questions: list[QuestionItem] = Field(description="One for each card.")


def keep(question: str | None, card: CardFacts) -> str | None:
    """The question after the checks: every number and date is one of the card's facts, no
    contact details, and it is still a question. None: nothing passed."""
    if not question:
        return None
    checked = check_lines([question], card.facts, most=1, line_max=QUESTION_MAX)
    if checked.empty:
        return None
    text = checked.lines[0]
    if "?" not in text or "{" in text:
        return None
    return text


def request_text(cards: Mapping[str, CardFacts], today: date) -> str:
    """The request: today, then one JSON line a card. A line can't close the block it sits in."""
    lines = []
    for card_id, card in cards.items():
        shown = json.dumps({"id": card_id, **card.line}, ensure_ascii=False)
        lines.append(shown.replace("<", "\\u003c").replace(">", "\\u003e"))
    body = "\n".join(lines)
    return f"<today>{day_words(today)}</today>\n<cards>\n{body}\n</cards>"


# --- Writing them ahead --------------------------------------------------------------------------


@dataclass(frozen=True)
class Written:
    """What one round did, in counts: for the log and the tests."""

    cards: int = 0
    asked: int = 0  # cards sent to Claude
    kept: int = 0  # questions that passed the checks
    gate: str = "ok"  # the gate's code when it was closed


def _needs_asking(row: WrittenAhead | None, card: CardFacts, now: datetime) -> bool:
    if row is None or row.facts_key != card.key or row.status == "failed":
        return True
    return row.status == "drafting" and (row.updated_at is None or now - row.updated_at > STUCK)


async def write_questions(
    session: AsyncSession,
    settings: Settings,
    claude: ClaudeSource,
    now: datetime,
    today: date,
    cards: Sequence[CardFacts],
) -> Written:
    """Writes the question for each card whose facts changed (see the module text). Never
    raises."""
    if not cards:
        return Written()
    try:
        gate = await may_ask(session, settings, STEP, now=now)
        if not gate.ok:
            return Written(cards=len(cards), gate=gate.code)
        rows = await written_store.by_projects(session, KIND, [card.project_id for card in cards])
        asking = [card for card in cards if _needs_asking(rows.get(card.project_id), card, now)]
        if not asking:
            return Written(cards=len(cards))
        for card in asking:
            _claim(session, rows.get(card.project_id), card, now)
        await session.commit()  # nothing is held while Claude answers
    except Exception:
        log.exception("strategy_question_failed", extra={"cards": len(cards)})
        await session.rollback()
        return Written(cards=len(cards), gate="error")
    ids = {f"c{number}": card for number, card in enumerate(asking, 1)}
    try:
        kept = await _ask_and_save(session, settings, claude, ids, gate.left_usd, today, now)
    except BudgetSpent as error:
        daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
        await _fail(session, asking, DAILY_LIMIT if daily else CAP_REACHED)
        return Written(cards=len(cards), asked=len(asking), gate="daily_limit" if daily else "cap")
    except ClaudeError as error:
        log.warning("strategy_question_failed", extra={"kind": type(error).__name__})
        await _fail(session, asking, CLAUDE_FAILED)
        return Written(cards=len(cards), asked=len(asking), gate="claude")
    except Exception:
        log.exception("strategy_question_failed", extra={"cards": len(asking)})
        await _fail(session, asking, SERVER_FAULT)
        return Written(cards=len(cards), asked=len(asking), gate="error")
    return Written(cards=len(cards), asked=len(asking), kept=kept)


def _claim(session: AsyncSession, row: WrittenAhead | None, card: CardFacts, now: datetime) -> None:
    """Marks a card's row as being written, with the facts Claude gets: ids and numbers."""
    if row is None:
        row = WrittenAhead(kind=KIND, subject=str(card.project_id), project_id=card.project_id)
        written_store.add(session, row)
    row.status = "drafting"
    row.facts = {key: value for key, value in card.line.items() if key not in _TEXTS}
    row.facts_key = card.key
    row.code_lines = list(card.code_lines)
    row.lines = None
    row.ai_written = False
    row.error = None
    row.updated_at = now


_TEXTS: Final = frozenset({"company", "project", "status_update", "next_action"})


async def _ask(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    again: SecondTry | None = None,
) -> Reply[QuestionsAnswer]:
    budget.check()
    with work.waiting_as(STEP):
        reply = await claude.ask(
            system=prompt().text,
            prompt=text,
            form=QuestionsAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log names no project.
    log_reply(session, reply, app=APP, step=STEP, prompt_version=prompt().version)
    await session.commit()
    return reply


async def _ask_and_save(
    session: AsyncSession,
    settings: Settings,
    source: ClaudeSource,
    ids: Mapping[str, CardFacts],
    left_usd: Decimal,
    today: date,
    now: datetime,
) -> int:
    claude = source()
    task = ai_task_settings(settings, TASK)
    budget = Budget(cap_usd=left_usd, max_searches=0)
    text = request_text(ids, today)
    reply = await _ask(session, claude, task, budget, text)
    cost = reply.cost_usd
    if reply.parsed is None:
        # One more try, if the cap allows: a cut-off at low effort, else for the form.
        again = after_cut_off(reply)
        reply = await _ask(
            session, claude, task, budget, text if again is not None else text + FORM_MISS, again
        )
        cost += reply.cost_usd
    rows = await written_store.by_projects(
        session, KIND, [card.project_id for card in ids.values()]
    )
    share = (cost / len(ids)).quantize(Decimal("0.000001"))
    answers: dict[str, str] = {}
    for item in reply.parsed.questions if reply.parsed is not None else []:
        answers.setdefault(item.id, item.question)
    kept = 0
    for card_id, card in ids.items():
        row = rows.get(card.project_id)
        if row is None or row.status != "drafting" or row.facts_key != card.key:
            continue  # a later round has it
        question = keep(answers.get(card_id), card) if reply.parsed is not None else None
        row.status = "ready" if reply.parsed is not None else "failed"
        row.lines = [question] if question else None
        row.ai_written = question is not None
        row.error = None if question else (NOTHING_KEPT if reply.parsed else INCOMPLETE)
        row.cost_usd = (row.cost_usd or Decimal(0)) + share
        row.made_at = now
        row.updated_at = now
        kept += question is not None
    await session.commit()
    return kept


async def _fail(session: AsyncSession, cards: Sequence[CardFacts], why: str) -> None:
    """The claimed rows end failed, in plain words. Code's reasons stay on the cards."""
    try:
        await session.rollback()
        rows = await written_store.by_projects(session, KIND, [card.project_id for card in cards])
        for card in cards:
            row = rows.get(card.project_id)
            if row is not None and row.status == "drafting" and row.facts_key == card.key:
                row.status, row.error, row.lines = "failed", why, None
        await session.commit()
    except Exception:
        log.exception("strategy_question_not_marked")
