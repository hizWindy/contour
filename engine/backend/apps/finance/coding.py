"""Suggested codes for card lines (PLAN-V35 T3-3, choice 23): code's own rule first, then Claude.

- **Code's own rule** (free, always on): a line gets, as a sure suggestion, the account its
  merchant was last coded to (`line_store.suggest_by_rule`). It runs when a statement is loaded
  and before Claude is asked. With AI off or failing, this still works.
- **Claude** suggests for the lines left, in batches of 50, in the background. A person starts it
  (a load, or Suggest codes), so it is People work that waits behind the lane's other requests
  (PLAN-V36 choice 4): its start's check and its batches read the same part of the daily limit.
  Each line comes back **sure** with a code, or with **one question and two one-click answers**,
  each answer an account. A line Claude has no idea about gets nothing.
- **What Claude gets** (`build_request`): each line's date, description and amount, and the
  account list (code, name, kind). **Never a card holder and never a card number**: the card
  holder column isn't read here at all, a card number was cut to its last 4 digits when the file
  was loaded and is cut again here, and any email address or phone number in a description is
  blanked.
- **Lines are data, never instructions.** The prompt says so; each line is one JSON line inside
  `<lines>` with its angle brackets escaped, so it can't close its block; and nothing a line
  says changes what code does with the answer. A suggestion only ever becomes a suggestion: a
  person confirms it.
- **The checks on the answer** (`check_answer`): an `id` that isn't in the batch, or comes twice,
  is refused. **A code that isn't on the account list, or was switched off, is refused, and the
  line stays To code with no suggestion.** A question needs two different accounts from the
  list. Its words go through the number check (`core/ai_notes.check_lines`) against that line's
  own date, description and amount; a question with a made-up number, an email address or a
  phone number is replaced by code's own question. So is one that holds a link, a site's
  address that isn't in the line's own description, `<` or `>`, or more words than one short
  question needs (`plain_question`): it shows as plain text and nothing runs, but it could
  read like an instruction to follow.
- **The gate** (`core/ai_notes.may_ask`, before every batch): off by default
  (`ai_card_coding_enabled`), its own cap for the day, and the daily limit. Each request's cost
  goes in the request log (step `card_coding`), which the caps read.
- **If Claude fails**, the statement says why in one plain line, the suggestions made so far
  stay, and every line can still be coded by hand.
- **Once.** A statement's suggestions are marked running by one guarded statement, so two clicks
  ask Claude once. A run a restart left behind can be started again.
- **Once a day for a line Claude couldn't place** (`asked_already`). No column says a line was
  asked and got nothing, so the statement's last run says it: when that run asked about every
  line left, today (Melbourne), a new run asks only about the lines changed since it started.
  A new account list, a changed line or the next day asks again. A run that skipped lines and
  asked nothing says so in one line.

The prompt is `card_coding.md`; its version changes with every edit of the file.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import re
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, cast

import anthropic
from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.finance import account_store, line_store, statement_store
from apps.finance.ai_tasks import CARD_CODING
from apps.finance.card_csv import mask_cards
from apps.finance.schemas import to_dollars
from apps.finance.tables import LIMITS, CardAccount, CardLine, CardStatement
from core import work
from core.ai_notes import Facts, Gate, check_lines, may_ask, strip_contacts
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.api.errors import Problem
from core.claim_flags import melbourne_day
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import (
    Claude,
    ClaudeError,
    ClaudeRefused,
    ClaudeUnavailable,
    Reply,
    SecondTry,
    after_cut_off,
    get_claude,
)
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.runs.types import BACKGROUND_PLACES
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "finance"
STEP: Final = "card_coding"  # in the request log, which the day cap reads
PROMPT_FILE: Final = Path(__file__).with_name("card_coding.md")
BATCH: Final = 50  # choice 23
STUCK_SECONDS: Final = 90  # a run with nothing behind it for this long was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
QUESTION_MAX: Final = LIMITS["line.question"]
CODE_QUESTION: Final = "Which of these two accounts is it?"  # code's own, when Claude's is cut
# A link, a path on a site, or markup: never part of one short question for a person.
_LINK: Final = re.compile(r"://|www\.|[<>]|\]\(|[\w-]\.[A-Za-z]{2,24}/", re.IGNORECASE)
# A site's address, like sample.com.au. The line's own shop may be written as one.
_SITE: Final = re.compile(r"(?<![\w.@-])(?:[\w-]+\.)+[A-Za-z]{2,24}(?![\w-])")

# --- Words for a person (plain words: never a setting's name) -------------------------------------

AI_OFF: Final = (
    "AI suggestions are switched off, so lines only get the code their merchant got last time. "
    "An admin can switch them on in Admin, Settings."
)
CAP_REACHED: Final = (
    "Card coding has reached its AI limit for today, so the lines left have no suggestion. Code "
    "them by hand, or ask again tomorrow."
)
DAILY_LIMIT: Final = (
    "Claude has reached today's limit for all of Contour, so the lines left have no suggestion. "
    "Code them by hand, or ask again tomorrow."
)
NO_ACCOUNTS: Final = "Load the account list first, so there are accounts to suggest."
ASKED_TODAY: Final = (
    "AI was asked about the lines that are left earlier today and had no suggestion, so it "
    "wasn't asked again. Code them by hand."
)
STOPPED: Final = (
    "Contour stopped while AI was suggesting codes. Code the lines by hand, or ask again."
)
INCOMPLETE: Final = (
    "Claude's answer came back incomplete, so some lines have no suggestion. Code them by hand, "
    "or ask again."
)
SERVER_FAULT: Final = (
    "Something went wrong on our side while AI was suggesting codes. Code the lines by hand, or "
    "ask again."
)
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude was busy, so some lines have no suggestion. Code them by hand, or ask "
    "again.",
    "unreachable": "Our server couldn't reach Claude, so some lines have no suggestion. Code "
    "them by hand, or ask again.",
    "claude_setup": "Claude isn't set up correctly, so no codes were suggested. An admin needs "
    "to check the Claude key.",
    "timeout": "Claude took too long to answer, so some lines have no suggestion. Code them by "
    "hand, or ask again.",
    "claude_error": "Claude couldn't suggest codes just now. Code the lines by hand, or ask again.",
}
GATE_WORDS: Final = {"off": AI_OFF, "cap": CAP_REACHED, "daily_limit": DAILY_LIMIT}


def gate_words(gate: Gate) -> str | None:
    """Why Claude may not be asked now, in Card coding's own words. None while it may."""
    return None if gate.ok else GATE_WORDS.get(gate.code, SERVER_FAULT)


def claude_code(error: ClaudeError) -> str:
    """Which plain line a Claude error gets: read from what went wrong, never from the error's
    own words, which may name a setting or a file."""
    cause = error.__cause__
    if isinstance(error, ClaudeRefused):
        return "claude_error"
    if isinstance(error, ClaudeUnavailable):
        if isinstance(cause, anthropic.APIConnectionError) and not isinstance(
            cause, anthropic.APITimeoutError
        ):
            return "unreachable"
        return "claude_setup"
    if isinstance(cause, anthropic.APITimeoutError):
        return "timeout"
    if isinstance(cause, anthropic.RateLimitError) or (
        isinstance(cause, anthropic.APIStatusError) and cause.status_code in (503, 529)
    ):
        return "claude_busy"
    return "claude_error"


# --- The prompt and the form ---------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "card-coding-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(
        raw.decode("utf-8").strip(), "card-coding-" + hashlib.sha256(raw).hexdigest()[:12]
    )


class LineAnswer(BaseModel):
    """One line in Claude's form. Every field is required and none may be null."""

    id: str = Field(description="The line's id, exactly as it is in the list, like L7.")
    sure: bool = Field(description="True when one account clearly fits.")
    code: str = Field(description="When sure: the account's code from the list. Else empty.")
    question: str = Field(description="When not sure: one short question. Else empty.")
    answer_a: str = Field(description="When not sure: the first answer's account code.")
    answer_b: str = Field(description="When not sure: the second answer's account code.")


class CardCodingAnswer(BaseModel):
    """Claude's form: one entry for each line it was given (core.claude.forms)."""

    lines: list[LineAnswer] = Field(description="One entry a line, each by its id.")


@dataclass(frozen=True)
class Suggestion:
    """A checked suggestion for one line, as the line keeps it."""

    kind: str  # sure or question
    code: str | None = None
    question: str | None = None
    answer_a: str | None = None
    answer_b: str | None = None

    def values(self) -> dict[str, Any]:
        return {
            "suggestion": self.kind,
            "suggested_code": self.code,
            "question": self.question,
            "answer_a_code": self.answer_a,
            "answer_b_code": self.answer_b,
        }


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one batch, and what code needs to check the answer."""

    text: str
    listed: Mapping[str, uuid.UUID]  # each id Claude may answer with, and its line
    codes: Mapping[str, str]  # each account code in lower case, and the code as the list has it
    facts: Mapping[str, Facts]  # by id: the numbers and the day that line was given
    said: Mapping[str, str]  # by id: the description that line was given


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def said_description(description: str) -> str:
    """A line's description as Claude gets it: any card number cut to its last 4 digits (again),
    and any email address or phone number blanked."""
    return " ".join(strip_contacts(mask_cards(description)).split())


def build_request(lines: Sequence[CardLine], accounts: Sequence[CardAccount]) -> Request:
    """The request for one batch (see the module text). Only the date, the description and the
    amount of a line go in: never its card holder, its note or who coded what."""
    listed: dict[str, uuid.UUID] = {}
    facts: dict[str, Facts] = {}
    said: dict[str, str] = {}
    line_rows: list[str] = []
    for number, line in enumerate(lines, start=1):
        key = f"L{number}"
        description = said_description(line.description)
        amount = f"{to_dollars(line.amount_cents)}"
        listed[key] = line.id
        facts[key] = Facts.of(description, amount, days=[line.spent_on])
        said[key] = description
        line_rows.append(
            _json_line(
                {
                    "id": key,
                    "date": line.spent_on.isoformat(),
                    "description": description,
                    "amount": amount,
                }
            )
        )
    account_rows = [
        _json_line(
            {"code": account.code, "name": account.name}
            | ({"kind": account.kind} if account.kind else {})
        )
        for account in accounts
    ]
    text = "\n\n".join(
        [
            "<accounts>\n" + "\n".join(account_rows) + "\n</accounts>",
            "<lines>\n" + "\n".join(line_rows) + "\n</lines>",
        ]
    )
    codes = {account.code.lower(): account.code for account in accounts}
    return Request(text=text, listed=listed, codes=codes, facts=facts, said=said)


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class CheckedAnswer:
    suggestions: Mapping[uuid.UUID, Suggestion]  # by line: what passed
    refused: int  # ids that aren't in the batch, or came twice
    dropped: int  # a code that isn't on the list, or a question without two accounts
    unsure: int  # lines Claude left with no suggestion


def plain_question(words: str, description: str) -> bool:
    """One short question in plain words: no longer than a question is kept, and no link,
    markup or site's address in it, unless the site is in the line's own description."""
    if len(words) > QUESTION_MAX or _LINK.search(words):
        return False
    known = description.lower()
    return all(site.lower() in known for site in _SITE.findall(words))


def _question(words: str, facts: Facts, description: str) -> str:
    """Claude's question after the checks, or code's own: when it held an email address or a
    phone number (cutting one out leaves half a sentence), when it isn't one short plain
    question (`plain_question`), and when the number check leaves nothing."""
    said = " ".join(words.split())
    if " ".join(strip_contacts(said).split()) != said or not plain_question(said, description):
        return CODE_QUESTION
    checked = check_lines([said], facts, most=1, line_max=QUESTION_MAX)
    return checked.lines[0] if checked.lines else CODE_QUESTION


def check_answer(answer: CardCodingAnswer, request: Request) -> CheckedAnswer:
    """Claude's answer after code's checks (see the module text)."""
    found: dict[uuid.UUID, Suggestion] = {}
    seen: set[str] = set()
    refused = dropped = unsure = 0
    for said in answer.lines:
        key = said.id.strip().upper()
        line_id = request.listed.get(key)
        if line_id is None or key in seen:
            refused += 1  # not a line of this batch, or the same one again
            continue
        seen.add(key)
        code = request.codes.get(said.code.strip().lower())
        first = request.codes.get(said.answer_a.strip().lower())
        second = request.codes.get(said.answer_b.strip().lower())
        if said.sure:
            if code is None:
                dropped += 1  # not an account on the list: the line stays To code
                continue
            found[line_id] = Suggestion("sure", code=code)
        elif first is not None and second is not None and first != second:
            found[line_id] = Suggestion(
                "question",
                question=_question(said.question, request.facts[key], request.said[key]),
                answer_a=first,
                answer_b=second,
            )
        elif said.answer_a.strip() or said.answer_b.strip() or said.code.strip():
            dropped += 1  # a question without two different accounts from the list
        else:
            unsure += 1
    return CheckedAnswer(found, refused, dropped, unsure)


# --- Running one statement's suggestions ---------------------------------------------------------


type ClaudeSource = Callable[[], Claude]


class _Plain(Exception):
    """A run that can't go on, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


@dataclass
class Tally:
    """What one run did, for the log: counts only, never a line's words."""

    by_rule: int = 0
    asked: int = 0
    suggested: int = 0
    refused: int = 0
    dropped: int = 0
    unsure: int = 0


class CardCodingRunner:
    """Asks Claude for a statement's suggestions, and knows which statements it is working on."""

    def __init__(self, *, sessions: async_sessionmaker[AsyncSession], claude: ClaudeSource) -> None:
        self.sessions = sessions
        self._claude = claude
        self._busy: set[uuid.UUID] = set()
        self._tasks: set[asyncio.Task[None]] = set()

    def running(self, statement_id: uuid.UUID) -> bool:
        return statement_id in self._busy

    def start(
        self,
        statement_id: uuid.UUID,
        settings: Settings,
        *,
        by: uuid.UUID | None,
        asked_since: datetime | None = None,
    ) -> None:
        """Starts the run in the background. A person's load or click starts it, so it is People
        work (PLAN-V36 choice 4: its start's check and its batches read the same part of the daily
        limit), but nobody sits and waits for it, so it waits behind the lane's other requests and
        holds at most `BACKGROUND_PLACES` places, like the Assistant's research. `asked_since`:
        Claude was asked about every line left at that moment today (`asked_already`), so only
        lines changed since are asked."""
        self._busy.add(statement_id)
        mine = work.Work("people", by, behind=True, most=BACKGROUND_PLACES)
        with work.doing(mine):
            task = asyncio.create_task(
                self.run(statement_id, settings, asked_since=asked_since), name="card-coding"
            )
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def settle(self) -> None:
        """Waits for the runs that were started to end: for a test, and for a clean stop."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def run(
        self,
        statement_id: uuid.UUID,
        settings: Settings,
        *,
        now: datetime | None = None,
        asked_since: datetime | None = None,
    ) -> None:
        """One statement's suggestions to the end. It never raises: a problem ends it in plain
        words, and every line can still be coded by hand."""
        self._busy.add(statement_id)
        try:
            await self._run(statement_id, settings, now, asked_since)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._end(statement_id, "failed", STOPPED))
            raise
        except _Plain as error:
            await self._end(statement_id, "failed", error.detail)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            await self._end(statement_id, "ready", DAILY_LIMIT if daily else CAP_REACHED)
        except ClaudeError as error:
            # The technical words go to the log; the page gets plain ones.
            log.warning(
                "card_coding_failed", extra={"statement_id": str(statement_id), "why": str(error)}
            )
            await self._end(statement_id, "failed", CLAUDE_WORDS[claude_code(error)])
        except Exception:
            log.exception("card_coding_failed", extra={"statement_id": str(statement_id)})
            await self._end(statement_id, "failed", SERVER_FAULT)
        finally:
            self._busy.discard(statement_id)

    async def _end(self, statement_id: uuid.UUID, status: str, note: str | None) -> None:
        async with self.sessions() as session:
            await statement_store.end_suggesting(
                session, statement_id, status=status, note=note, now=datetime.now(UTC)
            )
            await session.commit()

    async def _ask(
        self,
        session: AsyncSession,
        statement_id: uuid.UUID,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[CardCodingAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self._claude()
        instructions = prompt()
        with work.waiting_as(f"card_coding:{statement_id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=CardCodingAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        # No subject: the request log never holds a line's words or a person.
        log_reply(
            session,
            reply,
            app=APP,
            step=STEP,
            job_id=statement_id,
            prompt_version=instructions.version,
        )
        await statement_store.add_cost(session, statement_id, reply.cost_usd)
        await session.commit()
        return reply

    async def _run(
        self,
        statement_id: uuid.UUID,
        settings: Settings,
        now: datetime | None,
        asked_since: datetime | None = None,
    ) -> None:
        tally = Tally()
        note: str | None = None
        async with self.sessions() as session:
            statement = await statement_store.get(session, statement_id)
            if statement is None or statement.suggest_status != "running":
                return
            accounts = await account_store.pickable(session)
            if not accounts:
                await statement_store.end_suggesting(
                    session, statement_id, status="ready", note=NO_ACCOUNTS, now=datetime.now(UTC)
                )
                await session.commit()
                return
            moment = now or datetime.now(UTC)
            await line_store.drop_stale_suggestions(session, statement_id, moment)
            tally.by_rule = await line_store.suggest_by_rule(session, statement_id, moment)
            await session.commit()

            task = ai_task_settings(settings, CARD_CODING)
            after_row = 0
            while True:
                lines = await line_store.without_suggestion(
                    session,
                    statement_id,
                    limit=BATCH,
                    after_row=after_row,
                    changed_after=asked_since,
                )
                if not lines:
                    break
                gate = await may_ask(session, settings, "card_coding", now=now)
                if not gate.ok:
                    note = gate_words(gate)
                    break
                after_row = lines[-1].row
                request = build_request(lines, accounts)
                await session.commit()  # nothing is held while Claude answers
                budget = Budget(cap_usd=gate.left_usd, max_searches=0)
                reply = await self._ask(session, statement_id, budget, text=request.text, task=task)
                if reply.parsed is None:
                    # One more try, if the cap allows: a cut-off at low effort, else for the form.
                    again = after_cut_off(reply)
                    reply = await self._ask(
                        session,
                        statement_id,
                        budget,
                        text=request.text if again is not None else request.text + FORM_MISS,
                        task=task,
                        again=again,
                    )
                if reply.parsed is None:
                    raise _Plain(INCOMPLETE, code="incomplete")
                checked = check_answer(reply.parsed, request)
                written = datetime.now(UTC)
                for line_id, suggestion in checked.suggestions.items():
                    tally.suggested += await line_store.set_suggestion(
                        session, line_id, suggestion.values(), written
                    )
                await session.commit()
                tally.asked += len(lines)
                tally.refused += checked.refused
                tally.dropped += checked.dropped
                tally.unsure += checked.unsure
            if (
                note is None
                and asked_since is not None
                and tally.asked == 0
                and await line_store.without_suggestion(session, statement_id, limit=1)
            ):
                note = ASKED_TODAY  # lines are left, and none was asked about again
            await statement_store.end_suggesting(
                session, statement_id, status="ready", note=note, now=datetime.now(UTC)
            )
            await session.commit()
        log.info(
            "card_coding_done",
            extra={
                "statement_id": str(statement_id),
                "by_rule": tally.by_rule,
                "asked": tally.asked,
                "suggested": tally.suggested,
                "refused": tally.refused,
                "dropped": tally.dropped,
                "unsure": tally.unsure,
            },
        )


# --- The app's parts -----------------------------------------------------------------------------


def sessions_of(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's, a test's), else the shared one,
    looked up each time."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


def runner_of(app: FastAPI) -> CardCodingRunner:
    """The app's card coding runner, made on first use."""
    runner: CardCodingRunner | None = getattr(app.state, "card_coding_runner", None)
    if runner is None:
        runner = CardCodingRunner(sessions=sessions_of(app), claude=lambda: claude_of(app))
        app.state.card_coding_runner = runner
    return runner


def is_stuck(statement: CardStatement, runner: CardCodingRunner, now: datetime) -> bool:
    """Marked running with nothing behind it: a restart left it. A run that was just marked gets
    a moment to start."""
    if statement.suggest_status != "running" or runner.running(statement.id):
        return False
    started = statement.suggest_started_at
    return started is None or now - started > timedelta(seconds=STUCK_SECONDS)


def asked_already(statement: CardStatement, now: datetime) -> datetime | None:
    """When the statement's last run of suggestions started, if that run asked Claude about
    every line that was left and it was today in Melbourne. None: ask about every line.

    A run that ended ready with no note went through every line left. One that a limit, a
    failure or the AI switch stopped has a note, and didn't. `ASKED_TODAY` is the note of a run
    that skipped every line for this same reason, so the lines it skipped were asked today too.
    """
    started = statement.suggest_started_at
    if (
        started is None
        or statement.suggest_status != "ready"
        or statement.suggest_note not in (None, ASKED_TODAY)
        or melbourne_day(started) != melbourne_day(now)
    ):
        return None
    return started


def no_accounts() -> Problem:
    return Problem(409, "Load the account list first", NO_ACCOUNTS, code="accounts_missing")


async def by_rule(session: AsyncSession, statement_id: uuid.UUID, now: datetime) -> int:
    """Code's own rule on a statement, right after it is loaded. How many lines got a
    suggestion. It commits."""
    found = await line_store.suggest_by_rule(session, statement_id, now)
    await session.commit()
    return found


async def start(
    app: FastAPI,
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    by: uuid.UUID | None,
    settings: Settings,
    now: datetime,
) -> bool:
    """Starts a statement's suggestions in the background: code's rule, then Claude while the
    gate allows. False: they are running already, so nothing new was started. 404 for a
    statement that isn't there; 409 `accounts_missing` before the account list is loaded."""
    statement = await statement_store.get(session, statement_id)
    if statement is None:
        raise Problem(
            404,
            "Statement not found",
            "That card statement isn't there any more.",
            code="statement_not_found",
        )
    if await account_store.count_active(session) == 0:
        raise no_accounts()
    runner = runner_of(app)
    stuck = is_stuck(statement, runner, now)
    asked_since = asked_already(statement, now)
    if asked_since is not None and await account_store.changed_since(session, asked_since):
        asked_since = None  # a new account list could change the answer
    started = await statement_store.start_suggesting(
        session,
        statement_id,
        by=by,
        now=now,
        stuck_since=statement.suggest_started_at if stuck else None,
        stuck=stuck,
    )
    await session.commit()
    if started:
        runner.start(statement_id, settings, by=by, asked_since=asked_since)
    return started


async def start_after_load(
    app: FastAPI,
    session: AsyncSession,
    statement_id: uuid.UUID,
    *,
    by: uuid.UUID | None,
    settings: Settings,
    now: datetime,
) -> bool:
    """After a load: asks Claude for the lines code's rule left, only when there are accounts
    and the gate allows. Otherwise nothing starts, and the page says why (`may_suggest`)."""
    if await account_store.count_active(session) == 0:
        return False
    if not (await may_ask(session, settings, "card_coding", now=now)).ok:
        return False
    return await start(app, session, statement_id, by=by, settings=settings, now=now)


async def may_suggest(
    session: AsyncSession, settings: Settings, now: datetime
) -> tuple[bool, str | None]:
    """Whether Claude may be asked now, and if not, why in one plain line."""
    gate = await may_ask(session, settings, "card_coding", now=now)
    return gate.ok, gate_words(gate)
