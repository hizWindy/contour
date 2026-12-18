"""The demo's samples (PLAN-V39 T1-3): filled once, for the demo's own Platform admin.

On the test database, which stands in for `contour_demo` (the test set-up forces its name). The
fill runs behind the block on outside hosts, with a recorder under it, as in
`test_no_call_leaves.py`: the samples are made without a call leaving.

Integration: the test database and the memory model.
"""

import asyncio
from collections.abc import Callable
from datetime import date

import pytest
from sqlalchemy import func, select

from apps.calendar.tables import Connection
from apps.finance.tables import Claim
from apps.lead_finder.tables import Lead
from apps.ops.tables import Job
from core.auth.models import User
from core.config import EDITABLE_KEYS, get_settings
from core.demo import DemoRefused
from core.prefs.models import Setting
from demo import block, guard, reset, samples
from tests.demo.conftest import NOW, Factory, add_admin
from tests.demo.network import Recorder
from tests.e2e import samples as shared
from tests.e2e import serve as fake

pytestmark = pytest.mark.integration

COUNTED = (User, Lead, Claim, Job, Connection)


async def counts(factory: Factory) -> dict[str, int]:
    async with factory() as db:
        return {
            table.__tablename__: int(await db.scalar(select(func.count()).select_from(table)) or 0)
            for table in COUNTED
        }


# --- Once ----------------------------------------------------------------------------------------


def test_where_the_samples_stand_is_a_row_the_settings_page_never_reads_or_writes() -> None:
    assert samples.SAMPLES_KEY not in EDITABLE_KEYS
    assert len({samples.SAMPLES_KEY, guard.MARK_KEY}) == 2
    assert len(samples.SAMPLES_KEY) <= 64


async def test_only_one_start_fills_and_nothing_is_added_to_a_fill_that_stopped(
    demo_database: Factory,
) -> None:
    async with demo_database() as db:
        assert await samples.samples_state(db) == "none"
        first = await samples.start_fill(db, NOW)
    assert first == samples.Start(state="none")  # this start fills, with no admin

    # Another fill, after the first stopped half way: nothing is added on top. The reset wipes
    # and fills again (`test_reset.py`).
    async with demo_database() as db:
        assert await samples.start_fill(db, NOW) == samples.Start(state="filling")
        assert await samples.where_samples_stand(db) == samples.Stand("filling")
    assert await samples.fill_once(demo_database, today=date.today(), now=NOW) == [
        samples.NOT_FINISHED
    ]
    async with demo_database() as db:
        assert await samples.samples_state(db) == "filling"  # and it never says "filled"

    async with demo_database() as db:
        await samples.end_fill(db, NOW, admin=False, groups=12)
        await db.commit()
        assert await samples.samples_state(db) == "filled"
        # A whole fill is in, so the samples' own settings were saved (PLAN-V39 T4-3).
        assert await samples.where_samples_stand(db) == samples.Stand(
            "filled", filled_at=NOW, settings=True
        )
        assert await samples.start_fill(db, NOW) == samples.Start(state="filled")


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
            await samples.start_fill(db, NOW)
        assert await samples.samples_state(db) == "none"

    server_env(DEMO_MODE="false")
    async with session_factory() as db:  # not the demo at all
        with pytest.raises(DemoRefused, match="DEMO_MODE is off"):
            await samples.start_fill(db, NOW)


async def test_an_admin_with_a_sample_persons_email_stops_the_fill(demo_database: Factory) -> None:
    await add_admin(demo_database, email=shared.DASH_REP[0])

    async with demo_database() as db:
        with pytest.raises(DemoRefused, match="one of the sample people"):
            await samples.start_fill(db, NOW)
        assert await samples.samples_state(db) == "none"  # a start with another admin may fill


async def test_a_first_fill_that_stopped_half_way_still_gets_its_settings(
    demo_database: Factory,
) -> None:
    """PLAN-V39 T4-3. The samples' row says whether a fill has saved the samples' own settings
    once. A first fill that stopped half way hasn't, so the reset that does it again saves
    them. After that a reset saves none."""
    await add_admin(demo_database)
    async with demo_database() as db:
        assert await samples.begin_fill(db, NOW)  # the first fill began, and stopped there
        await db.commit()
        assert (await samples.where_samples_stand(db)).settings is False
        assert await db.scalar(select(Setting.value).where(Setting.key == "bd_team_name")) is None

    said = await asyncio.to_thread(reset.at_start, NOW)

    assert said[0] == reset.HALF_FILLED
    async with demo_database() as db:
        rows = await db.execute(
            select(Setting.key, Setting.value).where(Setting.key.in_(shared.SAMPLE_SETTINGS))
        )
        values: dict[str, object] = {key: value for key, value in rows}
        assert values == {
            "bd_team_name": shared.DASH_TEAM,
            "ai_strategy_question_enabled": True,
            "ai_strategy_news_enabled": True,
        }
        stand = await samples.where_samples_stand(db)
        assert (stand.state, stand.settings) == ("filled", True)
        # The next reset is told to keep them, and its row keeps saying so.
        assert await samples.set_filling(db, NOW) is True
        assert (await samples.where_samples_stand(db)).settings is True
        await db.rollback()


async def test_a_row_written_before_the_reset_kept_settings_counts_a_whole_fill(
    demo_database: Factory,
) -> None:
    """A demo filled before PLAN-V39 T4-3 has a row with no word on its settings. A whole fill
    saved them then, so "filled" says enough; a fill that stopped half way doesn't."""
    old = {"state": "filled", "filled_at": NOW.isoformat(), "admin": True, "groups": 14}
    async with demo_database() as db:
        db.add(Setting(key=samples.SAMPLES_KEY, value=old))
        await db.flush()
        assert (await samples.where_samples_stand(db)).settings is True
        assert await samples.set_filling(db, NOW) is True
        await db.rollback()
    half = {"state": "filling", "started_at": NOW.isoformat()}
    async with demo_database() as db:
        db.add(Setting(key=samples.SAMPLES_KEY, value=half))
        await db.flush()
        assert (await samples.where_samples_stand(db)).settings is False
        assert await samples.set_filling(db, NOW) is False
        await db.rollback()


async def test_anyone_with_a_sample_persons_email_stops_the_first_fill(
    demo_database: Factory,
) -> None:
    """The fill deletes the account at a sample person's email and makes it again. Before the
    first fill that account is nobody's sample: it is a person's own, so nothing starts."""
    await add_admin(demo_database)
    await add_admin(demo_database, email=shared.CLAIMS_APPROVER[0], name="Pat Byhand", role="staff")

    async with demo_database() as db:
        with pytest.raises(DemoRefused, match="has the email of one of the sample people"):
            await samples.start_fill(db, NOW)
        assert await samples.samples_state(db) == "none"
        assert await db.scalar(select(func.count()).select_from(User)) == 2  # both still there


async def test_a_sample_persons_username_held_by_someone_else_stops_nothing(
    demo_database: Factory,
) -> None:
    """PLAN-V39 T4-3: a username decides nothing. The Platform admin has Jo's and a person made
    by hand has Pat's: the samples go in, each sample person takes the next free username, and
    the two accounts are as they were."""
    jo_email, jo_username, _ = shared.DASH_REP
    pat_email, pat_username, _ = shared.CLAIMS_APPROVER
    boss = await add_admin(demo_database, email=f"{jo_username}@example.com")
    other = await add_admin(
        demo_database, email=f"{pat_username}@example.com", name="Pat Byhand", role="staff"
    )
    assert (boss.username, other.username) == (jo_username, pat_username)

    said = await asyncio.to_thread(reset.at_start, NOW)

    assert said[-1] == samples.ADMIN_IS_PAT
    async with demo_database() as db:
        assert await samples.samples_state(db) == "filled"
        logins = await db.execute(select(User.email, User.username))
        names = {email: username for email, username in logins}
        kept = {
            person.id: (person.email, person.username, person.password_hash, person.role)
            for person in (await db.scalars(select(User))).all()
        }
    assert names == {
        boss.email: jo_username,
        other.email: pat_username,
        jo_email: f"{jo_username}2",
        pat_email: f"{pat_username}2",
    }
    assert kept[boss.id] == (boss.email, jo_username, boss.password_hash, "platform_admin")
    assert kept[other.id] == (other.email, pat_username, other.password_hash, "staff")


# --- The fill itself -----------------------------------------------------------------------------


async def test_the_samples_go_in_once_and_the_admins_samples_go_to_the_platform_admin(
    demo_database: Factory, recorder: Recorder
) -> None:
    person = await add_admin(demo_database)

    # As the runner calls it: outside any event loop.
    said = await asyncio.to_thread(reset.at_start, NOW)

    assert len(said) == 14 and said[-1] == samples.ADMIN_IS_PAT
    assert said[-2].startswith("Added 40 made-up HubSpot companies")
    after = await counts(demo_database)
    assert after["users"] == 3  # the admin, and the two sample people
    assert min(after.values()) > 0
    async with demo_database() as db:
        assert await samples.samples_state(db) == "filled"
        me = await db.get(User, person.id)
        assert me is not None
        # Pat in the made-up HubSpot, with the role and the password they had.
        assert (me.hubspot_owner_id, me.role) == (shared.DEMO_OWNER, "platform_admin")
        assert me.password_hash == person.password_hash
        mine = Claim.person_id == person.id
        assert (await db.scalar(select(func.count()).select_from(Claim).where(mine)) or 0) > 0
        managed = Job.manager_id == person.id
        assert await db.scalar(select(func.count()).select_from(Job).where(managed)) == len(
            shared.OPS_DEMO_JOBS
        )
        calendar = await db.scalar(select(Connection).where(Connection.user_id == person.id))
        assert calendar is not None and calendar.status == "connected"
        # No account was made for the fake backend's own "demo Admin".
        assert await db.scalar(select(User.id).where(User.email == fake.DEMO_EMAIL)) is None
        marks = set(await db.scalars(select(Setting.key)))
        assert {guard.MARK_KEY, samples.SAMPLES_KEY} <= marks

    # A second start: people stay, and no second set of samples.
    again = await asyncio.to_thread(reset.at_start, NOW)
    assert again == [samples.ALREADY_IN]
    assert await counts(demo_database) == after

    # Filling them made no outside call.
    assert block.refusals() == []
    assert recorder.left == []
