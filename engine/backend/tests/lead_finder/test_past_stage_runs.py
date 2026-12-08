"""Past the lead stage in a run and a research (PLAN-V29 T1-1), on the test database with the fake
Claude and an embedder that needs no model (`FakeEmbedder`): free, and the same every time.

What it proves (the plan's "Done when"): discovery leaves out a company whose only news is a signed
lease, it takes no place in the target, and the run's feed counts it; a company the research still
finds past the lead stage is a Drop with its reason and source, and the run counts it ("Left out
after research: 1, past the lead stage.").

Integration: the runs write runs, events, searches, leads and memory.
"""

from datetime import date
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import PAST_STAGE_ID, load_rules
from apps.lead_finder.steps.choose import PAST_STAGE_REASON
from apps.lead_finder.tables import Lead
from core.config import get_settings
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import NEWS, FakeClaude, candidate, make_facts, move

pytestmark = pytest.mark.integration

TODAY = date(2026, 10, 26)
SIGNED = "signed a lease at 1 Sample Street, moving in early 2027"
MELBOURNE_LEASES = {
    "cities": ["Melbourne"],
    "triggers": ["lease_ending"],
    "since_days": 30,
    "target_companies": 5,  # the least a run may ask for
}


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


async def test_a_research_that_finds_a_signed_lease_saves_a_drop_with_its_reason(
    session: AsyncSession,
) -> None:
    claude = FakeClaude(facts=make_facts(expected_move=move("committed", "2027", evidence=SIGNED)))
    card = await research_company(
        session,
        FakeEmbedder(),
        claude,
        load_rules(),
        get_settings(),
        ResearchRequest(company="Acme Software", city="Melbourne"),
        TODAY,
    )
    assert (card.result, card.score, card.score_parts) == ("drop", 0, [])
    assert card.excluded is not None
    assert (card.excluded.reason_id, card.excluded.label, card.excluded.url) == (
        PAST_STAGE_ID,
        "Past the lead stage",
        NEWS,
    )
    assert card.excluded.evidence.startswith("Signed a lease at 1 Sample Street")
    assert "Past the lead stage: signed a lease at 1 Sample Street" in card.why_it_fits
    assert card.facts.expected_move.stage == "committed"
    assert "extract:extras" in claude.calls  # the stage is asked in the second form
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None and saved.result == "drop"
    assert saved.card["excluded"]["reason_id"] == PAST_STAGE_ID


async def test_a_run_leaves_out_a_signed_lease_before_research_and_counts_the_one_after(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """Northwind's only news is a signed lease: it is never researched and takes no place in the
    target. Acme Software was found with a lease ending, so it is researched, and the research
    finds it has signed one too: a Drop, counted after research."""
    claude = FakeClaude(
        facts=make_facts(expected_move=move("committed", evidence=SIGNED)),
        scenario={
            ("lease_ending", "Melbourne"): [
                candidate(
                    "Northwind",
                    what_happened="Northwind signed a lease at 1 Sample Street.",
                    office_news_only=True,
                ),
                candidate("Acme Software", what_happened="Acme Software's lease ends in 2028."),
            ]
        },
    )
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    run = await manager.start(APP, "discovery", MELBOURNE_LEASES)
    await wait_until_idle(manager, timeout=60)
    row = await run_row(session_factory, run.id)

    assert (row.status, row.error) == ("done", None)
    assert claude.requests_for("Northwind") == []  # no research, no cost
    events = await stored_json(session_factory, run.id)
    assert {
        "name": "1 company",
        "reason": PAST_STAGE_REASON,
        "count": 1,
    } in of_type(events, "company_skipped")
    assert [done["name"] for done in of_type(events, "company_done")] == ["Acme Software"]
    assert of_type(events, "company_done")[0]["result"] == "drop"
    problems = [problem["message"] for problem in of_type(events, "problem")]
    assert "Left out after research: 1, past the lead stage." in problems
    counts = row.counts
    assert (counts["past_stage_before"], counts["past_stage_after"]) == (1, 1)
    # Northwind took no place in the target: Acme Software is the only company chosen
    assert (counts["target"], counts["chosen"], counts["researched"]) == (5, 1, 1)
    # Found 2 · Left out 1 · Researched 1: the line adds up (PLAN-V36 T3-3)
    assert (counts["found"], counts["left_out"]) == (2, 1)
    assert "Found 1 of 5. Try a longer look-back or more places." in problems


async def test_a_run_whose_news_is_all_signed_leases_researches_nothing(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude(
        scenario={
            ("lease_ending", "Melbourne"): [
                candidate(f"Northwind {n}", office_news_only=True) for n in range(3)
            ]
        },
    )
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    run = await manager.start(APP, "discovery", MELBOURNE_LEASES)
    await wait_until_idle(manager, timeout=60)
    row = await run_row(session_factory, run.id)

    assert row.status == "done"
    assert [call for call in claude.calls if call != "discover"] == []
    events = await stored_json(session_factory, run.id)
    assert {"name": "3 companies", "reason": PAST_STAGE_REASON, "count": 3} in of_type(
        events, "company_skipped"
    )
    counts = row.counts
    assert (counts["past_stage_before"], counts["past_stage_after"], counts["chosen"]) == (3, 0, 0)
    assert (counts["found"], counts["left_out"]) == (3, 3)
    problems = [problem["message"] for problem in of_type(events, "problem")]
    assert not any("after research" in message for message in problems)
