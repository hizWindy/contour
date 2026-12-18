"""The demo's checks on a real database, and its mark (PLAN-V39 T1-1, choice 7).

The integration tests' own database stands in for the demo's: the test set-up forces its name
(`leadfinder_test`), so `this_database` gives the guard that name for one test. One test leaves
the real name in place, to show that the database itself is asked what it is called.
"""

from datetime import UTC, datetime, timedelta

import psycopg
import pytest
from psycopg import sql
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from core.auth import admin
from core.config import Settings, get_settings
from core.demo import DemoRefused
from core.prefs import service as prefs
from core.prefs.models import Setting
from demo import guard
from tests.conftest import server_conninfo
from tests.core.auth_world import FAST, GOOD

pytestmark = pytest.mark.integration

type Factory = async_sessionmaker[AsyncSession]
NOW = datetime(2027, 1, 29, 3, 0, tzinfo=UTC)


@pytest.fixture
def this_database(monkeypatch: pytest.MonkeyPatch) -> str:
    """The test database, as the demo's own for one test."""
    name = get_settings().postgres_db
    assert name.startswith("leadfinder_test")
    monkeypatch.setattr(guard, "DATABASE", name)
    return name


def demo_settings(database: str = "contour_demo") -> Settings:
    """The demo's settings on this database. No key comes from this computer's environment."""
    return Settings(
        _env_file=None, demo_mode=True, postgres_db=database, **dict.fromkeys(guard.KEYS)
    )


async def add_a_person(factory: Factory) -> None:
    async with factory() as db:
        await admin.create_admin(
            db,
            email="jo.sample@example.com",
            username="josample",
            name="Jo Sample",
            password=GOOD,
            now=NOW,
            hasher=FAST,
        )


async def the_mark(factory: Factory) -> object:
    async with factory() as db:
        return await db.scalar(select(Setting.value).where(Setting.key == guard.MARK_KEY))


async def test_a_look_reads_the_name_the_people_and_the_mark(
    session_factory: Factory, this_database: str
) -> None:
    async with session_factory() as db:
        assert await guard.look(db) == guard.Found(name=this_database, people=False, mark=False)
    await add_a_person(session_factory)
    async with session_factory() as db:
        assert await guard.look(db) == guard.Found(name=this_database, people=True, mark=False)
    assert await the_mark(session_factory) is None  # a look writes nothing


async def test_the_database_itself_is_asked_for_its_name(session_factory: Factory) -> None:
    """Whatever the settings say, a database that isn't called contour_demo is never the demo's,
    and nothing is written to it."""
    assert guard.DATABASE == "contour_demo"
    async with session_factory() as db:
        with pytest.raises(DemoRefused, match="isn't named contour_demo"):
            await guard.require_database(db)
        with pytest.raises(DemoRefused, match="isn't named contour_demo"):
            await guard.write_mark(db, NOW)
        await db.commit()
    assert await the_mark(session_factory) is None
    async with session_factory() as db:
        demo = demo_settings()
        with pytest.raises(DemoRefused, match="isn't named contour_demo"):
            await guard.require_mark(db, demo)


async def test_a_new_database_gets_the_mark_once(
    session_factory: Factory, this_database: str
) -> None:
    async with session_factory() as db:
        assert (await guard.require_database(db)).new
        assert await guard.write_mark(db, NOW) is True
        await db.commit()
    assert await the_mark(session_factory) == {"site": "demo", "marked_at": NOW.isoformat()}
    # A second start finds it, and people made since don't matter any more.
    await add_a_person(session_factory)
    async with session_factory() as db:
        found = await guard.require_database(db)
        assert (found.people, found.mark, found.new) == (True, True, False)
        assert await guard.write_mark(db, NOW + timedelta(days=1)) is False
        await db.commit()
    assert await the_mark(session_factory) == {"site": "demo", "marked_at": NOW.isoformat()}


async def test_people_and_no_mark_is_someone_elses_database_and_nothing_is_written(
    session_factory: Factory, this_database: str
) -> None:
    await add_a_person(session_factory)
    async with session_factory() as db:
        with pytest.raises(DemoRefused, match="has people in it but no demo mark"):
            await guard.require_database(db)
        with pytest.raises(DemoRefused, match="has people in it but no demo mark"):
            await guard.write_mark(db, NOW)
        await db.commit()
    assert await the_mark(session_factory) is None
    # So the runner can't build the app on it either.
    guard.require_settings(demo_settings(this_database))
    with pytest.raises(DemoRefused, match="haven't passed"), guard.building():
        pass


async def test_the_mark_lets_the_runner_build(session_factory: Factory, this_database: str) -> None:
    guard.require_settings(demo_settings(this_database))
    async with session_factory() as db:
        await guard.write_mark(db, NOW)
        await db.commit()
    with guard.building():
        pass


async def test_a_step_that_deletes_checks_the_mark_again(
    session_factory: Factory, this_database: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    demo = demo_settings(this_database)
    async with session_factory() as db:
        with pytest.raises(DemoRefused, match="has no demo mark"):
            await guard.require_mark(db, demo)
        await guard.write_mark(db, NOW)
        await db.commit()
        await guard.require_mark(db, demo)
        # Never on a backend that isn't the demo, mark or no mark.
        with pytest.raises(DemoRefused, match="DEMO_MODE is off"):
            await guard.require_mark(db, Settings(_env_file=None))
        # Nor on a database with another name, mark or no mark.
        monkeypatch.setattr(guard, "DATABASE", "contour_demo")
        with pytest.raises(DemoRefused, match="isn't named contour_demo"):
            await guard.require_mark(db, demo)


async def test_the_settings_page_never_shows_or_removes_the_mark(
    session_factory: Factory, this_database: str
) -> None:
    async with session_factory() as db:
        await guard.write_mark(db, NOW)
        await db.commit()
    async with session_factory() as db:
        page = await prefs.get_settings_out(db)
        assert guard.MARK_KEY not in {field.key for field in page.fields}
        await prefs.patch_settings(db, {"company_cap_usd": "2.00"})
        await prefs.reset_settings(db, ["company_cap_usd"])
    assert await the_mark(session_factory) == {"site": "demo", "marked_at": NOW.isoformat()}


async def test_a_database_with_no_tables_is_new(monkeypatch: pytest.MonkeyPatch) -> None:
    """The demo's first start: the database is there and nothing is in it yet."""
    settings = get_settings()
    name = f"{settings.postgres_db}_empty"
    make = sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name))
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server_conninfo(settings), autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(make)
    engine = create_async_engine(settings.database_url(name))
    try:
        monkeypatch.setattr(guard, "DATABASE", name)
        async with async_sessionmaker(engine)() as db:
            found = await guard.require_database(db)
            assert found == guard.Found(name=name, people=False, mark=False, tables=False)
            assert found.new
            # The mark waits for the migration: it is never written where there are no tables.
            with pytest.raises(DemoRefused, match="no tables yet"):
                await guard.write_mark(db, NOW)
    finally:
        await engine.dispose()
        with psycopg.connect(server_conninfo(settings), autocommit=True) as connection:
            connection.execute(drop)
