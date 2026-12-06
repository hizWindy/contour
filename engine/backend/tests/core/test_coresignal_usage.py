"""Core Signal's use for Admin, its route, and its row on the Health tab, on the real app and the
test database (PLAN-V30 T1-2, choices 11 and 12). Integration.

Core Signal's free check runs the real client on a fake server (tests/core/coresignal_fake.py)
and writes its row in the test database's call log, so the Health row reads real numbers.
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.api.deps import settings_dependency
from core.config import Settings
from core.coresignal.calls import DbLedger
from core.coresignal.models import CoreSignalCall
from core.coresignal.usage import usage_of
from core.health.checks import Probes
from tests.core.auth_world import START, World, make_platform_admin, sign_in
from tests.core.coresignal_fake import (
    KEY,
    FakeCoreSignalServer,
    add_call,
    all_calls,
    real_client,
)

pytestmark = pytest.mark.integration

Factory = async_sessionmaker[AsyncSession]
USAGE = "/api/v1/coresignal/usage"
HEALTH = "/api/v1/health/details"
# Wednesday 2 Dec 2026, 9:00 am in Melbourne (UTC+11).
NOW = datetime(2026, 12, 1, 22, 0, tzinfo=UTC)


# --- The month's use ------------------------------------------------------------------------------


async def test_the_usage_has_every_purpose_for_each_month_this_month_first(
    session_factory: Factory,
) -> None:
    await add_call(session_factory, NOW - timedelta(days=20), "research", 140)  # 12 Nov
    await add_call(session_factory, NOW - timedelta(hours=3), "trigger", 1400)
    await add_call(session_factory, NOW - timedelta(hours=2), "tracking", 240, credits_left=1840)
    async with session_factory() as db:
        found = await usage_of(db, budget=2000, now=NOW, months=3)

    assert (found.month, found.budget, found.used, found.left) == ("2026-12", 2000, 1640, 360)
    assert (found.used_per_cent, found.level, found.starts_again) == (82, "amber", date(2027, 1, 1))
    assert (found.credits_left, found.words) == (1840, "1,640 used of 2,000 this month.")
    assert [month.month for month in found.months] == ["2026-12", "2026-11", "2026-10"]
    december = found.months[0]
    assert [(item.purpose, item.calls, item.credits) for item in december.by_purpose] == [
        ("research", 0, 0),
        ("trigger", 1, 1400),
        ("tracking", 1, 240),
        ("check", 0, 0),
        ("alerts", 0, 0),
        ("contacts", 0, 0),  # Get email (PLAN-V34 T5-3)
    ]
    assert (found.months[1].calls, found.months[1].credits) == (1, 140)
    assert (found.months[2].calls, found.months[2].credits) == (0, 0)


# --- The usage route ------------------------------------------------------------------------------


@dataclass
class Setup:
    world: World
    client: httpx.AsyncClient
    factory: Factory


@pytest.fixture
async def setup(world: World, session_factory: Factory) -> AsyncIterator[Setup]:
    world.settings(auth_required=True)
    async with world.browser() as client:
        yield Setup(world, client, session_factory)


async def signed_in_as(setup: Setup, role: str) -> None:
    await make_platform_admin(setup.world)
    if role != "platform_admin":
        async with setup.factory() as db:
            await db.execute(text("UPDATE core.users SET role = :role"), {"role": role})
            await db.commit()
    assert (await sign_in(setup.client)).status_code == 200


async def test_the_usage_needs_a_session(setup: Setup) -> None:
    answer = await setup.client.get(USAGE)
    assert (answer.status_code, answer.json()["code"]) == (401, "auth_required")


@pytest.mark.parametrize("role", ["admin", "staff", "viewer"])
async def test_only_the_platform_admin_sees_the_usage(setup: Setup, role: str) -> None:
    await signed_in_as(setup, role)
    answer = await setup.client.get(USAGE)
    assert (answer.status_code, answer.json()["code"]) == (403, "platform_admin_only")


async def test_the_platform_admin_gets_the_months_use_by_purpose(setup: Setup) -> None:
    await signed_in_as(setup, "platform_admin")
    # The app's clock is 4 Nov 2026: this month is November in Melbourne.
    await add_call(setup.factory, START - timedelta(hours=1), "research", 14, credits_left=1986)
    await add_call(setup.factory, START - timedelta(days=10), "trigger", 140)
    setup.world.app.dependency_overrides[settings_dependency] = lambda: Settings(
        _env_file=None, coresignal_monthly_credits=1000
    )
    answer = await setup.client.get(USAGE, params={"months": 2})

    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert (body["month"], body["budget"], body["used"], body["level"]) == (
        "2026-11",
        1000,
        14,
        "ok",
    )
    assert (body["credits_left"], body["words"]) == (1986, "14 used of 1,000 this month.")
    assert [month["month"] for month in body["months"]] == ["2026-11", "2026-10"]
    assert body["months"][1]["by_purpose"][1] == {"purpose": "trigger", "calls": 1, "credits": 140}
    for bad in ("0", "13", "many"):
        refused = await setup.client.get(USAGE, params={"months": bad})
        assert refused.status_code == 422


async def test_with_sign_in_off_the_usage_opens_as_the_other_admin_pages(world: World) -> None:
    world.settings(auth_required=False)
    async with world.browser() as client:
        answer = await client.get(USAGE)
    assert answer.status_code == 200, answer.text
    assert answer.json()["used"] == 0


# --- The Health row on the real app ---------------------------------------------------------------


def probes_with(server: FakeCoreSignalServer, *, listed: bool = True) -> Probes:
    """Every other system's probe is free and fake; Core Signal's check is the real client's, on
    the fake server, written in the test database's call log."""

    async def claude(key: str) -> None:
        return None

    async def credits(settings: Settings) -> int:
        return 27

    async def coresignal(settings: Settings, sessions: Factory) -> int:
        ledger = DbLedger(sessions, monthly_credits=settings.coresignal_monthly_credits)
        async with real_client(server, ledger) as client:
            return await client.check()

    return Probes(
        claude_models=claude,
        signalhire_credits=credits,
        coresignal_check=coresignal,
        coresignal_listed=lambda app: listed,
    )


async def coresignal_row(setup: Setup, **params: str) -> dict[str, Any]:
    body = (await setup.client.get(HEALTH, params=params)).json()
    return next(item for item in body["checks"] if item["id"] == "coresignal")


async def test_the_health_row_is_ok_after_a_free_check_that_costs_nothing(setup: Setup) -> None:
    await signed_in_as(setup, "platform_admin")
    server = FakeCoreSignalServer()
    setup.world.app.state.health_probes = probes_with(server)
    setup.world.app.state.health_settings = Settings(_env_file=None, coresignal_api_key=KEY)
    await add_call(setup.factory, START - timedelta(hours=1), "research", 660, credits_left=1840)

    row = await coresignal_row(setup)
    assert (row["name"], row["state"], row["sentence"]) == (
        "Core Signal",
        "ok",
        "Working. 1,840 credits left. 660 used of 2,000 this month.",
    )
    assert server.charged == 0 and len(server.requests) == 1  # the free check: nothing charged
    checks_logged = [row for row in await all_calls(setup.factory) if row.purpose == "check"]
    assert [(row.kind, row.status, row.credits) for row in checks_logged] == [("search", 200, 0)]


async def test_a_failed_check_is_a_problem_and_80_per_cent_is_amber(setup: Setup) -> None:
    """A failed check is a problem; once it answers, 80% of the month is amber (watch, PLAN-V30),
    never a problem."""
    await signed_in_as(setup, "platform_admin")
    server = FakeCoreSignalServer(fail=[(429, {})])
    setup.world.app.state.health_probes = probes_with(server)
    setup.world.app.state.health_settings = Settings(_env_file=None, coresignal_api_key=KEY)
    await add_call(setup.factory, START - timedelta(hours=1), "tracking", 1600)

    row = await coresignal_row(setup)  # first: the check gets a 429
    assert (row["state"], row["sentence"]) == (
        "problem",
        "Too many requests. 1,600 used of 2,000 this month.",
    )
    again = await coresignal_row(setup, refresh="true")  # Check again: it answers this time
    assert again["state"] == "watch"
    assert again["sentence"] == (
        "Working. 1,600 used of 2,000 this month: 80% of the month's budget."
    )
    assert again["next_step"].startswith("Paid reads stop at 2,000 credits until 1 Dec.")


async def test_the_health_row_is_off_while_no_project_lists_core_signal(setup: Setup) -> None:
    await signed_in_as(setup, "platform_admin")
    server = FakeCoreSignalServer()
    setup.world.app.state.health_probes = probes_with(server, listed=False)
    setup.world.app.state.health_settings = Settings(_env_file=None, coresignal_api_key=KEY)

    row = await coresignal_row(setup)
    assert row["state"] == "off" and "no project lists Core Signal" in row["sentence"]
    assert server.requests == []  # nothing is asked while it is off
    async with setup.factory() as db:
        assert await db.scalar(select(func.count()).select_from(CoreSignalCall)) == 0
