"""One note as Claude gets it, and Claude's own line checked against the words it quotes (PLAN-V41
T3-3 and T3-4). Pure code: no database, no AI.

What we promised (`promises.py`) and the thank-you email (`thank_you.py`) both let Claude write from
notes, and both ask for the note's words behind each line. This is what they share:

- **What goes** (`asked_about`): the note with every email address and phone number blanked. While
  HubSpot's names may not go to Claude, the note's company is `{company1}`, and any other company of
  our copy the note names is `{company2}` and on. People are `{person1}` and on: the company's, and
  anybody else of our copy whose whole name the note has (`promises_store.people_named`).
- **The quoted words** (`AskedNote.find`) must be in the note one after the other, two at least,
  never in a part that talks to the AI, and never cut out after a "not": "send the plan" isn't what
  "we won't send the plan" says.
- **The line** (`AskedNote.checked`) says what the quoted words say, as far as code can see: it is
  about the same thing, a "not" stays a "not", and who does it stays who does it
  (`line_and_quote.py`). It holds no number, day, time or label that they don't have.
"""

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from functools import cached_property
from typing import Any, Final, Literal

from apps.companies.facts import LABEL, no_labels, put_names_back, scrub
from apps.companies.line_and_quote import says_the_same
from apps.companies.named_companies import CompanyNames, name_forms
from apps.companies.note_words import (
    Word,
    as_line,
    day_marks,
    find_words,
    orders_in,
    turned_around,
    words_in,
)
from core.ai_notes import Facts, check_lines
from core.hidden_names import hide_each

QUOTE_WORDS: Final = 2  # one word on its own shows nothing
NOTE_CHARS: Final = 60_000  # as long as a note can be in HubSpot

# Why words aren't a quote: nobody wrote them, or wrote that it is not so, or they are in a part
# that talks to the AI.
NotQuoted = Literal["not_said", "orders"]


@dataclass(frozen=True)
class Quoted:
    """Where a quote is in the note, as Claude gets it."""

    words: Sequence[Word]
    start: int
    end: int


@dataclass(frozen=True)
class AskedNote:
    """One note as Claude gets it, and what code needs to check a line about it."""

    said: str = field(repr=False)
    under: tuple[str, ...] = field(default=(), repr=False)  # the name under each label, in order
    names: tuple[str, ...] = field(default=(), repr=False)  # a number in a name is no number

    @cached_property
    def words(self) -> list[Word]:
        return words_in(self.said)

    @cached_property
    def orders(self) -> list[tuple[int, int]]:
        return orders_in(self.said)

    def find(self, quote: str) -> Quoted | NotQuoted:
        """Where these words are in the note, or why they can't be used."""
        place = find_words(quote, self.words)
        if place is None or place[1] - place[0] < QUOTE_WORDS:
            return "not_said"
        quoted = self.words[place[0] : place[1]]
        start, end = quoted[0].start, quoted[-1].end
        if any(start < last and end > first for first, last in self.orders):
            return "orders"
        if turned_around(self.said, start):
            return "not_said"
        return Quoted(quoted, start, end)

    def own_words(self, start: int, end: int) -> str:
        """A piece of the note in its own words: each label as the name that stood there."""
        names = iter(self.under[len(LABEL.findall(self.said[:start])) :])
        return LABEL.sub(lambda _: next(names), self.said[start:end])

    @property
    def back(self) -> dict[str, str]:
        """Each label, and the name the note uses for it first."""
        found: dict[str, str] = {}
        for label, name in zip(LABEL.findall(self.said), self.under, strict=True):
            found.setdefault(label, " ".join(name.split()))
        return found

    def checked(self, line: str, quote: str) -> str | None:
        """Claude's own words about a quote (in the note's own words), ready to show. None: they
        say something else, or hold a number, a day, a time or a label that isn't in it."""
        line = as_line(put_names_back(line, self.back) or "")
        if not line or not says_the_same(line, quote) or not day_marks(line) <= day_marks(quote):
            return None
        kept = check_lines([line], Facts.of(quote, names=self.names), most=1, line_max=len(line))
        return None if kept.dropped or not kept.lines else line


def json_line(values: Mapping[str, Any]) -> str:
    """One JSON line that can't close the block it sits in: its angle brackets are escaped."""
    line = json.dumps(values, ensure_ascii=False)
    return line.replace("<", "\\u003c").replace(">", "\\u003e")


def name_pairs(
    note: str, company: str, people: Sequence[str], named: CompanyNames
) -> list[tuple[str, str]]:
    """Each name to look for in a note, with its label: the note's company, every other HubSpot
    company the note names, and the people it can name."""
    pairs = [(form, "{company1}") for form in sorted(name_forms(company))]
    known = {form for form, _ in pairs}
    others: dict[frozenset[str], str] = {}  # one label a company, however it is written
    for form, ids in sorted(named.named_in(note).items()):
        if form not in known:
            pairs.append((form, others.setdefault(ids, f"{{company{len(others) + 2}}}")))
    full = [name for name in dict.fromkeys(people) if len(name.strip()) >= 3]
    return pairs + [(name, f"{{person{n}}}") for n, name in enumerate(full, start=1)]


def asked_about(
    text: str,
    *,
    company: str,
    people: Sequence[str] = (),
    named: CompanyNames | None = None,
    names_ok: bool,
) -> AskedNote:
    """A note about this company, as Claude gets it (see the module text)."""
    said = no_labels(scrub(text))[:NOTE_CHARS]
    pairs = name_pairs(said, company, people, named or CompanyNames())
    said, under = (said, ()) if names_ok else hide_each(said, pairs)
    return AskedNote(said=said, under=under, names=tuple(name for name, _ in pairs))
