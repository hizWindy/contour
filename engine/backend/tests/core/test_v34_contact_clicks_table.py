"""Migration 0044 (PLAN-V34 T5-3): the click log of Get email and Get phone.

`core.contact_clicks` keeps one row a click, with its kind, status and credits checked by the
database, and no column for an email, a phone or a person's name. Core Signal's call log takes the
purpose `contacts` and the kind `contact`. Going down deletes those calls and puts the older lists
back. Made-up names only (Northwind Advisory).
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

MIGRATION = "0044_v34_contact_clicks"
BEFORE = "0043_v34_newsletters"
COLUMNS = {
    "id": ("bigint", "NO"),
    "at": ("timestamp with time zone", "NO"),
    "user_id": ("uuid", "YES"),
    "app": ("character varying", "NO"),
    "ref": ("character varying", "NO"),
    "company": ("character varying", "NO"),
    "kind": ("character varying", "NO"),
    "status": ("character varying", "NO"),
    "credits": ("integer", "NO"),
}
CLICK = (
    "INSERT INTO core.contact_clicks (app, ref, company, kind, status, credits) "
    "VALUES ('lead_finder', %s, 'Northwind Advisory', %s, %s, %s)"
)
CALL = "INSERT INTO core.coresignal_calls (purpose, kind, status, credits) VALUES (%s, %s, 200, %s)"


@pytest.fixture
def scratch(database_url: str) -> Iterator[tuple[str, str]]:
    """A throwaway database to move up and down: (Alembic's url, psycopg's conninfo). The shared
    test database is never rolled back."""
    settings = get_settings()
    name = f"{settings.postgres_db}_contact_clicks"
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


def click_columns(conninfo: str) -> dict[str, tuple[str, str]]:
    with psycopg.connect(conninfo, autocommit=True) as connection:
        found = connection.execute(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = 'core' AND table_name = 'contact_clicks'"
        ).fetchall()
    return {row[0]: (row[1], row[2]) for row in found}


@pytest.mark.integration
def test_0044_adds_the_click_log_and_contact_calls_after_0043_and_runs_down(
    scratch: tuple[str, str],
) -> None:
    url, conninfo = scratch
    config = alembic_config(url)
    script = ScriptDirectory.from_config(config)
    assert script.get_revision(MIGRATION).down_revision == BEFORE

    command.upgrade(config, BEFORE)
    assert click_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(CALL, ("research", "enrich", 14))  # stays throughout
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(CALL, ("contacts", "contact", 10))  # not before 0044

    command.upgrade(config, MIGRATION)
    assert click_columns(conninfo) == COLUMNS  # no column for an email, a phone or a name
    with psycopg.connect(conninfo, autocommit=True) as connection:
        connection.execute(CLICK, (str(uuid.uuid4()), "email", "found", 10))
        connection.execute(CLICK, (str(uuid.uuid4()), "phone", "asked", 1))
        for kind, status, credits in (
            ("fax", "found", 1),  # email or phone only
            ("email", "maybe", 1),  # asked, found, none or failed only
            ("email", "none", -1),  # never below 0
        ):
            with pytest.raises(psycopg.errors.CheckViolation):
                connection.execute(CLICK, (str(uuid.uuid4()), kind, status, credits))
        connection.execute(CALL, ("contacts", "contact", 10))
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(CALL, ("contacts", "a_new_kind", 10))
        when = connection.execute("SELECT at IS NOT NULL FROM core.contact_clicks").fetchall()
        assert when == [(True,), (True,)]

    command.upgrade(config, "head")
    command.check(config)  # the models declare the same table, columns, checks and index

    command.downgrade(config, BEFORE)
    assert click_columns(conninfo) == {}
    with psycopg.connect(conninfo, autocommit=True) as connection:
        kept = connection.execute("SELECT purpose, kind FROM core.coresignal_calls").fetchall()
        assert kept == [("research", "enrich")]
        with pytest.raises(psycopg.errors.CheckViolation):
            connection.execute(CALL, ("contacts", "contact", 10))  # the older lists are back
    command.upgrade(config, "head")
    assert click_columns(conninfo) == COLUMNS
