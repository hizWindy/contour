"""The thank-you email after a meeting, its rules (PLAN-V41 T3-4, choices 30 and 36). Pure code: no
database, no request.

AI drafts it from that meeting's notes, and a person checks it, copies it and sends it from Outlook.
Contour HQ emails no client.

- **AI writes lines only:** one of thanks, what was agreed, and the next steps, each with the words
  in the notes that show it. Code writes the rest (`write_email`): the subject, the greeting, the
  headings and the sign-off with the sender's first name. With no line of thanks left, code's own
  stands there.
- **Each line comes from the notes** (`asked_note.py`): the quoted words are in one note, the line
  is about the same thing, and it holds no number, day or name that they don't have. So a made-up
  fact is taken out, and so is what follows words in a note that talk to the AI.
- **What the client must not read** is taken out, a line at a time, whatever the note says: price
  talk, another client, a competitor and our view of them (`not_for_clients.py`), and what any note
  of the meeting says to keep quiet (`quiet_words.py`). The instructions ask Claude for the same,
  and the person checks last.
- **A day gets its date** (`note_words.with_dates`): "by Friday" is "by Friday 8 January", worked
  out from the note's own words, because the email can go out a day or two later.
- **What Claude sees:** the notes of this one meeting, with every email address and phone number
  blanked, and with every name of our HubSpot copy as a label while `hubspot_names_to_claude_ok` is
  off. Never the meeting's title, and never the guest's address.

The rows are in `thank_you_store.py`, the writing in `thank_you_writer.py`, and what the pages see
in `thank_you_service.py`.
"""

import hashlib
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from pydantic import BaseModel, Field

from apps.companies.asked_note import AskedNote, Quoted, asked_about, json_line
from apps.companies.meeting_step import end_of
from apps.companies.named_companies import CompanyNames
from apps.companies.not_for_clients import NotForThem, not_for_them
from apps.companies.note_words import about, cut, date_words, with_dates
from apps.companies.other_clients import Client, written_as_names
from apps.companies.promises_store import Note
from apps.companies.quiet_words import kept_quiet, not_to_mention, private_facts, tells_it
from core.ai_notes import MELBOURNE, strip_contacts

PROMPT_FILE: Final = Path(__file__).with_name("thank_you.md")

LATEST: Final = timedelta(days=3)  # no draft after that: Friday's meeting has all of Monday
MOST_LINES: Final = 5  # of what was agreed, and of the next steps
LINE_CHARS: Final = 150  # with this, the longest email fits `BODY_MAX`
QUOTE_CHARS: Final = 300
NOTES_CHARS: Final = 60_000  # all the meeting's notes together
SUBJECT_MAX: Final = 200
BODY_MAX: Final = 2_000  # a HubSpot task's text too, so "Make it a task" takes all of it

AGREED: Final = "What we agreed:"
NEXT_STEPS: Final = "Next steps:"

# Why a line was taken out: it isn't for them, or AI got it wrong.
Why = (
    NotForThem
    | Literal[
        "private",  # a note says to keep it quiet
        "not_said",  # its quoted words aren't in the notes, or a note says that it is not so
        "orders",  # they talk to the AI, or follow words that do
        "unlike",  # it says something else than they do, or a number, a day or a name they don't
        "too_long",
        "twice",
    ]
)


def too_late(held_at: datetime, ends_at: datetime | None, now: datetime) -> bool:
    """Whether the meeting was too many days ago for a thank-you (Melbourne's days)."""
    ended = end_of(held_at, ends_at).astimezone(MELBOURNE).date()
    return now.astimezone(MELBOURNE).date() - ended > LATEST


# --- The prompt ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Prompt:
    text: str
    version: str  # "thank-you-" and the first 12 characters of the file's SHA-256


@lru_cache
def prompt() -> Prompt:
    """The instructions, read once. The version changes with every edit of the file."""
    raw = PROMPT_FILE.read_bytes().replace(b"\r\n", b"\n")
    return Prompt(raw.decode("utf-8").strip(), "thank-you-" + hashlib.sha256(raw).hexdigest()[:12])


class EmailLine(BaseModel):
    """One line in Claude's form. Every field is required and none may be null."""

    text: str = Field(
        description="One sentence to the client, 20 words or fewer, like: We'll send you two "
        "floor layouts by Friday"
    )
    quote: str = Field(
        description="The words in one note that show it, copied exactly, with the words that say "
        "when"
    )


class ThankYouAnswer(BaseModel):
    """Claude's form (core.claude.forms)."""

    thanks: EmailLine = Field(
        description="One line of thanks for something they did at this meeting. Both fields "
        "empty: the notes name nothing like that"
    )
    agreed: list[EmailLine] = Field(description="What was agreed, 5 lines at most. None is fine")
    next_steps: list[EmailLine] = Field(
        description="What happens next and who does it, 5 lines at most. None is fine"
    )


@dataclass(frozen=True)
class AskedPart:
    """One of the meeting's notes, as Claude gets it."""

    note: AskedNote
    counted_from: date  # the day its words are counted from ("tomorrow")


@dataclass(frozen=True)
class Request:
    """What Claude is asked about one meeting, and what code needs to check the answer."""

    text: str = field(repr=False)
    parts: tuple[AskedPart, ...]
    client: Client
    unsaid: frozenset[str] = field(default=frozenset(), repr=False)  # things not to mention
    private: frozenset[frozenset[str]] = field(default=frozenset(), repr=False)  # `private_facts`


def build_request(
    notes: Sequence[Note],
    *,
    names_ok: bool,
    people: Sequence[str] = (),
    named: CompanyNames | None = None,
    also_people: Iterable[str] = (),
    sorted_from: str = "",
) -> Request:
    """The request for one meeting, from its notes, the newest first. `people` are those the notes
    can name by their whole name. `also_people` are the ones that are only never a company's name:
    our own, and first names on their own. `sorted_from`: what the person said before AI sorted it
    into a note. Claude doesn't get it, and what it keeps quiet counts."""
    first, named = notes[0], named or CompanyNames()
    somebody = frozenset(people) | frozenset(also_people)
    parts: list[AskedPart] = []
    lines: list[str] = []
    left = NOTES_CHARS
    for note in notes:
        if left <= 0:
            break
        asked = asked_about(
            note.text[:left],
            company=note.company_name,
            people=people,
            named=named,
            names_ok=names_ok,
        )
        left -= len(note.text)
        parts.append(AskedPart(asked, note.counted_from))
        lines.append(json_line({"kind": note.kind, "note": asked.said}))
    words = [*(note.text for note in notes), sorted_from]
    return Request(
        text="<notes>\n" + "\n".join(lines) + "\n</notes>",
        parts=tuple(parts),
        client=Client(
            first.company_key,
            first.company_name,
            named,
            people=somebody,
            written=written_as_names(note.text for note in notes),
        ),
        # From all of the words, also past what Claude gets of them.
        unsaid=frozenset[str]().union(*map(not_to_mention, words)),
        private=frozenset[frozenset[str]]().union(
            *(private_facts(text, somebody) for text in words)
        ),
    )


# --- The checks on Claude's answer ---------------------------------------------------------------


@dataclass(frozen=True)
class Line:
    """One line that passed, and the note's words that show it, in the note's own names."""

    text: str
    quote: str


@dataclass(frozen=True)
class Draft:
    """What is left of Claude's answer, and how many lines were taken out, by why."""

    thanks: Line | None = None
    agreed: tuple[Line, ...] = ()
    next_steps: tuple[Line, ...] = ()
    left_out: Mapping[Why, int] = field(default_factory=dict)

    @property
    def kept(self) -> int:
        return (self.thanks is not None) + len(self.agreed) + len(self.next_steps)

    def as_json(self) -> dict[str, Any]:
        """As the row keeps it (`thank_yous.draft`)."""
        return {
            "thanks": _line_json(self.thanks) if self.thanks is not None else None,
            "agreed": [_line_json(line) for line in self.agreed],
            "next_steps": [_line_json(line) for line in self.next_steps],
        }


def _line_json(line: Line) -> dict[str, str]:
    return {"text": line.text, "quote": line.quote}


def _sentence(text: str) -> str:
    return text if text.endswith(("?", "!", ".")) else f"{text}."


def _place_of(quote: str, request: Request) -> tuple[AskedPart, Quoted] | Why:
    """The note these words are in, and where."""
    why: Why = "not_said"
    for part in request.parts:
        found = part.note.find(quote)
        if isinstance(found, Quoted):
            return part, found
        why = found if found == "orders" else why
    return why


def check_line(line: EmailLine, request: Request) -> Line | Why:
    """One of Claude's lines after code's checks (see the module text), or why it is taken out."""
    place = _place_of(line.quote, request)
    if isinstance(place, str):
        return place
    part, found = place
    quote = part.note.own_words(found.start, found.end)
    text = part.note.checked(line.text, quote)
    if text is None:
        return "unlike"
    why = not_for_them(text, request.client)
    if why is not None:
        return why
    said = part.note.said
    if (
        kept_quiet(said, found.start, found.end)
        or not request.unsaid.isdisjoint(about(f"{text} {quote}").every)
        or tells_it(text, request.private)
    ):
        return "private"
    dated = with_dates(text, found.words, said, part.counted_from)
    if dated is None:
        return "unlike"
    shown = _sentence(dated)
    if len(shown) > LINE_CHARS:
        return "too_long"
    return Line(shown, cut(strip_contacts(quote), QUOTE_CHARS))


def check_answer(answer: ThankYouAnswer, request: Request) -> Draft:
    """Claude's lines after code's checks (see the module text)."""
    left_out: Counter[Why] = Counter()
    seen: set[str] = set()

    def keep(lines: Sequence[EmailLine], most: int) -> list[Line]:
        kept: list[Line] = []
        for one in lines:
            if len(kept) == most:
                break
            found = check_line(one, request)
            if not isinstance(found, str) and found.text.casefold() in seen:
                found = "twice"
            if isinstance(found, str):
                left_out[found] += 1
                continue
            seen.add(found.text.casefold())
            kept.append(found)
        return kept

    thanks = keep([answer.thanks] if answer.thanks.text.strip() else [], 1)
    agreed = keep(answer.agreed, MOST_LINES)
    next_steps = keep(answer.next_steps, MOST_LINES)
    return Draft(thanks[0] if thanks else None, tuple(agreed), tuple(next_steps), dict(left_out))


# --- The email -----------------------------------------------------------------------------------


def _day_said(held_at: datetime, now: datetime) -> str:
    """The meeting's day, like "Tuesday 5 January"."""
    day = held_at.astimezone(MELBOURNE).date()
    return f"{day:%A} {date_words(day, now.astimezone(MELBOURNE).date())}"


def write_email(
    draft: Draft, *, to_first: str | None, from_first: str | None, held_at: datetime, now: datetime
) -> tuple[str, str]:
    """The email as it shows, (subject, body): code's greeting, headings and sign-off around the
    lines that passed."""
    day = _day_said(held_at, now)
    thanks = draft.thanks.text if draft.thanks is not None else f"Thank you for your time on {day}."
    parts = [f"Hi {to_first}," if to_first else "Hello,", thanks]
    for heading, lines in ((AGREED, draft.agreed), (NEXT_STEPS, draft.next_steps)):
        if lines:
            parts.append("\n".join([heading, *(f"- {line.text}" for line in lines)]))
    parts.append(f"Kind regards,\n{from_first}" if from_first else "Kind regards,")
    return f"Thank you for meeting with us on {day}", "\n\n".join(parts)
