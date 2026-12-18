"""Ask your numbers (PLAN-V35 T5-5, choice 36): a person asks a question in their own words, and
gets a number Reporting already counts.

- **A fixed list of questions** (`QUESTIONS`): each report's own question (its answer line) and
  one question for each number on its cards. Nothing else can be asked: there is no SQL to
  write, and no way to reach a table.
- **Claude only picks.** It is given the list this person may use and what they asked, and
  answers with a question's key, whose numbers (the team's or the asker's) and when (now or a
  week ago). It never writes a number or an answer. Code checks its key against the same list
  again.
- **Often Claude isn't asked at all:** a question picked from the list by its key, or typed in
  the list's own words, is matched by code, for free.
- **The number is the report's own.** Code counts through the same 5-minute memory as the
  report's page (`service.counted`), so the two can't disagree. "A week ago" is the card's own
  trend. Every word of the answer is code's, from the card.
- **The asker's ticks.** The list holds only the reports this person has the tick for, so
  someone without the Sales pipeline tick can't get a Sales number: Claude never sees those
  questions, and code refuses their keys.
- **Just me** needs the person's HubSpot user, and a report that has it. Without either, the
  whole team's number is given, and a line says why.
- **Off, and limits.** Switched off (as it starts): nothing is answered. At its cap for the day,
  or past the daily limit: a question picked from the list still works, and one in free words
  gets the list to pick from. A person may ask Claude 10 times a minute and 50 times a day
  (Melbourne's day, TBC), so one person can't use up everyone's day.
- **A Viewer picks from the list only** (TBC). A typed question costs AI money, and a Viewer
  changes nothing and spends nothing: their typed words are matched by code, for free, or
  refused in plain words. The list says so (`can_type`), and the page shows no text box.
- **Off the list:** "I can't answer that yet", with the questions it can answer.
- **Privacy.** Emails and phone numbers are cut from the words before Claude sees them. The
  request log keeps no subject, and the log lines keep counts and keys only: never the words.

The Assistant asks through core's hook (`core/number_questions.py`), so it never imports this.
"""

import asyncio
import logging
import re
import time
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from apps.dashboards import service
from apps.dashboards.ai_tasks import APP, ASK_NUMBERS, ASK_NUMBERS_STEP
from apps.dashboards.cache import report_cache
from apps.dashboards.metrics import amount_text
from apps.dashboards.modules import MODULES, ORDER, ModuleSpec, find, shown_modules
from apps.dashboards.note_runner import Prompt, claude_of, read_prompt
from apps.dashboards.schemas import DashboardOut, KpiOut, ModuleKey
from core.ai_notes import may_ask, melbourne_midnight, strip_contacts
from core.ai_tasks import ai_task_settings
from core.api.access import AppAccess
from core.api.models import OutModel, optional_in_types
from core.auth.features import is_viewer
from core.auth.sessions import AuthContext
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeError
from core.claude.daily import DailyLimitReached
from core.number_questions import (
    NumbersAnswer,
    NumbersAsk,
    NumbersQuestion,
    NumbersScope,
    NumbersWhen,
    plain_answer,
)
from core.searches.service import log_reply

log = logging.getLogger(__name__)

TITLE: Final = "Ask your numbers"
LEAD: Final = "I can answer questions like…"
TEXT_MAX: Final = 300  # a question's longest, in characters
PICK_SECONDS: Final = 15.0  # the longest wait for Claude's pick (TBC)
PICKS_PER_MINUTE: Final = 10  # a person's questions that reach Claude (TBC)
# ... and in one Melbourne day (TBC). A pick costs about a fifth of a US cent, so 50 is about 10
# cents: a tenth of the helper's US$1 for the day, where 10 a minute could use it all in an hour.
PICKS_PER_DAY: Final = 50
LIMIT_WINDOW: Final = timedelta(minutes=1)
PROMPT_FILE: Final = Path(__file__).with_name("ask_numbers.md")
NONE: Final = "none"
ANSWER: Final = "answer"  # the key's second part for a report's own question

# --- Words for a person (plain words: never a setting's name) -------------------------------------

OFF: Final = "Ask your numbers is switched off. An admin can switch it on in Admin, Settings."
NO_ACCESS: Final = (
    "You don't have a report in Reporting yet, so there are no numbers to ask about. An admin "
    "can give you one in Admin, People."
)
NOT_ON_LIST: Final = "I can't answer that yet. Pick one of the questions I can answer."
AI_LIMIT: Final = (
    "I can't read a new question until tomorrow: AI has reached its limit for today. Pick one "
    "of the questions below instead."
)
TOO_FAST: Final = "That is a lot of questions at once. Wait a minute, or pick one below."
TOO_MANY_TODAY: Final = (
    "You have asked a lot of new questions today. You can type one again tomorrow. Until "
    "then, pick one of the questions below."
)
VIEWER_PICKS: Final = (
    "With a Viewer account you can pick a question from the list, and not type a new one. Pick "
    "one of the questions below."
)
TODAY_ONLY: Final = "We don't keep this answer from a week ago, so this is today's."
TOO_SLOW: Final = "That took too long to read. Try again, or pick one of the questions below."
NOT_READ: Final = "I couldn't read that question just now. Try again, or pick one below."
NOT_COUNTED: Final = "I couldn't count that just now. Try again in a minute, or open the report."
NOT_SHOWN: Final = "That number isn't on its report right now. Open the report to see what is."
WHOLE_TEAM: Final = "For the whole team."
JUST_ME: Final = "For you."


def team_only(title: str) -> str:
    return f"{title} counts the whole team only, so this is the whole team's number."


# --- The list ------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Question:
    """One question on the list: a report's own question (`kpi` None: its answer line), or one
    number on its cards."""

    module: ModuleKey
    kpi: str | None  # the card's key on its report
    words: str
    also: tuple[str, ...] = ()  # other ways to say it that code matches, for free

    @property
    def key(self) -> str:
        return f"{self.module}.{self.kpi or ANSWER}"


def _own(module: ModuleSpec) -> Question:
    """A report's own question: the one its answer line answers."""
    return Question(module.key, None, module.question)


def _number(module: ModuleKey, kpi: str, words: str, *also: str) -> Question:
    return Question(module, kpi, words, also)


NUMBERS: Final[tuple[Question, ...]] = (
    _number("bd", "first_meetings", "How many first meetings have we booked?", "first meetings"),
    _number("bd", "calls_made", "How many calls have we made?", "calls made"),
    _number("bd", "call_to_meeting", "What is our call to meeting rate?", "call to meeting rate"),
    _number(
        "bd", "waiting", "How many leads are waiting for a follow-up?", "waiting for a follow-up"
    ),
    _number("sales", "won_quarter", "How much have we won this quarter?", "won this quarter"),
    _number("sales", "pipeline_cover", "What is our pipeline cover?", "pipeline cover"),
    _number("sales", "win_rate", "What is our win rate?", "win rate"),
    _number("sales", "quiet_deals", "How many deals have gone quiet?", "deals gone quiet"),
    _number(
        "claims", "days_to_repay", "How many days does it take to repay a claim?", "days to repay"
    ),
    _number("claims", "money_waiting", "How much money is waiting in claims?", "money waiting"),
    _number(
        "claims",
        "paid_this_month",
        "How much have we paid in claims this month?",
        "paid this month",
    ),
    _number(
        "claims",
        "problems_to_check",
        "How many claims have a problem to check?",
        "problems to check",
    ),
    _number(
        "card_coding",
        "lines_to_code",
        "How many card lines are left to code?",
        "lines left to code",
    ),
    _number(
        "card_coding",
        "lines_to_export",
        "How many card lines are ready to export?",
        "ready to export",
    ),
    _number(
        "card_coding", "missing_receipts", "How many card receipts are missing?", "missing receipts"
    ),
    _number("card_coding", "export_due", "When is the card export due?", "export due"),
    _number("ops", "jobs_on_time", "How many jobs are on time?", "jobs on time"),
    _number("ops", "jobs_over_budget", "How many jobs are over budget?", "jobs over budget"),
    _number("ops", "variations_waiting", "How many variations are waiting?", "variations waiting"),
    _number(
        "ops", "handovers_month", "How many handovers are there this month?", "handovers this month"
    ),
    # PLAN-V38 T7-1: the Strategy meeting report's cards.
    _number(
        "strategy",
        "quarter_total",
        "What are the key projects worth this quarter?",
        "key projects this quarter",
    ),
    _number(
        "strategy",
        "dates_slipped",
        "How many key project dates slipped since the last meeting?",
        "dates slipped",
    ),
    _number(
        "strategy",
        "actions_on_time",
        "How many meeting actions were done on time?",
        "actions done on time",
    ),
    _number(
        "strategy",
        "updates_ready",
        "How many updates were ready at the last meeting?",
        "updates ready",
    ),
)


def questions_of(modules: Sequence[ModuleSpec] = MODULES) -> tuple[Question, ...]:
    """The whole list, in the reports' order: each report's own question, then its numbers'."""
    found: list[Question] = []
    for key in ORDER:
        module = find(key, modules)
        if module is not None:
            found.append(_own(module))
            found += [question for question in NUMBERS if question.module == key]
    return tuple(found)


QUESTIONS: Final[tuple[Question, ...]] = questions_of()


def plain(text: str) -> str:
    """Words as code compares them: lower case, letters and digits only, single spaces."""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.casefold()).split())


def phrases_of(question: Question) -> frozenset[str]:
    return frozenset(plain(words) for words in (question.words, *question.also))


def check_questions(questions: Sequence[Question] = QUESTIONS) -> None:
    """The backend won't start with two questions of one key, two that code would match on the
    same words, or one about a report that isn't built."""
    keys = [question.key for question in questions]
    if len(set(keys)) != len(keys):
        raise RuntimeError("Two questions of Ask your numbers share a key")
    said: set[str] = set()
    for question in questions:
        if find(question.module, MODULES) is None:
            raise RuntimeError(f"The question {question.key} is about a report that isn't built")
        phrases = phrases_of(question)
        if said & phrases:
            raise RuntimeError(f"The question {question.key} is said like another one")
        said |= phrases


def may_type(auth: AuthContext | None) -> bool:
    """Whether this person may type a question in their own words, which can cost one small AI
    request. A Viewer may not (see the module text). With sign-in off, anyone may."""
    return auth is None or not is_viewer(auth.user.role)


def allowed(auth: AuthContext | None, app: Any = None) -> list[Question]:
    """The questions this person may ask: those of the reports they have the tick for. With the
    `app`, less the reports the demo site hides now (PLAN-V39 choice 11)."""
    modules = MODULES if app is None else shown_modules(app)
    seen = {module.key for module in service.visible(auth, modules)}
    return [question for question in QUESTIONS if question.module in seen]


def _title(key: ModuleKey) -> str:
    module = find(key, MODULES)
    return module.title if module is not None else key


def listed(questions: Sequence[Question]) -> list[NumbersQuestion]:
    return [
        NumbersQuestion(key=question.key, words=question.words, report=_title(question.module))
        for question in questions
    ]


def by_key(key: str, questions: Sequence[Question]) -> Question | None:
    wanted = key.strip().casefold()
    return next((question for question in questions if question.key == wanted), None)


def match(text: str, questions: Sequence[Question]) -> Question | None:
    """The question typed in the list's own words, found by code. None: it needs reading."""
    said = plain(text)
    return next((question for question in questions if said in phrases_of(question)), None)


def clean(text: str) -> str:
    """What was asked, as it may go on: no email address or phone number, one line, no longer
    than a question needs."""
    return " ".join(strip_contacts(text).split())[:TEXT_MAX].strip()


# --- A person's own limit ------------------------------------------------------------------------


LimitHit = Literal["ok", "minute", "day"]


class PickLimit:
    """How many questions a person may send to Claude: in a minute, and in one Melbourne day.
    Kept in memory: one backend (a restart forgets the day's count, TBC)."""

    def __init__(
        self,
        most: int = PICKS_PER_MINUTE,
        window: timedelta = LIMIT_WINDOW,
        most_a_day: int = PICKS_PER_DAY,
    ) -> None:
        self.most = most
        self.window = window
        self.most_a_day = most_a_day
        self._asked: dict[str, deque[datetime]] = {}

    def check(self, who: str, now: datetime) -> LimitHit:
        """Counts this question if it may go, and says which limit stopped it if not. A question
        that is stopped isn't counted."""
        asked = self._asked.setdefault(who, deque())
        midnight = melbourne_midnight(now)
        while asked and asked[0] < midnight:
            asked.popleft()
        if len(asked) >= self.most_a_day:
            return "day"
        if sum(1 for at in asked if at > now - self.window) >= self.most:
            return "minute"
        asked.append(now)
        return "ok"

    def allow(self, who: str, now: datetime) -> bool:
        return self.check(who, now) == "ok"


def pick_limit(app: FastAPI) -> PickLimit:
    limit: PickLimit | None = getattr(app.state, "ask_numbers_limit", None)
    if limit is None:
        limit = PickLimit()
        app.state.ask_numbers_limit = limit
    return limit


# --- Claude's pick -------------------------------------------------------------------------------


class NumbersPick(BaseModel):
    """Claude's form: which question on the list was asked (core.claude.forms)."""

    question: str = Field(description="The key of one question on the list, or none.")
    scope: Literal["team", "me"] = Field(description="me: the asker's own numbers. Else team.")
    when: Literal["now", "week_ago"] = Field(description="week_ago: as it stood a week ago.")


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    return read_prompt(PROMPT_FILE, "ask-numbers")


def _inside(text: str) -> str:
    """Text that can't close the block it sits in."""
    return text.replace("<", "\\u003c").replace(">", "\\u003e")


def request_text(text: str, questions: Sequence[Question]) -> str:
    """What Claude is given: the questions this person may ask, and what they asked."""
    lines = [
        _inside(f"{question.key} | {question.words} | {_title(question.module)}")
        for question in questions
    ]
    return (
        "<questions>\n" + "\n".join(lines) + f"\n</questions>\n\n<asked>\n{_inside(text)}\n</asked>"
    )


@dataclass(frozen=True)
class Picked:
    """The question to answer, whose numbers, and when."""

    question: Question
    scope: NumbersScope
    when: NumbersWhen
    by_ai: bool


async def read_question(
    session: AsyncSession, ask: NumbersAsk, text: str, questions: Sequence[Question]
) -> Picked | NumbersAnswer:
    """Claude's pick for words code couldn't match, inside the gate, the person's own limit and
    the wait. No database connection is held while Claude answers. A pick that isn't on this
    person's list is no pick."""
    can = listed(questions)
    gate = await may_ask(session, ask.settings, "ask_numbers", now=ask.now)
    if not gate.ok:
        return plain_answer("limit", AI_LIMIT, can_answer=can)
    who = str(ask.auth.user.id) if ask.auth is not None else "everyone"
    hit = pick_limit(ask.app).check(who, ask.now)
    if hit != "ok":
        words = TOO_MANY_TODAY if hit == "day" else TOO_FAST
        return plain_answer("limit", words, can_answer=can)
    if session.in_transaction():
        await session.rollback()  # it only read: no connection waits on Claude
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    task = ai_task_settings(ask.settings, ASK_NUMBERS)
    started = time.monotonic()
    try:
        budget.check()
        claude = claude_of(ask.app)
        async with asyncio.timeout(PICK_SECONDS):
            reply = await claude.ask(
                system=prompt().text,
                prompt=request_text(text, questions),
                form=NumbersPick,
                model=task.model,
                effort=task.effort,
                max_continues=0,  # no web tools, so no paused turn to resume
                max_tokens=task.max_tokens,
                thinking=task.thinking,
            )
    except TimeoutError:
        log.warning("ask_numbers_failed", extra={"why": "timeout"})
        return plain_answer("failed", TOO_SLOW, can_answer=can)
    except DailyLimitReached:
        log.info("ask_numbers_failed", extra={"why": "daily limit"})
        return plain_answer("limit", AI_LIMIT, can_answer=can)
    except (BudgetSpent, ClaudeError) as error:  # their words hold nothing from the question
        log.warning("ask_numbers_failed", extra={"why": str(error)})
        return plain_answer("failed", NOT_READ, can_answer=can)
    budget.record(reply)
    # No subject: the request log keeps no question's words.
    log_reply(session, reply, app=APP, step=ASK_NUMBERS_STEP, prompt_version=prompt().version)
    await session.commit()
    answer = reply.parsed
    found = by_key(answer.question, questions) if answer is not None else None
    log.info(
        "ask_numbers_read",
        extra={
            "ms": round((time.monotonic() - started) * 1000),
            "cost_usd": str(reply.cost_usd),
            "fits": answer is not None,
            "question": found.key if found is not None else NONE,
        },
    )
    if answer is None:
        return plain_answer("failed", NOT_READ, can_answer=can)
    if found is None:
        return plain_answer("not_on_list", NOT_ON_LIST, can_answer=can)
    return Picked(found, answer.scope, answer.when, by_ai=True)


# --- The number, from the report's own count -----------------------------------------------------


def sentence(text: str) -> str:
    text = text.strip()
    return text if text.endswith((".", "!", "?")) else f"{text}."


def card_of(dashboard: DashboardOut, key: str) -> KpiOut | None:
    return next((card for card in dashboard.kpis if card.key == key), None)


def week_ago_text(card: KpiOut) -> str | None:
    """The card's number a week ago, from its own trend. None: it isn't kept for then."""
    then = card.trend[-2].value if len(card.trend) >= 2 else None
    return amount_text(card.unit, then) if then is not None else None


def number_words(card: KpiOut, when: NumbersWhen, who: str) -> tuple[str, str | None]:
    """The answer's sentence and the number in it, all from the card."""
    if when == "now":
        tail = f"{card.period}, {who[0].lower()}{who[1:]}" if card.period else who
        return f"{card.name}: {card.value_text}. {tail}", card.value_text
    then = week_ago_text(card)
    if then is None:
        return (
            f"We don't keep what {card.name} was a week ago. Today: {card.value_text}. {who}",
            None,
        )
    return f"{card.name} a week ago: {then}. Today: {card.value_text}. {who}", then


def card_lines(card: KpiOut) -> list[str]:
    """More from the card, under the answer: its target, its change and its status."""
    return [
        sentence(line) for line in (card.target_line, card.change_line, card.status_word) if line
    ]


async def count_answer(
    session: AsyncSession, ask: NumbersAsk, picked: Picked, can: Sequence[NumbersQuestion]
) -> NumbersAnswer:
    """The picked question's answer, from the report's own count for this person."""
    question = picked.question
    module = find(question.module, MODULES)
    if module is None:
        return plain_answer("failed", NOT_SHOWN, can_answer=can)
    access = AppAccess(auth=ask.auth, every=())
    scope = picked.scope
    more: list[str] = []
    if scope == "me":
        why = team_only(module.title) if "me" not in module.scopes else service.just_me_note(access)
        if why is not None:
            scope = "team"
            more.append(why)
    specs = list(getattr(ask.app.state, "apps", []))
    try:
        dashboard = await service.counted(
            module,
            cache=report_cache(ask.app),
            session=session,
            specs=specs,
            settings=ask.settings,
            now=ask.now,
            scope=scope,
            owner_id=service.my_owner(access) if scope == "me" else None,
            visible=[shown.key for shown in service.visible(ask.auth)],
            projects=service.projects_of(ask.auth, specs),
        )
    except Exception:
        log.exception("ask_numbers_count_failed", extra={"question": question.key})
        await session.rollback()
        return plain_answer("failed", NOT_COUNTED, can_answer=can)
    who = JUST_ME if scope == "me" else WHOLE_TEAM
    card: KpiOut | None = None
    value_text: str | None = None
    when: NumbersWhen = "now"  # a report's own question is always as it stands
    if question.kpi is None:
        text = dashboard.answer.line
        if picked.when == "week_ago":
            # Only a card has a trend: say that this is today's, never pass it off as last week's.
            text = f"{TODAY_ONLY} {sentence(text)}"
    else:
        card = card_of(dashboard, question.kpi)
        if card is None:
            return plain_answer("failed", NOT_SHOWN, can_answer=can)
        when = picked.when
        text, value_text = number_words(card, when, who)
    return NumbersAnswer(
        status="answered",
        text=text,
        question=question.key,
        asked=question.words,
        name=card.name if card is not None else None,
        value_text=value_text,
        period=card.period if card is not None else None,
        scope=scope,
        when=when,
        lines=[*(card_lines(card) if card is not None and when == "now" else []), *more],
        report=module.title,
        link=f"/reporting/{module.key}" + ("?scope=me" if scope == "me" else ""),
        can_answer=list(can),
        ai_picked=picked.by_ai,
    )


# --- The two doors -------------------------------------------------------------------------------


async def answer_question(
    session: AsyncSession,
    ask: NumbersAsk,
    *,
    question: str | None = None,
    scope: NumbersScope | None = None,
    when: NumbersWhen | None = None,
) -> NumbersAnswer:
    """One question's answer (see the module text). `question`: a key picked from the list,
    which needs no reading. `scope` and `when`: the page's own choice, which wins over what the
    words say. It never raises for a question it can't answer: the answer says so."""
    mine = allowed(ask.auth, ask.app)
    if not mine:
        return plain_answer("no_access", NO_ACCESS)
    if not ask.settings.ai_ask_numbers_enabled:
        return plain_answer("off", OFF)
    can = listed(mine)
    found = by_key(question, mine) if question is not None else None
    text = clean(ask.text) if question is None else ""
    if question is None and text:
        found = match(text, mine)
    if found is not None:
        picked = Picked(found, scope or "team", when or "now", by_ai=False)
    elif not text:  # a key that isn't on this person's list, or no words left to read
        return plain_answer("not_on_list", NOT_ON_LIST, can_answer=can)
    elif not may_type(ask.auth):  # a Viewer's own words that code couldn't match: no AI request
        return plain_answer("not_on_list", VIEWER_PICKS, can_answer=can)
    else:
        read = await read_question(session, ask, text, mine)
        if isinstance(read, NumbersAnswer):
            return read
        picked = Picked(read.question, scope or read.scope, when or read.when, by_ai=True)
    return await count_answer(session, ask, picked, can)


async def answer_for_hook(session: AsyncSession, ask: NumbersAsk) -> NumbersAnswer:
    """Core's hook (`AppSpec.number_questions`): the Assistant's door."""
    return await answer_question(session, ask)


# --- The route's shapes --------------------------------------------------------------------------


class NumbersListOut(OutModel):
    """What Ask your numbers can answer for me (PLAN-V35 T5-5)."""

    # Added in PLAN-V35 T5-7: the API always sends it, and the website's types leave it optional.
    model_config = ConfigDict(json_schema_extra=optional_in_types("can_type"))

    title: str = Field(examples=["Ask your numbers"])
    lead: str = Field(
        description="The line above the list", examples=["I can answer questions like…"]
    )
    enabled: bool = Field(
        description="False: it is switched off, so the page shows no box, or `note` in its place"
    )
    note: str | None = Field(description="Why it can't be used, in plain words. Empty when it can")
    questions: list[NumbersQuestion] = Field(
        description="The questions I may ask, by my Reporting ticks, in the reports' order"
    )
    just_me: bool = Field(description="My own numbers can be asked for (my account's HubSpot user)")
    text_max: int = Field(description="A question's longest, in characters", examples=[300])
    can_type: bool = Field(
        description="I may type a question in my own words (PLAN-V35 T5-7). False for a Viewer, "
        "who picks from `questions` only: the page then shows no text box, and typed words "
        "that code can't match come back `not_on_list` with words that say so"
    )


class NumbersAskIn(BaseModel):
    """One question for Ask your numbers: in my own words, or picked from the list."""

    model_config = ConfigDict(extra="forbid")

    text: str | None = Field(
        default=None,
        max_length=TEXT_MAX,
        description="The question in my own words. Leave out when `question` is given",
        examples=["How many first meetings have we booked?"],
    )
    question: str | None = Field(
        default=None,
        max_length=64,
        pattern=r"^[a-z_]+\.[a-z_]+$",
        description="A question's key from the list: answered without AI. It wins over `text`",
        examples=["bd.first_meetings"],
    )
    scope: NumbersScope | None = Field(
        default=None,
        description="team or me. Left out: the whole team, unless the words ask for my own",
    )
    when: NumbersWhen | None = Field(
        default=None,
        description="now or week_ago. Left out: now, unless the words ask for a week ago",
    )

    @model_validator(mode="after")
    def _something_asked(self) -> "NumbersAskIn":
        if self.question is None and not (self.text or "").strip():
            raise ValueError("Type a question, or pick one from the list.")
        return self


def list_for(auth: AuthContext | None, *, enabled: bool, app: Any = None) -> NumbersListOut:
    """The list for this person. Free: no count and no Claude request."""
    mine = allowed(auth, app)
    note = None if enabled else OFF
    if not mine:
        note = NO_ACCESS
    return NumbersListOut(
        title=TITLE,
        lead=LEAD,
        enabled=enabled and bool(mine),
        note=note,
        questions=listed(mine) if enabled else [],
        just_me=service.just_me_note(AppAccess(auth=auth, every=())) is None,
        text_max=TEXT_MAX,
        can_type=may_type(auth),
    )
