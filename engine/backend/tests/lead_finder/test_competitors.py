"""Competitors out (PLAN-V29 T1-2, Levi 23 Nov, TBC with him as L2). Pure code with saved sample
answers, and one research end to end with the fake Claude: free, and the same every time.

What it proves (the plan's "Done when"): a fitout, interior design, architecture or commercial
building firm is a Drop, with "A competitor: ..."; a company with "design" in its name in another
industry, like Sample Design Software, stays; the rules' own checks pass (test_rules.py has the
start-up checks). And: these firms never count as Other corporate professional services, and both
prompts tell Claude about them.
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.lead_finder.fields import CompanyFacts, TriggerFound
from apps.lead_finder.prompts import discover_prompt, extract_prompt
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rivals import wants_rivals
from apps.lead_finder.rules import load_rules
from apps.lead_finder.scoring import Override, Verdict, judge, priority_sector
from apps.lead_finder.tables import Lead
from core.config import get_settings
from core.hubspot.matching import HubSpotMatch
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import NEWS, FakeClaude, fact, make_facts

RULES = load_rules()
TODAY = date(2026, 10, 26)
NEW = HubSpotMatch(status="new")
WHEN = datetime(2026, 11, 29, 9, 30, tzinfo=UTC)
COMPETITORS = "Fitout, interior design, workplace design, architecture and commercial builders"
SERVICES = "Other corporate professional services"


def competitor(industry: str = "Interior design", **changes: Any) -> CompanyFacts:
    """A firm Claude filed in the competitors' group, with the sample lead's other facts."""
    return make_facts(
        **{
            "name": "Sample Interiors",
            "industry": fact(industry),
            "industry_group": COMPETITORS,
            **changes,
        }
    )


def judged(facts: CompanyFacts, **more: Any) -> Verdict:
    return judge(facts, NEW, RULES, TODAY, **more)


def check_of(verdict: Verdict, rule: str) -> Any:
    (found,) = [check for check in verdict.checks if check.rule == rule]
    return found


# --- Left out ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("industry", "words"),
    [
        ("Office fitout", "office fitout"),
        ("Interior design", "interior design"),
        ("Workplace design", "workplace design"),
        ("Architecture", "architecture"),
        ("Commercial construction", "commercial construction"),
    ],
)
def test_a_fitout_design_architecture_or_building_firm_is_a_drop(industry: str, words: str) -> None:
    verdict = judged(competitor(industry))
    assert (verdict.result, verdict.stage, verdict.score, verdict.parts) == (
        "drop",
        "Not a target",
        0,
        [],
    )
    excluded = verdict.excluded
    assert excluded is not None
    assert (excluded.reason_id, excluded.label, excluded.url) == (
        "competitor",
        "A competitor",
        NEWS,
    )
    assert excluded.evidence == f"Its industry is {industry} ({COMPETITORS})."
    failed = check_of(verdict, "Excluded")
    assert (failed.outcome, failed.detail) == ("fail", f"A competitor: {words}")


def test_levis_example_a_firm_that_buys_an_architecture_firm_is_itself_a_competitor() -> None:
    """Levi, 23 Nov: a company buying an architecture firm is "basically a competitor of us". The
    buyer is caught because it is itself in the group, whatever its sign."""
    bought = TriggerFound(
        id="merger_or_takeover",
        what_happened="Sample Studio Group bought Sample Architects.",
        date="2026-10-01",
        source_url=NEWS,
        label="confirmed",
    )
    facts = competitor(
        "Architecture and interior design", name="Sample Studio Group", triggers=[bought]
    )
    verdict = judged(facts)
    assert verdict.result == "drop"
    assert check_of(verdict, "Excluded").detail == "A competitor: architecture and interior design"


def test_a_company_with_design_in_its_name_in_another_industry_stays() -> None:
    """Only the industry group Claude files a company in decides: never a word in its name or its
    industry."""
    facts = make_facts(
        name="Sample Design Software",
        industry=fact("Design software"),
        industry_group=None,
        tier_group="Technology and telecommunications",
    )
    verdict = judged(facts)
    assert verdict.result == "pass" and verdict.excluded is None
    sector = next(item for item in verdict.filters if item.id == "sector")
    assert sector.basis == "Priority sector: Technology and telecommunications"
    buyer = make_facts(
        name="Sample Analytics",
        industry=fact("Software"),
        summary="Sample Analytics bought a small interior design studio.",
    )
    assert judged(buyer).excluded is None


def test_the_group_counts_however_claude_spells_its_commas() -> None:
    for written in (
        "Fitout, interior design, workplace design, architecture, and commercial builders",
        "fitout interior design workplace design architecture & commercial builders",
    ):
        assert judged(competitor(industry_group=written)).result == "drop"
    assert judged(competitor(industry_group="Interior design")).result == "pass"  # not the group


def test_with_no_industry_known_the_reason_names_the_group() -> None:
    verdict = judged(make_facts(industry=fact(None), industry_group=COMPETITORS))
    assert check_of(verdict, "Excluded").detail == (
        "A competitor: fitout, interior design, workplace design, architecture and commercial "
        "builders"
    )


def test_a_person_can_override_it() -> None:
    verdict = judged(competitor(), overrides={"competitor": Override(by="Jo Sample", at=WHEN)})
    assert verdict.result != "drop" and verdict.parts
    assert verdict.excluded is not None and verdict.excluded.overridden_by == "Jo Sample"
    flag = check_of(verdict, "Excluded")
    assert (
        flag.outcome == "flag" and flag.detail == "A competitor. Jo Sample overrode this exclusion"
    )


# --- Never a professional services firm ----------------------------------------------------------


def test_a_competitor_never_counts_as_professional_services_even_when_brought_back() -> None:
    adviser = make_facts(industry=fact("Management consulting"), tier_group=SERVICES)
    assert priority_sector(adviser, RULES) == SERVICES
    points = judged(adviser).parts[0].checks[1]
    assert (points.id, points.earned) == ("priority_sector", 8)

    facts = competitor(tier_group=SERVICES)
    assert priority_sector(facts, RULES) is None
    brought_back = judged(facts, overrides={"competitor": Override(by="Jo Sample", at=WHEN)})
    points = brought_back.parts[0].checks[1]
    assert (points.id, points.earned, points.detail) == (
        "priority_sector",
        0,
        "Not a priority sector",
    )
    sector = next(item for item in brought_back.filters if item.id == "sector")
    assert sector.basis == "Interior design: not a priority sector, so no sector points"
    # Another priority sector still counts: only the one the rule names is left
    engineers = competitor(
        "Engineering and architecture", tier_group="Engineering and technical services"
    )
    assert priority_sector(engineers, RULES) == "Engineering and technical services"


def test_the_rivals_sweep_never_runs_for_a_competitor() -> None:
    """The sweep looks for rivals of a good lead in a priority sector. A competitor's rivals are
    more competitors, so it never counts in that sector."""
    adviser = make_facts(industry=fact("Management consulting"), tier_group=SERVICES)
    assert wants_rivals(RULES, "pass", priority_sector(adviser, RULES), "Melbourne")
    facts = competitor(tier_group=SERVICES)
    assert not wants_rivals(RULES, "pass", priority_sector(facts, RULES), "Melbourne")


# --- The prompts ---------------------------------------------------------------------------------


def test_both_prompts_tell_claude_about_competitors() -> None:
    text = extract_prompt(RULES).text
    assert (
        f"- {COMPETITORS}: a firm whose own business is designing, fitting out or building" in text
    )
    assert "like a design software maker, is not in it" in text
    assert f"A company in {COMPETITORS} is never in {SERVICES}." in text
    found = discover_prompt().text
    assert "Skip Contour's competitors: office fitout and refurbishment firms" in found
    assert "like a design software maker, is not one" in found


# --- End to end ----------------------------------------------------------------------------------


@pytest.mark.integration
async def test_a_research_of_a_competitor_saves_a_drop_with_its_reason(
    session: AsyncSession,
) -> None:
    claude = FakeClaude(facts=competitor())
    card = await research_company(
        session,
        FakeEmbedder(),
        claude,
        RULES,
        get_settings(),
        ResearchRequest(company="Sample Interiors", city="Melbourne"),
        TODAY,
    )
    assert (card.result, card.score) == ("drop", 0)
    assert card.excluded is not None and card.excluded.label == "A competitor"
    assert "A competitor: interior design" in card.why_it_fits
    saved = await session.scalar(select(Lead).where(Lead.id == card.id))
    assert saved is not None and saved.card["excluded"]["reason_id"] == "competitor"
