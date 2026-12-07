"""Asks Claude for one saved note of a report (PLAN-V35 T5-4 and T5-6, choices 31, 32 and 38).

What changed (`notes.py`) and Leads that worked (`leads_worked.py`) work the same way, so they
share this:

1. **Code's own lines are saved first** (`note_store.add`, one row a report, kind and period), so
   there is always something to show: while Claude writes, when the helper is off or at a cap,
   and when Claude fails.
2. **The gate** (`core/ai_notes.may_ask`): while the helper is off, at its cap for the day, or
   past the daily limit, no request is made. The note is ready with code's lines, and says why in
   one plain line.
3. **One request,** with no web tools, inside what is left of the helper's cap. An answer that
   doesn't fit the form is asked for once more.
4. **The helper's own check** (`NoteRequest.keep`) reads Claude's answer: the number check on its
   lines, and its picks against code's own list. With no line left, code's lines stay.
5. **It never raises.** A problem ends the note in plain words, and code's lines stay. The
   technical words go to the log, with the note's id and never a name.

No database connection is held while Claude answers.
"""

import asyncio
import contextlib
import hashlib
import logging
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Final, cast

import anthropic
from fastapi import FastAPI
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.dashboards import note_store as store
from apps.dashboards.ai_tasks import APP
from core import work
from core.ai_notes import HELPERS, HelperKey, may_ask
from core.ai_tasks import AITask, AITaskSettings, ai_task_settings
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
from core.searches.service import log_reply

log = logging.getLogger(__name__)

STUCK_MINUTES: Final = 5  # a note still waiting for Claude after this was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------

OURS: Final = "so these lines are from our own count"
STOPPED: Final = f"Contour stopped while AI was writing, {OURS}."
STUCK: Final = f"Contour restarted while AI was writing, {OURS}."
INCOMPLETE: Final = f"Claude's answer came back incomplete, {OURS}."
SERVER_FAULT: Final = f"Something went wrong on our side while AI was writing, {OURS}."
NOTHING_KEPT: Final = f"AI's lines didn't pass our checks, {OURS}."
DAILY_LIMIT: Final = (
    f"Claude has reached today's limit for all of Contour, {OURS}. It starts again tomorrow."
)
CLAUDE_WORDS: Final = {
    "claude_busy": f"Claude was busy, {OURS}.",
    "unreachable": f"Our server couldn't reach Claude, {OURS}.",
    "claude_setup": (
        f"Claude isn't set up correctly, {OURS}. An admin needs to check the Claude key."
    ),
    "timeout": f"Claude took too long to answer, {OURS}.",
    "claude_error": f"Claude couldn't write this, {OURS}.",
}


def cap_reached(helper: HelperKey) -> str:
    return f"{HELPERS[helper].name} has reached its AI limit for today, {OURS}."


def claude_code(error: ClaudeError) -> str:
    """Which of `CLAUDE_WORDS` a Claude error is: read from what went wrong, never from the
    error's own words, which may name a setting or a file."""
    cause = error.__cause__
    if isinstance(error, ClaudeRefused):
        return "claude_error"
    if isinstance(error, ClaudeUnavailable):
        connection = isinstance(cause, anthropic.APIConnectionError)
        if connection and not isinstance(cause, anthropic.APITimeoutError):
            return "unreachable"
        return "claude_setup"
    if isinstance(cause, anthropic.APITimeoutError):
        return "timeout"
    if isinstance(cause, anthropic.RateLimitError) or (
        isinstance(cause, anthropic.APIStatusError) and cause.status_code in (503, 529)
    ):
        return "claude_busy"
    return "claude_error"


# --- A prompt file -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


def read_prompt(path: Path, name: str) -> Prompt:
    """The instructions in a file. The version changes with every edit of the file."""
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), f"{name}-{hashlib.sha256(raw).hexdigest()[:12]}")


# --- One request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Kept:
    """What is left of Claude's answer after the helper's own checks."""

    lines: tuple[str, ...]  # its lines that passed the number check. None left: code's stay
    extra: Mapping[str, Any] = field(default_factory=dict)  # its picks that passed, for `extra`
    dropped: int = 0  # sentences and picks thrown out


@dataclass(frozen=True)
class NoteRequest[F: BaseModel]:
    """What Claude is asked for one note, and how its answer is checked."""

    helper: HelperKey
    task: AITask
    prompt: Prompt
    text: str
    form: type[F]
    keep: Callable[[F], Kept]

    @property
    def step(self) -> str:
        """Its step in the request log, which the helper's day cap adds up."""
        return self.task.steps[0]


type ClaudeSource = Callable[[], Claude]


class _Plain(Exception):
    """A note that can't go on, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class NoteRunner:
    """Asks Claude to write each saved note, and knows which it is working on."""

    def __init__(self, *, sessions: async_sessionmaker[AsyncSession], claude: ClaudeSource) -> None:
        self.sessions = sessions
        self._claude = claude
        self._busy: set[uuid.UUID] = set()

    def running(self, note_id: uuid.UUID) -> bool:
        return note_id in self._busy

    def busy(self) -> frozenset[uuid.UUID]:
        """The notes this backend is writing right now."""
        return frozenset(self._busy)

    async def run[F: BaseModel](
        self,
        note_id: uuid.UUID,
        request: NoteRequest[F] | None,
        settings: Settings,
        *,
        now: datetime | None = None,
    ) -> None:
        """One note to the end. `request` None: there is nothing to ask (too little to write
        about), so the note is ready with code's lines. It never raises: a problem ends it in
        plain words, and code's lines stay."""
        self._busy.add(note_id)
        try:
            await self._run(note_id, request, settings, now or datetime.now(UTC))
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(note_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            await self._fail(note_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            words = DAILY_LIMIT if daily or request is None else cap_reached(request.helper)
            await self._fail(note_id, words, code="daily_limit" if daily else "cap")
        except ClaudeError as error:
            # The technical words go to the log; the page gets plain ones.
            log.warning("report_note_failed", extra={"note_id": str(note_id), "why": str(error)})
            code = claude_code(error)
            await self._fail(note_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("report_note_failed", extra={"note_id": str(note_id)})
            await self._fail(note_id, SERVER_FAULT, code="server")
        finally:
            self._busy.discard(note_id)

    async def _fail(self, note_id: uuid.UUID, why: str, *, code: str) -> None:
        """Code's lines stay as they were saved. The row says why, in one plain line."""
        async with self.sessions() as session:
            row = await store.by_id(session, note_id)
            if row is not None and row.status == "drafting":
                row.facts = {**(row.facts or {}), "error_code": code}
                row.status, row.error, row.finished_at = "failed", why, datetime.now(UTC)
                await session.commit()

    async def _ask[F: BaseModel](
        self,
        session: AsyncSession,
        note_id: uuid.UUID,
        request: NoteRequest[F],
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[F]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self._claude()
        with work.waiting_as(f"{request.step}:{note_id}"):
            reply = await claude.ask(
                system=request.prompt.text,
                prompt=text,
                form=request.form,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        # No subject: the request log names no report's numbers.
        log_reply(
            session,
            reply,
            app=APP,
            step=request.step,
            job_id=note_id,
            prompt_version=request.prompt.version,
        )
        row = await store.by_id(session, note_id)
        if row is not None:
            row.cost_usd = (row.cost_usd or 0) + reply.cost_usd
        await session.commit()
        return reply

    async def _run[F: BaseModel](
        self,
        note_id: uuid.UUID,
        request: NoteRequest[F] | None,
        settings: Settings,
        now: datetime,
    ) -> None:
        async with self.sessions() as session:
            row = await store.by_id(session, note_id)
            if row is None or row.status != "drafting":
                return
            if request is None:
                row.status, row.finished_at = "ready", now
                await session.commit()
                return
            gate = await may_ask(session, settings, request.helper, now=now)
            if not gate.ok:
                # Code's lines, as saved, and one plain line saying why.
                row.facts = {**(row.facts or {}), "gate": gate.code}
                row.status, row.error, row.finished_at = "ready", gate.words or SERVER_FAULT, now
                await session.commit()
                return
            row.facts = {**(row.facts or {}), "prompt_version": request.prompt.version}
            await session.commit()  # nothing is held while Claude answers

            task = ai_task_settings(settings, request.task)
            budget = Budget(cap_usd=gate.left_usd, max_searches=0)
            reply = await self._ask(session, note_id, request, budget, text=request.text, task=task)
            if reply.parsed is None:
                # One more try, if the cap allows: a cut-off at low effort, else for the form.
                again = after_cut_off(reply)
                reply = await self._ask(
                    session,
                    note_id,
                    request,
                    budget,
                    text=request.text if again is not None else request.text + FORM_MISS,
                    task=task,
                    again=again,
                )
            if reply.parsed is None:
                raise _Plain(INCOMPLETE, code="incomplete")
            kept = request.keep(reply.parsed)
            row = await store.by_id(session, note_id)
            if row is None or row.status != "drafting":
                return
            written = bool(kept.lines)
            row.lines = list(kept.lines) if written else None
            row.ai_written = written
            if written:
                row.extra = {**(row.extra or {}), **kept.extra}
            row.facts = {**(row.facts or {}), "dropped": kept.dropped}
            row.error = None if written else NOTHING_KEPT
            row.status, row.finished_at = "ready", datetime.now(UTC)
            await session.commit()


# --- The app's parts -----------------------------------------------------------------------------


def sessions_of(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def claude_of(app: FastAPI) -> Claude:
    """Reporting's own Claude when the app has one (the fake backend's, which answers these
    helpers' forms), else the app's own (a test's), else the shared one. Looked up each time."""
    for name in ("report_claude_provider", "claude_provider"):
        own = getattr(app.state, name, None)
        if own is not None:
            return cast(Claude, own())
    return get_claude()


def note_runner(app: FastAPI) -> NoteRunner:
    """The app's runner for Reporting's notes, made on first use."""
    runner: NoteRunner | None = getattr(app.state, "report_note_runner", None)
    if runner is None:
        runner = NoteRunner(sessions=sessions_of(app), claude=lambda: claude_of(app))
        app.state.report_note_runner = runner
    return runner
