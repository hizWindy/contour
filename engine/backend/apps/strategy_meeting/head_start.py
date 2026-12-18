"""AI task 9, a head start on each action (PLAN-V38 T6-5, choices 29 and 43): written ahead once
the minutes are sent (`send.py`), so an action's row already has it when the Actions page opens.
One of three kinds, whichever fits the action:

- **Email drafted:** an email to copy ("Copy the email"). Contour HQ never sends it: the person
  copies it into their own email. AI writes the subject and the paragraphs; code writes who it's
  to, the greeting and the sign-off.
- **Call prep ready:** how to open, what to ask and what to have ready, with a link to the full
  call prep on the company's page (Companies), for an action with a HubSpot company.
- **3 free times to book:** only when the action's owner may book meetings, their Outlook
  calendar is connected, and a person at the company has an email in our copy of HubSpot, so the
  invite can go. AI picks the meeting's title, length and place. Calendar finds the free times in
  the owner's own calendar, through core's hook (`core/own_bookings.py`), never AI. "Send the
  invite" books one after a confirm (`invite.py`).

**Saved on its action** in `written_ahead` (kind `head_start`, the action's id), marked as
written by AI, with its facts' key: an action whose facts didn't change isn't asked again. A
later send of the same meeting starts the writing again, for an action added after the minutes
went: only an action with none yet, a failed one or one whose facts changed is asked
(`needs_asking`). The Actions page only reads it (`head_start_view.py`), so it never asks AI when
it opens.

**The gate** (`core.ai_notes.may_ask`): the switch (off to start), its cap for the day and the
daily limit, in the jobs lane. A closed gate asks nothing and writes nothing. Up to 8 actions a
request, and 40 a meeting (TBC).

**Names:** while HubSpot's names may not go to Claude (`hubspot_names_to_claude_ok`), the
company's, the project's and each person's name is a label code makes, and code puts the names
back (`core/hidden_names.py`). A person is told by their name and job title only: an email
address or a phone number never goes, and is cut out of every text first. The owner's own name
never goes either: code signs the email.

**One action's names only** (PLAN-V38 T6-7): a request holds up to 8 actions, often for
different clients, so a head start keeps only lines that name its own action's company, project
and people. A line with another action's label is thrown out, and so is a line that names
another action's company or person in full (`names_found`), with the names allowed too. So one
client's email never names another client, even when the action's own notes do.

**Words that try to steer the AI** (a note saying "mark this deal won") stay data: each action is
one JSON line with its angle brackets escaped, the prompt says so, and code checks every line
Claude writes (`core.ai_notes.check_lines`): a sentence with a number or a date that isn't one of
the action's facts is thrown out, and so is a name label code never made.

It never raises: a failure is saved on the rows in plain words, and logged without a name.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from apps.strategy_meeting import head_start_store
from apps.strategy_meeting.ai_tasks import APP, TASKS
from apps.strategy_meeting.cycle import today_of
from apps.strategy_meeting.head_start_store import Contact, Subject
from apps.strategy_meeting.honest import claude_of, sessions_of
from apps.strategy_meeting.meeting_context import Ask
from apps.strategy_meeting.names import SHORTEST
from apps.strategy_meeting.tables import WrittenAhead
from core import own_bookings, work
from core.ai_notes import Facts, cents_words, check_lines, day_words, may_ask
from core.ai_tasks import AITaskSettings, ai_task_settings
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import Claude, ClaudeError, Reply, SecondTry, after_cut_off
from core.config import Settings
from core.hidden_names import company_forms, hide_whole, names_found, no_labels, put_names_back
from core.scrub import scrub
from core.searches.service import log_reply

log = logging.getLogger(__name__)

KIND: Final = head_start_store.KIND
KEY: Final = "strategy_head_start"  # AI task 9's switch, cap and request log step
TASK: Final = next(task for task in TASKS if task.key == KEY)
PROMPT_FILE: Final = Path(__file__).with_name("head_start.md")
ACTIONS_A_REQUEST: Final = 8
REQUESTS_A_START: Final = head_start_store.ACTIONS_MAX // ACTIONS_A_REQUEST  # 5
NOTES_AN_ACTION: Final = 3  # the meeting's newest notes about its project
NOTE_CHARS: Final = 500  # one note's words, as Claude sees them
TEXT_CHARS: Final = 400  # a status update's or a next action's words
STUCK: Final = timedelta(minutes=10)  # still drafting after this: a restart left it
FORM_MISS: Final = "\n\nYour last answer didn't fit the form. Answer in the form."
SUBJECT_MAX: Final = 120
PARAGRAPHS_MOST: Final = 3
PARAGRAPH_MAX: Final = 600
LINE_MAX: Final = 300  # a call's line, or the note
TITLE_MAX: Final = 60
MINUTES: Final = (30, 45, 60, 90, 120)
DEFAULT_MINUTES: Final = 60

Kind = Literal["email", "call", "times"]
KINDS: Final[tuple[Kind, ...]] = ("email", "call", "times")
PlaceKind = Literal["their_office", "our_office", "online"]

# Words saved on a row (Admin's Data tab shows them). The row shows no head start either way.
OURS: Final = "so the action shows none"
NOTHING_KEPT: Final = f"AI's head start didn't pass our checks, {OURS}."
LEFT_OUT: Final = f"AI's answer left this action out, {OURS}."
NONE_FITS: Final = "AI found no head start that fits this action."
INCOMPLETE: Final = f"AI's answer came back incomplete, {OURS}."
CAP_REACHED: Final = f"A head start has reached its AI limit for today, {OURS}."
DAILY_LIMIT: Final = f"AI has reached today's limit for all of Contour, {OURS}."
CLAUDE_FAILED: Final = f"AI couldn't write the head start, {OURS}."
SERVER_FAULT: Final = f"Something went wrong on our side while AI was writing, {OURS}."
NO_FREE_TIMES: Final = f"Outlook had no free time in the next 5 working days, {OURS}."


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # its name and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    digest = hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), f"strategy-head-start-{digest}")


# --- The answer's form ---------------------------------------------------------------------------


class HeadStartItem(BaseModel):
    """One action's head start. Every field is required and none may be null."""

    action: str = Field(description="The action's id, exactly as given, like a1.")
    kind: Literal["email", "call", "times", "none"] = Field(
        description="One of the kinds the action lists, or none."
    )
    person: str = Field(
        description="The person's id from the action's people, like p2, or an empty string."
    )
    subject: str = Field(description="email: the subject, in under 10 words. Else empty.")
    paragraphs: list[str] = Field(
        description="email: 1 to 3 short paragraphs, with no greeting and no sign-off. Else "
        "an empty list."
    )
    open_with: str = Field(description="call: one sentence to open the call. Else empty.")
    ask: str = Field(description="call: the one question to ask. Else empty.")
    have_ready: str = Field(description="call: what to have ready, in one sentence. Else empty.")
    title: str = Field(
        description="times: the meeting's title in 2 to 5 words, without the company's name. "
        "Else empty."
    )
    minutes: int = Field(description="times: 30, 45, 60, 90 or 120. Else 0.")
    place: PlaceKind = Field(description="times: where the meeting is. Else their_office.")
    note: str = Field(description="One short line for the Contour person, or an empty string.")


class HeadStartAnswer(BaseModel):
    """Claude's form (core.claude.forms): one head start an action."""

    head_starts: list[HeadStartItem] = Field(description="One for each action.")


# --- An action's facts ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Person:
    key: str  # "p1"
    contact: Contact


@dataclass(frozen=True)
class Item:
    """One action as Claude is told it (names as they are), and what checks its head start."""

    subject: Subject
    kinds: tuple[Kind, ...]
    people: tuple[Person, ...]
    line: dict[str, Any]  # its JSON line, without its id: names as they are
    facts: Facts
    key: str  # the hash of the line, the kinds, the prompt's version and the names switch
    owner_first: str | None  # for the sign-off. Never sent to Claude

    def person(self, key: str) -> Person | None:
        return next((person for person in self.people if person.key == key.strip()), None)


def _text(value: str | None, limit: int) -> str | None:
    if not value:
        return None
    clean = " ".join(scrub(value).split())
    clean = clean if len(clean) <= limit else f"{clean[: limit - 3].rstrip()}..."
    return clean or None


def _first_name(name: str | None) -> str | None:
    words = (name or "").split()
    return words[0] if words else None


def kinds_for(subject: Subject, people: Sequence[Contact], *, may_book: bool) -> tuple[Kind, ...]:
    """The kinds that fit an action's facts (see the module text). None: no company to write to,
    so it gets no head start."""
    if not subject.company_name and not subject.company_id:
        return ()
    kinds: list[Kind] = ["email"]
    if subject.company_id:
        kinds.append("call")
        if may_book and subject.owner_id is not None and any(one.has_email for one in people):
            kinds.append("times")
    return tuple(kinds)


def item_of(
    subject: Subject,
    said: Sequence[str],
    contacts: Sequence[Contact],
    *,
    may_book: bool,
    names_ok: bool,
) -> Item | None:
    """An action's line for Claude, its facts for the check, and its key. None: no kind fits."""
    kinds = kinds_for(subject, contacts, may_book=may_book)
    if not kinds:
        return None
    people = tuple(Person(f"p{number}", one) for number, one in enumerate(contacts, 1))
    line: dict[str, Any] = {"action": _text(subject.what, TEXT_CHARS) or subject.what}
    line["due"] = day_words(subject.due_on)
    line["agreed_at_meeting"] = day_words(subject.meeting_on)
    if subject.company_name:
        line["company"] = subject.company_name
    if subject.deal_name:
        line["project"] = subject.deal_name
    if subject.amount_cents is not None:
        line["value"] = cents_words(subject.amount_cents)
    if subject.close_on is not None:
        line["contract_by"] = day_words(subject.close_on)
    if subject.strategy_on is not None:
        line["strategy_date"] = day_words(subject.strategy_on)
    texts = {
        "status_update": _text(subject.status_text, TEXT_CHARS),
        "next_action": _text(subject.next_action, TEXT_CHARS),
    }
    line |= {key: value for key, value in texts.items() if value}
    notes = [note for note in (_text(text, NOTE_CHARS) for text in said[-NOTES_AN_ACTION:]) if note]
    if notes:
        line["said_in_the_meeting"] = notes
    line["people"] = [
        {
            "id": person.key,
            "name": person.contact.name,
            "job_title": _text(person.contact.job_title, 120) or "",
            **({"invite": person.contact.has_email} if "times" in kinds else {}),
        }
        for person in people
    ]
    line["kinds"] = list(kinds)
    names = [
        name
        for name in (
            subject.company_name,
            subject.deal_name,
            *(person.contact.name for person in people),
        )
        if name
    ]
    said_facts = [
        value
        for key, value in line.items()
        if isinstance(value, str) and key not in ("company", "project")
    ]
    said_facts += notes + [person["job_title"] for person in line["people"]]
    days = [
        day
        for day in (subject.due_on, subject.meeting_on, subject.close_on, subject.strategy_on)
        if day is not None
    ]
    key = hashlib.sha256(
        json.dumps(
            {"prompt": prompt().version, "names": names_ok, "line": line},
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()
    return Item(
        subject=subject,
        kinds=kinds,
        people=people,
        line=line,
        facts=Facts.of(*said_facts, days=days, names=names),
        key=key,
        owner_first=_first_name(subject.owner_name),
    )


# --- The request ---------------------------------------------------------------------------------


@dataclass
class _Labels:
    """The labels one request hides names with, made as names are met."""

    pairs: list[tuple[str, str]] = field(default_factory=list)
    back: dict[str, str] = field(default_factory=dict)
    seen: dict[tuple[str, str], str] = field(default_factory=dict)

    def add(self, kind: str, name: str | None, forms: Sequence[str] = ()) -> str | None:
        """The name's label, made the first time the name is met. None: no name."""
        if not name or not name.strip():
            return None
        key = (kind, name.strip())
        if key not in self.seen:
            label = f"{{{kind}{sum(1 for seen in self.seen if seen[0] == kind) + 1}}}"
            self.seen[key] = label
            self.back[label] = name.strip()
            for form in forms or [name.strip()]:
                self.pairs.append((form, label))
        return self.seen[key]


@dataclass(frozen=True)
class Names:
    """The names one action's head start may hold, and those it may not."""

    back: Mapping[str, str]  # its own labels and the names they stand for. Empty when names may go
    own: frozenset[str]  # its company in each way it is written, its project and its people
    others: frozenset[str]  # the other actions' companies and people that aren't its own

    def line_of(self, text: str) -> str | None:
        """`text` with its own names put back. None: a label that isn't its own (another
        action's, or one code never made), or another action's company or person in full."""
        named = put_names_back(text, self.back)
        if named is None or "{" in named or "}" in named:
            return None
        if names_found(named, self.own | self.others) & self.others:
            return None
        return named


def _names_of(item: Item, *, with_project: bool = False) -> set[str]:
    """An action's company in each way it is written and its people (and its project), each with
    one space between words and `SHORTEST` characters or more. Another action's project isn't
    one of `Names.others`: a project's name may be plain words, like "Office move"."""
    names = company_forms(item.subject.company_name or "")
    names |= {person.contact.name for person in item.people}
    if with_project and item.subject.deal_name:
        names.add(item.subject.deal_name)
    return {key for key in (" ".join(name.split()) for name in names) if len(key) >= SHORTEST}


def names_for(items: Sequence[Item], own_labels: Sequence[Mapping[str, str]]) -> list[Names]:
    """Each action's `Names`, in order. `own_labels`: each action's labels (none while the names
    may go)."""
    found: list[Names] = []
    for number, (item, labels) in enumerate(zip(items, own_labels, strict=True)):
        own = _names_of(item, with_project=True)
        others = {
            name for at, other in enumerate(items) if at != number for name in _names_of(other)
        }
        found.append(Names(labels, frozenset(own), frozenset(others - own)))
    return found


@dataclass(frozen=True)
class Request:
    text: str
    asked: Mapping[str, Item]  # "a1" and its action
    names: Mapping[str, Names]  # "a1" and the names its head start may hold


def _shown(value: Any, labels: _Labels | None) -> Any:
    """A value as Claude sees it: no contact details, no curly brackets of a person's own (so
    every label is code's), and names hidden while they may not go."""
    if isinstance(value, str):
        cleaned = scrub(no_labels(value))
        return hide_whole(cleaned, labels.pairs) if labels is not None else cleaned
    if isinstance(value, list):
        return [_shown(part, labels) for part in value]
    if isinstance(value, dict):
        return {key: part if key in CODES else _shown(part, labels) for key, part in value.items()}
    return value


CODES: Final = frozenset({"id", "kinds", "invite"})  # code's own words in a line: never hidden


def _json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def build_request(items: Sequence[Item], *, today: date, names_ok: bool) -> Request:
    """One request: today, then one JSON line an action."""
    labels: _Labels | None = None
    own_labels: list[dict[str, str]] = [{} for _ in items]
    if not names_ok:
        labels = _Labels()
        for item, own in zip(items, own_labels, strict=True):
            name = item.subject.company_name
            made = [
                labels.add("company", name, sorted(company_forms(name or ""))),
                labels.add("project", item.subject.deal_name),
                *(labels.add("person", person.contact.name) for person in item.people),
            ]
            own.update({label: labels.back[label] for label in made if label is not None})
    asked: dict[str, Item] = {}
    lines: list[str] = []
    for number, item in enumerate(items, 1):
        key = f"a{number}"
        asked[key] = item
        lines.append(_json_line({"id": key, **_shown(item.line, labels)}))
    text = "\n\n".join(
        [
            f"<today>\nToday is {day_words(today)}.\n</today>",
            "<actions>\n" + "\n".join(lines) + "\n</actions>",
        ]
    )
    return Request(text, asked, dict(zip(asked, names_for(items, own_labels), strict=True)))


# --- The answer, checked -------------------------------------------------------------------------


@dataclass(frozen=True)
class Made:
    """One head start after code's checks, before Outlook is asked for free times."""

    kind: Kind
    lines: tuple[str, ...]  # AI's lines, as kept
    extra: dict[str, Any]  # what the page shows, by kind
    minutes: int = 0  # times: the meeting's length
    place_kind: PlaceKind = "their_office"


def _one_line(text: str, item: Item, names: Names, limit: int) -> str | None:
    """One line after the number check, with its own names put back. None: nothing passed."""
    checked = check_lines([text], item.facts, most=1, line_max=limit)
    if checked.empty:
        return None
    named = names.line_of(checked.lines[0])
    if named is None:
        return None
    return named.strip() or None


def _lines(texts: Sequence[str], item: Item, names: Names) -> list[str]:
    kept: list[str] = []
    for text in texts[:PARAGRAPHS_MOST]:
        line = _one_line(text, item, names, PARAGRAPH_MAX)
        if line is not None:
            kept.append(line)
    return kept


def to_words(person: Person | None, company: str | None) -> str:
    """Who the email is to: "Lena Sample, CFO, Northwind", or the company alone."""
    if person is None:
        return company or ""
    parts = [person.contact.name, person.contact.job_title or "", company or ""]
    return ", ".join(part for part in parts if part)


def greeting_of(person: Person | None) -> str:
    first = (person.contact.first_name or _first_name(person.contact.name)) if person else None
    return f"Hi {first}," if first else "Hello,"


def sign_off_of(owner_first: str | None) -> str:
    return f"Kind regards,\n{owner_first}" if owner_first else "Kind regards,"


def check_answer(found: HeadStartItem, item: Item, names: Names) -> Made | None:
    """One head start after code's checks (see the module text). None: nothing passed."""
    if found.kind == "none" or found.kind not in item.kinds:
        return None
    kind: Kind = found.kind
    person = item.person(found.person)
    note = _one_line(found.note, item, names, LINE_MAX) if found.note.strip() else None
    subject = item.subject
    common: dict[str, Any] = {
        "kind": kind,
        "what": subject.what,  # the page shows it only while the action says the same
        "owner_id": str(subject.owner_id) if subject.owner_id else None,
        "note": note,
        "company_id": subject.company_id,
        "deal_id": subject.deal_id,
    }
    if kind == "email":
        title = _one_line(found.subject, item, names, SUBJECT_MAX)
        paragraphs = _lines(found.paragraphs, item, names)
        if title is None or not paragraphs:
            return None
        email = {
            "to": to_words(person, subject.company_name),
            "contact_id": person.contact.id if person else None,
            "subject": title,
            "greeting": greeting_of(person),
            "paragraphs": paragraphs,
            "sign_off": sign_off_of(item.owner_first),
        }
        return Made(kind, (title, *paragraphs), {**common, "email": email})
    if kind == "call":
        said = [_one_line(text, item, names, LINE_MAX) for text in (found.open_with, found.ask)]
        ready = _one_line(found.have_ready, item, names, LINE_MAX)
        open_with, ask = said
        if open_with is None or ask is None or ready is None:
            return None
        call = {"open_with": open_with, "ask": ask, "have_ready": ready}
        return Made(kind, (open_with, ask, ready), {**common, "call": call})
    if person is None or not person.contact.has_email:
        return None  # an invite needs a guest with an email in our copy
    title = _one_line(found.title, item, names, TITLE_MAX)
    if title is None:
        return None
    minutes = found.minutes if found.minutes in MINUTES else DEFAULT_MINUTES
    place: PlaceKind = found.place
    times = {
        "contact_id": person.contact.id,
        "contact_name": person.contact.name,
        "job_title": person.contact.job_title,
        "company_name": subject.company_name,
        "title": title[0].upper() + title[1:],
        "minutes": minutes,
        "place_kind": place,
        "place": subject.address if place == "their_office" else None,
        "city": subject.city,
    }
    return Made(kind, (title,), {**common, "times": times}, minutes=minutes, place_kind=place)


# --- Writing them ahead --------------------------------------------------------------------------


@dataclass
class Written:
    """What one start did, in counts: for the log and the tests."""

    actions: int = 0
    asked: int = 0  # actions sent to Claude
    kept: int = 0  # head starts saved
    requests: int = 0
    gate: str = "ok"  # the gate's code when it was closed, or why the requests stopped

    def log_extra(self) -> dict[str, Any]:
        return {
            "actions": self.actions,
            "asked": self.asked,
            "kept": self.kept,
            "requests": self.requests,
            "gate": self.gate,
        }


def needs_asking(row: WrittenAhead | None, item: Item, now: datetime) -> bool:
    if row is None or row.facts_key != item.key or row.status == "failed":
        return True
    return row.status == "drafting" and (row.updated_at is None or now - row.updated_at > STUCK)


def _claim(session: AsyncSession, row: WrittenAhead | None, item: Item, now: datetime) -> None:
    """Marks an action's row as being written, with the facts Claude gets: ids and numbers."""
    subject = item.subject
    if row is None:
        row = WrittenAhead(
            kind=KIND,
            subject=str(subject.id),
            project_id=subject.project_id,
            action_id=subject.id,
        )
        session.add(row)
    row.status = "drafting"
    row.facts = {
        "kinds": list(item.kinds),
        "due_on": subject.due_on.isoformat(),
        "meeting_on": subject.meeting_on.isoformat(),
        "amount_cents": subject.amount_cents,
        "close_on": subject.close_on.isoformat() if subject.close_on else None,
        "strategy_on": subject.strategy_on.isoformat() if subject.strategy_on else None,
        "company_id": subject.company_id,
        "deal_id": subject.deal_id,
        "people": [person.contact.id for person in item.people],
        "notes": len(item.line.get("said_in_the_meeting", [])),
    }
    row.facts_key = item.key
    row.code_lines = []
    row.lines = None
    row.extra = {}
    row.ai_written = False
    row.error = None
    row.updated_at = now


async def read_items(
    session: AsyncSession,
    app: FastAPI,
    settings: Settings,
    meeting_id: uuid.UUID,
    now: datetime,
) -> list[Item]:
    """The meeting's open actions that a head start could fit, with their facts."""
    subjects = await head_start_store.subjects(session, meeting_id, now)
    said = await head_start_store.said(session, meeting_id)
    contacts = await head_start_store.contacts(
        session, head_start_store.company_ids(subjects), head_start_store.deal_ids(subjects)
    )
    specs = getattr(app.state, "apps", ())
    connected: dict[uuid.UUID, bool] = {}
    for owner_id in dict.fromkeys(
        subject.owner_id for subject in subjects if subject.owner_books and subject.owner_id
    ):
        if owner_id is not None:
            found = await own_bookings.can_book(session, specs, settings, owner_id)
            connected[owner_id] = found is not None and found.state == "connected"
    items: list[Item] = []
    for subject in subjects:
        item = item_of(
            subject,
            said.get(subject.project_id, []) if subject.project_id else [],
            contacts.get(subject.company_id or "", []),
            may_book=subject.owner_id is not None and connected.get(subject.owner_id, False),
            names_ok=settings.hubspot_names_to_claude_ok,
        )
        if item is not None:
            items.append(item)
    return items


async def _ask(
    session: AsyncSession,
    claude: Claude,
    task: AITaskSettings,
    budget: Budget,
    text: str,
    again: SecondTry | None = None,
) -> Reply[HeadStartAnswer]:
    budget.check()
    with work.waiting_as(KEY):
        reply = await claude.ask(
            system=prompt().text,
            prompt=text,
            form=HeadStartAnswer,
            model=task.model,
            effort=again.effort if again is not None else task.effort,
            max_continues=1,
            max_tokens=again.max_tokens if again is not None else task.max_tokens,
            thinking=task.thinking,
        )
    budget.record(reply)
    # No subject: the request log names no action, company or person.
    log_reply(session, reply, app=APP, step=KEY, prompt_version=prompt().version)
    await session.commit()
    return reply


@dataclass(frozen=True)
class Outcome:
    """What one action's row ends with."""

    status: Literal["ready", "failed"]
    lines: list[str] | None = None
    extra: dict[str, Any] = field(default_factory=dict)
    error: str | None = None

    @property
    def kept(self) -> bool:
        return self.status == "ready" and self.lines is not None


async def _free_times(
    app: FastAPI,
    settings: Settings,
    owner_id: uuid.UUID,
    made: Made,
    now: datetime,
    found: dict[tuple[uuid.UUID, int, str], own_bookings.FreeTimes | None],
) -> own_bookings.FreeTimes | None:
    """The owner's free times for this meeting, read once a start for each length and place."""
    key = (owner_id, made.minutes, made.place_kind)
    if key not in found:
        async with sessions_of(app)() as session:
            found[key] = await own_bookings.free_times(
                session,
                getattr(app.state, "apps", ()),
                app,
                settings,
                owner_id,
                now,
                minutes=made.minutes,
                place_kind=made.place_kind,
            )
    return found[key]


async def _outcome(
    app: FastAPI,
    settings: Settings,
    item: Item,
    made: Made | None,
    now: datetime,
    read: dict[tuple[uuid.UUID, int, str], own_bookings.FreeTimes | None],
) -> Outcome:
    if made is None:
        return Outcome("ready", error=NOTHING_KEPT)
    if made.kind != "times":
        return Outcome("ready", list(made.lines), made.extra)
    owner_id = item.subject.owner_id
    found = await _free_times(app, settings, owner_id, made, now, read) if owner_id else None
    if found is None or found.state != "connected":
        words = found.words if found is not None and found.words else NO_FREE_TIMES
        return Outcome("failed", error=words)
    if not found.slots:
        return Outcome("failed", error=NO_FREE_TIMES)
    times = {
        **made.extra["times"],
        "time_zone": found.time_zone,
        "slots": [
            {
                "starts_at": slot.starts_at.isoformat(),
                "ends_at": slot.ends_at.isoformat(),
                "label": slot.label,
            }
            for slot in found.slots
        ],
    }
    return Outcome("ready", list(made.lines), {**made.extra, "times": times})


async def _save(
    app: FastAPI,
    settings: Settings,
    request: Request,
    reply: Reply[HeadStartAnswer],
    cost: Decimal,
    now: datetime,
) -> int:
    """Checks each action's head start, finds the free times a meeting needs, and saves each
    row that is still this request's."""
    answers: dict[str, HeadStartItem] = {}
    for given in reply.parsed.head_starts if reply.parsed is not None else []:
        answers.setdefault(given.action.strip(), given)
    outcomes: dict[uuid.UUID, tuple[Item, Outcome]] = {}
    read: dict[tuple[uuid.UUID, int, str], own_bookings.FreeTimes | None] = {}
    for key, item in request.asked.items():
        if reply.parsed is None:
            outcome = Outcome("failed", error=INCOMPLETE)
        elif (found := answers.get(key)) is None:
            outcome = Outcome("ready", error=LEFT_OUT)
        elif found.kind == "none":
            outcome = Outcome("ready", error=NONE_FITS)
        else:
            made = check_answer(found, item, request.names[key])
            outcome = await _outcome(app, settings, item, made, now, read)
        outcomes[item.subject.id] = (item, outcome)
    share = (cost / max(1, len(outcomes))).quantize(Decimal("0.000001"))
    kept = 0
    async with sessions_of(app)() as session:
        rows = await head_start_store.rows(session, list(outcomes))
        for action_id, (item, outcome) in outcomes.items():
            row = rows.get(action_id)
            if row is None or row.status != "drafting" or row.facts_key != item.key:
                continue  # a later start has it
            row.status = outcome.status
            row.lines = outcome.lines
            row.extra = outcome.extra
            row.ai_written = outcome.kept
            row.error = outcome.error
            row.cost_usd = (row.cost_usd or Decimal(0)) + share
            row.made_at = now
            row.updated_at = now
            kept += outcome.kept
        await session.commit()
    return kept


async def _fail(app: FastAPI, items: Sequence[Item], why: str) -> None:
    """The claimed rows end failed, in plain words."""
    try:
        async with sessions_of(app)() as session:
            rows = await head_start_store.rows(session, [item.subject.id for item in items])
            for item in items:
                row = rows.get(item.subject.id)
                if row is not None and row.status == "drafting" and row.facts_key == item.key:
                    row.status, row.error, row.lines = "failed", why, None
            await session.commit()
    except Exception:
        log.exception("strategy_head_start_not_marked")


async def write_for_meeting(
    app: FastAPI, settings: Settings, meeting_id: uuid.UUID, now: datetime
) -> Written:
    """Writes the head starts of a meeting's open actions whose facts changed (see the module
    text). Never raises."""
    written = Written()
    sessions = sessions_of(app)
    try:
        async with sessions() as session:
            gate = await may_ask(session, settings, KEY, now=now)
            if not gate.ok:
                written.gate = gate.code
                return written
            items = await read_items(session, app, settings, meeting_id, now)
            written.actions = len(items)
            rows = await head_start_store.rows(session, [item.subject.id for item in items])
            asking = [item for item in items if needs_asking(rows.get(item.subject.id), item, now)]
            for item in asking:
                _claim(session, rows.get(item.subject.id), item, now)
            await session.commit()  # nothing is held while Claude answers
    except Exception:
        log.exception("strategy_head_start_failed")
        written.gate = "error"
        return written
    groups = [
        asking[start : start + ACTIONS_A_REQUEST]
        for start in range(0, len(asking), ACTIONS_A_REQUEST)
    ][:REQUESTS_A_START]
    task = ai_task_settings(settings, TASK)
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    claude = claude_of(app)
    for number, group in enumerate(groups):
        request = build_request(
            group, today=today_of(now), names_ok=settings.hubspot_names_to_claude_ok
        )
        try:
            async with sessions() as session:
                reply = await _ask(session, claude, task, budget, request.text)
                written.requests += 1
                cost = reply.cost_usd
                if reply.parsed is None:
                    # One more try, if the cap allows: a cut-off at low effort, else for the form.
                    again = after_cut_off(reply)
                    text = request.text if again is not None else request.text + FORM_MISS
                    reply = await _ask(session, claude, task, budget, text, again)
                    written.requests += 1
                    cost += reply.cost_usd
            written.asked += len(group)
            written.kept += await _save(app, settings, request, reply, cost, now)
        except BudgetSpent as error:
            daily = isinstance(error, ClaudeError)  # the daily limit for all Claude spending
            rest = [item for later in groups[number:] for item in later]
            await _fail(app, rest, DAILY_LIMIT if daily else CAP_REACHED)
            written.gate = "daily_limit" if daily else "cap"
            break
        except ClaudeError as error:
            log.warning("strategy_head_start_claude_failed", extra={"error": type(error).__name__})
            await _fail(app, [item for later in groups[number:] for item in later], CLAUDE_FAILED)
            written.gate = "claude"
            break
        except Exception:
            log.exception("strategy_head_start_failed", extra={"actions": len(group)})
            await _fail(app, [item for later in groups[number:] for item in later], SERVER_FAULT)
            written.gate = "error"
            break
    log.info("strategy_head_start_done", extra=written.log_extra())
    return written


# --- In the background, once the minutes are sent ------------------------------------------------


def _running(app: FastAPI) -> set[asyncio.Task[Any]]:
    found: set[asyncio.Task[Any]] | None = getattr(app.state, "strategy_head_starts", None)
    if found is None:
        found = app.state.strategy_head_starts = set()
    return found


async def _write_safely(
    app: FastAPI, settings: Settings, meeting_id: uuid.UUID, now: datetime
) -> None:
    """The background part: it never raises, so a fault is only a log line."""
    try:
        await write_for_meeting(app, settings, meeting_id, now)
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("strategy_head_start_failed")


def start_after_send(ask: Ask, meeting_id: uuid.UUID) -> None:
    """Starts writing the meeting's head starts in the background, in the jobs lane, once its
    minutes are sent. Nothing starts while the switch is off. Never raises."""
    app = ask.app
    if app is None or not ask.settings.ai_strategy_head_start_enabled:
        return
    try:
        running = _running(app)
        with work.doing(work.Work()):  # the jobs lane, and nobody's: it was written ahead
            task = asyncio.create_task(
                _write_safely(app, ask.settings, meeting_id, ask.now), name="strategy-head-start"
            )
        running.add(task)
        task.add_done_callback(running.discard)
    except Exception:
        log.exception("strategy_head_start_not_started")


async def settled(app: FastAPI) -> None:
    """Waits until the head starts being written now are saved (for the tests)."""
    while running := list(_running(app)):
        await asyncio.gather(*running, return_exceptions=True)


async def stop(app: FastAPI) -> None:
    """When the backend stops: the writing stops. A row left drafting is asked again later."""
    running = list(_running(app))
    for task in running:
        task.cancel()
    for task in running:
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
