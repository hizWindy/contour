"""PLAN-V35 T4-2: what Ops hands the rest of the engine.

The jobs another project's form picks from (Finance's "which job"), Ops' rows on a person's
Activity page in Admin, and Ops' tables on the Data tab. Every name is made up.
"""

import uuid
from typing import Any

import pytest

from apps.ops.picks import job_picks
from apps.ops.tables import Job
from core.auth.models import User
from tests.core.auth_world import World, make_platform_admin
from tests.ops.helpers import API, BOSS, add, as_person, person

pytestmark = pytest.mark.integration


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


def job(client: str, **values: Any) -> Job:
    return Job(id=uuid.uuid4(), client_name=client, source="hand", **values)


async def picks(world: World, word: str, limit: int = 20) -> list[tuple[str, str]]:
    async with world.factory() as db:
        return await job_picks(db, word, limit)


async def test_job_picks_lists_live_jobs_first(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    done = job("Northwind", site_address="9 Sample Parade", stage="done")
    live = job("Sample Freight", site_address="3 Sample Lane", stage="on_site")
    north = job("Northwind", site_address="1 Sample Street", stage="ordering", deal_name="Fitout")
    bare = job("Sample Legal", stage="design_approvals")
    gone = job("Sample Vets", stage="on_site")
    await add(world, done, live, north, bare, gone)
    async with as_person(world, "jones") as browser:
        assert (await browser.delete(f"{API}/jobs/{gone.id}?version=1")).status_code == 200
    # Live jobs first, A to Z; a Done job after them; a deleted one never.
    assert await picks(world, "") == [
        (str(north.id), "Northwind, 1 Sample Street"),
        (str(live.id), "Sample Freight, 3 Sample Lane"),
        (str(bare.id), "Sample Legal"),
        (str(done.id), "Northwind, 9 Sample Parade"),
    ]
    assert await picks(world, " NORTH ") == [
        (str(north.id), "Northwind, 1 Sample Street"),
        (str(done.id), "Northwind, 9 Sample Parade"),
    ]
    assert await picks(world, "lane") == [(str(live.id), "Sample Freight, 3 Sample Lane")]
    assert await picks(world, "fitout") == [(str(north.id), "Northwind, 1 Sample Street")]
    assert await picks(world, "vets") == []
    assert await picks(world, "%") == []  # a % is a plain character
    assert len(await picks(world, "", limit=2)) == 2
    assert len(await picks(world, "", limit=0)) == 1
    assert len(await picks(world, "", limit=10_000)) == 4


async def test_jobs_added_and_stages_changed_show_on_the_persons_activity(
    world: World, boss: User
) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    pat = await person(world, "patty", ["ops.jobs"])
    async with as_person(world, "jones") as browser:
        added = await browser.post(f"{API}/jobs", json={"client_name": "Northwind"})
        job_id = added.json()["id"]
        world.clock.advance(minutes=1)
        await browser.post(f"{API}/jobs/{job_id}/stage", json={"version": 1, "stage": "ordering"})
        world.clock.advance(minutes=1)
        # An edit of a date isn't on the Activity page: only jobs added and stages changed.
        await browser.patch(
            f"{API}/jobs/{job_id}", json={"version": 2, "agreed_handover": "2027-03-31"}
        )
    world.clock.advance(minutes=1)
    async with as_person(world, "patty") as browser:
        await browser.post(f"{API}/jobs/{job_id}/stage", json={"version": 3, "stage": "on_site"})
    async with as_person(world, "alkhair") as admin:
        mine = await admin.get(f"/api/v1/people/{jo.id}/activity/sent")
        assert mine.status_code == 200, mine.text
        assert mine.json()["total"] == 2
        assert [(item["what"], item["detail"], item["state"]) for item in mine.json()["items"]] == [
            ("Northwind", "Design and approvals to Ordering", "Job stage changed"),
            ("Northwind", "Design and approvals", "Job added"),
        ]
        theirs = (await admin.get(f"/api/v1/people/{pat.id}/activity/sent")).json()
        assert [(item["detail"], item["state"]) for item in theirs["items"]] == [
            ("Ordering to On site", "Job stage changed")
        ]


async def test_ops_tables_show_on_the_data_tab_read_only(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    async with as_person(world, "jones") as browser:
        added = await browser.post(
            f"{API}/jobs", json={"client_name": "Northwind", "budget_cents": 100}
        )
        await browser.post(
            f"{API}/jobs/{added.json()['id']}/variations",
            json={"version": 1, "description": "A new wall", "amount_cents": 5},
        )
        assert (await browser.get("/api/v1/data/tables")).status_code == 403
    async with as_person(world, "alkhair") as admin:
        tables = {
            table["table"]: table for table in (await admin.get("/api/v1/data/tables")).json()
        }
        for name in ("ops.jobs", "ops.variations", "ops.job_changes", "ops.csv_layouts"):
            assert name in tables, name
            assert tables[name]["group"] == "Ops"
            listed = await admin.get(f"/api/v1/data/tables/{name}")
            assert listed.status_code == 200, listed.text
            assert not any(column.get("editable") for column in tables[name]["columns"]), name
        found = await admin.get("/api/v1/data/tables/ops.jobs", params={"q": "northwind"})
        assert found.status_code == 200, found.text
        assert "Northwind" in found.text
