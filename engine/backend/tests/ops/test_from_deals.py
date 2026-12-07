"""PLAN-V35 T4-2, choice 26: jobs from won deals.

A won Sales Pipeline deal makes one job and a second run makes none; a Whales Pipeline deal makes
none; old deals stay out of the daily job; a deleted job's deal doesn't come back; and Sales'
"Hand over to Ops" finds the deal's job or makes it. Nothing is written to HubSpot: the tests'
app has no HubSpot key. The clock starts on 4 Nov 2026 (Melbourne). Every name is made up.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select

from apps.ops import from_deals
from apps.ops.app import APP
from apps.ops.from_deals import JOB_KEY, Made, budget_of, make_jobs
from apps.ops.tables import Job, JobChange
from core.auth.models import User
from core.schedules.jobs import JobContext, JobSettingsError
from tests.core.auth_world import World, all_rows, make_platform_admin
from tests.ops.helpers import API, BOSS, add, as_person, company, deal, person

pytestmark = pytest.mark.integration

NOW = datetime(2026, 11, 4, 9, 0, tzinfo=UTC)
TODAY = date(2026, 11, 4)


@pytest.fixture
async def boss(world: World) -> User:
    return await make_platform_admin(world, name=BOSS)


async def run(world: World, days: int = 90, now: datetime = NOW) -> Made:
    async with world.factory() as db:
        return await make_jobs(db, look_back_days=days, now=now)


async def test_a_won_deal_makes_one_job_and_a_second_run_makes_none(world: World) -> None:
    await add(world, company("301", "Northwind"))
    await add(
        world,
        deal(
            "901",
            "301",
            "Northwind - Fitout",
            amount_aud=Decimal("1200000.50"),
            close_date=date(2026, 10, 30),
        ),
    )
    assert await run(world) == Made(made=1, undated=0)
    made = (await all_rows(world, Job))[0]
    assert (made.client_name, made.hubspot_company_id, made.hubspot_deal_id) == (
        "Northwind",
        "301",
        "901",
    )
    assert (made.deal_name, made.stage, made.source) == (
        "Northwind - Fitout",
        "design_approvals",
        "deal",
    )
    assert (made.budget_cents, made.spent_cents, made.percent_done) == (120_000_050, 0, 0)
    assert (made.manager_id, made.agreed_handover, made.created_by) == (None, None, None)
    kept = (await all_rows(world, JobChange))[0]
    assert (kept.job_id, kept.field, kept.to_value, kept.changed_by) == (
        made.id,
        "created",
        "design_approvals",
        None,
    )

    assert await run(world) == Made(made=0, undated=0)
    assert await run(world, now=NOW + timedelta(days=1)) == Made(made=0, undated=0)
    assert len(await all_rows(world, Job)) == 1
    assert len(await all_rows(world, JobChange)) == 1


async def test_only_a_won_sales_pipeline_deal_makes_a_job(world: World) -> None:
    await add(world, company("301", "Northwind"), company("302", "Sample Logistics Pty Ltd"))
    recent = date(2026, 10, 30)
    await add(
        world,
        # A Whales Pipeline deal makes none, signed or not.
        deal(
            "801",
            "301",
            "Northwind - Whale",
            pipeline="Whales Pipeline",
            stage="Contract Signed - transfer to main pipeline",
            close_date=recent,
        ),
        # Not won yet, lost, and another pipeline.
        deal("802", "301", "Northwind - Open", stage="Proposal Sent", close_date=recent),
        deal("803", "301", "Northwind - Lost", stage="Closed Lost", close_date=recent),
        deal("804", "301", "Northwind - Other", pipeline="Partner Pipeline", close_date=recent),
        deal("805", "301", "Northwind - None", pipeline=None, close_date=recent),
        # Won, in the Sales Pipeline, however its labels are typed.
        deal(
            "806",
            "302",
            "Sample Logistics - Fitout",
            pipeline="  sales   PIPELINE ",
            stage="ordered -  contract SIGNED",
            close_date=recent,
        ),
    )
    assert await run(world) == Made(made=1, undated=0)
    assert [found.hubspot_deal_id for found in await all_rows(world, Job)] == ["806"]


async def test_old_deals_stay_out_of_the_daily_job(world: World) -> None:
    await add(world, company("301", "Northwind"))
    await add(
        world,
        deal("901", "301", "Won 91 days ago", close_date=TODAY - timedelta(days=91)),
        deal("902", "301", "Won 90 days ago", close_date=TODAY - timedelta(days=90)),
        # No close date: the Melbourne day it entered its stage counts. 2 pm UTC on 5 Aug is
        # 6 Aug in Melbourne: 90 days back, so it is in.
        deal(
            "903",
            "301",
            "Entered 90 days ago",
            stage_entered_at=datetime(2026, 8, 5, 14, tzinfo=UTC),
        ),
        deal(
            "904",
            "301",
            "Entered 91 days ago",
            stage_entered_at=datetime(2026, 8, 5, 13, tzinfo=UTC),
        ),
        # No day at all: left for a person, and counted.
        deal("905", "301", "No day"),
        deal("906", "301", "Won years ago", close_date=date(2023, 5, 1)),
    )
    assert await run(world) == Made(made=2, undated=1)
    made = {found.hubspot_deal_id for found in await all_rows(world, Job)}
    assert made == {"902", "903"}
    # A longer look back (the Admin setting) brings the older ones in, once.
    assert await run(world, days=3650) == Made(made=3, undated=1)
    assert await run(world, days=3650) == Made(made=0, undated=1)


async def test_the_new_job_takes_what_the_deal_has(world: World) -> None:
    assert budget_of(None) is None
    assert budget_of(Decimal("0")) is None  # a deal worth A$0 gives no budget, never A$0
    assert budget_of(Decimal("480000")) == 48_000_000
    assert budget_of(Decimal("0.005")) == 1
    assert budget_of(Decimal("-5")) is None  # a budget is never below zero
    assert budget_of(Decimal("999999999999")) is None  # more than a job keeps
    await add(world, company("301", "   "))
    await add(world, deal("901", "301", "Sample Freight - Fitout", close_date=TODAY))
    await run(world)
    made = (await all_rows(world, Job))[0]
    # No amount in HubSpot: no budget yet. No company name: the deal's name.
    assert (made.client_name, made.budget_cents) == ("Sample Freight - Fitout", None)


async def test_a_deleted_jobs_deal_doesnt_come_back(world: World, boss: User) -> None:
    await person(world, "jones", ["ops.jobs"])
    await add(world, company("301", "Northwind"))
    await add(world, deal("901", "301", "Northwind - Fitout", close_date=date(2026, 10, 30)))
    await run(world)
    made = (await all_rows(world, Job))[0]
    async with as_person(world, "jones") as browser:
        assert (await browser.delete(f"{API}/jobs/{made.id}?version=1")).status_code == 200
        assert await run(world) == Made(made=0, undated=0)
        assert len(await all_rows(world, Job)) == 1
        answer = await browser.post(f"{API}/jobs/from-deal/901")
        assert (answer.status_code, answer.json()["code"]) == (409, "job_deleted")
        assert answer.json()["detail"] == (
            "An Admin can bring it back from Show deleted on the Jobs page."
        )


async def test_hand_over_to_ops_finds_the_deals_job_or_makes_it(world: World, boss: User) -> None:
    jo = await person(world, "jones", ["ops.jobs"])
    await add(world, company("301", "Northwind"))
    await add(
        world,
        # Won long ago: the daily job leaves it, and a person can still hand it over.
        deal(
            "901",
            "301",
            "Northwind - Fitout",
            amount_aud=Decimal("90000"),
            close_date=date(2024, 2, 1),
        ),
        deal("902", "301", "Northwind - Open", stage="Proposal Sent"),
        deal(
            "903",
            "301",
            "Northwind - Whale",
            pipeline="Whales Pipeline",
            stage="Contract Signed - transfer to main pipeline",
        ),
    )
    async with as_person(world, "jones") as browser:
        first = await browser.post(f"{API}/jobs/from-deal/901")
        assert first.status_code == 200, first.text
        body = first.json()
        assert body["made"] is True
        assert (body["job"]["client_name"], body["job"]["hubspot_deal_id"]) == ("Northwind", "901")
        assert (body["job"]["budget_cents"], body["job"]["stage"]) == (
            9_000_000,
            "design_approvals",
        )
        assert body["job"]["history"][0]["by"] == {"id": str(jo.id), "name": "Jones Sample"}

        again = await browser.post(f"{API}/jobs/from-deal/901")
        assert again.status_code == 200, again.text
        assert (again.json()["made"], again.json()["job"]["id"]) == (False, body["job"]["id"])

        for deal_id in ("902", "903"):
            refused = await browser.post(f"{API}/jobs/from-deal/{deal_id}")
            assert (refused.status_code, refused.json()["code"]) == (409, "deal_not_won"), deal_id
            assert refused.json()["title"] == "This deal can't be handed over yet"
        missing = await browser.post(f"{API}/jobs/from-deal/999")
        assert (missing.status_code, missing.json()["code"]) == (404, "deal_not_found")
        assert (await browser.post(f"{API}/jobs/from-deal/a%20b")).status_code == 422
    assert len(await all_rows(world, Job)) == 1


async def test_two_starts_at_once_make_one_job(world: World) -> None:
    await add(world, company("301", "Northwind"))
    await add(world, deal("901", "301", "Northwind - Fitout", close_date=date(2026, 10, 30)))
    async with world.factory() as first, world.factory() as second:
        found = await from_deals.won_deals(first, TODAY - timedelta(days=90))
        same = await from_deals.won_deals(second, TODAY - timedelta(days=90))
        assert [item.id for item in found] == [item.id for item in same] == ["901"]
        one = await from_deals._insert(first, found[0], by=None, now=NOW)
        await first.commit()
        two = await from_deals._insert(second, same[0], by=None, now=NOW)
        await second.commit()
    assert one is not None
    assert two is None
    assert len(await all_rows(world, Job)) == 1
    assert len(await all_rows(world, JobChange)) == 1


async def test_the_daily_job_is_off_by_default_at_6_20_and_free(world: World) -> None:
    (spec,) = APP.jobs
    assert (spec.key, spec.project, spec.title) == (JOB_KEY, "ops", "Ops: jobs from won deals")
    assert spec.default is not None
    assert spec.default.enabled is False
    assert (spec.default.cadence.every, spec.default.cadence.unit, spec.default.cadence.at) == (
        1,
        "days",
        time(6, 20),
    )
    assert spec.check_settings is from_deals.check_settings
    assert from_deals.check_settings({}) == {}
    with pytest.raises(JobSettingsError):
        from_deals.check_settings({"days": 5})
    assert spec.describe is from_deals.describe
    assert "Nothing is written to HubSpot" in from_deals.describe({})
    context = JobContext(app=world.app, schedule_id=uuid.uuid4(), settings={}, now=NOW)
    assert spec.estimate is from_deals.estimate
    estimate = await from_deals.estimate(context)
    assert (estimate.valid, estimate.worst_usd) == (True, Decimal(0))

    await add(world, company("301", "Northwind"))
    await add(world, deal("901", "301", "Northwind - Fitout", close_date=date(2026, 10, 30)))
    result = await spec.start(context)
    assert result.ref == "jobs-from-deals:2026-11-04"
    async with world.factory() as db:
        assert (await db.scalars(select(Job.hubspot_deal_id))).all() == ["901"]
