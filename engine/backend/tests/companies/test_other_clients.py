"""PLAN-V41 T3-9: another client's name in a line that a client reads (`other_clients.py`). Pure
code: no database, no Claude. 60 made-up companies. Each way to say one of them goes, and a line
that only looks like it stays."""

import time

import pytest

from apps.companies.named_companies import CompanyNames
from apps.companies.not_for_clients import not_for_them
from apps.companies.other_clients import Client, names_another_company, written_as_names
from tests.companies.test_thank_you import FINE

CLIENT = "Northwind Pty Ltd"
# Each company as HubSpot has it, and how people say it. None: they say it whole.
COMPANIES: dict[str, str | None] = {
    # A longer name, cut short
    "Sample Health Partners": "Sample Health",
    "Quenlo Sample Freight Pty Ltd": "Quenlo",
    "Zelvara Example Bank": "Zelvara",
    "Tibrook Sample Energy Holdings Pty Ltd": "Tibrook Sample",
    "Morvath Example Legal": "Morvath",
    "Halvex Sample Mining Services": "Halvex Sample Mining",
    "OSTREL EXAMPLE MEDIA PTY LTD": "Ostrel",
    "Pellimar-Sample Foods": "Pellimar",
    "Vandrosk & Example Engineers": "Vandrosk",
    "The Brimlow Sample Foundation": "Brimlow",
    "O'Example Sample Transport": "O'Example",
    "4D Sample Medical": "4D",
    "Margo's Example Travel": "Margo's",
    "Institute of Example Studies": "Institute of Example",
    "QXS Example Technologies": "QXS",
    # A whole name
    "Sample Labs Pty Ltd": None,
    "Sample Logistics Group Pty Ltd": None,
    "Northwind Traders": None,
    "Example & Sons Pty Ltd": None,
    "Exampleton Residences": None,
    "A. Example Corporation": None,
    "Sample Foods Australia": None,
    "Example Winery": None,
    "Samplebrook College": None,
    "Example Messenger Service": None,
    "Sample Power & Light": None,
    "Exampleville Shire Council": None,
    "Sampleford Airlines": None,
    "Example Toys": None,
    "Sample Ski House": None,
    # One word
    "Samplex Pty Ltd": None,
    "Exemplor": None,
    "ZORBLAT PTY LTD": None,
    # Called after people
    "James Sample & Co": None,
    "Priya Example Architects": None,
    "Sam Sample Constructions": None,
    "Chandler Example Partners": None,
    # Called after places
    "Richmond Sample Clinic": None,
    "Docklands Example Studio": None,
    "Collins Street Sample Bakery": None,
    "Collins Example Foods": None,
    "Perth Sample Freight": None,
    "Sydney Harbour Sample Tours": None,
    "Gold Coast Example Tours": None,
    "Victoria Sample Partners": None,
    "King Example Lawyers": None,
    # Called by plain words
    "Green Star Sample Cleaning": None,
    "Access Sample Group": None,
    "Security Example Services": None,
    "Teams Example Pty Ltd": None,
    "March Sample Partners": None,
    "Friday Example Drinks": None,
    "Kitchen Sample Co": None,
    "Boardroom Example Tables": None,
    "First Example Bank": None,
    "Level Ten Example": None,
    # Nothing but plain words
    "Open Plan Pty Ltd": None,
    "Smart Office Pty Ltd": None,
    "Interior Design Pty Ltd": None,
    "Office Furniture Australia": None,
}
ONLY_PLAIN_WORDS = ("Open Plan", "Smart Office", "Interior Design", "Office Furniture")
CITIES = ("Richmond", "Docklands", "Surry Hills", "Melbourne", None, " North  Sydney ", "")
NAMED = CompanyNames.of(
    [("101", CLIENT), *((str(n), name) for n, name in enumerate(COMPANIES, start=500))], CITIES
)
MET = frozenset(
    {"Priya Sample", "James Sample", "Jo Example", "Sam", "Mark", "Chandler", "Mia Quenlo"}
)


def client(name: str = CLIENT, key: str = "101", *notes: str) -> Client:
    return Client(key, name, NAMED, people=MET, written=written_as_names(notes))


def whole(name: str) -> str:
    """The name as people write it, without its legal ending."""
    for ending in (" Pty Ltd", " PTY LTD", " Holdings", " Group", " Australia", " & Co", " Co"):
        name = name.removesuffix(ending)
    return name


def test_there_are_sixty_companies() -> None:
    assert len(COMPANIES) == 60


@pytest.mark.parametrize("name", COMPANIES)
@pytest.mark.parametrize(
    "line",
    [
        "We'll show you the {} fitout",
        "You'd like what we did for {}",
        "{} has the same front desk",
        "You liked {}'s kitchen",
        "We'll bring photos of our Sydney and {} projects",
    ],
)
def test_a_whole_name_as_hubspot_has_it_goes(name: str, line: str) -> None:
    if (said := whole(name)) in ("James Sample", "Priya Example"):
        said = name  # without its ending, it's a person of the meeting
    assert names_another_company(line.format(said), client())
    assert names_another_company(line.format(name), client())


@pytest.mark.parametrize("name", COMPANIES)
def test_a_whole_name_goes_in_any_case(name: str) -> None:
    said = whole(name) if name != "James Sample & Co" else name
    if " " not in said or said in ONLY_PLAIN_WORDS:
        return  # the limits, below
    for line in (
        f"We'll show you the {said.lower()} fitout",
        f"We'll show you the {said.upper()} fitout",
        f"{said.capitalize()} has the same front desk",
    ):
        assert names_another_company(line, client()), line


@pytest.mark.parametrize("said", [said for said in COMPANIES.values() if said is not None])
@pytest.mark.parametrize(
    "line",
    [
        "We'll show you the {} fitout",
        "You'd like to see the {} rooms we built",
        "You'd like the desk we did for {}",
        "You liked {}'s kitchen",
        "We'll show you the {} Sydney office",
        "We'll show you the new {} Level 3 plan",
        "You asked about {}, and we'll send photos",
    ],
)
def test_the_first_words_of_a_name_go(said: str, line: str) -> None:
    assert names_another_company(line.format(said).replace("'s's", "'s"), client())


@pytest.mark.parametrize("said", [said for said in COMPANIES.values() if said and " " in said])
def test_two_words_of_a_name_go_at_the_start_of_a_sentence(said: str) -> None:
    """The second word's capital says that it is a name."""
    assert names_another_company(f"{said} has the same front desk", client())


@pytest.mark.parametrize(
    "line",
    [
        "We'll show you the ZORBLAT fitout",
        "We'll show you the Zorblat fitout",  # HubSpot has it in capitals
        "We'll show you the SAMPLEX fitout",
        "You'd like the desk we did for Example and Sons",
        "We'll show you the Chandler fitout",  # somebody's first name too
        "You'd like what we did for Chandler",
        "You liked Chandler's fitout",
        "We'll show you the Quenlo fitout",  # a surname too: Mia Quenlo
        "We'll show you what we built at James Sample & Co",
        "We'll take you through 12 Quenlo offices",
        "You'd like the desk that Smart Office has",
        "In 2026 Quenlo had the same plan",
        "On Monday Quenlo opens its new floor",
        "We'll mark Quenlo on the plan",  # not somebody called Mark Quenlo
    ],
)
def test_more_ways_to_say_one(line: str) -> None:
    assert names_another_company(line, client())


NO_COMPANY = (
    # The client's own name, or a part of it
    "Northwind moves in May",
    "We'll walk level 3 with the Northwind team",
    "We'll meet at Northwind Sydney",
    "We'll send Northwind Group the plan",
    "Contour joins the walk through",
    # People
    "James Sample joins the next meeting",
    "We'll send James Sample the floor plan",
    "We'll send James the floor plan",
    "Priya will show us the kitchen",
    "We'll meet Sam and Jo at the lift",
    "Jo Example from your landlord will join",
    "We'll ring Jo Example on Monday",
    "We'll meet Chandler on site",
    "We'll prepare two options for Chandler",
    "Mia Quenlo will join us",
    "We'll call Ms Quenlo about the keys",
    "We'll send James Harbourne the plan",  # nobody we know, and no company
    # Places
    "You're at 120 Collins Street",
    "You'd like to stay near Collins Street",
    "You'd like to stay near Collins street",
    "We'll meet at 101 Collins",
    "You're leaving 120 Collins in June",
    "You're at 90 King William Street",
    "You'd like to stay on King Street",
    "You'd like to stay in Richmond",
    "You're looking at Docklands and Surry Hills",
    "We'll share the Perth office plan",
    "You're leaving the Gold Coast office",
    "Victoria is where you'll grow",
    "You'd like a room called Sydney Harbour",
    "You're looking at two floors in Collins Tower",
    # Plain words, days and months
    "You want a Green Star rating",
    "You'd like an open plan floor",
    "Open plan suits your team",
    "Access is from the back lane",
    "Security opens at 7",
    "We'll ask your Security and Facilities teams",
    "Level Ten is free from March",
    "We'll start in March",
    "We'll call you on Friday",
    "You'd like new office furniture",
    "You'd like a smart office",
    "Our interior design team starts on Monday",
    "We'll book the Boardroom for the workshop",
    "We'll set up a Teams call",
    "Kitchen joinery comes first",
    "First we'll measure level 3",
    "You'd like to see example layouts",
    "We'll bring a sample of the carpet",
)


@pytest.mark.parametrize("line", [*NO_COMPANY, *FINE])
def test_a_line_that_only_looks_like_one_stays(line: str) -> None:
    assert not names_another_company(line, client())
    assert not_for_them(line, client()) is None


def test_another_company_that_shares_the_clients_first_word() -> None:
    """ "Northwind Traders" is somebody else, and "Northwind" is the client."""
    assert names_another_company("We'll show you the northwind traders fitout", client())
    assert not names_another_company("We'll show you the Northwind plan", client())
    other = client("Sample Logistics", "900")
    assert names_another_company("We'll show you the Northwind plan", other)
    assert not names_another_company("We'll show you the Sample plan", other)


def test_one_word_at_the_start_of_a_sentence_needs_the_notes() -> None:
    """Its capital says nothing there. When a note writes it as a name, it is one."""
    line = "Quenlo has the same front desk"
    assert not names_another_company(line, client())
    noted = client(CLIENT, "101", "They liked what we did for Quenlo. A good talk.")
    assert names_another_company(line, noted)
    shouted = client(CLIENT, "101", "THEY LIKED QUENLO.")  # every word has a capital there
    assert not names_another_company(line, shouted)


@pytest.mark.parametrize(
    "line",
    [
        "We'll show you the samplex fitout",  # one word, in lower case
        "You'd like the sample health rooms",  # the first words, in lower case
        "You liked what Chandler has",  # somebody's first name
        "You liked what Access has",  # a plain word
    ],
)
def test_the_limits(line: str) -> None:
    """What code doesn't see, as the module says: the person who sends the email reads it."""
    assert not names_another_company(line, client())


def test_every_company_of_a_full_copy_is_looked_through_fast() -> None:
    """HubSpot has about 14,000 companies, and an answer has 11 lines at most."""
    many = [(str(n), f"Made{n % 7000} Sample {n} Pty Ltd") for n in range(14_000)]
    whose = Client("1", "Northwind", CompanyNames.of(many), people=MET)
    names_another_company("We'll show you the Made12 fitout", whose)  # the list is made once
    began = time.perf_counter()
    for _ in range(11):
        assert names_another_company("We'll show you the Made12 fitout", whose)
        assert not names_another_company("We'll send you two floor layouts by Friday", whose)
    assert time.perf_counter() - began < 1
