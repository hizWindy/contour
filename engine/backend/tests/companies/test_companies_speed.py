"""The Companies page stays fast on a copy the size of Contour's HubSpot (PLAN-V10 B2, D1).

13,913 made-up companies (the 9 Nov copy), with offices, deals and 40,000 people, and nine in ten
with a last activity (PLAN-V18 T1-6: the list's default order). A page of the list must come back
in under 300 ms and the prep box's matches in under 150 ms (both TBC). Each is timed three times
after one warm-up, and the best time counts, so a busy laptop doesn't fail it.

The list's new signs (PLAN-V36 T2-4) read the partial index `ix_memory_new_sign_for` (T2-6,
migration 0052), not the whole memory table: 3,000 made-up notes, 1 in 50 a new sign, and the
plan is checked as a reused (generic) plan, the kind a pooled connection keeps.
"""

import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql.asyncpg import PGDialect_asyncpg

from apps.companies.store import _new_signs
from core.auth import admin
from tests.core.auth_world import FAST, GOOD, World, build_world, sign_in

pytestmark = pytest.mark.integration
API = "/api/v1/companies"
COMPANIES = 13_913
PEOPLE = 40_000
LIST_MS = 300  # TBC
SEARCH_MS = 150  # TBC
NOTES = 3_000


@pytest.fixture
def world(session_factory: Any) -> World:
    return build_world(session_factory)


async def fill(world: World) -> None:
    async with world.factory() as db:
        await db.execute(
            text(
                """
                INSERT INTO core.hubspot_companies
                    (hubspot_id, name, domain, city, industry, employees, owner,
                     last_contacted, last_activity, source)
                SELECT 'f' || g,
                       'Company ' || lpad(g::text, 5, '0'),
                       'company' || g || '.com.au',
                       (ARRAY['Melbourne', 'Perth', 'Adelaide', 'Sydney'])[1 + g % 4],
                       'Industry ' || (g % 40),
                       10 + g % 900,
                       'Owner ' || (g % 12),
                       DATE '2024-01-01' + (g % 700),
                       CASE WHEN g % 10 = 0 THEN NULL
                            ELSE TIMESTAMPTZ '2024-01-01 09:00+11'
                                 + ((g * 37) % 1000) * INTERVAL '1 day' END,
                       'api'
                FROM generate_series(1, :companies) AS g
                """
            ),
            {"companies": COMPANIES},
        )
        await db.execute(
            text(
                """
                INSERT INTO core.hubspot_offices (hubspot_company_id, label, city, lease_expiry)
                SELECT 'f' || g, 'Office ' || g, 'Perth', DATE '2026-01-01' + (g % 2000)
                FROM generate_series(1, :companies) AS g
                WHERE g % 3 <> 0
                """
            ),
            {"companies": COMPANIES},
        )
        await db.execute(
            text(
                """
                INSERT INTO core.hubspot_deals (hubspot_deal_id, hubspot_company_id, name, stage)
                SELECT 'd' || g, 'f' || g, 'Deal ' || g,
                       (ARRAY['Lead', 'Closed lost', 'Ordered - Contract Signed', 'Dissolved'])
                           [1 + g % 4]
                FROM generate_series(1, :companies, 2) AS g
                """
            ),
            {"companies": COMPANIES},
        )
        await db.execute(
            text(
                """
                INSERT INTO core.hubspot_contacts (hubspot_id, hubspot_company_id, name)
                SELECT 'p' || g, 'f' || (1 + g % :companies), 'Person ' || g
                FROM generate_series(1, :people) AS g
                """
            ),
            {"companies": COMPANIES, "people": PEOPLE},
        )
        await db.commit()
        for table in ("hubspot_companies", "hubspot_offices", "hubspot_deals", "hubspot_contacts"):
            await db.execute(text(f"ANALYZE core.{table}"))
        # ANALYZE in a transaction that rolls back keeps no numbers, so commit it. Without this
        # the planner used whatever an earlier test left: on 6 Dec 2026 a stale copy made it guess
        # 2 matches for "company 12" (there are 1,000) and join row by row, 430 ms (PLAN-V34).
        await db.commit()


@asynccontextmanager
async def admin_browser(world: World) -> AsyncIterator[httpx.AsyncClient]:
    async with world.factory() as db:
        await admin.create_person(
            db,
            email="lena@example.test",
            username="lena",
            name="Lena",
            role="admin",
            apps=[],
            password=GOOD,
            now=world.clock.now,
            hasher=FAST,
        )
    async with world.browser() as client:
        assert (await sign_in(client, login="lena")).status_code == 200
        yield client


async def best_ms(client: httpx.AsyncClient, path: str) -> float:
    assert (await client.get(path)).status_code == 200, path  # the warm-up
    times = []
    for _ in range(3):
        started = time.perf_counter()
        answer = await client.get(path)
        times.append((time.perf_counter() - started) * 1000)
        assert answer.status_code == 200, path
    return min(times)


async def test_a_page_and_the_prep_box_are_fast_on_a_full_copy(world: World) -> None:
    await fill(world)
    async with admin_browser(world) as client:
        assert (await client.get(API)).json()["total"] == COMPANIES
        timings = {
            path: await best_ms(client, path)
            for path in (
                API,  # by last activity, the newest first (PLAN-V18 T1-6)
                f"{API}?sort=last_activity&offset=5000",
                f"{API}?sort=name",  # the default before PLAN-V18
                f"{API}?sort=lease",
                f"{API}?sort=last_talk&offset=5000",
                f"{API}?q=company%2012",
                f"{API}?city=Perth&deal=open",
            )
        }
        search = await best_ms(client, f"{API}/search?q=person%201234")
    print({**timings, "search": search})  # the numbers go in the plan's Log
    for path, took in timings.items():
        assert took < LIST_MS, (path, took)
    assert search < SEARCH_MS, search


async def test_the_new_signs_read_their_own_index(world: World) -> None:
    async with world.factory() as db:
        await db.execute(
            text(
                """
                INSERT INTO core.memory (id, app, kind, content, url, meta, embedding, created_at)
                SELECT gen_random_uuid(), 'lead_finder', 'source_note', 'Note ' || g,
                       'https://news.example/' || g,
                       CASE WHEN g % 50 = 0
                            THEN jsonb_build_object('origin', 'web', 'new_sign_for', 'f' || g)
                            ELSE jsonb_build_object('origin', 'web') END,
                       ARRAY(SELECT random() FROM generate_series(1, 384) WHERE g > 0)::vector,
                       now() - (g % 60) * INTERVAL '1 day'
                FROM generate_series(1, :notes) AS g
                """
            ),
            {"notes": NOTES},
        )
        await db.commit()
        await db.execute(text("ANALYZE core.memory"))
        await db.commit()
        since = datetime.now(UTC) - timedelta(days=30)
        query = select(_new_signs(since)).compile(dialect=PGDialect_asyncpg())  # type: ignore[no-untyped-call]
        plan = await db.execute(text(f"EXPLAIN (GENERIC_PLAN) {query}"))
        lines = "\n".join(row[0] for row in plan)
    assert "ix_memory_new_sign_for" in lines, lines
    assert "Seq Scan" not in lines, lines
