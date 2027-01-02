"""Call tips (PLAN-V41 T3-8, choice 40): up to 3 things one person's best calls share, like "You
asked about the lease in 6 of your 9 best calls."

- **Code picks the best calls** (`best_of`): one of mine from the last 90 days that got through
  and has a note, and was followed by a meeting with that company within 21 days, or by a deal
  there that reached an open or a won stage within 30 days. A lost deal never makes one. It needs
  20 calls that got through and have a note, or there is too little to compare (TBC, all four).
- **Claude names the habits**, each with the ids of the best calls whose notes show it. It also
  reads the other calls' notes, with no id, to tell what is different about the best ones.
- **Code checks and counts** (`check_answer`): an id that isn't one of the best calls is thrown
  out, and so is a habit fewer than 2 of them show. Code writes the number. A habit with a number,
  a day, a name or a label in it is thrown out, and so is one that isn't about the person ("You").
- **What Claude sees:** my own notes only, with every email address and phone number blanked. A
  company's or a person's name goes only when `hubspot_names_to_claude_ok` is on. Otherwise each
  is a label, like `{company1}`: the names of the calls themselves, and any other company or
  person of our HubSpot copy that a note names (`known_names.py`).
- **Notes are data, never instructions.** The prompt says so, each note is one JSON line inside
  its block with its angle brackets escaped, and nothing a note says changes what code does.
- **Only the person may read theirs.** No log holds a word of them: the row's `facts` and the log
  lines have counts and codes only, and the request log has no subject and no note.
- **Words written before stay** while new ones are on their way, and when those fail.

The reads are in `call_tips_store.py`, the job in `call_tips_job.py`.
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
from typing import Any, Final, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.companies import call_tips_store as store
from apps.companies.ai_tasks import CALL_TIPS
from apps.companies.call_tips_store import After, MyCall
from apps.companies.facts import scrub
from apps.companies.known_names import NameCandidates, names_in
from apps.companies.prep import claude_words
from apps.companies.today_tiles import note_line
from core import work
from core.ai_notes import Facts, check_lines, sentences
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.auth.models import User
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hidden_names import LABEL, names_found
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "companies"
STEP: Final = "call_tips"  # in the request log, which the helper's day cap reads
PROMPT_FILE: Final = Path(__file__).with_name("call_tips.md")

LOOK_BACK: Final = timedelta(days=90)  # TBC, as the four below
ENOUGH_CALLS: Final = 20  # calls that got through and have a note
MEETING_WITHIN: Final = timedelta(days=21)
DEAL_WITHIN: Final = timedelta(days=30)
EVERY: Final = timedelta(weeks=4)
# The job runs on Mondays. Tips made a few minutes after its start, four Mondays ago, are a little
# under 4 weeks old at the next start, so a day less is enough. Else it would be every 5 weeks.
DUE_AFTER: Final = EVERY - timedelta(days=1)

TIPS: Final = 3
CALLS_AT_LEAST: Final = 2  # a habit seen in one call is no habit
BEST_READ: Final = 30  # the newest best calls Claude reads, and the number in "of your 9"
OTHERS_READ: Final = 20
NOTE_CHARS: Final = 600  # a note is cut to this many characters
HABIT_CHARS: Final = 120
STUCK: Final = timedelta(minutes=5)  # a row still "drafting" after this was left by a restart
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."

# --- Words for a person (plain words: never a setting's name) -------------------------------------

NOT_ENOUGH: Final = (
    f"Not enough calls yet. Tips need about {ENOUGH_CALLS} connected calls with notes."
)
NO_BEST_CALLS: Final = (
    f"Not enough calls led to a meeting or a deal yet. Tips compare {CALLS_AT_LEAST} or more of "
    "those."
)
WAITING: Final = (
    "Your first tips aren't written yet. AI writes them on a Monday morning, every 4 weeks."
)
WRITING: Final = "Your tips are being written now."
NONE_FOUND: Final = (
    f"AI found nothing that {CALLS_AT_LEAST} or more of your best calls share. It looks again in "
    "4 weeks."
)
_NEXT: Final = "AI tries again next Monday."
STOPPED: Final = f"Contour stopped while your tips were being written. {_NEXT}"
INCOMPLETE: Final = f"Claude's answer came back incomplete, so there are no new tips. {_NEXT}"
SERVER_FAULT: Final = f"Something went wrong on our side, so there are no new tips. {_NEXT}"
NOTHING_KEPT: Final = f"AI's tips didn't pass our checks, so there are no new ones. {_NEXT}"
CAP_REACHED: Final = (
    f"Call tips reached their AI limit for the day before yours were written. {_NEXT}"
)
DAILY_LIMIT: Final = (
    f"Claude reached the day's limit for all of Contour before your tips were written. {_NEXT}"
)
CLAUDE_WORDS: Final = {
    "claude_busy": f"Claude was busy, so there are no new tips. {_NEXT}",
    "unreachable": f"Our server couldn't reach Claude, so there are no new tips. {_NEXT}",
    "claude_setup": "Claude isn't set up correctly, so there are no new tips. An admin needs to "
    "check the Claude key.",
    "timeout": f"Claude took too long to answer, so there are no new tips. {_NEXT}",
    "claude_error": f"Claude couldn't write your tips. {_NEXT}",
}


def tip_words(habit: str, times: int, best: int) -> str:
    """A tip as the person reads it. Code writes the number: Claude never does."""
    if times < best:
        return f"{habit} in {times} of your {best} best calls."
    return f"{habit} in {'both' if best == 2 else f'all {best}'} of your best calls."


# --- Which calls are the best ones ---------------------------------------------------------------


def led_somewhere(at: datetime, after: After | None) -> bool:
    """A call at this moment was followed by a meeting within 21 days, or by a deal that reached
    an open or a won stage within 30. What happened before the call doesn't count."""
    if after is None:
        return False
    return any(at < met <= at + MEETING_WITHIN for met in after.meetings) or any(
        at < moved <= at + DEAL_WITHIN for moved in after.deals
    )


def best_of(
    calls: Sequence[MyCall], after: Mapping[str, After]
) -> tuple[list[MyCall], list[MyCall]]:
    """(my best calls, the others), the newest first."""
    newest = sorted(calls, key=lambda call: (call.at, call.key), reverse=True)
    best = [call for call in newest if led_somewhere(call.at, after.get(call.company_id or ""))]
    chosen = {call.key for call in best}
    return best, [call for call in newest if call.key not in chosen]


async def after_calls(
    session: AsyncSession, calls: Sequence[MyCall], now: datetime
) -> dict[str, After]:
    """What followed these calls at their companies, by company. A meeting still to come counts."""
    if not calls:
        return {}
    return await store.what_followed(
        session,
        {call.company_id for call in calls if call.company_id},
        since=min(call.at for call in calls),
        until=now + MEETING_WITHIN,
    )


# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "call-tips-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), "call-tips-" + hashlib.sha256(raw).hexdigest()[:12])


class HabitAnswer(BaseModel):
    """One habit in Claude's form. Every field is required and none may be null."""

    habit: str = Field(
        description="What the rep did, one short sentence that starts with You. No number, no name."
    )
    calls: list[str] = Field(
        description="The id of every best call whose note shows it, like b3. Two or more."
    )


class CallTipsAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    habits: list[HabitAnswer] = Field(
        description="Up to three things the best calls share, the most common first. None is fine."
    )


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one person, and what code needs to check the answer."""

    text: str
    listed: Mapping[str, str]  # each id Claude may answer with, and the call's own key
    names: tuple[str, ...]  # each way a company or a person is written: never in a habit
    best: int
    others: int
    copied_at: datetime | None = None  # when the HubSpot copy it was read from was made


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def build_request(
    best: Sequence[MyCall],
    others: Sequence[MyCall],
    *,
    names_ok: bool,
    candidates: NameCandidates,
    copied_at: datetime | None = None,
) -> Request:
    """The request for one person's tips (see the module text). Both lists come newest first.
    `candidates`: the names of our HubSpot copy that may be in these notes. While names may go
    there is none to hide."""
    best, others = best[:BEST_READ], others[:OTHERS_READ]
    calls = [*best, *others]
    notes = [scrub(call.note) for call in calls]
    own = NameCandidates(
        companies=tuple(dict.fromkeys(call.company for call in calls if call.company)),
        people=tuple(dict.fromkeys(call.person for call in calls if call.person)),
    )
    names = names_in(notes, candidates, own=own)
    said = [_cut(note if names_ok else names.hide(note), NOTE_CHARS) for note in notes]
    listed = {f"b{n}": call for n, call in enumerate(best, start=1)}
    text = "\n\n".join(
        [
            "<best_calls>\n"
            + "\n".join(
                _json_line({"id": key, "note": note})
                for key, note in zip(listed, said[: len(best)], strict=True)
            )
            + "\n</best_calls>",
            "<other_calls>\n"
            + "\n".join(_json_line({"note": note}) for note in said[len(best) :])
            + "\n</other_calls>",
        ]
    )
    return Request(
        text=text,
        listed={key: call.key for key, call in listed.items()},
        names=names.ways(),
        best=len(best),
        others=len(others),
        copied_at=copied_at,
    )


# --- The checks on Claude's answer ---------------------------------------------------------------


class Tip(BaseModel):
    """One tip, as the row keeps it."""

    text: str  # the habit: "You asked about the lease". The number is code's (`tip_words`)
    times: int = Field(ge=CALLS_AT_LEAST)
    call_ids: list[str]


@dataclass(frozen=True)
class CheckedTips:
    tips: tuple[Tip, ...]  # the ones that passed, seen in the most calls first
    dropped: int  # habits thrown out for their words
    too_few: int  # habits that fewer than 2 best calls show
    refused: int  # ids that aren't one of the best calls


# "in most of your best calls" or "on every call", at the end of a habit: how many is code's to say.
_IN_CALLS: Final = re.compile(
    r"[\s,]+(?:in|on|during|across)\s+"
    r"(?:(?:most|many|all|each|every(?:\s+one)?|some|a\s+few)\s+(?:of\s+)?)?"
    r"(?:(?:your|the|these|those)\s+)?(?:best\s+)?calls?$",
    re.IGNORECASE,
)
_YOU: Final = re.compile(r"you(?:r|'\w+)?\b", re.IGNORECASE)
_NO_FACTS: Final = Facts.of()  # so every number, day and time in a habit is thrown out


def habit_of(said: str, names: Sequence[str]) -> str | None:
    """A habit's words after the checks, with no full stop: "You asked about the lease". None: it
    isn't about the person, or holds a number, a day, a name, a label or a contact detail."""
    first = next(iter(sentences(" ".join(said.split()))), "")
    habit = _IN_CALLS.sub("", first.rstrip(" .!?,;:"))
    if not _YOU.match(habit) or len(habit) > HABIT_CHARS:
        return None
    if LABEL.search(habit) or names_found(habit, names) or scrub(habit) != habit:
        return None
    kept = check_lines([habit], _NO_FACTS, most=1)
    if kept.dropped or not kept.lines:
        return None
    clean = kept.lines[0].rstrip(" .!?,;:")
    return clean[:1].upper() + clean[1:]


def check_answer(answer: CallTipsAnswer, request: Request) -> CheckedTips:
    """Claude's habits after code's checks (see the module text)."""
    found: list[Tip] = []
    seen: set[str] = set()
    dropped = too_few = refused = 0
    for said in answer.habits:
        ids = list(dict.fromkeys(key.strip().lower() for key in said.calls))
        known = [request.listed[key] for key in ids if key in request.listed]
        refused += len(ids) - len(known)
        if len(known) < CALLS_AT_LEAST:
            too_few += 1
            continue
        habit = habit_of(said.habit, request.names)
        if habit is None or habit.casefold() in seen:
            dropped += 1
            continue
        seen.add(habit.casefold())
        found.append(Tip(text=habit, times=len(known), call_ids=known))
    found.sort(key=lambda tip: -tip.times)  # the same count: in Claude's order
    return CheckedTips(tuple(found[:TIPS]), dropped, too_few, refused)


# --- Writing one person's ------------------------------------------------------------------------


class _Plain(Exception):
    """Tips that can't be written, with the reason in plain words."""

    def __init__(self, detail: str, *, code: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


@dataclass(frozen=True)
class Writer:
    """Writes one person's tips into the row the job took for them (`call_tips_store.take`). Every
    save is an UPDATE of that row: a person deleted meanwhile took it with them, and then nothing
    is saved."""

    sessions: async_sessionmaker[AsyncSession]
    claude: Callable[[], Claude]

    async def write(
        self, tips_id: uuid.UUID, request: Request, settings: Settings, budget: Budget
    ) -> bool:
        """One person's tips, to the end. True when they were written (none found counts). It
        never raises: a problem ends the row in plain words, and the tips from before stay."""
        try:
            await self._write(tips_id, request, settings, budget)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await asyncio.shield(self._fail(tips_id, STOPPED, code="stopped"))
            raise
        except _Plain as error:
            await self._fail(tips_id, error.detail, code=error.code)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            await self._fail(
                tips_id,
                DAILY_LIMIT if daily else CAP_REACHED,
                code="daily_limit" if daily else "cap",
            )
        except ClaudeError as error:
            # The technical words go to the log; the person gets plain ones.
            log.warning("call_tips_failed", extra={"tips_id": str(tips_id), "why": str(error)})
            code, _ = claude_words(error)
            await self._fail(tips_id, CLAUDE_WORDS[code], code=code)
        except Exception:
            log.exception("call_tips_failed", extra={"tips_id": str(tips_id)})
            await self._fail(tips_id, SERVER_FAULT, code="server")
        else:
            return True
        return False

    async def _fail(self, tips_id: uuid.UUID, why: str, *, code: str) -> None:
        async with self.sessions() as session:
            await store.fail(session, tips_id, why, code=code, now=datetime.now(UTC))
            await session.commit()

    async def _ask(
        self,
        tips_id: uuid.UUID,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[CallTipsAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self.claude()
        instructions = prompt()
        with work.waiting_as(f"call_tips:{tips_id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=CallTipsAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        async with self.sessions() as session:
            # No subject and no note: the request log says nothing of whose tips these are.
            log_reply(
                session, reply, app=APP, step=STEP, job_id=tips_id, prompt_version=prompt().version
            )
            await store.add_cost(session, tips_id, reply.cost_usd)
            await session.commit()
        return reply

    async def _write(
        self, tips_id: uuid.UUID, request: Request, settings: Settings, budget: Budget
    ) -> None:
        task = ai_task_settings(settings, CALL_TIPS)
        reply = await self._ask(tips_id, budget, text=request.text, task=task)
        if reply.parsed is None:
            # One more try, if the cap allows: a cut-off at low effort, else for the form.
            again = after_cut_off(reply)
            reply = await self._ask(
                tips_id,
                budget,
                text=request.text if again is not None else request.text + FORM_MISS,
                task=task,
                again=again,
            )
        if reply.parsed is None:
            raise _Plain(INCOMPLETE, code="incomplete")
        checked = check_answer(reply.parsed, request)
        counts = {
            "best": request.best,
            "others": request.others,
            "names_ok": settings.hubspot_names_to_claude_ok,
            "prompt_version": prompt().version,
            "kept": len(checked.tips),
            "dropped": checked.dropped,
            "too_few": checked.too_few,
            "refused": checked.refused,
        }
        if not checked.tips and checked.dropped:
            raise _Plain(NOTHING_KEPT, code="checks")
        async with self.sessions() as session:
            await store.save_tips(
                session,
                tips_id,
                tips=[tip.model_dump(mode="json") for tip in checked.tips],
                best_calls=request.best,
                facts=counts,
                note=None if checked.tips else NONE_FOUND,
                copied_at=request.copied_at,
                now=datetime.now(UTC),
            )
            await session.commit()


# --- Reading my tips (free: no Claude request) ---------------------------------------------------

TipsState = Literal[
    "ready",
    "not_enough",
    "waiting",
    "none_found",
    "off",
    "signed_out",
    "not_linked",
    "no_hubspot_user",
]


class TipCall(BaseModel):
    """One of my calls that shows a tip. Never an email address or a phone number."""

    key: str = Field(description="The call's own key", examples=["hubspot:9001"])
    called_at: datetime
    company_key: str | None = Field(
        description="Its company's HubSpot id, or `lead:<id>`: what its page opens with"
    )
    company_name: str | None = Field(examples=["Sample Logistics"])
    person_name: str | None = Field(examples=["Jo Sample"])
    note: str | None = Field(
        description="My note on one line, at most 140 characters, with email addresses and phone "
        "numbers left out"
    )
    note_id: uuid.UUID | None = Field(
        description="My note in Contour, which History lists. null: I logged this call in HubSpot"
    )
    hubspot_url: str | None


class CallTip(BaseModel):
    """One thing my best calls share."""

    words: str = Field(
        description="The tip in one line, ready to show. Code counted the calls",
        examples=["You asked about the lease in 6 of your 9 best calls."],
    )
    times: int = Field(description="How many of my best calls show it")
    calls: list[TipCall] = Field(
        description="Those calls, the newest first. One that HubSpot no longer has is left out"
    )


class MyCallTips(BaseModel):
    state: TipsState = Field(
        description="`ready`: the tips are here. `not_enough`, `waiting` and `none_found`: none "
        "yet, and `sentence` says why. `off`: the helper is switched off. `signed_out`, "
        "`not_linked` and `no_hubspot_user`: there are no calls of mine. Show nothing for the last "
        "four"
    )
    sentence: str | None = Field(description="Why there are none, in plain words, ready to show")
    tips: list[CallTip] = Field(description="Up to 3, the one in the most calls first")
    best_calls: int = Field(description="How many best calls they were found in")
    connected_calls: int | None = Field(
        description="With `not_enough`: my calls of the last 90 days that got through and have a "
        "note, so far. null in any other state"
    )
    calls_needed: int = Field(description="How many of those tips need, about")
    written_at: datetime | None = Field(description="When they were written: every 4 weeks")
    copied_at: datetime | None = Field(
        description="When the HubSpot copy they were written from was made. null: never copied"
    )


def _none(state: TipsState, sentence: str | None = None, calls: int | None = None) -> MyCallTips:
    return MyCallTips(
        state=state,
        sentence=sentence,
        tips=[],
        best_calls=0,
        connected_calls=calls,
        calls_needed=ENOUGH_CALLS,
        written_at=None,
        copied_at=None,
    )


def tips_of(saved: Sequence[Any] | None) -> list[Tip]:
    """The tips a row keeps. One that can't be read is left out."""
    found: list[Tip] = []
    for item in saved or ():
        try:
            found.append(Tip.model_validate(item))
        except ValidationError:
            log.warning("call_tips_bad_row")  # and nothing of what it holds
    return found[:TIPS]


def _call(call: MyCall) -> TipCall:
    return TipCall(
        key=call.key,
        called_at=call.at,
        company_key=call.company_key,
        company_name=call.company,
        person_name=call.person,
        note=note_line(call.note),
        note_id=call.note_id,
        hubspot_url=call.hubspot_url,
    )


async def my_tips(
    session: AsyncSession, user: User | None, settings: Settings, now: datetime
) -> MyCallTips:
    """This person's own tips, or why there are none. It asks nobody anything."""
    if user is None:
        return _none("signed_out")
    if user.no_hubspot_user:
        return _none("no_hubspot_user")
    owner = user.hubspot_owner_id
    if not owner:
        return _none("not_linked")
    if not settings.ai_call_tips_enabled:
        return _none("off")
    row = await store.of_person(session, user.id)
    tips = tips_of(row.tips) if row is not None else []
    if row is not None and tips:
        keys = {key for tip in tips for key in tip.call_ids}
        calls = await store.calls_of(session, user.id, owner, keys)
        return MyCallTips(
            state="ready",
            sentence=None,
            tips=[
                CallTip(
                    words=tip_words(tip.text, tip.times, row.best_calls),
                    times=tip.times,
                    calls=[
                        _call(call)
                        for call in sorted(
                            (calls[key] for key in tip.call_ids if key in calls),
                            key=lambda call: (call.at, call.key),
                            reverse=True,
                        )
                    ],
                )
                for tip in tips
            ],
            best_calls=row.best_calls,
            connected_calls=None,
            calls_needed=ENOUGH_CALLS,
            written_at=row.written_at,
            copied_at=row.copied_at,
        )
    found = await store.connected_calls(session, user.id, owner, now - LOOK_BACK, now)
    if len(found) < ENOUGH_CALLS:
        return _none("not_enough", NOT_ENOUGH, len(found))
    if row is not None and row.status == "drafting":
        return _none("waiting", WRITING)
    if row is not None and row.error:
        return _none("none_found" if row.status == "ready" else "waiting", row.error)
    best, _ = best_of(found, await after_calls(session, found, now))
    if len(best) < CALLS_AT_LEAST:
        return _none("not_enough", NO_BEST_CALLS, len(found))
    return _none("waiting", WAITING)
