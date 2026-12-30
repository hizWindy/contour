"""AI task 1, the drafts (PLAN-V38 T3-1, choices 19 and 43): each key project's status update and
next action, written ahead the day before the meeting by the job in `jobs.py`. The page only
reads what was saved, so opening Status updates never asks Claude.

- **Which projects** (`draft_all`): each project on the list that isn't ready for the next
  meeting (`rules.is_ready`), one after the other. A ready one needs nothing. One the rep has
  touched, or that AI has drafted or is drafting now (`drafted`), is left alone.
- **Asked once, written only to an untouched draft** (PLAN-V38 T3-5): code's draft is saved with
  the update locked and checked again. Before Claude is asked, the update is claimed in one
  statement (`update_store.claim_for_ai`), so two starts at once ask once and pay once. After the
  answer the update is read again, locked, and AI's draft is written only if nobody has touched
  it since the claim: the same version, still a draft, still this start's claim. A rep who saves
  or edits while Claude answers keeps what they did, and AI's words are dropped. A start that
  ends without AI's draft lets its claim go, so a later start may try again. A claim older than
  `CLAIM_FOR` was left by a stopped backend, and may be taken again.
- **What is read** (`gather`): the project's company's calls (a call note sent from Contour HQ is
  in the copy at once) and meetings in Contour HQ's copy of HubSpot, since its last saved update
  and at most `LOOK_BACK_DAYS` back, newest first: at most `MOST_CALLS` calls and
  `MOST_MEETINGS` meetings. A cancelled meeting is left out. Each note is cut to `NOTE_CHARS`,
  with its emails and phone numbers blanked (`core/scrub.py`).
- **Code gives AI the facts** (`build_request`): the project, the last update and the sources,
  each as one JSON line in its own block, with angle brackets escaped so a note can't close its
  block. Every number and day said is a fact for the number check.
- **Prompt injection:** a note is data inside a block, and the prompt says so. The answer is a
  form that holds only a status, a next action and fills of empty fields, and nothing goes to
  HubSpot until the rep saves.
- **Names:** while `hubspot_names_to_claude_ok` is off, the company and the contacts go as labels
  (`names.py`), and a meeting's title doesn't go. A contact's job title goes ("CFO").
- **The checks** (`check_answer`): the status keeps at most 3 lines that pass the number check
  (`core/ai_notes.check_lines`); the next action's day only when the data names it and it is
  ahead; the source only when it is one given; a fill only for a field that was empty, from a
  source given, whose copied words are in that source and say the same value. A line with a
  label code never made is thrown out.
- **Code's own draft** (`code_draft`): the last saved update and what changed since ("Since 3
  Dec: 2 calls, the last on 12 Dec, and a meeting on 9 Dec."). Saved with every draft, and shown
  when AI's isn't there: the switch is off, the cap is reached, there was nothing new to read,
  AI failed, or nothing passed the checks. `ai_note` says which, in plain words.
- **The gate** (`core/ai_notes.may_ask`, "strategy_drafts") is asked before each project: the
  switch (off to start), its cap for the day, and the daily limit.

No database connection is held while Claude answers. Log lines hold ids, counts and codes only.
"""

import asyncio
import calendar
import hashlib
import json
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal, cast

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.strategy_meeting import copy_store, deal_values, project_store, team_store, update_store
from apps.strategy_meeting.ai_tasks import TASKS
from apps.strategy_meeting.copy_store import Contact
from apps.strategy_meeting.cycle import MELBOURNE
from apps.strategy_meeting.deal_values import short_day
from apps.strategy_meeting.names import Hider
from apps.strategy_meeting.now import Standing, read_standing, read_week
from apps.strategy_meeting.project_store import OnList
from apps.strategy_meeting.tables import ACTION_MAX, CENTS_MAX, TEXT_MAX, Update, UpdateField
from core import work
from core.ai_notes import (
    ANY_CURRENCY,
    Day,
    Facts,
    HelperKey,
    check_lines,
    day_words,
    may_ask,
    money_words,
    read,
)
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import (
    Claude,
    ClaudeError,
    ClaudeUnavailable,
    Reply,
    SecondTry,
    after_cut_off,
    get_claude,
)
from core.config import Settings
from core.db.engine import get_sessionmaker
from core.hubspot.models import HubSpotCall, HubSpotMeeting
from core.scrub import scrub
from core.searches.service import log_reply

log = logging.getLogger(__name__)

APP: Final = "strategy_meeting"
HELPER: Final[HelperKey] = "strategy_drafts"
STEP: Final = "strategy_drafts"  # its step in the request log
TASK: Final = next(task for task in TASKS if task.key == HELPER)
PROMPT_FILE: Final = Path(__file__).with_name("status_update.md")

LOOK_BACK_DAYS: Final = 60  # the sources go back to the last update, and never further than this
MOST_CALLS: Final = 6
MOST_MEETINGS: Final = 4
NOTE_CHARS: Final = 1_200
TITLE_CHARS: Final = 150
STATUS_MOST: Final = 3  # lines of AI's status update
STATUS_LINE_CHARS: Final = 400
NEXT_ACTION_DAYS: Final = 120  # a next action's day is ahead, and at most this far
FILL_DAYS: Final = 5 * 366  # a filled date is ahead, and at most about five years
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
# A claim older than this was left by a stopped backend: longer than a draft's two requests at
# their longest time limit (600 seconds each), with room to wait for a place to ask (TBC).
CLAIM_FOR: Final = timedelta(minutes=30)

# What a draft says when AI's text isn't there (PLAN-V15 "Words for errors": no setting's name).
NOTHING_NEW: Final = (
    "No calls or meetings since the last update, so AI had nothing new to read. This is the last "
    "update."
)
NOTHING_KEPT: Final = (
    "AI's draft had numbers or dates we couldn't find in the notes, so this is the last update "
    "and what changed since."
)
AI_FAILED: Final = (
    "AI couldn't write this draft, so this is the last update and what changed since."
)
AI_UNAVAILABLE: Final = (
    "AI can't be reached right now, so this is the last update and what changed since."
)
CAP_REACHED: Final = (
    "Status update drafts reached their AI limit for today, so this is the last update and what "
    "changed since."
)
DAILY_LIMIT: Final = (
    "AI has reached today's limit for all of Contour, so this is the last update and what "
    "changed since."
)
NO_UPDATE_YET: Final = "No update yet."
GROUP_WORDS: Final = {"bd": "Business development", "cr": "Client relations"}

FillKey = Literal["contract_by", "strategy_by", "amount"]
# The answer's names for the fields a draft may fill, and the update's own (`update_fields`).
FILL_FIELDS: Final[dict[FillKey, str]] = {
    "contract_by": "close_date",
    "strategy_by": "strategy_on",
    "amount": "amount",
}
SourceKind = Literal["call", "meeting"]


# --- The answer form -----------------------------------------------------------------------------


class DraftFill(BaseModel):
    """A value for one empty field, from one source. Every field is required (core.claude.forms)."""

    field: FillKey = Field(description="The empty field: contract_by, strategy_by or amount")
    value: str = Field(
        description="A day as YYYY-MM-DD (a month on its own as its last day), or an amount in "
        "Australian dollars as digits only, like 2500000"
    )
    source: str = Field(description="The id of the source that states it, like s2")
    said: str = Field(description="The words in that source that state it, copied exactly")


class DraftAnswer(BaseModel):
    """Claude's form for one project's draft. Every field is required and none may be null."""

    status: list[str] = Field(
        description="The status update: 1 to 3 short sentences on where the project stands now"
    )
    next_action: str = Field(description="The one next step, a few words, or an empty string")
    next_action_by: str = Field(
        description="Its day as YYYY-MM-DD when the data names that day, or an empty string"
    )
    source: str = Field(
        description="The id of the source the update mostly comes from, or an empty string"
    )
    fills: list[DraftFill] = Field(
        description="Values for empty fields that a source states plainly. An empty list if none"
    )


# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "status-update-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(
        raw.decode("utf-8").strip(), "status-update-" + hashlib.sha256(raw).hexdigest()[:12]
    )


# --- What is read --------------------------------------------------------------------------------


@dataclass(frozen=True)
class Source:
    """One call or meeting a draft reads."""

    kind: SourceKind
    hubspot_id: str
    at: datetime
    title: str | None
    note: str  # emails and phone numbers blanked, cut to NOTE_CHARS
    outcome: str | None
    with_title: str | None  # the contact's job title, like "CFO"
    people: tuple[str, ...]  # the contacts' names, hidden while names may not go to Claude

    @property
    def day(self) -> date:
        return self.at.astimezone(MELBOURNE).date()

    def label(self) -> str:
        """What a draft is from, as the card says it after "AI's draft from": "the call with
        their CFO on 12 Dec"."""
        on = short_day(self.day)
        if self.kind == "call":
            return (
                f"the call with their {self.with_title} on {on}"
                if self.with_title
                else (f"the call on {on}")
            )
        return f"the meeting on {on}"

    def why(self) -> str:
        """Where a fill comes from: "from the 12 Dec call notes"."""
        return f"from the {short_day(self.day)} {self.kind} notes"

    def as_json(self) -> dict[str, str]:
        """As `updates.ai_sources` keeps it: ids, a day and the label, never a name."""
        return {
            "kind": self.kind,
            "id": self.hubspot_id,
            "on": self.day.isoformat(),
            "label": self.label(),
        }


@dataclass(frozen=True)
class Gathered:
    """One project's facts for its draft."""

    project_id: uuid.UUID
    deal_name: str
    company: str | None
    stage: str | None
    group: str
    amount: Decimal | None
    close_on: date | None
    strategy_on: date | None
    last_text: str | None  # the status as it stands
    last_action: str | None
    last_action_on: date | None
    last_on: date | None  # the day the last update was saved
    since: datetime
    sources: tuple[Source, ...]
    more_calls: bool  # more calls than MOST_CALLS since
    more_meetings: bool
    empty: tuple[FillKey, ...]  # the fields a draft may fill


def _cut(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def _title_of(contact: Contact | None) -> str | None:
    if contact is None or not contact.job_title:
        return None
    return _cut(scrub(contact.job_title), 60) or None


def _call(row: HubSpotCall, people: Mapping[str, Contact]) -> Source:
    contact = people.get(row.hubspot_contact_id or "")
    return Source(
        kind="call",
        hubspot_id=row.hubspot_id,
        at=row.called_at or datetime.now(UTC),
        title=row.title,
        note=_cut(scrub(row.note or ""), NOTE_CHARS),
        outcome=row.outcome,
        with_title=_title_of(contact),
        people=(contact.name,) if contact is not None else (),
    )


def _meeting(row: HubSpotMeeting, people: Mapping[str, Contact]) -> Source:
    found = [people[item] for item in row.contact_ids if item in people]
    return Source(
        kind="meeting",
        hubspot_id=row.hubspot_id,
        at=row.starts_at,
        title=row.title,
        note=_cut(scrub(row.notes or ""), NOTE_CHARS),
        outcome=row.outcome,
        with_title=_title_of(found[0]) if len(found) == 1 else None,
        people=tuple(contact.name for contact in found),
    )


async def gather(
    session: AsyncSession,
    settings: Settings,
    item: OnList,
    last: Update | None,
    now: datetime,
) -> Gathered:
    """The project's facts: its deal as the copy has it, its last update, and its company's calls
    and meetings since (see the module text). Reads only."""
    project, deal = item.project, item.deal
    floor = now - timedelta(days=LOOK_BACK_DAYS)
    since = max(last.saved_at, floor) if last is not None and last.saved_at else floor
    company_id = deal.hubspot_company_id if deal is not None else None
    calls: list[HubSpotCall] = []
    meetings: list[HubSpotMeeting] = []
    if company_id:
        calls = await copy_store.calls_between(session, company_id, since, now, most=MOST_CALLS + 1)
        meetings = await copy_store.meetings_between(
            session, company_id, since, now, most=MOST_MEETINGS + 1
        )
    more_calls, more_meetings = len(calls) > MOST_CALLS, len(meetings) > MOST_MEETINGS
    calls, meetings = calls[:MOST_CALLS], meetings[:MOST_MEETINGS]
    people = await copy_store.contacts(
        session,
        [call.hubspot_contact_id for call in calls]
        + [contact for meeting in meetings for contact in meeting.contact_ids],
    )
    sources = sorted(
        [*(_call(call, people) for call in calls), *(_meeting(row, people) for row in meetings)],
        key=lambda source: source.at,
        reverse=True,
    )
    empty: list[FillKey] = []
    if deal is not None and deal.close_date is None:
        empty.append("contract_by")
    if deal_values.strategy_empty(settings, project, deal):
        empty.append("strategy_by")
    if deal is not None and deal.amount_aud is None:
        empty.append("amount")
    return Gathered(
        project_id=project.id,
        deal_name=deal.name if deal is not None else project.deal_name,
        company=project.company_name,
        stage=deal.stage if deal is not None else None,
        group=project.group_key,
        amount=deal.amount_aud if deal is not None else None,
        close_on=deal.close_date if deal is not None else None,
        strategy_on=deal_values.strategy_on(settings, project, deal),
        last_text=deal_values.status_now(settings, deal, last),
        last_action=deal_values.next_action_now(settings, deal, last),
        last_action_on=last.saved_next_action_on if last is not None else None,
        last_on=last.saved_at.astimezone(MELBOURNE).date()
        if last is not None and last.saved_at
        else None,
        since=since,
        sources=tuple(sources),
        more_calls=more_calls,
        more_meetings=more_meetings,
        empty=tuple(empty),
    )


# --- Code's own draft ----------------------------------------------------------------------------


def _since_words(found: Sequence[Source], more: bool, one: str, many: str) -> str | None:
    if not found:
        return None
    last = short_day(found[0].day)
    if len(found) == 1:
        return f"{one} on {last}"
    count = f"more than {len(found)}" if more else str(len(found))
    return f"{count} {many}, the last on {last}"


def code_draft(gathered: Gathered) -> str:
    """The last update and what changed since: never empty, and no AI (see the module text)."""
    start = gathered.last_text.strip() if gathered.last_text else NO_UPDATE_YET
    since_on = gathered.last_on or gathered.since.astimezone(MELBOURNE).date()
    calls = [source for source in gathered.sources if source.kind == "call"]
    meetings = [source for source in gathered.sources if source.kind == "meeting"]
    parts = [
        part
        for part in (
            _since_words(calls, gathered.more_calls, "a call", "calls"),
            _since_words(meetings, gathered.more_meetings, "a meeting", "meetings"),
        )
        if part
    ]
    if parts:
        tail = f"Since {short_day(since_on)}: {' and '.join(parts)}."
    elif gathered.last_text:
        tail = f"Nothing new in calls or meetings since {short_day(since_on)}."
    else:
        tail = f"No calls or meetings in the last {LOOK_BACK_DAYS} days."
    return f"{_cut(start, TEXT_MAX - len(tail) - 1)} {tail}"


# --- The request ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Request:
    """What Claude is asked for one project, and what code needs to check the answer."""

    text: str
    facts: Facts
    hider: Hider
    sources: Mapping[str, Source]  # by the id Claude sees: s1, s2 ...
    said: Mapping[str, str]  # each source's note as Claude saw it, by id
    empty: tuple[FillKey, ...]
    today: date


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def build_request(gathered: Gathered, *, names_ok: bool, today: date, meeting_on: date) -> Request:
    """The request for one project's draft (see the module text)."""
    hider = Hider(
        names_ok=names_ok,
        company=gathered.company,
        people=[name for source in gathered.sources for name in source.people],
    )

    def clean(text: str | None, limit: int) -> str:
        return _cut(hider.text(scrub(text or "")), limit)

    said: list[str] = []
    days: set[date] = {today, meeting_on}
    deal_name = clean(gathered.deal_name, TITLE_CHARS)
    project: dict[str, Any] = {
        "project": deal_name,
        "group": GROUP_WORDS.get(gathered.group, gathered.group),
        "today": day_words(today),
        "meeting": day_words(meeting_on),
    }
    if gathered.company:
        project["company"] = clean(gathered.company, TITLE_CHARS)
    if gathered.stage:
        project["stage"] = clean(gathered.stage, TITLE_CHARS)
        said.append(project["stage"])
    project["value"] = money_words(gathered.amount) if gathered.amount is not None else "empty"
    for key, day in (("contract_by", gathered.close_on), ("strategy_by", gathered.strategy_on)):
        project[key] = day_words(day) if day is not None else "empty"
        if day is not None:
            days.add(day)
    if gathered.amount is not None:
        said.append(project["value"])

    last: dict[str, Any] | None = None
    if gathered.last_text or gathered.last_action:
        last = {}
        if gathered.last_on is not None:
            last["saved"] = day_words(gathered.last_on)
            days.add(gathered.last_on)
        if gathered.last_text:
            last["status"] = clean(gathered.last_text, NOTE_CHARS)
            said.append(last["status"])
        if gathered.last_action:
            last["next_action"] = clean(gathered.last_action, ACTION_MAX)
            said.append(last["next_action"])
        if gathered.last_action_on is not None:
            last["next_action_by"] = day_words(gathered.last_action_on)
            days.add(gathered.last_action_on)

    sources: dict[str, Source] = {}
    notes: dict[str, str] = {}
    lines: list[str] = []
    for number, source in enumerate(gathered.sources, 1):
        key = f"s{number}"
        sources[key] = source
        days.add(source.day)
        values: dict[str, Any] = {"id": key, "kind": source.kind, "day": day_words(source.day)}
        if source.with_title:
            values["with"] = source.with_title
            said.append(source.with_title)
        if source.outcome:
            values["outcome"] = clean(source.outcome, 60)
        if source.title and names_ok:  # a title often names a person
            values["title"] = clean(source.title, TITLE_CHARS)
            said.append(values["title"])
        note = clean(source.note, NOTE_CHARS)
        values["note"] = note
        notes[key] = note
        said.append(note)
        lines.append(_json_line(values))

    text = "\n\n".join(
        [
            "<project>\n" + _json_line(project) + "\n</project>",
            "<last_update>\n" + (_json_line(last) if last else '"none"') + "\n</last_update>",
            "<sources>\n" + "\n".join(lines) + "\n</sources>",
            "<empty_fields>\n" + json.dumps(list(gathered.empty)) + "\n</empty_fields>",
        ]
    )
    return Request(
        text=text,
        facts=Facts.of(*said, days=days, names=[*hider.names(), deal_name]),
        hider=hider,
        sources=sources,
        said=notes,
        empty=gathered.empty,
        today=today,
    )


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class Fill:
    field: str  # the update's own: close_date, strategy_on or amount
    value: update_store.Value
    why: str  # "from the 9 Dec meeting notes"


@dataclass(frozen=True)
class Checked:
    text: str  # "" when nothing passed
    next_action: str | None
    next_action_on: date | None
    source: Source | None
    fills: tuple[Fill, ...]
    dropped: int  # sentences, lines and fills thrown out


def _iso_day(text: str) -> date | None:
    try:
        return date.fromisoformat(text.strip())
    except ValueError:
        return None


def _amount(text: str) -> Decimal | None:
    try:
        found = Decimal(text.strip().replace(",", ""))
    except InvalidOperation:
        return None
    return found if found.is_finite() and found > 0 else None


def _named(line: str, request: Request) -> str | None:
    return request.hider.back_in(line)


def _due(text: str, request: Request) -> date | None:
    """The next action's day: one the data names, ahead, and inside `NEXT_ACTION_DAYS`."""
    day = _iso_day(text)
    if day is None or not request.facts.has_day(Day(day.month, day.day)):
        return None
    return day if request.today < day <= request.today + timedelta(days=NEXT_ACTION_DAYS) else None


def _fill(item: DraftFill, request: Request) -> Fill | None:
    """A fill that passes every check (see the module text), else None."""
    key = item.source.strip()
    source = request.sources.get(key)
    if item.field not in request.empty or source is None:
        return None
    words = " ".join(item.said.split())
    seen = " ".join(request.said.get(key, "").split())
    if not words or words.casefold() not in seen.casefold():
        return None
    reading = read(words, request.hider.names())
    if item.field == "amount":
        amount = _amount(item.value)
        if amount is None or not any(
            number.kind == "money"
            and number.value == amount
            and number.currency in ("aud", ANY_CURRENCY)
            for number in reading.numbers
        ):
            return None
        cents = int(amount * 100)
        if not 0 < cents <= CENTS_MAX:
            return None
        return Fill("amount", update_store.Value(cents=cents), source.why())
    day = _iso_day(item.value)
    if day is None:
        return None
    named_day = any(
        found.month == day.month and found.day == day.day and found.year in (None, day.year)
        for found in reading.days
    )
    month_end = calendar.monthrange(day.year, day.month)[1]
    named_month = (day.month, day.year) in reading.months and day.day == month_end
    if not (named_day or named_month):
        return None
    if not request.today < day <= request.today + timedelta(days=FILL_DAYS):
        return None
    return Fill(FILL_FIELDS[item.field], update_store.Value(on=day), source.why())


def check_answer(answer: DraftAnswer, request: Request) -> Checked:
    """Claude's answer after code's checks (see the module text)."""
    status = check_lines(answer.status, request.facts, most=STATUS_MOST, line_max=STATUS_LINE_CHARS)
    dropped = status.dropped
    lines: list[str] = []
    for line in status.lines:
        named = _named(line, request)
        if named is None:
            dropped += 1
            continue
        lines.append(named)
    text = _cut(" ".join(lines), TEXT_MAX) if lines else ""

    next_action: str | None = None
    action = check_lines([answer.next_action], request.facts, most=1, line_max=ACTION_MAX)
    dropped += action.dropped
    if action.lines and action.lines[0].strip():
        next_action = _named(action.lines[0].strip(), request) or None
        dropped += next_action is None
    next_action_on = _due(answer.next_action_by, request) if next_action else None

    fills: dict[str, Fill] = {}
    for item in answer.fills:
        fill = _fill(item, request)
        if fill is None or fill.field in fills:
            dropped += 1
            continue
        fills[fill.field] = fill
    return Checked(
        text=text,
        next_action=next_action,
        next_action_on=next_action_on,
        source=request.sources.get(answer.source.strip()),
        fills=tuple(fills.values()),
        dropped=dropped,
    )


# --- Which updates a start writes ----------------------------------------------------------------


def touched(row: Update, rows: Sequence[UpdateField], last: Update | None = None) -> bool:
    """Whether the rep has done anything with this update: picked, edited or saved it. A next
    action on it that is the one saved already (`last`: the project's last saved update, as
    `update_store.latest_saved` reads it) isn't: nothing of it waits to be saved. So a next
    action saved from a card on Key projects never stops AI's draft of the status words
    (PLAN-V40 T6-7)."""
    return (
        row.state != "draft"
        or row.choice != "draft"
        or row.own_text is not None
        or (row.next_action is not None and not _saved_already(row, last))
        or any(field.source == "rep" for field in rows)
    )


def _saved_already(row: Update, last: Update | None) -> bool:
    """Whether the rep's next action on the update is the one that stands, saved."""
    return (
        last is not None
        and bool(row.next_action)
        and (row.next_action, row.next_action_on, row.next_action_owner_id)
        == (last.saved_next_action, last.saved_next_action_on, last.saved_next_action_owner_id)
    )


def drafted(row: Update, now: datetime) -> bool:
    """Whether AI's draft is there, or another start is writing it now: its claim
    (`update_store.claim_for_ai`) is younger than `CLAIM_FOR`. An older claim was left by a
    stopped backend."""
    if row.ai_made_at is None:
        return False
    return row.ai_text is not None or row.ai_made_at >= now - CLAIM_FOR


def owner_of(
    standing: Standing, deal_owner_id: str | None, linked: Mapping[str, frozenset[uuid.UUID]]
) -> uuid.UUID | None:
    """Whose update it is (choice 3): the deal owner's account, else the other owner. None: the
    project has no owner with an account."""
    first = sorted(linked.get(deal_owner_id or "", frozenset()) & standing.owners)
    found = first or sorted(standing.owners)
    return found[0] if found else None


@dataclass
class Drafted:
    """What one start did, for the log: counts only."""

    waiting: int = 0  # projects not ready for the meeting
    drafted: int = 0  # drafts this start wrote, AI's or code's
    by_ai: int = 0
    left: int = 0  # touched by a rep, or drafted (or being drafted) by another start

    def log_extra(self) -> dict[str, int]:
        return {
            "waiting": self.waiting,
            "drafted": self.drafted,
            "by_ai": self.by_ai,
            "left": self.left,
        }


type ClaudeSource = Callable[[], Claude]


class _NoAI(Exception):
    """AI's draft can't be written for this project: the draft keeps code's, with these words."""

    def __init__(self, words: str, *, code: str, stop: bool = False) -> None:
        super().__init__(code)
        self.words = words
        self.code = code
        self.stop = stop  # AI can't be reached: the next projects don't ask either


@dataclass
class _Claim:
    """The update one start drafts: the version it checked, and when it claimed it for AI's words
    (None: not claimed)."""

    update_id: uuid.UUID
    project_id: uuid.UUID
    meeting_on: date
    version: int
    at: datetime | None = None


class DraftWriter:
    """Writes the drafts for the next meeting, one project after the other (`draft_all`)."""

    def __init__(
        self,
        *,
        sessions: async_sessionmaker[AsyncSession],
        claude: ClaudeSource,
        settings: Settings,
    ) -> None:
        self.sessions = sessions
        self._claude = claude
        self.settings = settings
        self._ai_off: _NoAI | None = None

    async def run(self, now: datetime) -> Drafted:
        done = Drafted()
        async with self.sessions() as session:
            week = await read_week(session, self.settings, now)
            standing = await read_standing(session, self.settings, week)
            waiting = [item for item in standing if not item.ready]
            listed = {item.project.id: item for item in await project_store.on_list(session)}
            linked = await team_store.linked(session)
            last = await update_store.latest_saved(session, [item.project_id for item in waiting])
        done.waiting = len(waiting)
        today = now.astimezone(MELBOURNE).date()
        for item in waiting:
            on_list = listed.get(item.project_id)
            if on_list is None:
                continue
            owner = owner_of(
                item, on_list.deal.owner_id if on_list.deal is not None else None, linked
            )
            try:
                wrote = await self._one(
                    on_list,
                    last.get(item.project_id),
                    owner=owner,
                    meeting_on=week.meeting_on,
                    today=today,
                    now=now,
                )
            except Exception:  # one project's problem never stops the next
                log.exception("strategy_draft_failed", extra={"project_id": str(item.project_id)})
                wrote = None
            if wrote is None:
                done.left += 1
                continue
            done.drafted += 1
            done.by_ai += wrote
        log.info("strategy_drafts_done", extra=done.log_extra())
        return done

    async def _one(
        self,
        item: OnList,
        last: Update | None,
        *,
        owner: uuid.UUID | None,
        meeting_on: date,
        today: date,
        now: datetime,
    ) -> bool | None:
        """One project's draft. True: AI's, False: code's only, None: left alone."""
        async with self.sessions() as session:
            found = await self._code_draft(
                session, item, last, owner=owner, meeting_on=meeting_on, now=now
            )
            if found is None:
                return None
            claim, gathered = found
            try:
                wrote = await self._ai(session, claim, gathered, today=today, meeting_on=meeting_on)
            except _NoAI as error:
                if error.stop:
                    self._ai_off = error
                await self._note(session, claim, error)
                return False
            except Exception:
                log.exception("strategy_draft_failed", extra={"update_id": str(claim.update_id)})
                await self._note(session, claim, _NoAI(AI_FAILED, code="server"))
                return False
            return True if wrote else None

    async def _left_alone(self, session: AsyncSession, row: Update) -> bool:
        """The rep has touched it, or AI has drafted it or is drafting it now."""
        kept = (await update_store.fields_of(session, [row.id])).get(row.id, [])
        last = (await update_store.latest_saved(session, [row.project_id])).get(row.project_id)
        return touched(row, kept, last) or drafted(row, datetime.now(UTC))

    async def _code_draft(
        self,
        session: AsyncSession,
        item: OnList,
        last: Update | None,
        *,
        owner: uuid.UUID | None,
        meeting_on: date,
        now: datetime,
    ) -> tuple[_Claim, Gathered] | None:
        """Code's own draft, saved on the project's update for the meeting (made when it has
        none), with the update locked and checked again. None: it is left alone."""
        project_id = item.project.id
        rows = await update_store.of_meeting(session, [project_id], meeting_on)
        if project_id in rows and await self._left_alone(session, rows[project_id]):
            return None  # its calls and meetings needn't be read
        gathered = await gather(session, self.settings, item, last, now)
        code_text = code_draft(gathered)
        await update_store.add_draft(
            session,
            project_id=project_id,
            meeting_on=meeting_on,
            owner_id=owner,
            code_text=code_text,
        )
        row = await update_store.locked(session, project_id, meeting_on)
        if row is None or await self._left_alone(session, row):
            await session.rollback()
            return None
        row.code_text, row.updated_at = code_text, datetime.now(UTC)
        claim = _Claim(row.id, project_id, meeting_on, row.version)
        await session.commit()
        return claim, gathered

    async def _note(self, session: AsyncSession, claim: _Claim, error: _NoAI) -> None:
        """Why AI's draft isn't there, in plain words. A claim this start holds is let go, so a
        later start may try again."""
        await session.rollback()  # a failed statement leaves the transaction unusable
        row = await update_store.locked(session, claim.project_id, claim.meeting_on)
        if row is not None and row.id == claim.update_id:
            row.ai_note, row.updated_at = error.words, datetime.now(UTC)
            if claim.at is not None and row.ai_made_at == claim.at and row.ai_text is None:
                row.ai_made_at = None
        await session.commit()
        log.info(
            "strategy_draft_without_ai",
            extra={"update_id": str(claim.update_id), "code": error.code},
        )

    async def _ai(
        self,
        session: AsyncSession,
        claim: _Claim,
        gathered: Gathered,
        *,
        today: date,
        meeting_on: date,
    ) -> bool:
        """AI's draft for one update, checked and saved. Raises `_NoAI` when there is none. False:
        another start took it, or a rep touched it since it was checked: it stays as it is."""
        if self._ai_off is not None:
            raise self._ai_off
        gate = await may_ask(session, self.settings, HELPER)
        if not gate.ok:
            raise _NoAI(gate.words or AI_FAILED, code=gate.code)
        if not gathered.sources:
            raise _NoAI(NOTHING_NEW, code="nothing_new")
        request = build_request(
            gathered,
            names_ok=self.settings.hubspot_names_to_claude_ok,
            today=today,
            meeting_on=meeting_on,
        )
        update_id = claim.update_id
        claimed_at = datetime.now(UTC)
        taken = await update_store.claim_for_ai(
            session,
            update_id,
            version=claim.version,
            at=claimed_at,
            stale_before=claimed_at - CLAIM_FOR,
        )
        await session.commit()  # the claim is saved, and nothing is held while Claude answers
        if not taken:
            log.info("strategy_draft_taken", extra={"update_id": str(update_id)})
            return False
        claim.at = claimed_at
        task = ai_task_settings(self.settings, TASK)
        budget = Budget(cap_usd=gate.left_usd, max_searches=0)
        try:
            reply = await self._ask(session, update_id, budget, text=request.text, task=task)
            if reply.parsed is None:
                # One more try, if the cap allows: a cut-off at low effort, else for the form.
                again = after_cut_off(reply)
                reply = await self._ask(
                    session,
                    update_id,
                    budget,
                    text=request.text if again is not None else request.text + FORM_MISS,
                    task=task,
                    again=again,
                )
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            raise _NoAI(
                DAILY_LIMIT if daily else CAP_REACHED, code="daily_limit" if daily else "cap"
            ) from None
        except ClaudeUnavailable as error:
            log.warning(
                "strategy_draft_failed", extra={"update_id": str(update_id), "why": str(error)}
            )
            raise _NoAI(AI_UNAVAILABLE, code="unavailable", stop=True) from None
        except ClaudeError as error:
            log.warning(
                "strategy_draft_failed", extra={"update_id": str(update_id), "why": str(error)}
            )
            raise _NoAI(AI_FAILED, code="claude_error") from None
        if reply.parsed is None:
            raise _NoAI(AI_FAILED, code="incomplete")
        checked = check_answer(reply.parsed, request)
        if not checked.text:
            raise _NoAI(NOTHING_KEPT, code="nothing_kept")
        return await self._write(session, claim, checked)

    async def _write(self, session: AsyncSession, claim: _Claim, checked: Checked) -> bool:
        """AI's draft, written only to an update nobody has touched since the claim: read again
        and locked, it is still at the claimed version, still a draft and still this start's
        claim. Else AI's words and fills are dropped, and the claim is let go. False: dropped."""
        row = await update_store.locked(session, claim.project_id, claim.meeting_on)
        if row is None or row.id != claim.update_id:
            await session.rollback()
            log.info("strategy_draft_dropped", extra={"update_id": str(claim.update_id)})
            return False
        kept = (await update_store.fields_of(session, [row.id])).get(row.id, [])
        last = (await update_store.latest_saved(session, [row.project_id])).get(row.project_id)
        ours = row.ai_made_at == claim.at and row.ai_text is None
        if not ours or row.version != claim.version or touched(row, kept, last):
            if ours:
                row.ai_made_at = None  # the claim is let go
            await session.commit()
            log.info("strategy_draft_dropped", extra={"update_id": str(row.id)})
            return False
        row.ai_text = checked.text
        row.ai_next_action = checked.next_action
        row.ai_next_action_on = checked.next_action_on
        row.ai_sources = [checked.source.as_json()] if checked.source is not None else []
        row.ai_note = None
        row.ai_made_at = datetime.now(UTC)
        row.updated_at = row.ai_made_at
        row.version += 1  # a page opened before sees that it changed
        for fill in checked.fills:
            await update_store.add_suggestion(
                session, row.id, fill.field, fill.value, old_text=None, why=fill.why
            )
        await session.commit()
        log.info(
            "strategy_draft_written",
            extra={
                "update_id": str(row.id),
                "dropped": checked.dropped,
                "fills": len(checked.fills),
            },
        )
        return True

    async def _ask(
        self,
        session: AsyncSession,
        update_id: uuid.UUID,
        budget: Budget,
        *,
        text: str,
        task: AITaskSettings,
        again: SecondTry | None = None,
    ) -> Reply[DraftAnswer]:
        """One request. `again` holds a cut-off's second try settings (PLAN-V31 choice 7)."""
        budget.check()
        claude = self._claude()
        instructions = prompt()
        with work.waiting_as(f"strategy_drafts:{update_id}"):
            reply = await claude.ask(
                system=instructions.text,
                prompt=text,
                form=DraftAnswer,
                model=task.model,
                effort=again.effort if again is not None else task.effort,
                max_continues=1,
                max_tokens=again.max_tokens if again is not None else task.max_tokens,
                thinking=task.thinking,
            )
        budget.record(reply)
        # No subject: the request log never names a company for this helper.
        log_reply(
            session,
            reply,
            app=APP,
            step=STEP,
            job_id=update_id,
            prompt_version=instructions.version,
        )
        row = await update_store.by_id(session, update_id)
        if row is not None:
            row.cost_usd = (row.cost_usd or Decimal(0)) + reply.cost_usd
        await session.commit()
        return reply


# --- The app's parts -----------------------------------------------------------------------------


def sessions_of(app: FastAPI) -> async_sessionmaker[AsyncSession]:
    found: async_sessionmaker[AsyncSession] | None = getattr(app.state, "session_factory", None)
    return found or get_sessionmaker()


def claude_of(app: FastAPI) -> Claude:
    """The app's own Claude when it has one (the fake backend's, a test's), else the shared one,
    looked up each time."""
    own = getattr(app.state, "claude_provider", None)
    return cast(Claude, own()) if own is not None else get_claude()


async def draft_all(app: FastAPI, settings: Settings, *, now: datetime | None = None) -> Drafted:
    """One start of the drafts job, to the end: each project not ready for the next meeting, one
    after the other. One project's problem never stops the next: its draft keeps code's text."""
    writer = DraftWriter(
        sessions=sessions_of(app), claude=lambda: claude_of(app), settings=settings
    )
    try:
        return await writer.run(now or datetime.now(UTC))
    except asyncio.CancelledError:
        log.info("strategy_drafts_stopped")
        raise
