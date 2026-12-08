"""One research a company across runs (PLAN-V36 T1-2, choice 2), on the real test database with a
FakeClaude and the fake memory model.

- two runs that pick the same company make one research: the second waits for the first's lead
  and links to it, at no cost, and both runs list it;
- a stopped research frees the claim, and so does a failed one: the run that waited researches
  the company itself, as it would have without claims;
- the claim key is the company's domain and the run's city, else its name and city, so a Sydney
  run never waits for, or lists, a Melbourne run's lead (PLAN-V36 T1-5);
- the wait has a limit: after it, the waiting run researches the company itself (T1-5).

Made-up names only (Acme Software is the samples' own).
"""

import asyncio
import uuid
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder.lead_store import LeadFilters, list_leads
from apps.lead_finder.research import research_company
from apps.lead_finder.steps import company as company_step
from apps.lead_finder.steps.company import claim_key
from apps.lead_finder.steps.state import CompanyTask
from apps.lead_finder.tables import Lead, company_key
from core.runs.manager import RunManager
from tests.core.runs_fakes import run_row, stored_json, wait_for_status, wait_until_idle
from tests.lead_finder.conftest import APP, MakeLeadFinderManager
from tests.lead_finder.factories import FakeEmbedder
from tests.lead_finder.samples import FakeClaude
from tests.lead_finder.test_runs import assert_line_adds_up

NAME = "Acme Software"
PARAMS = {"companies": [{"name": NAME, "city": "Melbourne"}]}  # Companies by name


def done_of(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [event["data"] for event in events if event["type"] == "company_done"]


async def leads_listed(factory: async_sessionmaker[AsyncSession], run_id: uuid.UUID) -> list[str]:
    """The ids the Results list shows for the run, as the run page asks for them."""
    async with factory() as session:
        page = await list_leads(session, LeadFilters(run_id=run_id))
    return sorted(str(row.id) for row in page.items)


async def leads_of(factory: async_sessionmaker[AsyncSession], name: str) -> list[Lead]:
    async with factory() as session:
        return list(
            (await session.scalars(select(Lead).where(Lead.company_key == company_key(name)))).all()
        )


async def until_waiting(manager: RunManager, run_id: uuid.UUID) -> None:
    """Until the second run is under way, waiting for the first one's claim."""
    async with asyncio.timeout(30):
        while run_id not in manager.active_run_ids or len(manager.claims) != 1:  # noqa: ASYNC110
            await asyncio.sleep(0.02)
    await asyncio.sleep(0.2)  # time for it to reach the claim and wait


@pytest.mark.integration
async def test_two_runs_that_pick_the_same_company_make_one_research_and_both_list_it(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude()
    let_go = claude.hold(NAME)
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    first = await manager.start(APP, "company", PARAMS)
    async with asyncio.timeout(30):
        await claude.reached(NAME).wait()
    second = await manager.start(APP, "company", PARAMS)
    await until_waiting(manager, second.id)
    asked = len(claude.requests_for(NAME))
    assert manager.claims.holder(claim_key(task(NAME, "Melbourne"))) == first.id

    let_go.set()
    await wait_until_idle(manager, timeout=60)

    one, two = await run_row(session_factory, first.id), await run_row(session_factory, second.id)
    assert (one.status, two.status) == ("done", "done")
    # One research: one lead, and the second run asked Claude nothing about the company
    (lead,) = await leads_of(session_factory, NAME)
    assert lead.run_id == first.id
    extracts = [call for call in claude.requests_for(NAME) if call.step == "extract"]
    assert len(extracts) == 1 and asked >= 1
    # The second run links to it, at no cost, in its feed
    (made,) = done_of(await stored_json(session_factory, first.id))
    (linked,) = done_of(await stored_json(session_factory, second.id))
    assert made.get("by_run") is None
    assert linked["by_run"] == str(first.id) and linked["lead_id"] == str(lead.id)
    assert Decimal(linked["cost_usd"]) == 0 and linked["result"] == lead.result
    assert two.cost_usd == 0
    # Both runs list it, and count it as researched
    assert await leads_listed(session_factory, first.id) == [str(lead.id)]
    assert await leads_listed(session_factory, second.id) == [str(lead.id)]
    assert (one.counts["researched"], two.counts["researched"]) == (1, 1)
    assert two.counts["by_result"] == {lead.result: 1}
    # The run page's line adds up on both: the linked lead is the second run's researched one
    assert_line_adds_up(one.counts)
    assert_line_adds_up(two.counts)
    assert (two.counts["found"], two.counts["left_out"]) == (1, 0)
    assert len(manager.claims) == 0  # every claim ended


@pytest.mark.integration
async def test_a_stopped_research_frees_the_claim_and_the_waiting_run_researches_it_itself(
    make_lf_manager: MakeLeadFinderManager, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    claude = FakeClaude()
    let_go = claude.hold(NAME)
    manager = make_lf_manager(claude, embedder=FakeEmbedder())
    first = await manager.start(APP, "company", PARAMS)
    async with asyncio.timeout(30):
        await claude.reached(NAME).wait()
    second = await manager.start(APP, "company", PARAMS)
    await until_waiting(manager, second.id)

    await manager.cancel(first.id)
    async with asyncio.timeout(30):
        while first.id in manager.active_run_ids:  # noqa: ASYNC110
            await asyncio.sleep(0.02)
    let_go.set()
    await wait_until_idle(manager, timeout=60)

    assert (await run_row(session_factory, first.id)).status == "cancelled"
    assert (await run_row(session_factory, second.id)).status == "done"
    (lead,) = await leads_of(session_factory, NAME)
    assert lead.run_id == second.id  # it researched the company itself
    (done,) = done_of(await stored_json(session_factory, second.id))
    assert done.get("by_run") is None
    assert len(manager.claims) == 0


@pytest.mark.integration
async def test_a_failed_research_frees_the_claim_and_the_waiting_run_researches_it_itself(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The first research breaks (an unexpected error, `company_failed`) while the second run
    waits for it."""
    real = research_company
    started, release = asyncio.Event(), asyncio.Event()
    calls = 0

    async def first_one_breaks(*args: Any, **kwargs: Any) -> Any:
        nonlocal calls
        calls += 1
        if calls == 1:
            started.set()
            await release.wait()
            raise RuntimeError("the research broke")
        return await real(*args, **kwargs)

    monkeypatch.setattr(company_step, "research_company", first_one_breaks)
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    first = await manager.start(APP, "company", PARAMS)
    async with asyncio.timeout(30):
        await started.wait()
    second = await manager.start(APP, "company", PARAMS)
    await until_waiting(manager, second.id)
    assert calls == 1  # it waits: no second research yet

    release.set()
    await wait_until_idle(manager, timeout=60)

    first_events = await stored_json(session_factory, first.id)
    assert [event["type"] for event in first_events].count("company_failed") == 1
    assert (await run_row(session_factory, second.id)).status == "done"
    assert calls == 2  # the waiting run researched it itself
    (done,) = done_of(await stored_json(session_factory, second.id))
    assert done.get("by_run") is None  # not linked to the failed one
    async with session_factory() as session:
        own = await session.scalar(
            select(func.count()).where(
                Lead.run_id == second.id, Lead.company_key == company_key(NAME)
            )
        )
    assert own == 1
    assert len(manager.claims) == 0


class FirstHangs:
    """The first research of the test waits until `release` is set; the others run as usual."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.started, self.release = asyncio.Event(), asyncio.Event()
        self.calls = 0
        monkeypatch.setattr(company_step, "research_company", self._research)

    async def _research(self, *args: Any, **kwargs: Any) -> Any:
        self.calls += 1
        if self.calls == 1:
            self.started.set()
            await self.release.wait()
        return await research_company(*args, **kwargs)


async def researched_alone(
    manager: RunManager,
    factory: async_sessionmaker[AsyncSession],
    hangs: FirstHangs,
    first: dict[str, Any],
    second: dict[str, Any],
) -> tuple[uuid.UUID, uuid.UUID]:
    """Starts a run, then a second one while the first's research hangs, and checks the second
    researched the company itself, with no link, while the first still held its claim."""
    one = await manager.start(APP, "company", {"companies": [first]})
    async with asyncio.timeout(30):
        await hangs.started.wait()
    two = await manager.start(APP, "company", {"companies": [second]})
    async with asyncio.timeout(30):
        await wait_for_status(factory, two.id, "done")
    assert hangs.calls == 2 and one.id in manager.active_run_ids
    (done,) = done_of(await stored_json(factory, two.id))
    assert done.get("by_run") is None
    hangs.release.set()
    await wait_until_idle(manager, timeout=60)
    assert (await run_row(factory, one.id)).status == "done"
    assert len(manager.claims) == 0
    return one.id, two.id


@pytest.mark.integration
async def test_a_sydney_run_never_waits_for_or_lists_a_melbourne_runs_lead(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One website, two cities: two claims, two researches, and each run lists its own lead."""
    hangs = FirstHangs(monkeypatch)
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    site = "acme-sample.example"
    melbourne, sydney = await researched_alone(
        manager,
        session_factory,
        hangs,
        {"name": NAME, "city": "Melbourne", "website": site},
        {"name": NAME, "city": "Sydney", "website": site},
    )
    own = {lead.run_id: str(lead.id) for lead in await leads_of(session_factory, NAME)}
    assert await leads_listed(session_factory, sydney) == [own[sydney]]
    assert await leads_listed(session_factory, melbourne) == [own[melbourne]]


@pytest.mark.integration
async def test_a_run_that_waited_too_long_researches_the_company_itself(
    make_lf_manager: MakeLeadFinderManager,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The wait for another run's claim ends after `claim_wait_seconds` (30 minutes; here 0.3
    seconds), while the first research still hangs."""
    hangs = FirstHangs(monkeypatch)
    monkeypatch.setattr(company_step, "claim_wait_seconds", lambda settings: 0.3)
    manager = make_lf_manager(FakeClaude(), embedder=FakeEmbedder())
    item = {"name": NAME, "city": "Melbourne"}
    first, second = await researched_alone(manager, session_factory, hangs, item, item)
    async with session_factory() as session:
        own = await session.scalar(
            select(func.count()).where(Lead.run_id == second, Lead.company_key == company_key(NAME))
        )
    assert own == 1
    assert first != second


# --- The claim key (fast) -------------------------------------------------------------------------


def task(name: str, city: str | None, website: str | None = None) -> CompanyTask:
    return CompanyTask(
        name=name,
        city=city,
        website=website,
        origin="web",
        hubspot_id=None,
        is_test=False,
        recheck=False,
        signals=[],
        today="2026-12-08",
    )


def test_the_claim_is_the_domain_and_city_else_the_name_and_city() -> None:
    assert claim_key(task("Northwind", "Perth", "https://www.Northwind.com.au/about")) == (
        "domain:northwind.com.au|perth"
    )
    # Two names of one company with one website, in one city, are one claim
    assert claim_key(task("Northwind Pty Ltd", " melbourne", "northwind.com.au")) == claim_key(
        task("Northwind", "Melbourne", "https://northwind.com.au")
    )
    # One website in two cities is two claims: a Sydney run never lists a Melbourne run's lead
    assert claim_key(task("Northwind", "Sydney", "northwind.com.au")) != claim_key(
        task("Northwind", "Melbourne", "northwind.com.au")
    )
    assert claim_key(task("Northwind", None, "northwind.com.au")) == "domain:northwind.com.au|"
    assert claim_key(task("Northwind Pty Ltd", " Melbourne ")) == "name:northwind|melbourne"
    # The same name in two cities is two companies
    assert claim_key(task("Northwind", "Perth")) != claim_key(task("Northwind", "Melbourne"))
    assert claim_key(task("Northwind", None)) == "name:northwind|"
