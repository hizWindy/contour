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
- **What the client must not read** (`not_for_them`) is taken out, a line at a time, whatever the
  note says:
    - **price talk:** any amount of money, and words like budget, cost and rent. "We'll send you a
      quote" stays: it is a next step, and says nothing of the price. "You'll get three quotes"
      doesn't;
    - **another client:** any other HubSpot company's name, or "another client";
    - **a competitor:** the deal checks' own words for one, and "other firms". We keep no list of
      competitors' names, so one that isn't a HubSpot company is for the person to see (TBC);
    - **our view of them:** what somebody is like or feels ("keen", "difficult"), what we think of
      them, our sales words ("lead", "decision maker"), and talk about them instead of to them.
  The instructions ask Claude for the same first, and the person checks last.
- **A day gets its date** (`note_words.with_dates`): "by Friday" is "by Friday 8 January", worked
  out from the note's own words, because the email can go out a day or two later.
- **What Claude sees:** the notes of this one meeting, with every email address and phone number
  blanked, and with names as labels while `hubspot_names_to_claude_ok` is off. Never the meeting's
  title, and never the guest's address.

The rows are in `thank_you_store.py`, the writing in `thank_you_writer.py`, and what the pages see
in `thank_you_service.py`.
"""

import hashlib
import re
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any, Final, Literal

from pydantic import BaseModel, Field

from apps.companies.asked_note import AskedNote, Quoted, asked_about, json_line
from apps.companies.deals.checks import load_rules
from apps.companies.meeting_step import end_of
from apps.companies.named_companies import CompanyNames, name_forms
from apps.companies.note_words import CURLY, cut, date_words, with_dates
from apps.companies.promises_store import Note
from core.ai_notes import MELBOURNE, read, strip_contacts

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
OUR_NAMES: Final = frozenset(name_forms("Contour Commercial Interiors")) | {
    "Contour",
    "Contour Interiors",
}

# Why a line was taken out.
Why = Literal[
    "not_said",  # its quoted words aren't in the notes
    "orders",  # they talk to the AI, or follow words that do
    "unlike",  # it says something else than they do, or a number, a day or a name they don't have
    "too_long",
    "twice",
    "price",
    "other_client",
    "competitor",
    "our_view",
]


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
    company_key: str
    company_name: str
    named: CompanyNames = field(repr=False)


def build_request(
    notes: Sequence[Note],
    *,
    names_ok: bool,
    people: Sequence[str] = (),
    named: CompanyNames | None = None,
) -> Request:
    """The request for one meeting, from its notes, the newest first."""
    first, named = notes[0], named or CompanyNames()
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
    return Request(
        text="<notes>\n" + "\n".join(lines) + "\n</notes>",
        parts=tuple(parts),
        company_key=first.company_key,
        company_name=first.company_name,
        named=named,
    )


# --- What the client must not read ---------------------------------------------------------------

_PRICE: Final = re.compile(
    r"\b(?:pric(?:e[sdy]?|ing|ey)|cost(?:s|ed|ings?|ly)?|budget(?:s|ed|ing|ary)?"
    r"|quot(?:e[sd]?|ing|ations?)|fees?|rent(?:s|als?)?(?!\s+review)|discount(?:s|ed|ing)?"
    r"|margins?|mark-?ups?|\d+\s*(?:%|per\s?cent)\s+off|million"
    r"|\d[\d,.]*\s*(?:k|mil|grand)(?!\s+(?:screens?|tvs?|displays?|monitors?|projectors?|videos?))"
    r"|dollars?|bucks|cheap(?:er|est|ly)?|expensive|overpriced|afford(?:s|ed|able)?"
    r"|invoic(?:e[sd]?|ing)|deposits?|payments?|pa(?:y|ys|id|ying)\s+for|rebates?|incentives?|money"
    r"|(?:your|the|a)\s+spend|gst|for\s+free|free\s+of\s+charge|(?:no|an?\s+extra)\s+charge"
    r"|(?:per|a)\s+(?:square\s+met(?:re|er)|sqm|m2)|(?:day|daily|hourly)\s+rates?)\b",
    re.IGNORECASE,
)
# A paper of ours with a price in it, on its way to them: a next step, and no price talk. Quotes
# they get from others are, and so is a price that goes down.
_PAPER: Final = re.compile(
    r"\b(?:(?:we|i)(?:'ll|\s+will|\s+can)?\s+(?:\w+\s+){0,2}?(?:send|share|email|prepare|provide"
    r"|give|get|bring|finish|finali[sz]e|put\s+together|work\s+on|have)\b[^.;,]{0,40}?"
    r"|you(?:'ll|\s+will)\s+(?:get|have|receive|see)\s+(?:our|the|a)\s+(?:\w+\s+){0,2}?)\b"
    r"(?P<paper>(?:cost|price|fee|budget)\s+(?:plan|estimate|proposal|breakdown)s?"
    r"|quotes?|quotations?|pricing)\b"
    r"(?!\s+(?:down|up|lower|higher|under|below|over|above|from)\b)",
    re.IGNORECASE,
)
_OTHER_CLIENT: Final = re.compile(
    r"(?<!\byour\s)\b(?:another|other|one\s+of\s+our|some\s+of\s+our|existing|past|previous)\s+"
    r"(?:\w+\s+)?(?:clients?|customers?)\b",
    re.IGNORECASE,
)
_TALK_TO: Final = (
    r"(?:talk|speak|meet|ask|see|compar|interview|invit|look|quotes?\s+from|hear)\w*\s+"
    r"(?:[\w-]+\s+){0,3}"
)
_OTHER_FIRMS: Final = (
    r"other\s+(?:[\w-]+\s+)?(?:firms|builders|designers|architects|contractors|bidders|tenderers)"
    r"|other\s+(?:fit-?\s?out|design|construction|interiors?)\s+"
    r"(?:compan(?:y|ies)|firms?|teams?|studios?|business(?:es)?|groups?|people)"
    rf"|{_TALK_TO}other\s+compan(?:y|ies)"
    r"|another\s+(?:[\w-]+\s+)?(?:firm|bidder|tenderer|contractor)"
    r"|(?:up|pitch\w*|tender\w*|bid\w*)\s+against|(?:than|with|over)\s+theirs"
)
# What we say among ourselves, wherever it stands. Not a "client lounge", and not "your clients".
_OUR_TALK: Final = re.compile(
    r"\b(?:prospects?(?!\s+of\b)|pipelines?|hubspot|crm|upsell\w*|cross-?sell\w*|gate-?keepers?"
    r"|blockers?|decision[\s-]makers?|off\s+the\s+record|between\s+(?:us|ourselves)"
    r"|confidential(?:ly)?|in\s+confidence|internally|internal\s+(?:only|notes?|use|chat|talk)"
    r"|(?:hot|warm|cold|strong|good|qualified|new|this|the|a)\s+leads?"
    r"(?!\s+(?:time|designer|architect|builder|contractor|in|on)\b)"
    r"|(?:the|this|that|our)\s+(?:client|customer)s?\b"
    r"(?!\s+(?:lounge|area|zone|room|floor|entrance|entry|suite|space|facing|experience|visit"
    r"|meeting)s?\b)"
    r"|(?:the|this|that|our|a)\s+deals?(?!\s+with)"
    r"|(?:win|winning|won|lose|losing|lost|close|closing|land|landing)\s+(?:(?:this|the|that)\s+)?"
    r"(?:deal|job|tender|account)|(?:win|winning|won|lose|losing|lost)\s+(?:this|that)\s+one"
    r"|win\s+(?:you|them|it)|(?:close|land)\s+(?:this|it)(?=\s+(?:by|before|in|on|next)\b|[.,;!?]|$)"
    r"|push(?:ing)?\s+(?:you|them|for)|chas(?:e|ing)\s+(?:you|them)"
    r"|(?:don't|do\s+not|never)\s+(?:tell|mention|say|share|raise)"
    r"|seem(?:s|ed|ingly)?|appear(?:s|ed)?\s+to|sound(?:s\s+like|ed)|c[ao]mes?\s+across\s+as"
    r"|(?:my|our)\s+(?:first\s+)?(?:impression|view|read|sense|feeling|guess|take)"
    r"|(?:get|got)\s+the\s+(?:impression|feeling|sense)|gut\s+(?:feel|feeling|says)|hunch"
    r"|not\s+convinced|unconvinced|i\s+(?:think|reckon|suspect|feel|guess|doubt)"
    r"|we\s+(?:think|reckon|suspect|guess|doubt|feel)\s+(?:that\s+)?(?:you|they|he|she)"
    r"|(?:you|they|he|she)(?:'ll|'re|'d)?\s+(?:\w+\s+)?(?:probably|unlikely|likely))\b",
    re.IGNORECASE,
)
# What somebody is like, or feels. About ourselves it is fine: "We're keen to help".
_FEELS: Final = re.compile(
    r"\b(?:keen|eager|nervous|anxious|worried|hesitant|reluctant|cautious|wary|sceptical|skeptical"
    r"|suspicious|difficult|demanding|pushy|picky|fussy|slow|disorgani[sz]ed|confused|indecisive"
    r"|stubborn|rude|arrogant|aggressive|stressed|desperate|frustrat(?:ed|ing)|annoy(?:ed|ing)"
    r"|angry|unhappy|upset|unsure|undecided|impressed|unimpressed|excited|enthusiastic|clueless"
    r"|inexperienced|struggling|under\s+pressure"
    r"|(?:not|aren't|isn't|weren't|wasn't)\s+(?:\w+\s+)?(?:sure|happy))\b",
    re.IGNORECASE,
)
_WE_ARE: Final = re.compile(
    r"\b(?:we(?:'re|\s+are|\s+were|'d\s+be|'ll\s+be)|i(?:'m|\s+am|\s+was|'d\s+be|'ll\s+be))\s+"
    r"(?:\w+\s+){0,2}$",
    re.IGNORECASE,
)
# What can be slow or difficult and is no person: "The lifts are slow".
_A_THING: Final = re.compile(
    r"\b(?:access|air\s?con\w*|approvals?|building|council|doors?|internet|lifts?|loading\s+dock"
    r"|parking|permits?|process|site|stairs?|wi-?fi)\s+(?:[\w-]+\s+){0,3}"
    r"(?:is|are|was|were|can\s+be)\s+(?:\w+\s+)?$",
    re.IGNORECASE,
)
# Words that can be about a room too, so only when they are said of a person.
_OF_THEM: Final = re.compile(
    r"\b(?:you|they|he|she|who|team|side)(?:'re|'s|\s+(?:are|is|was|were|can\s+be|looks?|looked"
    r"|got))\s+(?:\w+\s+){0,2}(?:warm|cold|cool|lukewarm|easy|hard|messy|chaotic|junior|stretched"
    r"|serious|ready\s+to\s+(?:sign|buy|commit))\b",
    re.IGNORECASE,
)
_ABOUT_THEM: Final = re.compile(r"^(?:they|he|she|his|her|their)(?:'\w+)?\b", re.IGNORECASE)


def _plain(text: str) -> str:
    return " ".join(text.replace(CURLY, "'").split())


def talks_price(text: str) -> bool:
    """An amount of money, or talk of prices. Sending a quote is neither."""
    plain = _plain(text)
    paper = _PAPER.search(plain)
    said = plain if paper is None else plain[: paper.start("paper")] + plain[paper.end("paper") :]
    return _PRICE.search(said) is not None or any(
        number.kind == "money" for number in read(plain).numbers
    )


def names_another_client(text: str, request: Request) -> bool:
    """Another company in HubSpot, by name, or "another client"."""
    ours = name_forms(request.company_name) | OUR_NAMES
    return _OTHER_CLIENT.search(_plain(text)) is not None or any(
        request.company_key not in ids and form not in ours
        for form, ids in request.named.named_in(text).items()
    )


@lru_cache
def _competitor() -> re.Pattern[str]:
    words = "|".join(re.escape(word) for word in load_rules().competitors.words)
    return re.compile(rf"\b(?:{words}|{_OTHER_FIRMS})\b", re.IGNORECASE)


def names_a_competitor(text: str) -> bool:
    """A word for one, also in "no competitor": that isn't for the client either."""
    return _competitor().search(_plain(text)) is not None


def is_our_view(text: str) -> bool:
    """What we think of them, how we talk among ourselves, or talk about them, not to them."""
    plain = _plain(text)
    if any(words.search(plain) for words in (_OUR_TALK, _OF_THEM, _ABOUT_THEM)):
        return True
    for word in _FEELS.finditer(plain):
        before = plain[: word.start()]
        thing = word.group(0).casefold() in ("slow", "difficult") and _A_THING.search(before)
        if not thing and _WE_ARE.search(before) is None:
            return True
    return False


def not_for_them(text: str, request: Request) -> Why | None:
    """Why the client must not read this line, or None."""
    if talks_price(text):
        return "price"
    if names_another_client(text, request):
        return "other_client"
    if names_a_competitor(text):
        return "competitor"
    return "our_view" if is_our_view(text) else None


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
    why = not_for_them(text, request)
    if why is not None:
        return why
    dated = with_dates(text, found.words, part.note.said, part.counted_from)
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
