"""Research reports (PLAN-V29 T3-1, choices 2, 16 and 17), on the test database.

- **Filled when its run ends, with nobody watching:** the real run engine, built as the backend
  builds it (so the watcher wired in is the Companies project's own), runs the Lead Finder's
  research of one company with a fake Claude. Nobody follows the run's events, and the report is
  saved with its facts, signs and findings, the run, its cost, the style and who started it.
- **Research without the Lead Finder tick:** a person with the Research tick but not the Lead
  Finder's gets the report. The engine comes from every project, not from the person's ticks.
- **Who may start:** never a Viewer, and nobody without the Research tick. Nothing starts and
  nothing is saved; the refusal names the tick.
- **The current report** is the newest finished one, and the three kinds of company key work,
  each by the strongest part both sides know. With no city asked, the name finds it (PLAN-V29
  T3-5).
- **The end of a run with no report** leaves a failed report with why; a start whose run is
  already over is filled at once; the same start twice is one report.
- **The key at the end** gets stronger only from the company asked about: a research of Northwind
  that lands on another company's website or HubSpot match keeps Northwind's key (PLAN-V29 T3-5).
- **The ticks:** a new Staff member starts without Research, and a Platform admin ticks it.

Made-up names only (Northwind, Sample Logistics Pty Ltd, Jo Sample Trading, Jo Sample).
"""

import dataclasses
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import func, select

from apps.companies.research import store
from apps.companies.research.keys import Company
from apps.companies.research.models import ResearchReport
from apps.companies.research.service import (
    research_engine,
    settle,
    start_report,
)
from apps.companies.research.words import FAILED_STOPPED
from apps.lead_finder.company_leads import RESEARCH
from apps.lead_finder.steps import graph
from core.api.access import can_use
from core.api.errors import Problem
from core.auth.features import default_features
from core.auth.models import User
from core.auth.sessions import AuthContext
from core.company_leads import CompanyReport
from core.hubspot.models import HubSpotCompany, HubSpotOwner
from core.runs.manager import RunManager
from core.runs.schemas import RunOut
from tests.companies.helpers import add
from tests.companies.research_world import (
    NOW,
    RUN_DAY,
    STAFF_RESEARCH,
    FakeRuns,
    a_report,
    ended_run,
    no_env,
    person,
    real_engine,
)
from tests.core.auth_world import World, make_platform_admin, me, sign_in
from tests.core.runs_fakes import run_row, wait_until_idle

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def sample_day(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(graph, "run_day", lambda: RUN_DAY)


@pytest.fixture
async def run_engine(world: World, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[RunManager]:
    async with real_engine(world, monkeypatch) as manager:
        yield manager


async def reports(world: World) -> list[ResearchReport]:
    async with world.factory() as db:
        return list(await db.scalars(select(ResearchReport).order_by(ResearchReport.created_at)))


async def research(
    world: World,
    runs: Any,
    company: Company,
    auth: AuthContext | None = None,
    key: str | None = None,
) -> ResearchReport:
    async with world.factory() as db:
        return await start_report(
            db,
            company,
            runs=runs,
            engine=research_engine(world.app.state.apps),
            auth=auth,
            settings=no_env(),
            idempotency_key=key,
        )


# --- A run of one company fills its report --------------------------------------------------


async def test_a_run_of_one_company_fills_its_report_when_it_ends_with_nobody_watching(
    world: World, run_engine: RunManager
) -> None:
    started = await research(world, run_engine, Company.of("Northwind", city="Melbourne"))
    assert (started.status, started.style, started.report) == ("running", "standard", None)
    assert started.run_id is not None
    assert started.company_key == "name:northwind|melbourne"

    await wait_until_idle(run_engine, timeout=60)  # nobody follows the run's events

    (report,) = await reports(world)
    run = await run_row(world.factory, started.run_id)
    assert run.status == "done"
    # The same run of one company the Assistant starts: one company, in the background
    assert run.params["from_assistant"] is True
    assert [(item["name"], item["city"]) for item in run.params["companies"]] == [
        ("Northwind", "Melbourne")
    ]
    assert (report.id, report.status, report.error) == (started.id, "done", None)
    assert report.cost_usd == run.cost_usd and report.cost_usd > 0
    assert report.finished_at == run.finished_at
    assert report.lead_id is not None and report.made_by is None  # sign-in is off
    body = report.report
    assert body is not None
    assert body["lead_id"] == str(report.lead_id)
    assert (report.result, report.score) == (body["result"], body["score"])
    assert body["facts"] and body["signs"] and body["findings"]
    assert all(
        fact["source_url"] is None or fact["source_url"].startswith("http")
        for fact in body["facts"]
    )
    # The research found its website, so the key is the domain now.
    assert report.domain == body["domain"] and report.domain is not None
    assert report.company_key == f"domain:{report.domain}"
    assert "@" not in str(body)  # no email address
    async with world.factory() as db:
        current = await store.current(db, Company.of("Northwind", city="Melbourne"))
    assert current is not None and current.id == report.id


async def test_a_person_with_research_but_without_the_lead_finder_gets_a_report(
    world: World, run_engine: RunManager
) -> None:
    jo = await person(world, "josample", "staff", STAFF_RESEARCH)
    assert not can_use(jo, "lead_finder")  # the Companies page would hide the Lead Finder from Jo
    assert research_engine(world.app.state.apps) is not None  # Research takes it anyway

    started = await research(world, run_engine, Company.of("Sample Logistics Pty Ltd"), auth=jo)
    await wait_until_idle(run_engine, timeout=60)

    (report,) = await reports(world)
    assert (report.id, report.status, report.made_by) == (started.id, "done", jo.user.id)
    assert report.report is not None and report.report["company"] == "Sample Logistics Pty Ltd"


# --- Who may start one -------------------------------------------------------------------------


async def refusal(world: World, auth: AuthContext) -> Problem:
    runs = FakeRuns()
    with pytest.raises(Problem) as caught:
        await research(world, runs, Company.of("Northwind"), auth=auth)
    assert runs.started == []
    return caught.value


async def test_a_viewer_cant_start_one_and_nor_can_anyone_without_the_tick(world: World) -> None:
    await make_platform_admin(world, name="Jo Sample")
    viewer = await person(
        world, "pat", "viewer", [*default_features("viewer"), "companies.research"]
    )
    staff = await person(world, "sam", "staff", default_features("staff"))

    looked = await refusal(world, viewer)
    assert (looked.status, looked.code) == (403, "viewer_read_only")
    assert (
        looked.detail == "Viewers can look but not change things. Ask Jo Sample if you need more."
    )
    missing = await refusal(world, staff)
    assert (missing.status, missing.code) == (403, "feature_not_allowed")
    assert missing.detail == "You don't have access to Research. Ask Jo Sample to turn it on."
    assert await reports(world) == []


async def test_without_a_project_that_researches_the_start_says_so(world: World) -> None:
    with pytest.raises(Problem) as caught:
        async with world.factory() as db:
            await start_report(
                db,
                Company.of("Northwind"),
                runs=FakeRuns(),
                engine=None,
                auth=None,
                settings=no_env(),
            )
    assert (caught.value.status, caught.value.code) == (503, "research_unavailable")


# --- The current report, and the three kinds of key ------------------------------------------


async def current_score(world: World, company: Company) -> int | None:
    async with world.factory() as db:
        found = await store.current(db, company)
    return found.score if found is not None else None


async def test_the_current_report_is_the_newest_finished_one(world: World) -> None:
    northwind = Company.of("Northwind", city="Melbourne")
    await add(
        world,
        a_report(northwind, finished=NOW - timedelta(days=40), score=50),
        a_report(northwind, finished=NOW - timedelta(days=3), score=81),  # the newest finished
        a_report(northwind, finished=NOW - timedelta(days=9), score=60),
        a_report(northwind, status="running", finished=None, score=99),
        a_report(northwind, status="failed", finished=NOW, score=98),
    )
    assert await current_score(world, northwind) == 81
    assert await current_score(world, Company.of("Northwind", city="Sydney")) is None


async def test_the_three_kinds_of_company_key_work(world: World) -> None:
    by_hubspot = Company.of("Northwind", city="Melbourne", hubspot_id="301")
    by_domain = Company.of("Sample Logistics Pty Ltd", website="sample-logistics.com.au")
    by_name = Company.of("Jo Sample Trading", city="Perth")
    assert (by_hubspot.key, by_domain.key, by_name.key) == (
        "hubspot:301",
        "domain:sample-logistics.com.au",
        "name:jo sample trading|perth",
    )
    await add(
        world,
        a_report(by_hubspot, score=71),
        a_report(by_domain, score=72),
        a_report(by_name, score=73),
    )

    # Each found by its own kind of key, however it is written
    assert await current_score(world, Company.of("NORTHWIND PTY LTD", hubspot_id="301")) == 71
    assert (
        await current_score(world, Company.of("SL", website="https://www.sample-logistics.com.au/"))
        == 72
    )
    assert await current_score(world, Company.of("jo sample trading", city=" PERTH ")) == 73
    # A known HubSpot id or domain is found from what a person typed too
    assert await current_score(world, Company.of("Northwind", city="Melbourne")) == 71
    assert (
        await current_score(
            world,
            Company.of("Sample Logistics", hubspot_id="555", website="sample-logistics.com.au"),
        )
        == 72
    )
    # The strongest part both know decides: another HubSpot company or website is another company
    assert (
        await current_score(world, Company.of("Northwind", city="Melbourne", hubspot_id="302"))
        is None
    )
    assert (
        await current_score(world, Company.of("Sample Logistics Pty Ltd", website="other.com.au"))
        is None
    )
    assert await current_score(world, Company.of("Jo Sample Trading", city="Sydney")) is None


async def test_with_no_city_asked_the_name_finds_a_report_made_with_one(world: World) -> None:
    """The Assistant's "Research Northwind" names no city, and finds Northwind's report from
    Melbourne. A city that is asked still has to be the same, and a HubSpot company keeps the city
    in our copy (none here), so a same-named company's report elsewhere never reaches it."""
    await add(world, a_report(Company.of("Northwind", city="Melbourne"), score=64))
    assert await current_score(world, Company.of("northwind")) == 64
    assert await current_score(world, Company.of("Northwind", city="melbourne ")) == 64
    assert await current_score(world, Company.of("Northwind", city="Perth")) is None
    assert await current_score(world, Company.of("Southwind")) is None
    assert await current_score(world, Company.of("Northwind", hubspot_id="301")) is None


# --- A run's end -------------------------------------------------------------------------------


async def running_for(world: World, run: RunOut, company: Company) -> ResearchReport:
    async with world.factory() as db:
        row = await store.add_running(db, company, style="standard", run_id=run.id, made_by=None)
        await db.commit()
    return row


async def settled(world: World, run: RunOut) -> ResearchReport | None:
    async with world.factory() as db:
        return await settle(db, run, RESEARCH)


@pytest.mark.parametrize(
    ("status", "events", "words"),
    [
        (
            "done",
            [
                (
                    "company_skipped",
                    {"name": "Northwind", "reason": "Claude's daily limit is reached"},
                )
            ],
            "The research didn't finish. Claude's daily limit is reached. Try again later.",
        ),
        ("cancelled", [], FAILED_STOPPED),
        (
            "failed",
            [("company_failed", {"name": "Northwind", "reason": "Research failed (ab12cd34)"})],
            "The research stopped because of a problem on our side. Try again in a few minutes.",
        ),
        ("done", [], "The research ended without a report. Try again in a few minutes."),
    ],
)
async def test_a_run_that_made_no_lead_leaves_a_failed_report_with_why(
    world: World, status: str, events: list[tuple[str, dict[str, Any]]], words: str
) -> None:
    run = await ended_run(world, status=status, events=events)
    row = await running_for(world, run, Company.of("Northwind"))

    filled = await settled(world, run)
    assert filled is not None and filled.id == row.id
    (saved,) = await reports(world)
    assert (saved.status, saved.error, saved.report) == ("failed", words, None)
    assert saved.cost_usd == Decimal("0.412000") and saved.finished_at == NOW
    assert "ab12cd34" not in (saved.error or "")  # a failure's error id never reaches a person
    assert await settled(world, run) is None  # filled once: the next end finds nothing to do


async def test_another_projects_run_leaves_the_reports_alone(world: World) -> None:
    run = await ended_run(world, status="done", events=[])
    assert await settled(world, run) is None
    assert await reports(world) == []


async def test_a_start_whose_run_is_already_over_is_filled_at_once_and_twice_is_one_report(
    world: World,
) -> None:
    lead_id = uuid.uuid4()
    done = {
        "name": "Northwind",
        "lead_id": str(lead_id),
        "result": "pass",
        "score": 70,
        "cost_usd": "0.41",
        "hubspot_status": "new",
    }
    run = await ended_run(world, status="done", events=[("company_done", done)], lead_id=lead_id)
    runs = FakeRuns(run=run)

    first = await research(world, runs, Company.of("Northwind"), key="northwind-1")
    again = await research(world, runs, Company.of("Northwind"), key="northwind-1")

    assert (first.status, first.lead_id) == ("done", lead_id)
    assert first.company_key == "domain:northwind.com.au"  # the card's website made it stronger
    assert again.id == first.id
    assert [start[3] for start in runs.started] == ["northwind-1", "northwind-1"]
    async with world.factory() as db:
        assert await db.scalar(select(func.count()).select_from(ResearchReport)) == 1


async def ended_with(world: World, **lead: Any) -> RunOut:
    """A run of Northwind that is over, whose lead (its card) has these changes."""
    lead_id = uuid.uuid4()
    done = {"name": "Northwind", "lead_id": str(lead_id), "result": "pass", "score": 70}
    done |= {"cost_usd": "0.41", "hubspot_status": "new"}
    return await ended_run(
        world, status="done", events=[("company_done", done)], lead_id=lead_id, lead=lead
    )


@pytest.mark.parametrize(
    ("lead", "key"),
    [
        # Our copy says southwind.com.au is Southwind's, whatever the card calls the company
        ({"domain": "southwind.com.au"}, "name:northwind|melbourne"),
        # A website no HubSpot company has, on a card that names another company
        ({"company": "Southwind Logistics", "domain": "southwind.net"}, "name:northwind|melbourne"),
        # A sure HubSpot match to another company, and no website
        (
            {"domain": None, "hubspot_status": "in_hubspot", "hubspot_id": "302"},
            "name:northwind|melbourne",
        ),
        # The company asked about: its website, and its own HubSpot match
        ({"domain": "northwind.com.au"}, "domain:northwind.com.au"),
        ({"hubspot_status": "in_hubspot", "hubspot_id": "301"}, "hubspot:301"),
    ],
    ids=[
        "another_companys_website",
        "a_card_that_names_another_company",
        "another_companys_hubspot_match",
        "its_own_website",
        "its_own_hubspot_match",
    ],
)
async def test_the_key_gets_stronger_only_from_the_company_asked_about(
    world: World, lead: dict[str, Any], key: str
) -> None:
    await add(
        world,
        HubSpotCompany(
            hubspot_id="301", name="Northwind Pty Ltd", source="api", domain="northwind.com.au"
        ),
        HubSpotCompany(
            hubspot_id="302", name="Southwind Logistics", source="api", domain="southwind.com.au"
        ),
    )
    run = await ended_with(world, **lead)
    await running_for(world, run, Company.of("Northwind", city="Melbourne"))

    filled = await settled(world, run)
    assert filled is not None and filled.status == "done"
    assert filled.company_key == key
    async with world.factory() as db:
        # So the other company's call prep and Research box never get Northwind's report
        southwind = Company.of("Southwind Logistics", website="southwind.com.au", hubspot_id="302")
        assert await store.current(db, southwind) is None
        assert await store.current(db, Company.of("Northwind", city="Melbourne")) is not None


async def test_a_start_whose_fill_fails_still_starts_and_keeps_its_report_running(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.WARNING, logger="apps.companies.research.service")
    lead_id = uuid.uuid4()
    done = {"name": "Northwind", "lead_id": str(lead_id), "result": "pass", "score": 70}
    done |= {"cost_usd": "0.41", "hubspot_status": "new"}
    run = await ended_run(world, status="done", events=[("company_done", done)], lead_id=lead_id)

    async def unreadable(session: Any, lead: uuid.UUID) -> CompanyReport | None:
        raise RuntimeError("the card can't be read")

    broken = dataclasses.replace(RESEARCH, report=unreadable)
    async with world.factory() as db:
        row = await start_report(
            db,
            Company.of("Northwind"),
            runs=FakeRuns(run=run),
            engine=("lead_finder", broken),
            auth=None,
            settings=no_env(),
        )
    assert (row.status, row.run_id) == ("running", run.id)  # a later read can fill it
    assert "research_fill_failed" in caplog.messages
    assert "the card can't be read" not in caplog.text


# --- The ticks, through the People routes ------------------------------------------------------


async def test_a_new_staff_member_starts_without_research_and_a_platform_admin_ticks_it(
    world: World,
) -> None:
    await make_platform_admin(world)
    await add(world, HubSpotOwner(owner_id="11", name="Jo Sample"))
    async with world.browser() as boss, world.browser() as rep:
        assert (await sign_in(boss)).status_code == 200
        made = await boss.post(
            "/api/v1/people",
            json={
                "name": "Jo Sample",
                "email": "jo.sample@example.test",
                "role": "staff",
                "hubspot_owner_id": "11",
            },
        )
        assert made.status_code == 201, made.text
        created = made.json()
        assert created["features"] == default_features("staff")  # never Research or Deals
        assert "companies.research" not in created["features"]

        ticked = await boss.patch(
            f"/api/v1/people/{created['id']}",
            json={"features": [*created["features"], "companies.research"]},
        )
        assert ticked.status_code == 200, ticked.text
        assert ticked.json()["features"][-1] == "companies.research"

        login = {"login": "jo.sample@example.test", "password": created["starting_password"]}
        assert (await sign_in(rep, **login)).status_code == 200
        mine = (await me(rep)).json()["user"]
        assert "companies.research" in mine["features"]
        assert "companies.deals" not in mine["features"]
    async with world.factory() as db:
        boss_row = await db.scalar(select(User).where(User.role == "platform_admin"))
    assert boss_row is not None
    assert {"companies.research", "companies.deals"} <= set(boss_row.features)
