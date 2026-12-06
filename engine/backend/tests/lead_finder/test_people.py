"""PLAN-V34 T5-2 (choices 35 and 36): the people who run a move, and one list of people on Who to
call, with the fake Signal Hire, the fake Core Signal and the fake Claude.

- the search asks Signal Hire for office, facilities, workplace and HR managers, once a company,
  from the free daily quota (no credit), only where the senior search runs;
- the list has one row a person, across Core Signal, Signal Hire and the public pages;
- Talk to first is the top row, in the website's `firstPerson` order;
- no row holds an email or a phone.
"""

from datetime import date

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.fields import DecisionMaker
from apps.lead_finder.headcount import (
    MAX_MOVERS,
    MOVE_TITLES,
    MOVERS_PROBLEM,
    SignalHirePerson,
    find_movers,
    resolve,
)
from apps.lead_finder.people import name_key, people_rows, person_key
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from core.config import get_settings
from core.coresignal.record import CompanyLeader
from core.signalhire.client import PersonOnFile, SignalHireError
from tests.core.coresignal_fake import (
    GROWING,
    FakeCoreSignal,
    growing_answer,
    rules_with_coresignal,
)
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import (
    ACME_INFO,
    ACME_SOFTWARE,
    SITE,
    FakeClaude,
    FakeSignalHire,
    make_facts,
    rules_with_signalhire,
)

db = pytest.mark.integration
RULES = rules_with_coresignal(rules_with_signalhire(load_rules()))  # both on
MOVERS = (
    PersonOnFile("sh-8", "Jamie Example", "Office Manager", date(2024, 2, 1)),
    PersonOnFile("sh-9", "Casey Sample", "HR Manager"),
)


def page(name: str, role: str) -> DecisionMaker:
    return DecisionMaker(name=name, role=role, source_url=SITE, source_date=None)


def signalhire(uid: str, name: str, title: str) -> SignalHirePerson:
    return SignalHirePerson(name=name, title=title, signalhire_id=uid)


def leader(name: str, title: str, person: int, since: date | None = None) -> CompanyLeader:
    return CompanyLeader(name=name, title=title, since=since, coresignal_id=person)


# --- The list (pure code) ------------------------------------------------------------------------


def test_one_row_a_person_across_the_three_sources() -> None:
    rows = people_rows(
        decision_makers=[page("Jo Sample", "Chief Operating Officer")],
        signalhire_people=[signalhire("sh-1", "jo  sample.", "COO")],
        signalhire_movers=[signalhire("sh-8", "Jamie Example", "Office Manager")],
        leaders=[leader("JO SAMPLE", "Chief Operating Officer", 77, date(2026, 9, 14))],
        pages_first=False,
        website="northwind.com.au",
    )

    assert [(row.name, row.sources) for row in rows] == [
        ("jo  sample.", ["signalhire", "page", "coresignal"]),
        ("Jamie Example", ["signalhire"]),
    ]
    jo = rows[0]
    assert (jo.title, jo.since, jo.url) == ("COO", date(2026, 9, 14), SITE)
    assert jo.email_lookup and jo.phone_lookup and not jo.runs_moves
    assert rows[1].runs_moves
    assert name_key("Jo  Sample.") == name_key("jo sample") == "jo sample"
    assert jo.key == person_key("Jo Sample") and "sample" not in jo.key


@pytest.mark.parametrize(
    ("pages_first", "top"),
    [(True, "Robin Sample"), (False, "Pat Example")],
)
def test_talk_to_first_is_the_top_row_in_first_persons_order(pages_first: bool, top: str) -> None:
    """As the website's firstPerson: the pages first only when the card's decision_makers
    source says claude, else Signal Hire's first; then the other, Core Signal's, the movers."""
    rows = people_rows(
        decision_makers=[page("Robin Sample", "Chief Executive Officer")],
        signalhire_people=[signalhire("sh-1", "Pat Example", "Chief Financial Officer")],
        signalhire_movers=[signalhire("sh-8", "Jamie Example", "Office Manager")],
        leaders=[leader("Lee Leader", "Chief Operating Officer", 92)],
        pages_first=pages_first,
        website=None,
    )
    assert rows[0].name == top
    assert [row.name for row in rows[2:]] == ["Lee Leader", "Jamie Example"]
    # Without the company's website, only Core Signal's own people can be looked up by email
    assert [row.email_lookup for row in rows[2:]] == [True, False]


# --- The search for the people who run a move ----------------------------------------------------


async def test_the_movers_search_asks_for_office_facilities_workplace_and_hr_managers() -> None:
    fake = FakeSignalHire([ACME_SOFTWARE], info=ACME_INFO, movers=MOVERS)
    resolved = await resolve(fake, "Acme Software", "acme.com.au")
    before = list(fake.calls)

    movers, problems = await find_movers(
        fake,
        company="Acme Software",
        website="acme.com.au",
        city="Melbourne",
        rules=RULES,
        resolved=resolved,
    )

    for words in ('"Office Manager"', "Facilities", "Workplace", "HR", "Human Resources"):
        assert words in MOVE_TITLES, words
    # One search from the daily quota, and nothing else: the name check was the senior one's
    assert fake.calls[len(before) :] == [f"movers:Acme Software|Melbourne, Australia|{MAX_MOVERS}"]
    assert [(p.name, p.title, p.since) for p in movers] == [
        ("Jamie Example", "Office Manager", date(2024, 2, 1)),
        ("Casey Sample", "HR Manager", None),
    ]
    assert problems == []


async def test_a_failed_movers_search_is_a_line_and_never_raises() -> None:
    fake = FakeSignalHire(
        [ACME_SOFTWARE], failures={"movers": SignalHireError("Signal Hire is busy", "Try later.")}
    )
    movers, problems = await find_movers(
        fake, company="Acme Software", website=None, city="Melbourne", rules=RULES
    )
    assert movers == []
    assert problems == [f"{MOVERS_PROBLEM}: Signal Hire is busy. Try later."]


# --- On the card ----------------------------------------------------------------------------------


@db
async def test_the_card_has_one_list_with_talk_to_first_on_top(session: AsyncSession) -> None:
    claude = FakeClaude(
        facts=make_facts(
            decision_makers=[
                page("Robin Sample", "Chief Executive Officer"),
                page("Pat Example", "CFO"),
            ]
        )
    )
    shire = FakeSignalHire([ACME_SOFTWARE], info=ACME_INFO, people=105, movers=MOVERS)
    acme = growing_answer("Acme Software", "acme.com.au", newest=(2026, 11), counts=GROWING)
    acme["key_executives"] = [
        {
            "member_id": 90,
            "member_full_name": "Pat Example",
            "member_position_title": "Chief Financial Officer",
            "member_position_start_date": "2021-07-01",
        },
        {"member_id": 91, "member_full_name": "Robin Sample", "member_position_title": "CEO"},
        {"member_id": 92, "member_full_name": "Lee Leader", "member_position_title": "COO"},
    ]
    core = FakeCoreSignal(answers={"acme.com.au": acme}, job_ids=[])
    card = await research_company(
        session,
        FakeEmbedder(),
        claude,
        RULES,
        get_settings(),
        ResearchRequest(company="Acme Software", city="Melbourne"),
        signalhire=shire,
        coresignal=core,
    )

    rows = card.people
    assert [(row.name, row.sources) for row in rows] == [
        ("Pat Example", ["signalhire", "page", "coresignal"]),
        ("Sam Sample", ["signalhire"]),
        ("Robin Sample", ["page", "coresignal"]),
        ("Lee Leader", ["coresignal"]),
        ("Jamie Example", ["signalhire"]),
        ("Casey Sample", ["signalhire"]),
    ]
    names = [name_key(row.name) for row in rows]
    assert len(names) == len(set(names))  # one row a person
    # Talk to first is the website's firstPerson: Signal Hire's first, as the card's source says
    assert ("decision_makers", "signalhire") in [(e.fact, e.used) for e in card.fact_sources]
    assert rows[0].name == card.signalhire_people[0].name == "Pat Example"
    assert rows[0].since == date(2021, 7, 1)  # from Core Signal: Signal Hire's profile hadn't one
    assert [row.runs_moves for row in rows] == [False, False, False, False, True, True]
    assert [row.phone_lookup for row in rows] == [True, True, False, False, True, True]
    # The movers: one search from the daily quota, and no credit (the one company read is the
    # details' own, as before)
    assert [call for call in shire.calls if call.startswith("movers:")] == [
        f"movers:Acme Software|Melbourne, Australia|{MAX_MOVERS}"
    ]
    assert [call for call in shire.calls if call.startswith("info:")] == ["info:7"]
    text = str([row.model_dump(mode="json") for row in rows])
    assert "@" not in text and "0400" not in text  # never an email or a phone
