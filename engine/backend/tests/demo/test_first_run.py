"""The first run on a new demo database starts (PLAN-V39 T4-3).

What the browser run found: on a database the run engine had never used, a rep's "Start run"
never answered. The run engine makes its own tables the first time a run starts, and builds
three indexes without locking the table. Such a build waits for every open transaction that
still holds a view of the data, and the rep's own request held one. So each waited for the
other until the website gave up, on every try.

The demo's runner now makes those tables itself, before it serves (`serve.set_up_run_engine`).
These tests take the tables away, do the runner's step, and start a run as a rep: a Staff person
with the role's starting ticks, as an invited visitor is. A Platform admin's request never held
that view, which is why only the browser run found it.

Integration: the test database and the memory model.
"""

import asyncio
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import text

from demo import reset, serve
from tests.core.auth_world import GOOD
from tests.core.runs_fakes import wait_until_idle
from tests.demo.conftest import API, Factory, Site, open_browser, open_site, sign_in

pytestmark = pytest.mark.integration

REP = "rae.sample@example.com"
ANSWER_SECONDS = 15  # the website gives a start 20
INDEXES = text(
    "SELECT c.relname, i.indisvalid FROM pg_index i "
    "JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace "
    "WHERE n.nspname = :schema ORDER BY c.relname"
)
STEPS_DONE = text(f"SELECT count(*) FROM {reset.RUN_STEPS_SCHEMA}.{reset.RUN_STEPS_KEPT}")


async def a_database_the_run_engine_never_used(sessions: Factory) -> None:
    async with sessions() as db:
        await db.execute(text(f"DROP SCHEMA IF EXISTS {reset.RUN_STEPS_SCHEMA} CASCADE"))
        await db.commit()


async def add_a_rep(site: Site) -> None:
    """A Staff person with the role's starting ticks, added as the People tab adds one."""
    people = await site.get("/people")
    taken = {person["hubspot_owner"]["id"] for person in people if person["hubspot_owner"]}
    owners = (await site.get("/hubspot/owners"))["owners"]
    free = [owner["id"] for owner in owners if owner["id"] not in taken]
    made = await site.post(
        "/people",
        json={
            "name": "Rae Sample",
            "email": REP,
            "role": "staff",
            "hubspot_owner_id": free[0],
            "password": GOOD,
        },
    )
    assert (made["role"], "lead_finder.start_run" in made["features"]) == ("staff", True)


async def start_a_run(browser: httpx.AsyncClient) -> dict[str, Any]:
    """ "Start run" with the page's own starting choices. It must answer in time."""
    options = (await browser.get(f"{API}/lead-finder/run-options")).json()
    defaults = options["defaults"]
    params = {key: defaults[key] for key in ("cities", "triggers", "since_days", "area")}
    params["target_companies"] = options["target_companies"]["default"]
    answer = await asyncio.wait_for(
        browser.post(
            f"{API}/runs",
            json={"app": "lead_finder", "mode": "discovery", "params": params},
            headers={"Idempotency-Key": str(uuid.uuid4())},
        ),
        ANSWER_SECONDS,
    )
    assert answer.status_code == 201, answer.text
    started: dict[str, Any] = answer.json()
    return started


async def test_a_reps_first_run_on_a_new_database_starts_and_a_reset_keeps_it_so(
    demo_database: Factory,
) -> None:
    await a_database_the_run_engine_never_used(demo_database)

    assert await serve.set_up_run_engine() == serve.RUN_ENGINE_READY

    async with demo_database() as db:
        indexes = (await db.execute(INDEXES, {"schema": reset.RUN_STEPS_SCHEMA})).all()
        steps_done = await db.scalar(STEPS_DONE)
    # Every table and index is there and whole, the three built without a lock too.
    assert len(indexes) == 7
    assert [name for name, valid in indexes if not valid] == []

    async with open_site(demo_database, today=reset.today_of(reset.utc_now())) as site:
        await add_a_rep(site)
        async with open_browser(site.app) as rep:
            await sign_in(rep, REP)
            first = await start_a_run(rep)
            await wait_until_idle(site.app.state.run_manager, timeout=180)
            finished = (await rep.get(f"{API}/runs/{first['id']}")).json()
            assert finished["status"] == "done", finished

            # A reset empties the run engine's saved steps and keeps its list of steps done, so
            # nothing is built again inside a request: the next run starts at once too.
            await site.post("/demo/reset")
            async with demo_database() as db:
                assert await db.scalar(STEPS_DONE) == steps_done
                again = (await db.execute(INDEXES, {"schema": reset.RUN_STEPS_SCHEMA})).all()
            assert again == indexes
            await start_a_run(rep)
            await wait_until_idle(site.app.state.run_manager, timeout=180)


async def test_the_step_changes_nothing_on_a_database_that_has_the_tables(
    demo_database: Factory,
) -> None:
    await a_database_the_run_engine_never_used(demo_database)
    await serve.set_up_run_engine()
    async with demo_database() as db:
        before = (await db.execute(INDEXES, {"schema": reset.RUN_STEPS_SCHEMA})).all()
        steps_done = await db.scalar(STEPS_DONE)

    assert await serve.set_up_run_engine() == serve.RUN_ENGINE_READY  # each start does it

    async with demo_database() as db:
        assert (await db.execute(INDEXES, {"schema": reset.RUN_STEPS_SCHEMA})).all() == before
        assert await db.scalar(STEPS_DONE) == steps_done
