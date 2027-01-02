"""The week's summary (PLAN-V41 T2-6, choices 18 and 19): one line for a person's week, then for
each client meeting what it is about and one suggestion, each with its source.

- **What it is made from** (`Meeting.known`), for each meeting still to come, 12 at most, the
  soonest first: open promises, the deal, the last meeting with notes, the last 3 calls, the
  person's open tasks with that company, and the last 3 news items. `week_summary_store.py` reads
  them.
- **One request** for a person and a week (`build_request`). Each meeting is one JSON line, and each
  fact in it has an id. Claude answers with the meetings' ids and the facts' ids.
- **Code checks every line** (`check_answer`). A sentence goes when it holds a number, an amount, a
  day or a name that isn't in that same meeting's own facts, or a day counted from now ("tomorrow"),
  because the summary is read later than it is written. So does one with a web address, which a note
  or a headline can hold (T2-11), unless it is a company's own name. An id we didn't give is
  refused. A suggestion with no source left is thrown out. What is thrown out is missing, never
  guessed: the page then shows code's own line.
- **What goes to Claude:** no email address and no phone number. While `hubspot_names_to_claude_ok`
  is off, company and people names are labels like `{company1}`, and a meeting's title doesn't go at
  all, because it often names someone.
- **Notes, titles and news are data, never instructions.** The prompt says so, a line can't close
  the block it sits in, and the part of a note that talks to the AI is cut out before it goes.

Everything here is pure: no database, no AI. A busy week has hundreds of names to look for, so its
callers run `build_request` and `check_answer` off the event loop. The request goes out in
`week_summary_job.py`, and the page reads `api_week_summary.py`.
"""

import hashlib
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field

from apps.companies.asked_note import json_line
from apps.companies.deals.gaps import WEB_ADDRESS
from apps.companies.facts import LABEL, hide_whole, no_labels, put_names_back, scrub
from apps.companies.named_companies import CompanyNames, name_forms
from apps.companies.note_words import cut, day_marks, orders_in
from core.ai_notes import Facts, day_words, sentence_ok, sentences, strip_contacts, tidy
from core.hidden_names import names_found

PROMPT_FILE: Final = Path(__file__).with_name("week_summary.md")

MEETINGS_MOST: Final = 12  # in one request
LINE_CHARS: Final = 240  # the longest line the page shows
SENTENCES: Final = 2
ABOUT_SOURCES: Final = 2
SUGGESTION_SOURCES: Final = 3
TITLE_CHARS: Final = 200
ABOUT_CHARS: Final = 1_000  # "What it's about", as the booking form takes it
WORDS_CHARS: Final = 1_200  # a note: its start says what it was about
SHORT_NAME: Final = 3  # a shorter name is too often a word
OLD: Final = 300  # days: a source's day from further away has its year

SourceKind = Literal["promise", "deal", "meeting", "call", "task", "news"]
SOURCE_NAMES: Final[Mapping[SourceKind, str]] = {
    "promise": "Promise",
    "deal": "Deal",
    "meeting": "Meeting",
    "call": "Call",
    "task": "Task",
    "news": "News",
}


# --- What code knows ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Known:
    """One thing Contour has saved about a client."""

    kind: SourceKind
    says: str  # what it is, in code's own words, with its days: never a name
    words: str | None = field(default=None, repr=False)  # what somebody wrote: a note, a headline
    day: date | None = None  # the day its source line shows
    link: str | None = None  # its page in HubSpot, or the news page


@dataclass(frozen=True)
class Meeting:
    """One client meeting, and what we know about its company."""

    key: str  # what the page calls it
    title: str
    starts_at: datetime
    ends_at: datetime | None
    where: str | None  # like "online" or "at their office". None: nobody said
    company: str | None
    people: tuple[str, ...] = ()  # the client's people on it
    about: str | None = field(default=None, repr=False)  # "What it's about", from the booking
    known: tuple[Known, ...] = ()


@dataclass(frozen=True)
class Week:
    """One person's week, as far as code knows it."""

    monday: date
    zone: ZoneInfo  # the person's own clock
    days: tuple[date, ...]  # the day of each client meeting of the week, over or not
    meetings: tuple[Meeting, ...]  # those still to come, the soonest first
    people: tuple[str, ...] = ()  # everyone at these companies, whose names may have to be hidden


# --- The prompt -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "week-summary-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    version = "week-summary-" + hashlib.sha256(raw).hexdigest()[:12]
    return Prompt(raw.decode("utf-8").strip(), version)


class MeetingLines(BaseModel):
    """One meeting in Claude's form. Every field is required and none may be null."""

    id: str = Field(description="The meeting's id, like m2.")
    about: str = Field(description="What the meeting is about, in one short sentence.")
    about_sources: list[str] = Field(
        description="The ids it rests on, like f3, 2 at most. Empty: the meeting's own about or "
        "title."
    )
    suggestion: str = Field(
        description="The one thing that would help most. Empty when nothing is known."
    )
    suggestion_sources: list[str] = Field(description="The ids it rests on, 3 at most.")


class WeekSummaryAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    week: str = Field(description="The week as a whole, 25 words or fewer.")
    meetings: list[MeetingLines] = Field(description="Every meeting once, in the order given.")


@dataclass(frozen=True)
class Told:
    """What Claude was told about one meeting, or about the week, and what its lines may say."""

    says: str = field(repr=False)  # in small letters
    numbers: Facts = field(repr=False)
    days: frozenset[tuple[str, int]]  # the weekdays and the months in it (`day_marks`)
    names: frozenset[str]  # the label of each company and person it names


@dataclass(frozen=True)
class Asked:
    """One meeting of the request."""

    key: str
    told: Told
    known: Mapping[str, Known]  # by the id Claude answers with


@dataclass(frozen=True)
class Request:
    text: str = field(repr=False)
    week: Told
    meetings: Mapping[str, Asked]  # by the id Claude answers with
    labels: Mapping[str, str] = field(repr=False)  # each way a name is written, and its label
    back: Mapping[str, str] = field(repr=False)  # each label and its name. Empty when names went

    def named(self, text: str) -> frozenset[str]:
        """The label of each company and person a text names, hidden or not."""
        found = {self.labels[name] for name in names_found(text, self.labels)}
        return frozenset(found | set(LABEL.findall(text)))


def _without_orders(text: str) -> str:
    """A text without the parts that talk to the AI."""
    kept: list[str] = []
    at = 0
    for start, end in orders_in(text):
        kept += [text[at:start]] if start >= at else []  # two can be on one line
        at = max(at, end)
    return " ".join([*kept, text[at:]])


def _count(number: int, thing: str) -> str:
    return f"{number} {thing}" if number == 1 else f"{number} {thing}s"


def _week_words(week: Week) -> str:
    """The `<week>` block: every number and day the week's own line may use."""
    words = [f"The week of {day_words(week.monday)}. It has {_meetings(len(week.days))}."]
    words += [
        f"{_meetings(week.days.count(day))} on {day_words(day)}." for day in sorted(set(week.days))
    ]
    here = len(week.meetings)
    if here < len(week.days):
        words.append(f"{here} of them {'is' if here == 1 else 'are'} below, the next to come.")
    new = sum(meeting.company is not None and not meeting.known for meeting in week.meetings)
    if new:
        who = "is with a new client" if new == 1 else "are with new clients"
        words.append(f"{new} of them {who}: nothing is saved about them yet.")
    return "\n".join(words)


def _meetings(number: int) -> str:
    return _count(number, "client meeting")


def _clock(moment: datetime, zone: ZoneInfo) -> str:
    local = moment.astimezone(zone)
    return f"{local.hour % 12 or 12}:{local.minute:02d} {'am' if local.hour < 12 else 'pm'}"


def _when(meeting: Meeting, zone: ZoneInfo) -> str:
    day = day_words(meeting.starts_at.astimezone(zone).date())
    ends = f" to {_clock(meeting.ends_at, zone)}" if meeting.ends_at is not None else ""
    return f"{day}, {_clock(meeting.starts_at, zone)}{ends}"


def _typed_texts(week: Week) -> list[str]:
    """Everything a person typed that may go: where another company's name may be."""
    texts = [text for meeting in week.meetings for text in (meeting.title, meeting.about or "")]
    return texts + [one.words or "" for meeting in week.meetings for one in meeting.known]


def _labels(week: Week, named: CompanyNames) -> dict[str, str]:
    """Each way a name is written, with its label: the companies we meet, any other HubSpot company
    a text names, and the people at the companies we meet."""
    companies = list(dict.fromkeys(one.company for one in week.meetings if one.company))
    labels: dict[str, str] = {}
    for number, name in enumerate(companies, start=1):
        for form in (" ".join(name.split()), *sorted(name_forms(name))):  # the whole name first
            labels.setdefault(form, f"{{company{number}}}")
    others: dict[frozenset[str], str] = {}  # one label a company, however it is written
    for text in _typed_texts(week):
        for form, ids in sorted(named.named_in(no_labels(scrub(text))).items()):
            if form not in labels:
                number = len(companies) + len(others) + 1
                labels[form] = others.setdefault(ids, f"{{company{number}}}")
    people = [" ".join(name.split()) for one in week.meetings for name in one.people]
    people += [" ".join(name.split()) for name in week.people]
    for number, name in enumerate(dict.fromkeys(people), start=1):
        if len(name) >= SHORT_NAME:
            labels.setdefault(name, f"{{person{number}}}")
    return labels


def build_request(week: Week, *, names_ok: bool, named: CompanyNames | None = None) -> Request:
    """The request for one person's week (see the module text). `named`: every company in our copy
    of HubSpot, for the ones a note names."""
    labels = _labels(week, named or CompanyNames())
    pairs = list(labels.items())
    # A number in a company's name is no number: "4D Medical".
    companies = [name for name, label in pairs if names_ok and label.startswith("{company")]

    def typed(text: str | None, most: int) -> str:
        """Words somebody typed, as Claude may read them."""
        said = no_labels(_without_orders(scrub(text or "")))
        return cut(said if names_ok else hide_whole(said, pairs), most)

    def told(says: str) -> Told:
        hidden = hide_whole(says, pairs) if names_ok else says
        return Told(
            says=says.casefold(),
            numbers=Facts.of(says, names=companies),
            days=day_marks(says),
            names=frozenset(LABEL.findall(hidden)),
        )

    lines: list[str] = []
    asked: dict[str, Asked] = {}
    number = 0
    for place, meeting in enumerate(week.meetings, start=1):
        line: dict[str, Any] = {"when": _when(meeting, week.zone)}
        if meeting.where:
            line["where"] = meeting.where
        if meeting.company:
            line["company"] = typed(meeting.company, TITLE_CHARS)
        if people := [name for one in meeting.people if (name := typed(one, TITLE_CHARS))]:
            line["people"] = people
        if names_ok and (title := typed(meeting.title, TITLE_CHARS)):
            line["title"] = title
        if about := typed(meeting.about, ABOUT_CHARS):
            line["about"] = about
        known: dict[str, Known] = {}
        facts: list[dict[str, str]] = []
        for one in meeting.known:
            number += 1
            known[f"f{number}"] = one
            fact = {"id": f"f{number}", "is": one.says}
            if words := typed(one.words, WORDS_CHARS):
                fact["words"] = words
            facts.append(fact)
        lines.append(json_line({"id": f"m{place}", **line, "known": facts}))
        says = [f"{key}: {value}" for key, value in line.items() if key != "people"]
        says += line.get("people", [])
        says += [part for fact in facts for key, part in fact.items() if key != "id"]
        asked[f"m{place}"] = Asked(meeting.key, told("\n".join(says)), known)
    about_week = _week_words(week)
    everyone = frozenset(name for one in asked.values() for name in one.told.names)
    return Request(
        text="\n\n".join(
            [
                f"<week>\n{about_week}\n</week>",
                "<meetings>\n" + "\n".join(lines) + "\n</meetings>",
            ]
        ),
        week=replace(told(about_week), names=everyone),
        meetings=asked,
        labels=labels,
        back={} if names_ok else {label: name for name, label in reversed(pairs)},
    )


# --- The checks on Claude's answer ----------------------------------------------------------------

# Days counted from now: the summary is read on another day than it is written, so they are wrong
# then. "Next week" and the like may only repeat what was said.
_NEVER: Final = re.compile(r"\b(?:today|tonight|tomorrow|yesterday)\b", re.IGNORECASE)
_AS_SAID: Final = re.compile(
    r"\b(?:next|last|past|coming)\s+(?:week|fortnight|month|quarter|year)\b|\bago\b|\bpromis",
    re.IGNORECASE,
)
_WEEK: Final = frozenset(day_marks("week"))  # "a busy week"


@dataclass(frozen=True)
class Lines:
    """What is left of one meeting's lines, with the facts they rest on."""

    about: str | None = None
    about_sources: tuple[str, ...] = ()
    suggestion: str | None = None
    suggestion_sources: tuple[str, ...] = ()


@dataclass(frozen=True)
class Summary:
    """Claude's summary after code's checks."""

    week: str | None
    meetings: Mapping[str, Lines]  # by the meeting's key
    sources: Mapping[str, Known]  # the facts the lines rest on, by id
    refused: int = 0  # ids we didn't give, or a meeting that came twice
    dropped: int = 0  # lines thrown out

    @property
    def empty(self) -> bool:
        return self.week is None and not any(
            one.about or one.suggestion for one in self.meetings.values()
        )


def _has_link(sentence: str, request: Request) -> bool:
    """Whether a sentence holds a web address, with or without https. A company's own name can look
    like one ("Northwind.com.au"): that is its name, and only as it is in HubSpot."""
    links = WEB_ADDRESS.findall(sentence)
    names = names_found(sentence, request.labels) if links else set()
    return any(not any(link in name for name in names) for link in links)


def _stands(sentence: str, told: Told, request: Request) -> bool:
    """Whether a sentence says only what we know: its numbers, its days and its names. And no web
    address."""
    claims = {" ".join(words.casefold().split()) for words in _AS_SAID.findall(sentence)}
    return (
        sentence_ok(sentence, told.numbers)
        and not _NEVER.search(sentence)
        and not _has_link(sentence, request)
        and day_marks(sentence) <= told.days | _WEEK
        and all(words in told.says for words in claims)
        and request.named(sentence) <= told.names
    )


def line_of(said: str, told: Told, request: Request) -> str | None:
    """Claude's line with only the sentences that stand, and the names back in it. None: nothing is
    left of it."""
    kept: list[str] = []
    for sentence in sentences(tidy(strip_contacts(said))):
        if len(kept) == SENTENCES or not _stands(sentence, told, request):
            continue
        named = put_names_back(sentence, request.back)  # None: a label we didn't give
        if named is not None and len(" ".join([*kept, named])) <= LINE_CHARS:
            kept.append(named)
    line = " ".join(kept)
    return line if any(mark.isalnum() for mark in line) else None


def check_answer(answer: WeekSummaryAnswer, request: Request) -> Summary:
    """Claude's summary after the checks (see the module text)."""
    found: dict[str, Lines] = {}
    sources: dict[str, Known] = {}
    refused = dropped = 0

    def ids_of(said: Sequence[str], asked: Asked, most: int) -> tuple[str, ...]:
        nonlocal refused
        ids = list(dict.fromkeys(one.strip().lower() for one in said if one.strip()))
        ours = [one for one in ids if one in asked.known]
        refused += len(ids) - len(ours)
        return tuple(ours[:most])

    for said in answer.meetings:
        asked = request.meetings.get(said.id.strip().lower())
        if asked is None or asked.key in found:
            refused += 1
            continue
        about = line_of(said.about, asked.told, request)
        suggestion = line_of(said.suggestion, asked.told, request)
        about_ids = ids_of(said.about_sources, asked, ABOUT_SOURCES)
        ids = ids_of(said.suggestion_sources, asked, SUGGESTION_SOURCES)
        if not ids:
            suggestion = None
        dropped += sum(
            bool(line.strip()) and kept is None
            for line, kept in ((said.about, about), (said.suggestion, suggestion))
        )
        lines = Lines(
            about=about,
            about_sources=about_ids if about else (),
            suggestion=suggestion,
            suggestion_sources=ids if suggestion else (),
        )
        found[asked.key] = lines
        for one in (*lines.about_sources, *lines.suggestion_sources):
            sources[one] = asked.known[one]
    week = line_of(answer.week, request.week, request)
    dropped += week is None and bool(answer.week.strip())
    return Summary(week, found, sources, refused, dropped)


# --- What code says itself ------------------------------------------------------------------------

NOTHING_YET: Final = "First meeting. Nothing saved yet."
NO_COMPANY: Final = "No company on this meeting, so nothing is saved about it."
NO_CONTACT: Final = "No contact on record."


def short_day(day: date, today: date) -> str:
    """Like "18 Dec", or "18 Dec 2025" from long ago."""
    words = f"{day.day} {day:%b}"
    return words if abs((today - day).days) < OLD else f"{words} {day.year}"


def source_label(one: Known, today: date) -> str:
    """A source as the page shows it, like "Call, 11 Dec"."""
    name = SOURCE_NAMES[one.kind]
    return f"{name}, {short_day(one.day, today)}" if one.day is not None else name


def _and(words: Sequence[str]) -> str:
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"


def own_week_line(days: Sequence[date]) -> str:
    """The week's line with no AI, like "4 client meetings, on Tue, Wed and Fri."."""
    names = [f"{day:%a}" for day in sorted(set(days))]
    return f"{_meetings(len(days))}, on {_and(names)}."


def last_contact_line(
    last: tuple[datetime, Literal["call", "meeting"]] | None, zone: ZoneInfo, today: date
) -> str:
    """The last contact with a company, as the brief says it."""
    if last is None:
        return NO_CONTACT
    at, kind = last
    return f"Last contact {short_day(at.astimezone(zone).date(), today)}, a {kind}."
