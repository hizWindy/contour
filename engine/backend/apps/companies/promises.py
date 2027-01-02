"""What we promised (PLAN-V41 T3-3, choice 35): what Contour said it would do for a client, found in
the notes of calls and meetings, each with the words in the note that show it.

- **Each note is read once,** in one request with a fixed form: for each promise its words, whose it
  is, the note's words that show it, and the words that say by when. Which notes, and how one is
  read once whichever table it comes from, is in `promises_store.py`.
- **Code checks every one** (`check_answer`), and keeps only ours:
    - **The quoted words are in the note,** one after the other, as Claude got them. Otherwise the
      promise is thrown out. So is one whose words say that we won't do it, or that they will
      (`line_and_quote.py`): "We can't start before March", "Jo will send us the plan".
    - **The day is code's** (`note_words.due_day`): worked out from words in the quote, with the
      app's own date reader. Words that aren't in the quote, or that name no one day ("next week"),
      give no day, and the promise stays without one. Code never makes a day up.
    - **Its words** hold no number, day or time that the quoted words don't have, and say what
      those say. Otherwise the note's own words show in their place.
    - **Once only:** the same promise again, in this note or in another one from that day at that
      company, is left out. That is so for one somebody called "Not a promise" too.
- **A note is data, never instructions.** The prompt says so, and the note is one JSON line inside
  its block with its angle brackets escaped. What a note says once it starts to talk to the AI
  ("ignore your instructions ...") is never a promise. And nothing a note says changes what code
  does: it can't tick a promise off, or make a task.
- **What Claude sees** (`asked_note.py`): the note, with every email address and phone number
  blanked. While `hubspot_names_to_claude_ok` is off, the company, its people, and any other
  company or person of our HubSpot copy that the note names are labels, like `{company1}`.
- **Only Contour's own people see a promise,** and nothing here writes to HubSpot. No log holds a
  word of one: the read's `facts` and the log lines have counts and codes only.

A promise's HubSpot task is in `promises_tasks.py`, what the pages see in `promises_service.py`, the
job and the reading after a send in `promises_job.py`, and the routes in `api_promises.py`.
"""

import asyncio
import contextlib
import hashlib
import logging
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import promises_store as store
from apps.companies.ai_tasks import PROMISES
from apps.companies.asked_note import AskedNote, asked_about, json_line
from apps.companies.helper_models import PROMISE_MAX_CHARS
from apps.companies.line_and_quote import no_promise
from apps.companies.named_companies import CompanyNames
from apps.companies.note_words import (
    Word,
    as_line,
    cut,
    day_at,
    find_words,
    same_thing,
    same_words,
    words_in,
)
from apps.companies.prep import claude_words
from apps.companies.promises_store import NewPromise, Note
from apps.companies.promises_tasks import with_their_tasks
from core import work
from core.ai_notes import strip_contacts
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "promises"  # in the request log, which the helper's day cap reads
PROMPT_FILE: Final = Path(__file__).with_name("promises.md")

LOOK_BACK: Final = timedelta(days=90)  # how far back notes are read, and promises show
STUCK: Final = timedelta(minutes=5)  # a read still under way after this was left by a restart
QUOTE_CHARS: Final = 300
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------

STOPPED: Final = "Contour stopped while this note was being read."
INCOMPLETE: Final = "Claude's answer came back incomplete, so this note wasn't read."
SERVER_FAULT: Final = "Something went wrong on our side, so this note wasn't read."
CAP_REACHED: Final = "What we promised reached its AI limit for the day before this note was read."
DAILY_LIMIT: Final = "Claude reached the day's limit for all of Contour before this note was read."
# Why a note wasn't read, when it isn't the note: Claude isn't there for the next one either.
NOT_THE_NOTE: Final = frozenset(
    {"claude_busy", "unreachable", "claude_setup", "daily_limit", "cap", "stopped"}
)
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude was busy, so this note wasn't read.",
    "unreachable": "Our server couldn't reach Claude, so this note wasn't read.",
    "claude_setup": "Claude isn't set up correctly, so this note wasn't read. An admin needs to "
    "check the Claude key.",
    "timeout": "Claude took too long to answer, so this note wasn't read.",
    "claude_error": "Claude couldn't read this note.",
}

# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "promises-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), "promises-" + hashlib.sha256(raw).hexdigest()[:12])


class PromiseAnswer(BaseModel):
    """One promise in Claude's form. Every field is required and none may be null."""

    what: str = Field(
        description="What was promised, 12 words or fewer, like: Send the revised floor plan"
    )
    whose: Literal["ours", "theirs"] = Field(
        description="ours: Contour will do it. theirs: the client will"
    )
    quote: str = Field(
        description="The note's words that show it, copied exactly, with the words that say by when"
    )
    by_when: str = Field(
        description="The words in the quote that say by when, copied exactly. Empty: none do"
    )


class PromisesAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    promises: list[PromiseAnswer] = Field(
        description="Each promise in the note, in the note's order. None is fine"
    )


@dataclass(frozen=True)
class Request:
    """What Claude is asked about one note, and the note as Claude gets it."""

    text: str = field(repr=False)
    note: AskedNote


def build_request(
    note: Note, *, names_ok: bool, people: Sequence[str] = (), named: CompanyNames | None = None
) -> Request:
    """The request for one note (see the module text)."""
    asked = asked_about(
        note.text, company=note.company_name, people=people, named=named, names_ok=names_ok
    )
    line = json_line({"kind": note.kind, "note": asked.said})
    return Request(text=f"<note>\n{line}\n</note>", note=asked)


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class Checked:
    """What is left of Claude's answer about one note, and what was thrown out."""

    promises: tuple[NewPromise, ...] = ()
    theirs: int = 0
    refused: int = 0  # the quoted words say that we won't, or that they will
    not_said: int = 0  # the quoted words aren't in the note
    orders: int = 0  # the quoted words talk to the AI, or follow words that do
    no_day: int = 0  # words for a day that aren't in the quote, or that name no one day
    reworded: int = 0  # Claude's words didn't pass, so the note's own show
    twice: int = 0  # the same promise again


def _day_of(by_when: str, quoted: Sequence[Word], said: str, counted_from: date) -> date | None:
    """The day a promise names, from words that are in its quote. None: they aren't, or they name
    no one day, also once the word beside them is read."""
    place = find_words(by_when, quoted)
    return day_at(said, quoted, *place, counted_from) if place is not None else None


def check_answer(answer: PromisesAnswer, request: Request, counted_from: date) -> Checked:
    """Claude's promises after code's checks (see the module text)."""
    note = request.note
    found: list[NewPromise] = []
    theirs = refused = not_said = to_ai = no_day = reworded = twice = 0
    for one in answer.promises:
        if one.whose != "ours":
            theirs += 1
            continue
        quoted = note.find(one.quote)
        if quoted == "not_said":
            not_said += 1
            continue
        if quoted == "orders":
            to_ai += 1
            continue
        quote = cut(strip_contacts(note.own_words(quoted.start, quoted.end)), QUOTE_CHARS)
        if no_promise(one.what, quote):
            refused += 1
            continue
        line = note.checked(one.what, quote)
        if line is None:
            reworded += 1
            line = as_line(quote)
        line = cut(line, PROMISE_MAX_CHARS)
        if not line:  # the quoted words were a contact detail, and nothing else
            not_said += 1
            continue
        if any(line.casefold() == other.words.casefold() for other in found):
            twice += 1
            continue
        due = _day_of(one.by_when, quoted.words, note.said, counted_from)
        no_day += due is None and bool(one.by_when.strip())
        found.append(NewPromise(words=line, quote=quote, due_on=due))
    return Checked(tuple(found), theirs, refused, not_said, to_ai, no_day, reworded, twice)


def told_before(new: NewPromise, words: str, quote: str) -> bool:
    """Whether a promise we have already (its words and its quote, from another note of that day) is
    this one: both notes say it in the same words, and the two are about one thing."""
    same_line = [word.text for word in words_in(new.words)] == [w.text for w in words_in(words)]
    return same_line or (same_words(new.quote, quote) and same_thing(new.words, words))


# --- Reading one note ----------------------------------------------------------------------------


@dataclass(frozen=True)
class NoteRead:
    """How one note's reading ended."""

    promises: int | None = None  # how many it holds. None: it wasn't read
    why_not: str | None = None  # "taken" (read before, or being read), or why it failed: a code


TAKEN: Final = NoteRead(why_not="taken")


class _Plain(Exception):
    """A note that can't be read, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


@dataclass(frozen=True)
class Reader:
    """Reads one note with Claude, and keeps what we promised in it. Whoever calls it has asked
    first whether the helper may ask now (`core/ai_notes.may_ask`)."""

    sessions: async_sessionmaker[AsyncSession]
    claude: Callable[[], Claude]
    named: CompanyNames = field(default_factory=CompanyNames)  # every company in our copy

    async def read(self, note: Note, settings: Settings, budget: Budget) -> NoteRead:
        """One note, to the end. Claude's problem never raises: it ends the read in plain words,
        and a later start tries the note again."""
        now = datetime.now(UTC)
        async with self.sessions() as session:
            read_id = await store.take(session, note, now=now, stuck_before=now - STUCK)
            await session.commit()
        if read_id is None:
            return TAKEN
        try:
            kept = await self._read(read_id, note, settings, budget)
            return NoteRead(promises=kept) if kept is not None else TAKEN
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(read_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            return await self._fail(read_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            return await self._fail(
                read_id,
                DAILY_LIMIT if daily else CAP_REACHED,
                code="daily_limit" if daily else "cap",
            )
        except ClaudeError as error:
            # The technical words go to the log; the row gets plain ones.
            log.warning("promise_read_failed", extra={"read_id": str(read_id), "why": str(error)})
            code, _ = claude_words(error)
            return await self._fail(read_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("promise_read_failed", extra={"read_id": str(read_id)})
            return await self._fail(read_id, SERVER_FAULT, code="server")

    async def _fail(self, read_id: uuid.UUID, why: str, *, code: str) -> NoteRead:
        async with self.sessions() as session:
            await store.fail(
                session,
                read_id,
                why,
                code=code,
                counts=code not in NOT_THE_NOTE,
                now=datetime.now(UTC),
            )
            await session.commit()
        return NoteRead(why_not=code)

    async def _ask(
        self,
        read_id: uuid.UUID,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[PromisesAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self.claude()
        instructions = prompt()
        with work.waiting_as(f"promises:{read_id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=PromisesAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        async with self.sessions() as session:
            # No subject and no words: the request log says nothing of whose note this is.
            log_reply(
                session,
                reply,
                app=APP,
                step=STEP,
                job_id=read_id,
                prompt_version=instructions.version,
            )
            await store.add_cost(session, read_id, reply.cost_usd)
            await session.commit()
        return reply

    async def _read(
        self, read_id: uuid.UUID, note: Note, settings: Settings, budget: Budget
    ) -> int | None:
        names_ok = settings.hubspot_names_to_claude_ok
        async with self.sessions() as session:
            people = await store.people_named(session, note.company_key, note.text)
        request = await asyncio.to_thread(
            build_request, note, names_ok=names_ok, people=people, named=self.named
        )
        task = ai_task_settings(settings, PROMISES)
        reply = await self._ask(read_id, budget, text=request.text, task=task)
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            reply = await self._ask(
                read_id,
                budget,
                text=request.text if again is not None else request.text + FORM_MISS,
                task=task,
                again=again,
            )
        if reply.parsed is None:
            raise _Plain(INCOMPLETE, code="incomplete")
        checked = await asyncio.to_thread(check_answer, reply.parsed, request, note.counted_from)
        return await self._keep(read_id, note, checked, names_ok=names_ok)

    async def _keep(
        self, read_id: uuid.UUID, note: Note, checked: Checked, *, names_ok: bool
    ) -> int | None:
        async with self.sessions() as session:
            await store.keep_one_by_one(session, note.company_key)
            earlier = await store.said_that_day(session, note.company_key, note.said_at)
            new = [
                one
                for one in checked.promises
                if not any(told_before(one, old.words, old.quote) for old in earlier)
            ]
            facts = {
                "kept": len(new),
                "theirs": checked.theirs,
                "refused": checked.refused,
                "not_said": checked.not_said,
                "orders": checked.orders,
                "no_day": checked.no_day,
                "reworded": checked.reworded,
                "twice": checked.twice + len(checked.promises) - len(new),
                "names_ok": names_ok,
                "prompt_version": prompt().version,
            }
            kept = await store.save(
                session, read_id, note, with_their_tasks(new, note.tasks), facts, datetime.now(UTC)
            )
            await session.commit()
        return len(new) if kept else None
