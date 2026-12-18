"""Lead Finder runs end to end: discovery, watchlist, typed companies and the test set, on the
real test database with a FakeClaude. Stop, caps, crash and resume, and the run invariants.

Integration: every run writes runs, events, searches, leads and memory.
"""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.runs import NOT_APPROVED_CODE
from apps.lead_finder.steps.company import _skip
from apps.lead_finder.steps.state import CompanyTask, RunCtx
from apps.lead_finder.tables import Lead, company_key
from apps.lead_finder.testing import TestExpect, TestSet, load_testset, report_of_testset
from core.api.errors import Problem
from core.claude.client import ClaudeRefused
from core.config import ENGINE_DIR
from core.hubspot.importer import read_export
from core.hubspot.models import HubSpotCompany, HubSpotDeal
from core.hubspot.service import save_export
from core.memory.models import MemoryItem
from core.runs.manager import RunManager
from core.runs.schemas import CompanySkippedData, RunCounts, RunCreate, RunOut
from core.runs.types import RunTotals
from core.searches.models import SearchLog
from tests.core.conftest import MemorySource
from tests.core.runs_fakes import (
    assert_totals_match_log,
    event_types,
    run_row,
    stored_json,
    wait_for_status,
    wait_until_idle,
)
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import add_all, make_lead
from tests.lead_finder.samples import FakeClaude, candidate, fact, make_facts, sample_scenario

pytestmark = pytest.mark.integration
D = Decimal
EXPORT = ENGINE_DIR.parent / "projects" / "leads" / "research" / "COMPANIES.xlsx"

DISCOVERY = {
    "cities": ["Melbourne", "Adelaide", "Perth"],
    "triggers": ["lease_ending", "merger_or_takeover", "fast_growth"],
    "since_days": 30,
    # The sample world has 5 companies, so a target of 5 is met in the first sweep: these tests
    # make one search for each sign, as before PLAN-V21. test_sweeps.py has the sweeps.
    "target_companies": 5,
}
FOUND = [
    "Boxhill Software",
    "Harbour Foods",
    "Kent Town Legal",
    "Unreal",
    "West Perth Mining Services",
]


def assert_line_adds_up(counts: dict[str, Any]) -> None:
    """The run page's line (PLAN-V36 T3-3): every company found is left out, researched or failed.
    A failed company saved as a lead anyway is in both researched and failed."""
    researched_only = counts["researched"] - counts["failed_saved"]
    assert counts["found"] == counts["left_out"] + researched_only + counts["failed"], counts


async def test_a_skip_adds_to_left_out_only_when_the_run_counts_it() -> None:
    """A run settled before PLAN-V36 and resumed after it has no `left_out`: a company the
    research leaves out doesn't start it at 1, so its page still counts Left out from Found and
    the chosen (T3-5). A run from PLAN-V36 on adds it to the count `settle` made."""
    said: list[CompanySkippedData] = []

    async def emit(data: CompanySkippedData) -> None:
        said.append(data)

    task = cast(CompanyTask, {"name": "Northwind"})
    for counts, left_out in (
        (RunCounts(chosen=3, skipped=2), None),
        (RunCounts(chosen=3, skipped=2, found=5, left_out=2), 3),
    ):
        ctx = SimpleNamespace(run=SimpleNamespace(totals=RunTotals(counts=counts), emit_event=emit))
        await _skip(cast(RunCtx, ctx), task, "over the limit")
        assert (counts.skipped, counts.left_out) == (3, left_out)
    assert [item.name for item in said] == ["Northwind", "Northwind"]


async def start(manager: RunManager, mode: str, params: dict[str, Any] | None = None) -> uuid.UUID:
    run = await manager.start(APP, mode, params or {})
    return run.id


async def finished(
    manager: RunManager, factory: async_sessionmaker[AsyncSession], run_id: uuid.UUID
) -> Any:
    await wait_until_idle(manager, timeout=60)
    return await run_row(factory, run_id)


async def leads_of(factory: async_sessionmaker[AsyncSession], run_id: uuid.UUID) -> list[Lead]:
    async with factory() as session:
        return list(
            (
                await session.scalars(
                    select(Lead).where(Lead.run_id == run_id).order_by(Lead.company)
                )
            ).all()
        )


async def searches_of(
    factory: async_sessionmaker[AsyncSession], run_id: uuid.UUID
) -> list[SearchLog]:
    async with factory() as session:
        return list(
            (await session.scalars(select(SearchLog).where(SearchLog.run_id == run_id))).all()
        )


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


def companies(*names: str) -> dict[str, Any]:
    return {"companies": [{"name": name, "city": "Melbourne"} for name in names]}


# --- Discovery ---------------------------------------------------------------------------------


async def test_a_discovery_run_finds_merges_chooses_and_researches(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude(scenario=sample_scenario())
    manager = make_lf_manager(claude)
    run_id = await start(manager, "discovery", DISCOVERY)
    row = await finished(manager, session_factory, run_id)

    assert (row.status, row.error) == ("done", None)
    # A run a person starts has no goal (PLAN-V20): no stop, and no "Found 3 of 20 leads"
    assert row.stop_reason is None
    shown = RunOut.model_validate(row)
    assert (shown.goal_leads, shown.good_leads) == (None, row.counts["good"])
    assert shown.leads_by_source == {"web": 5, "property_daily": 0, "arealytics": 0}
    events = await stored_json(session_factory, run_id)
    assert of_type(events, "plan_ready") == [
        {"slices": 9, "companies": 0, "labels": of_type(events, "plan_ready")[0]["labels"]}
    ]
    assert len(of_type(events, "slice_started")) == len(of_type(events, "slice_done")) == 9
    assert of_type(events, "merged") == [{"candidates": 7, "unique": 5}]
    assert sorted(e["name"] for e in of_type(events, "company_done")) == FOUND
    assert (await event_types(session_factory, run_id))[-1] == "run_finished"

    leads = await leads_of(session_factory, run_id)
    assert sorted(lead.company_key for lead in leads) == sorted(company_key(n) for n in FOUND)
    assert {lead.origin for lead in leads} == {"web"}
    assert all(not lead.is_test for lead in leads)

    row = await assert_totals_match_log(session_factory, run_id)
    assert row.cost_usd <= D(str(row.caps["run_cap_usd"]))
    searches = await searches_of(session_factory, run_id)
    assert len(searches) == row.claude_requests
    assert sum(1 for search in searches if search.step == "discover") == 9
    counts = row.counts
    assert (counts["slices"], counts["slices_done"], counts["unique"]) == (9, 9, 5)
    assert (counts["chosen"], counts["researched"]) == (5, 5)
    assert sum(counts["by_result"].values()) == 5
    assert (counts["found"], counts["left_out"]) == (5, 0)
    assert_line_adds_up(counts)


async def test_discovery_signals_become_notes_under_the_researched_name(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    run_id = await start(manager, "discovery", DISCOVERY)
    await finished(manager, session_factory, run_id)
    async with session_factory() as session:
        notes = (
            await session.scalars(
                select(MemoryItem).where(
                    MemoryItem.kind == "source_note", MemoryItem.subject == "Unreal"
                )
            )
        ).all()
    discovery = [note for note in notes if note.meta.get("origin") == "discovery"]
    # Unreal was found twice (as Unreal and Unreal Health): both signals, under the chosen name.
    assert sorted(note.meta["trigger_id"] for note in discovery) == [
        "lease_ending",
        "merger_or_takeover",
    ]


async def test_the_step_models_from_the_settings_reach_claude_and_the_log(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude(scenario=sample_scenario())
    settings = lf_settings(model_discover="claude-haiku-5-5", model_search="claude-sonnet-5-5")
    manager = make_lf_manager(claude, settings=settings)
    run_id = await start(manager, "discovery", DISCOVERY)
    await finished(manager, session_factory, run_id)

    models = {(call.step.split(":")[0], call.model) for call in claude.requests}
    assert models == {
        ("discover", "claude-haiku-5-5"),
        ("search", "claude-sonnet-5-5"),
        ("extract", "claude-opus-5-5"),
    }
    logged = {
        (row.step.split(":")[0], row.model) for row in await searches_of(session_factory, run_id)
    }
    assert logged == models


async def test_discovery_and_research_each_ask_with_their_own_effort(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """PLAN-V21 T1-1: discovery at its own effort (medium by default), the research's searches,
    two forms and Why now at the research's, and `claude_effort` left for every other project."""
    claude = FakeClaude(scenario=sample_scenario())
    settings = lf_settings(claude_effort="max", claude_effort_research="high", why_now_enabled=True)
    assert settings.claude_effort_discover == "medium"  # the default
    manager = make_lf_manager(claude, settings=settings)
    run_id = await start(manager, "discovery", {**DISCOVERY, "target_companies": 5})
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    efforts = {(call.step.split(":")[0], call.effort) for call in claude.requests}
    assert efforts == {
        ("discover", "medium"),
        ("search", "high"),
        ("extract", "high"),
        ("why", "high"),
    }


async def test_the_choose_rules_skip_open_deals_and_fresh_leads(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    run_day: str,
) -> None:
    session.add(HubSpotCompany(hubspot_id="501", name="Kent Town Legal", source="export"))
    await session.flush()
    session.add(
        HubSpotDeal(
            hubspot_deal_id="d501",
            hubspot_company_id="501",
            name="Kent Town Legal ADEL",
            stage="Verified",
        )
    )
    await session.commit()
    two_days_ago = datetime.fromisoformat(run_day).replace(tzinfo=UTC) - timedelta(days=2)
    await add_all(session, make_lead("Boxhill Software", created_at=two_days_ago))

    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    run_id = await start(manager, "discovery", DISCOVERY)
    row = await finished(manager, session_factory, run_id)

    skipped = {
        e["name"]: e["reason"]
        for e in of_type(await stored_json(session_factory, run_id), "company_skipped")
    }
    # PLAN-V27 choice 7: the companies already in HubSpot are one line, not one each
    assert "Kent Town Legal" not in skipped
    assert skipped["1 company"] == "already in HubSpot"
    assert skipped["Boxhill Software"].startswith("researched 2 days ago")
    assert row.counts["researched"] == 3


async def test_the_default_start_choice_fits_the_default_caps_and_ends_under_them(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """The Start page's defaults: Melbourne and the eight main signs, 8 slices (PLAN-V9 C4; the
    capital raise and tenant advisor signs joined the six in PLAN-V16 T1-4)."""
    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    estimate = await manager.estimate(RunCreate(app=APP, mode="discovery", params={}))
    assert (estimate.valid, estimate.slices, estimate.blocked) == (True, 8, None)
    # No goal narrows what a run expects to research (PLAN-V20): 8 searches could find 10
    # companies each, up to the company limit of a run a person starts (20).
    assert estimate.companies_expected == 20
    scheduled = await manager.estimate(
        RunCreate(app=APP, mode="discovery", params={}), scheduled=True
    )
    assert scheduled.valid and scheduled.companies_expected > estimate.companies_expected
    run_id = await start(manager, "discovery", {})
    row = await finished(manager, session_factory, run_id)
    assert row.status == "done"
    # Melbourne's 2 sample companies are short of the target (20, the company limit), so the run
    # searches the 8 signs in all eight ways (PLAN-V21 T1-4; 8 sweeps since PLAN-V36 choice 8),
    # and still ends under its limit.
    assert row.counts["slices"] == 8 * 8
    assert (row.counts["target"], row.counts["sweeps_done"]) == (20, 8)
    await assert_totals_match_log(session_factory, run_id)
    assert row.cost_usd <= D("20")


# --- Typed companies, re-check, test set -------------------------------------------------------


async def test_a_company_run_researches_the_names_typed(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude()
    manager = make_lf_manager(claude)
    run_id = await start(manager, "company", companies("Acme Software", "Boxhill Software"))
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    leads = await leads_of(session_factory, run_id)
    assert [lead.company_key for lead in leads] == ["acme software", "boxhill software"]
    assert {lead.origin for lead in leads} == {"typed"}
    assert of_type(await stored_json(session_factory, run_id), "plan_ready")[0]["companies"] == 2
    # Each lead's id is fixed by the run and the company, so a resume can never make a second.
    from apps.lead_finder.research import run_lead_id

    assert {lead.id for lead in leads} == {run_lead_id(run_id, lead.company_key) for lead in leads}


async def test_a_recheck_searches_again_even_with_fresh_memory(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    first = make_lf_manager(FakeClaude())
    await finished(
        first, session_factory, await start(first, "company", companies("Acme Software"))
    )

    reuse = FakeClaude()
    second = make_lf_manager(reuse)
    await finished(
        second, session_factory, await start(second, "company", companies("Acme Software"))
    )
    assert reuse.calls == ["extract", "extract:extras"]  # memory was fresh: only the two forms

    again = FakeClaude()
    third = make_lf_manager(again)
    params = {**companies("Acme Software"), "recheck": True}
    await finished(third, session_factory, await start(third, "company", params))
    assert sorted(again.calls) == [
        "extract",
        "extract:extras",
        "search:dampeners",
        "search:money",
        "search:people",
        "search:property",
    ]


async def test_the_test_set_run_marks_its_leads_and_reports_against_expectations(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    manager = make_lf_manager(FakeClaude(), settings=lf_settings(run_company_concurrency=4))
    run_id = await start(manager, "testset")
    row = await finished(manager, session_factory, run_id)
    assert row.status == "done"
    leads = await leads_of(session_factory, run_id)
    assert len(leads) == 10
    assert all(lead.is_test for lead in leads)

    report = await report_of_testset(session, run_id)
    # No company's result is certain since PLAN-V16 T1-2 (Canva in Sydney can pass now)
    assert (report.summary.companies, report.summary.expected) == (10, 0)
    assert {item.ok for item in report.items} == {None}

    # The matching itself, with an expectation put on Canva for this test
    certain = TestExpect(results=["director_review", "watch", "drop"])
    companies = [
        company.model_copy(update={"expect": certain}) if company.name == "Canva" else company
        for company in load_testset().companies
    ]
    report = await report_of_testset(session, run_id, TestSet(companies=companies))
    assert (report.summary.companies, report.summary.expected) == (10, 1)
    canva = next(item for item in report.items if item.name == "Canva")
    assert canva.expected == ["director_review", "watch", "drop"]
    assert canva.ok is (canva.result in canva.expected)
    assert report.summary.total_cost_usd == row.cost_usd
    with pytest.raises(Problem) as missing:
        await report_of_testset(session, uuid.uuid4())
    assert missing.value.status == 404


# --- The watchlist and Levi's OK ------------------------------------------------------------------


@pytest.mark.skipif(not EXPORT.exists(), reason="the HubSpot export is not in the repo")
async def test_a_watchlist_run_waits_for_the_ok_to_send_hubspot_names(
    make_lf_manager: MakeLeadFinderManager, session: AsyncSession
) -> None:
    await save_export(session, read_export(EXPORT))
    manager = make_lf_manager(FakeClaude())

    with pytest.raises(Problem) as refused:
        await start(manager, "watchlist")
    assert (refused.value.status, refused.value.code) == (409, NOT_APPROVED_CODE)

    estimate = await manager.estimate(RunCreate(app=APP, mode="watchlist", params={}))
    assert estimate.valid
    assert estimate.blocked is not None and estimate.blocked.code == NOT_APPROVED_CODE
    # 47 on the export's watch list at 100+ staff (EXPORT.md), 52 at 50+ (PLAN-V11 B2), and 55 with
    # Sydney and Brisbane counted too (PLAN-V16 T1-2)
    assert estimate.companies_expected == 55
    assert "55 companies, but the run limit is 20." in " ".join(estimate.warnings)


@pytest.mark.skipif(not EXPORT.exists(), reason="the HubSpot export is not in the repo")
async def test_a_watchlist_run_skips_the_dissolved_deal_and_keeps_the_watch_order(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    await save_export(session, read_export(EXPORT))
    settings = lf_settings(hubspot_names_to_claude_ok=True, run_max_companies=3)
    claude = FakeClaude()
    manager = make_lf_manager(claude, settings=settings)
    run_id = await start(manager, "watchlist")
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    events = await stored_json(session_factory, run_id)
    skipped = of_type(events, "company_skipped")
    patties = next(e for e in skipped if e["name"] == "Patties Food Group")
    assert (
        patties["reason"]
        == "Deal dissolved 2026-10-07. Wait until 2027-10-07, unless a new trigger"
    )
    # At 50+ staff (PLAN-V11 B2) two more companies with a deal dissolved in the last 12 months
    # are on the list, and are skipped like Patties.
    dissolved = {e["name"] for e in skipped if (e.get("reason") or "").startswith("Deal dissolved")}
    assert dissolved == {"Patties Food Group", "Online Lead Management", "Baker Bleu"}
    over = next(e for e in skipped if e.get("count"))
    assert over["count"] == 55 - 3 - 3  # 52 in the document's three cities, 55 with five
    leads = await leads_of(session_factory, run_id)
    assert len(leads) == 3
    assert {lead.origin for lead in leads} == {"hubspot"}
    assert all(lead.hubspot_id for lead in leads)
    # The first three of the watch list, most likely first (EXPORT.md section 8).
    researched = [e["name"] for e in of_type(events, "company_started")]
    assert sorted(researched) == sorted(["Synechron Australia", "SME Powered Services", "JAM TV"])


@pytest.mark.skipif(not EXPORT.exists(), reason="the HubSpot export is not in the repo")
async def test_a_lease_and_tenure_run_asks_the_office_questions_and_finds_old_offices(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    """PLAN-V11 C2: one city, the most staff first, the office questions in place of the property
    angle, and a move-in 8+ years ago with no project since gives the old office's sign (C1)."""
    await save_export(session, read_export(EXPORT))
    old_office = make_facts(triggers=[], office_since=fact("2016"))  # no news at all
    claude = FakeClaude(facts=old_office)
    manager = make_lf_manager(claude, settings=lf_settings(hubspot_names_to_claude_ok=True))
    params = {"watchlist": {"focus": "tenure", "city": "Perth", "limit": 2}}

    estimate = await manager.estimate(RunCreate(app=APP, mode="watchlist", params=params))
    assert (estimate.valid, estimate.blocked, estimate.companies_expected) == (True, None, 2)
    assert estimate.cost_usd_low > 0  # the start form shows it (C3)
    every_perth = {"watchlist": {"focus": "tenure", "city": "Perth"}}
    perth = await manager.estimate(RunCreate(app=APP, mode="watchlist", params=every_perth))
    assert perth.companies_expected == 20  # Perth's share of the export's 52 at 50+ staff

    run_id = await start(manager, "watchlist", params)
    row = await finished(manager, session_factory, run_id)
    assert row.status == "done"
    events = await stored_json(session_factory, run_id)
    researched = [e["name"] for e in of_type(events, "company_started")]
    # The two biggest in Perth (182 and 158 estimated staff), not the most likely first.
    assert sorted(researched) == ["Adenco", "Aspect Engineering Solutions"]
    searched = {call for call in claude.calls if call.startswith("search:")}
    assert "search:tenure" in searched and "search:property" not in searched
    leads = await leads_of(session_factory, run_id)
    assert len(leads) == 2
    assert {lead.trigger_id for lead in leads} == {"long_tenure"}
    assert {lead.result for lead in leads} == {"pass"}


# --- Stop, caps, failures, crash and resume ------------------------------------------------------


async def test_stop_keeps_the_companies_that_finished(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude()
    held = claude.hold("Cobalt Partners")
    manager = make_lf_manager(claude, settings=lf_settings(run_company_concurrency=1))
    run_id = await start(
        manager, "company", companies("Acme Software", "Boxhill Software", "Cobalt Partners")
    )
    await asyncio.wait_for(claude.reached("Cobalt Partners").wait(), 30)

    out = await manager.cancel(run_id)

    assert out.status == "cancelled"
    leads = await leads_of(session_factory, run_id)
    assert [lead.company_key for lead in leads] == ["acme software", "boxhill software"]
    await assert_totals_match_log(session_factory, run_id)
    held.set()


async def test_the_run_cap_stops_the_run_cleanly(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(), settings=lf_settings(run_company_concurrency=1))
    params = {
        **companies("Acme Software", "Boxhill Software", "Cobalt Partners"),
        "caps": {"run_cap_usd": "1.00"},
    }
    run_id = await start(manager, "company", params)
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    assert row.stop_reason == "The run reached its limit of US$1.00"
    events = await stored_json(session_factory, run_id)
    assert of_type(events, "cap_reached")[0]["kind"] == "run_cost"
    assert row.counts["researched"] >= 1 and row.counts["skipped"] >= 1
    # The companies the cap left out are left out on the line too (PLAN-V36 T3-3)
    assert row.counts["found"] == 3 and row.counts["left_out"] >= 1
    assert_line_adds_up(row.counts)
    row = await assert_totals_match_log(session_factory, run_id)
    assert row.cost_usd <= D("1.00")


async def test_claude_unavailable_fails_the_run_in_plain_words(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(unavailable=True))
    run_id = await start(manager, "company", companies("Acme Software"))
    row = await wait_for_status(session_factory, run_id, "failed", timeout=30)
    assert row.stop_reason == "No Claude API key"
    assert row.error_id is None


async def test_a_refused_answer_form_stops_the_run_before_it_pays_for_more_companies(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """16 Nov 2026: Claude answered 400 to every company's answer form, and a run researched 9
    companies, paid for each, and saved none of it. Now the first refusal fails the run, in plain
    words, and the companies after it are never started."""
    refused = ClaudeRefused("Claude refused the request", "Something we send is not accepted.")
    claude = FakeClaude(extract_error=refused)
    manager = make_lf_manager(claude, settings=lf_settings(run_company_concurrency=1))
    run_id = await start(
        manager, "company", companies("Acme Software", "Boxhill Software", "Cobalt Partners")
    )
    row = await wait_for_status(session_factory, run_id, "failed", timeout=30)

    assert row.stop_reason == "Claude refused the request"
    assert row.error is not None and "Something we send is not accepted." in row.error
    assert row.error_id is None  # a plain stop, not a crash
    assert claude.requests_for("Boxhill Software") == []
    assert claude.requests_for("Cobalt Partners") == []
    assert await leads_of(session_factory, run_id) == []
    await assert_totals_match_log(session_factory, run_id)  # what was paid for is logged


async def test_one_company_failing_never_stops_the_others(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.hubspot.matching import match_company as real

    async def broken_for_boxhill(
        session: AsyncSession, name: str, *args: Any, **kwargs: Any
    ) -> Any:
        if name == "Boxhill Software":
            raise RuntimeError("password=hunter2 in a broken query")
        return await real(session, name, *args, **kwargs)

    monkeypatch.setattr("apps.lead_finder.research.match_company", broken_for_boxhill)
    manager = make_lf_manager(FakeClaude())
    run_id = await start(manager, "company", companies("Acme Software", "Boxhill Software"))
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    failed = of_type(await stored_json(session_factory, run_id), "company_failed")
    assert [e["name"] for e in failed] == ["Boxhill Software"]
    assert "hunter2" not in failed[0]["reason"]
    assert row.counts["failed"] == 1 and row.counts["researched"] == 1


async def test_a_research_error_still_saves_the_lead_with_the_sign_discovery_found(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """PLAN-V21 T1-8: the run reports the failure, and the lead keeps its sign (the fourth path)."""
    from apps.lead_finder.sourcing import apply_company_details as real

    calls = {"count": 0}

    def broken_once(*args: Any, **kwargs: Any) -> Any:
        calls["count"] += 1
        if calls["count"] == 1:
            raise RuntimeError("a fault in our own code")
        return real(*args, **kwargs)

    monkeypatch.setattr("apps.lead_finder.research.apply_company_details", broken_once)
    scenario = {
        ("merger_or_takeover", "Melbourne"): [
            candidate("Boxhill Software", "merger_or_takeover", website="boxhillsoftware.com.au")
        ]
    }
    manager = make_lf_manager(FakeClaude(scenario=scenario))
    params = {
        "cities": ["Melbourne"],
        "triggers": ["merger_or_takeover"],
        "since_days": 30,
        "target_companies": 5,
    }
    run_id = await start(manager, "discovery", {**params, "top_up": False})
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    failed = of_type(await stored_json(session_factory, run_id), "company_failed")
    assert [e["name"] for e in failed] == ["Boxhill Software"]
    [lead] = await leads_of(session_factory, run_id)
    assert (lead.trigger_id, lead.trigger_ids) == ("merger_or_takeover", ["merger_or_takeover"])
    card = lead.card
    assert card["triggers"][0]["from_search"] is True
    assert card["why_it_fits"].startswith("Sign from the search, not checked by the research")
    assert any(problem.startswith("The research failed (") for problem in card["problems"])
    assert row.counts["failed"] == 1
    # A lead all the same: researched and failed, and said so, so the line adds up (PLAN-V36 T3-3)
    assert (row.counts["researched"], row.counts["failed_saved"]) == (1, 1)
    assert (row.counts["found"], row.counts["left_out"]) == (1, 0)
    assert_line_adds_up(row.counts)


async def test_after_a_crash_the_resume_researches_only_what_was_left(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    names = ("Acme Software", "Boxhill Software", "Cobalt Partners", "Delta Logistics")
    source = MemorySource()  # the checkpoints survive the "process"
    dying = FakeClaude(crash_after_extracts=2)
    first = make_lf_manager(dying, settings=lf_settings(run_company_concurrency=1), source=source)
    run_id = await start(first, "company", companies(*names))
    await wait_until_idle(first, timeout=60)
    row = await run_row(session_factory, run_id)
    assert row.status == "running"  # the process died: nothing more was written
    done_before = {lead.company_key for lead in await leads_of(session_factory, run_id)}
    assert len(done_before) == 2

    fresh = FakeClaude()
    second = make_lf_manager(fresh, settings=lf_settings(run_company_concurrency=1), source=source)
    assert await second.recover() == 1
    await second.resume(run_id)
    row = await finished(second, session_factory, run_id)

    assert row.status == "done"
    leads = await leads_of(session_factory, run_id)
    assert {lead.company_key for lead in leads} == {company_key(name) for name in names}
    for name in names:
        if company_key(name) in done_before:
            assert fresh.requests_for(name) == [], f"{name} was researched twice"
    assert row.counts["resumes"] == 1
    assert row.counts["researched"] == 4
    await assert_totals_match_log(session_factory, run_id)


async def test_every_search_of_a_run_is_counted_once(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    run_id = await start(manager, "discovery", DISCOVERY)
    await finished(manager, session_factory, run_id)
    async with session_factory() as session:
        orphans = await session.scalar(
            select(func.count()).select_from(SearchLog).where(SearchLog.run_id.is_(None))
        )
    assert orphans == 0  # every Claude request of the run carries the run id
    row = await assert_totals_match_log(session_factory, run_id)
    assert row.claude_requests == len(await searches_of(session_factory, run_id))


# --- Discovery from Property Daily's feed (PLAN-V16 T1-8) ----------------------------------------


async def test_a_run_without_the_web_finds_its_companies_in_property_dailys_feed(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import date

    from apps.lead_finder import run_sources
    from core.sources.types import FeedItem

    link = "https://www.spatialgroup.com.au/cgi-bin/report.cgi?id=101"
    item = FeedItem(
        source="property_daily",
        kind="lease",
        company="Sample Logistics Pty Ltd",
        city="Melbourne",
        address="120 Collins Street, Melbourne VIC 3000",
        lease_end=date(2028, 6, 30),
        published_on=date(2026, 10, 20),
        summary="Sample Logistics Pty Ltd's lease at 120 Collins Street ends in June 2028.",
        url=link,
        read_at=datetime(2026, 10, 20, tzinfo=UTC),
        sign_id="lease_ending",
    )
    asked: list[list[str]] = []

    async def recent(
        session: AsyncSession, cities: Any, since: datetime, vias: Any = ()
    ) -> list[FeedItem]:
        asked.append(list(cities or []))
        return [item]

    monkeypatch.setattr(run_sources, "recent_items", recent)
    ready = lf_settings(
        tool_feeds_find_companies=True,  # the feed as before PLAN-V27 (its A6 switch)
        property_daily_enabled=True,
        property_daily_username="someone",
        property_daily_password="something",
    )
    claude = FakeClaude()
    manager = make_lf_manager(claude, settings=ready)
    params = {
        "cities": ["Melbourne"],
        "triggers": ["lease_ending"],
        "since_days": 30,
        "sources": ["property_daily"],
    }
    estimate = await manager.estimate(RunCreate(app=APP, mode="discovery", params=params))
    assert (estimate.valid, estimate.slices, estimate.companies_expected) == (True, 0, 1)
    assert estimate.warnings[0] == (
        "Discovery makes no web search. It reads 1 new item from Property Daily, and "
        "researches up to 1 of them."
    )
    asked.clear()
    run_id = await start(manager, "discovery", params)
    row = await finished(manager, session_factory, run_id)

    assert (row.status, row.error) == ("done", None)
    assert "discover" not in claude.calls  # no web search for companies: free
    assert asked == [["Melbourne"]]
    events = await stored_json(session_factory, run_id)
    assert of_type(events, "plan_ready") == [{"slices": 0, "companies": 1, "labels": []}]
    assert of_type(events, "merged") == [{"candidates": 1, "unique": 1}]
    (lead,) = await leads_of(session_factory, run_id)
    assert lead.company_key == company_key("Sample Logistics Pty Ltd")
    shown = RunOut.model_validate(row)
    assert shown.leads_by_source == {"web": 0, "property_daily": 1, "arealytics": 0}
    signs = [score["trigger"] for score in lead.card["triggers"]]
    assert any(s["id"] == "lease_ending" and s["source_url"] == link for s in signs)
    async with session_factory() as session:
        noted = await session.scalar(
            select(func.count()).select_from(MemoryItem).where(MemoryItem.url == link)
        )
    assert noted == 0  # a tool's item is never a note Claude reads


async def test_a_run_that_names_a_tool_that_isnt_ready_is_refused(
    make_lf_manager: MakeLeadFinderManager,
) -> None:
    manager = make_lf_manager(FakeClaude(), settings=lf_settings(tool_feeds_find_companies=True))
    with pytest.raises(Problem) as refused:
        await start(manager, "discovery", {**DISCOVERY, "sources": ["web", "property_daily"]})
    assert (refused.value.status, refused.value.code) == (422, "source_not_ready")


# --- No goal stops a run (PLAN-V20) -------------------------------------------------------------


async def test_a_run_researches_every_company_it_chose_whatever_good_leads_it_has(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """Before PLAN-V20 a goal of 2 good leads left 3 of the 5 companies unresearched. A page that
    was open before the change still sends `goal_leads`: it is accepted, and ignored."""
    claude = FakeClaude(scenario=sample_scenario())
    manager = make_lf_manager(claude, settings=lf_settings(run_company_concurrency=1))
    run_id = await start(manager, "discovery", {**DISCOVERY, "goal_leads": 2})
    row = await finished(manager, session_factory, run_id)

    assert (row.status, row.stop_reason) == ("done", None)
    assert row.counts["researched"] == 5  # every company it found
    assert row.counts["good"] >= 2  # it had its 2 good leads long before the last company
    assert row.counts["goal"] is None
    events = await stored_json(session_factory, run_id)
    assert [e for e in of_type(events, "company_skipped") if "goal" in e["reason"]] == []
    shown = RunOut.model_validate(row)
    assert shown.goal_leads is None


async def test_a_run_that_reaches_the_company_limit_ends_with_no_goal_sentence(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    # No target of its own: the default is pulled down to the limit of 2 (PLAN-V21 T1-4)
    params = {**DISCOVERY, "caps": {"max_companies": 2}}
    del params["target_companies"]
    run_id = await start(manager, "discovery", params)
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    assert row.counts["researched"] == 2
    assert row.stop_reason is None  # the others are counted as skipped, with a reason in the feed


async def test_a_run_that_reaches_the_money_limit_says_so_in_plain_words(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    """US$2 holds one discovery search (US$0.60 of its US$0.80 share), then not one company
    (each holds US$2 when it starts)."""
    manager = make_lf_manager(FakeClaude(scenario=sample_scenario()))
    params = {
        "cities": ["Melbourne"],
        "triggers": ["lease_ending"],
        "since_days": 30,
        "caps": {"run_cap_usd": "2.00"},
    }
    run_id = await start(manager, "discovery", params)
    row = await finished(manager, session_factory, run_id)

    assert row.status == "done"
    assert row.stop_reason == "The run reached its limit of US$2.00"
    events = await stored_json(session_factory, run_id)
    assert of_type(events, "cap_reached")[0]["kind"] == "run_cost"
