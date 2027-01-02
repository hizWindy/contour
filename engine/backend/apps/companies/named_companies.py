"""Which HubSpot companies a text names (PLAN-V41 T3-3 and T3-4).

A note about one client can name another. What we promised hides each of them behind a label while
HubSpot's names may not go to Claude, and a thank-you email may never name one. So both need the
names that are in a text, out of every company in our copy.

`CompanyNames` keeps each way a name is written (`core/hidden_names.company_forms`) under its first
word. So a text is looked through once, however many companies there are. A name is found as
`names_found` finds it: whole, as it is written, the longest first.

Its limits (TBC): a name typed in another case isn't found, and neither is a short form that is one
plain word ("Access" for "Access Group Pty Ltd"), because most notes have such words in them. What a
client reads is looked at harder (`other_clients.py`): also in another case, and by a name's first
words.
"""

import asyncio
import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from functools import cached_property
from typing import Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.hidden_names import company_forms, names_found
from core.hubspot.models import HubSpotCompany
from core.hubspot.profiles import PLACEHOLDER_NAME

_MARK: Final = re.compile(r"['\u2019&.-]")
_WORD: Final = re.compile(r"\w+(?:['\u2019&.-]\w+)*")
_THE: Final = re.compile(r"^the\s+", re.IGNORECASE)
NAME_WORD: Final = re.compile(r"\w+(?:['\u2019]\w+)*")  # "Example-Jones" is two of them
# A company's short form that is one of these is a word, not a name.
_PLAIN: Final = """
    a about above access after again agreed all also always an and another any are as ask at away
    back be because been before being best better big both build building business but buy by call
    came can care central change city clear client close come company complete could day deal
    design did direct do does done down during each early east edge end energy even every feel few
    find first five floor focus follow for form forward four free fresh friday from full future
    general get give go going good got great green group had happy has have he head health help
    her here high him his home house how however i if impact in inside into is it its job join
    just keep key know last late later launch lead lease left less let level life like link live
    local long look looking made make many market may me meet meeting met might modern monday
    month more most move much must my near need never new next nine no none north not note nothing
    now of off office ok okay old on once one only open or order origin other our out over own
    part people per phone place plan please point possible power price project property quick
    rather ready red right ring said same saturday say second see seen send service seven several
    she should simple since site six so some soon south space sport stage start still strategy
    such sunday sure system take talk team ten thank thanks that the their them then there these
    they thing this those three through thursday time to today together tomorrow too top total
    town travel true trust tuesday two under up us use value very view wait want was way we
    wednesday week well went were west what when where which while who whole whose why will wish
    with without work working workplace would yes yet you young your
"""
PLAIN_WORDS: Final = frozenset(_PLAIN.split())


def name_forms(name: str) -> set[str]:
    """The ways a company's name is written, without one that is a plain word: "The Group Pty Ltd"
    is never looked for as "The"."""
    return {form for form in company_forms(name) if form.casefold() not in PLAIN_WORDS}


def without_s(word: str) -> str:
    """A word of a name without its 's: "Northwind's" is "Northwind"."""
    return re.sub(r"['\u2019][sS]$", "", word)


def _first_word(text: str) -> str:
    found = _WORD.search(text)
    return found.group(0) if found is not None else ""


def _starts(word: str) -> set[str]:
    """The word, and what comes before each mark in it: "Coca-Cola's" can start "Coca-Cola"."""
    return {word, *(word[: mark.start()] for mark in _MARK.finditer(word))}


@dataclass(frozen=True)
class CompanyNames:
    """Every company in our copy, by the first word of each way its name is written, and the cities
    they are in."""

    _forms: Mapping[str, tuple[tuple[str, str], ...]] = field(default_factory=dict, repr=False)
    cities: frozenset[str] = field(default=frozenset(), repr=False)

    @classmethod
    def of(
        cls, companies: Iterable[tuple[str, str]], cities: Iterable[str | None] = ()
    ) -> "CompanyNames":
        """From (HubSpot id, name) pairs."""
        forms: defaultdict[str, list[tuple[str, str]]] = defaultdict(list)
        for company_id, name in companies:
            for form in sorted(name_forms(name)):
                forms[_first_word(form)].append((form, company_id))
        return cls(
            {word: tuple(found) for word, found in forms.items() if word},
            frozenset(" ".join(city.casefold().split()) for city in cities if city) - {""},
        )

    def named_in(self, text: str) -> dict[str, frozenset[str]]:
        """The names this text holds, as they are written in it, each with the HubSpot ids of the
        companies called that."""
        near: defaultdict[str, set[str]] = defaultdict(set)
        words = {found.group(0) for found in _WORD.finditer(text)}
        for first in {start for word in words for start in _starts(word)}:
            for form, company_id in self._forms.get(first, ()):
                near[form].add(company_id)
        return {form: frozenset(near[form]) for form in names_found(text, near)}

    @cached_property
    def _in_any_case(self) -> Mapping[str, tuple[tuple[str, str], ...]]:
        found: defaultdict[str, list[tuple[str, str]]] = defaultdict(list)
        for form, company_id in (pair for pairs in self._forms.values() for pair in pairs):
            name = _THE.sub("", form)
            first = NAME_WORD.search(name)
            if first is not None:
                found[without_s(first.group(0)).casefold()].append((name, company_id))
        return {word: tuple(pairs) for word, pairs in found.items()}

    def starting_with(self, word: str) -> tuple[tuple[str, str], ...]:
        """Each way a name is written that starts with this word, whatever its case and without a
        "The" before it, with the company's HubSpot id. `word` is in lower case."""
        return self._in_any_case.get(word, ())


async def read_company_names(session: AsyncSession) -> CompanyNames:
    """The names in our copy of HubSpot. They are put in order off the event loop."""
    rows = await session.execute(
        select(HubSpotCompany.hubspot_id, HubSpotCompany.name, HubSpotCompany.city)
    )
    found = rows.all()
    named = [
        (company_id, name)
        for company_id, name, _ in found
        if name.strip().casefold() != PLACEHOLDER_NAME
    ]
    return await asyncio.to_thread(CompanyNames.of, named, {city for _, _, city in found})
