"""Which companies and people of our HubSpot copy some words name (PLAN-V41 T3-7 and T3-9), for an
AI helper that reads what a person wrote and can't know who is in it. A note about one client can
name another, and a weekly report that was sent is only words.

- **A company** is known in each way its name is written ("Sample Labs Pty Ltd", "Sample Labs":
  `core.hidden_names.company_forms`). All those ways are one company, with one label.
- **A person** is known by their whole name of two words or more, as HubSpot has it. A first name
  on its own goes as typed, and so does a name typed in lower case (the plan's two limits).
- **The caller's own names** (`own`), like the company and the person a note is about, come first.
  Each has a label whether the words hold it or not, and a name of one word counts too. The same
  company or person in our copy has that label as well.
- **The name that comes back** is the caller's own, or the one that was written: the fullest, when
  a company was written in two ways ("Sample Group" and "Sample"). A shorter way may be a plain
  word as well.
- **A way nobody wrote** has the company's label too: Claude may shorten a name.
- **The labels are made also while names may go to Claude:** they say which names each report
  holds, so a line can be checked against the reports it names.

**How many names there are:** about 14,000 companies and 20,000 people. PostgreSQL picks the few
whose first word is in the words, in one read for a whole request, however many notes it has. The
rest is pure code, and long words belong in a thread (`asyncio.to_thread`).
"""

import asyncio
import re
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any, Final

from sqlalchemy import ARRAY, ColumnElement, String, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from core.hidden_names import (
    LABEL,
    company_forms,
    hide_whole,
    names_found,
    no_labels,
    put_names_back,
    store_clean_name,
)
from core.hubspot.models import HubSpotCompany, HubSpotContact

SHORT_NAME: Final = 3  # a shorter name on its own is too often a word
_WORD: Final = re.compile(r"\w+")
# Each kind of space a name may have between its words: HubSpot's may have a hard one.
_SPACES: Final = frozenset(one for one in map(chr, range(1, 0x3001)) if one.isspace())


@dataclass(frozen=True)
class NameCandidates:
    """Names of companies and of people: the ones of our copy that may be in some words, or a
    caller's own."""

    companies: tuple[str, ...] = ()
    people: tuple[str, ...] = ()


NO_NAMES: Final = NameCandidates()


def _one_space(name: str) -> str:
    return " ".join(name.split())


def _words_and_marks(text: str) -> tuple[list[str], str]:
    """The different words of a text, and every mark and space that may stand between them."""
    marks = {one for one in set(text) if not _WORD.match(one)} - {"\0"}
    return sorted(set(_WORD.findall(text))), "".join(sorted(marks | _SPACES))


async def candidates_for(session: AsyncSession, text: str) -> NameCandidates:
    """The names that may be in `text`: a company's first word is in it, or a person's first and
    last. It only reads our copy, once for companies and once for people."""
    words, marks = await asyncio.to_thread(_words_and_marks, text)
    if not words:
        return NO_NAMES
    texts: Any = ARRAY(String())  # SQLAlchemy's stubs type ARRAY by its item, not the list
    said = select(func.unnest(literal(words, texts)))

    def word_of(name: InstrumentedAttribute[str], place: int) -> ColumnElement[str]:
        """A word of the name, cut as `_WORD` cuts the text. A name that is in the text has no
        mark the text doesn't have, so those are all that can stand between its words. That way
        PostgreSQL needs no idea of its own of what a letter is: it depends on its settings."""
        spaced = func.btrim(func.translate(name, marks, " " * len(marks)))
        return func.split_part(spaced, " ", place)

    company, person = HubSpotCompany.name, HubSpotContact.name
    companies = await session.scalars(select(company).where(word_of(company, 1).in_(said)))
    people = await session.scalars(
        select(person).where(word_of(person, 1).in_(said), word_of(person, -1).in_(said))
    )
    return NameCandidates(
        tuple(sorted({_one_space(name) for name in companies})),
        tuple(sorted({one for name in people if " " in (one := _one_space(name))})),
    )


@dataclass(frozen=True)
class KnownNames:
    """The companies and people that some words name, each with its label."""

    pairs: tuple[tuple[str, str], ...] = ()  # (a way a name is written, its label)
    back: Mapping[str, str] = field(default_factory=dict)  # each label and the name it stands for
    own: Mapping[str, str] = field(default_factory=dict)  # each of the caller's names, its label

    def hide(self, text: str) -> str:
        """`text` with each of the names written as its label."""
        return hide_whole(no_labels(text), self.pairs)

    def show(self, text: str) -> str | None:
        """`text` with each label turned back into its name. None when it holds a label code
        never made."""
        return put_names_back(text, self.back)

    def ways(self) -> tuple[str, ...]:
        """Every way the names are written."""
        return tuple(name for name, _ in self.pairs)


def labels_in(text: str) -> frozenset[str]:
    return frozenset(LABEL.findall(text))


type Named = tuple[str, set[str]]  # whose name it is, and each way it is written


def _company(name: str) -> Named:
    return store_clean_name(name).casefold() or name.casefold(), company_forms(name)


def _person(name: str) -> Named:
    one = _one_space(name)
    return one.casefold(), {one} if len(one) >= SHORT_NAME else set()


def names_in(
    texts: Iterable[str], candidates: NameCandidates, *, own: NameCandidates = NO_NAMES
) -> KnownNames:
    """The names `texts` really hold, each with a label: {company1}, {person1} ... in the order
    they come, after the caller's own (see the module text). Pure code."""
    words = " ".join(_one_space(no_labels(text)) for text in texts)
    pairs: dict[tuple[str, str], None] = {}  # each once, in order
    back: dict[str, str] = {}
    given: dict[str, str] = {}
    kinds: tuple[tuple[str, Callable[[str], Named], tuple[str, ...], tuple[str, ...]], ...] = (
        ("company", _company, own.companies, candidates.companies),
        ("person", _person, own.people, candidates.people),
    )
    for kind, named, theirs, ours in kinds:
        labels: dict[str, str] = {}  # by whose name it is
        own_ways: set[str] = set()
        for name in theirs:
            whose, ways = named(name)
            label = labels.setdefault(whose, f"{{{kind}{len(labels) + 1}}}")
            back.setdefault(label, _one_space(name))
            given[name] = label
            own_ways |= ways
            pairs |= dict.fromkeys((way, label) for way in sorted(ways))
        kept = set(back)  # the caller's own names come back as the caller has them
        known: dict[str, str] = {}  # a way a name of our copy is written: whose it is
        for name in ours:
            whose, ways = named(name)
            for way in ways:
                known.setdefault(way, whose)
        found = names_found(words, {*own_ways, *(way for way in known if way in words)})
        said = found & known.keys()
        for way in sorted(said, key=lambda way: (words.find(way), way)):
            label = labels.setdefault(known[way], f"{{{kind}{len(labels) + 1}}}")
            pairs[way, label] = None
            if label not in kept and len(way) > len(back.get(label, "")):
                back[label] = way
        pairs |= dict.fromkeys(
            (way, labels[whose])
            for way, whose in sorted(known.items())
            if whose in labels and way not in said
        )
    return KnownNames(tuple(pairs), back, given)
