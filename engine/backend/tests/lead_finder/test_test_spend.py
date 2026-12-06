"""Test spend (PLAN-V34 T1-4, choice 3): the cost of a test set run, or of a reset run.

- The rule (fast): a run's cost is test spend when it is a test set run or a reset run. Cost per
  good lead is none for test spend, and the run's own number for any other run.
- The summary (integration): every total stays the same through a Reset, a Delete and a Restore,
  and the test spend is the test set runs and the reset runs, day by day and in all.
- Runs and the review bar (integration): a test set run and a reset run say so, with no cost per
  good lead; another run keeps its number.

Made-up names only: Northwind Advisory, Sample Logistics Pty Ltd. No Claude.
"""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.lead_finder import recycle
from apps.lead_finder import reset as resets
from apps.lead_finder.run_email import cost_per_good_lead
from core.api.app import create_app
from core.api.deps import settings_dependency
from core.config import Settings
from core.db.engine import get_session
from core.memory.embedder import get_embedder
from core.runs import marks, reads
from core.runs.schemas import RunSummary
from tests.core.test_runs_reads import make_run_out
from tests.lead_finder.conftest import APP
from tests.lead_finder.factories import FakeEmbedder, add_all, make_lead, make_run

db = pytest.mark.integration
REVIEW = "/api/v1/lead-finder/review"
NOW = datetime(2026, 12, 6, 9, 0, tzinfo=UTC)
LONG_AGO = date(2026, 1, 1)
DAY_ONE = datetime(2026, 11, 2, 1, 0, tzinfo=UTC)  # 2 Nov in Melbourne
DAY_TWO = datetime(2026, 11, 3, 1, 0, tzinfo=UTC)  # 3 Nov in Melbourne
GOOD = {"by_result": {"pass": 2, "director_review": 1, "watch": 4, "drop": 1}}


# --- The rule (fast) ----------------------------------------------------------------------------


def test_a_test_set_run_or_a_reset_run_is_test_spend() -> None:
    assert make_run_out().test_spend is False
    assert make_run_out(mode="testset").test_spend is True
    assert make_run_out(reset_at=NOW).test_spend is True
    assert make_run_out(mode="testset").model_dump(mode="json")["test_spend"] is True
    assert marks.is_test_spend("watchlist", None) is False
    assert marks.is_test_spend("company", NOW) is True


def test_cost_per_good_lead_counts_neither_kind() -> None:
    assert cost_per_good_lead(Decimal("9.00"), 3) == Decimal("3.00")
    assert cost_per_good_lead(Decimal("9.00"), 3, test_spend=True) is None
    assert cost_per_good_lead(Decimal("9.00"), 0) is None


# --- The summary (integration) ------------------------------------------------------------------


def totals(summary: RunSummary) -> tuple[Decimal, int]:
    return summary.total_cost_usd, summary.total_runs


def spend_of(summary: RunSummary) -> tuple[Decimal, int, dict[date, Decimal]]:
    by_day = {day.date: day.test_cost_usd for day in summary.days}
    return summary.total_test_cost_usd, summary.total_test_runs, by_day


@db
async def test_every_total_stays_and_the_test_spend_is_the_test_set_and_reset_runs(
    session: AsyncSession, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    found = make_run(cost_usd=Decimal("4.50"), created_at=DAY_ONE, counts=GOOD)
    tested = make_run(mode="testset", cost_usd=Decimal("2.00"), created_at=DAY_ONE)
    old = make_run(cost_usd=Decimal("1.25"), created_at=DAY_ONE, counts=GOOD)
    clutter = make_run(cost_usd=Decimal("0.75"), created_at=DAY_TWO)
    northwind = make_lead("Northwind Advisory", run_id=old.id)
    logistics = make_lead("Sample Logistics Pty Ltd", run_id=clutter.id)
    ids = {name: run.id for name, run in (("found", found), ("tested", tested), ("old", old))}
    clutter_id = clutter.id
    await add_all(session, found, tested, old, clutter, northwind, logistics)
    first, second = date(2026, 11, 2), date(2026, 11, 3)

    before = await reads.summary(session_factory, LONG_AGO)
    assert totals(before) == (Decimal("8.50"), 4)
    assert spend_of(before) == (
        Decimal("2.00"),
        1,
        {first: Decimal("2.00"), second: Decimal("0")},
    )
    assert [(day.date, day.test_runs) for day in before.days] == [(first, 1), (second, 0)]

    # A Reset makes the old run test spend; a Delete changes no total
    await resets.reset(session, [ids["old"]], by=None, now=NOW)
    await recycle.delete_runs(session, [clutter_id], by=None, now=NOW)
    after = await reads.summary(session_factory, LONG_AGO)
    assert totals(after) == totals(before)
    assert [(day.date, day.cost_usd, day.runs) for day in after.days] == [
        (day.date, day.cost_usd, day.runs) for day in before.days
    ]
    assert spend_of(after) == (
        Decimal("3.25"),
        2,
        {first: Decimal("3.25"), second: Decimal("0")},
    )
    page = await reads.list_runs(session_factory, app=APP, include_deleted=True)
    flags = {item.id: item.test_spend for item in page.items}
    assert flags == {ids["found"]: False, ids["tested"]: True, ids["old"]: True, clutter_id: False}

    # A Restore takes the run out of the test spend again
    await resets.restore(session, [ids["old"]])
    restored = await reads.summary(session_factory, LONG_AGO)
    assert totals(restored) == totals(before)
    assert spend_of(restored) == spend_of(before)


# --- The review bar (integration) ---------------------------------------------------------------


@pytest.fixture
def app(session: AsyncSession) -> FastAPI:
    application = create_app()

    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session

    application.dependency_overrides[get_session] = test_session
    application.dependency_overrides[get_embedder] = FakeEmbedder
    application.dependency_overrides[settings_dependency] = lambda: Settings(_env_file=None)
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as test_client:
        yield test_client


@db
async def test_the_review_bar_has_no_cost_per_good_lead_for_test_spend(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    found = make_run(cost_usd=Decimal("9.00"), counts=GOOD)
    tested = make_run(mode="testset", cost_usd=Decimal("9.00"), counts=GOOD)
    reset = make_run(cost_usd=Decimal("9.00"), counts=GOOD, reset_at=NOW)
    await add_all(session, found, tested, reset)

    bars = {}
    for run in (found, tested, reset):
        answer = await client.get(f"{REVIEW}/{run.id}")
        assert answer.status_code == 200, answer.text
        bars[run.id] = answer.json()
    assert (bars[found.id]["cost_per_good_lead_usd"], bars[found.id]["test_spend"]) == (
        "3.00",
        False,
    )
    for run in (tested, reset):
        bar = bars[run.id]
        assert (bar["cost_per_good_lead_usd"], bar["test_spend"]) == (None, True)
        assert (Decimal(bar["cost_usd"]), bar["good_leads"]) == (Decimal(9), 3)  # they stay
