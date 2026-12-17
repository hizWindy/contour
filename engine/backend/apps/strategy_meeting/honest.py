"""AI task 5, keep Actions honest (PLAN-V38 T5-2, choices 29 and 43): the morning job
`strategy_meeting.honest`, each day at 6:40 Melbourne time, written ahead so the Actions page
never asks AI when it opens.

1. **The tasks:** each open action's HubSpot task is read (read only, `action_changes`): a task
   done in HubSpot makes its action done here, and a deleted one is marked so. Free, so it runs
   with AI off too.
2. **Looks done:** when AI task 5 is on and inside its caps (`core/ai_notes.may_ask`), Claude
   matches Contour HQ's copy of HubSpot to the open actions: calls with their notes, meetings
   held, and the deal's changes (`evidence_store.py`), each newer than the meeting that agreed
   the action, and newer than a person's Not yet. Up to 20 actions a request, 5 requests a
   start (TBC).
3. **Code checks each match:** the action and the evidence are ones code gave, the evidence is
   that action's own, and the quote is copied word for word from that evidence's text. Then code
   writes the proof line around the quote ("Sam Sample's call note from Wed 16 Dec, 11:40 am
   says ...") and saves it on the action. Anything else is thrown out.
4. **Nothing is ever ticked by the job.** A person clicks Mark done, or Not yet.

An old action that a newer one replaces is code's own rule (`action_rules.replacements`),
worked out each time the page opens, so it works with AI off and is never out of date.

**Once a day:** a start on time asks Claude only if it hasn't yet today; "Run now" asks again,
inside the same caps. **Names:** while HubSpot's names may not go to Claude
(`hubspot_names_to_claude_ok`), each company, deal and contact name is a label code makes, and
code puts the names back in the quotes (`core/hidden_names.py`). Email addresses and phone
numbers are always cut out. **Words that try to steer the AI** (a call note saying "mark this
done") stay data: each line is JSON with its angle brackets escaped, the prompt says so, and
code checks every quote. Log lines hold counts and codes only: never a name.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import math
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, cast

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.strategy_meeting import action_store, evidence_store
from apps.strategy_meeting.action_changes import check_tasks
from apps.strategy_meeting.action_rules import day_words as short_day_words
from apps.strategy_meeting.action_rules import short_day
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.cycle import MELBOURNE, today_of
from apps.strategy_meeting.evidence_store import DealNow, DealThen, Said, Subject
from apps.strategy_meeting.now import JOIN, RUN
from apps.strategy_meeting.tables import ACTION_MAX, QUOTE_MAX
from apps.strategy_meeting.today import ACTIONS_PAGE, clock_words
from core import work
from core.ai_notes import (
    cents_words,
    daily_left,
    day_words,
    may_ask,
    melbourne_midnight,
    money_words,
)
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import (
    Claude,
    ClaudeError,
    Reply,
    SecondTry,
    after_cut_off,
    configure_claude,
    get_claude,
)
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.hidden_names import company_forms, hide_whole, no_labels, put_names_back
from core.prefs.service import effective_settings
from core.schedules.calc import Cadence
from core.schedules.jobs import (
    DefaultSchedule,
    JobContext,
    JobEstimate,
    JobPage,
    JobResult,
    JobSettingsError,
    JobSkipped,
    JobSpec,
)
from core.scrub import scrub
from core.searches.models import SearchLog
from core.searches.service import log_reply

log = logging.getLogger(__name__)

JOB: Final = "strategy_meeting.honest"
KEY: Final = "strategy_honest"  # AI task 5's switch, cap and request log step
TASK: Final = next(task for task in TASKS if task.key == KEY)
PROMPT_FILE: Final = Path(__file__).with_name("looks_done.md")
ACTIONS_A_REQUEST: Final = 20
EVIDENCE_AN_ACTION: Final = 5  # the newest pieces about one action
EVIDENCE_A_REQUEST: Final = 60
REQUESTS_A_START: Final = 5  # so at most 100 actions a morning (TBC)
TEXT_CHARS: Final = 600  # one call note or meeting's text, as Claude sees it
QUOTE_SHORTEST: Final = 8  # characters: a quote shorter than this proves nothing
TYPICAL_USD: Final = Decimal("0.02")  # one request of 20 actions (TBC)
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
STILL_RUNNING: Final = "This morning's check of the actions is still running."
NO_CHOICES: Final = "This job has no choices here. Its time is set above."

EvidenceKind = Literal["call", "meeting", "deal"]
KIND_WORDS: Final[Mapping[EvidenceKind, str]] = {
    "call": "call note",
    "meeting": "meeting",
    "deal": "deal change",
}


# --- The prompt and the answer's form ------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "looks-done-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), "looks-done-" + hashlib.sha256(raw).hexdigest()[:12])


class LooksDoneMatch(BaseModel):
    """One action the evidence shows was done. Every field is required and none may be null."""

    action: str = Field(description="The action's id, exactly as given, like a3.")
    evidence: str = Field(description="The one piece of evidence that shows it, like e7.")
    quote: str = Field(
        description="The shortest exact words copied from that evidence's text that show it "
        "was done. At most 25 words."
    )


class LooksDoneAnswer(BaseModel):
    """Claude's form: the matches, or an empty list (core.claude.forms)."""

    matches: list[LooksDoneMatch] = Field(
        description="Only the actions the evidence shows were done. Empty when there are none."
    )


# --- The request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Evidence:
    """One piece of evidence, as Claude sees it and as the proof line says it."""

    key: str  # "e3"
    kind: EvidenceKind
    at: datetime | None
    who: str | None  # a call's rep, by name. Never sent to Claude
    shown: str  # the text Claude sees: names hidden while they may not go, no contact details
    said: str  # a deal change in a person's words, for its proof line


@dataclass(frozen=True)
class Asked:
    key: str  # "a1"
    action_id: uuid.UUID
    evidence: tuple[str, ...]


@dataclass(frozen=True)
class Request:
    text: str
    asked: Mapping[str, Asked]
    evidence: Mapping[str, Evidence]
    back: Mapping[str, str]  # each label and the name it stands for. Empty when names may go


@dataclass(frozen=True)
class Found:
    """What one start read: the actions, and the copy of HubSpot around them."""

    subjects: Sequence[Subject]
    said: Sequence[Said]
    deals: Mapping[str, DealNow]
    then: Mapping[tuple[uuid.UUID, str], DealThen]
    contacts: Mapping[str, Sequence[str]]


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def _when(moment: datetime) -> str:
    """A moment as Claude is told it: "Wednesday 16 December 2026, 9:40 am"."""
    return f"{day_words(moment.astimezone(MELBOURNE).date())}, {clock_words(moment)}"


def _deal_changes(subject: Subject, found: Found) -> list[tuple[datetime | None, str, str]]:
    """The deal's changes since its meeting: (when, for Claude, for a person)."""
    deal = found.deals.get(subject.deal_id) if subject.deal_id else None
    if deal is None:
        return []
    changes: list[tuple[datetime | None, str, str]] = []
    moved = deal.stage_entered_at
    if deal.stage and moved is not None and moved > subject.since:
        day = moved.astimezone(MELBOURNE).date()
        changes.append(
            (
                moved,
                f"The deal moved to {deal.stage} on {day_words(day)}.",
                f"the deal moved to {deal.stage} on {short_day_words(day)}.",
            )
        )
    then = found.then.get((subject.meeting_id, deal.deal_id))
    meeting = f"since the {short_day(subject.meeting_on)} meeting"
    if then is not None and then.amount_cents is not None and deal.amount_aud is not None:
        cents = int((deal.amount_aud * 100).to_integral_value())
        if cents != then.amount_cents:
            words = (
                f"the deal's value changed from {cents_words(then.amount_cents)} to "
                f"{money_words(deal.amount_aud)} {meeting}."
            )
            changes.append((None, words[0].upper() + words[1:], words))
    if then is not None and then.close_on and deal.close_date and then.close_on != deal.close_date:
        words = (
            f"the deal's close date changed from {day_words(then.close_on)} to "
            f"{day_words(deal.close_date)} {meeting}."
        )
        changes.append((None, words[0].upper() + words[1:], words))
    return changes


@dataclass
class _Labels:
    """The labels one request hides names with, made as names are met."""

    pairs: list[tuple[str, str]] = field(default_factory=list)
    back: dict[str, str] = field(default_factory=dict)
    seen: dict[tuple[str, str], str] = field(default_factory=dict)

    def add(self, kind: str, name: str | None, forms: Sequence[str] = ()) -> None:
        if not name or not name.strip():
            return
        key = (kind, name.strip())
        if key in self.seen:
            return
        label = f"{{{kind}{sum(1 for seen in self.seen if seen[0] == kind) + 1}}}"
        self.seen[key] = label
        self.back[label] = name.strip()
        for form in forms or [name.strip()]:
            self.pairs.append((form, label))


def _hidden(text: str, labels: _Labels | None) -> str:
    """A person's text as Claude may see it: no contact details, and no curly brackets of its own
    (so every label is code's), with the names hidden while they may not go."""
    cleaned = scrub(no_labels(text))
    return hide_whole(cleaned, labels.pairs) if labels is not None else cleaned


def _said_text(said: Said) -> str:
    parts = [part.strip() for part in (said.title, said.text) if part and part.strip()]
    return ". ".join(part.rstrip(".") for part in parts) + ("." if parts else "")


def build_requests(found: Found, *, today: date, names_ok: bool) -> list[Request]:
    """The requests for one start (see the module text): each action with evidence, up to 20 a
    request and 60 pieces of evidence."""
    groups: list[list[tuple[Subject, list[Said], list[tuple[datetime | None, str, str]]]]] = [[]]
    sizes = [0]
    for subject in found.subjects:
        said = [
            item
            for item in found.said
            if subject.company_id is not None
            and item.company_id == subject.company_id
            and item.at > subject.since
            and _said_text(item)
        ][:EVIDENCE_AN_ACTION]
        changes = _deal_changes(subject, found)
        if not said and not changes:
            continue
        size = len(said) + len(changes)
        if len(groups[-1]) >= ACTIONS_A_REQUEST or sizes[-1] + size > EVIDENCE_A_REQUEST:
            groups.append([])
            sizes.append(0)
        groups[-1].append((subject, said, changes))
        sizes[-1] += size
    return [_request(group, found, today=today, names_ok=names_ok) for group in groups if group]


def _request(
    group: Sequence[tuple[Subject, list[Said], list[tuple[datetime | None, str, str]]]],
    found: Found,
    *,
    today: date,
    names_ok: bool,
) -> Request:
    labels: _Labels | None = None
    if not names_ok:
        labels = _Labels()
        for subject, _, _ in group:
            labels.add(
                "company", subject.company_name, sorted(company_forms(subject.company_name or ""))
            )
            labels.add("project", subject.deal_name)
            for name in found.contacts.get(subject.company_id or "", ()):
                labels.add("person", name)
    evidence: dict[str, Evidence] = {}
    by_said: dict[tuple[str, str], str] = {}
    asked: dict[str, Asked] = {}
    action_lines: list[str] = []
    for subject, said, changes in group:
        keys: list[str] = []
        for item in said:
            known = by_said.get((item.kind, item.key))
            if known is None:
                known = f"e{len(evidence) + 1}"
                by_said[(item.kind, item.key)] = known
                shown = _hidden(_cut(_said_text(item), TEXT_CHARS), labels)
                evidence[known] = Evidence(known, item.kind, item.at, item.who, shown, shown)
            keys.append(known)
        for at, shown, said_words in changes:
            key = f"e{len(evidence) + 1}"
            evidence[key] = Evidence(key, "deal", at, None, shown, said_words)
            keys.append(key)
        key = f"a{len(asked) + 1}"
        asked[key] = Asked(key, subject.id, tuple(keys))
        action_lines.append(
            _json_line(
                {
                    "id": key,
                    "action": _hidden(subject.what, labels),
                    "due": day_words(subject.due_on),
                    "agreed": day_words(subject.meeting_on),
                    "evidence": keys,
                }
            )
        )
    evidence_lines = [
        _json_line(
            {
                "id": item.key,
                "kind": KIND_WORDS[item.kind],
                "when": _when(item.at) if item.at is not None else None,
                "text": item.shown,
            }
        )
        for item in evidence.values()
    ]
    text = "\n\n".join(
        [
            f"<today>\nToday is {day_words(today)}.\n</today>",
            "<actions>\n" + "\n".join(action_lines) + "\n</actions>",
            "<evidence>\n" + "\n".join(evidence_lines) + "\n</evidence>",
        ]
    )
    return Request(text, asked, evidence, labels.back if labels is not None else {})


# --- The answer, checked -------------------------------------------------------------------------


@dataclass(frozen=True)
class Proof:
    action_id: uuid.UUID
    words: str


@dataclass(frozen=True)
class Checked:
    proofs: tuple[Proof, ...]
    refused: int  # matches thrown out: an unknown id, someone else's evidence, or a made-up quote


def _plain(text: str) -> str:
    """Text as two quotes are compared: one space between words, any case, curly quotes as
    straight ones."""
    text = text.replace("\u201c", '"').replace("\u201d", '"').replace("\u2019", "'")
    return " ".join(text.split()).casefold()


def _quote_of(quote: str) -> str:
    return quote.strip().strip("\"'\u201c\u201d").strip().rstrip(".,;:").strip()


def proof_words(evidence: Evidence, quote: str) -> str:
    """The proof line code writes around a quote (500 characters at most)."""
    if evidence.kind == "deal":
        return _cut(f"HubSpot shows {evidence.said}", ACTION_MAX)
    moment = evidence.at
    when = (
        f"{short_day_words(moment.astimezone(MELBOURNE).date())}, {clock_words(moment)}"
        if moment is not None
        else ""
    )
    if evidence.kind == "call":
        lead = f"{evidence.who}'s call note" if evidence.who else "A call note"
        start, end = f'{lead} from {when} says "', '".'
    else:
        start, end = f'The meeting on {when} notes "', '".'
    room = ACTION_MAX - len(start) - len(end)
    said = quote if len(quote) <= room else f"{quote[: room - 3].rstrip()}..."
    return f"{start}{said}{end}"


def check_answer(answer: LooksDoneAnswer, request: Request) -> Checked:
    """Code's check of each match (see the module text). One proof an action at most."""
    proofs: dict[uuid.UUID, Proof] = {}
    refused = 0
    for match in answer.matches:
        asked = request.asked.get(match.action.strip())
        evidence = request.evidence.get(match.evidence.strip())
        quote = _quote_of(match.quote)
        if (
            asked is None
            or evidence is None
            or evidence.key not in asked.evidence
            or not QUOTE_SHORTEST <= len(quote) <= QUOTE_MAX
            or _plain(quote) not in _plain(evidence.shown)
        ):
            refused += 1
            continue
        named = put_names_back(quote, request.back)
        if named is None:
            refused += 1  # a label code never made
            continue
        if asked.action_id not in proofs:
            proofs[asked.action_id] = Proof(asked.action_id, proof_words(evidence, scrub(named)))
    return Checked(tuple(proofs.values()), refused)


# --- One start -----------------------------------------------------------------------------------


@dataclass
class Kept:
    """What one start did, in counts (the log's)."""

    tasks_read: bool = False
    done_in_hubspot: int = 0
    gone: int = 0
    gate: str | None = None  # why Claude wasn't asked: off, cap, daily_limit or asked_today
    asked: int = 0  # actions sent to Claude
    requests: int = 0
    proofs: int = 0
    refused: int = 0
    failed: str | None = None  # why the requests stopped: budget, claude, incomplete

    def log_extra(self) -> dict[str, Any]:
        return {
            "tasks_read": self.tasks_read,
            "done_in_hubspot": self.done_in_hubspot,
            "gone": self.gone,
            "gate": self.gate,
            "asked": self.asked,
            "requests": self.requests,
            "proofs": self.proofs,
            "refused": self.refused,
            "failed": self.failed,
        }


def sessions_of(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's, a test's), else the shared one."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


async def asked_today(session: AsyncSession, now: datetime) -> bool:
    """Whether AI task 5 asked Claude since midnight in Melbourne."""
    found = await session.scalar(
        select(func.count())
        .select_from(SearchLog)
        .where(
            SearchLog.app == APP,
            SearchLog.step == KEY,
            SearchLog.created_at >= melbourne_midnight(now),
        )
    )
    return bool(found)


async def read_found(session: AsyncSession, now: datetime) -> Found:
    subjects = await evidence_store.subjects(session)
    companies = {subject.company_id for subject in subjects if subject.company_id}
    earliest = min((subject.since for subject in subjects), default=now)
    deals = {subject.deal_id for subject in subjects if subject.deal_id}
    return Found(
        subjects=subjects,
        said=await evidence_store.said_at(session, companies, after=earliest, before=now),
        deals=await evidence_store.deals_now(session, deals),
        then=await evidence_store.deals_then(
            session,
            [(subject.meeting_id, subject.deal_id) for subject in subjects if subject.deal_id],
        ),
        contacts=await evidence_store.contact_names(session, companies),
    )


async def _ask(
    session: AsyncSession,
    claude: Claude,
    budget: Budget,
    *,
    text: str,
    task: AITaskSettings,
    again: SecondTry | None = None,
) -> Reply[LooksDoneAnswer]:
    """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
    budget.check()
    instructions = prompt()
    with work.waiting_as(KEY):
        reply = await claude.ask(
            system=instructions.text,
            prompt=text,
            form=LooksDoneAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log never names an action's company or person.
    log_reply(session, reply, app=APP, step=KEY, prompt_version=instructions.version)
    await session.commit()
    return reply


async def keep_honest(
    app: FastAPI, settings: Settings, now: datetime, *, by_hand: bool = False
) -> Kept:
    """One start of the job, to the end (see the module text). It never ticks an action."""
    sessions = sessions_of(app)
    kept = Kept()
    async with sessions() as session:
        checked = await check_tasks(session, app, now)
    kept.tasks_read, kept.done_in_hubspot, kept.gone = checked.read, checked.done, checked.gone
    found: Found | None = None
    async with sessions() as session:
        gate = await may_ask(session, settings, KEY, now=now)
        if not gate.ok:
            kept.gate = gate.code
        elif not by_hand and await asked_today(session, now):
            kept.gate = "asked_today"
        else:
            found = await read_found(session, now)
        await session.commit()  # nothing is held while Claude answers
    if found is None:
        log.info("strategy_honest_done", extra=kept.log_extra())
        return kept
    requests = build_requests(
        found, today=today_of(now), names_ok=settings.hubspot_names_to_claude_ok
    )[:REQUESTS_A_START]
    task = ai_task_settings(settings, TASK)
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    claude = claude_of(app)
    for request in requests:
        try:
            async with sessions() as session:
                reply = await _ask(session, claude, budget, text=request.text, task=task)
                kept.requests += 1
                if reply.parsed is None:
                    # One more try, if the cap allows: a cut-off at low effort, else for the form.
                    again = after_cut_off(reply)
                    reply = await _ask(
                        session,
                        claude,
                        budget,
                        text=request.text if again is not None else request.text + FORM_MISS,
                        task=task,
                        again=again,
                    )
                    kept.requests += 1
                if reply.parsed is None:
                    kept.failed = "incomplete"
                    continue
                kept.asked += len(request.asked)
                result = check_answer(reply.parsed, request)
                kept.refused += result.refused
                for proof in result.proofs:
                    kept.proofs += await action_store.save_proof(
                        session, proof.action_id, proof.words, now
                    )
                await session.commit()
        except BudgetSpent:
            kept.failed = "budget"
            break
        except ClaudeError as error:
            log.warning("strategy_honest_claude_failed", extra={"error": type(error).__name__})
            kept.failed = "claude"
            break
    log.info("strategy_honest_done", extra=kept.log_extra())
    return kept


# --- The job -------------------------------------------------------------------------------------


def _task(app: FastAPI) -> asyncio.Task[Any] | None:
    found: asyncio.Task[Any] | None = getattr(app.state, "strategy_honest_job", None)
    return found


def _running(app: FastAPI) -> bool:
    task = _task(app)
    return task is not None and not task.done()


async def _settings(app: FastAPI) -> Settings:
    async with sessions_of(app)() as session:
        return await effective_settings(session)


async def _keep_honest_safely(
    app: FastAPI, settings: Settings, now: datetime, *, by_hand: bool
) -> None:
    """The background part: it never raises, so a fault is only a log line."""
    try:
        await keep_honest(app, settings, now, by_hand=by_hand)
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("strategy_honest_failed")


async def start_job(context: JobContext) -> JobResult:
    if _running(context.app):
        raise JobSkipped(STILL_RUNNING)
    settings = await _settings(context.app)
    configure_claude(settings)  # the daily limit and the lanes as the Settings page has them
    context.app.state.strategy_honest_job = asyncio.create_task(
        _keep_honest_safely(context.app, settings, context.now, by_hand=context.by_hand),
        name="strategy-honest",
    )
    return JobResult(ref=f"strategy-honest:{today_of(context.now).isoformat()}")


async def job_running(context: JobContext) -> bool:
    return _running(context.app)


async def estimate_job(context: JobContext) -> JobEstimate:
    settings = await _settings(context.app)
    cap = settings.ai_strategy_honest_cap_usd
    async with sessions_of(context.app)() as session:
        gate = await may_ask(session, settings, KEY, now=context.now)
        left = max(Decimal(0), await daily_left(session, settings))
        count = len(await evidence_store.subjects(session))
    zero = Decimal(0)
    if not gate.ok:
        return JobEstimate(
            valid=True,
            problem=None,
            typical_usd=zero,
            worst_usd=zero,
            cap_usd=cap,
            daily_left_usd=left,
            basis=f"{gate.words} The actions' HubSpot tasks are still checked, for free.",
        )
    requests = min(REQUESTS_A_START, math.ceil(count / ACTIONS_A_REQUEST))
    return JobEstimate(
        valid=True,
        problem=None,
        typical_usd=min(gate.left_usd, TYPICAL_USD * requests),
        worst_usd=gate.left_usd,
        cap_usd=cap,
        daily_left_usd=left,
        basis=(
            f"About US${TYPICAL_USD:.2f} a request of up to {ACTIONS_A_REQUEST} actions (TBC), "
            f"for {count} open {'action' if count == 1 else 'actions'}, inside Keep Actions "
            "honest's own limit for the day."
        ),
    )


def describe_job(settings: dict[str, Any]) -> str:
    return (
        "Checks each open action's HubSpot task, so one done in HubSpot shows done on Actions. "
        "When AI's Keep Actions honest is on, it also finds proof in call notes, meetings and "
        "deal changes that an action looks done. Nothing is ticked until a person clicks."
    )


def _no_choices(settings: dict[str, Any]) -> dict[str, Any]:
    if settings:
        raise JobSettingsError(NO_CHOICES)
    return {}


JOBS: Final = (
    JobSpec(
        key=JOB,
        project=APP,
        title="Strategy meeting: keep Actions honest",
        start=start_job,
        running=job_running,
        # On: with AI off it only reads the tasks, which is free (AI task 5 starts off).
        default=DefaultSchedule(
            cadence=Cadence(every=1, unit="days", at=time(6, 40)), enabled=True
        ),
        estimate=estimate_job,
        describe=describe_job,
        check_settings=_no_choices,
        ticks=(JOIN, RUN),  # who sees it run (PLAN-V36 choice 18)
        pages=(JobPage(ACTIONS_PAGE, (JOIN, RUN)),),
    ),
)


async def stop_honest(app: FastAPI) -> None:
    """When the backend stops: the job stops. A proof saved stays; nothing else was changed."""
    task = _task(app)
    if task is not None and not task.done():
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
