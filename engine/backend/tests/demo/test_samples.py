"""The demo's samples (PLAN-V39 T1-3): filled once, for the demo's own Platform admin.

On the test database, which stands in for `contour_demo` (the test set-up forces its name). The
fill runs behind the block on outside hosts, with a recorder under it, as in
`test_no_call_leaves.py`: the samples are made without a call leaving.

Integration: the test database and the memory model.
"""

import asyncio
from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from apps.calendar.tables import Connection
from apps.finance.tables import Claim
from apps.lead_finder.tables import Lead
from apps.ops.tables import Job
from core.auth import admin
from core.auth.models import User
from core.config import EDITABLE_KEYS, get_settings
from core.db.engine import get_engine
from core.demo import DemoRefused
from core.prefs.models import Setting
from demo import block, guard, samples
from tests.core.auth_world import FAST, GOOD
from tests.demo.network import Recorder
from tests.e2e import serve as fake

pytestmark = pytest.mark.integration

type Factory = async_sessionmaker[AsyncSession]
NOW = datetime.now(UTC)
COUNTED = (User, Lead, Claim, Job, Connection)


async def add_admin(factory: Factory, email: str = "demo.admin@example.com") -> User:
    async with factory() as db:
        return await admin.create_admin(
            db,
            email=email,
            username=email.split("@")[0].replace(".", ""),
            name="Demo Admin",
            password=GOOD,
            now=NOW,
            hasher=FAST,
            role="platform_admin",
        )


async def counts(factory: Factory) -> dict[str, int]:
    async with factory() as db:
        return {
            table.__tablename__: int(await db.scalar(select(func.count()).select_from(table)) or 0)
            for table in COUNTED
        }


@pytest.fixture
async def demo_database(
    recorder: Recorder,
    session_factory: Factory,
    server_env: Callable[..., None],
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[Factory]:
    """The runner's steps up to the samples: the settings, the mark, the runner's own values and
    the block."""
    monkeypatch.setattr(guard, "DATABASE", get_settings().postgres_db)
    server_env(DEMO_MODE="true", ANTHROPIC_API_KEY="")
    guard.require_settings(get_settings())
    async with session_factory() as db:
        await guard.write_mark(db, NOW)
        await db.commit()
    server_env(**guard.RUNNER_ENV)
    block.install(lookups=[get_settings().postgres_host])
    await get_engine().dispose()
    yield session_factory
    await get_engine().dispose()


# --- Once ----------------------------------------------------------------------------------------


def test_where_the_samples_stand_is_a_row_the_settings_page_never_reads_or_writes() -> None:
    assert samples.SAMPLES_KEY not in EDITABLE_KEYS
    assert len({samples.SAMPLES_KEY, guard.MARK_KEY}) == 2
    assert len(samples.SAMPLES_KEY) <= 64


async def test_only_one_start_fills_and_a_fill_that_stopped_is_never_tried_again(
    demo_database: Factory,
) -> None:
    async with demo_database() as db:
        assert await samples.samples_state(db) == "none"
        first = await samples.start_fill(db, fake, NOW)
    assert first == samples.Start(state="none")  # this start fills, with no admin

    # Another start, while the first is filling or after it stopped half way: nothing is added.
    async with demo_database() as db:
        assert await samples.start_fill(db, fake, NOW) == samples.Start(state="filling")

    async with demo_database() as db:
        await samples.end_fill(db, NOW, admin=False)
        await db.commit()
        assert await samples.samples_state(db) == "filled"
        assert await samples.start_fill(db, fake, NOW) == samples.Start(state="filled")


async def test_two_starts_at_once_only_one_fills(demo_database: Factory) -> None:
    async with demo_database() as one, demo_database() as two:
        assert await samples.begin_fill(one, NOW) is True
        waiting = asyncio.create_task(samples.begin_fill(two, NOW))
        await asyncio.sleep(0.2)  # the second waits for the first to decide
        await one.commit()
        assert await asyncio.wait_for(waiting, timeout=10) is False


async def test_the_fill_checks_the_demos_mark_first(
    session_factory: Factory, server_env: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(guard, "DATABASE", get_settings().postgres_db)
    server_env(DEMO_MODE="true", ANTHROPIC_API_KEY="")

    async with session_factory() as db:  # the demo's own name, but no mark
        with pytest.raises(DemoRefused, match="no demo mark"):
            await samples.start_fill(db, fake, NOW)
        assert await samples.samples_state(db) == "none"

    server_env(DEMO_MODE="false")
    async with session_factory() as db:  # not the demo at all
        with pytest.raises(DemoRefused, match="DEMO_MODE is off"):
            await samples.start_fill(db, fake, NOW)


async def test_an_admin_with_a_sample_persons_email_stops_the_fill(demo_database: Factory) -> None:
    await add_admin(demo_database, email=fake.DASH_REP[0])

    async with demo_database() as db:
        with pytest.raises(DemoRefused, match="one of the sample people"):
            await samples.start_fill(db, fake, NOW)
        assert await samples.samples_state(db) == "none"  # a start with another admin may fill


# --- The fill itself -----------------------------------------------------------------------------


async def test_the_samples_go_in_once_and_the_admins_samples_go_to_the_platform_admin(
    demo_database: Factory, recorder: Recorder
) -> None:
    person = await add_admin(demo_database)
    their_email = fake.DEMO_EMAIL

    # As the runner calls it: outside any event loop.
    said = await asyncio.to_thread(samples.fill_if_empty, date.today(), NOW)

    assert len(said) == 13
    after = await counts(demo_database)
    assert after["users"] == 3  # the admin, and the two sample people
    assert min(after.values()) > 0
    async with demo_database() as db:
        assert await samples.samples_state(db) == "filled"
        me = await db.get(User, person.id)
        assert me is not None
        # Pat in the made-up HubSpot, with the role and the password they had.
        assert (me.hubspot_owner_id, me.role) == (fake.DEMO_OWNER, "platform_admin")
        assert me.password_hash == person.password_hash
        mine = Claim.person_id == person.id
        assert (await db.scalar(select(func.count()).select_from(Claim).where(mine)) or 0) > 0
        managed = Job.manager_id == person.id
        assert await db.scalar(select(func.count()).select_from(Job).where(managed)) == len(
            fake.OPS_DEMO_JOBS
        )
        calendar = await db.scalar(select(Connection).where(Connection.user_id == person.id))
        assert calendar is not None and calendar.status == "connected"
        # No account was made for the fake backend's own "demo Admin".
        assert await db.scalar(select(User.id).where(User.email == their_email)) is None
        marks = set(await db.scalars(select(Setting.key)))
        assert {guard.MARK_KEY, samples.SAMPLES_KEY} <= marks
    assert their_email == fake.DEMO_EMAIL  # the fake backend's own value is back

    # A second start: people stay, and no second set of samples.
    again = await asyncio.to_thread(samples.fill_if_empty, date.today(), NOW)
    assert again == [samples.ALREADY_IN]
    assert await counts(demo_database) == after

    # Filling them made no outside call.
    assert block.refusals() == []
    assert recorder.left == []
