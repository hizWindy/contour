"""The lease list's own switch (PLAN-V34 T3-1, choice 20).

Property Daily's lease list (leases of 500 m² and up that end in 12 to 36 months, read on Mondays)
brings companies into a run while `lease_list_finds_companies` is on, whatever
`tool_feeds_find_companies` says. Its news items (the daily emails) follow
`tool_feeds_find_companies` alone. Made-up companies only, no browser and no real Claude.

- Pure: which records count, the run's sources and tools, and the start check.
- On the test database: the feed for each pair of switches, three whole runs (with a stand-in
  memory model), and the replay check (PLAN-V27 choice 27).
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Final
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.params import DiscoveryParams, RunSource
from apps.lead_finder.rules import load_rules
from apps.lead_finder.run_sources import (
    check_sources,
    feed_candidates,
    feed_found,
    feed_vias,
    picked_tools,
    web_only,
)
from apps.lead_finder.steps.choose import Decision
from apps.lead_finder.steps.discover import Found
from apps.lead_finder.steps.merge import Merged, merge
from apps.lead_finder.steps.plan import web_picked
from apps.lead_finder.tables import Lead, company_key
from core.api.errors import Problem
from core.config import EDITABLE_KEYS, Settings
from core.hubspot.matching import HubSpotMatch
from core.prefs.service import TEXT
from core.sources import store
from core.sources.property_daily.parse import Parsed
from core.sources.reader import recent_items
from core.sources.types import PropertyRecord
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, QuietSources, lf_settings
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude
from tests.lead_finder.test_quiet import _not_in_hubspot, _replay_set, choose, in_hubspot, maybe

RULES = load_rules()
MELBOURNE = ZoneInfo("Australia/Melbourne")
READY = {
    "property_daily_enabled": True,
    "property_daily_username": "someone",
    "property_daily_password": "something",
}
LEASE_LIST_CO: Final = "Sample Lease List Pty Ltd"
NEWS_ITEM_CO: Final = "Sample News Item Pty Ltd"
LOOKUP_CO: Final = "Sample Lookup Pty Ltd"
RUN = {"cities": ["Melbourne"], "triggers": ["lease_ending"], "since_days": 30}
BOTH: list[RunSource] = ["web", "property_daily"]

db = pytest.mark.integration


def switches(feeds: bool, lease: bool, *, ready: bool = True) -> Settings:
    return lf_settings(
        **(READY if ready else {}),
        tool_feeds_find_companies=feeds,
        lease_list_finds_companies=lease,
    )


# --- Pure ----------------------------------------------------------------------------------------


def test_both_switches_are_on_by_default_so_nothing_changes_on_deploy() -> None:
    settings = Settings(_env_file=None)
    assert settings.tool_feeds_find_companies is True
    assert settings.lease_list_finds_companies is True
    assert feed_vias(settings) == ("feed", "lease_endings")


def test_a_person_can_switch_it_and_reads_the_plans_words() -> None:
    assert "lease_list_finds_companies" in EDITABLE_KEYS
    label, words = TEXT["lease_list_finds_companies"]
    assert label == "The lease list finds companies"
    assert "12 to 36 months" in words and "news items" in words
    assert (
        TEXT["tool_feeds_find_companies"][0] == "Property Daily's news items become companies found"
    )


@pytest.mark.parametrize(
    ("feeds", "lease", "vias"),
    [
        (True, True, ("feed", "lease_endings")),
        (True, False, ("feed",)),
        (False, True, ("lease_endings",)),  # choice 20
        (False, False, ()),  # web only (PLAN-V27 choice 8)
    ],
)
def test_each_kind_of_record_follows_its_own_switch(
    feeds: bool, lease: bool, vias: tuple[str, ...]
) -> None:
    assert feed_vias(switches(feeds, lease)) == vias


@pytest.mark.parametrize(
    ("feeds", "lease", "saved", "used"),
    [
        (True, True, ["property_daily"], ["property_daily"]),  # as saved, as before
        (True, False, ["property_daily"], ["property_daily"]),
        (False, True, ["property_daily"], ["web", "property_daily"]),  # the web comes back
        (False, True, BOTH, BOTH),
        (False, True, ["web"], ["web"]),  # Property Daily unticked: its lease list isn't read
        (False, True, None, None),
        (False, False, ["property_daily"], None),  # web only (PLAN-V27 choice 8)
        (False, False, BOTH, None),
    ],
)
def test_with_the_news_items_off_a_run_always_searches_the_web(
    feeds: bool, lease: bool, saved: list[RunSource] | None, used: list[RunSource] | None
) -> None:
    params = web_only(DiscoveryParams(sources=saved), switches(feeds, lease))
    assert params.sources == used
    assert web_picked(params) or feeds


@pytest.mark.parametrize(
    ("feeds", "lease", "ready", "saved", "tools"),
    [
        (False, True, True, None, ["property_daily"]),  # every ready tool
        (False, True, True, BOTH, ["property_daily"]),
        (False, True, True, ["property_daily"], ["property_daily"]),
        (False, True, True, ["web"], []),  # not picked on Start
        (False, True, False, BOTH, []),  # not ready: left out, and the run still starts
        (False, False, True, BOTH, []),  # web only
        (True, False, True, None, ["property_daily"]),  # the news items alone
    ],
)
def test_the_lease_list_is_read_only_from_a_ready_tool_the_run_picked(
    feeds: bool, lease: bool, ready: bool, saved: list[RunSource] | None, tools: list[str]
) -> None:
    settings = switches(feeds, lease, ready=ready)
    params = web_only(DiscoveryParams(sources=saved), settings)
    check_sources(params, settings)  # never refused while the news items are off
    assert picked_tools(params, settings) == tools


def test_with_the_news_items_on_a_tool_that_isnt_ready_is_still_refused() -> None:
    for lease in (True, False):
        with pytest.raises(Problem) as refused:
            check_sources(DiscoveryParams(sources=BOTH), switches(True, lease, ready=False))
        assert refused.value.code == "source_not_ready"


# --- The feed, on the test database --------------------------------------------------------------


def a_lease(company: str, number: int, published: date) -> Parsed:
    """A Melbourne lease that ends in two years: the lease_ending sign, however it came in."""
    today = datetime.now(UTC).date()
    record = PropertyRecord(
        source="property_daily",
        kind="lease",
        company=company,
        city="Melbourne",
        address=f"{number} Collins Street, Melbourne VIC 3000",
        lease_end=today + timedelta(days=730),
        published_on=published,
        summary=f"{company}'s lease at {number} Collins Street ends in two years.",
        url=f"https://www.spatialgroup.com.au/cgi-bin/report.cgi?id={number}",
        read_at=datetime.now(UTC),
    )
    return Parsed(record, f"report:{number}", uuid.uuid4().hex)


async def save_one_of_each(session: AsyncSession) -> None:
    """The same kind of lease by each way in: the lease list, a daily email and a lookup. The
    email is two days old, so a run whose news items count reads the new emails first."""
    old = datetime.now(MELBOURNE).date() - timedelta(days=2)
    await store.save_records(session, [a_lease(LEASE_LIST_CO, 101, old)], via=store.LEASE_LIST)
    await store.save_records(session, [a_lease(NEWS_ITEM_CO, 102, old)], via=store.NEWS_ITEMS)
    await store.save_records(session, [a_lease(LOOKUP_CO, 103, old)], via="lookup")
    await session.commit()


@db
@pytest.mark.parametrize(
    ("feeds", "lease", "found"),
    [
        (False, True, [LEASE_LIST_CO]),  # choice 20: the lease list, and no news item
        (False, False, []),  # neither: web only
        (True, False, [NEWS_ITEM_CO]),  # the news items alone: fewer rows, a person's choice
        (True, True, [LEASE_LIST_CO, NEWS_ITEM_CO]),  # the defaults: both, as before
    ],
)
async def test_each_switch_lets_in_its_own_records_and_a_lookup_never(
    session: AsyncSession, feeds: bool, lease: bool, found: list[str]
) -> None:
    await save_one_of_each(session)
    settings = switches(feeds, lease)
    params = web_only(DiscoveryParams(**RUN, sources=BOTH), settings)
    tools = picked_tools(params, settings)
    companies = await feed_candidates(
        session, params, RULES, tools, datetime.now(UTC), settings=settings
    )
    assert sorted(company.name for company in companies) == found


@db
@pytest.mark.parametrize(
    ("feeds", "lease", "found", "emails_read"),
    [
        (False, True, [LEASE_LIST_CO], 0),
        (False, False, [], 0),
        (True, True, [LEASE_LIST_CO, NEWS_ITEM_CO], 1),
    ],
    ids=["lease-list-only", "neither", "both"],
)
async def test_a_run_takes_in_only_the_companies_its_switches_let_in(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    quiet_sources: QuietSources,
    feeds: bool,
    lease: bool,
    found: list[str],
    emails_read: int,
) -> None:
    await save_one_of_each(session)
    manager = make_lf_manager(
        FakeClaude(), settings=switches(feeds, lease), embedder=FakeEmbedder()
    )
    params = {**RUN, "sources": BOTH, "target_companies": 5}
    run_id = (await manager.start(APP, "discovery", params)).id
    await wait_until_idle(manager, timeout=60)
    row = await run_row(session_factory, run_id)

    assert (row.status, row.error) == ("done", None)
    assert quiet_sources.feeds == emails_read  # the daily emails, read only while they count
    events = await stored_json(session_factory, run_id)
    plan = next(event["data"] for event in events if event["type"] == "plan_ready")
    assert plan["companies"] == len(found)  # from the feed, before any search
    assert plan["slices"] > 0  # and the web is searched
    async with session_factory() as reading:
        leads = (await reading.scalars(select(Lead).where(Lead.run_id == run_id))).all()
    assert sorted(lead.company for lead in leads) == found
    assert row.counts["by_source"].get("property_daily", 0) == len(found)


# --- The replay check (PLAN-V27 choice 27) -------------------------------------------------------

NOW = datetime.now(UTC)
LIMITS = [10, 20, 25, 50, 100]  # a run a person starts researches 20 companies at most
REPLAY = DiscoveryParams(cities=["Melbourne"], triggers=["lease_ending", "fast_growth"])
# The feed's companies, shaped like the replay set's: new, maybes, quiet in HubSpot (not worked
# for 12 months, so they count as new), worked lately, and open deals. Names apart, so none merge.
LEASE_LIST_REPLAY: Final = {
    "Aster Quay Logistics": "new",
    "Bramble Peak Software": "new",
    "Cobalt Reef Foods": "new",
    "Dune Arc Health": "maybe",
    "Ember Vale Engineering": "quiet",
    "Fable Rock Mining": "quiet",
    "Garnet Moss Energy": "worked",
    "Hollow Pine Media": "worked",
    "Iris Bay Freight": "open",
    "Juniper Crest Retail": "open",
}
NEWS_REPLAY: Final = {
    "Kestrel Dawn Labs": "new",
    "Lumen Fjord Studio": "new",
    "Marlow Tide Consulting": "maybe",
    "Nettle Grove Systems": "quiet",
    "Opal Ridge Analytics": "worked",
    "Pewter Lane Robotics": "open",
}


def hubspot_of(kind: str, hubspot_id: str) -> tuple[HubSpotMatch, date | None]:
    """A HubSpot match and its last activity day, as the replay set makes them."""
    if kind == "new":
        return HubSpotMatch(status="new"), None
    if kind == "maybe":
        return maybe(), None
    if kind == "open":
        return in_hubspot(hubspot_id, "open_deal"), date(2026, 10, 1)
    return in_hubspot(hubspot_id), date(2024, 6, 1) if kind == "quiet" else date(2026, 10, 1)


async def replay_world(
    session: AsyncSession,
) -> tuple[list[Merged], dict[str, HubSpotMatch], dict[str, date | None]]:
    """The replay set's 52 web companies, and the feed's in our copy of Property Daily."""
    web, matches, activity = _replay_set()
    number = 200
    for via, companies in ((store.LEASE_LIST, LEASE_LIST_REPLAY), (store.NEWS_ITEMS, NEWS_REPLAY)):
        for name, kind in companies.items():
            number += 1
            today = NOW.date()
            await store.save_records(session, [a_lease(name, number, today)], via=via)
            match, last = hubspot_of(kind, f"f{number}")
            matches[company_key(name)] = match
            if match.hubspot_id is not None:
                activity[match.hubspot_id] = last
    await session.flush()
    return web, matches, activity


async def feed_before(session: AsyncSession, settings: Settings) -> list[Found]:
    """The feed by today's rules, before choice 20: both kinds from one query while the news
    items' switch is on, and nothing while it is off."""
    if not settings.tool_feeds_find_companies:
        return []
    items = await recent_items(session, ["Melbourne"], NOW - timedelta(days=REPLAY.since_days))
    return feed_found(items, REPLAY, RULES)


async def feed_after(session: AsyncSession, settings: Settings) -> list[Found]:
    tools = picked_tools(REPLAY, settings)
    return await feed_candidates(session, REPLAY, RULES, tools, NOW, settings=settings)


def chosen(
    web: list[Merged],
    feed: list[Found],
    matches: dict[str, HubSpotMatch],
    activity: dict[str, date | None],
    limit: int,
) -> Decision:
    return choose([*web, *merge(feed)], matches, activity, new_only=True, limit=limit)


@db
@pytest.mark.parametrize("limit", LIMITS)
async def test_the_replay_check_chooses_the_same_companies_with_the_switches_as_they_ship(
    session: AsyncSession, limit: int
) -> None:
    """The plan's replay check: `choose` on the same companies with today's rules and with
    choice 20, both switches on as they ship. The same companies, so as many new ones."""
    web, matches, activity = await replay_world(session)
    settings = switches(True, True)
    before_feed = await feed_before(session, settings)
    after_feed = await feed_after(session, settings)
    assert len(before_feed) == len(LEASE_LIST_REPLAY) + len(NEWS_REPLAY)
    before = chosen(web, before_feed, matches, activity, limit)
    after = chosen(web, after_feed, matches, activity, limit)
    assert [company.key for company in after.chosen] == [company.key for company in before.chosen]
    assert _not_in_hubspot(after, matches) >= _not_in_hubspot(before, matches)


@db
@pytest.mark.parametrize("limit", LIMITS)
async def test_with_the_news_items_off_the_lease_list_still_brings_its_new_companies(
    session: AsyncSession, limit: int
) -> None:
    """A4 (PLAN-V27's A6) may switch the news items off. Before choice 20 that took the lease list
    out too. Now its companies still come in, and a run researches at least as many companies,
    each one that counts as new (PLAN-V27 choice 3). With room under the limit, more of them are
    not in HubSpot. At a run's limit, a quiet HubSpot company from the lease list can take the
    place of a brand-new web company, since a lease ending scores above a growth sign: TBC with A4.
    """
    web, matches, activity = await replay_world(session)
    settings = switches(False, True)
    found = await feed_after(session, settings)
    assert sorted(company.name for company in found) == sorted(LEASE_LIST_REPLAY)
    assert await feed_before(session, settings) == []
    before = chosen(web, [], matches, activity, limit)
    after = chosen(web, found, matches, activity, limit)
    assert len(after.chosen) >= len(before.chosen)
    if after.over_limit_count == 0:  # every company it kept is researched
        assert _not_in_hubspot(after, matches) > _not_in_hubspot(before, matches)
