"""New signs from Core Signal in a research (PLAN-V30 T2-4, choice 16), on the test database with
the fake Claude, the fake Core Signal and an embedder that needs no model: free, and the same every
time. Each sign and the shrinking dampener reach the card, their points count, and a re-judge keeps
what one snapshot can't show again.

Integration: leads, memory and the growth snapshots.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder import research as research_module
from apps.lead_finder.coresignal_company import SOURCE_URL
from apps.lead_finder.rejudge import save_rejudged
from apps.lead_finder.research import ResearchRequest, refill_lead, research_company
from apps.lead_finder.rules import load_rules
from apps.lead_finder.tables import Lead
from core.config import get_settings
from core.coresignal.growth import save_snapshot
from core.coresignal.record import read_record
from tests.core.coresignal_fake import (
    NORTHWIND,
    FakeCoreSignal,
    answer_for,
    growing_answer,
    rules_with_coresignal,
)
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude, fact, make_facts

pytestmark = pytest.mark.integration

RULES = rules_with_coresignal(load_rules())  # Core Signal listed in size.growth_sources
COMPANY = "Northwind Logistics"
MELBOURNE_ONLY = [
    {"city": "Melbourne", "state": "Victoria", "country": "Australia", "is_primary": 1}
]


async def research(session: AsyncSession, fake: FakeCoreSignal) -> Any:
    """Northwind researched now (its facts with no website of their own, so the research asks Core
    Signal by Northwind's), with a fake Core Signal."""
    return await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(facts=make_facts(name=COMPANY, website=fact(None))),
        RULES,
        get_settings(),
        ResearchRequest(company=COMPANY, city="Melbourne", website=NORTHWIND),
        coresignal=fake,
    )


def ours(signs: list[Any]) -> dict[str, Any]:
    return {sign.id: sign for sign in signs if sign.source_url == SOURCE_URL}


async def an_october_read(session: AsyncSession) -> None:
    """Northwind read in October, with its Melbourne office only: a month before the research."""
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(answer_for(NORTHWIND, company_locations_full=MELBOURNE_ONLY)),
        purpose="tracking",
        read_at=datetime(2026, 10, 10, tzinfo=UTC),
    )
    await session.commit()


async def test_every_new_sign_reaches_the_card_with_its_points(session: AsyncSession) -> None:
    await an_october_read(session)
    fake = FakeCoreSignal()  # Northwind's read, and its office manager ad
    card = await research(session, fake)

    signs = ours(card.facts.triggers)
    assert sorted(signs) == [
        "capital_raise",
        "fast_growth",
        "new_leader",
        "new_location",
        "office_roles_hiring",
    ]
    assert signs["office_roles_hiring"].what_happened == (
        "Core Signal: hiring for the office: Office Manager in Melbourne, posted 20 Nov 2026."
    )
    assert signs["new_location"].what_happened == (
        "Core Signal: a new office in Sydney since its read in October 2026."
    )
    assert signs["new_leader"].what_happened == (
        "Core Signal: a new Chief Operating Officer joined in September 2026."
    )
    assert all(sign.label == "confirmed" for sign in signs.values())
    # The score counts them by strength: fast growth is the strongest (very high, 25), and two
    # others earn 8 each
    scored = [score for score in card.triggers if score.trigger.source_url == SOURCE_URL]
    assert scored[0].trigger.id == "fast_growth"
    change = next(part for part in card.score_parts if part.id == "change")
    checks = {check.id: check for check in change.checks}
    assert (checks["strongest_sign"].earned, checks["other_signs"].earned) == (25, 16)
    # "Can pay" shows on the card, and earns nothing
    assert [booster.id for booster in card.facts.boosters] == ["buys_strategy", "can_pay"]
    # One job ad read: 1 credit, beside the company's 14
    assert [call.kind for call in fake.asked] == ["enrich", "job_search", "job_read"]
    assert fake.credits_used == 15
    shrinking = next(item for item in card.dampeners if item.id == "shrinking")
    assert shrinking.state == "not_found"  # 230 to 280 in Australia: growing


async def test_a_shrinking_company_loses_10_points(session: AsyncSession) -> None:
    shrinking = growing_answer(
        "Northwind Logistics Pty Ltd",
        NORTHWIND,
        newest=(2026, 11),
        counts=[225, *[240] * 11, 250],  # 250 to 225: down 10%
        in_australia=(180, 200),  # 200 to 180 in Australia: down 10% too
    )
    fake = FakeCoreSignal(answers={NORTHWIND: shrinking}, job_ids=[])
    card = await research(session, fake)

    found = next(item for item in card.dampeners if item.id == "shrinking")
    assert (found.state, found.strength, found.waived) == ("found", "moderate", None)
    assert found.evidence == (
        "Core Signal: its headcount in Australia fell 10% in 12 months (200 to 180)."
    )
    assert found.url == SOURCE_URL
    assert card.score_before_dampeners - card.score == 10
    assert "fast_growth" not in ours(card.facts.triggers)


async def test_a_refill_pays_for_no_job_ad_and_keeps_the_office_roles(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A re-fill uses saved numbers only (PLAN-V29 T2-3): it asks Core Signal nothing, so it
    searches no job ad. It keeps the office roles sign the research paid for, and makes the others
    again from the saved snapshot."""
    first = FakeCoreSignal()
    card = await research(session, first)  # one search, one ad: 1 credit
    assert "office_roles_hiring" in ours(card.facts.triggers)
    again = FakeCoreSignal()
    monkeypatch.setattr(research_module, "get_coresignal", lambda settings: again)

    refilled = await refill_lead(
        session,
        FakeEmbedder(),
        FakeClaude(facts=make_facts(name=COMPANY, website=fact(None))),
        RULES,
        get_settings(),
        card.id,
    )

    assert refilled is not None
    assert again.asked == []  # nothing asked, nothing paid
    assert sorted(ours(refilled.facts.triggers)) == sorted(ours(card.facts.triggers))


async def test_a_rejudge_keeps_what_one_snapshot_cant_show_again(session: AsyncSession) -> None:
    """The office roles come from a job ad search and a new office from two months of reads: a
    newer snapshot of a company that stopped growing takes its growth, its capital raise and its
    new leader away, and leaves those two."""
    await an_october_read(session)
    card = await research(session, FakeCoreSignal())
    flat = growing_answer(
        "Northwind Logistics Pty Ltd",
        NORTHWIND,
        newest=(2026, 11),
        counts=[210, *[205] * 11, 200],
        jobs=[3, 3, 3, 3],
    )
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(flat),
        purpose="tracking",
        read_at=datetime.now(UTC) + timedelta(hours=1),
    )
    await session.commit()

    (item,) = await save_rejudged(session, RULES, datetime.now(UTC).date())

    assert item.regrown is not None
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None
    kept = {
        sign["id"] for sign in saved.card["facts"]["triggers"] if sign["source_url"] == SOURCE_URL
    }
    assert kept == {"office_roles_hiring", "new_location"}
    assert "can_pay" not in {booster["id"] for booster in saved.card["facts"]["boosters"]}


async def test_with_core_signal_listed_nowhere_no_sign_pays_or_shows(session: AsyncSession) -> None:
    """The live app already has Core Signal's key (the plan's Log, S1). With the rules as shipped,
    a research that has a client asks Core Signal nothing: no read, no job ad search and no ad
    read, so nothing is paid. None of Core Signal's signs, its "can pay" or its numbers for the
    shrinking dampener reach the card, even with two months of snapshots saved."""
    shipped = load_rules()
    assert shipped.criteria.size.growth_sources == [] and shipped.criteria.trigger_sources == []
    await an_october_read(session)
    await save_snapshot(
        session,
        domain=NORTHWIND,
        record=read_record(answer_for(NORTHWIND)),
        purpose="tracking",
        read_at=datetime.now(UTC) - timedelta(days=2),
    )
    await session.commit()
    fake = FakeCoreSignal()
    card = await research_company(
        session,
        FakeEmbedder(),
        FakeClaude(facts=make_facts(name=COMPANY, website=fact(None))),
        shipped,
        get_settings(),
        ResearchRequest(company=COMPANY, city="Melbourne", website=NORTHWIND),
        coresignal=fake,
    )

    assert fake.asked == [] and fake.credits_used == 0
    assert card.growth is None
    assert ours(card.facts.triggers) == {}
    assert [booster.id for booster in card.facts.boosters] == ["buys_strategy"]
    shrinking = next(item for item in card.dampeners if item.id == "shrinking")
    assert shrinking.state == "not_checked"
