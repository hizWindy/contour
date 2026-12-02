"""Core Signal's call log and the month's budget in the database (PLAN-V30 T1-2, choice 12).
Integration: the test database.

The real client talks to a fake Core Signal server (tests/core/coresignal_fake.py), so every
request, its price and its row are real, and nothing reaches the network or costs a credit.
"""

import asyncio
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.coresignal import calls
from core.coresignal.calls import DbLedger
from core.coresignal.client import CompanyFilters, HttpCoreSignal
from core.coresignal.errors import CoreSignalMonthSpent
from core.coresignal.ledger import Call, OverBudget, month_of
from tests.core.coresignal_fake import (
    NORTHWIND,
    NORTHWIND_ID,
    OFFICE_MANAGER_AD,
    FakeCoreSignalServer,
    add_call,
    all_calls,
    real_client,
)

pytestmark = pytest.mark.integration

Factory = async_sessionmaker[AsyncSession]
# Wednesday 2 Dec 2026, 9:00 am in Melbourne (UTC+11).
NOW = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)


def client_for(server: FakeCoreSignalServer, ledger: DbLedger) -> HttpCoreSignal:
    return real_client(server, ledger, clock=ledger.clock)


# --- The log in the database ---------------------------------------------------------------------


async def test_every_call_free_or_paid_adds_a_row_in_the_log(session_factory: Factory) -> None:
    server = FakeCoreSignalServer()
    ledger = DbLedger(session_factory, monthly_credits=2000, clock=lambda: NOW)
    run = uuid.uuid4()
    async with client_for(server, ledger) as client:
        await client.company_by_website(NORTHWIND, purpose="research", run_id=run)
        await client.search_companies(CompanyFilters(hq_city="Sydney"), purpose="trigger")
        await client.company_by_id(NORTHWIND_ID, purpose="trigger")
        await client.job_by_id(OFFICE_MANAGER_AD, purpose="tracking")
        await client.check()

    found = await all_calls(session_factory)
    assert [(row.kind, row.purpose, row.status, row.credits) for row in found] == [
        ("enrich", "research", 200, 14),
        ("search", "trigger", 200, 0),
        ("collect", "trigger", 200, 14),
        ("job_read", "tracking", 200, 1),
        ("search", "check", 200, 0),
    ]
    assert found[0].run_id == run and all(row.run_id is None for row in found[1:])
    assert [row.credits_left for row in found] == [1986, None, 1972, 1971, None]
    assert all(row.ms is not None and row.error is None for row in found)
    assert server.charged == 29
    async with session_factory() as db:
        assert await calls.month_credits(db, month_of(NOW)) == 29
        assert await calls.month_credits(db, month_of(NOW), purpose="trigger") == 14


async def test_paid_calls_stop_at_the_months_budget_and_nothing_is_sent(
    session_factory: Factory,
) -> None:
    await add_call(session_factory, NOW - timedelta(days=1), "tracking", 1980)
    server = FakeCoreSignalServer()
    ledger = DbLedger(session_factory, monthly_credits=2000, clock=lambda: NOW)
    async with client_for(server, ledger) as client:
        await client.company_by_website(NORTHWIND, purpose="research")  # 1,994: it fits
        with pytest.raises(CoreSignalMonthSpent, match="budget is used") as caught:
            await client.company_by_id(NORTHWIND_ID, purpose="trigger")  # 2,008: it doesn't
        assert caught.value.detail == (
            "1,994 of its 2,000 credits are used, so nothing was read. Paid reads start again "
            "on 1 Jan."
        )
        assert await client.check() == 1  # a free search still goes

    assert len(server.requests) == 2  # the refused read was never sent
    assert [(row.kind, row.credits) for row in await all_calls(session_factory)] == [
        ("collect", 1980),
        ("enrich", 14),
        ("search", 0),
    ]


async def test_two_paid_calls_at_once_cant_both_take_the_last_room(
    session_factory: Factory,
) -> None:
    ledger = DbLedger(session_factory, monthly_credits=20, clock=lambda: NOW)
    first, second = await asyncio.gather(
        ledger.reserve("collect", "trigger", None, 14),
        ledger.reserve("collect", "tracking", None, 14),
    )
    assert sum(isinstance(item, OverBudget) for item in (first, second)) == 1
    refused = first if isinstance(first, OverBudget) else second
    assert isinstance(refused, OverBudget)
    assert (refused.used, refused.budget, refused.starts_again) == (14, 20, date(2027, 1, 1))
    (going,) = await all_calls(session_factory)
    assert (going.status, going.ms, going.credits) == (None, None, 14)  # going: counted


async def test_a_paid_call_that_never_got_its_answer_keeps_its_credits_counted(
    session_factory: Factory,
) -> None:
    """The backend stopped mid-call: the row stays going, and its credits stay counted, since
    the call may have been charged."""
    ledger = DbLedger(session_factory, monthly_credits=2000, clock=lambda: NOW)
    ticket = await ledger.reserve("enrich", "research", None, 14)
    assert isinstance(ticket, int)
    async with session_factory() as db:
        assert await calls.month_credits(db, month_of(NOW)) == 14
    await ledger.finish(
        ticket,
        Call("enrich", "research", None, NOW, 404, 0, None, None, 300),
    )
    async with session_factory() as db:
        assert await calls.month_credits(db, month_of(NOW)) == 0  # a 404 isn't charged


async def test_the_months_are_melbourne_months_and_errors_and_balance_are_the_newest(
    session_factory: Factory,
) -> None:
    december_in_melbourne = datetime(2026, 11, 30, 14, 0, tzinfo=UTC)  # 1 Dec, 1:00 am there
    await add_call(session_factory, datetime(2026, 11, 30, 12, 0, tzinfo=UTC), "research", 14)
    await add_call(session_factory, december_in_melbourne, "trigger", 14, credits_left=1500)
    await add_call(session_factory, NOW - timedelta(hours=2), "check", 0)
    await add_call(
        session_factory,
        NOW - timedelta(hours=1),
        "tracking",
        0,
        kind="collect",
        error="Too many requests to Core Signal",
    )
    async with session_factory() as db:
        rows = await calls.use_by_month(
            db, month_of(datetime(2026, 11, 2, tzinfo=UTC)), month_of(NOW)
        )
        balance = await calls.newest_balance(db)
        error = await calls.newest_error(db, month_of(NOW).start)
        old_error = await calls.newest_error(db, NOW)
    by = {(row.month, row.purpose): (row.calls, row.credits) for row in rows}
    assert by == {
        (date(2026, 11, 1), "research"): (1, 14),
        (date(2026, 12, 1), "trigger"): (1, 14),
        (date(2026, 12, 1), "check"): (1, 0),
        (date(2026, 12, 1), "tracking"): (1, 0),
    }
    assert balance == (1500, december_in_melbourne)
    assert error == ("Too many requests to Core Signal", NOW - timedelta(hours=1))
    assert old_error is None
