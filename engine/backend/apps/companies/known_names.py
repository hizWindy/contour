"""Which companies and people of our HubSpot copy some words name (PLAN-V41 T3-7), for an AI
helper that reads what a person wrote and can't know who is in it. A note has its company and its
people beside it, so their names are hidden from there (`weekly_report.note_lines`). A weekly
report that was sent is only words.

- **A company** is known in each way its name is written ("Sample Labs Pty Ltd", "Sample Labs":
  `core.hidden_names.company_forms`). All those ways are one company, with one label.
- **A person** is known by their whole name of two words or more, as HubSpot has it. A first name
  on its own goes as typed, and so does a name typed in lower case (the plan's two limits).
- **The name that comes back** is the one that was written: the shortest, when a company was
  written in two ways.
- **The labels are made also while names may go to Claude:** they say which names each report
  holds, so a line can be checked against the reports it names.

PostgreSQL finds the names whose first word is in the words at all. The rest is pure code, and
long words belong in a thread (`asyncio.to_thread`): about 14,000 companies are in our copy.
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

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


@dataclass(frozen=True)
class NameCandidates:
    """The names of our copy that may be in some words: their first word is."""

    companies: tuple[str, ...] = ()
    people: tuple[str, ...] = ()


async def candidates_for(session: AsyncSession, text: str) -> NameCandidates:
    """The names whose first word (a company's) or whole self (a person's) is in `text`. It only
    reads our copy."""
    text = " ".join(text.split())
    company, person = func.btrim(HubSpotCompany.name), func.btrim(HubSpotContact.name)
    companies = await session.scalars(
        select(company)
        .where(company != "", func.strpos(text, func.split_part(company, " ", 1)) > 0)
        .distinct()
        .order_by(company)
    )
    people = await session.scalars(
        select(person)
        .where(func.strpos(person, " ") > 0, func.strpos(text, person) > 0)
        .distinct()
        .order_by(person)
    )
    return NameCandidates(tuple(companies), tuple(people))


@dataclass(frozen=True)
class KnownNames:
    """The companies and people that some words name, each with its label."""

    pairs: tuple[tuple[str, str], ...] = ()  # (a name as it was written, its label)
    back: Mapping[str, str] = field(default_factory=dict)  # each label and the name it stands for

    def hide(self, text: str) -> str:
        """`text` with each of the names written as its label."""
        return hide_whole(no_labels(text), self.pairs)

    def show(self, text: str) -> str | None:
        """`text` with each label turned back into its name. None when it holds a label code
        never made."""
        return put_names_back(text, self.back)

    def written(self) -> tuple[str, ...]:
        return tuple(name for name, _ in self.pairs)


def labels_in(text: str) -> frozenset[str]:
    return frozenset(LABEL.findall(text))


def names_in(texts: Sequence[str], candidates: NameCandidates) -> KnownNames:
    """The names `texts` really hold, each with a label: {company1}, {person1} ... in the order
    they come. Pure code."""
    words = " ".join(" ".join(no_labels(text).split()) for text in texts)
    companies: dict[str, str] = {}  # a way a name is written: the company it is
    for name in candidates.companies:
        company = store_clean_name(name).casefold() or name.casefold()
        for form in company_forms(name):
            if form in words:
                companies.setdefault(form, company)
    people = {
        " ".join(name.split()): name.casefold()
        for name in candidates.people
        if " ".join(name.split()) in words
    }
    pairs: list[tuple[str, str]] = []
    back: dict[str, str] = {}
    for word, known in (("company", companies), ("person", people)):
        labels: dict[str, str] = {}
        for form in _in_order(names_found(words, known), words):
            label = labels.setdefault(known[form], f"{{{word}{len(labels) + 1}}}")
            pairs.append((form, label))
            if label not in back or len(form) < len(back[label]):
                back[label] = form
    return KnownNames(tuple(pairs), back)


def _in_order(names: Iterable[str], words: str) -> list[str]:
    return sorted(names, key=lambda name: (words.find(name), name))
