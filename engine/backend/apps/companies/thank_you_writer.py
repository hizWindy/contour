"""Writes the thank-you email in the background (PLAN-V41 T3-4, choice 36).

**When:** right after a held meeting's notes are in HubSpot, from either place a person writes them:
"Log meeting" (`note_sent`) and "How did it go?" (`meeting_went`, through the core's hook). There is
no job. Nothing is written for a call, for a meeting that wasn't held, for one that ended more than
3 days ago, or for somebody without the Meetings tick, who couldn't open it.

**How:** the meeting's notes are read from our own tables (`thank_you_store.notes_about`), Claude
writes its lines, code checks each and writes the email around them (`thank_you.py`), and the draft
waits for its person. When they wrote nothing that an email could come from, or no line is left
after the checks, the email is code's own: the thanks and nothing else.

- **Once for the same notes.** New notes about the meeting make it again, as long as nobody changed
  it. One after the other for a company, so notes sent a moment apart all count.
- **Its requests are its person's** (the People lane), behind what somebody waits for. "Try again"
  isn't behind: somebody waits for it.
- **Switched off, it does nothing** and keeps nothing. At its cap for the day, or when Claude isn't
  there, the draft says why in plain words, and can be tried again.
- **"Try again" looks again** whether the meeting was held. When it wasn't after all, the draft says
  so (`NOT_HELD`), and nobody is thanked for it.
- **A restart** ends a writing in plain words (`STOPPED`). One that was cut off harder shows the
  same after 5 minutes (`is_stuck`).

Log lines hold ids, counts and codes only: never a name, and never a word of the notes or the email.
"""

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final
from weakref import WeakValueDictionary

from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import thank_you_store as store
from apps.companies.ai_tasks import THANK_YOU
from apps.companies.asked_note import QUOTE_WORDS
from apps.companies.helper_models import ThankYou
from apps.companies.named_companies import CompanyNames, read_company_names
from apps.companies.note_words import words_in
from apps.companies.prep import claude_words
from apps.companies.promises_store import Note, people_named
from apps.companies.tables import CallNote
from apps.companies.thank_you import (
    Draft,
    ThankYouAnswer,
    build_request,
    check_answer,
    prompt,
    too_late,
    write_email,
)
from apps.companies.thank_you_store import Held, Trigger
from apps.companies.weekly_report import claude_of, sessions_of
from core import work
from core.ai_notes import may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.apps import AppSpec
from core.auth.features import effective_features
from core.auth.models import User
from core.auth.users import first_name
from core.booked_meetings import MeetingWent
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.prefs.service import effective_settings
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "thank_you"  # in the request log, which the helper's day cap reads
TICK: Final = "companies.meetings"  # who can open one
STUCK_MINUTES: Final = 5  # a draft still being written after this was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------

STOPPED: Final = "Contour stopped while this email was being written."
INCOMPLETE: Final = "Claude's answer came back incomplete, so the email wasn't written."
SERVER_FAULT: Final = "Something went wrong on our side, so the email wasn't written."
NOT_HELD: Final = (
    "This meeting wasn't held, or its notes aren't in HubSpot, so there is no email to write."
)
CAP_REACHED: Final = "The thank-you email reached its AI limit for the day before this one."
DAILY_LIMIT: Final = "Claude reached the day's limit for all of Contour before this email."
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude was busy, so the email wasn't written.",
    "unreachable": "Our server couldn't reach Claude, so the email wasn't written.",
    "claude_setup": "Claude isn't set up correctly, so the email wasn't written. An admin needs to "
    "check the Claude key.",
    "timeout": "Claude took too long to answer, so the email wasn't written.",
    "claude_error": "Claude couldn't write this email.",
}


class _Plain(Exception):
    """An email that can't be written, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


def stuck_before(now: datetime) -> datetime:
    return now - timedelta(minutes=STUCK_MINUTES)


@dataclass(frozen=True)
class _Started:
    """What a writing was started for, for a page that asks before its row is there: a note that
    was sent, or a booking and whose answer it is."""

    note_id: uuid.UUID | None = None
    booking_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None


type _Find = Callable[[AsyncSession], Awaitable[Held | None]]


async def _can_open(session: AsyncSession, user_id: uuid.UUID | None) -> bool:
    """Whether its person has the tick that shows it. With sign-in off, everybody does."""
    if user_id is None:
        return True
    user = await session.get(User, user_id)
    return user is not None and TICK in effective_features(user.role, user.features)


class ThankYouWriter:
    """Writes thank-you emails, and knows which are being written in this backend."""

    def __init__(self, app: FastAPI) -> None:
        self._app = app
        self._tasks: dict[asyncio.Task[None], _Started] = {}
        self._writing: set[uuid.UUID] = set()
        self._companies: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()
        self._stopping = False

    # --- What the pages ask ---

    def running(self, row_id: uuid.UUID) -> bool:
        return row_id in self._writing

    def is_stuck(self, row: ThankYou, now: datetime) -> bool:
        """A writing that nothing runs any more: a restart cut it off."""
        left = row.status == "drafting" and not self.running(row.id)
        return left and row.started_at < stuck_before(now)

    async def is_starting(
        self,
        session: AsyncSession,
        user_id: uuid.UUID | None,
        meeting_id: str | None,
        booking_id: uuid.UUID | None,
    ) -> bool:
        """Whether this person just sent this meeting's notes, so its row may not be there yet."""
        started = list(self._tasks.values())
        if booking_id is not None and any(
            one.booking_id == booking_id and one.user_id == user_id for one in started
        ):
            return True
        notes = [one.note_id for one in started if one.note_id is not None]
        if meeting_id is None or not notes:
            return False
        found = await session.scalar(
            select(CallNote.id)
            .where(
                CallNote.id.in_(notes),
                CallNote.meeting_id == meeting_id,
                CallNote.made_by == user_id,
            )
            .limit(1)
        )
        return found is not None

    # --- What starts one ---

    def note_sent(self, note_id: uuid.UUID) -> asyncio.Task[None] | None:
        """A call or a meeting logged in Contour HQ is in HubSpot."""

        async def find(session: AsyncSession) -> Held | None:
            return await store.logged(session, self._specs(), note_id)

        return self._soon(_Started(note_id=note_id), self._after_a_send(find, "notes"))

    def meeting_went(self, went: MeetingWent) -> asyncio.Task[None] | None:
        """ "How did it go?" was answered, and HubSpot has the answer."""
        held = store.answered(went)
        if held is None:
            return None

        async def find(_: AsyncSession) -> Held | None:
            return held

        started = _Started(booking_id=went.booking_id, user_id=went.user_id)
        return self._soon(started, self._after_a_send(find, "follow_up"))

    def again(self, row_id: uuid.UUID, held: Held, settings: Settings) -> asyncio.Task[None] | None:
        """ "Try again", once its row is taken. Its person waits for it."""

        async def write() -> None:
            async with self._one_by_one(held.company_key):
                async with self._sessions() as session:
                    notes = await store.notes_about(session, held)
                await self._to_the_end(row_id, held, notes, settings)

        return self._soon(_Started(), write)  # its row is there already

    def _after_a_send(self, find: _Find, trigger: Trigger) -> Callable[[], Awaitable[None]]:
        async def write() -> None:
            async with self._sessions() as session:
                settings = await effective_settings(session)
                held = await find(session) if settings.ai_thank_you_enabled else None
                if held is None or too_late(held.held_at, held.ends_at, self._now()):
                    return
                if not await _can_open(session, held.user_id):
                    return
            with work.doing(work.Work(lane="people", user_id=held.user_id, behind=True)):
                await self._take_and_write(held, trigger, settings)

        return write

    def _soon(
        self, started: _Started, write: Callable[[], Awaitable[None]]
    ) -> asyncio.Task[None] | None:
        """Starts it in the background. Never waits, never raises. The task comes back for a test,
        or None when the backend is stopping."""
        if self._stopping:
            return None

        async def whole() -> None:
            try:
                await write()
            except Exception:
                log.exception("thank_you_failed")

        task = asyncio.create_task(whole(), name="thank-you")
        self._tasks[task] = started
        task.add_done_callback(lambda done: self._tasks.pop(done, None))
        return task

    async def wait(self) -> None:
        """Waits for every email that is being written (tests)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks), return_exceptions=True)

    async def stop(self) -> None:
        """When the backend stops: nothing new starts, and what is being written ends in plain
        words (`STOPPED`)."""
        self._stopping = True
        going = list(self._tasks)
        for task in going:
            task.cancel()
        await asyncio.gather(*going, return_exceptions=True)

    # --- The app's parts ---

    def _sessions(self) -> AsyncSession:
        return sessions_of(self._app)()

    def _specs(self) -> list[AppSpec]:
        return list(getattr(self._app.state, "apps", []))

    def _now(self) -> datetime:
        """The time now, as the routes see it (a test moves `app.state.clock`)."""
        clock: Callable[[], datetime] | None = getattr(self._app.state, "clock", None)
        return clock() if clock is not None else datetime.now(UTC)

    def _one_by_one(self, company_key: str) -> asyncio.Lock:
        """One email of a company at a time. The lock goes when nobody has it."""
        return self._companies.setdefault(company_key, asyncio.Lock())

    # --- One email ---

    async def _take_and_write(self, held: Held, trigger: Trigger, settings: Settings) -> None:
        async with self._one_by_one(held.company_key):
            now = datetime.now(UTC)
            async with self._sessions() as session:
                notes = await store.notes_about(session, held)
                if not notes:  # nothing is in HubSpot, or the meeting wasn't held
                    return
                row_id = await store.take(
                    session,
                    held,
                    trigger=trigger,
                    notes=notes,
                    now=now,
                    stuck_before=stuck_before(now),
                )
                await session.commit()
            if row_id is not None:
                await self._to_the_end(row_id, held, notes, settings)

    async def _to_the_end(
        self, row_id: uuid.UUID, held: Held, notes: Sequence[Note], settings: Settings
    ) -> None:
        """Writes one email to the end. A problem never raises: it ends the writing in plain
        words, and what was written before stays."""
        self._writing.add(row_id)
        try:
            await self._write(row_id, held, notes, settings)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(row_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            await self._fail(row_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            await self._fail(
                row_id,
                DAILY_LIMIT if daily else CAP_REACHED,
                code="daily_limit" if daily else "cap",
            )
        except ClaudeError as error:
            # The technical words go to the log; the page gets plain ones.
            log.warning("thank_you_failed", extra={"row_id": str(row_id), "why": str(error)})
            code, _ = claude_words(error)
            await self._fail(row_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("thank_you_failed", extra={"row_id": str(row_id)})
            await self._fail(row_id, SERVER_FAULT, code="server")
        finally:
            self._writing.discard(row_id)

    async def _fail(self, row_id: uuid.UUID, why: str, *, code: str) -> None:
        async with self._sessions() as session:
            await store.fail(session, row_id, why, code=code, now=datetime.now(UTC))
            await session.commit()

    async def _write(
        self, row_id: uuid.UUID, held: Held, notes: Sequence[Note], settings: Settings
    ) -> None:
        if not notes:  # "Try again", and HubSpot has it as a no-show by now
            raise _Plain(NOT_HELD, code="not_held")
        told = [note for note in notes if len(words_in(note.text)) >= QUOTE_WORDS]
        people: list[str] = []
        somebody: list[str] = []
        named = CompanyNames()
        async with self._sessions() as session:
            sender = await session.get(User, held.user_id) if held.user_id is not None else None
            to_first = await store.greeted(session, held)
            if told:
                text = "\n".join(note.text for note in told)
                people = await people_named(session, held.company_key, text)
                somebody = await store.names_of_people(session, text)
                named = await read_company_names(session)
            await store.reached(session, row_id, store.WRITING)
            await session.commit()
        draft = Draft()
        if told:
            names_ok = settings.hubspot_names_to_claude_ok
            request = await asyncio.to_thread(
                build_request,
                told,
                names_ok=names_ok,
                people=[*people, *([held.person_name] if held.person_name else [])],
                named=named,
                also_people=somebody,
                sorted_from=held.sorted_from,
            )
            answer = await self._answer(row_id, request.text, settings)
            draft = await asyncio.to_thread(check_answer, answer, request)
        subject, body = write_email(
            draft,
            to_first=to_first,
            from_first=first_name(sender.name) if sender is not None else None,
            held_at=held.held_at,
            now=self._now(),
        )
        facts = {
            "read": store.ids_of(notes),
            "thanks": draft.thanks is not None,
            "agreed": len(draft.agreed),
            "next_steps": len(draft.next_steps),
            "left_out": dict(draft.left_out),
            "names_ok": settings.hubspot_names_to_claude_ok,
            "prompt_version": prompt().version,
        }
        async with self._sessions() as session:
            await store.save(
                session,
                row_id,
                draft=draft.as_json(),
                subject=subject,
                body=body,
                ai_written=draft.kept > 0,
                facts=facts,
                now=datetime.now(UTC),
            )
            await session.commit()

    async def _answer(self, row_id: uuid.UUID, text: str, settings: Settings) -> ThankYouAnswer:
        """Claude's lines, in two requests at most, inside the helper's cap."""
        async with self._sessions() as session:
            gate = await may_ask(session, settings, "thank_you", now=self._now())
        if not gate.ok:
            raise _Plain(gate.words or SERVER_FAULT, code=gate.code)
        budget = Budget(cap_usd=gate.left_usd, max_searches=0)
        task = ai_task_settings(settings, THANK_YOU)
        reply = await self._ask(row_id, budget, text=text, task=task)
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            reply = await self._ask(
                row_id,
                budget,
                text=text if again is not None else text + FORM_MISS,
                task=task,
                again=again,
            )
        if reply.parsed is None:
            raise _Plain(INCOMPLETE, code="incomplete")
        return reply.parsed

    async def _ask(
        self,
        row_id: uuid.UUID,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[ThankYouAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        instructions = prompt()
        with work.waiting_as(f"thank_you:{row_id}"):
            reply = await claude_of(self._app).ask(
                system=instructions.text,
                prompt=text,
                form=ThankYouAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        async with self._sessions() as session:
            # No subject and no words: the request log says nothing of whose email this is.
            log_reply(
                session,
                reply,
                app=APP,
                step=STEP,
                job_id=row_id,
                prompt_version=instructions.version,
            )
            await store.add_cost(session, row_id, reply.cost_usd)
            await session.commit()
        return reply


def writer_of(app: FastAPI) -> ThankYouWriter:
    """The app's writer, made on first use."""
    writer: ThankYouWriter | None = getattr(app.state, "thank_you_writer", None)
    if writer is None:
        writer = app.state.thank_you_writer = ThankYouWriter(app)
    return writer


async def stop_thank_yous(app: FastAPI) -> None:
    """Every email being written ends in plain words when the backend stops, for its person to try
    again."""
    writer: ThankYouWriter | None = getattr(app.state, "thank_you_writer", None)
    if writer is not None:
        await writer.stop()
