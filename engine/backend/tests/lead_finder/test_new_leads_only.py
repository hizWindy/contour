"""New leads only (PLAN-V36 Part 2). Made-up companies only, the fake Claude, a fake HubSpot and
an embedder that needs no model.

- T2-1: `hubspot_quiet_months` is 0, so a HubSpot company nobody has worked for years is left out
  before research, and the feed counts it.
- T2-2: the live HubSpot check just before research: a company added since the last copy is left
  out and counted; HubSpot down or slow, the run carries on with the copy and says how old it is;
  no key, no lookup; nothing is ever written to HubSpot.
- T2-3: a run where 6 in 10 companies are in HubSpot sweeps on, past the old 4, until it has its
  target of new companies, and says why ("Sweep 5 of 8: looking for 2 more new companies.").
- T2-4: after each HubSpot copy the Lead Finder judges its saved leads' labels again, so a quiet
  lead leaves Results' default view; a failing step after the copy never changes the copy.
"""

import asyncio
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from typing import Any, Final, cast

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import hubspot_live
from apps.lead_finder.app import APP as LEAD_FINDER
from apps.lead_finder.hubspot_live import LIVE_REASON, copy_age
from apps.lead_finder.rules import load_rules
from apps.lead_finder.steps.choose import IN_HUBSPOT_REASON
from core.api.app import create_app
from core.config import Settings
from core.db.engine import get_session
from core.hubspot import client as hubspot_client
from core.hubspot.client import Filter, HubSpotUnavailable, Page
from core.hubspot.connection import after_sync
from core.hubspot.models import HubSpotCompany, HubSpotSync
from core.hubspot.sync import SyncOut, SyncRunner
from tests.core.hubspot_fake import FakeHubSpot
from tests.core.runs_fakes import run_row, stored_json, wait_until_idle
from tests.core.test_hubspot_sync import CountingEmbedder, contour
from tests.lead_finder.conftest import APP, MakeLeadFinderManager, lf_settings
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead
from tests.lead_finder.samples import FakeClaude, candidate
from tests.lead_finder.test_quiet import choose as choose_with
from tests.lead_finder.test_quiet import company, in_hubspot

RULES = load_rules()
SYNC_SETTINGS = Settings(_env_file=None)
db = pytest.mark.integration
OLD: Final = "Northwind Logistics"  # in our HubSpot copy, nobody has worked it since 2022
NEW: Final = "Sample Robotics"  # not in HubSpot


async def in_our_copy(
    session: AsyncSession, name: str, domain: str, *, last_activity: datetime | None, id_: str
) -> None:
    session.add(
        HubSpotCompany(
            hubspot_id=id_,
            name=f"{name} Pty Ltd",
            domain=domain,
            source="export",
            last_activity=last_activity,
        )
    )
    await session.commit()


def found(name: str, city: str = "Perth") -> Any:
    slug = name.lower().replace(" ", "")
    return candidate(name, "fast_growth", website=f"{slug}.example", city=city)


async def run(
    manager: Any,
    factory: async_sessionmaker[AsyncSession],
    *,
    city: str = "Perth",
    target: int = 5,
) -> Any:
    params = {
        "cities": [city],
        "triggers": ["fast_growth"],
        "since_days": 30,
        "sources": ["web"],
        "target_companies": target,
    }
    started = await manager.start(APP, "discovery", params)
    await wait_until_idle(manager, timeout=90)
    return await run_row(factory, started.id)


def of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == kind]


# --- T2-1: every HubSpot company is left out -----------------------------------------------------


def test_the_default_leaves_out_a_hubspot_company_nobody_has_worked_for_years() -> None:
    assert lf_settings().hubspot_quiet_months == 0
    years_ago, fresh = company("Years Ago Co"), company("Fresh Co")
    never = company("Never Worked Co")
    matches = {years_ago.key: in_hubspot("1"), never.key: in_hubspot("2")}
    activity = {"1": date(2021, 5, 1), "2": None}
    decision = choose_with(
        [years_ago, never, fresh],
        matches,
        activity,
        months=lf_settings().hubspot_quiet_months,
    )
    assert [c.name for c in decision.chosen] == ["Fresh Co"]
    assert sorted(decision.left_out_hubspot) == ["Never Worked Co", "Years Ago Co"]


@db
async def test_a_run_leaves_out_a_hubspot_company_nobody_has_worked_for_years(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    await in_our_copy(
        session,
        OLD,
        "northwindlogistics.example",
        last_activity=datetime(2022, 3, 1, tzinfo=UTC),
        id_="701",
    )
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(OLD), found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert (row.status, row.error) == ("done", None)
    assert claude.requests_for(OLD) == []  # never researched
    assert claude.requests_for(NEW) != []
    events = await stored_json(session_factory, row.id)
    skipped = of_type(events, "company_skipped")
    assert {"name": "1 company", "reason": IN_HUBSPOT_REASON, "count": 1} in skipped
    done = of_type(events, "company_done")
    assert [(d["name"], d["hubspot_status"]) for d in done] == [(NEW, "new")]


# --- T2-2: the live HubSpot check -----------------------------------------------------------------


ADDED: Final = "Harbour Analytics"  # added to HubSpot after our last copy


@pytest.fixture
def hubspot(monkeypatch: pytest.MonkeyPatch) -> FakeHubSpot:
    """HubSpot itself, with a key: the run's live check reaches this fake."""
    fake = FakeHubSpot()
    fake.add_company("801", name="Harbour Analytics Pty Ltd", domain="harbouranalytics.example")
    monkeypatch.setattr(hubspot_client, "get_hubspot", lambda settings=None: fake)
    return fake


async def a_copy_from(session: AsyncSession, ago: timedelta) -> None:
    session.add(
        HubSpotSync(
            mode="changes",
            trigger="schedule",
            status="done",
            started_at=datetime.now(UTC) - ago - timedelta(minutes=2),
            finished_at=datetime.now(UTC) - ago,
        )
    )
    await session.commit()


def problems(events: list[dict[str, Any]]) -> list[str]:
    """The feed's lines about HubSpot (others say Core Signal isn't connected, and so on)."""
    return [item["message"] for item in of_type(events, "problem") if "HubSpot" in item["message"]]


@pytest.mark.parametrize(
    ("ago", "words"),
    [
        (timedelta(seconds=20), "1 minute ago"),
        (timedelta(minutes=40), "40 minutes ago"),
        (timedelta(hours=1, minutes=5), "1 hour ago"),
        (timedelta(hours=18, minutes=30), "18 hours ago"),
        (timedelta(days=3, hours=2), "3 days ago"),
    ],
)
def test_the_copys_age_in_plain_words(ago: timedelta, words: str) -> None:
    now = datetime(2026, 12, 8, 9, tzinfo=UTC)
    assert copy_age(now - ago, now) == words


@db
async def test_a_company_added_to_hubspot_since_the_copy_is_left_out_and_counted(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    hubspot: FakeHubSpot,
) -> None:
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(ADDED), found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert (row.status, row.error) == ("done", None)
    assert claude.requests_for(ADDED) == []  # never researched
    assert claude.requests_for(NEW) != []
    events = await stored_json(session_factory, row.id)
    skipped = of_type(events, "company_skipped")
    assert {"name": "1 company", "reason": LIVE_REASON, "count": 1} in skipped
    assert [d["name"] for d in of_type(events, "company_done")] == [NEW]
    # One search a company, read only: nothing is written, and the client is closed
    assert hubspot.calls == ["search_companies", "search_companies"]
    assert hubspot.closed
    assert problems(events) == []


@db
async def test_hubspot_down_the_run_carries_on_with_the_copy_and_says_how_old_it_is(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    hubspot: FakeHubSpot,
) -> None:
    await a_copy_from(session, timedelta(hours=18, minutes=10))
    hubspot.fail["search_companies"] = [HubSpotUnavailable("HubSpot is down", "Try again later.")]
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(ADDED), found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert (row.status, row.error) == ("done", None)
    events = await stored_json(session_factory, row.id)
    assert sorted(d["name"] for d in of_type(events, "company_done")) == [ADDED, NEW]
    assert problems(events) == [
        "HubSpot couldn't be reached, so this run used the copy from 18 hours ago."
    ]
    assert hubspot.calls == ["search_companies"]  # the first failure ends the checks


class SlowHubSpot(FakeHubSpot):
    async def search_objects(
        self, object_type: Any, *, filters: Sequence[Filter], properties: Sequence[str], **more: Any
    ) -> Page:
        await asyncio.sleep(5)
        return await super().search_objects(
            object_type, filters=filters, properties=properties, **more
        )


@db
async def test_a_slow_hubspot_is_not_waited_for(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    slow = SlowHubSpot()
    monkeypatch.setattr(hubspot_client, "get_hubspot", lambda settings=None: slow)
    monkeypatch.setattr(hubspot_live, "LIVE_SECONDS", 0.05)
    await a_copy_from(session, timedelta(minutes=40))
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    assert (row.status, row.error) == ("done", None)
    events = await stored_json(session_factory, row.id)
    assert [d["name"] for d in of_type(events, "company_done")] == [NEW]
    assert problems(events) == [
        "HubSpot couldn't be reached, so this run used the copy from 40 minutes ago."
    ]


@db
async def test_with_no_hubspot_key_there_is_no_lookup_and_no_line(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    assert hubspot_client.get_hubspot(lf_settings()) is None  # the design's defaults: no key
    claude = FakeClaude(scenario={("fast_growth", "Perth"): [found(NEW)]})
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory)

    events = await stored_json(session_factory, row.id)
    assert [d["name"] for d in of_type(events, "company_done")] == [NEW]
    assert problems(events) == []
    assert all(item["reason"] != LIVE_REASON for item in of_type(events, "company_skipped"))


# --- T2-3: sweep until the target is met ----------------------------------------------------------


async def hubspot_has(session: AsyncSession, names: list[str]) -> None:
    for number, name in enumerate(names):
        session.add(
            HubSpotCompany(
                hubspot_id=str(900 + number),
                name=f"{name} Pty Ltd",
                domain=f"{name.lower().replace(' ', '')}.example",
                source="export",
                last_activity=datetime(2021, 6, 1, tzinfo=UTC),
            )
        )
    await session.commit()


@db
async def test_a_run_where_6_in_10_are_in_hubspot_sweeps_on_until_it_has_its_target(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    session: AsyncSession,
) -> None:
    """Each sweep finds 5 companies: 3 HubSpot has, 2 new. A target of 10 new companies takes 5
    sweeps, one more than the old most of 4, and the run stops sweeping once it has them."""
    known = [f"Known {sweep}{letter}" for sweep in range(1, 9) for letter in "abc"]
    await hubspot_has(session, known)
    found_in = {
        sweep: [
            *(found(f"Known {sweep}{letter}") for letter in "abc"),
            *(found(f"Fresh {sweep}{letter}") for letter in "ab"),
        ]
        for sweep in range(1, 9)
    }
    claude = FakeClaude(
        scenario={("fast_growth", "Perth"): found_in[1]},
        sweeps={(sweep, "fast_growth", "Perth"): found_in[sweep] for sweep in range(2, 9)},
    )
    manager = make_lf_manager(claude, settings=lf_settings(), embedder=FakeEmbedder())
    row = await run(manager, session_factory, target=10)

    assert (row.status, row.error) == ("done", None)
    events = await stored_json(session_factory, row.id)
    started = of_type(events, "sweep_started")
    assert [(e["sweep"], e["of"]) for e in started] == [(n, 8) for n in range(1, 6)]
    assert [e["wanted"] for e in started] == [None, 8, 6, 4, 2]
    assert row.counts["sweeps_done"] == 5  # it had its 10, so no sweep 6
    done = sorted(d["name"] for d in of_type(events, "company_done"))
    assert done == sorted(f"Fresh {sweep}{letter}" for sweep in range(1, 6) for letter in "ab")
    assert all(claude.requests_for(name) == [] for name in known)  # none researched
    skipped = of_type(events, "company_skipped")
    assert {"name": "15 companies", "reason": IN_HUBSPOT_REASON, "count": 15} in skipped


# --- T2-4: saved leads are judged again after each copy -------------------------------------------


@pytest.fixture
def leads_api(session: AsyncSession) -> FastAPI:
    application = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session

    application.dependency_overrides[get_session] = test_session
    return application


async def default_view(app: FastAPI) -> list[str]:
    """The companies Results lists by default: new and quiet leads (PLAN-V36 choice 7)."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as client:
        answer = await client.get(
            "/api/v1/lead-finder/leads", params={"hubspot_status": ["new", "quiet"]}
        )
    assert answer.status_code == 200, answer.text
    return [row["company"] for row in answer.json()["items"]]


@db
async def test_after_a_copy_a_quiet_lead_leaves_results_default_view(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    leads_api: FastAPI,
) -> None:
    quiet = make_lead("Sample Logistics", domain="samplelogistics.example")
    quiet.hubspot_status = "quiet"  # saved while the quiet rule was on
    fresh = make_lead("Sample Robotics", domain="samplerobotics.example")
    await add_all(session, quiet, fresh)
    await in_our_copy(
        session,
        "Sample Logistics",
        "samplelogistics.example",
        last_activity=datetime(2023, 4, 1, tzinfo=UTC),
        id_="811",
    )
    assert sorted(await default_view(leads_api)) == ["Sample Logistics", "Sample Robotics"]

    app = cast(FastAPI, SimpleNamespace(state=SimpleNamespace(apps=[LEAD_FINDER])))
    out = cast(SyncOut, SimpleNamespace(id=1, status="done"))
    await after_sync(app, session_factory, out)

    assert await default_view(leads_api) == ["Sample Robotics"]
    await session.refresh(quiet)
    assert (quiet.hubspot_status, quiet.hubspot_id) == ("in_hubspot", "811")
    assert quiet.card["hubspot"]["status"] == "in_hubspot"
    assert quiet.updated_at == quiet.created_at  # a person's last decision stays as it was


@db
async def test_the_step_after_a_copy_runs_once_the_copy_is_done_and_never_breaks_it(
    session_factory: async_sessionmaker[AsyncSession], session: AsyncSession
) -> None:
    seen: list[str] = []

    async def after(out: SyncOut) -> None:
        seen.append(out.status)
        raise RuntimeError("a project's step failed")

    runner = SyncRunner(
        sessions=session_factory,
        hubspot=lambda: contour(),
        embedder=lambda: CountingEmbedder(),  # type: ignore[arg-type, return-value]
        settings=lambda: SYNC_SETTINGS,
        after=after,
    )
    started = await runner.start(trigger="website")
    await runner.wait(started.id)
    assert seen == ["done"]
    row = await session.get(HubSpotSync, started.id)
    assert row is not None and row.status == "done"

    broken = contour()
    broken.fail["list_companies"] = [HubSpotUnavailable("HubSpot is down", "Try again later.")]
    failing = SyncRunner(
        sessions=session_factory,
        hubspot=lambda: broken,
        embedder=lambda: CountingEmbedder(),  # type: ignore[arg-type, return-value]
        settings=lambda: SYNC_SETTINGS,
        after=after,
    )
    second = await failing.start(trigger="website", mode="full")
    await failing.wait(second.id)
    assert seen == ["done"]  # a copy that failed has no step after it
