"""PLAN-V41 T3-9: which companies and people of our HubSpot copy some words name (`known_names.py`).

- **The caller's own names,** like the company a note is about, come first. Each has its label also
  when the words don't hold it, and the same company in our copy has that label too.
- **The read leaves nobody out:** the few names PostgreSQL picks give the same answer as looking at
  every name of the copy.
- **One read for a request,** however many notes it has: our copy has about 14,000 companies.

How each helper uses it is in that helper's own tests. Every company and person here is made up.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from apps.companies.known_names import NO_NAMES, NameCandidates, candidates_for, names_in
from core.hubspot.models import HubSpotCompany, HubSpotContact

# The review's case: a note about one client names another, and a person there. Each helper that
# reads notes has a test with it.
JOINS = "Priya Example from Northwind Traders will join."


def another_client() -> list[object]:
    """Northwind Traders and its Priya Example, as our copy of HubSpot has them."""
    return [
        HubSpotCompany(hubspot_id="990", name="Northwind Traders Pty Ltd", source="api"),
        HubSpotContact(hubspot_id="991", name="Priya Example", hubspot_company_id="990"),
    ]


@contextmanager
def names_reads(engine: AsyncEngine) -> Iterator[list[str]]:
    """Each time the names of our copy are read while this is open: once for its companies and
    once for its people is one read."""
    reads: list[str] = []

    def seen(_: Any, __: Any, statement: str, *more: Any) -> None:
        if "split_part" in statement:
            reads.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", seen)
    try:
        yield reads
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", seen)


# --- The labels (pure) ---------------------------------------------------------------------------


def test_the_callers_own_names_come_first_and_the_others_count_on() -> None:
    said = "Sample Logistics rang. Priya Example from Northwind Traders joins Jo Sample and Al."
    ours = NameCandidates(
        ("Northwind Traders", "Sample Labs", "Sample Logistics"), ("Jo Sample", "Priya Example")
    )
    own = NameCandidates(("Sample Logistics Pty Ltd", "Sample Health"), ("Jo Sample", "Al"))
    names = names_in([said], ours, own=own)
    assert names.own == {
        "Sample Logistics Pty Ltd": "{company1}",
        "Sample Health": "{company2}",  # not in the words: it has its label all the same
        "Jo Sample": "{person1}",
        "Al": "{person2}",
    }
    assert names.hide(said) == (  # a name of two letters is too often a word
        "{company1} rang. {person3} from {company3} joins {person1} and Al."
    )
    # The caller's own name comes back as the caller has it, and another's as it was written
    assert names.show("{company1}, {company3} and {person3}") == (
        "Sample Logistics Pty Ltd, Northwind Traders and Priya Example"
    )
    assert names.show("{company4}") is None  # "Sample Labs" isn't in the words
    assert (
        names_in([said], NO_NAMES, own=own)
        .hide(said)
        .endswith("Priya Example from Northwind Traders joins {person1} and Al.")
    )


def test_all_the_names_are_hidden_in_one_go_the_longest_first() -> None:
    """Else "Northwind Traders" would go as "{company1} Traders": a part of another client's
    name."""
    own = NameCandidates(("Northwind",))
    names = names_in(["Northwind Traders rang."], NameCandidates(("Northwind Traders",)), own=own)
    assert names.hide("Northwind told Northwind Traders.") == "{company1} told {company2}."


def test_the_same_company_written_in_another_way_is_the_callers_own() -> None:
    said = "Sample Labs Pty Ltd signed. SAMPLE LABS did too."
    ours = NameCandidates(("SAMPLE LABS", "Sample Labs Pty Ltd"))
    names = names_in([said], ours, own=NameCandidates(("Sample Labs",)))
    assert names.hide(said) == "{company1} signed. {company1} did too."
    assert names.show("{company1}") == "Sample Labs"


# --- The read ------------------------------------------------------------------------------------

COMPANIES = (
    "Northwind Traders Pty Ltd",
    "Northwind",
    "Sample & Sons",
    "Sample-Labs",
    "O'Sample Group",
    "4D Sample",
    "100% Sample",
    "Caf\u00e9 Sample",
    "\u00d8re Sample Ltd",
    "(Sample) Health",
    "Sample, Health & Co",
    "sample.example",
    "SAMPLE HEALTH",
    "Hard\u00a0Space Sample",
    "  Two   Spaces  Sample ",
    "The Sample Group",
    "\u30b5\u30f3\u30d7\u30eb",
    "\u2026",
)
PEOPLE = (
    "Priya Example",
    "Jo  Sample",
    "Sam\u00a0Sample",
    "Ann-Marie Sample",
    "Zo\u00eb Sample",
    "Lee van der Sample",
    "Jo Sample (Northwind)",
    "Dr. Pat Sample",
    "Priya",
)
# What somebody wrote, and each name in it, as it was written.
SAID: tuple[tuple[str, set[str]], ...] = (
    (
        "Priya Example from Northwind Traders will join.",
        {"Priya Example", "Northwind Traders"},
    ),
    (
        "(Northwind), then 'Northwind Traders Pty Ltd'.",
        {"Northwind", "Northwind Traders Pty Ltd"},
    ),
    (
        "Ring Sample & Sons, Sample-Labs' people or O'Sample about 4D Sample.",
        {"Sample & Sons", "Sample-Labs", "O'Sample", "4D Sample"},
    ),
    ("They are 100% Sample: 100% sure.", {"100% Sample"}),
    (
        "\u201cCaf\u00e9 Sample\u201d and \u00d8re Sample; (Sample) Health!",
        {"Caf\u00e9 Sample", "\u00d8re Sample", "(Sample) Health"},
    ),
    (
        "Sample, Health & Co/SAMPLE HEALTH, see sample.example.",
        {"Sample, Health & Co", "SAMPLE HEALTH", "sample.example"},
    ),
    (
        "Hard Space Sample and Two Spaces Sample, or Hard\u00a0Space\nSample.",
        {"Hard Space Sample", "Two Spaces Sample"},
    ),
    ("The Sample Group rang The Sample.", {"The Sample Group"}),
    ("\u30b5\u30f3\u30d7\u30eb \u2026", {"\u30b5\u30f3\u30d7\u30eb"}),
    (
        "Jo\nSample, Sam Sample and Ann-Marie  Sample.",
        {"Jo Sample", "Sam Sample", "Ann-Marie Sample"},
    ),
    (
        "Zo\u00eb Sample told Lee van der Sample's team.",
        {"Zo\u00eb Sample", "Lee van der Sample"},
    ),
    (
        "Jo Sample (Northwind) and Dr. Pat Sample.",
        {"Jo Sample (Northwind)", "Northwind", "Dr. Pat Sample"},
    ),
    ("Pat Sample, Priya and priya example.", set()),  # a part of a name, and another case
    ("Northwinds and aNorthwind, Sample-Labsy.", set()),  # no whole name
    ("\x00 Northwind\x00", {"Northwind"}),
    ("", set()),
    ("...", set()),
)


@pytest.mark.integration
async def test_the_read_leaves_nobody_out(
    session_factory: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    async with session_factory() as db:
        db.add_all(
            [
                *(
                    HubSpotCompany(hubspot_id=f"{n}", name=name, source="api")
                    for n, name in enumerate(COMPANIES)
                ),
                *(HubSpotContact(hubspot_id=f"{n}", name=name) for n, name in enumerate(PEOPLE)),
            ]
        )
        await db.commit()
    everyone = NameCandidates(
        tuple(sorted(" ".join(name.split()) for name in COMPANIES)),
        tuple(sorted(" ".join(name.split()) for name in PEOPLE if " " in name or "\u00a0" in name)),
    )
    async with session_factory() as db:
        for said, names in SAID:
            found = names_in([said], await candidates_for(db, said))
            assert set(found.back.values()) == names, said
            assert found == names_in([said], everyone), said
        with names_reads(engine) as reads:
            picked = await candidates_for(db, " ".join(said for said, _ in SAID * 20))
        assert len(reads) == 2  # the companies once, and the people once
    assert "Priya" not in picked.people  # one word: the plan lets a first name go as typed
