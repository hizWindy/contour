"""Who to call on the report page (PLAN-V32 T3-3, choice 27), the pure part (`research/panel.py`):
who comes first, and how a name is matched among a company's HubSpot contacts. No database.

- the leaders first, then the job titles no leader holds ("CFO" is the Chief Financial
  Officer's), at most 3;
- the same full name as whole words, in any case, is one contact; two contacts are two, with no
  link; a one-word contact name never counts; a job title is "no name";
- the link and the last call go only with a sure match.

Made-up names only (Northwind; Dana Reid, Priya Nair, Jo Sample, Tom Hale).
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from apps.companies.research.panel import (
    Candidate,
    candidates,
    entry,
    marked,
    matched,
    same_title,
)
from apps.companies.research.store import Contact, LastCall
from core.company_leads import CompanyReport

PAGE = "https://www.northwind.example/about"
CALLED = datetime(2026, 11, 3, 2, tzinfo=UTC)


def report(people: list[tuple[str, str]], roles: list[str]) -> CompanyReport:
    body: dict[str, Any] = {
        "lead_id": uuid.uuid4(),
        "company": "Northwind",
        "result": "pass",
        "result_label": "Pass",
        "score": 70,
        "summary": "Northwind is hiring.",
        "researched_at": CALLED,
        "people": [{"name": name, "title": title, "source_url": PAGE} for name, title in people],
        "contact_roles": roles,
    }
    return CompanyReport.model_validate(body)


def test_the_leaders_come_first_then_the_job_titles_no_leader_holds() -> None:
    found = candidates(
        report(
            [("Dana Reid", "Chief Financial Officer")],
            ["CFO", "head of  property", "Head of Property", "Workplace Manager", "Office Manager"],
        )
    )
    assert found == [
        Candidate("Dana Reid", "Chief Financial Officer", PAGE),
        Candidate(None, "head of  property", None),  # the same title again is left out
        Candidate(None, "Workplace Manager", None),
    ]  # CFO is Dana's; at most 3
    three = report([("Dana Reid", "CEO"), ("Priya Nair", "CFO"), ("Jo Sample", "COO")], ["HR"])
    assert [person.name for person in candidates(three)] == ["Dana Reid", "Priya Nair", "Jo Sample"]
    assert candidates(report([], [])) == []


def test_a_job_title_and_its_initials_are_the_same_title_but_two_heads_are_not() -> None:
    assert same_title("CFO", "Chief Financial Officer")
    assert same_title("Chief Executive Officer", "ceo")
    assert same_title("Head of People & Culture", "head of people and culture")
    assert not same_title("Head of Property", "Head of People")  # both HP: never by initials
    assert not same_title("Director", "Managing Director")
    assert not same_title("", "CFO")


def contact(contact_id: str, name: str) -> Contact:
    return Contact(contact_id, name, f"https://app.hubspot.com/contacts/1/contact/{contact_id}")


def test_the_same_full_name_is_in_hubspot_with_the_last_call_and_two_give_no_link() -> None:
    contacts = [
        contact("c1", "Dana Reid"),
        contact("c2", "Priya Nair"),
        contact("c3", "PRIYA  NAIR"),  # the same name: a second contact
        contact("c4", "Jo"),  # one word: never counts
        contact("c5", "Dana Reidy"),  # not the same name as whole words
    ]
    wanted = [
        Candidate("Dana Reid", "Chief Executive Officer", PAGE),
        Candidate("Priya Nair", "Chief Financial Officer", PAGE),
        Candidate("Jo Sample", "Head of People", PAGE),
        Candidate(None, "Head of Property", None),
    ]
    pairs = matched(wanted, contacts)
    calls = {"c1": LastCall(CALLED, "No answer"), "c2": LastCall(CALLED, "Connected")}
    dana, priya, jo, title = marked(pairs, calls)

    assert (dana.hubspot_mark, dana.hubspot_matches, dana.hubspot_url) == (
        "in_hubspot",
        1,
        "https://app.hubspot.com/contacts/1/contact/c1",
    )
    assert (dana.last_call_at, dana.last_call_outcome) == (CALLED, "No answer")
    assert (dana.name, dana.title, dana.source_url) == (
        "Dana Reid",
        "Chief Executive Officer",
        PAGE,
    )
    assert (priya.hubspot_mark, priya.hubspot_matches, priya.hubspot_url) == (
        "two_or_more",
        2,
        None,
    )
    assert (priya.last_call_at, priya.last_call_outcome) == (None, None)  # no link, no call
    assert (jo.hubspot_mark, jo.hubspot_matches, jo.hubspot_url) == ("not_in_hubspot", 0, None)
    assert (title.name, title.hubspot_mark, title.source_url) == (None, "no_name", None)


def test_no_contacts_means_not_in_hubspot_and_no_mark_means_nothing_from_hubspot() -> None:
    (alone,) = marked(matched([Candidate("Dana Reid", "CEO", PAGE)], []), {})
    assert (alone.hubspot_mark, alone.hubspot_matches) == ("not_in_hubspot", 0)
    hidden = entry(Candidate("Dana Reid", "CEO", PAGE), None, [contact("c1", "Dana Reid")])
    assert (hidden.hubspot_mark, hidden.hubspot_matches, hidden.hubspot_url) == (None, 0, None)
    assert (hidden.name, hidden.title) == ("Dana Reid", "CEO")
