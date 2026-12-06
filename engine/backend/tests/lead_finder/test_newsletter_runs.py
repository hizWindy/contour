"""The newsletters' companies in a run (PLAN-V34 T3-3, choices 23 and 24). Made-up companies and
outlets only, the fake Claude, and an embedder that needs no model.

- Pure: the switch and its words, and the growth signs the Lead Finder gives the newsletters.
- On the test database:
  - a growth company a newsletter named comes into a run in its city while
    `newsletters_find_companies` is on, whichever tools the run picked, and faces the same checks
    (one in HubSpot, worked lately, is left out before research);
  - a property newsletter's company never comes into a run, but its research reads the record:
    the signed lease or move puts the company past the lead stage, "says property news", but only
    when the item names the lead's city (T3-5): one with no city never drops a company of the same
    name;
  - only an outlet switched on now feeds runs (T3-5);
  - the replay check (PLAN-V27 choice 27): with the newsletters on, a run takes at least as many
    companies that count as new.
"""

import json
import logging
import re
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.app import APP as LEAD_FINDER
from apps.lead_finder.params import DiscoveryParams
from apps.lead_finder.property import record_signs
from apps.lead_finder.rules import load_rules
from apps.lead_finder.run_sources import (
    NEWS_SLICE,
    feed_candidates,
    news_signs,
    picked_tools,
)
from apps.lead_finder.scoring import judge
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON, Decision
from apps.lead_finder.steps.discover import Found
from apps.lead_finder.steps.merge import Merged, merge
from apps.lead_finder.tables import Lead, company_key
from core.config import CEILINGS, EDITABLE_KEYS, Settings
from core.hubspot.matching import HubSpotMatch, clean_name
from core.hubspot.models import HubSpotCompany
from core.prefs.service import TEXT
from core.runs.schemas import RunCreate
from core.sources import reader
from core.sources.newsletters.find import FoundCompany, Item, save_found
from core.sources.newsletters.outlets import Outlet, OutletKind, OutletsFile
from core.sources.store import newsletter_ref
from core.sources.types import CompanyProperty, PropertyRecord, SourceChecks
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude, candidate, make_facts
from tests.lead_finder.test_lease_list import LIMITS, hubspot_of
from tests.lead_finder.test_quiet import _not_in_hubspot, _replay_set, choose

RULES = load_rules()
db = pytest.mark.integration
PUBLISHED: Final = datetime(2026, 10, 20, 22, 0, tzinfo=UTC)  # 21 Oct in Melbourne, before the run
ROBOTICS: Final = "Sample Robotics"
WORKED: Final = "Sample Worked"  # in our HubSpot copy, worked lately
BANK: Final = "Sample Bank"  # a property newsletter says it signed a lease


def outlet(name: str, kind: OutletKind = "growth") -> Outlet:
    return Outlet(
        id=f"sample_{name}",
        name=f"Sample {name.title()}",
        kind=kind,
        rss=f"https://{name}.example.test/feed",
        terms=f"https://{name}.example.test/terms",
        on=True,
    )


GROWTH = outlet("growth")
PROPERTY = outlet("property", "property")


@pytest.fixture(autouse=True)
def the_made_up_outlets_are_on(monkeypatch: pytest.MonkeyPatch) -> None:
    """The made-up outlets are the ones switched on: only those feed runs (T3-5)."""
    monkeypatch.setattr(
        reader, "newsletter_outlets", lambda: OutletsFile(outlets=[GROWTH, PROPERTY])
    )


def link_of(name: str) -> str:
    return f"https://news.example.test/{re.sub(r'[^a-z0-9]+', '-', name.lower())}"


async def in_the_news(
    session: AsyncSession,
    name: str,
    what: str,
    city: str | None,
    *,
    source: Outlet = GROWTH,
    happened: str | None = None,
) -> None:
    """A record of `name` as Claude's read of a newsletter's headline makes it (`find.py`)."""
    item = Item(
        number=1,
        id=uuid.uuid4(),
        outlet=source,
        title=f"News of {name}",
        summary="",
        link=link_of(name),
        published_at=PUBLISHED,
    )
    found = FoundCompany(
        item=item,
        name=name,
        key=clean_name(name),
        city=city,
        what=what,
        what_happened=happened or f"{name} will hire 200 people.",
        moves_on=None,
    )
    await save_found(session, [found], datetime.now(UTC))
    await session.commit()


def settings(news: bool = True) -> Settings:
    return lf_settings(newsletters_find_companies=news)


# --- Pure ----------------------------------------------------------------------------------------


def test_the_switch_is_on_by_default_and_a_person_can_change_both_settings() -> None:
    made = lf_settings()
    assert made.newsletters_find_companies is True
    assert made.newsletters_cap_usd == Decimal(1)
    assert {"newsletters_find_companies", "newsletters_cap_usd"} <= set(EDITABLE_KEYS)
    assert CEILINGS["newsletters_cap_usd"] == "hard_daily_cap_usd"
    assert TEXT["newsletters_find_companies"][0] == "Newsletters find companies"
    assert TEXT["newsletters_cap_usd"][0] == "Newsletters: daily limit (US$)"


def test_the_lead_finder_gives_its_growth_signs_and_each_fits_a_records_ref() -> None:
    labels = {trigger.id: trigger.label for trigger in RULES.criteria.triggers.every}
    signs = news_signs()
    assert [sign for sign, _ in signs] == list(RULES.criteria.score.growth_signs)
    assert all(label == labels[sign] for sign, label in signs)
    assert LEAD_FINDER.news_signs is news_signs
    longest_outlet = "a" * 30  # an outlet's id has 30 characters at most
    assert all(len(newsletter_ref(longest_outlet, sign)) <= 64 for sign, _ in signs)
    with pytest.raises(ValueError, match="pattern"):
        Outlet(id="a" * 31, name="Too Long", kind="growth")


def news_of_a_move(city: str | None) -> PropertyRecord:
    """A property newsletter's "signed a lease" item, as `find.py` saves it: a move record."""
    return PropertyRecord(
        source="newsletter",
        kind="move",
        company=BANK,
        city=city,
        summary="It signed a lease for 3,000 sqm (Sample Property).",
        url=link_of(BANK),
        published_on=date(2026, 10, 21),
        read_at=PUBLISHED,
    )


@pytest.mark.parametrize(
    ("city", "past"),
    [(None, False), ("Sydney", False), ("Melbourne", True)],
    ids=["no-city", "another-city", "its-city"],
)
def test_property_news_counts_only_when_it_names_the_leads_city(
    city: str | None, past: bool
) -> None:
    """T3-5: a national item with no city may be about a company of the same name elsewhere, so
    only one that names the lead's city puts it past the lead stage."""
    found = CompanyProperty(
        records=[news_of_a_move(city)],
        checked=SourceChecks(property_daily="off", arealytics="off"),  # the tools don't matter
    )
    today = date(2026, 10, 26)
    facts = record_signs(make_facts(triggers=[]), found, [], "Melbourne", RULES, today)
    verdict = judge(facts, HubSpotMatch(status="new"), RULES, today)
    assert (facts.expected_move.stage == "committed") is past
    left_out = verdict.excluded.reason_id if verdict.excluded else None
    assert (left_out == "past_stage") is past


# --- The feed, on the test database --------------------------------------------------------------


async def a_morning_of_news(session: AsyncSession) -> None:
    await in_the_news(session, ROBOTICS, "fast_growth", "Perth")
    await in_the_news(session, "Sample Harbour Labs", "fast_growth", "Sydney")
    await in_the_news(session, "Sample Raise Co", "capital_raise", "Perth")
    await in_the_news(session, "Sample Nowhere Co", "fast_growth", None)  # no city said
    await in_the_news(session, BANK, "move", "Perth", source=PROPERTY)


@db
@pytest.mark.parametrize(
    ("news", "cities", "triggers", "found"),
    [
        (True, ["Perth"], ["fast_growth"], [ROBOTICS]),
        (False, ["Perth"], ["fast_growth"], []),  # the switch is off
        (True, ["Sydney"], ["fast_growth"], ["Sample Harbour Labs"]),  # its own city only
        (True, ["Perth"], ["fast_growth", "capital_raise"], ["Sample Raise Co", ROBOTICS]),
        (True, ["Adelaide"], ["fast_growth"], []),
    ],
    ids=["perth", "off", "sydney", "two-signs", "no-news-here"],
)
async def test_a_growth_company_comes_into_a_run_in_its_city_behind_the_switch(
    session: AsyncSession, news: bool, cities: list[str], triggers: list[str], found: list[str]
) -> None:
    await a_morning_of_news(session)
    chosen = settings(news)
    params = DiscoveryParams(cities=cities, triggers=triggers, since_days=30, sources=["web"])
    tools = picked_tools(params, chosen)
    assert tools == []  # not a tool: the web-only run still takes them in
    companies = await feed_candidates(
        session, params, RULES, tools, datetime.now(UTC), settings=chosen
    )
    assert sorted(company.name for company in companies) == found
    assert BANK not in [company.name for company in companies]  # property news: never
    for company in companies:
        assert company.slice_id == NEWS_SLICE
        assert company.url == link_of(company.name)
        assert company.what_happened == f"{company.name} will hire 200 people (Sample Growth)."
        assert company.published == "2026-10-21"


@db
async def test_an_outlet_switched_off_feeds_no_run(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """T3-5: only the records of an outlet switched on now come into runs. A wrong outlets file
    brings none, with a line in the log."""
    await in_the_news(session, ROBOTICS, "fast_growth", "Perth")
    since = datetime.now(UTC) - timedelta(days=1)

    async def news() -> list[str]:
        found = await reader.recent_items(session, ["Perth"], since, vias=["rss"])
        return [item.company for item in found]

    assert await news() == [ROBOTICS]
    off = GROWTH.model_copy(update={"on": False})
    monkeypatch.setattr(reader, "newsletter_outlets", lambda: OutletsFile(outlets=[off, PROPERTY]))
    assert await news() == []

    def broken() -> OutletsFile:
        raise ValueError("two outlets have the same id: sample_growth")

    monkeypatch.setattr(reader, "newsletter_outlets", broken)
    with caplog.at_level(logging.WARNING, logger=reader.__name__):
        assert await news() == []
    logged = [
        each for each in caplog.records if each.getMessage() == "newsletter_outlets_unreadable"
    ]
    assert len(logged) == 1


@db
async def test_a_national_run_takes_each_growth_company_with_its_city(
    session: AsyncSession,
) -> None:
    await a_morning_of_news(session)
    params = DiscoveryParams(cities=["Australia"], triggers=["fast_growth"], sources=["web"])
    companies = await feed_candidates(
        session, params, RULES, [], datetime.now(UTC), settings=settings()
    )
    assert sorted((company.name, company.city) for company in companies) == [
        ("Sample Harbour Labs", "Sydney"),
        ("Sample Nowhere Co", None),  # a national run takes one with no city
        (ROBOTICS, "Perth"),
    ]


@db
@pytest.mark.parametrize("news", [True, False], ids=["on", "off"])
async def test_the_estimate_counts_the_newsletters_companies_apart(
    make_lf_manager: MakeLeadFinderManager, session: AsyncSession, news: bool
) -> None:
    await a_morning_of_news(session)
    manager = make_lf_manager(FakeClaude(), settings=settings(news), embedder=FakeEmbedder())
    params = {"cities": ["Perth"], "triggers": ["fast_growth"], "since_days": 30}
    estimate = await manager.estimate(RunCreate(app=APP, mode="discovery", params=params))
    assert estimate.valid
    said = "The newsletters found 1 company in the run's places. Each faces the same checks."
    assert (said in estimate.warnings) is news
    assert not any("new item" in line for line in estimate.warnings)  # no tool's items


# --- Whole runs ----------------------------------------------------------------------------------


async def worked_lately(session: AsyncSession, name: str) -> None:
    """Our HubSpot copy has the company, worked last month: a Find new leads run leaves it out."""
    session.add(
        HubSpotCompany(
            hubspot_id="951",
            name=f"{name} Pty Ltd",
            source="export",
            last_activity=datetime(2026, 9, 20, tzinfo=UTC),
        )
    )
    await session.commit()


async def run(manager: Any, factory: async_sessionmaker[AsyncSession], city: str = "Perth") -> Any:
    params = {
        "cities": [city],
        "triggers": ["fast_growth"],
        "since_days": 30,
        "sources": ["web"],
        "target_companies": 5,
    }
    started = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=90)
    return await run_row(factory, started.id)


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


async def leads_of(factory: async_sessionmaker[AsyncSession], run_id: Any) -> list[Lead]:
    async with factory() as session:
        return list(await session.scalars(select(Lead).where(Lead.run_id == run_id)))


@db
@pytest.mark.parametrize("news", [True, False], ids=["on", "off"])
async def test_a_run_researches_a_newsletters_new_company_and_leaves_out_one_hubspot_worked(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    news: bool,
) -> None:
    await in_the_news(session, ROBOTICS, "fast_growth", "Perth")
    await in_the_news(session, WORKED, "fast_growth", "Perth")
    await worked_lately(session, WORKED)
    claude = FakeClaude()
    row = await run(
        make_lf_manager(claude, settings=settings(news), embedder=FakeEmbedder()), session_factory
    )

    assert (row.status, row.error) == ("done", None)
    events = await stored_json(session_factory, row.id)
    [plan] = of_type(events, "plan_ready")
    assert plan["companies"] == (2 if news else 0)  # from the newsletters, before any search
    leads = await leads_of(session_factory, row.id)
    assert [lead.company for lead in leads] == ([ROBOTICS] if news else [])
    assert claude.requests_for(WORKED) == []  # never researched, whatever the switch
    if not news:
        return
    skipped = of_type(events, "company_skipped")
    assert {"name": "1 company", "reason": IN_HUBSPOT_REASON, "count": 1} in skipped
    [lead] = leads  # it keeps the sign it was found with, as any search's (PLAN-V21 T1-8)
    signs = [s for s in lead.card["facts"]["triggers"] if s["source_url"] == link_of(ROBOTICS)]
    assert [(sign["id"], sign["label"]) for sign in signs] == [("fast_growth", "estimated")]
    # Its sentence reaches the research's answer form only as discovery's note, as a web search's
    # or a feed item's does: one JSON line of data
    lines = [
        line
        for call in claude.requests
        for line in call.prompt.splitlines()
        if link_of(ROBOTICS) in line
    ]
    assert lines and all(json.loads(line)["angle"] == "discovery" for line in lines)


@db
async def test_a_property_newsletters_company_comes_into_no_run_but_its_research_reads_it(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    signed = "It signed a lease for 4,000 sqm in Melbourne."
    await in_the_news(session, BANK, "lease", "Melbourne", source=PROPERTY, happened=signed)
    first = await run(
        make_lf_manager(FakeClaude(), embedder=FakeEmbedder()), session_factory, "Melbourne"
    )
    [plan] = of_type(await stored_json(session_factory, first.id), "plan_ready")
    assert plan["companies"] == 0  # the property news brings no company in
    assert await leads_of(session_factory, first.id) == []

    web = FakeClaude(
        scenario={("fast_growth", "Melbourne"): [candidate(BANK, "fast_growth")]}  # in Melbourne
    )
    second = await run(make_lf_manager(web, embedder=FakeEmbedder()), session_factory, "Melbourne")
    [lead] = await leads_of(session_factory, second.id)  # the web found it: it is researched
    move = lead.card["facts"]["expected_move"]
    assert move["stage"] == "committed"  # past the lead stage
    assert move["evidence"] == (
        "It signed a lease for 4,000 sqm in Melbourne (Sample Property), says property news"
    )
    assert move["source_url"] == link_of(BANK)
    records = (lead.card.get("property") or {}).get("records") or []
    assert all(record["source"] != "newsletter" for record in records)  # the tools' only


@db
async def test_property_news_with_no_city_never_drops_a_company_of_the_same_name(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    """T3-5: a national property newsletter says Sample Bank signed a lease, with no city. The
    Sample Bank the web finds in Melbourne may be another company, so it stays a lead."""
    signed = "It signed a lease for 3,000 sqm."
    await in_the_news(session, BANK, "lease", None, source=PROPERTY, happened=signed)
    web = FakeClaude(scenario={("fast_growth", "Melbourne"): [candidate(BANK, "fast_growth")]})
    done = await run(make_lf_manager(web, embedder=FakeEmbedder()), session_factory, "Melbourne")

    [lead] = await leads_of(session_factory, done.id)
    move = lead.card["facts"]["expected_move"]
    assert move["stage"] != "committed"
    assert "says property news" not in (move.get("evidence") or "")
    assert (lead.card.get("excluded") or {}).get("reason_id") != "past_stage"


# --- The replay check (PLAN-V27 choice 27) -------------------------------------------------------

REPLAY = DiscoveryParams(cities=["Melbourne"], triggers=["fast_growth"], sources=["web"])
# A morning's growth news, shaped like the replay set: new, maybes, quiet in HubSpot (not worked
# for 12 months, so they count as new), worked lately, and open deals. Names apart, so none merge.
NEWS_REPLAY: Final = {
    "Aster Quay Logistics": "new",
    "Bramble Peak Software": "new",
    "Kestrel Dawn Labs": "new",
    "Marlow Tide Consulting": "maybe",
    "Nettle Grove Systems": "quiet",
    "Opal Ridge Analytics": "worked",
    "Pewter Lane Robotics": "open",
}


async def replay_world(
    session: AsyncSession,
) -> tuple[list[Merged], dict[str, HubSpotMatch], dict[str, date | None]]:
    """The replay set's 52 web companies, and the morning's growth news in our copy."""
    web, matches, activity = _replay_set()
    for number, (name, kind) in enumerate(NEWS_REPLAY.items(), start=1):
        await in_the_news(session, name, "fast_growth", "Melbourne")
        match, last = hubspot_of(kind, f"n{number}")
        matches[company_key(name)] = match
        if match.hubspot_id is not None:
            activity[match.hubspot_id] = last
    return web, matches, activity


def chosen(
    web: list[Merged],
    found: list[Found],
    matches: dict[str, HubSpotMatch],
    activity: dict[str, date | None],
    limit: int,
) -> Decision:
    return choose([*web, *merge(found)], matches, activity, new_only=True, limit=limit)


@db
@pytest.mark.parametrize("limit", LIMITS)
async def test_the_replay_check_takes_at_least_as_many_new_companies_with_the_newsletters(
    session: AsyncSession, limit: int
) -> None:
    """`choose` on the replay set, with the newsletters off and on. Every company a run takes
    counts as new (PLAN-V27 choice 3), and the newsletters only add to them: as many or more at
    every limit, none worked lately or with an open deal, and as many not in HubSpot at all (more
    with room under the limit). Here the news is older than the web's finds, so it ranks after
    them. At a run's limit, a fresher quiet HubSpot company a newsletter found could take a
    brand-new web company's place, as the lease list's can (PLAN-V34 T3-1): TBC with A4."""
    web, matches, activity = await replay_world(session)
    found = await feed_candidates(
        session, REPLAY, RULES, [], datetime.now(UTC), settings=settings()
    )
    assert sorted(company.name for company in found) == sorted(NEWS_REPLAY)
    before = chosen(web, [], matches, activity, limit)
    after = chosen(web, found, matches, activity, limit)
    assert len(after.chosen) >= len(before.chosen)
    for company in after.chosen:
        match = matches[company.key]
        assert match.status != "open_deal"
        last = activity.get(match.hubspot_id) if match.hubspot_id else None
        assert last is None or last < date(2025, 11, 24)
    taken = {company.name for company in after.chosen}
    assert not {"Opal Ridge Analytics", "Pewter Lane Robotics"} & taken
    assert _not_in_hubspot(after, matches) >= _not_in_hubspot(before, matches)
    if after.over_limit_count == 0:  # every company it kept is researched
        assert _not_in_hubspot(after, matches) > _not_in_hubspot(before, matches)
