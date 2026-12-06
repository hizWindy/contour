"""The answer form: Claude must fill every fact, and an older saved card still opens."""

from typing import Any

import pytest

from apps.lead_finder.fields import (
    COMPANY_FORMS,
    EM_DASH,
    EN_DASH,
    MAX_WHO_CHARS,
    MORE_TO_SHOW,
    NEWER_FACTS,
    NEWER_LISTS,
    NEWER_TEXTS,
    CompanyFacts,
    ExpectedMove,
)
from apps.lead_finder.prompts import extract_prompt
from apps.lead_finder.rules import load_rules
from tests.lead_finder.samples import make_facts

NEWER = (*NEWER_FACTS, *NEWER_LISTS, *NEWER_TEXTS)


def test_the_form_asks_claude_for_every_fact() -> None:
    """Claude fills the facts in two forms (PLAN-V20), and every fact is required in them: no
    defaults in the forms Claude sees. The card's own schema may leave one out of `required` for
    the website's types only (open_roles, PLAN-V29 T2-2; who_they_are, PLAN-V32 T3-2; and
    PLAN-V34 T6-1's facts for the card)."""
    required = {name for form in COMPANY_FORMS for name in form.model_json_schema()["required"]}
    assert set(NEWER) <= required
    assert required == set(CompanyFacts.model_fields)
    card_required = CompanyFacts.model_json_schema(mode="serialization")["required"]
    assert {"open_roles", "who_they_are", *MORE_TO_SHOW}.isdisjoint(card_required)


@pytest.mark.parametrize("name", NEWER_FACTS)
def test_a_card_saved_before_a_fact_existed_reads_it_as_unknown(name: str) -> None:
    old: dict[str, Any] = make_facts().model_dump(mode="json")
    del old[name]
    fact = getattr(CompanyFacts.model_validate(old), name)
    assert (fact.value, fact.source_url, fact.source_date, fact.label) == (None, None, None, None)


def test_talking_points_and_firm_names_are_cut_after_parsing() -> None:
    long_text = "word " * 100
    facts = make_facts(
        talking_points=[long_text, "b", "c", "d"], fitout_contractors=["A", " ", *"BCDEF"]
    )
    cut = CompanyFacts.model_validate(facts.model_dump(mode="json"))
    assert len(cut.talking_points) == 3
    assert all(len(point) <= 200 for point in cut.talking_points)
    assert cut.fitout_contractors == ["A", "B", "C", "D", "E"]  # the blank one is dropped


def test_a_card_with_none_of_the_newer_facts_still_opens() -> None:
    old: dict[str, Any] = make_facts().model_dump(mode="json")
    for name in NEWER:
        del old[name]
    facts = CompanyFacts.model_validate(old)
    assert facts.name == "Acme Software"
    assert all(getattr(facts, name) is not None for name in NEWER_LISTS)


def test_decision_makers_keep_a_name_and_title_only_and_at_most_three() -> None:
    def person(name: str, role: str = "Chief Financial Officer") -> dict[str, Any]:
        return {
            "name": name,
            "role": role,
            "source_url": "https://acme.com.au/team",
            "source_date": None,
        }

    data: dict[str, Any] = make_facts().model_dump(mode="json")
    data["decision_makers"] = [
        person("  Jane   Citizen "),
        person("jane citizen", "Chief Executive Officer"),  # the same person twice
        person("jane@acme.com.au"),  # an email address, not a name
        person("Sam Example", "COO, 0412 345 678"),  # a phone number in the title
        person("Agent 47"),  # a name with digits is not a name
        person("", "CEO"),
        person("Lee Person", "Head of Property"),
        person("Kim Person", "Chief Operating Officer"),
        person("Ash Person", "Chief Executive Officer"),
    ]
    people = CompanyFacts.model_validate(data).decision_makers
    assert [(p.name, p.role) for p in people] == [
        ("Jane Citizen", "Chief Financial Officer"),
        ("Lee Person", "Head of Property"),
        ("Kim Person", "Chief Operating Officer"),
    ]


def test_a_card_saved_before_decision_makers_existed_has_none() -> None:
    old: dict[str, Any] = make_facts().model_dump(mode="json")
    del old["decision_makers"]
    assert CompanyFacts.model_validate(old).decision_makers == []


# --- Who they are (PLAN-V32 T3-2) -----------------------------------------------------------


def test_who_they_are_keeps_up_to_three_short_plain_lines() -> None:
    """What the Research report shows. An em dash becomes a comma and an en dash a hyphen, spaces
    are tidied, every email address and phone number is blanked (one written with dashes too),
    a point shows once, and each is cut to 160 characters, at most three."""
    phone = f"03{EN_DASH}9123{EN_DASH}4567"  # a phone number written with en dashes
    data: dict[str, Any] = make_facts().model_dump(mode="json")
    data["who_they_are"] = [
        f"  Northwind   moves freight {EM_DASH} by road and rail ",
        "NORTHWIND moves freight, by road and rail",  # the same point again
        f" {EM_DASH} ",
        f"Head office in Melbourne {EN_DASH} call {phone} or jo@northwind.example",
        "Founded in 1998. " + "Owned by Sample Capital, a private equity firm. " * 5,
        "A fourth point is one too many.",
    ]
    points = CompanyFacts.model_validate(data).who_they_are

    assert points[:2] == [
        "Northwind moves freight, by road and rail",
        "Head office in Melbourne - call [number left out] or [email left out]",
    ]
    assert len(points) == 3
    assert points[2].startswith("Founded in 1998. Owned by Sample Capital")  # a year stays
    assert len(points[2]) <= MAX_WHO_CHARS and points[2].endswith("...")
    assert not any(EM_DASH in point for point in points)
    again = CompanyFacts.model_validate({**data, "who_they_are": points}).who_they_are
    assert again == points  # a saved card reads the same


def test_a_year_range_in_who_they_are_is_blanked_like_a_phone_number() -> None:
    """The project's own blanking reads 8 digits joined by a dash as a phone number. A dash
    between digits becomes a hyphen before the blanking, so a number written with dashes is
    caught: keeping phone numbers out comes first, and a rare year range is the price."""
    data: dict[str, Any] = make_facts().model_dump(mode="json")
    data["who_they_are"] = [f"Run by its founders from 1998{EM_DASH}2004"]
    assert CompanyFacts.model_validate(data).who_they_are == [
        "Run by its founders from [number left out]"
    ]


def test_a_card_saved_before_who_they_are_has_no_points() -> None:
    old: dict[str, Any] = make_facts().model_dump(mode="json")
    del old["who_they_are"]
    assert CompanyFacts.model_validate(old).who_they_are == []


def test_the_extract_prompt_asks_for_who_they_are_in_plain_words() -> None:
    """Three kinds of point, only what a note says, and no names, emails or phone numbers. The
    instructions themselves have no em dash."""
    text = extract_prompt(load_rules()).text
    line = next(each for each in text.splitlines() if each.startswith("- who_they_are: "))
    for words in (
        "up to 3 short points",
        "what it does",
        "where its offices are",
        "when it was founded, who owns it or its biggest customers",
        "Only what a note says",
        "No people's names, emails or phone numbers",
        "An empty list if no note says",
    ):
        assert words in line
    assert EM_DASH not in text


def test_the_moves_evidence_never_keeps_an_email_or_a_phone_number() -> None:
    """The project's own blanking (`without_contact_details`), as for the Assistant's findings.
    Dates, street numbers and floors stay (the Part 1 check)."""
    told = (
        "signed a lease at Level 12, 120 Sample Street from 2026-10-14, "
        "call jo@northwind.example or 03 9123 4567"
    )
    move = ExpectedMove(
        value="2027",
        source_url="https://news.example.com/northwind",
        source_date=None,
        label="confirmed",
        stage="committed",
        evidence=told,
    )
    assert move.evidence == (
        "signed a lease at Level 12, 120 Sample Street from 2026-10-14, "
        "call [email left out] or [number left out]"
    )
    saved = make_facts(expected_move=move).model_dump(mode="json")
    saved["expected_move"]["evidence"] = "moving soon: +61 412 345 678"
    assert CompanyFacts.model_validate(saved).expected_move.evidence == (
        "moving soon: [number left out]"
    )
