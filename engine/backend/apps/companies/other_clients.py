"""Another client's name in a line that a client reads (PLAN-V41 T3-4 and T3-9). Pure code: no
database, no request.

People don't say a name as HubSpot has it. "Sample Health Partners" is "the Sample Health rooms",
and "Sample Labs Pty Ltd" is typed "sample labs". So a line is looked through in two ways:

- **A whole name of two words or more, in any case.** One that is only plain words ("Open Plan")
  counts only as HubSpot writes it. A name of one word counts as HubSpot writes it.
- **The first word or words of a name,** when they are written as a name: each with a capital that
  isn't only there because it starts the sentence. At the start of a sentence, one word counts when
  the notes write it as a name somewhere else. And the name ends there: in "James Example", the
  "James" isn't "James Sample & Co".

Never because of the client's own name or a part of it, a plain word, a day or a month, a place (a
city our companies are in, a street, a building, "120 Collins"), or a person the notes can name
(`Client.people`): their whole name, or their first name. After "the" it is no person: "the Chandler
fitout".

**What is left (TBC), for the person to see:** in lower case, a name of one word and a name's first
words ("the northwind fitout"); a company called by a plain word, by a place, or by somebody's first
name ("like Chandler did"); one word that starts its sentence and is nowhere else in the notes; and
a client that people call something else than HubSpot does.

Its cases are in `tests/companies/test_other_clients.py`: add yours there first.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Final, Literal

from apps.companies.named_companies import NAME_WORD, PLAIN_WORDS, CompanyNames, without_s
from apps.companies.note_words import CURLY
from core.abn.numbers import REGIONAL_STATES, STATE_CODES
from core.claude.place import CAPITALS, CITIES
from core.said_when import MONTHS, WEEKDAYS

OUR_NAME: Final = "Contour Commercial Interiors"
_ENDINGS: Final = (
    "Pty Ltd Limited Group Holdings Australia Inc Co"  # "Northwind Group" is Northwind
)


@dataclass(frozen=True)
class Client:
    """Who reads the line, and what code must know to see somebody else's name in it."""

    key: str
    name: str
    named: CompanyNames = field(repr=False)  # every company in our copy
    # People the notes can name: whole names, and first names on their own.
    people: frozenset[str] = field(default=frozenset(), repr=False)
    written: frozenset[str] = field(default=frozenset(), repr=False)  # `written_as_names`


# --- Words that are no company's name ------------------------------------------------------------


def _set_of(words: str) -> frozenset[str]:
    return frozenset(words.split())


# Written with a capital also when it is no name: teams, rooms, job titles, programs.
_CAPITALS: Final = _set_of(
    """
    accounts ai airport anzac asset australia australian av ba bd board boardroom building cbd ceo
    cfo christmas cio committee coo council country crm cto cultural culture cx customer customers
    director directors dr easter ebitda english environment esg excel executive facilities finance
    fitout fm gm ground hall hq hr human ict indigenous it kitchen landlord legal level levels
    library lobby lounge manager managers management marketing mezzanine microsoft miss mr mrs ms
    nabers ndis ohs operations option options outlook pa pc phase planning pm po pr procurement
    property qa qs
    reception relations research resources rfp sales security services space star stage standard
    strategic strategy studio suite sustainability teams technology test tv uk usa ux vr welcome
    well wellness whs wi-fi wifi workshop zone zoom
    """
)
# Plain in lower case, where whole names are found too: "new office furniture" is no company.
_ORDINARY: Final = _set_of(
    """
    acoustic air art audio australian bar bath bench bike black blank blinds blue boards booth
    booths box boxes bright brown building buildings business cabinets cabling cafe cafes carpet
    carpets ceiling ceilings central chair chairs choice classic cleaning clean coffee collaboration
    colour comfort commercial communications community concept concrete construction core corner
    corporate court creative custom cutting data depot desks digital dining display displays door
    doors drawing drawings easy electrical engineering entry equipment event events executive expert
    express facade facility factory fast fire fit fitouts fitting fittings flexible floors flooring
    foyer fruit fund furniture garden gardens glass global gold grand green grey hire hot hub hybrid
    hydraulic industrial industries innovation insight integrated interior interiors international
    joinery kitchens lab lane layout layouts learning light lighting lights line locker lockers
    logistics maintenance makers management market material materials mechanical media medical
    meetings metal mobile motion natural network nice office offices online orange outdoor paint
    paints painting panel panels paper park parking partition partitions partner partners party
    phone plans plant planter planters plants play plumbing pod pods power premium prime print
    printing prints private pro product products professional programme projects public purple quiet
    real recycling relocation removal removals repair retail rooftop room rooms safe safety school
    screen screens seat seating seats secure self service settings shared shelf shelving shop
    showroom sign signage signs sit sky smart social society solar solid solution solutions sound
    spaces special staff stair stairs stand standing stone storage store strategies studios style
    supplies supply support surface surfaces survey swing systems table tables team tea tech
    technical tile tiles timber toilet tools tower town toy toys trade trades training transport
    unit units universal upper urban vending ventilation video view visitor visual wall walls waste
    water wellbeing wide window windows wire wireless wood workplaces works workspace workspaces
    workstation workstations world yellow yoga zones
    """
)
_DAYS: Final = frozenset(WEEKDAYS) | frozenset(MONTHS)
PLAIN_WITH_CAPITALS: Final = PLAIN_WORDS | _DAYS | _CAPITALS
ORDINARY_WORDS: Final = PLAIN_WITH_CAPITALS | _ORDINARY

# The word before one of these is a place: "Collins Street", "Sydney Harbour".
_STREETS: Final = _set_of(
    """
    alley arcade ave avenue beach blvd boulevard bridge circuit close court cres crescent drive
    esplanade gardens harbour highway hwy junction lane ln mall market markets parade park pde pier
    pl place plaza promenade quay rd river road row sq square st station street strip tce terrace
    valley wharf
    """
)
_SAID_LOWER: Final = _set_of(  # these are a street's also without the capital
    "avenue boulevard crescent esplanade highway lane parade road street terrace"
)
_BUILDINGS: Final = _set_of("building campus centre center exchange house precinct tower towers")
_OF_A_STREET: Final = _set_of(  # "King William Street", "Little Collins Street"
    "east great king little lower mount mt new north old port queen saint south st upper west"
)
PLACES: Final = frozenset(
    name.casefold()
    for name in (
        *(city.name for city in CITIES),
        *STATE_CODES,
        *STATE_CODES.values(),
        *CAPITALS,
        *REGIONAL_STATES,
    )
)
_PLACE_WORDS: Final = 4  # a place's name has no more: "North Sydney Olympic Park"
_HOUSE_NUMBER: Final = re.compile(r"(?!19\d\d|20\d\d)[1-9]\d{1,3}")  # not the year in "In 2026"

# --- A line, word by word ------------------------------------------------------------------------

_AND: Final = re.compile(r"\s+and\s+", re.IGNORECASE)
_SPACE: Final = re.compile(r"\s*[-\u2013/]?\s*")
_AMPERSAND: Final = re.compile(r"\s*[&+]\s*")
_SENTENCE_END: Final = re.compile(r"[.!?\n\u2022]")

Joined = Literal["space", "and", "no"]


@dataclass(frozen=True)
class _Word:
    key: str  # without its case, and without its 's
    written: str  # the same, as it is written
    capital: bool
    starts: bool  # the first word of a sentence, so its capital says nothing
    joined: Joined  # how it stands beside the word before it


def _words(text: str) -> list[_Word]:
    """A text's words. "Smith and Sons" and "Smith & Sons" are the same words."""
    text = _AND.sub(" & ", text.replace(CURLY, "'"))
    found: list[_Word] = []
    end = 0
    for token in NAME_WORD.finditer(text):
        gap, written = text[end : token.start()], without_s(token.group(0))
        end = token.end()
        initial = bool(found) and len(found[-1].key) == 1 and gap.strip() == "."  # "A. Example"
        joined: Joined = "no"
        if initial or _SPACE.fullmatch(gap):
            joined = "space"
        elif _AMPERSAND.fullmatch(gap):
            joined = "and"
        found.append(
            _Word(
                key=written.casefold(),
                written=written,
                capital=any(letter.isupper() for letter in written),
                starts=not found or (not initial and _SENTENCE_END.search(gap) is not None),
                joined=joined if found else "no",
            )
        )
    return found


def written_as_names(texts: Iterable[str]) -> frozenset[str]:
    """The words that these texts write with a capital inside a sentence. Not in a sentence that is
    all in capitals: there it says nothing."""
    found: set[str] = set()
    for text in texts:
        for sentence in _SENTENCE_END.split(text):
            words = _words(sentence)
            if any(word.written.islower() for word in words):
                found.update(word.key for word in words if word.capital and not word.starts)
    return frozenset(found)


# --- Places --------------------------------------------------------------------------------------


def _places(words: Sequence[_Word], cities: frozenset[str]) -> frozenset[int]:
    """Which words belong to a place's name: a city, a street, "120 Collins"."""
    found: set[int] = set()
    for at, word in enumerate(words):
        name = word.key
        for size in range(1, _PLACE_WORDS + 1):
            if size > 1:
                if at + size > len(words) or words[at + size - 1].joined == "no":
                    break
                name = f"{name} {words[at + size - 1].key}"
            if name in PLACES or name in cities:
                found.update(range(at, at + size))
        before = words[at - 1] if at > 0 and word.joined == "space" else None
        if before is None or not (before.capital or before.key.isdigit()):
            continue
        if word.key in (_STREETS if word.capital else _SAID_LOWER):
            found.update((at - 1, at))
            if at > 1 and words[at - 1].joined == "space" and words[at - 2].key in _OF_A_STREET:
                found.add(at - 2)
        elif word.capital and _HOUSE_NUMBER.fullmatch(before.key):
            # And not how many: "12 Northwind offices".
            after = words[at + 1] if at + 1 < len(words) else None
            if after is None or not re.fullmatch(r"[a-z]{3,}s", after.written):
                found.add(at)
    return frozenset(found)


# --- The rule ------------------------------------------------------------------------------------

# "What we did for Chandler" and "Chandler's fitout": a company, and not somebody we met.
_OUR_WORK: Final = _set_of("built completed delivered designed did done finished fitout fitted")
_ITS_WORK: Final = _set_of("fit fitout project")
_TITLES: Final = _set_of("dr miss mr mrs ms prof")
_INSIDE_A_NAME: Final = _set_of("de for in la of on the van von")


@dataclass(frozen=True)
class _Line:
    """One line, and what in it is nobody's name."""

    words: Sequence[_Word]
    places: frozenset[int]
    client: Client
    own: tuple[frozenset[str], ...]  # the client's name and ours, as words
    people: tuple[frozenset[str], ...]  # by their whole names
    first_names: frozenset[str]

    @classmethod
    def of(cls, text: str, client: Client) -> "_Line":
        words = _words(text)
        people = [[word.key for word in _words(name)] for name in client.people]
        own = (f"{client.name} {_ENDINGS}", OUR_NAME)
        return cls(
            words,
            _places(words, client.named.cities),
            client,
            tuple(frozenset(word.key for word in _words(name)) for name in own),
            tuple(frozenset(name) for name in people if len(name) > 1),
            frozenset(name[0] for name in people if name),
        )

    def names(self, at: int, name: Sequence[_Word]) -> bool:
        """Whether the words from this place are that other company's name, or its first words."""
        count = 0
        while (
            count < len(name)
            and at + count < len(self.words)
            and self.words[at + count].key == name[count].key
            and (count == 0 or self.words[at + count].joined != "no")
        ):
            count += 1
        said = self.words[at : at + count]
        keys = frozenset(word.key for word in said)
        if not said or any(keys <= own for own in self.own) or self._is_a_place(at, count):
            return False
        whole = count == len(name)
        if count > 1:
            if any(keys <= person for person in self.people):
                return False
            as_written = [word.written for word in said] == [word.written for word in name]
            if whole and (as_written or not keys <= ORDINARY_WORDS):
                return True
            return self._is_written_as_a_name(at, count)
        if keys <= PLAIN_WITH_CAPITALS or self._is_a_person(at):
            return False
        if whole and said[0].written == name[0].written:
            return True
        return len(said[0].key) > 1 and self._is_written_as_a_name(at, count)

    def _is_a_place(self, at: int, count: int) -> bool:
        if all(n in self.places for n in range(at, at + count)):
            return True
        after = self.words[at + count] if at + count < len(self.words) else None
        return (
            count == 1
            and after is not None
            and after.joined == "space"
            and after.capital
            and after.key in _BUILDINGS
        )

    def _is_a_person(self, at: int) -> bool:
        """Whether this one word is somebody's first name, or the name after it or after a "Ms"."""
        before, after = self.words[max(0, at - 6) : at], self.words[at + 1 : at + 2]
        if before and self.words[at].joined == "space":
            beside = before[-1]
            if beside.key == "the":  # "the Chandler fitout"
                return False
            if beside.capital and beside.key in self.first_names | _TITLES:
                return True
        if self.words[at].key not in self.first_names or any(w.key in _ITS_WORK for w in after):
            return False
        # Somebody we met, unless the line says what we built for them.
        near = [word.key for word in before]
        return near[-1:] not in (["for"], ["at"]) or _OUR_WORK.isdisjoint(near)

    def _is_written_as_a_name(self, at: int, count: int) -> bool:
        said = self.words[at : at + count]
        if not (said[0].capital and said[-1].capital) or not all(
            word.capital or word.key.isdigit() or word.key in _INSIDE_A_NAME for word in said
        ):
            return False
        if all(word.key in PLAIN_WITH_CAPITALS for word in said):
            return False
        if said[0].starts and count == 1 and said[0].key not in self.client.written:
            return False  # its capital says nothing
        return self._ends_there(range(at - 1, -1, -1), 1) and self._ends_there(
            range(at + count, len(self.words)), 0
        )

    def _ends_there(self, places: range, joined_by: int) -> bool:
        """Whether no other name stands right beside it, going this way: "James Example" is
        somebody else than "James". Plain words and places may: "the Northwind Sydney office"."""
        for at in places:
            word = self.words[at]
            if self.words[at + joined_by].joined != "space" or not word.capital or word.starts:
                return True
            if (
                word.key not in PLAIN_WITH_CAPITALS
                and at not in self.places
                and not (word.written.isupper() and 1 < len(word.key) < 5)
            ):
                return False
        return True


def names_another_company(text: str, client: Client) -> bool:
    """Whether a line names a company of our copy that isn't the client (see the module text)."""
    line = _Line.of(text, client)
    return any(
        line.names(at, _words(name))
        for at, word in enumerate(line.words)
        for name, company_id in client.named.starting_with(word.key)
        if company_id != client.key
    )
