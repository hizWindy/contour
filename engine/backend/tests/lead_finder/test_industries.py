"""Levi's top industries and open roles (PLAN-V29 T2-2, choices 12 and 13, TBC with Levi, L4).
Pure code with the rules, and a few runs on the test database with the fake Claude: free, and the
same every time.

What it proves (the plan's "Done when"):
- each industry makes its searches with its roles;
- a run's industries reach its searches (the Start page's choice is the run's `industries`);
- automatic runs use all 5;
- the search cap holds: the industries that don't fit are left out in the rules' order, and the
  feed and the estimate say which;
- open roles come back with a link and a date, from a page the research read.
The start-up checks of the industries are in test_rules.py.
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.fields import CompanyCoreForm, CompanyExtrasForm, Fact, join_facts
from apps.lead_finder.jobs import describe_discovery, scheduled_params, start_discovery
from apps.lead_finder.options import build_run_options
from apps.lead_finder.params import DiscoveryParams, LeadFinderRunParams
from apps.lead_finder.research import ResearchRequest, research_company
from apps.lead_finder.rules import load_rules
from apps.lead_finder.sources import check_sources
from apps.lead_finder.steps.discover import discover_request
from apps.lead_finder.steps.plan import (
    Slice,
    check_discovery_size,
    left_out_words,
    make_slices,
    sweep_searches,
    within_search_cap,
)
from apps.lead_finder.tables import Lead
from core.api.errors import Problem
from core.config import Settings, get_settings
from core.memory.embedder import get_embedder
from core.runs.manager import RunManager
from core.runs.schemas import RunCreate
from core.runs.types import make_caps
from core.schedules.jobs import JobContext
from tests.core.runs_fakes import stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager
from tests.lead_finder.jobs_world import NOW, Gate, add_past_prices, the_schedule, waiting_kinds
from tests.lead_finder.samples import ASX, NEWS, SITE, FakeClaude, make_facts, sample_scenario

RULES = load_rules()
INDUSTRIES = RULES.queries.industries
ALL = INDUSTRIES.ids
TODAY = date(2026, 10, 26)
SETTINGS = Settings(_env_file=None)
CAPS = make_caps(SETTINGS)  # a run a person starts: US$20, so discovery's US$8 fits 13 searches
VALUES: dict[str, object] = {
    "city": "Perth",
    "area": "Perth",
    "year": 2026,
    "month_year": "October 2026",
    "company": "",
}


def run_with(**choices: Any) -> DiscoveryParams:
    return DiscoveryParams.model_validate({"cities": ["Perth"], **choices})


def industry_slices(slices: list[Slice]) -> list[Slice]:
    return [item for item in slices if item.industry is not None]


# --- The list -----------------------------------------------------------------------------------


def test_levis_top_5_start_with_the_booming_industries_and_add_two_priority_sectors() -> None:
    """The first three are hot_industry_growth's searches (Levi, 2 Nov). The last two are our
    choice: priority sectors that are tier 1 in the Target Customer Profile (TBC with Levi, L4)."""
    assert ALL == [
        "energy_transition",
        "defence",
        "critical_minerals",
        "engineering_services",
        "technology",
    ]
    booming = " ".join(RULES.queries.discovery["hot_industry_growth"])
    for industry in INDUSTRIES.top[:3]:
        assert industry.words in booming
    sectors = RULES.criteria.industries.priority_sectors
    assert [industry.sector for industry in INDUSTRIES.top] == [
        "Energy and infrastructure",
        "Defence and advanced manufacturing",
        "Mining and resources",
        "Engineering and technical services",
        "Technology and telecommunications",
    ]
    assert all(industry.sector in sectors for industry in INDUSTRIES.top)
    assert all(3 <= len(industry.roles) <= 6 for industry in INDUSTRIES.top)
    assert INDUSTRIES.sign == "fast_growth"  # its companies are hiring as they grow


# --- Each industry's searches ------------------------------------------------------------------


@pytest.mark.parametrize("industry_id", ALL)
def test_each_industry_makes_its_searches_with_its_roles(industry_id: str) -> None:
    industry = INDUSTRIES.get(industry_id)
    assert industry is not None
    (slice_,) = industry_slices(make_slices(run_with(industries=[industry_id]), RULES))
    searches = sweep_searches(RULES, slice_, VALUES)
    assert len(searches) == len(INDUSTRIES.searches)
    assert all(industry.words in search and "Perth" in search for search in searches)
    assert searches[0] == f"Perth {industry.words} company hiring {industry.roles_text} 2026"
    assert industry.roles_text.endswith(f" or {industry.roles[-1]}")
    assert "{" not in " ".join(searches)  # every placeholder filled


def test_a_runs_industries_are_one_more_slice_in_each_place_in_the_first_sweep_only() -> None:
    params = DiscoveryParams(
        cities=["Perth", "Adelaide"],
        triggers=["lease_ending"],
        industries=["technology", "defence"],  # put in the rules' order
    )
    assert params.industries == ["defence", "technology"]
    slices = make_slices(params, RULES)
    assert [(item.id, item.trigger_id, item.industry) for item in slices] == [
        ("perth:lease_ending", "lease_ending", None),
        ("perth:industry:defence", "fast_growth", "defence"),
        ("perth:industry:technology", "fast_growth", "technology"),
        ("adelaide:lease_ending", "lease_ending", None),
        ("adelaide:industry:defence", "fast_growth", "defence"),
        ("adelaide:industry:technology", "fast_growth", "technology"),
    ]
    assert slices[1].label == "Perth: defence (industry)"
    assert industry_slices(make_slices(params, RULES, sweep=2)) == []  # no other way to search
    assert industry_slices(make_slices(DiscoveryParams(cities=["Perth"]), RULES)) == []


def test_an_industrys_request_names_it_its_roles_and_its_searches() -> None:
    (slice_,) = industry_slices(make_slices(run_with(industries=["defence"]), RULES))
    text = discover_request(RULES, slice_, 30, TODAY)
    defence = INDUSTRIES.get("defence")
    assert defence is not None
    assert 'Trigger: "fast_growth"' in text
    assert (
        f'Industry: "Defence". When it grows, it hires {defence.roles_text}. Look for companies '
        "in this industry hiring these roles."
    ) in text
    assert f"- Perth defence company hiring {defence.roles_text} 2026" in text
    plain = discover_request(
        RULES, make_slices(run_with(triggers=["fast_growth"]), RULES)[0], 30, TODAY
    )
    assert "Industry:" not in plain


def test_the_start_page_offers_the_industries_none_ticked_at_first() -> None:
    options = build_run_options(RULES, SETTINGS, Decimal("150"))
    assert [(item.id, item.label, item.default) for item in options.industries] == [
        (industry.id, industry.label, False) for industry in INDUSTRIES.top
    ]
    assert options.industries[0].roles == list(INDUSTRIES.top[0].roles)
    assert options.defaults.industries == LeadFinderRunParams().industries == []


@pytest.mark.parametrize(
    ("industries", "words"),
    [(["moon_mining"], "Unknown industry moon_mining"), (["defence", "defence"], "once")],
)
def test_a_run_names_known_industries_each_once(industries: list[str], words: str) -> None:
    with pytest.raises(ValueError, match=words):
        DiscoveryParams(industries=industries)


# --- Automatic runs ------------------------------------------------------------------------------


def test_an_automatic_run_searches_every_industry_whatever_its_schedule_saved() -> None:
    assert scheduled_params({"cities": ["Perth"]}, 30)["industries"] == ALL
    assert scheduled_params({"cities": ["Perth"], "industries": ["defence"]}, 30)["industries"] == (
        ALL
    )
    assert "for the 8 main signs and the 5 top industries" in describe_discovery(
        {"cities": ["Perth"]}
    )
    # One city: the 8 main signs and 5 industries are 13 searches, well inside its US$150 cap
    params = DiscoveryParams.model_validate(scheduled_params({"cities": ["Perth"]}, 30))
    assert len(make_slices(params, RULES)) == 8 + 5
    automatic = make_caps(SETTINGS, scheduled=True)
    assert within_search_cap(params, SETTINGS, automatic, RULES) == (params, [])


# --- The search cap -----------------------------------------------------------------------------


def test_the_default_run_with_every_industry_just_fits_the_search_cap() -> None:
    params = run_with(industries=ALL)  # the 8 main signs and 5 industries: 13 of the 13 that fit
    assert within_search_cap(params, SETTINGS, CAPS, RULES) == (params, [])
    check_discovery_size(params, SETTINGS, CAPS)


def test_industries_that_pass_the_search_cap_are_left_out_last_first_and_said() -> None:
    params = DiscoveryParams(
        cities=["Perth", "Adelaide"],
        triggers=["lease_ending", "merger_or_takeover", "fast_growth", "capital_raise"],
        industries=ALL,
    )
    fitted, left_out = within_search_cap(params, SETTINGS, CAPS, RULES)
    # 8 signs leave room for 5 of the 13 searches: 2 industries in each of the 2 places
    assert fitted.industries == ["energy_transition", "defence"]
    assert left_out == ["critical_minerals", "engineering_services", "technology"]
    assert len(make_slices(fitted, RULES)) == 8 + 2 * 2
    check_discovery_size(params, SETTINGS, CAPS)  # the run is never too big for its industries
    assert left_out_words(left_out, 5, RULES) == (
        "Left out 3 of the run's 5 industries, to stay within its search cap: Critical minerals, "
        "Engineering and technical services and Technology and telecommunications."
    )
    assert left_out_words(["technology"], 2, RULES) == (
        "Left out 1 of the run's 2 industries, to stay within its search cap: Technology and "
        "telecommunications."
    )


def test_signs_that_pass_the_cap_alone_are_refused_as_before() -> None:
    params = DiscoveryParams(cities=["Perth", "Adelaide"], industries=ALL)  # 16 signs
    fitted, left_out = within_search_cap(params, SETTINGS, CAPS, RULES)
    assert (fitted.industries, left_out) == ([], ALL)
    with pytest.raises(Problem) as refused:
        check_discovery_size(params, SETTINGS, CAPS)
    assert refused.value.code == "discovery_too_large"
    assert "16 searches is too many" in str(refused.value.extra)


def test_a_run_with_no_web_search_leaves_its_industries_alone() -> None:
    params = run_with(industries=ALL, sources=["property_daily"])
    assert within_search_cap(params, SETTINGS, CAPS, RULES) == (params, [])
    assert make_slices(params, RULES) == []


# --- Open roles ----------------------------------------------------------------------------------


def roles_on(url: str) -> Fact[Any]:
    return Fact(value=24, source_url=url, source_date="2026-10-20", label="confirmed")


def test_open_roles_are_asked_in_the_second_form_which_has_room() -> None:
    assert "open_roles" in CompanyExtrasForm.model_fields
    assert "open_roles" not in CompanyCoreForm.model_fields  # 7,632 of 8,000 characters
    dump = make_facts(open_roles=roles_on(SITE)).model_dump(mode="json")
    core = CompanyCoreForm.model_validate({n: dump[n] for n in CompanyCoreForm.model_fields})
    extras = CompanyExtrasForm.model_validate({n: dump[n] for n in CompanyExtrasForm.model_fields})
    assert join_facts(core, extras).open_roles == roles_on(SITE)
    assert join_facts(core).open_roles.value is None  # without the second answer: not known


def test_open_roles_keep_their_link_and_date_only_from_a_page_the_research_read() -> None:
    read = [NEWS, SITE, ASX]
    kept = check_sources(make_facts(open_roles=roles_on(SITE)), read, RULES.criteria)
    assert kept.facts.open_roles == roles_on(SITE)
    assert (kept.facts.open_roles.source_url, kept.facts.open_roles.source_date) == (
        SITE,
        "2026-10-20",
    )
    elsewhere = "https://careers.example.com/acme-jobs"
    dropped = check_sources(make_facts(open_roles=roles_on(elsewhere)), read, RULES.criteria)
    assert dropped.facts.open_roles.value is None
    assert any(
        line.startswith("open_roles: link not among the pages read") for line in dropped.dropped
    )
    a_card_before = make_facts().model_dump(mode="json")
    a_card_before.pop("open_roles")
    assert type(make_facts()).model_validate(a_card_before).open_roles.value is None


# --- On the test database ------------------------------------------------------------------------


@pytest.mark.integration
async def test_a_runs_industries_reach_its_searches_and_the_feed_says_which_were_left_out(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude(scenario=sample_scenario())
    manager = make_lf_manager(claude)
    params = {
        "cities": ["Melbourne", "Adelaide"],
        "triggers": ["lease_ending", "merger_or_takeover", "fast_growth", "capital_raise"],
        "industries": ALL,
        "since_days": 30,
        "target_companies": 5,
    }
    estimate = await manager.estimate(RunCreate(app=APP, mode="discovery", params=params))
    words = left_out_words(["critical_minerals", "engineering_services", "technology"], 5, RULES)
    assert words in estimate.warnings  # the Start page says so before the run starts

    run = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=60)

    events = await stored_json(session_factory, run.id)
    assert words in [event["data"]["message"] for event in events if event["type"] == "problem"]
    (plan,) = [event["data"] for event in events if event["type"] == "plan_ready"]
    assert plan["slices"] == 8 + 2 * 2
    asked = [call.prompt or "" for call in claude.requests if call.step == "discover"]
    assert sum('Industry: "Energy transition"' in prompt for prompt in asked) == 2
    assert sum('Industry: "Defence"' in prompt for prompt in asked) == 2
    assert not any('Industry: "Critical minerals"' in prompt for prompt in asked)
    assert run.params["industries"] == ALL  # what was asked; the feed says what was left out


@pytest.mark.integration
async def test_an_automatic_run_searches_all_5_industries(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    gate = Gate()
    manager: RunManager = make_lf_manager(FakeClaude(), kinds=waiting_kinds(gate))
    await add_past_prices(session_factory)
    schedule = await the_schedule(session_factory)
    app = FastAPI()
    app.state.run_manager = manager
    context = JobContext(app, schedule.id, dict(schedule.settings), NOW)

    run = await manager.get_run(uuid.UUID((await start_discovery(context)).ref))

    assert run.params["industries"] == ALL
    assert run.schedule_id == schedule.id
    gate.release.set()
    await wait_until_idle(manager)


@pytest.mark.integration
async def test_open_roles_reach_the_saved_card_with_their_link_and_date(
    session: AsyncSession,
) -> None:
    """The fake Claude's notes cite the company's own site (SITE), like a careers page."""
    claude = FakeClaude(facts=make_facts(open_roles=roles_on(SITE)))
    request = ResearchRequest(company="Acme Software", city="Melbourne")
    card = await research_company(
        session, get_embedder(), claude, RULES, get_settings(), request, TODAY
    )
    assert card.facts.open_roles == roles_on(SITE)
    saved = await session.scalar(select(Lead.card).where(Lead.id == card.id))
    assert saved is not None and saved["facts"]["open_roles"]["source_url"] == SITE
    assert saved["facts"]["open_roles"]["source_date"] == "2026-10-20"
