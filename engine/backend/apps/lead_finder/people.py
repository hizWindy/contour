"""Who to call: one list of people on the lead card (PLAN-V34 T5-2, choice 36).

The card has people from three places, each kept apart as it came:
- the public pages Claude read (`facts.decision_makers`, source `page`), with the page's link;
- Signal Hire's search (`signalhire_people`, the senior people; `signalhire_movers`, the office,
  facilities, workplace and HR managers who run a move, PLAN-V34 choice 35), source `signalhire`;
- Core Signal's company read (`coresignal_company.leaders`, choice 34), source `coresignal`.

`people_rows` makes one row a person from them: the same name (any case, spaces or dots) is one
person, whose row lists each source it came from. Its name and job title are the first source's,
since when the first that knows it, and the link the page's. Rows come in this order, so Talk to
first is the top row, as the website's `firstPerson` picks it: the public pages and Signal Hire's
senior people, whichever `decision_makers` comes first in the card's sources (the pages only when
that source says `claude`); then the other; then Core Signal's leaders; then the people who run a
move.

Each row has a `key`, made from the name alone, so Get email, Get phone and Save to HubSpot name a
person on the card and never take a name or an id from the request (PLAN-V34 T5-3). A row says
whether an email can be looked up (Core Signal, by its id for the person or by the name and the
company's website) and a phone (Signal Hire, by its id for the person). Never an email or a phone:
no source here holds one. Pure code, worked out from the card, never saved apart.
"""

import hashlib
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final, Literal, TypedDict

from pydantic import BaseModel, Field

from apps.lead_finder.fields import DecisionMaker
from apps.lead_finder.headcount import SignalHirePerson
from core.coresignal.record import CompanyLeader

PersonSource = Literal["page", "signalhire", "coresignal"]
KEY_CHARS: Final = 16
_NOT_A_LETTER: Final = re.compile(r"[^\w]+")


class PersonRow(BaseModel):
    """One person on Who to call. Never an email or a phone."""

    key: str = Field(
        description="The person on this card, for Get email, Get phone and Save to HubSpot: made "
        "from the name, the same each time the card is read"
    )
    name: str
    title: str | None = Field(description="Their job title, as the first source has it")
    sources: list[PersonSource] = Field(
        description="Where they come from, the row's own first: page (a public page Claude "
        "read), signalhire or coresignal"
    )
    since: date | None = Field(description="When they started in the job, when a source says")
    url: str | None = Field(description="The public page that names them, for a page's person")
    runs_moves: bool = Field(
        description="An office, facilities, workplace or HR manager from Signal Hire's search for "
        "the people who run a move (PLAN-V34 choice 35)"
    )
    email_lookup: bool = Field(
        description="Whether Get email can look them up: Core Signal's id for them, or the "
        "company's website with the name"
    )
    phone_lookup: bool = Field(description="Whether Get phone can: Signal Hire's id for them")


class _Found:
    """A row being made: the first source's name and title, and what the others add."""

    def __init__(self, name: str, title: str | None, source: PersonSource) -> None:
        self.name = name
        self.title = title
        self.sources: list[PersonSource] = [source]
        self.since: date | None = None
        self.url: str | None = None
        self.signalhire_id: str | None = None
        self.coresignal_id: int | None = None
        self.runs_moves = False


def name_key(name: str) -> str:
    """The same for one person's name however it is written: 'Jo  Sample' and 'jo sample.'"""
    return " ".join(_NOT_A_LETTER.sub(" ", name.casefold()).split())


def person_key(name: str) -> str:
    """The row's key: a short hash of the name's `name_key`, so it says nothing of the name."""
    return hashlib.sha256(name_key(name).encode("utf-8")).hexdigest()[:KEY_CHARS]


@dataclass(frozen=True)
class Person:
    """One person on the card, with each service's own id for them: what Get email, Get phone and
    Save to HubSpot use (PLAN-V34 T5-3 and T5-4). Never sent to the website as it is."""

    key: str
    name: str
    title: str | None
    coresignal_id: int | None
    signalhire_id: str | None


class PeopleSources(TypedDict):
    """Where a card's people come from, and their order (see the module text)."""

    decision_makers: Sequence[DecisionMaker]
    signalhire_people: Sequence[SignalHirePerson]
    signalhire_movers: Sequence[SignalHirePerson]
    leaders: Sequence[CompanyLeader]
    pages_first: bool


def find_person(
    key: str,
    *,
    decision_makers: Sequence[DecisionMaker],
    signalhire_people: Sequence[SignalHirePerson],
    signalhire_movers: Sequence[SignalHirePerson],
    leaders: Sequence[CompanyLeader],
    pages_first: bool,
) -> Person | None:
    """The card's person with this row key, or None. Its name and job title are the row's."""
    found = _merge(
        decision_makers=decision_makers,
        signalhire_people=signalhire_people,
        signalhire_movers=signalhire_movers,
        leaders=leaders,
        pages_first=pages_first,
    )
    for row in found.values():
        if person_key(row.name) == key:
            return Person(key, row.name, row.title, row.coresignal_id, row.signalhire_id)
    return None


def people_rows(
    *,
    decision_makers: Sequence[DecisionMaker],
    signalhire_people: Sequence[SignalHirePerson],
    signalhire_movers: Sequence[SignalHirePerson],
    leaders: Sequence[CompanyLeader],
    pages_first: bool,
    website: str | None,
) -> list[PersonRow]:
    """One row a person, Talk to first on top (see the module text)."""
    found = _merge(
        decision_makers=decision_makers,
        signalhire_people=signalhire_people,
        signalhire_movers=signalhire_movers,
        leaders=leaders,
        pages_first=pages_first,
    )
    return [
        PersonRow(
            key=person_key(row.name),
            name=row.name,
            title=row.title,
            sources=row.sources,
            since=row.since,
            url=row.url,
            runs_moves=row.runs_moves,
            email_lookup=row.coresignal_id is not None or bool(website),
            phone_lookup=row.signalhire_id is not None,
        )
        for row in found.values()
    ]


def _merge(
    *,
    decision_makers: Sequence[DecisionMaker],
    signalhire_people: Sequence[SignalHirePerson],
    signalhire_movers: Sequence[SignalHirePerson],
    leaders: Sequence[CompanyLeader],
    pages_first: bool,
) -> dict[str, _Found]:
    """Each person once, by `name_key`, in the rows' order."""
    found: dict[str, _Found] = {}

    def add(name: str, title: str | None, source: PersonSource) -> _Found | None:
        key = name_key(name)
        if not key:
            return None
        row = found.get(key)
        if row is None:
            row = found[key] = _Found(name, title, source)
        elif source not in row.sources:
            row.sources.append(source)
        if row.title is None and title:
            row.title = title
        return row

    def pages() -> None:
        for person in decision_makers:
            row = add(person.name, person.role, "page")
            if row is not None and row.url is None:
                row.url = person.source_url

    def signalhire(people: Sequence[SignalHirePerson], *, moves: bool) -> None:
        for person in people:
            row = add(person.name, person.title, "signalhire")
            if row is None:
                continue
            row.signalhire_id = row.signalhire_id or person.signalhire_id
            row.since = row.since or person.since
            row.runs_moves = row.runs_moves or moves

    for group in ("pages", "signalhire") if pages_first else ("signalhire", "pages"):
        if group == "pages":
            pages()
        else:
            signalhire(signalhire_people, moves=False)
    for leader in leaders:
        row = add(leader.name, leader.title, "coresignal")
        if row is not None:
            row.coresignal_id = row.coresignal_id or leader.coresignal_id
            row.since = row.since or leader.since
    signalhire(signalhire_movers, moves=True)
    return found
