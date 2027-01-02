"""The weekly report fills itself in (PLAN-V41 T3-6, choice 38): each weekday at 5:00 pm AI reads
the week's notes it hasn't read yet, and adds lines to the three answers. The job's row in Admin,
Schedules is in `weekly_jobs.py`.

- **Who:** everyone who gets a weekly report (`weekly_report.gets_report`), one after the other.
  One person's fault never stops the next.
- **The first fill of a week makes its row,** `ready` from the start, with the questions and code's
  numbers, also when there is nothing to read yet. So its person can type in it from Monday on.
  Each later fill counts the numbers again.
- **Each note once.** `so_far.read` keeps the ids of the notes AI has read. So a note that came
  late (a call logged in HubSpot itself reaches us the next morning) is read the next weekday, and
  so is the day the job missed. A note counts as read only once AI's answer about it is saved: when
  Claude fails, its notes wait for the next weekday. A meeting waits until it has notes.
- **On a Monday, last week comes first.** Friday at 5:00 pm is a week's last fill. So what it
  missed (Claude failed, or a call that reached us on Saturday) is read on Monday, into last week's
  report, before anyone's new week. Only a report that is there and isn't sent, and only then.
- **What Claude sees:** the week's dates, the three questions, and those notes, cleaned as for the
  week's draft (`weekly_report.note_lines`). The names of the whole week's notes are hidden in
  them, and so is any other name of our HubSpot copy. It doesn't get the four numbers: a Monday's
  count is wrong by Friday. Nor what is in the boxes: those may be the person's own words.
- **What it may write:** 2 lines a box at most, with the draft's own checks (`check_answer`). They
  are read days later, so a line that says "today" or "tomorrow" is thrown out.
- **Where a line goes** is one rule (`weekly_boxes.add_lines`): under AI's own lines in a box
  nobody changed, and beside any other box, with "Add".
- **Never in a sent report,** and never in one that is being drafted now: that draft reads the
  whole week itself. A draft that a restart left behind is failed first, as on the page.
- **It isn't the week's draft.** `ai_written` stays as it is, so Friday's draft still comes and
  "Draft it now" stays. Lines put in a report whose draft failed take the failure's place.
- **The gate** (`core/ai_notes.may_ask`): at its cap for the day it asks nothing more, and the
  notes wait.
- **No database connection is held** while Claude answers.

The prompt is `weekly_fill.md`; its version changes with every edit of the file. Log lines hold
counts and codes only: never a name or a note.
"""

import asyncio
import logging
import re
import uuid
from collections import Counter
from collections.abc import Awaitable, Collection, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Final, Literal

from fastapi import FastAPI
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.companies import weekly_store as store
from apps.companies.ai_tasks import WEEKLY_FILL
from apps.companies.helper_ask import Prompt, ask_twice, read_prompt
from apps.companies.known_names import NO_NAMES, NameCandidates
from apps.companies.weekly_boxes import (
    AnswerKey,
    Written,
    add_lines,
    answers_json,
    answers_of,
)
from apps.companies.weekly_report import (
    STEPS,
    Request,
    WeeklyAnswer,
    check_answer,
    claude_of,
    fail_if_stuck,
    names_said,
    note_lines,
    questions_of,
    reporters,
    request_of,
    sessions_of,
    so_far_of,
    weekly_runner,
)
from apps.companies.weekly_week import (
    MELBOURNE,
    MOST_CALLS,
    MOST_MEETINGS,
    Week,
    WeekNote,
    count_week,
    week_notes,
)
from core.ai_notes import day_words, may_ask
from core.auth.models import User
from core.claude.budget import BudgetSpent
from core.claude.client import ClaudeError
from core.config import Settings

log = logging.getLogger(__name__)

PROMPT_FILE: Final = Path(__file__).with_name("weekly_fill.md")
LINES_MOST: Final = 2  # the most lines one fill adds to one answer
# How much of a week it looks through for notes it hasn't read: a note that came late is among
# the week's older ones. It reads `MOST_CALLS` and `MOST_MEETINGS` of them at a time.
WEEK_CALLS: Final = 200
WEEK_MEETINGS: Final = 60
MONDAY: Final = 0
# Words that are wrong by the time the report is read.
PASSING: Final = re.compile(
    r"\b(?:today|yesterday|tomorrow|tonight|last\s+night|this\s+(?:morning|afternoon|evening))\b",
    re.IGNORECASE,
)


# --- The prompt ----------------------------------------------------------------------------------


@lru_cache
def prompt() -> Prompt:
    """The fill's instructions, read once."""
    return read_prompt(PROMPT_FILE, "weekly-fill-")


class FillAnswer(WeeklyAnswer):
    """Claude's form: the lines to add to each answer. Every field is required and none may be
    null (core.claude.forms)."""

    wins: list[str] = Field(description="New wins in these notes: 0 to 2 short lines.")
    help: list[str] = Field(description="New things the rep needs help with: 0 to 2 short lines.")
    focus: list[str] = Field(description="New things to do next week: 0 to 2 short lines.")


def to_read(notes: Sequence[WeekNote], read: Collection[str]) -> list[WeekNote]:
    """The notes with words that AI hasn't read, in their order: the newest `MOST_CALLS` calls
    and `MOST_MEETINGS` meetings of them. The others wait for the next weekday."""
    seen = set(read)
    fresh = [note for note in notes if note.text.strip() and note.id not in seen]
    calls = [note.id for note in fresh if note.kind == "call"][-MOST_CALLS:]
    meetings = [note.id for note in fresh if note.kind == "meeting"][-MOST_MEETINGS:]
    chosen = {*calls, *meetings}
    return [note for note in fresh if note.id in chosen]


def build_fill(
    *,
    week: Week,
    questions: Sequence[Mapping[str, str]],
    unread: Sequence[WeekNote],
    notes: Sequence[WeekNote],
    names_ok: bool,
    candidates: NameCandidates,
) -> Request:
    """The request for one person's day. `unread` go; `notes` are the whole week's, whose names
    are hidden too. Long notes take a moment: run it in a thread."""
    next_monday = week.following().start
    return request_of(
        week_lines=[
            f"This week runs from {day_words(week.start)} to {day_words(week.end)}.",
            f"Next week starts on {day_words(next_monday)}.",
        ],
        questions=questions,
        notes=note_lines(unread, names_ok=names_ok, candidates=candidates, known=notes),
        days=[week.start, week.end, next_monday],
    )


def check_fill(answer: FillAnswer, request: Request) -> dict[AnswerKey, list[str]]:
    """The lines to add, after the draft's checks and the fill's own: none that says "today"."""
    checked = check_answer(answer, request, most=LINES_MOST)
    return {
        key: [line for line in lines if not PASSING.search(line)]
        for key, lines in checked.lines.items()
    }


# --- One person's report -------------------------------------------------------------------------

# `filled`: AI read new notes, whatever it had to say. `nothing`: no note it hasn't read.
# `left`: sent, being drafted now, or not there. `stopped`: the helper is off or at a limit.
# `failed`: Claude didn't answer, or a fault of ours: the log says which.
Outcome = Literal["filled", "nothing", "left", "stopped", "failed"]
type Result = tuple[Outcome, Written | None]  # what came of one report, and what AI wrote in it


async def _save(
    session: AsyncSession,
    report_id: uuid.UUID,
    lines: Mapping[AnswerKey, Sequence[str]],
    *,
    read: Sequence[str],
    day: date,
) -> Written | None:
    """Puts the lines where they may go, and marks the notes as read. None when the report was
    sent or taken for a draft meanwhile, or when another start put these notes' lines in first."""
    row = await store.to_change(session, report_id)
    if row is None or row.status not in store.UNSENT:
        return None
    so_far = so_far_of(row)
    if set(read) <= set(so_far.read):
        return None
    written = add_lines(answers_of(row.answers), so_far, lines, day=day)
    row.answers = answers_json(written.answers)
    row.so_far = replace(written.so_far.having_read(read), prompt=prompt().version).as_json()
    if written.put:
        row.filled_at = datetime.now(UTC)
        if not row.ai_written:  # a draft that failed, or had nothing to say: these lines do
            row.status, row.error, row.drafted_at = "ready", None, None
    await session.commit()
    return written


async def fill_one(app: FastAPI, settings: Settings, user: User, now: datetime) -> Result:
    """One person's report for the week `now` is in: made when it isn't there, counted, and
    filled from the notes AI hasn't read."""
    week = Week.of(now)
    async with sessions_of(app)() as session:
        numbers = (await count_week(session, user, week, now)).as_json()
        made = await store.add_ready(
            session,
            user_id=user.id,
            week_start=week.start,
            stage=STEPS,
            questions=questions_of(settings),
            answers=answers_json({}),
            numbers=numbers,
            now=now,
        )
        if not made:
            await store.count_unsent(session, user.id, week.start, numbers, now)
        await session.commit()
    return await _read_into(app, settings, user, week, now)


async def fill_last_week(app: FastAPI, settings: Settings, user: User, now: datetime) -> Result:
    """What AI hasn't read of last week, into that week's report. It makes none, and counts
    nothing again."""
    return await _read_into(app, settings, user, Week.of(now).previous(), now)


async def _read_into(
    app: FastAPI, settings: Settings, user: User, week: Week, now: datetime
) -> Result:
    """AI reads the week's notes it hasn't read, into its report. Not into one that isn't there,
    was sent, or is being drafted now."""
    sessions = sessions_of(app)
    async with sessions() as session:
        row = await store.of_week(session, user.id, week.start)
        if row is None:
            return "left", None
        await fail_if_stuck(session, row, now, running=weekly_runner(app).running)
        if row.status not in store.UNSENT:
            return "left", None
        notes = await week_notes(
            session, user, week, now, most_calls=WEEK_CALLS, most_meetings=WEEK_MEETINGS
        )
        unread = to_read(notes, so_far_of(row).read)
        if not unread:
            return "nothing", None
        gate = await may_ask(session, settings, "weekly_fill", now=now)
        if not gate.ok:
            return "stopped", None
        report_id, questions = row.id, row.questions or questions_of(settings)
        names_ok = settings.hubspot_names_to_claude_ok
        candidates = NO_NAMES if names_ok else await names_said(session, unread)
    request = await asyncio.to_thread(  # long transcripts are cleaned off the event loop
        build_fill,
        week=week,
        questions=questions,
        unread=unread,
        notes=notes,
        names_ok=names_ok,
        candidates=candidates,
    )
    answer = await ask_twice(
        claude_of(app),
        sessions,
        settings,
        task=WEEKLY_FILL,
        prompt=prompt(),
        text=request.text,
        form=FillAnswer,
        cap_usd=gate.left_usd,
        row_id=report_id,
        paid=store.add_cost,
    )
    if answer is None:
        log.warning("weekly_report_fill_failed", extra={"why": "incomplete"})
        return "failed", None
    async with sessions() as session:
        written = await _save(
            session,
            report_id,
            check_fill(answer, request),
            read=[note.id for note in unread],
            day=now.astimezone(MELBOURNE).date(),
        )
    return ("left" if written is None else "filled"), written


# --- Everyone's ----------------------------------------------------------------------------------


@dataclass
class Filled:
    """What one start of the job did."""

    people: int = 0
    outcomes: Counter[Outcome] = field(default_factory=Counter)  # one for each person
    last_week: Counter[Outcome] = field(default_factory=Counter)  # the same, on a Monday only
    put: int = 0  # lines in the boxes
    waiting: int = 0  # lines beside them

    async def count(self, outcomes: Counter[Outcome], filling: Awaitable[Result]) -> None:
        """Fills one report to the end. One person's fault never stops the next."""
        written: Written | None = None
        try:
            outcome, written = await filling
        except BudgetSpent:  # its notes wait for the next weekday
            outcome = "stopped"
        except ClaudeError as error:
            log.warning("weekly_report_fill_failed", extra={"why": str(error)})
            outcome = "failed"
        except Exception:
            log.exception("weekly_report_fill_failed")
            outcome = "failed"
        outcomes[outcome] += 1
        if written is not None:
            self.put += written.put
            self.waiting += written.waiting

    def log_extra(self) -> dict[str, int]:
        return {
            "people": self.people,
            "put": self.put,
            "waiting": self.waiting,
            **{str(outcome): count for outcome, count in self.outcomes.items()},
            **{f"last_week_{outcome}": count for outcome, count in self.last_week.items()},
        }


async def fill_all(app: FastAPI, settings: Settings, now: datetime | None = None) -> Filled:
    """One start of the job, to the end: each person's report, one after the other. Everyone's last
    week goes first, because nothing reads it after this, and this week's notes can wait."""
    now = now or datetime.now(UTC)
    done = Filled()
    async with sessions_of(app)() as session:
        people = await reporters(session)
    done.people = len(people)
    if now.astimezone(MELBOURNE).weekday() == MONDAY:
        for user in people:
            await done.count(done.last_week, fill_last_week(app, settings, user, now))
    for user in people:
        await done.count(done.outcomes, fill_one(app, settings, user, now))
    log.info("weekly_report_fill_done", extra=done.log_extra())
    return done
