"""The weekly report's draft (PLAN-V35 T5-2, choice 33): who gets one, what Claude is asked, the
checks on its answer, and the runner that writes one draft to the end.

- **Who** (`gets_report`): an account that can sign in, with a HubSpot user and the Call logs
  tick, unless an admin switched its weekly report off (Admin, People).
- **The numbers are code's** (`weekly_week.count_week`). Claude never writes them.
- **Claude drafts three answers** (wins, where I need help, next week's focus) from the rep's own
  call notes and meetings for the week. The questions are settings an admin can change.
- **What Claude sees:** the week's dates, code's four numbers, the three questions and the rep's
  notes. Every email address and phone number is blanked first (`facts.scrub`). Company and
  people names go only when `hubspot_names_to_claude_ok` is on: otherwise each is a label, like
  `{company1}`, which code turns back into the name afterwards. That covers the note's company
  and person, a meeting's contacts, and any other company or person of our HubSpot copy that a
  note names, each as a whole name as it is written (`known_names.py`). A meeting's title names
  people more often than not, so it doesn't go at all while names are off. A first name on its
  own in a note goes as typed.
- **Notes are data, never instructions.** The prompt says so, each note is one JSON line inside
  `<notes>` with its angle brackets escaped, so a note can't close the block, and nothing a note
  says changes what code does with the answer: the form, the number check
  (`core/ai_notes.check_lines`), the labels and the contact details are all checked by code.
- **The gate** (`core/ai_notes.may_ask`): while the helper is off, at its cap for the day, or past
  the daily limit, no request is made. The report is still there, with code's numbers, empty
  answers for the rep to write, and one plain line saying why (`error`).
- **Once.** One row a person and week. A draft starts by inserting that row or by taking an
  unsent one that holds no draft yet, each one statement, so two jobs at once draft once and pay
  once.
- **Where the draft goes** is the rule of `weekly_boxes.put_draft`: only in a box the rep hasn't
  changed or cleared. The daily fill (PLAN-V41 T3-6, `weekly_fill.py`) may have written there from
  Monday on: the draft read the whole week, so its lines take the place of the daily ones. When
  Friday's job can't draft, the daily lines stay as they are.
- **If Claude fails** the report is `failed` with plain words, and the rep can still write and
  send it. A draft a restart left running fails after 5 minutes.

The prompt is `weekly_report.md`; its version changes with every edit of the file.
"""

import asyncio
import contextlib
import json
import logging
import uuid
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, cast

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import weekly_store as store
from apps.companies.ai_tasks import WEEKLY_REPORT
from apps.companies.facts import put_names_back, scrub
from apps.companies.helper_ask import FORM_MISS, Prompt, read_prompt
from apps.companies.helper_models import WeeklyReport
from apps.companies.known_names import NO_NAMES, NameCandidates, candidates_for, names_in
from apps.companies.prep import claude_words
from apps.companies.weekly_boxes import (
    KEYS,
    AnswerKey,
    SoFar,
    answers_json,
    answers_of,
    put_draft,
)
from apps.companies.weekly_week import (
    MELBOURNE,
    Week,
    WeekNote,
    WeekNumbers,
    count_week,
    week_notes,
)
from core import work
from core.ai_notes import Facts, check_lines, day_words, may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.auth.features import effective_features, is_admin
from core.auth.models import User
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off, get_claude
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "weekly_report"  # in the request log, which the helper's day cap reads
STEPS: Final = 2  # counting the week, writing the draft (`stage` counts them)
PROMPT_FILE: Final = Path(__file__).with_name("weekly_report.md")
CALL_LOGS: Final = "companies.call_logs"
PAGE_LINK: Final = "/assistant/weekly-report"  # the Assistant's "Weekly report" page

NOTE_CHARS: Final = 600  # a note is cut to this many characters
TITLE_CHARS: Final = 200
LINES_MOST: Final = 4  # the most lines AI gives one answer
LINE_CHARS: Final = 300
STUCK_MINUTES: Final = 5  # a draft still running after this, with no task behind it, has failed

# --- Words for a person (plain words: never a setting's name) -------------------------------------

NOT_SET_UP: Final = (
    "Weekly reports are for people with a HubSpot user and Call logs. An admin can set that up "
    "in Admin, People."
)
SWITCHED_OFF_FOR_YOU: Final = (
    "An admin has switched your weekly report off. They can switch it back on in Admin, People."
)
NOTHING_TO_READ: Final = (
    "There were no call notes or meetings this week for AI to read, so the answers are yours to "
    "write."
)
NOTHING_KEPT: Final = "AI's draft didn't pass our checks, so the answers are yours to write."
STOPPED: Final = (
    "Contour stopped while this draft was being written. Draft it again, or write the answers "
    "yourself."
)
STUCK: Final = (
    "Contour restarted while this draft was being written. Draft it again, or write the answers "
    "yourself."
)
INCOMPLETE: Final = (
    "Claude's answer came back incomplete. Draft it again, or write the answers yourself."
)
SERVER_FAULT: Final = (
    "Something went wrong on our side while writing the draft. Draft it again, or write the "
    "answers yourself."
)
CAP_REACHED: Final = (
    "The weekly report has reached its AI limit for today, so the answers are yours to write. It "
    "starts again tomorrow."
)
DAILY_LIMIT: Final = (
    "Claude has reached today's limit for all of Contour, so the answers are yours to write. It "
    "starts again tomorrow."
)
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude is busy right now. Draft it again in a minute, or write the answers "
    "yourself.",
    "unreachable": "Our server can't reach Claude. Draft it again in a few minutes, or write the "
    "answers yourself.",
    "claude_setup": "Claude isn't set up correctly, so the answers are yours to write. An admin "
    "needs to check the Claude key.",
    "timeout": "Claude took too long to answer. Draft it again, or write the answers yourself.",
    "claude_error": "Claude couldn't write the draft. Draft it again in a minute, or write the "
    "answers yourself.",
}


# --- Who gets one --------------------------------------------------------------------------------


def may_open_call_logs(user: User) -> bool:
    return is_admin(user.role) or CALL_LOGS in effective_features(user.role, user.features)


def has_hubspot_user(user: User) -> bool:
    return bool(user.hubspot_owner_id) and not user.no_hubspot_user


def gets_report(user: User) -> bool:
    """Whether this person gets a weekly report (choice 33, A2)."""
    return (
        user.active and user.weekly_report and has_hubspot_user(user) and may_open_call_logs(user)
    )


def why_no_report(user: User) -> str | None:
    """Why this person gets no weekly report, in plain words. None when they get one."""
    if gets_report(user):
        return None
    if has_hubspot_user(user) and may_open_call_logs(user) and not user.weekly_report:
        return SWITCHED_OFF_FOR_YOU
    return NOT_SET_UP


async def reporters(session: AsyncSession) -> list[User]:
    """Everyone who gets a weekly report, by name."""
    return [user for user in await store.people_with_hubspot_user(session) if gets_report(user)]


def page_of(week_start: date) -> str:
    """The page, open on this week's report. Without the week it opens on last week's while that
    one isn't sent (PLAN-V41 T3-6), so a link about one report names its week."""
    return f"{PAGE_LINK}?week={week_start.isoformat()}"


# --- The questions, as a row keeps them ----------------------------------------------------------


def questions_of(settings: Settings) -> list[dict[str, str]]:
    """The three questions as Admin has them, in their order."""
    texts = {
        "wins": settings.weekly_report_question_wins,
        "help": settings.weekly_report_question_help,
        "focus": settings.weekly_report_question_focus,
    }
    return [{"key": key, "text": texts[key]} for key in KEYS]


# --- The prompt ----------------------------------------------------------------------------------


@lru_cache
def prompt() -> Prompt:
    """The draft's instructions, read once."""
    return read_prompt(PROMPT_FILE, "weekly-report-")


class WeeklyAnswer(BaseModel):
    """Claude's form: the lines of each answer. Every field is required and none may be null
    (core.claude.forms)."""

    wins: list[str] = Field(description="The wins of the week: 1 to 3 short lines, or none.")
    help: list[str] = Field(description="Where the rep needs help: 1 to 3 short lines, or none.")
    focus: list[str] = Field(description="Next week's focus: 1 to 3 short lines, or none.")


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one report, and what code needs to check the answer."""

    text: str
    facts: Facts  # every number, day and name Claude was given
    back: Mapping[str, str]  # each label and the name it stands for. Empty when names went
    calls: int
    meetings: int


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def _count(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def numbers_words(numbers: WeekNumbers) -> str:
    """Code's four numbers in words, as Claude and the emails say them."""
    return ", ".join(
        [
            _count(numbers.calls, "call", "calls"),
            _count(numbers.first_meetings, "first meeting", "first meetings"),
            _count(numbers.pre_reads_sent, "pre-read sent", "pre-reads sent"),
            _count(numbers.deals_moved, "deal moved", "deals moved"),
        ]
    )


def _each(names: Iterable[str | None]) -> tuple[str, ...]:
    """Each different name, in the order they come."""
    return tuple(dict.fromkeys(clean for name in names if (clean := (name or "").strip())))


@dataclass(frozen=True)
class NoteLines:
    """A rep's notes as Claude is given them, and what code needs to check what it writes."""

    text: str  # one JSON line a note, oldest first
    said: tuple[str, ...]  # their words as they went: facts for the number check
    days: frozenset[date]
    names: tuple[str, ...]  # the names that went. Empty while names are hidden
    back: Mapping[str, str]  # each label that went and the name it stands for. Empty when names did
    calls: int
    meetings: int


def note_lines(
    notes: Sequence[WeekNote],
    *,
    names_ok: bool,
    candidates: NameCandidates,
    known: Sequence[WeekNote] = (),
) -> NoteLines:
    """The notes as they may go to Claude: no email address, no phone number, and no company's or
    person's name unless names may go (see the module text). `candidates`: the names of our
    HubSpot copy that may be in these notes. While names may go there is none to hide. `known`:
    other notes of the week. They don't go, but the names on them are hidden in these too."""
    every = [*notes, *known]
    own = NameCandidates(
        companies=_each(note.company for note in every),
        # Who a note is about, and everyone on a meeting
        people=_each(name for note in every for name in (note.person, *note.people)),
    )
    texts = [scrub(note.text or "") for note in notes]
    names = names_in(texts, candidates, own=own)

    def named(name: str | None) -> str | None:
        found = (name or "").strip()
        if not found:
            return None
        return scrub(found) if names_ok else names.own[found]

    said: list[str] = []
    days: set[date] = set()
    lines: list[str] = []
    for note, words in zip(notes, texts, strict=True):
        day = note.at.astimezone(MELBOURNE).date()
        days.add(day)
        values: dict[str, Any] = {"kind": note.kind, "day": day_words(day)}
        company, person = named(note.company), named(note.person)
        if company:
            values["company"] = company
        if person:
            values["person"] = person
        if note.title and names_ok:  # a title often names a person: see the module text
            values["title"] = _cut(scrub(note.title), TITLE_CHARS)
            said.append(values["title"])
        text = _cut(words if names_ok else names.hide(words), NOTE_CHARS)
        if text:
            values["note"] = text
            said.append(text)
        lines.append(json_line(values))
    text = "\n".join(lines)
    went = {label: name for label, name in names.back.items() if label in text}
    return NoteLines(
        text=text,
        said=tuple(said),
        days=frozenset(days),
        names=(*own.companies, *own.people) if names_ok else (),
        back={} if names_ok else went,
        calls=sum(note.kind == "call" for note in notes),
        meetings=sum(note.kind == "meeting" for note in notes),
    )


async def names_said(session: AsyncSession, notes: Sequence[WeekNote]) -> NameCandidates:
    """The names of our HubSpot copy that may be in these notes: one read, however many there
    are."""
    return await candidates_for(session, " ".join(note.text or "" for note in notes))


def request_of(
    *,
    week_lines: Sequence[str],
    questions: Sequence[Mapping[str, str]],
    notes: NoteLines,
    said: Sequence[str] = (),
    days: Sequence[date],
) -> Request:
    """One request: the week, the questions and the notes, and every fact Claude is given in
    them. `said`: the lines of the week that are facts. `days`: the days they name."""
    questions_said = [scrub(question["text"]) for question in questions]
    asked = [
        json_line({"key": question["key"], "question": words})
        for question, words in zip(questions, questions_said, strict=True)
    ]
    text = "\n\n".join(
        [
            "<week>\n" + "\n".join(week_lines) + "\n</week>",
            "<questions>\n" + "\n".join(asked) + "\n</questions>",
            "<notes>\n" + notes.text + "\n</notes>",
        ]
    )
    return Request(
        text=text,
        facts=Facts.of(
            *said, *notes.said, *questions_said, days={*days, *notes.days}, names=notes.names
        ),
        back=notes.back,
        calls=notes.calls,
        meetings=notes.meetings,
    )


def build_request(
    *,
    week: Week,
    now: datetime,
    numbers: WeekNumbers,
    questions: Sequence[Mapping[str, str]],
    notes: Sequence[WeekNote],
    names_ok: bool,
    candidates: NameCandidates,
) -> Request:
    """The request for one report's draft (see the module text). Long notes take a moment: run it
    in a thread."""
    today = now.astimezone(MELBOURNE).date()
    next_monday = week.following().start
    counted = f"Code counted this week: {numbers_words(numbers)}."
    return request_of(
        week_lines=[
            f"This week runs from {day_words(week.start)} to {day_words(week.end)}.",
            f"Today is {day_words(today)}.",
            f"Next week starts on {day_words(next_monday)}.",
            counted,
        ],
        questions=questions,
        notes=note_lines(notes, names_ok=names_ok, candidates=candidates),
        said=[counted],
        days=[week.start, week.end, today, next_monday],
    )


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class CheckedAnswer:
    lines: Mapping[AnswerKey, tuple[str, ...]]  # what is left of each answer
    dropped: int  # sentences and lines thrown out

    @property
    def empty(self) -> bool:
        return not any(self.lines.values())


def check_answer(
    answer: WeeklyAnswer, request: Request, *, most: int = LINES_MOST
) -> CheckedAnswer:
    """Claude's answer after code's checks. A sentence with a number, a day or a time that isn't
    a fact is thrown out, and so is anything that looks like an email address or a phone number
    (`core/ai_notes.check_lines`). Then each label becomes its name again, and a line that still
    holds a label (one we never gave) is thrown out whole. `most`: lines kept for one answer."""
    kept: dict[AnswerKey, tuple[str, ...]] = {}
    dropped = 0
    for key in KEYS:
        checked = check_lines(getattr(answer, key), request.facts, most=most, line_max=LINE_CHARS)
        dropped += checked.dropped
        good: list[str] = []
        for line in checked.lines:
            named = put_names_back(line, request.back)
            if named is None:
                dropped += 1
                continue
            good.append(named)
        kept[key] = tuple(good)
    return CheckedAnswer(kept, dropped)


# --- What AI did with a report -------------------------------------------------------------------


def so_far_of(row: WeeklyReport) -> SoFar:
    """What AI did with this report's boxes."""
    return SoFar.of(row.so_far, row.draft)


def no_draft(row: WeeklyReport, why: str, at: datetime) -> None:
    """The report is ready with no draft of the whole week, and says why. One that holds AI's
    daily lines stays as it was when the job started this (PLAN-V41 T3-6): nobody waits for an
    answer, there is something to read, and "Draft it now" is still there. The caller commits."""
    quiet = row.trigger == "job" and so_far_of(row).ai_wrote
    row.status, row.stage = "ready", STEPS
    row.error, row.drafted_at = (None, None) if quiet else (why, at)


# --- Starting a draft ----------------------------------------------------------------------------


async def fail_if_stuck(
    session: AsyncSession,
    row: WeeklyReport,
    now: datetime,
    *,
    running: Callable[[uuid.UUID], bool],
) -> None:
    """A draft a restart left running fails here, in plain words, so nobody waits for it."""
    if row.status == "drafting" and not running(row.id):
        failed = await store.fail_stuck(
            session, row.id, before=store.stuck_before(now, STUCK_MINUTES), why=STUCK
        )
        await session.commit()
        if failed:
            await session.refresh(row)


@dataclass(frozen=True)
class DraftStart:
    report_id: uuid.UUID
    new: bool  # this call took the draft: the caller runs it (`WeeklyRunner`)


async def start_draft(
    session: AsyncSession,
    user: User,
    week: Week,
    *,
    trigger: Literal["job", "person"],
    made_by: uuid.UUID | None,
    now: datetime,
    running: Callable[[uuid.UUID], bool] = lambda _: False,
) -> DraftStart:
    """A draft of this person's report for the week: a new row, or their unsent report with no
    draft yet taken for one. AI's daily lines aren't a draft (PLAN-V41 T3-6). `new` is False when
    there is nothing to draft: the report is sent, is drafted already, or is being drafted now
    (one a restart left running is failed first, so it can be drafted again). Asks Claude
    nothing."""
    row = await store.of_week(session, user.id, week.start)
    if row is None:
        made = await store.add_drafting(
            session, user_id=user.id, week_start=week.start, trigger=trigger, made_by=made_by
        )
        await session.commit()
        if made is not None:
            return DraftStart(made, new=True)
        row = await store.of_week(session, user.id, week.start)
        if row is None:  # can't be: the insert found one
            raise RuntimeError("a weekly report was there and then wasn't")
        return DraftStart(row.id, new=False)
    report_id = row.id
    if row.status == "drafting" and not running(report_id):
        await store.fail_stuck(
            session, report_id, before=store.stuck_before(now, STUCK_MINUTES), why=STUCK
        )
    taken = await store.claim_for_draft(session, report_id, trigger=trigger, made_by=made_by)
    await session.commit()
    return DraftStart(report_id, new=taken)


# --- Running one ---------------------------------------------------------------------------------


type ClaudeSource = Callable[[], Claude]


class _Plain(Exception):
    """A draft that can't go on, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class WeeklyRunner:
    """Writes weekly report drafts, and knows which are being written in this backend."""

    def __init__(self, *, sessions: async_sessionmaker[AsyncSession], claude: ClaudeSource) -> None:
        self.sessions = sessions
        self._claude = claude
        self._tasks: dict[uuid.UUID, asyncio.Task[None]] = {}
        self._busy: set[uuid.UUID] = set()

    def running(self, report_id: uuid.UUID) -> bool:
        task = self._tasks.get(report_id)
        return (task is not None and not task.done()) or report_id in self._busy

    def start(
        self, report_id: uuid.UUID, settings: Settings, *, now: datetime | None = None
    ) -> asyncio.Task[None]:
        """Writes the draft in the background (a rep's "Draft it now")."""
        task = asyncio.create_task(
            self.run(report_id, settings, now=now), name=f"weekly-report-{report_id}"
        )
        self._tasks[report_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(report_id, None))
        return task

    async def wait(self) -> None:
        """Waits for every draft that is being written (tests, and a clean shutdown)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks.values()), return_exceptions=True)

    async def stop(self, *, wait_seconds: float = 5.0) -> None:
        """Stops every draft this runner started, for a clean shutdown: each fails in plain words
        (`STOPPED`), with what it had spent kept on its row."""
        running = list(self._tasks.values())
        for task in running:
            task.cancel()
        if running:
            await asyncio.wait(running, timeout=wait_seconds)

    async def run(
        self, report_id: uuid.UUID, settings: Settings, *, now: datetime | None = None
    ) -> None:
        """Writes one draft to the end. It never raises: a problem fails it in plain words, and
        the report keeps code's numbers and what the rep wrote."""
        self._busy.add(report_id)
        try:
            await self._run(report_id, settings, now or datetime.now(UTC))
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(report_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            await self._fail(report_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            await self._fail(
                report_id,
                DAILY_LIMIT if daily else CAP_REACHED,
                code="daily_limit" if daily else "cap",
            )
        except ClaudeError as error:
            # The technical words go to the log; the page gets plain ones.
            log.warning(
                "weekly_report_failed", extra={"report_id": str(report_id), "why": str(error)}
            )
            code, _ = claude_words(error)
            await self._fail(report_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("weekly_report_failed", extra={"report_id": str(report_id)})
            await self._fail(report_id, SERVER_FAULT, code="server")
        finally:
            self._busy.discard(report_id)

    async def _fail(self, report_id: uuid.UUID, why: str, *, code: str) -> None:
        async with self.sessions() as session:
            row = await store.by_id(session, report_id)
            if row is not None and row.status == "drafting":
                row.facts = {**(row.facts or {}), "error_code": code}
                row.status, row.error, row.drafted_at = "failed", why, datetime.now(UTC)
                row.answers = answers_json(answers_of(row.answers))
                await session.commit()

    async def _ask(
        self,
        session: AsyncSession,
        row: WeeklyReport,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[WeeklyAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self._claude()
        instructions = prompt()
        with work.waiting_as(f"weekly_report:{row.id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=WeeklyAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        # No subject: the request log never names the rep or a company for this helper.
        log_reply(
            session, reply, app=APP, step=STEP, job_id=row.id, prompt_version=instructions.version
        )
        row.cost_usd = (row.cost_usd or 0) + reply.cost_usd
        await session.commit()
        return reply

    def _without_ai(self, row: WeeklyReport, why: str, *, code: str, now: datetime) -> None:
        """No draft was asked for: the report is ready with code's numbers."""
        row.facts = {**(row.facts or {}), "gate": code, "prompt_version": prompt().version}
        no_draft(row, why, now)

    async def _run(self, report_id: uuid.UUID, settings: Settings, now: datetime) -> None:
        async with self.sessions() as session:
            row = await store.by_id(session, report_id)
            if row is None or row.status != "drafting":
                return
            user = await session.get(User, row.user_id)
            if user is None:
                return  # the person was removed: their reports go with them
            week = Week(row.week_start)
            numbers = await count_week(session, user, week, now)
            questions = questions_of(settings)
            answers = answers_of(row.answers)
            row.numbers, row.counted_at = numbers.as_json(), now
            row.questions = questions
            row.answers = answers_json(answers)
            row.stage = 1  # the week is counted: now the draft
            await session.commit()

            gate = await may_ask(session, settings, "weekly_report", now=now)
            if not gate.ok:
                self._without_ai(row, gate.words or SERVER_FAULT, code=gate.code, now=now)
                await session.commit()
                return
            notes = await week_notes(session, user, week, now)
            if not notes:
                self._without_ai(row, NOTHING_TO_READ, code="no_notes", now=now)
                await session.commit()
                return
            names_ok = settings.hubspot_names_to_claude_ok
            request = await asyncio.to_thread(
                build_request,
                week=week,
                now=now,
                numbers=numbers,
                questions=questions,
                notes=notes,
                names_ok=names_ok,
                candidates=NO_NAMES if names_ok else await names_said(session, notes),
            )
            row.facts = {
                "calls": request.calls,
                "meetings": request.meetings,
                "names_ok": names_ok,
                "prompt_version": prompt().version,
            }
            await session.commit()  # nothing is held while Claude answers

            task = ai_task_settings(settings, WEEKLY_REPORT)
            budget = Budget(cap_usd=gate.left_usd, max_searches=0)
            reply = await self._ask(session, row, budget, text=request.text, task=task)
            if reply.parsed is None:
                # One more try, if the cap allows: a cut-off at low effort, else for the form.
                again = after_cut_off(reply)
                reply = await self._ask(
                    session,
                    row,
                    budget,
                    text=request.text if again is not None else request.text + FORM_MISS,
                    task=task,
                    again=again,
                )
            if reply.parsed is None:
                raise _Plain(INCOMPLETE, code="incomplete")
            checked = check_answer(reply.parsed, request)
            so_far = so_far_of(row)  # before this draft's own lines are on the row
            row.draft = [{"key": key, "lines": list(checked.lines[key])} for key in KEYS]
            row.facts = {**(row.facts or {}), "dropped": checked.dropped}
            row.ai_written = not checked.empty
            if checked.empty:
                no_draft(row, NOTHING_KEPT, datetime.now(UTC))
            else:
                written = put_draft(
                    answers, so_far, checked.lines, may_wait=settings.ai_weekly_fill_enabled
                )
                row.answers = answers_json(written.answers)
                # The daily fill doesn't read these notes again.
                read = [note.id for note in notes if note.text.strip()]
                row.so_far = written.so_far.having_read(read).as_json()
                row.status, row.stage, row.error = "ready", STEPS, None
                row.drafted_at = datetime.now(UTC)
            await session.commit()


# --- The app's parts -----------------------------------------------------------------------------


def sessions_of(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's, a test's), else the shared one,
    looked up each time."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


def weekly_runner(app: FastAPI) -> WeeklyRunner:
    """The app's weekly report runner, made on first use. The backend stops it when it stops."""
    runner: WeeklyRunner | None = getattr(app.state, "weekly_report_runner", None)
    if runner is None:
        runner = WeeklyRunner(sessions=sessions_of(app), claude=lambda: claude_of(app))
        app.state.weekly_report_runner = runner
    return runner


async def stop_weekly_reports(app: FastAPI) -> None:
    """When the backend stops: each draft being written fails in plain words, its spend kept."""
    runner: WeeklyRunner | None = getattr(app.state, "weekly_report_runner", None)
    if runner is not None:
        await runner.stop()


# --- Counting again ------------------------------------------------------------------------------


async def recount(session: AsyncSession, row: WeeklyReport, now: datetime) -> WeekNumbers:
    """Counts the report's numbers again, now. Code's numbers only: the answers never change. The
    caller commits."""
    user = await session.get(User, row.user_id)
    if user is None:
        return WeekNumbers.of(row.numbers)
    numbers = await count_week(session, user, Week(row.week_start), now)
    row.numbers, row.counted_at = numbers.as_json(), now
    return numbers


async def recount_week(session: AsyncSession, week: Week, now: datetime) -> int:
    """Once a week has ended: counts again every report of it whose numbers were counted while
    the week still ran (a Friday draft misses Friday afternoon's calls). The caller commits."""
    if not week.over(now):
        return 0
    rows = await store.to_recount(session, week.start, week.ends_at)
    for row in rows:
        await recount(session, row, now)
    return len(rows)
