"""PLAN-V30 T3-1: each person's own choices (`core.user_prefs`, `core/prefs/personal.py`), like the
dashboard that opens first. One row a person and key, the last save wins, None takes it away, and
a person's rows go with the person. Migration 0037 adds the table and takes it away again.
"""

import asyncio
import uuid
from collections.abc import Iterator
from typing import cast

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql
from psycopg.rows import dict_row
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from core.auth.models import User
from core.config import get_settings
from core.prefs.models import UserPref
from core.prefs.personal import read_pref, save_pref
from tests.conftest import alembic_config, server_conninfo

REVISION = "0037_v30_dashboards"


@pytest.mark.parametrize("key", ["", "Dashboards.Star", "dashboards..star", "a" * 65, "star!"])
async def test_a_key_is_codes_own_short_name(key: str) -> None:
    nowhere = cast(AsyncSession, None)  # the key is checked before the database is asked
    with pytest.raises(ValueError):
        await read_pref(nowhere, uuid.uuid4(), key)
    with pytest.raises(ValueError):
        await save_pref(nowhere, uuid.uuid4(), key, "bd")


def person(login: str) -> User:
    return User(email=f"{login}@example.test", name=login.title(), password_hash="$argon2id$x")


@pytest.mark.integration
async def test_a_choice_is_kept_for_each_person_and_the_last_save_wins(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    pat, sam = person("pat"), person("sam")
    async with session_factory() as db:
        db.add_all([pat, sam])
        await db.commit()
        assert await read_pref(db, pat.id, "dashboards.star") is None
        await save_pref(db, pat.id, "dashboards.star", "bd")
        await save_pref(db, sam.id, "dashboards.star", "sales")
        await save_pref(db, pat.id, "dashboards.star", "overview")
        assert await read_pref(db, pat.id, "dashboards.star") == "overview"
        assert await read_pref(db, sam.id, "dashboards.star") == "sales"
        await save_pref(db, pat.id, "dashboards.star", None)
        assert await read_pref(db, pat.id, "dashboards.star") is None
        await save_pref(db, pat.id, "dashboards.star", None)  # nothing to take away: fine

    async def save(value: str) -> None:
        async with session_factory() as own:
            await save_pref(own, sam.id, "dashboards.star", value)

    await asyncio.gather(*(save(value) for value in ("bd", "sales", "overview")))
    async with session_factory() as db:
        rows = (await db.scalars(select(UserPref).where(UserPref.user_id == sam.id))).all()
        assert len(rows) == 1  # two saves at once never make two rows
        await db.execute(delete(User).where(User.id == sam.id))
        await db.commit()
        assert (await db.scalars(select(UserPref))).all() == []  # it went with its person


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    settings = get_settings()
    name = f"{settings.postgres_db}_migprefs"
    server = server_conninfo(settings)
    drop = sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name))
    with psycopg.connect(server, autocommit=True) as connection:
        connection.execute(drop)
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        yield settings.database_url(name), server_conninfo(settings, name)
    finally:
        with psycopg.connect(server, autocommit=True) as connection:
            connection.execute(drop)


def table_there(conninfo: str) -> bool:
    with psycopg.connect(conninfo, autocommit=True, row_factory=dict_row) as connection:
        found = connection.execute("SELECT to_regclass('core.user_prefs') AS t").fetchone()
    assert found is not None
    return found["t"] is not None


@pytest.mark.integration
def test_0037_adds_each_persons_choices_and_runs_down(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    before = ScriptDirectory.from_config(config).get_revision(REVISION).down_revision
    assert isinstance(before, str)
    command.upgrade(config, before)
    assert table_there(conninfo) is False
    command.upgrade(config, REVISION)
    assert table_there(conninfo) is True
    user = uuid.uuid4()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(
            "INSERT INTO core.users (id, email, name, password_hash) "
            "VALUES (%s, 'pat@example.test', 'Pat', '$argon2id$x')",
            (user,),
        )
        connection.execute(
            "INSERT INTO core.user_prefs (user_id, key, value) VALUES (%s, 'dashboards.star', "
            "'\"bd\"')",
            (user,),
        )
        with pytest.raises(psycopg.errors.UniqueViolation):  # one a person and key
            connection.execute(
                "INSERT INTO core.user_prefs (user_id, key, value) VALUES (%s, 'dashboards.star', "
                "'\"sales\"')",
                (user,),
            )
        with pytest.raises(psycopg.errors.ForeignKeyViolation):  # only a real person's
            connection.execute(
                "INSERT INTO core.user_prefs (user_id, key, value) VALUES (%s, 'x', '1')",
                (uuid.uuid4(),),
            )
        connection.execute("DELETE FROM core.users")
        left = connection.execute("SELECT count(*) FROM core.user_prefs").fetchone()
        assert left == (0,)
    command.downgrade(config, before)
    assert table_there(conninfo) is False
    command.upgrade(config, "head")
    command.check(config)  # the models declare the same tables, columns and keys
