"""The migration 0054_v38_strategy_meeting (PLAN-V38 T1-2, choice 4; T1-6), on a throwaway database:
up on an empty database and down again, then up to the head and `command.check` against the
models, so a column, check or index added to tables.py alone fails here. Then down with rows in
it, and up again. Made-up rows only (Northwind).
"""

import uuid
from collections.abc import Iterator

import psycopg
import pytest
from alembic import command
from alembic.script import ScriptDirectory
from psycopg import sql

from core.config import get_settings
from tests.conftest import alembic_config, server_conninfo

MIGRATION = "0054_v38_strategy_meeting"
SCHEMA = "strategy_meeting"
TABLES = {
    "projects",
    "project_changes",
    "updates",
    "update_fields",
    "reminders",
    "meetings",
    "meeting_projects",
    "notes",
    "actions",
    "agreed_changes",
    "sends",
    "findings",
    "written_ahead",
}


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_strategy"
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


def strategy_tables(conninfo: str) -> set[str]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = %s", (SCHEMA,)
        ).fetchall()
    return {row[0] for row in found}


@pytest.mark.integration
def test_0054_runs_up_and_down_and_matches_the_models(scratch: tuple[str, str]) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    before = ScriptDirectory.from_config(config).get_revision(MIGRATION).down_revision
    assert isinstance(before, str)

    command.upgrade(config, before)
    assert strategy_tables(conninfo) == set()
    command.upgrade(config, MIGRATION)  # up on an empty database
    assert strategy_tables(conninfo) == TABLES
    command.downgrade(config, before)  # and down again, with nothing in it
    assert strategy_tables(conninfo) == set()

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same tables, columns, checks and indexes
    with psycopg.connect(conninfo, autocommit=True) as connection:
        project, meeting = uuid.uuid4(), uuid.uuid4()
        connection.execute(
            "INSERT INTO strategy_meeting.projects (id, hubspot_deal_id, deal_name, group_key) "
            "VALUES (%s, '501', 'Northwind fit-out', 'bd')",
            (project,),
        )
        connection.execute(
            "INSERT INTO strategy_meeting.meetings (id, meeting_on) VALUES (%s, '2026-12-15')",
            (meeting,),
        )
        connection.execute(
            "INSERT INTO strategy_meeting.meeting_projects (id, meeting_id, project_id, "
            "hubspot_deal_id, deal_name, section, position) "
            "VALUES (%s, %s, %s, '501', 'Northwind fit-out', 'bd_now', 0)",
            (uuid.uuid4(), meeting, project),
        )

    command.downgrade(config, before)  # down with rows in it
    assert strategy_tables(conninfo) == set()
    with psycopg.connect(conninfo, autocommit=True) as connection:
        gone = connection.execute(
            "SELECT 1 FROM information_schema.schemata WHERE schema_name = %s", (SCHEMA,)
        ).fetchone()
    assert gone is None
    command.upgrade(config, "head")
    assert strategy_tables(conninfo) == TABLES
