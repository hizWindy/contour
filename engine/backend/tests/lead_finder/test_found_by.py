"""What found each lead (PLAN-V34 T2-4, choice 19): `found_by.py`, the merge, the company task and
the run's feed, then whole runs with the fake Claude. Made-up companies only.

The rule when several found one company: a feed or a tool first, then the earliest sweep, then a
sign's search before an industry's, then the source, the place, the sign and the slice, A to Z.
"""

import itertools
import uuid
from datetime import date
from typing import Any, Final

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.company_leads import research_params
from apps.lead_finder.coresignal_trigger import TRIGGER_SLICE
from apps.lead_finder.found_by import (
    FoundBy,
    first_found_by,
    found_by_of,
    found_by_words,
    sign_words,
    source_of,
)
from apps.lead_finder.params import DiscoveryParams
from apps.lead_finder.rivals import RIVALS_SLICE
from apps.lead_finder.rules import load_rules
from apps.lead_finder.run_sources import FEED_SLICE, NEWS_SLICE
from apps.lead_finder.steps.discover import Found, check_candidates
from apps.lead_finder.steps.graph import _task_of_merged
from apps.lead_finder.steps.merge import merge
from apps.lead_finder.steps.plan import job_id_of_slice, make_slices, slice_job_id
from apps.lead_finder.tables import Lead
from core.runs.schemas import CompanyStartedData
from core.searches.models import SearchLog
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude, candidate

RULES = load_rules()
TODAY: Final = date(2026, 10, 26)
GRID: Final = "Sample Grid Co"  # found by an industry's search alone
RAISE: Final = "Sample Raise Co"  # found by a sign's search and an industry's
PROPERTY_DAILY: Final = FEED_SLICE.format(source="property_daily")
ACME: Final = "Acme Software"  # the fake Claude's typed company


def found(
    slice_id: str = "perth:fast_growth",
    *,
    name: str = GRID,
    trigger_id: str = "fast_growth",
    city: str | None = "Perth",
    industry: str | None = None,
    place: str | None = "Perth",
    sweep: int = 1,
    job_id: str | None = "job-1",
) -> Found:
    return Found(
        name=name,
        website=None,
        city=city,
        trigger_id=trigger_id,
        what_happened="It will hire 120 people.",
        date="2026-10-20",
        url=f"https://news.example.test/{slice_id.replace(':', '-')}",
        published=None,
        slice_id=slice_id,
        industry=industry,
        place=place,
        sweep=sweep,
        job_id=job_id,
    )


def fed(slice_id: str, city: str | None = "Perth") -> Found:
    """A company a feed, Core Signal or the rivals brought in: no search's fields."""
    return found(slice_id, city=city, place=None, job_id=None)


# --- Pure ----------------------------------------------------------------------------------------


def test_a_search_keeps_its_sign_or_industry_place_and_job() -> None:
    industry = found("perth:industry:energy_transition", industry="energy_transition")
    assert found_by_of(industry) == FoundBy(
        source="web",
        sign="fast_growth",
        industry="energy_transition",
        place="Perth",
        job_id="job-1",
    )
    national = found("australia:fast_growth", place="Australia", city="Sydney", job_id="job-2")
    assert found_by_of(national) == FoundBy(
        source="web", sign="fast_growth", place="Australia", job_id="job-2"
    )  # the search's place, not the company's city


@pytest.mark.parametrize(
    ("slice_id", "source"),
    [
        (PROPERTY_DAILY, "property_daily"),
        (FEED_SLICE.format(source="arealytics"), "arealytics"),
        (NEWS_SLICE, "newsletter"),
        (RIVALS_SLICE, "rivals"),
        (TRIGGER_SLICE, "core_signal"),
        ("perth:fast_growth:sweep2", "web"),
    ],
)
def test_what_brought_a_company_in_is_its_source(slice_id: str, source: str) -> None:
    assert source_of(slice_id) == source


def test_a_feed_keeps_its_source_and_the_companys_city_but_no_search() -> None:
    item = found(NEWS_SLICE, industry="defence", place="Perth", city="Sydney", job_id="x")
    assert found_by_of(item) == FoundBy(source="newsletter", sign="fast_growth", place="Sydney")
    assert found_by_of(fed(RIVALS_SLICE, city=None)) == FoundBy(source="rivals", sign="fast_growth")


SIGN_SWEEP_2 = found("perth:fast_growth:sweep2", sweep=2, job_id="sign-2")
INDUSTRY_SWEEP_1 = found(
    "perth:industry:defence", industry="defence", trigger_id="fast_growth", job_id="industry-1"
)
SIGN_SWEEP_1 = found("perth:capital_raise", trigger_id="capital_raise", job_id="sign-1")
ADELAIDE = found("adelaide:fast_growth", place="Adelaide", job_id="adelaide")


@pytest.mark.parametrize(
    ("group", "winner"),
    [
        ([SIGN_SWEEP_1, fed(PROPERTY_DAILY)], fed(PROPERTY_DAILY)),  # a feed first
        ([fed(RIVALS_SLICE), fed(NEWS_SLICE)], fed(NEWS_SLICE)),  # sources A to Z
        ([SIGN_SWEEP_2, INDUSTRY_SWEEP_1], INDUSTRY_SWEEP_1),  # then the earliest sweep
        ([INDUSTRY_SWEEP_1, SIGN_SWEEP_1], SIGN_SWEEP_1),  # then a sign's search
        ([found(job_id="perth"), ADELAIDE], ADELAIDE),  # then the place, A to Z
    ],
    ids=["feed-first", "sources", "earliest-sweep", "sign-first", "place"],
)
def test_one_wins_when_several_found_a_company_whatever_their_order(
    group: list[Found], winner: Found
) -> None:
    for order in itertools.permutations(group):
        assert first_found_by(order) == found_by_of(winner)
    assert first_found_by([]) is None


def test_the_merge_gives_each_company_the_winner_and_its_task_carries_it() -> None:
    other = found("perth:capital_raise", name="Sample Other Co", trigger_id="capital_raise")
    merged = {m.name: m for m in merge([SIGN_SWEEP_2, INDUSTRY_SWEEP_1, other])}
    assert merged[GRID].found_by == found_by_of(INDUSTRY_SWEEP_1)
    assert merged["Sample Other Co"].found_by == found_by_of(other)
    task = _task_of_merged(merged[GRID], "2026-10-26", recheck=False)
    assert task["found_by"] == {
        "source": "web",
        "sign": "fast_growth",
        "industry": "defence",
        "place": "Perth",
        "job_id": "industry-1",
    }
    unknown = merged[GRID].model_copy(update={"found_by": None})  # a run from before PLAN-V34
    assert "found_by" not in _task_of_merged(unknown, "2026-10-26", recheck=False)


def test_the_checks_keep_the_slices_industry_place_and_sweep() -> None:
    params = DiscoveryParams(cities=["Perth"], triggers=["capital_raise"], industries=["defence"])
    sign, industry = make_slices(params, RULES)
    (later,) = make_slices(params, RULES, sweep=2)
    for slice_, kind in ((sign, None), (industry, "defence"), (later, None)):
        item = candidate(RAISE, slice_.trigger_id, city="Perth")
        checked = check_candidates([item], [item.url], RULES, slice_, 30, TODAY, ["Perth"])
        [company] = checked.candidates
        assert (company.industry, company.place, company.sweep) == (kind, "Perth", slice_.sweep)
        assert company.job_id is None  # set once the request is logged (`graph.discover`)


def test_the_slices_job_id_is_the_same_from_its_id_alone() -> None:
    run_id = uuid.uuid4()
    (slice_,) = make_slices(DiscoveryParams(cities=["Perth"], triggers=["fast_growth"]), RULES)
    assert slice_job_id(run_id, slice_) == job_id_of_slice(run_id, "perth:fast_growth")


@pytest.mark.parametrize(
    ("value", "words"),
    [
        (
            FoundBy(source="web", sign="fast_growth", industry="energy_transition", place="Perth"),
            "Energy transition, Perth",
        ),
        (FoundBy(source="web", sign="fast_growth", place="Australia"), "Fast growth, Australia"),
        (FoundBy(source="web", sign="new_ceo", place="Gold Coast"), "New CEO, Gold Coast"),
        (
            FoundBy(source="web", sign="fast_growth", industry="gone_now", place="Perth"),
            "Gone now, Perth",
        ),  # an industry the rules no longer have
        (
            FoundBy(source="property_daily", sign="lease_ending", place="Melbourne"),
            "Property Daily, Melbourne",
        ),
        (FoundBy(source="newsletter", sign="fast_growth"), "Newsletters"),
        (FoundBy(source="core_signal", sign="fast_growth", place="Perth"), "Core Signal, Perth"),
        (
            FoundBy(source="rivals", sign="hot_industry_growth", place="Perth"),
            "A good lead's rival, Perth",
        ),
        (
            {"source": "web", "sign": "capital_raise", "industry": None, "place": "Perth"},
            "Capital raise, Perth",
        ),  # as the lead's column keeps it
        ({"sign": "capital_raise"}, None),  # not what found_by holds: no words
        (None, None),  # a typed company, the watchlist, or a lead from before
    ],
)
def test_the_feed_says_what_found_it_in_words(value: Any, words: str | None) -> None:
    assert found_by_words(value, RULES) == words


def test_a_signs_id_in_a_few_words() -> None:
    assert sign_words("new_to_australia") == "New to Australia"
    assert sign_words("lease_ending") == "Lease ending"
    assert sign_words("") == ""


def test_the_company_started_event_carries_the_words_and_old_events_still_read() -> None:
    event = CompanyStartedData(name=GRID, origin="web", found_by="Energy transition, Perth")
    assert event.model_dump()["found_by"] == "Energy transition, Perth"
    assert CompanyStartedData.model_validate({"name": GRID, "origin": "web"}).found_by is None


# --- Whole runs, on the test database ------------------------------------------------------------


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


@pytest.mark.integration
async def test_a_runs_leads_keep_what_found_them_and_the_feed_says_it(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    # The industry's searches show the sign fast_growth (queries.yaml), and the run's own sign is
    # capital_raise: so GRID is the industry's alone, and RAISE both searches'
    industry_finds = [
        candidate(GRID, "fast_growth", city="Perth"),
        candidate(RAISE, "fast_growth", city="Perth"),
    ]
    claude = FakeClaude(
        scenario={
            ("fast_growth", "Perth"): industry_finds,
            ("capital_raise", "Perth"): [candidate(RAISE, "capital_raise", city="Perth")],
        }
    )
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    params = {
        "cities": ["Perth"],
        "triggers": ["capital_raise"],
        "industries": ["energy_transition"],
        "since_days": 30,
        "sources": ["web"],
        "target_companies": 5,
    }
    started = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=90)
    row = await run_row(session_factory, started.id)
    assert (row.status, row.error) == ("done", None)

    industry_job = job_id_of_slice(row.id, "perth:industry:energy_transition")
    sign_job = job_id_of_slice(row.id, "perth:capital_raise")
    async with session_factory() as session:
        leads = {lead.company: lead for lead in await session.scalars(select(Lead))}
        logged = set(
            await session.scalars(
                select(SearchLog.job_id).where(
                    SearchLog.run_id == row.id, SearchLog.step == "discover"
                )
            )
        )
    assert {industry_job, sign_job} <= logged  # the job ids the leads point at (and sweeps 2+)
    assert leads[GRID].found_by == {
        "source": "web",
        "sign": "fast_growth",
        "industry": "energy_transition",
        "place": "Perth",
        "job_id": str(industry_job),
    }
    assert leads[RAISE].found_by == {  # both found it: the sign's search wins
        "source": "web",
        "sign": "capital_raise",
        "industry": None,
        "place": "Perth",
        "job_id": str(sign_job),
    }
    started_events = {
        e["name"]: e for e in of_type(await stored_json(session_factory, row.id), "company_started")
    }
    assert started_events[GRID]["found_by"] == "Energy transition, Perth"
    assert started_events[RAISE]["found_by"] == "Capital raise, Perth"


@pytest.mark.integration
async def test_a_typed_company_has_nothing_that_found_it(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    started = await manager.start(APP, "company", research_params(ACME, "Melbourne"))
    await wait_until_idle(manager, timeout=60)
    async with session_factory() as session:
        [lead] = list(await session.scalars(select(Lead).where(Lead.run_id == started.id)))
    assert lead.found_by is None
    [event] = of_type(await stored_json(session_factory, started.id), "company_started")
    assert event["found_by"] is None
