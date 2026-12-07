"""Who to call today (PLAN-V35 T5-3, choice 34): each rep's three first calls of the day.

- **Code makes the list.** Up to 10 candidates, best first, from what Today and Worth a call
  already use (`first_calls_candidates.py`): a late task, a deal that needs a nudge, a My
  accounts pick, a new lead sent to HubSpot. Each has code's reasons in plain words.
- **Code's top 3 are saved first**, with code's reasons. So there is always something to show:
  while Claude is asked, when the helper is off or at a cap, and when Claude fails.
- **Claude picks 3 from the list** and writes why now and a first line to say. It answers with a
  candidate's `id`. An `id` that isn't on the list is refused, and so is one picked twice. Fewer
  than 3 left: code's next best fill the gaps, with code's reasons.
- **Its words are checked** (`core/ai_notes.check_lines`): a sentence with a number or a day that
  isn't in that candidate's own reasons is thrown out, and so is anything that looks like an
  email address or a phone number. A pick with no why left shows code's reasons; one with no
  first line left shows none.
- **What Claude sees:** today's date and each candidate's reasons, with every email address and
  phone number blanked (`facts.scrub`). Company names go only when `hubspot_names_to_claude_ok`
  is on: otherwise each is a label, like `{company1}`, and a reason goes without anything a
  person typed (a task's subject, a deal's name). Code puts the names back afterwards: only the
  labels it made, in one pass (`facts.put_names_back`).
- **Reasons are data, never instructions.** The prompt says so, each candidate is one JSON line
  inside `<candidates>` with its angle brackets escaped, and nothing a reason says changes what
  code does with the answer.
- **The gate** (`core/ai_notes.may_ask`): while the helper is off, at its cap for the day, or
  past the daily limit, no request is made, and the row says why in one plain line.
- **Once.** One row a person and day (`companies.call_picks`), made by one statement, so two
  starts at once ask Claude once and pay once.
- **Free to read.** Today's "First calls" tile and call prep's "Today's first line" read the
  saved row. Opening either never asks Claude anything.
- **If HubSpot was too slow for the late tasks,** the row says so (`facts.tasks_unread`), the
  tile shows `TASKS_UNREAD`, and "Run now" reads them again: with the tasks in, the same row is
  taken for a new list (`retake_day`), once.

The prompt is `first_calls.md`; its version changes with every edit of the file.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, cast

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import first_calls_store as store
from apps.companies.ai_tasks import FIRST_CALLS
from apps.companies.facts import company_forms, hide_whole, put_names_back, scrub
from apps.companies.helper_models import CallPicks
from apps.companies.prep import claude_words
from core import work
from core.ai_notes import MELBOURNE, Facts, check_lines, day_words, may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off, get_claude
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "first_calls"  # in the request log, which the helper's day cap reads
PROMPT_FILE: Final = Path(__file__).with_name("first_calls.md")
CANDIDATES_MOST: Final = 10
PICKS: Final = 3
REASONS_SAID: Final = 4  # the most reasons one candidate carries to Claude
REASON_CHARS: Final = 300
WHY_CHARS: Final = 300
LINE_CHARS: Final = 240
STUCK_MINUTES: Final = 5  # a list still waiting for Claude after this was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

Kind = Literal["late_task", "deal", "account_pick", "new_lead"]

# --- Words for a person (plain words: never a setting's name) -------------------------------------

STOPPED: Final = "Contour stopped while AI was choosing, so these are picked by our own rules."
STUCK: Final = "Contour restarted while AI was choosing, so these are picked by our own rules."
INCOMPLETE: Final = (
    "Claude's answer came back incomplete, so these are picked by our own rules today."
)
SERVER_FAULT: Final = (
    "Something went wrong on our side while AI was choosing, so these are picked by our own "
    "rules today."
)
NOTHING_KEPT: Final = "AI's picks didn't pass our checks, so these are picked by our own rules."
CAP_REACHED: Final = (
    "First calls has reached its AI limit for today, so these are picked by our own rules. It "
    "starts again tomorrow."
)
DAILY_LIMIT: Final = (
    "Claude has reached today's limit for all of Contour, so these are picked by our own rules. "
    "It starts again tomorrow."
)
TASKS_UNREAD: Final = "Late tasks couldn't be read from HubSpot, so they aren't in this list."
TASKS_UNREAD_KEY: Final = "tasks_unread"  # in the row's `facts`: a flag, never a name
CLAUDE_WORDS: Final = {
    "claude_busy": "Claude was busy this morning, so these are picked by our own rules today.",
    "unreachable": "Our server couldn't reach Claude this morning, so these are picked by our "
    "own rules today.",
    "claude_setup": "Claude isn't set up correctly, so these are picked by our own rules. An "
    "admin needs to check the Claude key.",
    "timeout": "Claude took too long to answer, so these are picked by our own rules today.",
    "claude_error": "Claude couldn't choose this morning, so these are picked by our own rules "
    "today.",
}


# --- A candidate and a pick, as a row keeps them -------------------------------------------------


class Reason(BaseModel):
    """One reason code found for a call, in plain words."""

    model_config = ConfigDict(frozen=True)

    kind: Kind
    text: str  # as the rep reads it. It may hold what a person typed: a task's subject, a deal
    plain: str  # the same with nothing a person typed: what Claude gets while names may not go
    day: date | None = None  # a day the reason names


class Candidate(BaseModel):
    """A company code thinks is worth a call today."""

    model_config = ConfigDict(frozen=True)

    key: str  # HubSpot's company id, which is also the company's key on the Companies page
    name: str
    score: int  # code's own rank: the highest first
    reasons: tuple[Reason, ...]

    @property
    def kinds(self) -> list[Kind]:
        return list(dict.fromkeys(reason.kind for reason in self.reasons))


class Pick(BaseModel):
    """One of the three that show."""

    model_config = ConfigDict(frozen=True)

    key: str
    name: str
    why_now: str
    first_line: str | None  # None: code's pick, or Claude's line didn't pass the checks
    reasons: tuple[str, ...]  # code's reasons, as the rep reads them
    kinds: tuple[Kind, ...]
    ai_written: bool  # why now or the first line is Claude's


def code_pick(candidate: Candidate) -> Pick:
    """A candidate as code shows it: its own reasons, and no first line."""
    texts = tuple(reason.text for reason in candidate.reasons)
    return Pick(
        key=candidate.key,
        name=candidate.name,
        why_now=" ".join(texts[:2]),
        first_line=None,
        reasons=texts,
        kinds=tuple(candidate.kinds),
        ai_written=False,
    )


def code_picks(candidates: Sequence[Candidate]) -> list[Pick]:
    """Code's top 3, with code's reasons."""
    return [code_pick(candidate) for candidate in candidates[:PICKS]]


def candidates_of(saved: Sequence[Any] | None) -> list[Candidate]:
    """The candidates a row keeps. One that can't be read is left out."""
    return _read_all(Candidate, saved)


def picks_of(saved: Sequence[Any] | None) -> list[Pick]:
    """The picks a row keeps, in their order. One that can't be read is left out."""
    return _read_all(Pick, saved)[:PICKS]


def _read_all[T: BaseModel](shape: type[T], saved: Sequence[Any] | None) -> list[T]:
    found: list[T] = []
    for item in saved or ():
        try:
            found.append(shape.model_validate(item))
        except ValidationError:
            log.warning("first_calls_bad_row", extra={"shape": shape.__name__})
    return found


def as_json(items: Sequence[BaseModel]) -> list[dict[str, Any]]:
    return [item.model_dump(mode="json") for item in items]


# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "first-calls-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(
        raw.decode("utf-8").strip(), "first-calls-" + hashlib.sha256(raw).hexdigest()[:12]
    )


class PickAnswer(BaseModel):
    """One pick in Claude's form. Every field is required and none may be null."""

    id: str = Field(description="The candidate's id, exactly as it is in the list, like c3.")
    why_now: str = Field(description="Why this call matters today: one or two short sentences.")
    first_line: str = Field(description="One sentence the rep can say to open the call.")


class FirstCallsAnswer(BaseModel):
    """Claude's form: its three picks, the best call first (core.claude.forms)."""

    picks: list[PickAnswer] = Field(description="Three picks from the list, the best first.")


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one person's day, and what code needs to check the answer."""

    text: str
    listed: Mapping[str, Candidate]  # each id Claude may answer with, and its candidate
    facts: Mapping[str, Facts]  # by id: every number, day and name that candidate was given
    back: Mapping[str, str]  # each label and the name it stands for. Empty when names went


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def build_request(candidates: Sequence[Candidate], *, today: date, names_ok: bool) -> Request:
    """The request for one person's day (see the module text)."""
    listed = {f"c{n}": candidate for n, candidate in enumerate(candidates, start=1)}
    labels = {key: f"{{company{key[1:]}}}" for key in listed}
    pairs: list[tuple[str, str]] = []
    if not names_ok:
        for key, candidate in listed.items():
            pairs += [(form, labels[key]) for form in company_forms(candidate.name)]
    today_line = f"Today is {day_words(today)}."
    lines: list[str] = []
    facts: dict[str, Facts] = {}
    for key, candidate in listed.items():
        reasons: list[str] = []
        for reason in candidate.reasons[:REASONS_SAID]:
            said = scrub(reason.text) if names_ok else hide_whole(scrub(reason.plain), pairs)
            reasons.append(_cut(said, REASON_CHARS))
        company = scrub(candidate.name) if names_ok else labels[key]
        lines.append(_json_line({"id": key, "company": company, "reasons": reasons}))
        days = {today, *(reason.day for reason in candidate.reasons if reason.day is not None)}
        facts[key] = Facts.of(
            today_line, *reasons, days=days, names=[candidate.name] if names_ok else []
        )
    text = "\n\n".join(
        [
            f"<today>\n{today_line}\n</today>",
            "<candidates>\n" + "\n".join(lines) + "\n</candidates>",
        ]
    )
    back = {} if names_ok else {labels[key]: listed[key].name for key in listed}
    return Request(text=text, listed=listed, facts=facts, back=back)


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class CheckedPicks:
    picks: tuple[Pick, ...]  # the three that show: Claude's that passed, then code's next best
    chosen: int  # how many of them Claude chose
    written: int  # how many carry Claude's words
    refused: int  # ids that aren't on the list, or came twice
    dropped: int  # sentences thrown out by the number check, and lines with an unknown label

    @property
    def ai_written(self) -> bool:
        return self.written > 0


def _named(lines: Sequence[str], back: Mapping[str, str]) -> tuple[str | None, int]:
    """Claude's checked line with each label turned back into its name. A line that still holds
    a label (one we never gave) is thrown out. Also how many were thrown out."""
    if not lines:
        return None, 0
    named = put_names_back(lines[0], back)
    return (None, 1) if named is None else (named, 0)


def check_answer(answer: FirstCallsAnswer, request: Request) -> CheckedPicks:
    """Claude's picks after code's checks (see the module text)."""
    picks: list[Pick] = []
    taken: set[str] = set()
    refused = dropped = written = 0
    for said in answer.picks:
        key = said.id.strip().lower()
        candidate = request.listed.get(key)
        if candidate is None or key in taken:
            refused += 1  # not one of code's candidates, or the same one again
            continue
        if len(picks) >= PICKS:
            break
        taken.add(key)
        facts = request.facts[key]
        why = check_lines([said.why_now], facts, most=1, line_max=WHY_CHARS)
        line = check_lines([said.first_line], facts, most=1, line_max=LINE_CHARS)
        why_now, lost_why = _named(why.lines, request.back)
        first_line, lost_line = _named(line.lines, request.back)
        dropped += why.dropped + line.dropped + lost_why + lost_line
        mine = code_pick(candidate)
        ai = why_now is not None or first_line is not None
        written += ai
        picks.append(
            mine.model_copy(
                update={
                    "why_now": why_now or mine.why_now,
                    "first_line": first_line,
                    "ai_written": ai,
                }
            )
        )
    chosen = len(picks)
    for key, candidate in request.listed.items():  # code's order: the best first
        if len(picks) >= PICKS:
            break
        if key not in taken:
            picks.append(code_pick(candidate))
    return CheckedPicks(tuple(picks), chosen, written, refused, dropped)


# --- Starting a day's list -----------------------------------------------------------------------


async def start_day(
    session: AsyncSession,
    user_id: uuid.UUID,
    day: date,
    candidates: Sequence[Candidate],
    *,
    counts: Mapping[str, int],
    tasks_unread: bool = False,
) -> uuid.UUID | None:
    """Saves this person's list for the day with code's top 3 in it, ready for Claude to look at.
    None when the day has a list already (another start made it). `tasks_unread`: HubSpot was
    too slow for the late tasks, so they aren't in it, and the row says so. Asks Claude
    nothing."""
    kept = list(candidates[:CANDIDATES_MOST])
    facts: dict[str, Any] = {"candidates": len(kept), "found": dict(counts)}
    if tasks_unread:
        facts[TASKS_UNREAD_KEY] = True
    made = await store.add(
        session,
        user_id=user_id,
        day=day,
        candidates=as_json(kept),
        picks=as_json(code_picks(kept)),
        facts=facts,
    )
    await session.commit()
    return made


def tasks_unread(row: CallPicks) -> bool:
    """This list was made without the late tasks, because HubSpot couldn't be read."""
    return (row.facts or {}).get(TASKS_UNREAD_KEY) is True


async def retake_day(
    session: AsyncSession,
    row: CallPicks,
    candidates: Sequence[Candidate],
    *,
    counts: Mapping[str, int],
) -> uuid.UUID | None:
    """The day's list made again, now that the late tasks could be read ("Run now"). The row's
    id when this call took it for a new list: the caller runs it. None when there is nothing to
    run: the tasks changed nothing (the list and its words stay, and the row stops saying the
    tasks are missing), or another start took it first. Asks Claude nothing."""
    kept = list(candidates[:CANDIDATES_MOST])
    if as_json(kept) == list(row.candidates or ()):
        await store.tasks_read(session, row.id, TASKS_UNREAD_KEY)
        await session.commit()
        return None
    taken = await store.retake(
        session,
        row.id,
        flag=TASKS_UNREAD_KEY,
        candidates=as_json(kept),
        picks=as_json(code_picks(kept)),
        facts={"candidates": len(kept), "found": dict(counts), "retaken": True},
    )
    await session.commit()
    return row.id if taken else None


# --- Running one ---------------------------------------------------------------------------------


type ClaudeSource = Callable[[], Claude]


class _Plain(Exception):
    """A list that can't go on, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


class FirstCallsRunner:
    """Asks Claude to pick each saved list's three, and knows which it is working on."""

    def __init__(self, *, sessions: async_sessionmaker[AsyncSession], claude: ClaudeSource) -> None:
        self.sessions = sessions
        self._claude = claude
        self._busy: set[uuid.UUID] = set()

    def running(self, picks_id: uuid.UUID) -> bool:
        return picks_id in self._busy

    async def run(
        self, picks_id: uuid.UUID, settings: Settings, *, now: datetime | None = None
    ) -> None:
        """One list to the end. It never raises: a problem ends it in plain words, and code's
        three stay."""
        self._busy.add(picks_id)
        try:
            await self._run(picks_id, settings, now or datetime.now(UTC))
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(picks_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            await self._fail(picks_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            await self._fail(
                picks_id,
                DAILY_LIMIT if daily else CAP_REACHED,
                code="daily_limit" if daily else "cap",
            )
        except ClaudeError as error:
            # The technical words go to the log; the page gets plain ones.
            log.warning("first_calls_failed", extra={"picks_id": str(picks_id), "why": str(error)})
            code, _ = claude_words(error)
            await self._fail(picks_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("first_calls_failed", extra={"picks_id": str(picks_id)})
            await self._fail(picks_id, SERVER_FAULT, code="server")
        finally:
            self._busy.discard(picks_id)

    async def _fail(self, picks_id: uuid.UUID, why: str, *, code: str) -> None:
        """Code's three stay as they were saved. The row says why, in one plain line."""
        async with self.sessions() as session:
            row = await store.by_id(session, picks_id)
            if row is not None and row.status == "drafting":
                row.facts = {**(row.facts or {}), "error_code": code}
                row.status, row.error, row.finished_at = "failed", why, datetime.now(UTC)
                await session.commit()

    async def _ask(
        self,
        session: AsyncSession,
        row: CallPicks,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[FirstCallsAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self._claude()
        instructions = prompt()
        with work.waiting_as(f"first_calls:{row.id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=FirstCallsAnswer,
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

    async def _run(self, picks_id: uuid.UUID, settings: Settings, now: datetime) -> None:
        async with self.sessions() as session:
            row = await store.by_id(session, picks_id)
            if row is None or row.status != "drafting":
                return
            candidates = candidates_of(row.candidates)
            version = prompt().version
            if not candidates:
                row.status, row.finished_at = "ready", now
                await session.commit()
                return
            gate = await may_ask(session, settings, "first_calls", now=now)
            if not gate.ok:
                # Code's three, as saved, and one plain line saying why.
                row.facts = {**(row.facts or {}), "gate": gate.code}
                row.status, row.error, row.finished_at = "ready", gate.words or SERVER_FAULT, now
                await session.commit()
                return
            names_ok = settings.hubspot_names_to_claude_ok
            request = build_request(
                candidates, today=now.astimezone(MELBOURNE).date(), names_ok=names_ok
            )
            row.facts = {**(row.facts or {}), "names_ok": names_ok, "prompt_version": version}
            await session.commit()  # nothing is held while Claude answers

            task = ai_task_settings(settings, FIRST_CALLS)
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
            row.picks = as_json(checked.picks)
            row.ai_written = checked.ai_written
            row.facts = {
                **(row.facts or {}),
                "chosen": checked.chosen,
                "refused": checked.refused,
                "dropped": checked.dropped,
            }
            row.error = None if checked.ai_written else NOTHING_KEPT
            row.status, row.finished_at = "ready", datetime.now(UTC)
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


def first_calls_runner(app: FastAPI) -> FirstCallsRunner:
    """The app's first calls runner, made on first use."""
    runner: FirstCallsRunner | None = getattr(app.state, "first_calls_runner", None)
    if runner is None:
        runner = FirstCallsRunner(sessions=sessions_of(app), claude=lambda: claude_of(app))
        app.state.first_calls_runner = runner
    return runner


# --- Reading a day's picks (free: no Claude request) ---------------------------------------------


@dataclass(frozen=True)
class DayPicks:
    """A person's first calls for one day, as they were saved."""

    day: date
    picks: tuple[Pick, ...]
    ai_written: bool
    note: str | None  # one plain line: why these are code's picks
    made_at: datetime
    tasks_note: str | None = None  # one plain line: the late tasks are missing from the list


def day_of(now: datetime) -> date:
    return now.astimezone(MELBOURNE).date()


async def picks_today(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> DayPicks | None:
    """This person's first calls for today (Melbourne's day), from the saved row. None when none
    were made, or the list came up empty. It reads one row and asks nobody anything."""
    row = await store.of_day(session, user_id, day_of(now))
    if row is None:
        return None
    picks = tuple(picks_of(row.picks))
    if not picks:
        return None
    return DayPicks(
        day=row.day,
        picks=picks,
        ai_written=row.ai_written,
        note=row.error,
        made_at=row.finished_at or row.created_at,
        tasks_note=TASKS_UNREAD if tasks_unread(row) else None,
    )


async def pick_for(
    session: AsyncSession, user_id: uuid.UUID, company_key: str, now: datetime
) -> Pick | None:
    """This person's pick for this company today, when it is one of their three."""
    found = await picks_today(session, user_id, now)
    if found is None:
        return None
    return next((pick for pick in found.picks if pick.key == company_key), None)
