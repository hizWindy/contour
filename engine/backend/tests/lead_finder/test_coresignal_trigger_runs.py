"""Core Signal as a trigger in a run (PLAN-V30 T2-2, choice 14), on the test database with the fake
Claude, the fake Core Signal and an embedder that needs no model: free, and the same every time.

What it proves (the plan's "Done when"): a run in Sydney finds growing companies through the fake
search, reads only the top 10, drops those already in HubSpot before research, marks each "Found by
Core Signal" with its sign, and counts them in the feed. A run with the source off is unchanged.
Also: a company read this month is never paid for again, a known lead or one seen past the lead
stage is left out before research, no key is one line in the feed, and the run's Core Signal
credits stop the reads.

Integration: runs, events, searches, leads, memory and the growth snapshots.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import research as research_module
from apps.lead_finder.context import CreditMeter
from apps.lead_finder.coresignal_company import SOURCE_URL
from apps.lead_finder.coresignal_trigger import (
    NO_GROWTH,
    NO_KEY,
    PAST_STAGE,
    find_growing,
    known_words,
)
from apps.lead_finder.rules import LeadFinderRules, load_rules
from apps.lead_finder.scoring import PAST_STAGE_CHECK, RuleCheck
from apps.lead_finder.steps import graph
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON
from apps.lead_finder.tables import Lead
from core.config import Settings
from core.coresignal.errors import (
    CoreSignalError,
    CoreSignalOutOfCredits,
    CoreSignalTimeout,
    CoreSignalUnavailable,
)
from core.coresignal.growth import save_snapshot
from core.coresignal.models import CompanyGrowth, CoreSignalCall
from core.coresignal.record import read_record
from core.hubspot.models import HubSpotCompany
from tests.core.coresignal_fake import (
    FLAT,
    GROWING,
    KEY,
    FakeCoreSignal,
    company_answer,
    rules_with_coresignal,
    rules_with_trigger,
    rules_without_coresignal,
    site_of,
)
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead
from tests.lead_finder.samples import FakeClaude, candidate

pytestmark = pytest.mark.integration

SYDNEY = {
    "cities": ["Sydney"],
    "triggers": ["fast_growth"],
    "since_days": 30,
    "target_companies": 5,  # the least a run may ask for
}
RULES = rules_with_trigger(load_rules())
WORDS = ("One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten")
NEW = [f"Sample Growing {word}" for word in WORDS[:6]]
IN_HUBSPOT = "Sample Hubspotted"  # growing, but our HubSpot copy has its website
FLAT_NAMES = [f"Sample Flat {word}" for word in WORDS[:3]]
LATE = ["Sample Later One", "Sample Later Two"]  # growing, but 11th and 12th in the search


def search_order() -> list[tuple[int, str, bool]]:
    """The fake search's 12 companies, in its order: (id, name, growing)."""
    names = [
        *((name, True) for name in NEW[:2]),
        (IN_HUBSPOT, True),
        *((name, True) for name in NEW[2:]),
        *((name, False) for name in FLAT_NAMES),
        *((name, True) for name in LATE),
    ]
    return [(7001 + index, name, growing) for index, (name, growing) in enumerate(names)]


def fake_core_signal(**options: Any) -> FakeCoreSignal:
    order = search_order()
    companies = {
        company_id: company_answer(company_id, name, counts=GROWING if growing else FLAT)
        for company_id, name, growing in order
    }
    return FakeCoreSignal(
        answers={},
        companies=companies,
        search_ids=[company_id for company_id, _, _ in order],
        job_ids=[],  # no job ads: the research's office roles search finds none (T2-4)
        **options,
    )


@pytest.fixture
def core_signal(monkeypatch: pytest.MonkeyPatch) -> FakeCoreSignal:
    """The fake Core Signal for the run's trigger and its research, with the trigger on."""
    fake = fake_core_signal()
    monkeypatch.setattr(graph, "get_coresignal", lambda settings: fake)
    monkeypatch.setattr(research_module, "get_coresignal", lambda settings: fake)
    use_rules(monkeypatch, RULES)
    return fake


def use_rules(monkeypatch: pytest.MonkeyPatch, rules: LeadFinderRules) -> None:
    monkeypatch.setattr(graph, "load_rules", lambda: rules)


async def in_hubspot(session: AsyncSession) -> None:
    """Our HubSpot copy has the company with Sample Hubspotted's website, worked lately."""
    session.add(
        HubSpotCompany(
            hubspot_id="901",
            name="Sample Hubspotted Pty Ltd",
            domain=site_of(IN_HUBSPOT),
            source="export",
            last_activity=datetime(2026, 9, 1, tzinfo=UTC),  # worked: not quiet (PLAN-V27)
        )
    )
    await session.commit()


async def run(
    manager: Any, factory: async_sessionmaker[AsyncSession], params: dict[str, Any] = SYDNEY
) -> Any:
    started = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=90)
    return await run_row(factory, started.id)


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


def problems(events: list[dict[str, Any]]) -> list[str]:
    return [item["message"] for item in of_type(events, "problem")]


async def leads_of(factory: async_sessionmaker[AsyncSession], run_id: Any) -> list[Lead]:
    async with factory() as session:
        return list(await session.scalars(select(Lead).where(Lead.run_id == run_id)))


async def test_a_sydney_run_finds_growing_companies_and_researches_the_new_ones(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    core_signal: FakeCoreSignal,
) -> None:
    await in_hubspot(session)
    claude = FakeClaude()
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    row = await run(manager, session_factory)
    assert (row.status, row.error) == ("done", None)

    # One free search, then only the top 10 read, for the trigger and this run
    trigger = [call for call in core_signal.asked if call.purpose == "trigger"]
    assert [call.kind for call in trigger] == ["search"] + ["collect"] * 10
    assert {call.run_id for call in trigger} == {row.id}
    assert [int(call.what) for call in trigger[1:]] == [7001 + n for n in range(10)]
    assert core_signal.credits_used == 140  # the research read the snapshots, free
    search = trigger[0].what
    assert "Sydney" in search and IN_HUBSPOT not in search and site_of(IN_HUBSPOT) not in search

    # The feed counts them, and who was left out
    events = await stored_json(session_factory, row.id)
    assert "Found by Core Signal: 7" in problems(events)
    skipped = of_type(events, "company_skipped")
    assert {"name": "3 companies", "reason": NO_GROWTH, "count": 3} in skipped
    assert {"name": "1 company", "reason": IN_HUBSPOT_REASON, "count": 1} in skipped

    # The one already in HubSpot is never researched; the six new ones are, each with its sign
    assert claude.requests_for(IN_HUBSPOT) == []
    leads = await leads_of(session_factory, row.id)
    assert sorted(lead.company for lead in leads) == sorted(NEW)
    for lead in leads:
        signs = [
            sign for sign in lead.card["facts"]["triggers"] if sign["source_url"] == SOURCE_URL
        ]
        assert [sign["id"] for sign in signs] == ["fast_growth"], lead.company
        assert signs[0]["label"] == "confirmed"
        assert signs[0]["what_happened"] == (
            "Found by Core Signal: its headcount grew 30% in 12 months (100 to 130)."
        )
        assert lead.card["growth"]["headcount_now"] == 130  # the Growth part, from the snapshot
        scored = [score["trigger"]["id"] for score in lead.card["triggers"]]
        assert "fast_growth" in scored
        assert not any(
            score["from_search"]
            for score in lead.card["triggers"]
            if score["trigger"]["source_url"] == SOURCE_URL
        )
    assert row.counts["by_source"]["core_signal"] == 6
    plan = of_type(events, "plan_ready")[0]
    assert plan["companies"] == 7

    # Each paid read is the company's snapshot for the month
    async with session_factory() as db:
        kept = list(await db.scalars(select(CompanyGrowth)))
    assert len(kept) == 10 and {item.purpose for item in kept} == {"trigger"}
    assert core_signal.closed


async def test_a_second_run_this_month_pays_only_for_companies_it_hasnt_read(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    core_signal: FakeCoreSignal,
) -> None:
    await in_hubspot(session)
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    await run(manager, session_factory)
    again = await run(manager, session_factory)
    assert again.status == "done"

    paid = [int(call.what) for call in core_signal.asked if call.kind == "collect"]
    assert paid == [7001 + n for n in range(10)] + [7011, 7012]  # only the two never read
    assert core_signal.credits_used == 140 + 28
    events = await stored_json(session_factory, again.id)
    # The six researched minutes ago are left out before research; the one in HubSpot and the
    # two new ones are found
    assert "Found by Core Signal: 3" in problems(events)
    days = lf_settings().memory_fresh_days
    assert {"name": "6 companies", "reason": known_words(days), "count": 6} in of_type(
        events, "company_skipped"
    )
    leads = await leads_of(session_factory, again.id)
    assert sorted(lead.company for lead in leads) == sorted(LATE)


async def test_a_company_a_saved_lead_showed_past_the_lead_stage_is_left_out(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    core_signal: FakeCoreSignal,
) -> None:
    past = make_lead(
        NEW[0],
        domain=site_of(NEW[0]),
        result="watch",
        checks=[RuleCheck(rule=PAST_STAGE_CHECK, outcome="flag", detail="Past the lead stage")],
        created_at=datetime.now(UTC) - timedelta(days=60),  # not fresh, but inside 18 months
    )
    await add_all(session, past)
    claude = FakeClaude()
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    events = await stored_json(session_factory, row.id)
    assert {"name": "1 company", "reason": PAST_STAGE, "count": 1} in of_type(
        events, "company_skipped"
    )
    assert "Found by Core Signal: 6" in problems(events)  # 7 growing, less the one past the stage
    assert claude.requests_for(NEW[0]) == []


async def test_a_company_an_older_snapshot_shows_is_in_hubspot_by_its_website_is_never_read(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    """Sample Hubspotted was read in September, before our HubSpot copy had it: its snapshot
    keeps no HubSpot id. Its website is in our copy now, so the trigger skips it unread, by the
    privacy rule's own test, and pays for the next one instead (PLAN-V30's review)."""
    await in_hubspot(session)
    order = search_order()
    hubspotted = next(company_id for company_id, name, _ in order if name == IN_HUBSPOT)
    await save_snapshot(
        session,
        domain=site_of(IN_HUBSPOT),
        record=read_record(company_answer(hubspotted, IN_HUBSPOT)),
        purpose="trigger",
        read_at=datetime(2026, 9, 10, tzinfo=UTC),
    )
    await session.commit()
    fake = fake_core_signal()

    result = await find_growing(
        fake, session_factory, RULES, lf_settings(), ["Sydney"], CreditMeter(280), datetime.now(UTC)
    )

    paid = [int(call.what) for call in fake.asked if call.kind == "collect"]
    assert hubspotted not in paid and len(paid) == 10
    assert result.in_hubspot == 1
    assert IN_HUBSPOT not in {found.name for found in result.found}


async def test_a_run_with_the_trigger_off_is_unchanged(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    core_signal: FakeCoreSignal,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    use_rules(monkeypatch, rules_without_coresignal(load_rules()))  # Core Signal isn't listed
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert row.status == "done"
    assert core_signal.asked == []
    events = await stored_json(session_factory, row.id)
    assert not any("Core Signal" in message for message in problems(events))
    assert of_type(events, "plan_ready")[0]["companies"] == 0
    assert "core_signal" not in row.counts["by_source"]
    async with session_factory() as db:
        assert list(await db.scalars(select(CompanyGrowth))) == []


async def test_without_a_key_the_feed_says_so_once_and_the_run_goes_on(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    core_signal: FakeCoreSignal,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(graph, "get_coresignal", lambda settings: None)
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert row.status == "done"
    events = await stored_json(session_factory, row.id)
    assert problems(events).count(NO_KEY) == 1
    assert core_signal.asked == []


async def test_the_runs_core_signal_credits_stop_the_reads(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    core_signal: FakeCoreSignal,
) -> None:
    settings: Settings = lf_settings(coresignal_max_credits_per_run=28)  # two companies
    manager = make_lf_manager(FakeClaude(), settings=settings, embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert row.status == "done"
    assert [call.kind for call in core_signal.asked if call.purpose == "trigger"] == [
        "search",
        "collect",
        "collect",
    ]
    events = await stored_json(session_factory, row.id)
    assert (
        "This run has used its 28 Core Signal credits, so Core Signal stopped reading after "
        "2 companies." in problems(events)
    )
    assert "Found by Core Signal: 2" in problems(events)


LOST = "The connection was lost after the request was sent."


@pytest.mark.parametrize(
    ("failure", "kept"),
    [
        (
            CoreSignalError(
                "Core Signal had a problem", "Error 502.", status=502, maybe_charged=True
            ),
            14,
        ),
        (CoreSignalError("Core Signal is busy", "Later.", status=503, maybe_charged=True), 14),
        (CoreSignalUnavailable("Core Signal can't be reached", LOST, maybe_charged=True), 14),
        (CoreSignalTimeout("Core Signal took too long", "It didn't answer in time."), 14),
        (CoreSignalOutOfCredits("Core Signal has no credits left", "Used up.", status=402), 0),
        (CoreSignalUnavailable("Core Signal can't be reached", "Never sent."), 0),
    ],
)
async def test_a_failed_read_that_may_have_been_charged_keeps_its_credits_in_the_runs_meter(
    session_factory: async_sessionmaker[AsyncSession], failure: CoreSignalError, kept: int
) -> None:
    """PLAN-V30's review: a 5xx, a timeout or a connection lost after the request was sent may
    have been charged, so the trigger's read keeps its 14 credits in the run's meter, as the
    research's read does, and one run can't go past its Core Signal credits. The reads stop
    there. A refusal, or a request that never left, wasn't charged: its credits go back."""
    fake = fake_core_signal(failure=failure, failing={"collect"})  # the free search answers
    credits = CreditMeter(280)

    result = await find_growing(
        fake, session_factory, RULES, lf_settings(), ["Sydney"], credits, datetime.now(UTC)
    )

    assert fake.kinds() == ["search", "collect"]  # one try, and no other company is read
    assert credits.used == kept
    assert (result.read, result.found) == (0, [])
    assert result.problem == f"{failure.title}. Core Signal stopped reading after 0 companies."


# --- The live app has the key (PLAN-V30 S1): the rules alone switch Core Signal on ---------------


def shape(events: list[dict[str, Any]]) -> list[tuple[str, Any]]:
    """What a run's feed said, with no names and no timing: each event's type, and the words of
    each line that isn't about one company."""
    said: list[tuple[str, Any]] = []
    for event in events:
        kind, data = event["type"], event["data"]
        if kind in ("progress", "run_started", "run_finished"):
            continue
        said.append((kind, data.get("message") or data.get("reason") or data.get("count")))
    return said


async def test_a_key_alone_changes_no_run(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The live app has Core Signal's key (the plan's Log, S1). While the rules list Core Signal
    nowhere (as shipped until 4 Dec 2026), a run with the key is a run without it: no client is
    made, nothing is asked, logged, paid for or kept, and its feed says the same."""
    made: list[Settings] = []
    fake = fake_core_signal()

    def a_client(settings: Settings) -> FakeCoreSignal:
        made.append(settings)
        return fake

    monkeypatch.setattr(graph, "get_coresignal", a_client)
    monkeypatch.setattr(research_module, "get_coresignal", a_client)
    use_rules(monkeypatch, rules_without_coresignal(load_rules()))  # Core Signal listed nowhere

    def web(name: str) -> FakeClaude:
        found = candidate(name, "fast_growth", city="Sydney")
        return FakeClaude(scenario={("fast_growth", "Sydney"): [found]})

    keyed = make_lf_manager(
        web("Sample Web Alpha"), settings=lf_settings(coresignal_api_key=KEY),
        embedder=FakeEmbedder(),
    )  # fmt: skip
    with_key = await run(keyed, session_factory)
    plain = make_lf_manager(web("Sample Web Beta"), embedder=FakeEmbedder())
    without = await run(plain, session_factory)

    assert (with_key.status, without.status) == ("done", "done")
    assert made == [] and fake.asked == [] and fake.credits_used == 0
    keyed_feed = shape(await stored_json(session_factory, with_key.id))
    plain_feed = shape(await stored_json(session_factory, without.id))
    assert keyed_feed == plain_feed
    assert not any("Core Signal" in str(words) for _, words in keyed_feed)
    assert with_key.counts["by_source"] == without.counts["by_source"]
    (lead,) = await leads_of(session_factory, with_key.id)
    assert lead.card["growth"] is None
    assert not [s for s in lead.card["facts"]["triggers"] if s["source_url"] == SOURCE_URL]
    async with session_factory() as db:
        assert list(await db.scalars(select(CompanyGrowth))) == []
        assert list(await db.scalars(select(CoreSignalCall))) == []


async def test_with_the_research_listed_but_not_the_trigger_no_search_is_made(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    core_signal: FakeCoreSignal,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`size.growth_sources` lists Core Signal and `trigger_sources` doesn't: the research reads
    each company's numbers, as before, and the run never searches or reads for the trigger."""
    use_rules(monkeypatch, rules_with_coresignal(load_rules()))
    claude = FakeClaude(
        # In Sydney: a page that puts it in another city leaves it out (PLAN-V36 T2-5)
        scenario={
            ("fast_growth", "Sydney"): [candidate("Sample Web Gamma", "fast_growth", city="Sydney")]
        }
    )
    row = await run(make_lf_manager(claude, embedder=FakeEmbedder()), session_factory)

    assert row.status == "done"
    assert [call.purpose for call in core_signal.asked] == ["research"]  # the company's read
    events = await stored_json(session_factory, row.id)
    assert not any("Found by Core Signal" in message for message in problems(events))
