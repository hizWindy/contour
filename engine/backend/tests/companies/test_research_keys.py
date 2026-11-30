"""PLAN-V29 T3-1, choice 16: a company's key is its HubSpot id when known, else its website's
domain, else its name and city. Pure code (`apps/companies/research/keys.py`); the database side
of the rule is in test_research_reports.py. A company the research found is the one asked about
only by its name as HubSpot matching cleans it (`same_name`, PLAN-V29 T3-5).

Made-up names only (Northwind, Southwind Logistics, Sample Logistics Pty Ltd, Jo Sample Trading).
"""

import pytest

from apps.companies.research.keys import (
    NAMELESS,
    Company,
    city_key,
    company_key,
    domain_of,
    hubspot_id_of,
    name_key,
    same_name,
)
from apps.companies.research.models import KEY_CHARS


def test_the_hubspot_id_wins_then_the_domain_then_the_name_and_city() -> None:
    full = Company.of(
        "Northwind Pty Ltd", city="Melbourne", website="northwind.com.au", hubspot_id="301"
    )
    assert full.key == "hubspot:301"
    no_hubspot = Company.of("Northwind Pty Ltd", city="Melbourne", website="northwind.com.au")
    assert no_hubspot.key == "domain:northwind.com.au"
    by_name = Company.of("Northwind Pty Ltd", city="Melbourne")
    assert by_name.key == "name:northwind|melbourne"
    assert company_key(by_name) == by_name.key


def test_one_company_written_two_ways_has_one_key() -> None:
    typed = Company.of("  NORTHWIND  pty. ltd. ", city=" melbourne ")
    tidy = Company.of("Northwind", city="Melbourne")
    assert typed.key == tidy.key == "name:northwind|melbourne"
    assert Company.of(
        "Sample Logistics", website="https://www.Sample-Logistics.com.au/about"
    ).key == ("domain:sample-logistics.com.au")


def test_no_city_is_its_own_part_of_the_key() -> None:
    assert Company.of("Jo Sample Trading").key == "name:jo sample trading|"
    assert Company.of("Jo Sample Trading", city="Perth").key == "name:jo sample trading|perth"


@pytest.mark.parametrize(
    ("value", "kept"),
    [("301", "301"), (" 301 ", "301"), ("lead:301", None), ("30a", None), ("", None), (None, None)],
)
def test_only_digits_are_a_hubspot_id(value: str | None, kept: str | None) -> None:
    assert hubspot_id_of(value) == kept


def test_the_parts_are_cleaned_and_never_empty() -> None:
    assert name_key("Pty Ltd") == "pty ltd"  # cleans to nothing: its own words, in lower case
    assert name_key("   ") == NAMELESS
    assert city_key(None) == ""
    assert city_key("  Gold   Coast ") == "gold coast"
    assert domain_of(None) is None
    assert domain_of("") is None
    assert domain_of("HTTPS://WWW.Northwind.com.au/careers?x=1") == "northwind.com.au"
    long_name = "Northwind " * 80
    key = Company.of(long_name, city="Melbourne").key
    assert key.startswith("name:northwind") and len(key) <= KEY_CHARS


@pytest.mark.parametrize(
    ("asked", "found"),
    [
        ("Northwind", "Northwind Pty Ltd"),
        ("north wind", "NORTHWIND PTY. LTD."),
        ("Northwind Group", "Northwind"),
        ("Sample Logistics Pty Ltd", "sample logistics"),
    ],
)
def test_the_same_company_by_its_cleaned_name(asked: str, found: str) -> None:
    assert same_name(asked, found) and same_name(found, asked)


@pytest.mark.parametrize(
    "found", ["Southwind Logistics", "Northwind Freight Sample Logistics", "", None]
)
def test_another_company_or_no_name_is_not_the_one_asked_about(found: str | None) -> None:
    assert not same_name("Northwind", found)
