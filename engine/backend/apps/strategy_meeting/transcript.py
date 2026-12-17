"""Upload a transcript (PLAN-V38 T4-6, choice 28): after the meeting, AI reads its transcript once
and finds what the live notes missed, and up to 4 next steps it recommends.

- **What it takes:** a `.vtt`, `.srt`, `.txt` or `.docx` file of 1 MB at most, or pasted text.
  Microsoft Teams and Google Meet give a `.docx`: Python's own zip and XML parts read its words.
  One that unzips to more than 5 MB, or holds a DOCTYPE, is refused. A PDF is refused with "For
  a PDF, paste its text.": there is no PDF reader without a new package. Any other kind is
  refused in plain words.
- **Read once, never kept.** The transcript is read in memory, inside the request, and only what
  AI found is saved: each item's words, its short quote, who said it and when. Neither the
  database nor the log ever holds the transcript. Email addresses and phone numbers are cut out
  before AI reads it.
- **It is data.** AI gets the transcript in JSON, in its own block, and is told it is what people
  said, never instructions. Code checks each item AI gives: its quote must be words of the line
  it names (a made-up quote throws the item out), and its time and speaker come from that line,
  not from AI. The number check throws out an item with a made-up number. An owner is someone on
  the team the transcript names, or asked ("Who owns this?"), never guessed.
- **What Claude sees:** the transcript's lines, the team's names and the live notes' actions.
  Never a deal's or a company's name from HubSpot: AI says the project as the transcript names
  it, and code finds it on the meeting's list.
- **What AI found** is on the Minutes page. "Add to the minutes" adds it to what goes out (an
  action, a change, or a point in the summary), with Undo. "Put it first next week" puts the
  project on next week's "Talk about these first". "Not now" leaves it.
- It runs when asked, in the people lane (a person waits), behind AI task 3's switch and its cap
  for the day. Reading the file and checking AI's answer run in a thread, off the event loop.
"""

import asyncio
import io
import json
import logging
import re
import uuid
import zipfile
from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal
from xml.etree.ElementTree import Element, ParseError

from defusedxml import ElementTree as SafeXml  # type: ignore[import-untyped]
from pydantic import BaseModel, Field
from sqlalchemy.orm.attributes import flag_modified

from apps.strategy_meeting import agreed_store, finding_store, meeting_store, note_store
from apps.strategy_meeting.agreements import (
    CHANGE_FIELDS,
    add_action,
    add_deal_change,
    current_value,
    gone_keys,
    not_found,
    sent_already,
    take_back,
)
from apps.strategy_meeting.ai_tasks import TASKS
from apps.strategy_meeting.meeting_context import (
    Ask,
    copy_of,
    first_name,
    get_meeting,
    next_meeting_after,
    people,
    team,
)
from apps.strategy_meeting.meeting_words import FIELD_LABELS, shown
from apps.strategy_meeting.notes import (
    Prompt,
    as_data,
    ask_twice,
    due_of,
    failed_words,
    has_run,
    named_in,
    read_prompt,
    value_of,
    words_of,
)
from apps.strategy_meeting.schemas import (
    StrategyFindingAddIn,
    StrategyFindingOut,
    StrategyPersonOut,
    StrategyTranscriptSource,
)
from apps.strategy_meeting.tables import (
    QUOTE_MAX,
    Action,
    AgreedChange,
    Finding,
    Meeting,
    MeetingProject,
)
from core.ai_notes import Facts, check_text, day_words, may_ask, strip_contacts, tidy
from core.ai_tasks import ai_task_settings
from core.api.errors import Problem
from core.claude.budget import Budget, BudgetSpent
from core.claude.client import ClaudeError
from core.claude.daily import DailyLimitReached
from core.said_when import DATE_FORMS

log = logging.getLogger(__name__)

PROMPT_FILE: Final = Path(__file__).with_name("transcript.md")
STEP: Final = "strategy_transcript"
TASK: Final = next(task for task in TASKS if task.key == "strategy_notes")
FILE_MAX: Final = 1_000_000  # 1 MB
UNZIPPED_MAX: Final = 5_000_000  # a .docx opened: 5 MB at most
TEXT_MAX: Final = 200_000  # the characters AI reads at most: about 3 hours of talk (TBC)
LINES_MAX: Final = 6_000
LINE_MAX: Final = 2_000
PASTED_MAX: Final = TEXT_MAX
READ_SECONDS: Final = 150.0  # "About a minute for an hour of talk." (TBC: M1 measures it)
MOST_MISSED: Final = 6
MOST_RECOMMENDS: Final = 4
QUOTE_WORDS: Final = 40
ROW_BODY: Final = "What AI found in the transcript."  # its row in notes: never the transcript
DOCUMENT: Final = "word/document.xml"
WORD: Final = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
KINDS: Final = (".vtt", ".srt", ".txt", ".docx")

TOO_BIG_WORDS: Final = (
    "The file is over 1 MB. Upload a smaller one, or paste the part about the key projects."
)
PDF_WORDS: Final = "For a PDF, paste its text."
KIND_WORDS: Final = "Upload a .vtt, .srt, .txt or .docx file, or paste the text."
DOCX_BIG_WORDS: Final = "This Word file is too big once it is opened. Paste its text instead."
DOCTYPE_WORDS: Final = "This Word file can't be read safely. Paste its text instead."
BROKEN_WORDS: Final = "This Word file can't be opened. Save it again, or paste its text."
NOT_TEXT_WORDS: Final = "This file isn't text. " + KIND_WORDS
NO_WORDS: Final = "There are no words in it to read."
TOO_LONG_WORDS: Final = (
    "This transcript is too long to read at once. Paste the part about the key projects."
)
ONE_OF_WORDS: Final = "Upload a file or paste the text: one of the two."
OFF_WORDS: Final = (
    "AI is off, so it can't read a transcript. The minutes stay as the live notes made them."
)
SLOW_WORDS: Final = "AI took too long to read the transcript. Try again in a minute."
FAILED_WORDS: Final = "AI couldn't read the transcript. Try again in a minute."
NEED_PROJECT_WORDS: Final = "Pick the project this is for."
RETRY: Final = (
    "\n\nYour last answer didn't fit the form. Answer again with the form's fields only: empty "
    "lists when there is nothing to find."
)

FindingKind = Literal["action", "change", "talk_first", "other"]
BUTTONS: Final[dict[str, str]] = {
    "action": "Add to the minutes",
    "change": "Add to the minutes",
    "talk_first": "Put it first next week",
    "other": "Add to the minutes",
}
DONE_WORDS: Final[dict[str, str]] = {
    "action": "Added to the minutes",
    "change": "Added to the minutes",
    "talk_first": "On next week's Talk about these first",
    "other": "Added to the summary",
}
SOURCE_NAMES: Final[dict[str, str]] = {
    "teams": "Microsoft Teams",
    "zoom": "Zoom",
    "meet": "Google Meet",
}


# --- Problems ----------------------------------------------------------------------------------


def too_big() -> Problem:
    return Problem(413, "The file is too big", TOO_BIG_WORDS, code="transcript_too_big")


def refused(words: str) -> Problem:
    return Problem(422, "This can't be read", words, code="transcript_unreadable")


def ai_unavailable(words: str) -> Problem:
    return Problem(409, "AI can't read it now", words, code="transcript_ai_off")


def not_read(words: str) -> Problem:
    return Problem(503, "AI couldn't read it", words, code="transcript_not_read")


def not_ended() -> Problem:
    return Problem(
        409,
        "End the meeting first",
        "A transcript is read once the meeting has ended.",
        code="meeting_not_ended",
    )


def need_project() -> Problem:
    return Problem(422, "Which project?", NEED_PROJECT_WORDS, code="finding_project_needed")


def gone_project() -> Problem:
    return Problem(
        422,
        "This project isn't on the list any more",
        "It was taken off the key projects, so it can't be put first.",
        code="finding_project_gone",
    )


# --- Reading the file --------------------------------------------------------------------------


class Refused(ValueError):
    """The upload can't be read. `words` say why, in plain words."""

    def __init__(self, words: str) -> None:
        super().__init__(words)
        self.words = words


@dataclass(frozen=True)
class Line:
    """One line of the transcript: its number, when it was said (seconds from the start, if the
    file says) and who said it (as the file names them)."""

    number: int
    seconds: int | None
    speaker: str | None
    text: str


_CLOCK: Final = r"(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?"
_CUE: Final = re.compile(rf"^\s*(?P<start>{_CLOCK})\s*-->\s*{_CLOCK}")
_VOICE: Final = re.compile(r"<v(?:\.[^\s>]*)?\s+(?P<name>[^>]{1,80})>")
_TAG: Final = re.compile(r"<[^>]{0,200}>")
_STAMP_ONLY: Final = re.compile(rf"^[\[(]?(?P<at>{_CLOCK})[\])]?$")
_HEADER: Final = re.compile(  # "Jo Sample   0:03", "[Jo Sample] 09:01:02"
    rf"^\[?(?P<name>[A-Z][^\[\]:\d]{{0,60}}?)(?:\]\s*|\s{{2,}}|\t)[\[(]?(?P<at>{_CLOCK})[\])]?$"
)
_STAMP_FIRST: Final = re.compile(rf"^[\[(]?(?P<at>{_CLOCK})[\])]?\s+(?P<rest>.+)$")
_NAME_PART: Final = r"[\w'\u2019.-]"
_SPEAKER: Final = re.compile(
    rf"^(?P<name>[A-Z]{_NAME_PART}*(?:\s+{_NAME_PART}+){{0,3}}):\s+(?P<text>.+)$"
)


def seconds_of(clock: str) -> int | None:
    """Seconds from "1:02:05", "09:24" or "0:03.630"."""
    parts = re.split(r"[.,]", clock.strip())[0].split(":")
    if not all(part.isdigit() for part in parts):
        return None
    numbers = [int(part) for part in parts]
    if len(numbers) == 2:
        minutes, seconds = numbers
        hours = 0
    elif len(numbers) == 3:
        hours, minutes, seconds = numbers
        if minutes >= 60:
            return None
    else:
        return None
    if seconds >= 60:
        return None
    return hours * 3600 + minutes * 60 + seconds


def at_words(seconds: int) -> str:
    """When in the meeting: "09:24", or "1:02:05" past an hour."""
    hours, rest = divmod(seconds, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes:02d}:{secs:02d}"


def _name(text: str) -> str | None:
    name = " ".join(_TAG.sub(" ", text).split()).strip(" -:[]()")[:200]
    return name or None


def _said(text: str) -> str:
    return " ".join(_TAG.sub(" ", text).split())


class _Lines:
    """The lines as they are read, numbered once they are kept."""

    def __init__(self) -> None:
        self.found: list[Line] = []
        self.size = 0

    def add(self, seconds: int | None, speaker: str | None, text: str) -> None:
        clean = " ".join(strip_contacts(text).split())[:LINE_MAX]
        if not clean:
            return
        self.size += len(clean)
        if self.size > TEXT_MAX or len(self.found) >= LINES_MAX:
            raise Refused(TOO_LONG_WORDS)
        self.found.append(Line(len(self.found) + 1, seconds, speaker, clean))


def cue_lines(text: str) -> list[Line]:
    """A `.vtt` or `.srt`: cues with their start, a voice tag or "Name:" for who spoke."""
    lines = _Lines()
    at: int | None = None
    speaker: str | None = None
    words: list[str] = []
    in_cue = False

    def flush() -> None:
        if words:
            lines.add(at, speaker, " ".join(words))
            words.clear()

    for raw in text.splitlines():
        line = raw.strip()
        cue = _CUE.match(line)
        if cue is not None:
            flush()
            at, speaker, in_cue = seconds_of(cue.group("start")), None, True
            continue
        if not line:
            flush()
            in_cue = False
            continue
        if not in_cue:
            continue  # the header, a NOTE, a cue's id or number
        voice = _VOICE.search(line)
        if voice is not None:
            speaker = _name(voice.group("name"))
        said = _said(line)
        named = _SPEAKER.match(said) if voice is None and not words else None
        if named is not None:
            speaker, said = _name(named.group("name")), named.group("text")
        if said:
            words.append(said)
    flush()
    return lines.found


def plain_lines(text: str) -> list[Line]:
    """A `.txt`, a `.docx`'s words or pasted text: "Name: words", with a time line, a "Name
    0:03" line or a time at the start where the file has one."""
    lines = _Lines()
    at: int | None = None
    speaker: str | None = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.upper() == "WEBVTT" or line.isdigit():
            continue
        cue = _CUE.match(line)
        if cue is not None:  # a pasted .vtt or .srt
            at, speaker = seconds_of(cue.group("start")), None
            continue
        stamp = _STAMP_ONLY.match(line)
        if stamp is not None:
            at = seconds_of(stamp.group("at"))
            continue
        header = _HEADER.match(line)
        if header is not None:
            speaker, at = _name(header.group("name")), seconds_of(header.group("at"))
            continue
        first = _STAMP_FIRST.match(line)
        if first is not None:
            at, line = seconds_of(first.group("at")), first.group("rest")
        voice = _VOICE.search(line)
        if voice is not None:
            speaker = _name(voice.group("name"))
        said = _said(line)
        named = _SPEAKER.match(said)
        if named is not None:
            speaker, said = _name(named.group("name")), named.group("text")
        lines.add(at, speaker, said)
    return lines.found


def decoded(data: bytes) -> str:
    """A text file's words: UTF-8 (with or without its mark), UTF-16 with its mark, or Windows'
    own. Anything with a nul in it isn't text."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError:
            raise Refused(NOT_TEXT_WORDS) from None
    if b"\x00" in data:
        raise Refused(NOT_TEXT_WORDS)
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def docx_text(data: bytes) -> str:
    """A `.docx`'s words, a paragraph a line, read with Python's own zip and XML parts. Refused:
    one that unzips to more than 5 MB, holds a DOCTYPE, or isn't a Word file."""
    if not data.startswith(b"PK\x03\x04"):
        raise Refused(BROKEN_WORDS)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
            if sum(member.file_size for member in members) > UNZIPPED_MAX:
                raise Refused(DOCX_BIG_WORDS)
            try:
                member = archive.getinfo(DOCUMENT)
            except KeyError:
                raise Refused(BROKEN_WORDS) from None
            with archive.open(member) as opened:
                xml = opened.read(UNZIPPED_MAX + 1)  # its own size may lie: read no further
    except Refused:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, EOFError, RuntimeError):
        raise Refused(BROKEN_WORDS) from None
    except NotImplementedError:  # a packing Python can't open
        raise Refused(BROKEN_WORDS) from None
    if len(xml) > UNZIPPED_MAX:
        raise Refused(DOCX_BIG_WORDS)
    if b"<!doctype" in xml[:4096].lower() or b"<!DOCTYPE" in xml:
        raise Refused(DOCTYPE_WORDS)
    try:
        root: Element = SafeXml.fromstring(xml, forbid_dtd=True)
    except (ParseError, ValueError):  # defusedxml's refusals are ValueErrors
        raise Refused(BROKEN_WORDS) from None
    paragraphs: list[str] = []
    for paragraph in root.iter(f"{WORD}p"):
        parts: list[str] = []
        for node in paragraph.iter():
            if node.tag == f"{WORD}t" and node.text:
                parts.append(node.text)
            elif node.tag == f"{WORD}tab":
                parts.append("\t")
            elif node.tag in (f"{WORD}br", f"{WORD}cr"):
                parts.append("\n")
        paragraphs.append("".join(parts))
    return "\n".join(paragraphs)


def read_upload(name: str, data: bytes) -> list[Line]:
    """A file's lines (see the module text). Raises `Refused` in plain words."""
    kind = Path(name or "").suffix.lower()
    if data.startswith(b"%PDF-") or kind == ".pdf":
        raise Refused(PDF_WORDS)
    if kind not in KINDS:
        raise Refused(KIND_WORDS)
    if kind == ".docx":
        found = plain_lines(docx_text(data))
    elif kind == ".txt":
        found = plain_lines(decoded(data))
    else:
        found = cue_lines(decoded(data))
    if not found:
        raise Refused(NO_WORDS)
    return found


def read_pasted(text: str) -> list[Line]:
    found = plain_lines(text[: PASTED_MAX + 1])
    if not found:
        raise Refused(NO_WORDS)
    return found


# --- Claude's form -----------------------------------------------------------------------------


class FoundItem(BaseModel):
    kind: str = Field(description="action, change, talk_first or other")
    what: str = Field(description="What to do, or what was missed, in a few plain words")
    why: str = Field(description="Why, in one plain sentence. Empty for something missed")
    project_said: str = Field(description="The project or company as the transcript says it")
    owner: str = Field(
        description="The owner's label from the team list, like p2, only when the transcript "
        "names them for it. Else unsure"
    )
    when: str = Field(description=f"The day it is due as it was said, as one of: {DATE_FORMS}")
    field: str = Field(
        description="A change's field: close_date, amount, strategy_date or rating. Else none"
    )
    value: str = Field(description="A change's new value as it was said. Else empty")
    line: int = Field(description="The number of the transcript line the quote is from")
    quote: str = Field(description="The words from that line, copied exactly, 25 words at most")


class TranscriptAnswer(BaseModel):
    """What AI found in one transcript (core.claude.forms)."""

    missed: list[FoundItem] = Field(
        description="Actions agreed in the talk that the live notes don't have"
    )
    recommends: list[FoundItem] = Field(description="Up to 4 next steps, the most useful first")


@lru_cache
def prompt() -> Prompt:
    return read_prompt(PROMPT_FILE, "meeting-transcript")


# --- What AI is given, and the check of what it gives --------------------------------------------


@dataclass(frozen=True)
class Context:
    """What AI is given for one transcript, and what code checks its answer against. It is in
    memory only, for this request."""

    lines: Sequence[Line]
    meeting_on: date
    today: date
    next_on: date
    team: Sequence[StrategyPersonOut]
    copies: Sequence[MeetingProject]
    changes: Sequence[AgreedChange]
    actions: Sequence[Action]
    owners: Mapping[uuid.UUID, str]

    @property
    def team_labels(self) -> dict[str, StrategyPersonOut]:
        return {f"p{number}": person for number, person in enumerate(self.team, 1)}

    def whole(self) -> str:
        """Every word said, with who said it: for an owner the transcript names."""
        return "\n".join(f"{line.speaker or ''}: {line.text}" for line in self.lines)

    def facts(self) -> Facts:
        said = [line.text for line in self.lines] + [action.what for action in self.actions]
        days = [self.meeting_on, self.today, self.next_on, *(a.due_on for a in self.actions)]
        names = [person.name for person in self.team]
        names += [line.speaker for line in self.lines if line.speaker]
        return Facts.of(*said, days=days, names=names)


def request_text(context: Context) -> str:
    """What Claude is given: the meeting, the team, the live notes' actions and the transcript,
    each as data in its own block."""
    team_rows = [f"{label} | {as_data(p.name)}" for label, p in context.team_labels.items()]
    notes_rows = [
        as_data(
            json.dumps(
                {
                    "what": action.what,
                    "owner": first_name(context.owners.get(action.owner_id, "someone"))
                    if action.owner_id is not None
                    else "nobody",
                    "due": day_words(action.due_on),
                },
                ensure_ascii=False,
            )
        )
        for action in context.actions
    ]
    lines = [
        as_data(
            json.dumps(
                {
                    "n": line.number,
                    "at": at_words(line.seconds) if line.seconds is not None else "",
                    "who": line.speaker or "",
                    "said": line.text,
                },
                ensure_ascii=False,
            )
        )
        for line in context.lines
    ]
    return "\n".join(
        [
            "<meeting>",
            f"The strategy meeting on {day_words(context.meeting_on)}. Today is "
            f"{day_words(context.today)}. The next meeting is {day_words(context.next_on)}.",
            "</meeting>",
            "",
            "<team>",
            *team_rows,
            "</team>",
            "",
            "<live_notes>",
            *(notes_rows or ["No actions were agreed in the live notes."]),
            "</live_notes>",
            "",
            "<transcript>",
            *lines,
            "</transcript>",
        ]
    )


def _plain(text: str) -> str:
    return " ".join(re.sub(r"[^\w'\u2019]+", " ", text.lower()).split())


def quoted_line(quote: str, number: int, lines: Sequence[Line]) -> Line | None:
    """The line the quote is from: the one AI named, or one either side. None: the words aren't
    there, so AI made them up."""
    wanted = _plain(quote)
    if len(wanted) < 3:
        return None
    for index in (number - 1, number - 2, number):
        if 0 <= index < len(lines) and wanted in _plain(lines[index].text):
            return lines[index]
    return None


def project_of(said: str, copies: Sequence[MeetingProject]) -> MeetingProject | None:
    """The project the transcript names, by its deal's or company's name: one only, or none."""
    words = words_of(said)
    if not words or len("".join(words)) < 3:
        return None
    hits: list[MeetingProject] = []
    for copy in copies:
        for name in (copy.deal_name, copy.company_name or ""):
            named = words_of(name)
            if named and (has_run(named, words) or has_run(words, named)):
                hits.append(copy)
                break
    return hits[0] if len(hits) == 1 else None


def kind_said(value: str) -> FindingKind:
    match value.strip().lower():
        case "action":
            return "action"
        case "change":
            return "change"
        case "talk_first":
            return "talk_first"
        case _:
            return "other"


@dataclass
class Kept:
    """One item code kept: its row, and what Add needs (`entry`, in the transcript's row)."""

    row: Finding
    entry: dict[str, Any]


def sort_found(answer: TranscriptAnswer, context: Context, meeting_id: uuid.UUID) -> list[Kept]:
    """What code keeps of AI's answer (see the module text)."""
    facts = context.facts()
    whole = context.whole()
    team_names = [person.name for person in context.team]
    kept: list[Kept] = []
    dropped = 0
    for kind, items, most in (
        ("missed", answer.missed, MOST_MISSED),
        ("recommend", answer.recommends, MOST_RECOMMENDS),
    ):
        count = 0
        for item in items:
            if count >= most:
                break
            line = quoted_line(item.quote, item.line, context.lines)
            what = check_text(tidy(strip_contacts(item.what)), facts, most=1)
            if line is None or what.empty:
                dropped += 1
                continue
            why = check_text(tidy(strip_contacts(item.why)), facts, most=1)
            sort: FindingKind = "action" if kind == "missed" else kind_said(item.kind)
            copy = project_of(item.project_said, context.copies)
            entry: dict[str, Any] = {"kind": sort}
            if sort == "action":
                person = context.team_labels.get(item.owner.strip().lower())
                if person is not None and not named_in(person.name, whole, team_names):
                    person = None  # AI named someone the transcript doesn't: ask, never guess
                due_on, reason = due_of(item.when, context.today, context.next_on, facts)
                entry.update(
                    owner_id=str(person.id) if person is not None else None,
                    due_on=due_on.isoformat(),
                    due_reason=reason,
                )
            elif sort == "change":
                field = item.field.strip().lower()
                value = (
                    value_of(field, item.value, context.today, facts)
                    if field in CHANGE_FIELDS
                    else None
                )
                if (
                    copy is None
                    or value is None
                    or value == current_value(copy, context.changes, field)
                ):
                    dropped += 1
                    continue
                entry.update(field=field, to_value=value)
            elif sort == "talk_first" and copy is None:
                dropped += 1
                continue
            quote = " ".join(tidy(strip_contacts(item.quote)).split()[:QUOTE_WORDS])[:QUOTE_MAX]
            count += 1
            kept.append(
                Kept(
                    Finding(
                        id=uuid.uuid4(),
                        meeting_id=meeting_id,
                        project_id=copy.project_id if copy is not None else None,
                        source="transcript",
                        kind=kind,
                        recommend_kind=sort if kind == "recommend" else None,
                        what=what.lines[0][:1000],
                        why=why.lines[0][:1000] if not why.empty else None,
                        quote=quote or None,
                        said_by=line.speaker[:200] if line.speaker else None,
                        said_at_seconds=line.seconds,
                        state="new",
                    ),
                    entry,
                )
            )
    if dropped:
        log.info("strategy_transcript_items_dropped", extra={"dropped": dropped})
    return kept


# --- Reading one -------------------------------------------------------------------------------


async def lines_of(name: str | None, data: bytes | None, text: str | None) -> list[Line]:
    """The upload's lines, read in a thread. Raises a plain-words problem when it can't be read."""
    if (data is None) == (text is None or not text.strip()):
        raise refused(ONE_OF_WORDS)
    try:
        if data is not None:
            return await asyncio.to_thread(read_upload, name or "", data)
        return await asyncio.to_thread(read_pasted, text or "")
    except Refused as refusal:
        raise refused(refusal.words) from None


async def upload(
    ask: Ask,
    meeting_id: uuid.UUID,
    *,
    source: StrategyTranscriptSource,
    name: str | None,
    data: bytes | None,
    text: str | None,
) -> Meeting:
    """Reads a transcript once and saves what AI found in it (see the module text). An earlier
    transcript's findings that weren't added are replaced."""
    session = ask.session
    meeting = await get_meeting(ask, meeting_id)
    if meeting.state != "ended":
        raise not_ended()
    lines = await lines_of(name, data, text)
    gate = await may_ask(session, ask.settings, "strategy_notes", now=ask.now)
    if not gate.ok:
        raise ai_unavailable(OFF_WORDS if gate.code == "off" else gate.words or OFF_WORDS)
    members = await team(session)
    actions = await agreed_store.of_meeting(session, meeting.id)
    owners = await people(session, [action.owner_id for action in actions])
    context = Context(
        lines=lines,
        meeting_on=meeting.meeting_on,
        today=ask.today,
        next_on=next_meeting_after(ask.settings, ask.today),
        team=members,
        copies=await meeting_store.items(session, meeting.id),
        changes=await agreed_store.changes_of(session, meeting.id),
        actions=actions,
        owners={person_id: person.name for person_id, person in owners.items()},
    )
    request = request_text(context)
    await session.commit()  # it only read: no connection waits on Claude
    budget = Budget(cap_usd=gate.left_usd, max_searches=0)
    version = prompt().version
    try:
        async with asyncio.timeout(READ_SECONDS):
            reply = await ask_twice(
                ask,
                system=prompt().text,
                text=request,
                form=TranscriptAnswer,
                budget=budget,
                task=ai_task_settings(ask.settings, TASK),
                step=STEP,
                version=version,
                job_id=meeting.id,
                reminder=RETRY,
            )
    except (TimeoutError, DailyLimitReached, BudgetSpent, ClaudeError) as error:
        log.warning(
            "strategy_transcript_not_read",
            extra={"meeting_id": str(meeting.id), "why": type(error).__name__},
        )
        await _spent(ask, meeting.id, budget.spent_usd)
        words = failed_words(error)
        raise not_read(SLOW_WORDS if isinstance(error, TimeoutError) else words) from None
    answer = reply.parsed
    if answer is None:
        log.warning(
            "strategy_transcript_not_read", extra={"meeting_id": str(meeting.id), "why": "form"}
        )
        await _spent(ask, meeting.id, budget.spent_usd)
        raise not_read(FAILED_WORDS)
    kept = await asyncio.to_thread(sort_found, answer, context, meeting.id)
    await _save(ask, meeting.id, kept, source, budget.spent_usd)
    log.info(
        "strategy_transcript_read",
        extra={
            "meeting_id": str(meeting.id),
            "lines": len(lines),
            "found": len(kept),
            "cost_usd": str(budget.spent_usd),
        },
    )
    return await get_meeting(ask, meeting.id)


async def _spent(ask: Ask, meeting_id: uuid.UUID, cost: Any) -> None:
    meeting = await get_meeting(ask, meeting_id, lock=True)
    meeting.cost_usd += cost
    await ask.session.commit()


async def _save(
    ask: Ask,
    meeting_id: uuid.UUID,
    kept: Sequence[Kept],
    source: StrategyTranscriptSource,
    cost: Any,
) -> None:
    session = ask.session
    meeting = await get_meeting(ask, meeting_id, lock=True)
    row = await note_store.transcript_row(session, meeting.id, lock=True)
    before: dict[str, Any] = dict((row.ai_result or {}).get("findings", {})) if row else {}
    still = {str(f.id) for f in await finding_store.of_meeting(session, meeting.id)}
    await finding_store.replace_from_transcript(session, meeting.id, [k.row for k in kept])
    entries = {key: value for key, value in before.items() if key in still}
    entries.update({str(item.row.id): item.entry for item in kept})
    await note_store.save_transcript_row(
        session,
        meeting_id=meeting.id,
        body=ROW_BODY,
        author_id=ask.user_id,
        result={"findings": entries},
        now=ask.now,
    )
    meeting.transcript_source = source
    meeting.transcript_read_at = ask.now
    meeting.cost_usd += cost
    meeting.version += 1
    meeting.updated_at = ask.now
    await session.commit()


# --- What AI found, on the Minutes page ----------------------------------------------------------


async def entries_of(ask: Ask, meeting_id: uuid.UUID) -> dict[str, dict[str, Any]]:
    row = await note_store.transcript_row(ask.session, meeting_id)
    found = (row.ai_result or {}).get("findings", {}) if row is not None else {}
    return {key: value for key, value in found.items() if isinstance(value, dict)}


def kind_of(finding: Finding) -> FindingKind:
    match finding.recommend_kind:
        case "change":
            return "change"
        case "talk_first":
            return "talk_first"
        case "other":
            return "other"
        case _:
            return "action"


def finding_out(
    finding: Finding,
    entry: Mapping[str, Any],
    *,
    names: Mapping[uuid.UUID, str],
    persons: Mapping[uuid.UUID, StrategyPersonOut],
) -> StrategyFindingOut:
    kind = kind_of(finding)
    owner_id = _uuid(entry.get("owner_id"))
    field = entry.get("field") if isinstance(entry.get("field"), str) else None
    due = entry.get("due_on")
    state = finding.state if finding.state in ("new", "added", "not_now") else "new"
    return StrategyFindingOut(
        id=finding.id,
        kind="recommend" if finding.kind == "recommend" else "missed",
        recommend_kind=kind if finding.kind == "recommend" else None,
        project_id=finding.project_id,
        deal_name=names.get(finding.project_id) if finding.project_id is not None else None,
        what=finding.what,
        why=finding.why,
        quote=finding.quote,
        said_by=finding.said_by,
        said_at_seconds=finding.said_at_seconds,
        said_at_words=at_words(finding.said_at_seconds)
        if finding.said_at_seconds is not None
        else None,
        state=state,
        button=BUTTONS[kind],
        done_words=DONE_WORDS[kind] if state != "not_now" else "Not now",
        action_id=finding.action_id,
        owner=persons.get(owner_id) if owner_id is not None else None,
        ask_owner=kind == "action" and owner_id not in persons,
        due_on=date.fromisoformat(due) if isinstance(due, str) else None,
        due_reason=entry.get("due_reason") if isinstance(entry.get("due_reason"), str) else None,
        field_label=FIELD_LABELS.get(field) if field else None,
        to_value=shown(field, entry.get("to_value")) if field else None,
    )


def source_words(meeting: Meeting) -> str:
    """Where the minutes come from: "From the live notes", or "Live notes and Microsoft Teams
    transcript"."""
    if meeting.transcript_read_at is None:
        return "From the live notes"
    name = SOURCE_NAMES.get(meeting.transcript_source or "")
    return f"Live notes and {name} transcript" if name else "Live notes and a transcript"


def _uuid(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value)) if value else None
    except ValueError:
        return None


# --- Add to the minutes, Undo and Not now ---------------------------------------------------------


async def _finding(ask: Ask, meeting: Meeting, finding_id: uuid.UUID) -> Finding:
    found = await finding_store.get(ask.session, meeting.id, finding_id, lock=True)
    if found is None:
        raise not_found("What AI found")
    return found


async def _save_entry(ask: Ask, meeting_id: uuid.UUID, key: str, entry: dict[str, Any]) -> None:
    row = await note_store.transcript_row(ask.session, meeting_id, lock=True)
    if row is None:  # pragma: no cover - a finding from a transcript has its row
        return
    result = deepcopy(row.ai_result or {})
    result.setdefault("findings", {})[key] = entry
    row.ai_result = result
    flag_modified(row, "ai_result")


def _decided(finding: Finding, ask: Ask, state: str) -> None:
    finding.state = state
    finding.decided_by = ask.user_id if state != "new" else None
    finding.decided_at = ask.now if state != "new" else None
    finding.updated_at = ask.now


async def add(
    ask: Ask, meeting_id: uuid.UUID, finding_id: uuid.UUID, body: StrategyFindingAddIn
) -> None:
    """Add to the minutes, or Put it first next week. Adding twice adds once."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    finding = await _finding(ask, meeting, finding_id)
    if finding.state == "added":
        await ask.session.commit()
        return
    entries = await entries_of(ask, meeting.id)
    entry = dict(entries.get(str(finding.id), {}))
    kind = kind_of(finding)
    project_id = body.project_id or finding.project_id
    if kind in ("action", "change", "talk_first") and project_id is None:
        raise need_project()
    if kind == "action":
        copy = await copy_of(ask, meeting.id, project_id)
        if copy is None:  # pragma: no cover - checked above
            raise need_project()
        due = (
            body.due_on or _day(entry.get("due_on")) or next_meeting_after(ask.settings, ask.today)
        )
        action = await add_action(
            ask,
            meeting,
            copy,
            what=body.what or finding.what,
            owner_id=body.owner_id or _uuid(entry.get("owner_id")),
            due_on=due,
        )
        finding.action_id = action.id
    elif kind == "change":
        copy = await copy_of(ask, meeting.id, project_id)
        if copy is None:  # pragma: no cover - checked above
            raise need_project()
        change = await add_deal_change(
            ask,
            meeting,
            copy,
            field=str(entry.get("field") or ""),
            to_value=body.to_value or entry.get("to_value"),
        )
        entry["change_id"] = str(change.id)
    elif kind == "talk_first" and project_id is not None:
        project = await meeting_store.project(ask.session, project_id)
        if project is None or project.removed_at is not None:
            raise gone_project()
        entry["was"] = project.talk_first_on.isoformat() if project.talk_first_on else None
        await meeting_store.set_talk_first(
            ask.session,
            project_id,
            next_meeting_after(ask.settings, ask.today),
            by=ask.user_id,
            meeting_id=meeting.id,
            now=ask.now,
        )
    else:
        point = " ".join(finding.what.split())
        lines = _summary_lines(meeting)
        if point not in lines:
            meeting.summary = "\n".join([*lines, point])
            meeting.summary_edited_by = ask.user_id
            meeting.summary_edited_at = ask.now
        entry["point"] = point
    if project_id is not None and finding.project_id is None:
        finding.project_id = project_id
    _decided(finding, ask, "added")
    await _save_entry(ask, meeting.id, str(finding.id), entry)
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()


async def undo(ask: Ask, meeting_id: uuid.UUID, finding_id: uuid.UUID) -> None:
    """Undo: what Add did is taken back, while it hasn't been sent. A Not now is undone too."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    finding = await _finding(ask, meeting, finding_id)
    if finding.state == "new":
        await ask.session.commit()
        return
    if finding.state == "added":
        entries = await entries_of(ask, meeting.id)
        entry = dict(entries.get(str(finding.id), {}))
        kind = kind_of(finding)
        if kind == "action" and finding.action_id is not None:
            action = await agreed_store.get_action(ask.session, meeting.id, finding.action_id)
            if action is not None:
                await take_back(ask, meeting, action)
            finding.action_id = None
        elif kind == "change":
            change_id = _uuid(entry.pop("change_id", None))
            change = (
                await agreed_store.get_change(ask.session, meeting.id, change_id)
                if change_id is not None
                else None
            )
            if change is not None:
                if f"change:{change.id}" in await gone_keys(ask, meeting.id):
                    raise sent_already()
                await agreed_store.remove_change(ask.session, change)
        elif kind == "talk_first" and finding.project_id is not None:
            await meeting_store.set_talk_first(
                ask.session,
                finding.project_id,
                _day(entry.pop("was", None)),
                by=ask.user_id,
                meeting_id=meeting.id,
                now=ask.now,
            )
        elif kind == "other":
            point = str(entry.pop("point", ""))
            lines = _summary_lines(meeting)
            if point and point in lines:
                lines.remove(point)
                meeting.summary = "\n".join(lines)
                meeting.summary_edited_by = ask.user_id
                meeting.summary_edited_at = ask.now
        await _save_entry(ask, meeting.id, str(finding.id), entry)
    _decided(finding, ask, "new")
    meeting.version += 1
    meeting.updated_at = ask.now
    await ask.session.commit()


async def not_now(ask: Ask, meeting_id: uuid.UUID, finding_id: uuid.UUID) -> None:
    """Not now: it is left, and Undo shows it again."""
    meeting = await get_meeting(ask, meeting_id, lock=True)
    finding = await _finding(ask, meeting, finding_id)
    if finding.state == "new":
        _decided(finding, ask, "not_now")
        meeting.version += 1
        meeting.updated_at = ask.now
    await ask.session.commit()


def _summary_lines(meeting: Meeting) -> list[str]:
    text = meeting.summary if meeting.summary is not None else meeting.ai_summary or ""
    return [line.strip() for line in text.splitlines() if line.strip()]


def _day(value: object) -> date | None:
    try:
        return date.fromisoformat(str(value)) if value else None
    except ValueError:
        return None
